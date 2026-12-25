import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import AgentRegistry, { type Agent } from '@deepseek-ai/dsh-agent'
import LocalFileSystem from '@deepseek-ai/dsh-fs-local'
import LocalJobRegistry from '@deepseek-ai/dsh-jobs-local'
import { ToolCallId, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { createScope, type Scope } from '@deepseek-ai/dsh-scope'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime, { defineTool, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import { afterEach, describe, expect, test } from 'vitest'
import * as ProjectOps from '../src/index.ts'

const roots: string[] = []
const signal = new AbortController().signal
const platformExecutor = process.platform === 'win32' ? 'pwsh' : 'bash'

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-project-ops-'))
  roots.push(root)
  writeFileSync(join(root, 'package.json'), JSON.stringify({
    packageManager: 'pnpm@11.7.0',
    scripts: { verify: 'node -e "process.exit(0)"' },
  }))
  return root
}

function agent(cwd: string, id = 'project-ops-agent'): Agent {
  return {
    id: id as SessionId,
    session: { id: id as SessionId, header: { cwd } },
  } as unknown as Agent
}

async function setup(cwd: string) {
  const ctx = new Context()
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(LocalJobRegistry, {})
  ctx.jobs.attachController('project-ops-test')
  await ctx.plugin(SystemPrompt, {})
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(LocalFileSystem, { cwd, diffBasisMaxBytes: 1024 * 1024 })
  const fiber = await ctx.plugin(ProjectOps)
  return { ctx, fiber }
}

/**
 * Same native stack as {@link setup}, minus the Jobs service: this is the real
 * cordis activation boundary a reduced Host presents, not a hand-passed undefined.
 */
async function setupWithoutJobs(cwd: string) {
  const ctx = new Context()
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(SystemPrompt, {})
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(LocalFileSystem, { cwd, diffBasisMaxBytes: 1024 * 1024 })
  const fiber = await ctx.plugin(ProjectOps)
  return { ctx, fiber }
}

function registerAgent(ctx: Context, owner: Agent): void {
  Object.defineProperty(owner, 'ctx', { configurable: true, value: ctx })
  ctx.agents.register(owner)
}

function call(ctx: Context, owner: Agent, name: string, arguments_: unknown, callId = 'outer') {
  return ctx.tools.execute({
    callId: ToolCallId(callId),
    name,
    arguments: arguments_,
    agent: owner,
    signal,
  })
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('Project Ops Cordis plugin', () => {
  test('document tools repair mismatched reviews without publishing, then accept a numbered retry', async () => {
    const cwd = workspace()
    const { ctx, fiber } = await setup(cwd)
    const owner = agent(cwd)
    registerAgent(ctx, owner)
    const write = (args: unknown, id: string) => call(ctx, owner, 'missher_project_ops_document_write', args, id)
    const data = { title: '导出', requirements: ['生成表格'], design: { format: 'csv' }, steps: ['导出'], acceptance: ['下载', '预览'] }
    try {
      const created = await write({ action: 'begin', slug: 'Export_CSV', data }, 'begin')
      expect(created.isError).toBe(false)
      const { taskId } = (created as { value: { taskId: string } }).value
      expect(taskId).toContain('-export-csv-')
      const updated = await write({ action: 'update', taskId, expectedRevision: 1, data: { progress: ['已导出'] } }, 'update')
      expect(updated).toMatchObject({ isError: false, value: { revision: 2, criteria: [
        { criterionIndex: 1, criterion: '下载' }, { criterionIndex: 2, criterion: '预览' },
      ] } })
      const finish = { action: 'finish', taskId, expectedRevision: 2 }
      const report = { implementation: '已导出', artifacts: ['C:\\报表\\年度 明细.csv'], git: '未提交', release: '未发布', installation: '未安装', limitations: [], rollback: '移除导出文件' }
      const first = { criterionIndex: 1, status: 'reported-pass', evidence: '下载成功' }
      const missing = await write({ ...finish, data: { ...report, checks: [first] } }, 'missing')
      expect(missing).toMatchObject({ isError: false, value: { status: 'needs_checks', recorded: false, taskId, expectedRevision: 2 } })
      const read = () => call(ctx, owner, 'missher_project_ops_document_read', { taskId }, 'read')
      expect(await read()).toMatchObject({ value: { status: 'active', revision: 2, readyMarkdown: null, plan: { title: '导出', progress: '已导出' } } })
      const second = { criterionIndex: 2, status: 'unverified', evidence: '未打开' }
      const fixed = await write({ ...finish, data: { ...report, checks: [first, second] } }, 'fixed')
      expect(fixed).toMatchObject({ isError: false, value: { recorded: true, revision: 3, readyValid: true } })
      expect(await read()).toMatchObject({ value: { readyMarkdown: expect.stringContaining('C:\\报表\\年度 明细.csv') } })
      const stale = await write({ ...finish, expectedRevision: 1, data: { checks: [] } }, 'stale')
      expect(stale.isError).toBe(true)
    } finally { await fiber.dispose() }
  })

  test.each(['success', 'failure'] as const)('forwards nested contexts and only a successful turn conclusion: %s', async outcome => {
    const cwd = workspace()
    const { ctx, fiber } = await setup(cwd)
    const owner = agent(cwd)
    registerAgent(ctx, owner)
    const contexts = ['first instruction', 'second instruction'].map(text => createUserMessage({
      content: [{ type: 'text' as const, text }], source: { kind: 'plugin' as const, plugin: 'project-ops-fixture' },
    }))
    ctx.tools.register(defineTool({
      name: platformExecutor,
      description: 'Native execution metadata fixture.',
      parameters: { command: { type: 'string', required: true } },
      output: { schema: { type: 'object', additionalProperties: true }, render: () => [{ type: 'text', text: 'fixture output' }] },
      async execute(_args, exec) {
        for (const context of contexts) exec.deferContext(context)
        exec.concludeTurn()
        if (outcome === 'failure') throw new Error('native fixture failed after deferring context')
        return { kind: 'foreground', exitCode: 0 }
      },
    }))
    try {
      const listed = await call(ctx, owner, 'missher_project_ops_task_list', {})
      const task = (listed as { value: { tasks: { id: string; manifestDigest: string }[] } }).value.tasks[0]!
      const result = await call(ctx, owner, 'missher_project_ops_task_run', { taskId: task.id, manifestDigest: task.manifestDigest })
      expect(result.additionalContexts).toEqual(contexts)
      expect(result.concludesTurn).toBe(outcome === 'success' ? true : undefined)
      expect((result as { value: { receipt: { outcome: string } } }).value.receipt.outcome)
        .toBe(outcome === 'success' ? 'succeeded' : 'failed')
    } finally { await fiber.dispose() }
  })

  test('registers the six existing tools plus doctor and removes them on disposal', async () => {
    const { ctx, fiber } = await setup(workspace())
    const names = ctx.tools.schemas().map(tool => tool.name).filter(name => name.startsWith('missher_project_ops_'))

    expect(names).toEqual([
      'missher_project_ops_document_read',
      'missher_project_ops_document_write',
      'missher_project_ops_task_list',
      'missher_project_ops_task_plan',
      'missher_project_ops_task_run',
      'missher_project_ops_task_collect',
      'missher_project_ops_verification_gate',
      'missher_project_ops_capability_search',
      'missher_project_ops_doctor',
    ])
    await fiber.dispose()
    expect(ctx.tools.schemas().some(tool => tool.name.startsWith('missher_project_ops_'))).toBe(false)
  })

  test('registers automatic Agent onboarding in the native system prompt', async () => {
    const { ctx, fiber } = await setup(workspace())
    const assembled = await ctx.systemPrompt.assemble()
    const section = assembled.sections.find(row => row.name === 'missher-project-ops:agent-guidance')
    expect(section?.text).toContain('missher_project_ops_task_plan')
    expect(section?.text).toContain('missher_project_ops_verification_gate')
    await fiber.dispose()
    const after = await ctx.systemPrompt.assemble()
    expect(after.sections.some(row => row.name === 'missher-project-ops:agent-guidance')).toBe(false)
  })

  test('derives the Session cwd and rejects a stale digest before shell dispatch', async () => {
    const cwd = workspace()
    const { ctx } = await setup(cwd)
    const owner = agent(cwd)
    let nestedCalls = 0
    ctx.tools.register(defineTool({
      name: platformExecutor,
      description: 'Test shell.',
      parameters: platformExecutor === 'bash'
        ? {
            command: { type: 'string', required: true },
            description: { type: 'string', required: true },
            workdir: { type: 'string' },
          }
        : { command: { type: 'string', required: true } },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render: () => [{ type: 'text', text: 'ran' }],
      },
      async execute() {
        nestedCalls += 1
        return { kind: 'foreground', exitCode: 0 }
      },
    }))

    const listed = await call(ctx, owner, 'missher_project_ops_task_list', {})
    expect(listed.isError).toBe(false)
    const task = (listed as { value: { tasks: { id: string; manifestDigest: string }[] } }).value.tasks[0]!
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({
      packageManager: 'pnpm@11.7.0',
      scripts: { verify: 'changed' },
    }))

    const stale = await call(ctx, owner, 'missher_project_ops_task_run', {
      taskId: task.id,
      manifestDigest: task.manifestDigest,
    })
    expect(stale.isError).toBe(true)
    expect(stale.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('manifest changed') })
    expect(nestedCalls).toBe(0)
  })

  test('nested-dispatches through the visible shell with the outer identity and returns a receipt', async () => {
    const cwd = workspace()
    const { ctx } = await setup(cwd)
    const owner = agent(cwd)
    registerAgent(ctx, owner)
    let nested: ToolRunContext | undefined
    let nestedArgs: unknown
    ctx.tools.register(defineTool({
      name: platformExecutor,
      description: 'Test shell.',
      parameters: platformExecutor === 'bash'
        ? {
            command: { type: 'string', required: true },
            description: { type: 'string', required: true },
            workdir: { type: 'string' },
          }
        : { command: { type: 'string', required: true } },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render: () => [{ type: 'text', text: 'task output' }],
      },
      async execute(args, exec) {
        nested = exec
        nestedArgs = args
        return { kind: 'foreground', exitCode: 0 }
      },
    }))
    const listed = await call(ctx, owner, 'missher_project_ops_task_list', {})
    const task = (listed as { value: { tasks: { id: string; manifestDigest: string }[] } }).value.tasks[0]!

    const ran = await call(ctx, owner, 'missher_project_ops_task_run', {
      taskId: task.id,
      manifestDigest: task.manifestDigest,
    }, 'outer-call')

    expect(ran.isError).toBe(false)
    expect(nested).toMatchObject({
      agent: owner,
      callId: 'outer-call:project-ops:1',
      rootCallId: 'outer-call',
      signal,
    })
    expect(nested?.parent).toBeDefined()
    expect(nestedArgs).toMatchObject(platformExecutor === 'bash'
      ? { workdir: realpathSync(cwd), description: 'Run declared project task' }
      : { command: expect.any(String) })
    expect(ran.content.at(-1)).toMatchObject({ type: 'text', text: expect.stringContaining('"outcome": "succeeded"') })
  })

  test('plans affected workspace checks through the model tool', async () => {
    const cwd = workspace()
    writeFileSync(join(cwd, 'package.json'), JSON.stringify({
      packageManager: 'pnpm@11.7.0',
      workspaces: ['packages/*'],
      scripts: { test: 'node -e "process.exit(0)"' },
    }))
    mkdirSync(join(cwd, 'packages', 'app'), { recursive: true })
    writeFileSync(join(cwd, 'packages', 'app', 'package.json'), JSON.stringify({
      name: '@test/app',
      scripts: { test: 'node -e "process.exit(0)"', dev: 'node server.js' },
    }))
    const { ctx } = await setup(cwd)
    const owner = agent(cwd)

    const planned = await call(ctx, owner, 'missher_project_ops_task_plan', {
      changedFiles: ['packages/app/src/index.ts'],
      goal: 'verify',
    })

    expect(planned.isError).toBe(false)
    expect((planned as { value: { planDigest: string; tasks: { id: string }[] } }).value).toMatchObject({
      planDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
      tasks: [
        { id: 'package@packages/app:test' },
        { id: 'package:test' },
      ],
    })
  })

  test('auto mode waits briefly for a background job and returns a terminal receipt', async () => {
    const cwd = workspace()
    const { ctx } = await setup(cwd)
    const owner = agent(cwd)
    registerAgent(ctx, owner)
    ctx.tools.register(defineTool({
      name: platformExecutor,
      description: 'Background-capable test shell.',
      parameters: {
        command: { type: 'string', required: true },
        description: { type: 'string', required: true },
        workdir: { type: 'string' },
        run_in_background: { type: 'boolean' },
      },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render: () => [{ type: 'text', text: 'started' }],
      },
      async execute(args, exec) {
        if (args.run_in_background !== true) return { kind: 'foreground', exitCode: 0 }
        return {
          kind: 'background',
          jobId: ctx.jobs.start({
            kind: platformExecutor,
            label: args.command,
            ...(exec.agent === undefined ? {} : { owner: exec.agent.session.id }),
            run: job => { job.append('short task output'); return { cancel() {}, done: Promise.resolve({ status: 'completed', detail: 'exit code: 0' }) } },
          }),
        }
      },
    }))
    const listed = await call(ctx, owner, 'missher_project_ops_task_list', {})
    const task = (listed as { value: { tasks: { id: string; manifestDigest: string }[] } }).value.tasks[0]!

    const ran = await call(ctx, owner, 'missher_project_ops_task_run', {
      taskId: task.id,
      manifestDigest: task.manifestDigest,
      mode: 'auto',
      waitMs: 100,
    })

    expect(ran.isError).toBe(false)
    expect((ran as { value: { receipt: { executionMode: string; outcome: string; jobId: string } } }).value.receipt)
      .toMatchObject({ executionMode: 'background', outcome: 'succeeded', jobId: `${platformExecutor}-1` })
    expect(ran.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('short task output') })
  })

  test.each(['auto', 'foreground'] as const)('collects owner-fenced background or promoted work: %s', async mode => {
    const cwd = workspace()
    const { ctx } = await setup(cwd)
    const owner = agent(cwd)
    const stranger = agent(cwd, 'project-ops-stranger')
    registerAgent(ctx, owner)
    registerAgent(ctx, stranger)
    let finish!: (value: { status: 'completed'; detail: string }) => void
    const done = new Promise<{ status: 'completed'; detail: string }>(resolve => { finish = resolve })
    let output = 'first output'
    ctx.tools.register(defineTool({
      name: platformExecutor,
      description: 'Background-capable test shell.',
      parameters: {
        command: { type: 'string', required: true },
        description: { type: 'string', required: true },
        workdir: { type: 'string' },
        run_in_background: { type: 'boolean' },
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: () => [{ type: 'text', text: 'started' }] },
      async execute(args, exec) {
        return {
          kind: mode === 'foreground' ? 'promoted' : 'background',
          jobId: ctx.jobs.start({
            kind: platformExecutor,
            label: args.command,
            ...(exec.agent === undefined ? {} : { owner: exec.agent.session.id }),
            run: job => { job.append(output); return { cancel() {}, done: done.then(value => { job.append(output); return value }) } },
          }),
        }
      },
    }))
    const listed = await call(ctx, owner, 'missher_project_ops_task_list', {})
    const task = (listed as { value: { tasks: { id: string; manifestDigest: string }[] } }).value.tasks[0]!
    const ran = await call(ctx, owner, 'missher_project_ops_task_run', {
      taskId: task.id,
      manifestDigest: task.manifestDigest,
      mode,
      waitMs: 1,
    })
    const running = (ran as { value: { receipt: {
      jobId: string; nestedCallId: string; startedAt: string; outcome: string
    } } }).value.receipt
    expect(running).toMatchObject({ outcome: 'running', jobId: `${platformExecutor}-1` })

    const foreign = await call(ctx, stranger, 'missher_project_ops_task_collect', {
      taskId: task.id,
      manifestDigest: task.manifestDigest,
      jobId: running.jobId,
      nestedCallId: running.nestedCallId,
      startedAt: running.startedAt,
      waitMs: 1,
    })
    expect(foreign.isError).toBe(true)

    const forged = await call(ctx, owner, 'missher_project_ops_task_collect', {
      taskId: task.id, manifestDigest: task.manifestDigest, jobId: running.jobId,
      nestedCallId: 'forged', startedAt: running.startedAt,
    })
    expect(forged.isError).toBe(true)

    output = 'final output'
    finish({ status: 'completed', detail: 'exit code: 0' })
    const collected = await call(ctx, owner, 'missher_project_ops_task_collect', {
      taskId: task.id,
      manifestDigest: task.manifestDigest,
      jobId: running.jobId,
      nestedCallId: running.nestedCallId,
      startedAt: running.startedAt,
      waitMs: 100,
    })
    expect(collected.isError).toBe(false)
    expect((collected as { value: { receipt: { outcome: string } } }).value.receipt.outcome).toBe('succeeded')
    expect(collected.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('final output') })
  })

  test('refuses explicit background mode before dispatch when shell background is unavailable', async () => {
    const cwd = workspace()
    const { ctx } = await setup(cwd)
    const owner = agent(cwd)
    let nestedCalls = 0
    ctx.tools.register(defineTool({
      name: platformExecutor,
      description: 'Foreground-only shell.',
      parameters: {
        command: { type: 'string', required: true },
        description: { type: 'string', required: true },
        workdir: { type: 'string' },
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: () => [{ type: 'text', text: 'ran' }] },
      async execute() {
        nestedCalls += 1
        return { kind: 'foreground', exitCode: 0 }
      },
    }))
    const listed = await call(ctx, owner, 'missher_project_ops_task_list', {})
    const task = (listed as { value: { tasks: { id: string; manifestDigest: string }[] } }).value.tasks[0]!

    const result = await call(ctx, owner, 'missher_project_ops_task_run', {
      taskId: task.id,
      manifestDigest: task.manifestDigest,
      mode: 'background',
    })

    expect(result.isError).toBe(true)
    expect(result.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('background execution is unavailable') })
    expect(nestedCalls).toBe(0)
  })

  test('recomputes the plan and passes only fresh execution receipts through the gate tool', async () => {
    const cwd = workspace()
    const { ctx } = await setup(cwd)
    const owner = agent(cwd)
    ctx.tools.register(defineTool({
      name: platformExecutor,
      description: 'Foreground verification shell.',
      parameters: {
        command: { type: 'string', required: true },
        description: { type: 'string', required: true },
        workdir: { type: 'string' },
      },
      output: { schema: { type: 'object', additionalProperties: true }, render: () => [{ type: 'text', text: 'verified' }] },
      async execute() { return { kind: 'foreground', exitCode: 0 } },
    }))
    const planned = await call(ctx, owner, 'missher_project_ops_task_plan', {
      changedFiles: ['src/index.ts'],
      goal: 'verify',
    })
    const plan = (planned as { value: { planDigest: string; tasks: { id: string; manifestDigest: string }[] } }).value
    const task = plan.tasks[0]!
    const ran = await call(ctx, owner, 'missher_project_ops_task_run', {
      taskId: task.id,
      manifestDigest: task.manifestDigest,
      mode: 'foreground',
    })
    const receipt = (ran as { value: { receipt: unknown } }).value.receipt

    const gated = await call(ctx, owner, 'missher_project_ops_verification_gate', {
      changedFiles: ['src/index.ts'],
      goal: 'verify',
      planDigest: plan.planDigest,
      receipts: [receipt],
    })

    expect(gated.isError).toBe(false)
    expect((gated as { value: { verdict: string } }).value.verdict).toBe('passed')
    mkdirSync(join(cwd, 'src'))
    writeFileSync(join(cwd, 'src', 'index.ts'), 'export const changed = true\n')
    const stale = await call(ctx, owner, 'missher_project_ops_verification_gate', {
      changedFiles: ['src/index.ts'], goal: 'verify', planDigest: plan.planDigest, receipts: [receipt],
    })
    expect(stale.isError).toBe(false)
    expect((stale as { value: { verdict: string } }).value.verdict).toBe('stale')
  })

  test('searches only tools visible to the calling Agent scope', async () => {
    const cwd = workspace()
    const { ctx } = await setup(cwd)
    ctx.tools.register(defineTool({
      name: 'secret_probe',
      description: 'Secret capability probe.',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      async execute() { return 'secret' },
    }))
    const owner = agent(cwd, 'scoped-project-ops-agent')
    let scope!: Scope
    await ctx.plugin(Object.assign((inner: Context) => { scope = createScope(inner, owner) }, {
      inject: ['systemPrompt', 'tools'],
    }))
    scope.ctx.tools.restrict({ deny: ['secret_probe'] })

    const searched = await call(ctx, owner, 'missher_project_ops_capability_search', { query: 'secret', limit: 10 })

    expect(searched.isError).toBe(false)
    expect((searched as { value: { matches: { id: string }[] } }).value.matches).toEqual([])
  })

  test('loads on a Host without the native Jobs service and reports only that half as disabled', async () => {
    const cwd = workspace()
    const { ctx, fiber } = await setupWithoutJobs(cwd)
    const owner = agent(cwd)
    registerAgent(ctx, owner)
    // The shell DOES expose the background parameter here: Jobs is the only
    // missing capability, so the reported reason must name the Jobs service and
    // not the shell parameter (the two are covered separately below).
    ctx.tools.register(defineTool({
      name: platformExecutor,
      description: 'Shell with background execution but no Jobs service.',
      parameters: { command: { type: 'string', required: true }, workdir: { type: 'string' }, run_in_background: { type: 'boolean' } },
      output: { schema: { type: 'object', additionalProperties: true }, render: () => [{ type: 'text', text: 'ran' }] },
      async execute() { return { kind: 'foreground', exitCode: 0 } },
    }))

    // The plugin activated: every tool is registered even though Jobs is absent.
    expect(fiber).toBeDefined()
    const listed = await call(ctx, owner, 'missher_project_ops_task_list', {})
    expect(listed.isError).toBe(false)

    const doctor = await call(ctx, owner, 'missher_project_ops_doctor', {})
    const report = (doctor as { value: { foreground: boolean; background: boolean; cancellation: boolean; notes: string[]; scope: string } }).value
    expect(report.foreground).toBe(true)
    expect(report.background).toBe(false)
    expect(report.cancellation).toBe(false)
    expect(report.scope).toBe('available')
    expect(report.notes.join(' ')).toContain('dsh-jobs')

    // Background work is refused with the reason, never with a TypeError.
    const task = (listed as { value: { tasks: { id: string; manifestDigest: string }[] } }).value.tasks[0]!
    const refused = await call(ctx, owner, 'missher_project_ops_task_run', {
      taskId: task.id, manifestDigest: task.manifestDigest, mode: 'background',
    })
    expect(refused.isError).toBe(true)
    expect(refused.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('background execution is unavailable') })
    expect(refused.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('dsh-jobs') })

    // A foreign job id stays behind the ownership fence: the evidence check runs
    // before the capability check, so an unknown job is never reported as a mere
    // capability gap.
    const foreign = await call(ctx, owner, 'missher_project_ops_task_collect', {
      taskId: task.id, manifestDigest: task.manifestDigest, jobId: 'bash-1',
      nestedCallId: 'outer:project-ops:1', startedAt: new Date().toISOString(),
    })
    expect(foreign.isError).toBe(true)
    expect(foreign.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('does not belong to this Project Ops dispatch') })
  })

  test('refuses background mode naming the missing shell parameter when Jobs is available', async () => {
    const cwd = workspace()
    const { ctx } = await setup(cwd)
    const owner = agent(cwd, 'missing-shell-parameter')
    registerAgent(ctx, owner)
    // Jobs is present here; only the shell cannot run in the background.
    ctx.tools.register(defineTool({
      name: platformExecutor,
      description: 'Foreground-only shell.',
      parameters: { command: { type: 'string', required: true }, workdir: { type: 'string' } },
      output: { schema: { type: 'object', additionalProperties: true }, render: () => [{ type: 'text', text: 'ran' }] },
      async execute() { return { kind: 'foreground', exitCode: 0 } },
    }))
    const listed = await call(ctx, owner, 'missher_project_ops_task_list', {})
    const task = (listed as { value: { tasks: { id: string; manifestDigest: string }[] } }).value.tasks[0]!

    const refused = await call(ctx, owner, 'missher_project_ops_task_run', {
      taskId: task.id, manifestDigest: task.manifestDigest, mode: 'background',
    })
    expect(refused.isError).toBe(true)
    expect(refused.content[0]).toMatchObject({ type: 'text',
      text: expect.stringContaining('does not expose run_in_background') })

    const doctor = await call(ctx, owner, 'missher_project_ops_doctor', {})
    const report = (doctor as { value: { background: boolean; notes: string[] } }).value
    expect(report.background).toBe(false)
    expect(report.notes.join(' ')).toContain('run_in_background')
  })

  test('keeps a promoted native job id, and collecting it reports the missing Jobs service', async () => {
    const cwd = workspace()
    const { ctx } = await setupWithoutJobs(cwd)
    const owner = agent(cwd, 'promoted-without-jobs')
    registerAgent(ctx, owner)
    ctx.tools.register(defineTool({
      name: platformExecutor,
      description: 'Shell that promotes a long foreground call.',
      parameters: { command: { type: 'string', required: true }, workdir: { type: 'string' }, run_in_background: { type: 'boolean' } },
      output: { schema: { type: 'object', additionalProperties: true }, render: () => [{ type: 'text', text: 'still running' }] },
      async execute() { return { kind: 'promoted', jobId: 'bash-7', status: 'running' } },
    }))
    const listed = await call(ctx, owner, 'missher_project_ops_task_list', {})
    const task = (listed as { value: { tasks: { id: string; manifestDigest: string }[] } }).value.tasks[0]!

    const result = await call(ctx, owner, 'missher_project_ops_task_run', {
      taskId: task.id, manifestDigest: task.manifestDigest, mode: 'foreground',
    })
    const value = (result as { value: { nestedContent: { text?: string }[]; receipt: { jobId?: string; outcome: string; executionMode: string; nestedCallId: string; startedAt: string } } }).value
    // The native job is still the Host's: its id survives, the outcome is not a
    // success, and the follow-up path is named instead of silently lost.
    expect(value.receipt.jobId).toBe('bash-7')
    expect(value.receipt.outcome).toBe('running')
    expect(value.receipt.executionMode).toBe('background')
    expect(value.nestedContent.map(block => block.text ?? '').join(' ')).toContain('job_output')

    // This plugin dispatched the job, so the ownership fence passes and the
    // refusal is the capability gap itself.
    const collected = await call(ctx, owner, 'missher_project_ops_task_collect', {
      taskId: task.id, manifestDigest: task.manifestDigest, jobId: value.receipt.jobId,
      nestedCallId: value.receipt.nestedCallId, startedAt: value.receipt.startedAt,
    })
    expect(collected.isError).toBe(true)
    expect(collected.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('background collection is unavailable') })
    expect(collected.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('dsh-jobs') })
  })

  test('uses the scoped registry for task discovery and capability search without schemas()', async () => {
    const cwd = workspace()
    const { ctx } = await setup(cwd)
    const owner = agent(cwd, 'scoped-registry')
    registerAgent(ctx, owner)
    const seen: unknown[] = []
    Object.defineProperties(ctx.tools, {
      schemas: { value: undefined, configurable: true },
      getAll: { value: (scope: Agent) => {
        seen.push(scope)
        return [ctx.tools.get('missher_project_ops_task_plan', scope)!]
      }, configurable: true },
    })
    const listed = await call(ctx, owner, 'missher_project_ops_task_list', {})
    expect(listed.isError).toBe(false)
    const searched = await call(ctx, owner, 'missher_project_ops_capability_search', { query: 'missher_project_ops_task_plan' })
    expect(searched.isError).toBe(false)
    expect(JSON.stringify(searched)).toContain('missher_project_ops_task_plan')
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every(scope => scope === owner)).toBe(true)
  })

  test('reports a reduced tool registry precisely instead of failing with a TypeError', async () => {
    const cwd = workspace()
    const { ctx } = await setup(cwd)
    const owner = agent(cwd, 'reduced-registry')
    registerAgent(ctx, owner)
    // Shadow the prototype method with an undefined own property: the service is
    // present but not fully usable, which is exactly what the probe must survive.
    Object.defineProperty(ctx.tools, 'schemas', { value: undefined, configurable: true })

    const doctor = await call(ctx, owner, 'missher_project_ops_doctor', {})
    expect(doctor.isError).toBe(false)
    const report = (doctor as { value: { scope: string; notes: string[] } }).value
    expect(report.scope).toBe('unavailable')
    expect(report.notes.join(' ')).toContain('tool registry')
    expect(report.notes.join(' ')).toContain('schemas')

    // Every other tool reports the same core gap rather than an internal error.
    const listed = await call(ctx, owner, 'missher_project_ops_task_list', {})
    expect(listed.isError).toBe(true)
    expect(listed.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('tool registry') })
  })

  test('reports a reduced FileSystem service precisely instead of failing with a TypeError', async () => {
    const cwd = workspace()
    const { ctx } = await setup(cwd)
    const owner = agent(cwd, 'reduced-filesystem')
    registerAgent(ctx, owner)
    Object.defineProperty(ctx.fs, 'lstat', { value: undefined, configurable: true })

    const doctor = await call(ctx, owner, 'missher_project_ops_doctor', {})
    expect(doctor.isError).toBe(false)
    const report = (doctor as { value: { scope: string; notes: string[] } }).value
    expect(report.scope).toBe('unavailable')
    expect(report.notes.join(' ')).toContain('FileSystem service does not expose lstat')

    const listed = await call(ctx, owner, 'missher_project_ops_task_list', {})
    expect(listed.isError).toBe(true)
    expect(listed.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('FileSystem service does not expose lstat') })
  })
})

test('document tool cards use the same name as the session header', async () => {
  const cwd = workspace()
  const { ctx, fiber } = await setup(cwd)
  const owner = agent(cwd)
  registerAgent(ctx, owner)
  try {
    const read = ctx.tools.get('missher_project_ops_document_read', owner)
    const write = ctx.tools.get('missher_project_ops_document_write', owner)
    const finish = { action: 'finish', data: {} }
    expect(read?.presentCall?.({})).toMatchObject({ title: '项目文件 · 查看方案 / 查看交付' })
    expect(write?.presentCall?.({ action: 'begin', data: {} })).toMatchObject({ title: '项目文件 · 维护方案' })
    expect(write?.presentCall?.(finish)).toMatchObject({ title: '项目文件 · 记录交付' })
    expect(write?.presentResult?.(finish, { isError: false, content: [], meta: 'needs_checks' })).toMatchObject({ title: '项目文件 · 待补验收项' })
  } finally { await fiber.dispose() }
})
