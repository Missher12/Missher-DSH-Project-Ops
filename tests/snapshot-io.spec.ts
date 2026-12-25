import { expect, test } from 'vitest'
import { createHarnessHost } from '../src/harness-host.ts'

function fixture(count: number, fail?: 'error' | 'cancel') {
  let active = 0, peak = 0, calls = 0
  const ctrl = new AbortController()
  const fs = {
    resolve: async (path: string) => path, contains: () => true, processPath: () => '/demo', stat: () => {},
    listDir: async () => Array.from({ length: count }, (_, i) => ({ name: i + '.csv' })),
    readBytes: async () => Uint8Array.of(1),
    async lstat(path: string) {
      if (path === '.') return { type: 'directory' }
      calls++
      peak = Math.max(peak, ++active)
      await new Promise<void>(resolve => setImmediate(resolve))
      active--
      if (path === '3.csv' && fail === 'cancel') ctrl.abort()
      if (path === '3.csv' && fail === 'error') throw Error('read denied')
      return { type: 'file', size: 1 }
    },
  }
  const tools = { get: () => {}, register: () => {}, execute: () => {}, schemas: () => [] }
  const host = createHarnessHost({ fs, tools, get: (k: string) => k === 'fs' ? fs : k === 'tools' ? tools : undefined } as never)
  return {
    run: async () => {
      const scope = await host.scope({ agent: { id: 'a', session: { header: { cwd: '/demo' } } }, signal: ctrl.signal } as never)
      return scope.snapshot!(ctrl.signal)
    },
    stats: () => ({ active, peak, calls }),
  }
}

test('oversized listings stop before the first child stat', async () => {
  const f = fixture(8193)
  await expect(f.run()).rejects.toThrow('entry limit')
  expect(f.stats().calls).toBe(0)
})
test.each(['error', 'cancel'] as const)('workers drain without queuing the rest after %s', async mode => {
  const f = fixture(500, mode)
  await expect(f.run()).rejects.toThrow(mode === 'error' ? /read denied/ : /abort/i)
  expect(f.stats().active).toBe(0)
  expect(f.stats().peak).toBeLessThanOrEqual(16)
  expect(f.stats().calls).toBeLessThan(32)
})
test('valid directories keep stat fanout bounded', async () => {
  const f = fixture(150)
  await expect(f.run()).resolves.toMatch(/^[0-9a-f]{64}$/u)
  expect(f.stats().peak).toBeLessThanOrEqual(16)
  expect(f.stats().active).toBe(0)
})
