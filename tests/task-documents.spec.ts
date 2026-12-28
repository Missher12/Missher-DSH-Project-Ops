import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, symlinkSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Context } from '@deepseek-ai/cordis'
import LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import * as ObservationPolicy from '@deepseek-ai/dsh-fs-observation-policy'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import { afterEach, expect, test } from 'vitest'
import { DocumentStore } from '../src/document-store.ts'
import { decodePlan, encodePlan } from '../src/task-documents.ts'

const roots: string[] = []
const cleanups: (() => Promise<void>)[] = []
const plan = { title: '开发示例', requirements: '维护任务记录', design: '复用宿主文件系统', steps: ['实现', '验证'], acceptance: ['隔离'], progress: '开始' }
const report = { implementation: '实现文件写入', checks: [{ criterion: '隔离', status: 'unverified', evidence: '未执行原生验收' }], artifacts: ['src/example.ts'], git: '未提交', release: '未发布', installation: '未安装', limitations: ['真实模型未验证'], rollback: '仅移除此候选，保留项目文档' }
async function fixture(sessionId = 'host-session', root?: string) {
  const cwd = root ?? mkdtempSync(join(tmpdir(), 'project-ops-docs-'))
  if (!root) roots.push(cwd)
  const ctx = new Context()
  const fs = await ctx.plugin(LocalFileSystem, { cwd, diffBasisMaxBytes: 1024 * 1024 })
  const policy = await ctx.plugin(ObservationPolicy)
  cleanups.push(async () => { await policy.dispose(); await fs.dispose() })
  const exec = { agent: { session: { id: sessionId, header: { cwd } } }, callId: 'native-create-call', signal: new AbortController().signal } as unknown as ToolRunContext
  return { ctx, cwd, exec, store: new DocumentStore(ctx) }
}
afterEach(async () => { for (const cleanup of cleanups.splice(0)) await cleanup(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

test('isolates tasks and preserves root files; restart reads and continues original native identity', async () => {
  const f = await fixture()
  for (const file of ['README.md', 'READY.md', 'AGENTS.md']) writeFileSync(join(f.cwd, file), 'human')
  const a = await f.store.begin('feature', plan, f.exec)
  const retry = await f.store.begin('feature', plan, f.exec)
  expect(retry).toEqual(a)
  const b = await f.store.begin('feature', plan, { ...f.exec, callId: 'second-call' } as ToolRunContext)
  expect(b.taskId).not.toBe(a.taskId)
  const resumed = await fixture('host-session', f.cwd)
  expect((await resumed.store.get(a.taskId, resumed.exec)).record.originCallId).toBe('native-create-call')
  const update = await resumed.store.update(a.taskId, 1, { ...plan, progress: '实现完成，等待验收' }, 'active', resumed.exec)
  expect(update.revision).toBe(2)
  for (const file of ['README.md', 'READY.md', 'AGENTS.md']) expect(readFileSync(join(f.cwd, file), 'utf8')).toBe('human')
  const stranger = await fixture('different-session', f.cwd)
  await expect(stranger.store.update(a.taskId, 2, plan, 'active', stranger.exec)).rejects.toThrow('another Host Session')
})

test('manual PLAN and READY edits are preserved and stale updates cannot overwrite them', async () => {
  const f = await fixture(); const a = await f.store.begin('feature', plan, f.exec)
  const path = join(f.cwd, a.planPath)
  const original = readFileSync(path, 'utf8'); writeFileSync(path, original + 'human edit\n')
  await expect(f.store.update(a.taskId, 1, plan, 'active', f.exec)).rejects.toThrow('manually edited')
  expect(readFileSync(path, 'utf8')).toContain('human edit')
  writeFileSync(path, original)
  const readyPath = join(f.cwd, a.planPath.replace('PLAN.md', 'READY.md'))
  writeFileSync(readyPath, 'human READY')
  await expect(f.store.finish(a.taskId, 1, report, '未验证', f.exec)).rejects.toThrow('Existing READY differs')
  expect(readFileSync(readyPath, 'utf8')).toBe('human READY')
})

test('failure/cancellation never produce completion; unknown evidence remains explicit after delivery review', async () => {
  const f = await fixture(); const a = await f.store.begin('feature', plan, f.exec)
  await f.store.update(a.taskId, 1, plan, 'cancelled', f.exec)
  await expect(f.store.finish(a.taskId, 2, report, '未验证', f.exec)).rejects.toThrow('explicitly resume')
  await f.store.update(a.taskId, 2, plan, 'failed', f.exec)
  await expect(f.store.finish(a.taskId, 3, report, '未验证', f.exec)).rejects.toThrow('explicitly resume')
  await f.store.update(a.taskId, 3, plan, 'active', f.exec)
  const ready = await f.store.finish(a.taskId, 4, report, '未验证', f.exec)
  expect(ready.status).toBe('reviewed'); expect(ready.verification).toBe('未验证')
  const text = readFileSync(join(f.cwd, ready.readyPath!), 'utf8')
  expect(text).toContain('unverified'); expect(text).toContain('未发布'); expect(text).toContain('关联方案修订：4')
  expect(await f.store.finish(a.taskId, 4, report, '未验证', f.exec)).toEqual(ready)
  const resumed = await f.store.update(a.taskId, 5, { ...plan, progress: '追加修改' }, 'active', f.exec)
  expect(resumed.readyPath).toBeNull()
  expect((await f.store.finish(a.taskId, 6, report, '未验证', f.exec)).readyValid).toBe(true)
})

test('READY-first interruption does not mark PLAN reviewed; restart and identical retry finish once', async () => {
  const f = await fixture(); const a = await f.store.begin('feature', plan, f.exec)
  const write = f.ctx.fs.writeText.bind(f.ctx.fs)
  f.ctx.fs.writeText = async (target, ...args) => {
    if (target.displayPath.endsWith('PLAN.md')) throw new Error('simulated interrupted PLAN commit')
    return write(target, ...args)
  }
  await expect(f.store.finish(a.taskId, 1, report, '未验证', f.exec)).rejects.toThrow('interrupted')
  f.ctx.fs.writeText = write
  const after = await f.store.get(a.taskId, f.exec)
  expect(after.record.status).toBe('active'); expect(after.readyValid).toBe(false)
  const resumed = await fixture('host-session', f.cwd)
  const final = await resumed.store.finish(a.taskId, 1, report, 'stale after READY write', resumed.exec)
  expect(final.verification).toBe('未验证')
  expect(final.readyValid).toBe(true); expect(final.revision).toBe(2)
})

test('Host version guard rejects a concurrent human edit between observation and atomic publication', async () => {
  const f = await fixture(); const a = await f.store.begin('feature', plan, f.exec)
  const write = f.ctx.fs.writeText.bind(f.ctx.fs)
  f.ctx.fs.writeText = async (target, ...args) => { writeFileSync(target.displayPath, 'concurrent human'); return write(target, ...args) }
  await expect(f.store.update(a.taskId, 1, { ...plan, progress: 'changed' }, 'active', f.exec)).rejects.toThrow()
  expect(readFileSync(join(f.cwd, a.planPath), 'utf8')).toBe('concurrent human')
})

test('abort, policy refusal, malformed content and symlink escapes leave no task publication', async () => {
  const f = await fixture(); const abort = new AbortController(); abort.abort()
  await expect(f.store.begin('aborted', plan, { ...f.exec, signal: abort.signal })).rejects.toThrow()
  await expect(f.store.begin('../escape', plan, f.exec)).rejects.toThrow('slug')
  await expect(f.store.begin('bad', { ...plan, acceptance: [] }, f.exec)).rejects.toThrow('acceptance')
  mkdirSync(join(f.cwd, 'docs')); symlinkSync(tmpdir(), join(f.cwd, 'docs/tasks'))
  await expect(f.store.begin('escape', plan, f.exec)).rejects.toThrow('symlink')
})

test('report must cover PLAN acceptance, and revision CAS protects concurrent sessions of same owner', async () => {
  const f = await fixture(); const a = await f.store.begin('feature', plan, f.exec)
  await expect(f.store.finish(a.taskId, 1, { ...report, checks: [] }, '未验证', f.exec)).rejects.toThrow('criterion')
  await f.store.update(a.taskId, 1, { ...plan, progress: 'new' }, 'active', f.exec)
  await expect(f.store.update(a.taskId, 1, { ...plan, progress: 'old' }, 'active', f.exec)).rejects.toThrow('Stale')
  const r = (await f.store.get(a.taskId, f.exec)).record
  expect(decodePlan(encodePlan(r))).toEqual(r)
})

test('requires Host policy under confinement and passes its exact session policy to atomic writes', async () => {
  const f = await fixture()
  Object.defineProperty(f.ctx.fs, 'sandboxMode', { value: 'read-only' })
  await expect(f.store.begin('denied', plan, f.exec)).rejects.toThrow('sandboxPolicy')
  const policy = { mode: 'read-only', workspaceRoot: f.cwd }
  f.ctx.provide('sandboxPolicy', { resolve: () => policy })
  const write = f.ctx.fs.writeText.bind(f.ctx.fs)
  let observed: unknown
  f.ctx.fs.writeText = async (_target, _content, _expected, _signal, stamped) => { observed = stamped; throw new Error('Host read-only denial') }
  await expect(f.store.begin('denied', plan, f.exec)).rejects.toThrow('read-only denial')
  expect(observed).toBe(policy)
  f.ctx.fs.writeText = write
  expect(await f.store.list(f.exec)).toEqual([])
})

test('finish retries bind the previous revision, and fresh evidence can replace the current review', async () => {
  const f = await fixture(); const a = await f.store.begin('feature', plan, f.exec)
  const first = await f.store.finish(a.taskId, 1, report, '未验证', f.exec)
  expect(await f.store.finish(a.taskId, 1, report, '重试时快照已改变', f.exec)).toEqual(first)
  const second = await f.store.finish(a.taskId, 2, report, '新的原生回执验证', f.exec)
  expect(second.revision).toBe(3); expect(second.verification).toBe('新的原生回执验证')
  await expect(f.store.finish(a.taskId, 1, report, '过期请求', f.exec)).rejects.toThrow('Stale task revision')
})

test('begin accepts list-shaped notes and named design fields, preserving their text in a strict PLAN', async () => {
  const f = await fixture()
  const a = await f.store.begin('budget', {
    requirements: ['导入表格', '导出明细'], design: { layout: '单栏', interaction: '点击预览' },
    steps: ['解析', { title: '导出', state: 'pending' }], acceptance: '预览可读',
  }, f.exec)
  const saved = (await f.store.get(a.taskId, f.exec)).record
  expect(saved.plan).toEqual({
    title: 'budget', requirements: '导入表格\n导出明细', design: 'layout: 单栏\ninteraction: 点击预览',
    steps: ['解析', '导出 (pending)'], acceptance: ['预览可读'], progress: '尚未记录进度',
  })
  expect(decodePlan(encodePlan(saved))).toEqual(saved)
  await expect(f.store.begin('bad', { ...plan, requirements: ['ok', ''] }, f.exec)).rejects.toThrow('requirements')
  await expect(f.store.begin('bad', { ...plan, progress: [23] }, f.exec)).rejects.toThrow('progress')
})

test('progress-only updates retain other fields, are retryable and keep revision protection', async () => {
  const f = await fixture()
  const a = await f.store.begin('progress', { ...plan, progress: ['已设计'] }, f.exec)
  const b = await f.store.update(a.taskId, 1, { progress: ['已实现', '待验收'] }, 'active', f.exec)
  expect(b.revision).toBe(2)
  expect(await f.store.update(a.taskId, 1, { progress: ['已实现', '待验收'] }, 'active', f.exec)).toEqual(b)
  await expect(f.store.update(a.taskId, 1, { progress: '旧进度' }, 'active', f.exec)).rejects.toThrow('Stale')
  for (const bad of [{}, { typo: 'oops' }, { title: '' }, { acceptance: [] }, { steps: [null] }]) {
    await expect(f.store.update(a.taskId, 2, bad, 'active', f.exec)).rejects.toThrow()
  }
  const saved = (await f.store.get(a.taskId, f.exec)).record
  expect(saved.plan).toEqual({ ...plan, progress: '已实现\n待验收' })
  expect(saved.revision).toBe(2)
})

test('a progress note alone cannot resume a failed or cancelled task', async () => {
  const f = await fixture()
  const a = await f.store.begin('paused', plan, f.exec)
  await f.store.update(a.taskId, 1, { progress: '已取消' }, 'cancelled', f.exec)
  const note = await f.store.update(a.taskId, 2, { progress: '已记录原因' }, undefined, f.exec)
  expect(note.status).toBe('cancelled')
  await expect(f.store.finish(a.taskId, 3, report, '未验证', f.exec)).rejects.toThrow('explicitly resume')
})

test('one-based check references bind to exact criteria and cannot silently remap evidence', async () => {
  const f = await fixture()
  const a = await f.store.begin('coverage', { ...plan, acceptance: ['导入', '导出'] }, f.exec)
  const first = { criterionIndex: 1, status: 'reported-pass', evidence: '表格已导入' }
  const second = { criterionIndex: 2, status: 'unverified', evidence: '尚未导出' }
  for (const wrong of [first, { ...second, criterionIndex: 3 }, { ...second, criterionIndex: 0 },
    { ...second, criterion: '导入' }, { ...second, status: ['reported-pass'] }]) {
    await expect(f.store.finish(a.taskId, 1, { ...report, checks: [first, wrong] }, '未验证', f.exec)).rejects.toThrow()
  }
  expect((await f.store.get(a.taskId, f.exec)).ready.content).toBeUndefined()
  const result = await f.store.finish(a.taskId, 1, { ...report, checks: [second, first], git: { pushed: false } }, '未验证', f.exec)
  expect(result.readyValid).toBe(true)
  const saved = await f.store.get(a.taskId, f.exec)
  expect(saved.record.delivery?.report.git).toBe('pushed: false')
  expect(saved.record.delivery?.report.checks).toEqual([
    { criterion: '导出', status: 'unverified', evidence: '尚未导出' },
    { criterion: '导入', status: 'reported-pass', evidence: '表格已导入' },
  ])
})

test('cancellation during a document list must propagate even on the last item', async () => {
  const f = await fixture()
  await f.store.begin('interrupted', plan, f.exec)
  const controller = new AbortController()
  const reason = new Error('Host cancelled this tool')
  f.store.get = async () => {
    controller.abort(reason)
    throw reason
  }
  await expect(f.store.list({ ...f.exec, signal: controller.signal })).rejects.toBe(reason)
})

test('a cancelled document list never starts another filesystem request', async () => {
  const f = await fixture()
  const controller = new AbortController()
  const reason = new Error('Host already cancelled')
  controller.abort(reason)
  let requests = 0
  f.ctx.fs.lstat = async () => { requests++; throw new Error('unexpected read') }
  await expect(f.store.list({ ...f.exec, signal: controller.signal })).rejects.toBe(reason)
  expect(requests).toBe(0)
})
