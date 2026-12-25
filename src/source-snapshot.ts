import { rust } from './rust-core.ts'
import { createHash, hash as digest } from 'node:crypto'

export interface SourceReader {
  entries(path: string, signal: AbortSignal, remaining?: number): Promise<readonly { name: string; type: 'file' | 'directory' | 'unsupported' }[]>
  read(path: string, maxBytes: number, signal: AbortSignal): Promise<Uint8Array>
}

// Optional size hints are private to the DSH adapter. Portable readers stay sequential.
type Entry = Awaited<ReturnType<SourceReader['entries']>>[number] & { size?: number }

export const SNAPSHOT_LIMITS = { entries: 8192, depth: 32, fileBytes: 8 * 1024 * 1024, totalBytes: 64 * 1024 * 1024 } as const
export interface SnapshotOptions { outputDirectories?: readonly string[] }

/** Bounded project content, including untracked files; excludes only VCS metadata and dependencies. */
export async function sourceSnapshot(reader: SourceReader, signal: AbortSignal, options: SnapshotOptions = {}): Promise<string> {
  const hash = createHash('sha256')
  if (options.outputDirectories !== undefined && !Array.isArray(options.outputDirectories)) throw new Error('outputDirectories must be an array')
  const outputs = [...new Set(options.outputDirectories ?? [])].sort()
  if (outputs.length > 32 || outputs.some(path => typeof path !== 'string' || path.length > 512
    || !path || /[\\\0*]/u.test(path) || path.split('/').some(segment => !segment || segment === '.' || segment === '..' || segment.includes(':')))) {
    throw new Error('outputDirectories must contain at most 32 explicit relative directories')
  }
  hash.update(JSON.stringify(['project-source-v1', outputs]))
  let count = 0
  let bytes = 0
  async function visit(path: string, depth: number): Promise<void> {
    signal.throwIfAborted()
    if (depth > SNAPSHOT_LIMITS.depth) throw new Error('source snapshot depth limit')
    const entries = await reader.entries(path, signal, SNAPSHOT_LIMITS.entries - count)
    signal.throwIfAborted()
    // Reject oversized directories before copying, sorting or transferring them.
    if (count + entries.length > SNAPSHOT_LIMITS.entries) throw new Error('source snapshot entry limit')
    const rows: Entry[] = [...entries].sort((a, b) => a.name.localeCompare(b.name, 'en'))
    count += rows.length
    const actions = rust<string>('directory', { path, outputs, rows: rows.map(row => [row.name, row.type]) })
      ?? directoryActions(rows, path, outputs)
    if (actions.length !== rows.length) throw new Error('invalid directory result')
    const child = (i: number) => path === '.' ? rows[i]!.name : path + '/' + rows[i]!.name
    for (let i = 0; i < rows.length;) {
      signal.throwIfAborted()
      const action = actions[i]
      if (action === '-') { i++; continue }
      if (action === 'i') throw new Error('invalid source snapshot entry')
      if (action === 'o') throw new Error('declared output must be a directory')
      if (action === 'd') {
        hash.update(JSON.stringify([child(i), 'directory']))
        await visit(child(i), depth + 1)
        i++
        continue
      }
      if (action !== 'f') throw new Error('source snapshot does not follow symlinks or special files')

      // Read adjacent small files together only when the Host knows their sizes.
      // Keep the original order for SHA-256 and never speculate across subtrees.
      let reserved = 0
      const first = i
      while (actions[i] === 'f' && i < first + 4) {
        const size = rows[i]!.size
        if (!size || !Number.isSafeInteger(size) || size < 0 || size > 256 * 1024
          || bytes + reserved + size > SNAPSHOT_LIMITS.totalBytes) break
        reserved += size
        i++
      }
      if (i === first) i++
      const reads = await Promise.allSettled(rows.slice(first, i).map(async (row, offset) => {
        const limit = i - first > 1 ? row.size! : SNAPSHOT_LIMITS.fileBytes
        const data = await reader.read(child(first + offset), limit, signal)
        if (data.byteLength > limit) throw new Error('source snapshot byte limit')
        return { length: data.byteLength, digest: digest('sha256', data, 'buffer') }
      }))
      signal.throwIfAborted()
      for (const [offset, result] of reads.entries()) {
        if (result.status === 'rejected') throw result.reason
        bytes += result.value.length
        if (bytes > SNAPSHOT_LIMITS.totalBytes) throw new Error('source snapshot byte limit')
        hash.update(JSON.stringify([child(first + offset), 'file']))
        hash.update(result.value.digest)
      }
    }
  }
  await visit('.', 0)
  signal.throwIfAborted()
  return hash.digest('hex')
}

// ABI actions correspond to rust/src/files.rs. Retain the v1 checks if Wasm is unavailable.
function directoryActions(rows: readonly Entry[], path: string, outputs: readonly string[]): string {
  const seen = new Set<string>()
  return rows.map(({ name, type }) => {
    if (!name || name === '.' || name === '..' || /[\\/\0]/u.test(name) || seen.has(name)) return 'i'
    seen.add(name)
    if (name === '.git' || name === 'node_modules') return '-'
    if (outputs.includes(path === '.' ? name : path + '/' + name)) return type === 'directory' ? '-' : 'o'
    return type === 'file' ? 'f' : type === 'directory' ? 'd' : 'x'
  }).join('')
}
