import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { CORE_SHA256 } from './rust-artifact.ts'

const operations = { directory: 1, deliveries: 2, unique: 3, plan: 4, verify: 5, coverage: 6, finalNames: 7 } as const
type Operation = keyof typeof operations
type Kernel = {
  memory: WebAssembly.Memory
  ops_abi(): number
  reserve_input(len: number): number
  execute(op: number): number
  result_ptr(): number
}

let core: Kernel | null | undefined
const maxBytes = 4 * 1024 * 1024

function load(): Kernel {
  // Only the packaged asset is read here. All project I/O goes through DSH.
  const bytes = readFileSync(new URL('../lib/project-ops.wasm', import.meta.url))
  if (createHash('sha256').update(bytes).digest('hex') !== CORE_SHA256) throw new Error('core checksum')
  const module = new WebAssembly.Module(bytes)
  if (WebAssembly.Module.imports(module).length) throw new Error('core imports')
  const exports = new WebAssembly.Instance(module).exports as unknown as Kernel
  if (exports.ops_abi() !== 1) throw new Error('core ABI')
  return exports
}

/**
 * One synchronous metadata batch. No borrowed memory survives the call.
 * undefined means retry in TypeScript. null is a valid negative decision.
 */
export function rust<T>(operation: Operation, input: unknown): T | undefined {
  if (core === null || process.env.PROJECT_OPS_FORCE_TS === '1') return undefined
  const json = JSON.stringify(input)
  const size = Buffer.byteLength(json)
  if (size > maxBytes) return undefined
  try {
    const kernel = core ??= load()
    const offset = kernel.reserve_input(size)
    if (!offset) return undefined
    Buffer.from(kernel.memory.buffer, offset, size).write(json, 'utf8')
    const length = kernel.execute(operations[operation])
    if (!length || length > maxBytes) return undefined
    const result = Buffer.from(kernel.memory.buffer, kernel.result_ptr(), length).toString('utf8')
    return JSON.parse(result) as T
  } catch {
    core = null
    console.warn('Project Ops: Rust core unavailable, using the TypeScript implementation')
    return undefined
  } finally {
    // A large session should not pin the module's high-water memory indefinitely.
    if (core && core.memory.buffer.byteLength > 8 * 1024 * 1024) core = undefined
  }
}
