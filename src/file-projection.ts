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

interface DeliveryIndex { rows: [number, number][]; truncated: boolean }

// A live fold can hand its ordered index to the next immutable checkpoint.
// Replays, forks and restored checkpoints can always rebuild it from the view.
// Never keep an index per event, or retain a session after the view is gone.
const live = new WeakMap<DeliveredFiles, Map<string, DeliveredFile>>()
const managed = /(?:^|[\\/])docs[\\/]tasks[\\/]\d{4}-\d{2}-\d{2}-[a-z0-9-]{1,48}-[a-f0-9]{16}[\\/](?:PLAN|READY)\.md$/u

function merge(state: FileState, incoming: DeliveredFile[]): FileState {
  let ordered = live.get(state.view)
  // A restored large snapshot may receive just one update. Copy it once
  // instead of first rebuilding an index that may never be reused.
  if (!ordered && state.view.files.length > 64 && incoming.length <= 2) {
    let files: DeliveredFile[] | undefined
    let truncated = state.view.truncated
    for (const file of incoming) {
      if (managed.test(file.path)) continue
      files ??= state.view.files.slice()
      const at = files.findIndex(row => row.path === file.path)
      if (at >= 0) {
        const old = files[at]!
        if (file.description === undefined && old.description !== undefined) file.description = old.description
        files.splice(at, 1)
      } else if (files.length === MAX_FILES) {
        files.pop()
        truncated = true
      }
      files.unshift(file)
    }
    return files ? { ...state, view: { files, truncated } } : state
  }
  if (!ordered) {
    ordered = new Map()
    const previous = state.view.files
    for (let i = previous.length - 1; i >= 0; i--) ordered.set(previous[i]!.path, previous[i]!)
  }
  let truncated = state.view.truncated
  let changed = false
  for (const file of incoming) {
    if (managed.test(file.path)) continue
    changed = true
    const old = ordered.get(file.path)
    if (old) {
      ordered.delete(file.path)
      if (file.description === undefined && old.description !== undefined) file.description = old.description
    } else if (ordered.size === MAX_FILES) {
      ordered.delete(ordered.keys().next().value!)
      truncated = true
    }
    ordered.set(file.path, file)
  }
  if (!changed) return state
  live.delete(state.view)
  const files = new Array<DeliveredFile>(ordered.size)
  let end = files.length
  for (const row of ordered.values()) files[--end] = row
  const view = { files, truncated }
  live.set(view, ordered)
  return { ...state, view }
}

/** Keep the Rust batch path for imports, without serializing incremental events. */
function addFiles(state: FileState, values: unknown[], updatedAt: number): FileState {
  if (!Number.isFinite(updatedAt)) return state
  const incoming: DeliveredFile[] = []
  for (const value of values) {
    const file = deliveredFile(state, value, updatedAt)
    if (file) incoming.push(file)
  }
  if (!incoming.length) return state
  if (incoming.length <= 32) return merge(state, incoming)
  const previous = state.view.files
  const index = rust<DeliveryIndex>('deliveries', {
    previous: previous.map(file => file.path),
    incoming: incoming.map(file => [file.path, file.description !== undefined]), limit: MAX_FILES,
  })
  if (!index) return merge(state, incoming)
  live.delete(state.view)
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
    if (String(event.type) === 'workspace-root/change' && typeof data.cwd === 'string') {
      // A relative write already in flight belongs to its original workspace.
      const pending = { ...state.pending }
      for (const id of Object.keys(pending)) {
        const resolved = deliveredFile(state, { path: pending[id] }, event.time)
        if (resolved) pending[id] = resolved.path
        else delete pending[id]
      }
      return { ...state, cwd: data.cwd, pending }
    }
    if (String(event.type) === 'deliverables/presented' && Array.isArray(data.files)) {
      return addFiles(state, data.files, event.time)
    }
    if (event.type === 'tool/call' && (data.name === 'write' || data.name === 'edit' || data.name === 'str_replace_editor')
      && typeof data.callId === 'string' && typeof data.arguments === 'string') {
      let args: Record<string, unknown>
      try { args = record(JSON.parse(data.arguments)) } catch { return state }
      const path = data.name !== 'str_replace_editor' ? args.file_path
        : ['create', 'str_replace', 'insert'].includes(String(args.command)) ? args.path : undefined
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
