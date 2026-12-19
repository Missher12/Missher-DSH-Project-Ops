import { rust } from './rust-core.ts'
import { posix, win32 } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { z } from 'zod'
import { FILES_PROJECTION, type DeliveredFile, type DeliveredFiles } from './delivered-files.ts'

interface FileState { cwd: string; pending: Record<string, string>; view: DeliveredFiles }
declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap { missherProjectOpsFiles: DeliveredFiles }
  interface SessionProjectionStateMap { missherProjectOpsFiles: FileState }
}

const MAX_FILES = 1000
const viewSchema = z.object({
  files: z.array(z.object({ path: z.string().min(1).max(4096), description: z.string().max(4000).optional(), updatedAt: z.number().finite() })).max(MAX_FILES),
  truncated: z.boolean(),
})
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const validPath = (path: unknown): path is string => typeof path === 'string' && path.trim() !== '' && path.length <= 4096 && !/[\u0000-\u001f]/u.test(path)

function deliveredFile(state: FileState, value: unknown, updatedAt: number): DeliveredFile | undefined {
  const file = record(value)
  if (!validPath(file.path)) return
  const paths = /^[a-z]:[\\/]|^\\\\/iu.test(file.path) || /^[a-z]:[\\/]|^\\\\/iu.test(state.cwd) ? win32 : posix
  const path = paths.isAbsolute(file.path) || !state.cwd ? paths.normalize(file.path) : paths.resolve(state.cwd, file.path)
  if (!validPath(path)) return
  return { path, updatedAt, ...(typeof file.description === 'string' ? { description: file.description.slice(0, 4000) } : {}) }
}

function prepend(view: DeliveredFiles, file: DeliveredFile): DeliveredFiles {
  const old = view.files.find(row => row.path === file.path)
  const files = [{ ...old, ...file }, ...view.files.filter(row => row.path !== file.path)]
  return { files: files.slice(0, MAX_FILES), truncated: view.truncated || files.length > MAX_FILES }
}

interface DeliveryIndex { rows: [number, number][]; truncated: boolean }

/** The Wasm index never receives descriptions, timestamps or private file contents. */
function addFiles(state: FileState, values: unknown[], updatedAt: number): FileState {
  if (!Number.isFinite(updatedAt)) return state
  const incoming = values.map(value => deliveredFile(state, value, updatedAt)).filter(file => file !== undefined)
  if (!incoming.length) return state
  // A short batch of distinct paths can replay in arrival order without
  // copying the session to Wasm. Repeated paths need the full eviction history.
  const compact = incoming.length === 1 || (incoming.length <= 4 && state.view.files.length >= 8
    && new Set(incoming.map(file => file.path)).size === incoming.length)
  const previous = compact ? [] : state.view.files
  const index = rust<DeliveryIndex>('deliveries', {
    previous: previous.map(file => file.path),
    incoming: incoming.map(file => [file.path, file.description !== undefined]), limit: MAX_FILES,
  })
  if (!index) {
    let view = state.view
    for (const file of incoming) {
      const { path } = file
      if (/(?:^|\/)docs\/tasks\/\d{4}-\d{2}-\d{2}-[a-z0-9-]{1,48}-[a-f0-9]{16}\/(?:PLAN|READY)\.md$/u.test(path.replaceAll('\\', '/'))) continue
      view = prepend(view, file)
    }
    return view === state.view ? state : { ...state, view }
  }
  if (compact) {
    let view = state.view
    // Rust returns newest first, omitting owned task documents.
    for (let i = index.rows.length - 1; i >= 0; i--) view = prepend(view, incoming[index.rows[i]![0]]!)
    return view === state.view ? state : { ...state, view }
  }
  const rows = previous.concat(incoming)
  const files = index.rows.map(([i, d]) => {
    const current = rows[i]!
    return d === i || rows[d]!.description === undefined ? current : { ...current, description: rows[d]!.description }
  })
  return { ...state, view: { files, truncated: state.view.truncated || index.truncated } }
}

/** Reuses the Host's replay, checkpoint and live notification machinery. */
const definition = {
  key: FILES_PROJECTION, stateVersion: 1,
  stateSchema: z.object({ cwd: z.string(), pending: z.record(z.string(), z.string()), view: viewSchema }),
  init: header => ({ cwd: header.cwd ?? '', pending: {}, view: { files: [], truncated: false } }),
  apply(state, event) {
    const data = record(event.data)
    if (String(event.type) === 'deliverables/presented' && Array.isArray(data.files)) {
      return addFiles(state, data.files, event.time)
    }
    if (event.type === 'tool/call' && typeof data.callId === 'string' && typeof data.arguments === 'string') {
      let args: Record<string, unknown>
      try { args = record(JSON.parse(data.arguments)) } catch { return state }
      const path = data.name === 'write' || data.name === 'edit' ? args.file_path
        : data.name === 'str_replace_editor' && ['create', 'str_replace', 'insert'].includes(String(args.command)) ? args.path : undefined
      if (!validPath(path)) return state
      return { ...state, pending: { ...state.pending, [data.callId]: path } }
    }
    if (event.type === 'tool/result' && event.surfaceOp === 'append') {
      const message = record(data.message)
      const callId = record(message.source).callId
      if (typeof callId !== 'string' || !Object.hasOwn(state.pending, callId)) return state
      const pending = { ...state.pending }
      const path = record(data.meta).path ?? pending[callId]
      delete pending[callId]
      const next = { ...state, pending }
      return message.isError === true ? next : addFiles(next, [{ path }], event.time)
    }
    if (event.type === 'turn/end' && Object.keys(state.pending).length) return { ...state, pending: {} }
    return state
  },
  wire: { viewSchema, view: state => state.view },
} satisfies ProjectionDefinition<typeof FILES_PROJECTION, FileState>

export function registerFileProjection(ctx: Context): void {
  ctx.inject(['sessionProjections'], async inner => {
    if (typeof inner.sessionProjections.register === 'function') await inner.sessionProjections.register(definition)
  })
}
