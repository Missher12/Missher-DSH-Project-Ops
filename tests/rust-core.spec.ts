import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { afterEach, expect, test, vi } from 'vitest'
import { rust } from '../src/rust-core.ts'
import { CORE_SHA256 } from '../src/rust-artifact.ts'
import { createTaskPlan } from '../src/task-planning.ts'
import { evaluateVerificationGate } from '../src/verification-gate.ts'
import { sourceSnapshot, type SourceReader } from '../src/source-snapshot.ts'
import type { ExecutionReceipt, ProjectTask } from '../src/contracts.ts'

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

test('the packaged Rust module loads without system imports and handles all seven operations', () => {
  vi.stubEnv('PROJECT_OPS_FORCE_TS', '0')
  const bytes = readFileSync(new URL('../lib/project-ops.wasm', import.meta.url))
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(CORE_SHA256)
  expect(WebAssembly.Module.imports(new WebAssembly.Module(bytes))).toEqual([])
  expect(rust('directory', { path: '.', outputs: [], rows: [['src', 'directory'],['NUL\0', 'file']] })).toBe('di')
  expect(rust('deliveries', { previous: ['x'], incoming: [['x', false], ['y', true]], limit: 2 }))
    .toEqual({ rows: [[2, 2], [1, 0]], truncated: false })
  expect(rust('unique', [['预算','a','预算','b'], 2])).toEqual([[0,1],3])
  expect(rust('plan', {files: ['a'], tasks: [], goal: 'verify'})).toMatchObject({order: [], cycle: false})
  expect(rust('verify', {rows: [], incomplete: false, mismatch: false})).toMatchObject({verdict: 'pending'})
  expect(rust('coverage', [['A','B'], [[2,null],[null,'A']]])).toEqual([1,0])
  expect(rust('coverage', [['A','B'], [[2,null],[null,'B']]])).toBeNull()
  expect(rust('finalNames', ['.h','临时.TxT.TMP','预算表.xlsx','..\\a','a.part','x~','文档.docx'])).toEqual([2,6])
})

test('a forced rollback, oversize input and unavailable Wasm leave the Host operational', async () => {
  vi.stubEnv('PROJECT_OPS_FORCE_TS', '1')
  expect(rust('unique', [['a'],1])).toBeUndefined()
  const plan = createTaskPlan([], ['子目录\\a.ts'], 'verify')
  vi.stubEnv('PROJECT_OPS_FORCE_TS', '0')
  expect(rust('unique', [['a'.repeat(4 * 1024 * 1024)],1])).toBeUndefined()
  expect(rust('unique', [['a'],1])).toEqual([[0],1])
  vi.resetModules()
  const adapter = await import('../src/task-planning.ts')
  const warn = vi.spyOn(console,'warn').mockImplementation(() => {})
  vi.stubGlobal('WebAssembly', undefined)
  expect(adapter.createTaskPlan([], ['子目录/a.ts'], 'verify')).toEqual(plan)
  expect(warn).toHaveBeenCalledOnce()
})

test('parallel reads retain v1 ordering, fit within four slots and reject failures and size changes', async () => {
  let active = 0
  let peak = 0
  let measured = false
  let mode = 'normal'
  const reader: SourceReader = {
    entries: async () => [...'dcfea'].map(name => ({ name, type: 'file' as const, ...(measured ? {size: 1} : {}) })),
    read: async name => {
      peak = Math.max(peak, ++active)
      await new Promise(resolve => setTimeout(resolve, name === 'a' ? 5 : 0))
      active--
      if (name === 'd' && mode === 'fail') throw new Error('read denied')
      return Buffer.from(name === 'a' && mode === 'grow' ? 'aa' : name)
    },
  }
  const run = () => sourceSnapshot(reader, new AbortController().signal)
  const digest = await run()
  expect(peak).toBe(1)
  measured = true
  expect(await run()).toBe(digest)
  expect(peak).toBe(4)
  mode = 'fail'
  await expect(run()).rejects.toThrow('denied')
  expect(active).toBe(0)
  mode = 'grow'
  await expect(run()).rejects.toThrow('byte limit')
})

test('Rust and fallback agree on task graphs, cycles, stale evidence and stable plan digests', () => {
  const purposes = ['test','lint','typecheck','build','other'] as const
  const workspaces = ['.', '包', '包/子项', 'app', 'apps', 'tools']
  for (let seed = 0; seed < 48; seed++) {
    const tasks: ProjectTask[] = Array.from({length: 16}, (_, i) => ({
      id: 't' + i, workspace: workspaces[i % 6]!, name: '测试', description: '', manifest: 'package.json',
      source: 'package', manifestDigest: 'a'.repeat(64), purpose: purposes[(seed + i) % 5]!,
      runnable: (seed+i) % 13 !== 0, automatic: i !== 11,
      dependsOn: ['t' + ((i * 3 + seed) % 17)], workspaceDependencies: [workspaces[(i + seed) % 6]!],
    }))
    const run = () => {
      const changed = seed % 4 ? '包\\子项\\测试.ts' : 'README.md'
      const goal = (['verify','all','build'] as const)[seed % 3]!
      const plan = createTaskPlan(tasks,[changed],goal)
      const receipts = tasks.slice(0, 13).map((task,i): ExecutionReceipt => ({
        taskId: task.id, workspace: task.workspace, source: task.source, purpose: task.purpose,
        receiptVersion: 3, manifestDigest: i === seed % 13 ? 'b'.repeat(64) : task.manifestDigest,
        outcome: (['running','succeeded','failed'] as const)[(seed+i)%3]!, exitCode: 0, executionMode:'foreground',
        nestedCallId: 'id' + i, startedAt: '2026-12-12T01:00:00Z', durationMs: 1,
      }))
      return {plan,gate:evaluateVerificationGate(plan,tasks,receipts)}
    }
    vi.stubEnv('PROJECT_OPS_FORCE_TS','0')
    const wasm = run()
    vi.stubEnv('PROJECT_OPS_FORCE_TS','1')
    expect(wasm).toEqual(run())
  }
})
