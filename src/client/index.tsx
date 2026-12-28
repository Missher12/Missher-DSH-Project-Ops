/**
 * Project Ops client plugin (browser half).
 *
 * Contributes one session-header action that browses this session's
 * `docs/tasks` documents. The read is read-only and bounded, the preview is the
 * native right-sidebar file view, and the panel is styled with the Host's own
 * theme tokens. No new remote, no host patch, no second task store.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { sessionFileAddress } from '@deepseek-ai/dsh-util-workspace-path'
import { FileError, classifyHostFileFailure } from './file-errors.ts'
import { documentStatus } from './document-status.ts'
import { en, NS, zh, type ProjectOpsKey } from './locales.ts'
import { RevealError, revealFileLocation, type RevealRemotes } from './reveal.ts'
import { ProjectOpsAction, type Face } from './ProjectOpsAction.tsx'
import { installStyles } from './styles.ts'
import type { TaskLink, TaskListResult } from './task-view.ts'
import { FILES_PROJECTION, isDeliveredFiles, type FilesResult } from '../delivered-files.ts'
import { SEARCH_PROJECTION, isSearchHistory, type SearchResult } from '../search-history.ts'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-api-workspace-files/remote'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Key domain of the `projectOps` namespace declared by {@link NS}. */
    projectOps: ProjectOpsKey
  }
}

/** The task identity surface, re-exported for consumers that only read documents. */
export type { TaskLink, TaskListResult } from './task-view.ts'

/**
 * Required client services: only the slot registry and the dictionaries.
 *
 * The file remotes and the native preview stay optional: a cordis 4.x plugin
 * `inject` entry is a hard activation requirement, so listing them here would
 * remove the whole Project Ops entry from a Host that lacks one of them.
 */
export const inject = ['slots', 'locale']

/** Optional native services, named exactly as the kernel names them. */
export const OPTIONAL_SERVICES = ['remote.workspaceFiles', 'sidebarRight', 'remote.session', 'sessions', 'remote.desktopFiles'] as const
export type OptionalService = typeof OPTIONAL_SERVICES[number]

/** Whether a live service actually exposes every method this panel calls. */
function hasMethods(service: unknown, members: readonly string[]): boolean {
  if (typeof service !== 'object' || service === null) return false
  const face = service as Record<string, unknown>
  return members.every(member => typeof face[member] === 'function')
}

/**
 * Optional-service accessor of one plugin activation.
 *
 * `ctx.get(name)` is the kernel's documented accessor **without the inject
 * requirement**: it looks the service up by its full name in the isolate store
 * (so the nested service's own name, `remote.workspaceFiles`, is the key), and
 * its strict default returns `undefined` while the providing fiber is inactive.
 * Reading the nested property off `ctx.remote` instead goes through the
 * namespace accessor, which requires that exact name to be injected and throws
 * `cannot get property "remote.workspaceFiles" without inject` otherwise — the
 * failure that removed the whole Project Ops entry from the official alpha.5
 * Web build.
 *
 * Nothing is cached here: a deactivated provider must not keep reporting as
 * available, and the kernel already answers that question per call.
 */
export function optionalServices(ctx: Context) {
  return {
    /** The service, or `undefined` when this Host does not currently provide it. */
    get(name: OptionalService): unknown {
      return ctx.get(name)
    },
  }
}

// 0.4 introduced session.workingDirectory() alongside scoped file locations.
// Keep the local session root separate from any remote execution host. Never
// retry a denied request with another address family or a different host.
type FileLocation = string | { path: string }
type FileRemote = Context['remote']['workspaceFiles']
type WorkspaceFiles = {
  [K in 'list' | 'readBytes' | 'stat']: FileRemote[K] extends (id: infer I, path: infer _P, ...args: infer A) => infer R
    ? (id: I, location: FileLocation, ...args: A) => R : never
}
const absolute = /^(?:\/|[A-Za-z]:[\\/]|\\\\)/u
function workspacePaths(optional: ReturnType<typeof optionalServices>, id: SessionId) {
  const sessions = optional.get('sessions') as { binding?: (id: SessionId) => {
    session: { workingDirectory?: () => string | undefined }
  } | undefined } | undefined
  const session = sessions?.binding?.(id)?.session
  const scoped = typeof session?.workingDirectory === 'function'
  const cwd = session?.workingDirectory?.()
  function resolve(path: string): string {
    if (!scoped || absolute.test(path)) return path
    if (!cwd || !absolute.test(cwd)) throw new Error('Local session directory unavailable')
    if (path.split(/[\\/]/u).includes('..')) throw new Error('Invalid relative workspace path')
    return `${cwd.replaceAll('\\', '/').replace(/\/+$/u, '')}/${path}`
  }
  return { resolve, location: (path: string): FileLocation => scoped ? { path: resolve(path) } : path }
}

/** One bounded read at a time, four requests in flight at most. */
const READ_CONCURRENCY = 4

/** More task directories than this are not read; the panel reports the truncation. */
const TASK_LIMIT = 100

/** Task directories carry a dated slug and a 16-hex revision suffix. */
const TASK_DIRECTORY = /^\d{4}-\d{2}-\d{2}-[a-z0-9-]{1,48}-[a-f0-9]{16}$/u

/**
 * Register the dictionaries, the stylesheet and the session-header action.
 * @param ctx - client root context.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }))
  installStyles(ctx)
  const optional = optionalServices(ctx)
  const workspaceFiles = (): WorkspaceFiles | undefined => {
    const service = optional.get('remote.workspaceFiles')
    return hasMethods(service, ['list', 'readBytes']) ? service as WorkspaceFiles : undefined
  }
  const preview = (): Context['sidebarRight'] | undefined => {
    const service = optional.get('sidebarRight')
    return hasMethods(service, ['openResource']) ? service as Context['sidebarRight'] : undefined
  }
  async function projection(sessionId: SessionId, signal: AbortSignal, key: string, fallback: string): Promise<unknown> {
    const remote = optional.get('remote.session') as { projections?: (request: { sessionId: SessionId }, signal: AbortSignal) => Promise<{
      ok: boolean; value?: { kind?: string; values: Record<string, unknown> } | null; error?: { message: string }
    }> } | undefined
    if (typeof remote?.projections !== 'function') return undefined
    const response = await remote.projections({ sessionId }, signal)
    if (!response.ok) throw new Error(response.error?.message ?? fallback)
    return response.value?.kind === 'sequenced' ? response.value.values[key] : undefined
  }
  ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
    name: 'conversation.session.header.actions',
    id: '@missher/dsh-project-ops',
    locale: NS,
    order: 140,
    inject: (sessionId: SessionId): Face => ({
      surface: () => ({ list: workspaceFiles() !== undefined, preview: preview() !== undefined }),
      async files(signal): Promise<FilesResult> {
        const value = await projection(sessionId, signal, FILES_PROJECTION, 'File history unavailable')
        return isDeliveredFiles(value) ? value : { files: [], truncated: false, unavailable: true }
      },
      async search(signal): Promise<SearchResult> {
        const value = await projection(sessionId, signal, SEARCH_PROJECTION, 'Search history unavailable')
        return isSearchHistory(value) ? value : { searches: [], truncated: false, unavailable: true }
      },
      watchFiles(changed) {
        const sessions = optional.get('sessions') as { binding?: (id: SessionId) => {
          session: { projections: { faceOf: (key: string) => { subscribe: (listener: () => void) => () => void } } }
        } | undefined } | undefined
        const projections = sessions?.binding?.(sessionId)?.session.projections
        const subscriptions = [FILES_PROJECTION, SEARCH_PROJECTION].map(key => {
          try { return projections?.faceOf(key).subscribe(changed) } catch { return undefined }
        }).filter((off): off is () => void => typeof off === 'function')
        return () => { for (const off of subscriptions) off() }
      },
      async openFile(path, signal) {
        signal.throwIfAborted()
        const sidebar = preview()
        if (!sidebar) throw new Error('Native file preview unavailable')
        const files = optional.get('remote.workspaceFiles') as WorkspaceFiles | undefined
        if (typeof files?.stat !== 'function') throw new Error('File availability check unavailable')
        const paths = workspacePaths(optional, sessionId)
        const response = await files.stat(sessionId, paths.location(path), signal)
        if (!response.ok) {
          // Missing and permission refusals get their own sentence; every other
          // failure (capability, malformed path, I/O) keeps its Host detail.
          const failure = classifyHostFileFailure(response.error)
          throw failure === undefined
            ? new Error(response.error.message)
            : new FileError(failure, response.error.message)
        }
        signal.throwIfAborted()
        sidebar.openResource(sessionFileAddress(sessionId, paths.resolve(path)))
      },
      async revealFile(path, signal) {
        signal.throwIfAborted()
        const session = optional.get('remote.session') as RevealRemotes['session']
        const desktop = optional.get('remote.desktopFiles') as RevealRemotes['desktop']
        const files = optional.get('remote.workspaceFiles') as WorkspaceFiles | undefined
        const paths = workspacePaths(optional, sessionId)
        const remotes: RevealRemotes = {
          ...(session && { session }),
          ...(desktop && { desktop }),
          ...(typeof files?.stat === 'function' && { files: {
            stat: (id, name, abort) => files.stat(id, paths.location(name), abort),
          } }),
        }
        const target = paths.resolve(path)
        // desktopFiles.open resolves relative paths against the host process, not this session.
        if (typeof desktop?.open === 'function' && !absolute.test(target)) throw new RevealError('unsupported', 'Absolute file path required')
        await revealFileLocation(remotes, sessionId, target, signal)
      },
      async list(signal): Promise<TaskListResult> {
        const files = workspaceFiles()
        if (files === undefined) throw new Error('the workspace-files remote (remote.workspaceFiles.list/readBytes) is unavailable on this Host')
        signal.throwIfAborted()
        const { location } = workspacePaths(optional, sessionId)
        const root = await files.list(sessionId, location('docs/tasks'), signal)
        signal.throwIfAborted()
        if (!root.ok) {
          if (root.error.code === 'workspace-file/not-found') return { tasks: [], truncated: false }
          throw new Error(root.error.message)
        }
        const selected: string[] = []
        let truncated = root.value.truncated
        const entries = root.value.entries
        for (let i = entries.length - 1; i >= 0; i--) {
          const row = entries[i]!
          if (row.type !== 'directory' || !TASK_DIRECTORY.test(row.name)) continue
          if (selected.length === TASK_LIMIT) { truncated = true; break }
          selected.push(row.name)
        }
        const tasks: TaskLink[] = []
        // Four requests at most in flight; one inaccessible task does not hide the others.
        let cursor = 0
        await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, selected.length) }, async () => {
          while (cursor < selected.length) {
            const index = cursor++
            const dir = selected[index]!
            signal.throwIfAborted()
            const path = `docs/tasks/${dir}`
            let plan = false
            let ready = false
            try {
              const children = await files.list(sessionId, location(path), signal)
              signal.throwIfAborted()
              if (!children.ok) throw new Error(children.error.message)
              plan = children.value.entries.some(row => row.type === 'file' && row.name === 'PLAN.md')
              ready = children.value.entries.some(row => row.type === 'file' && row.name === 'READY.md')
              const read = async (file: string, exists: boolean) => {
                if (!exists) return undefined
                const response = await files.readBytes(sessionId, location(`${path}/${file}`), { range: { offset: 0, length: 128 * 1024 } }, signal)
                signal.throwIfAborted()
                if (!response.ok || !response.value.eof) throw new Error('Document unavailable or too large')
                return new TextDecoder('utf-8', { fatal: true }).decode(response.value.data)
              }
              const planText = await read('PLAN.md', plan)
              const readyText = await read('READY.md', ready)
              const status = await documentStatus(dir, planText, readyText)
              tasks[index] = { id: dir, plan, ready, ...status }
            } catch {
              signal.throwIfAborted()
              tasks[index] = { id: dir, plan, ready, delivery: 'inspect' }
            }
          }
        }))
        signal.throwIfAborted()
        return { tasks, truncated }
      },
      open: (task, file) => {
        // The panel disables both actions when the preview is absent; this guard
        // keeps the no-op explicit instead of throwing out of a click handler.
        if (!TASK_DIRECTORY.test(task)) return
        preview()?.openResource(sessionFileAddress(sessionId, workspacePaths(optional, sessionId).resolve(`docs/tasks/${task}/${file}`)))
      },
    }),
  }, ProjectOpsAction)))
}
