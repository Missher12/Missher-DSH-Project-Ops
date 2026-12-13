import { RECEIPT_SCHEMA } from './receipt-schema.ts'
import type { ExecutionReceipt } from './contracts.ts'
import type { Context } from '@deepseek-ai/cordis'
import { defineTool, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { ProjectOpsService } from './project-ops.ts'
import { DocumentStore } from './document-store.ts'
import { CheckCoverageError, numberedCriteria } from './document-input.ts'

/** Explicit development-task lifecycle; no turn-end or shell-exit completion hook. */
export function registerDocumentTools(ctx: Context, service: ProjectOpsService<ToolRunContext>): void {
  const store = new DocumentStore(ctx)
  ctx.tools.register(defineTool({
    name: 'missher_project_ops_document_read',
    description: 'Project Ops: list current Session development tasks, or read one PLAN and its checked READY. Read before resuming or retrying. Ordinary questions need no task documents.',
    parameters: { taskId: { type: 'string' } },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }] },
    async execute(args, exec) {
      if (args.taskId === undefined) return { tasks: await store.list(exec) }
      const saved = await store.get(args.taskId, exec)
      return { ...store.planSummary(saved.record, saved.readyValid), plan: { ...saved.record.plan }, planMarkdown: saved.plan.content!, readyMarkdown: saved.readyValid ? saved.ready.content! : null }
    },
    presentCall: () => ({ card: 'generic', title: 'Project Ops · 查看方案 / 查看交付' }),
  }))
  ctx.tools.register(defineTool({
    name: 'missher_project_ops_document_write',
    description: 'Maintain a development PLAN or record a delivery review. Continue authorized work after begin. Update only changed fields. Explicitly resume failed/cancelled tasks with status active. For finish use each returned criterionIndex once. needs_checks means nothing was saved. Correct checks and resubmit. Evidence is a report only. Never pushes Git or calls a model.',
    parameters: {
      action: { type: 'string', enum: ['begin', 'update', 'finish'], required: true },
      slug: { type: 'string', description: 'Begin only, 1-48 ASCII letters, digits or hyphens. Start with a letter or digit.' },
      taskId: { type: 'string', description: 'Exact taskId returned by begin/read; required for update/finish.' },
      expectedRevision: { type: 'integer', description: 'Revision read from PLAN, required for update/finish.' },
      status: { type: 'string', enum: ['active', 'failed', 'cancelled'], description: 'Update only; cancellation/failure never means complete.' },
      data: {
        type: 'object', required: true, additionalProperties: true,
        description: 'Begin with title, requirements, design, steps[], acceptance[] and progress. Update accepts a patch such as {"progress":"Tests running"}. Finish with implementation, checks[{criterionIndex (1-based) or exact criterion, status:reported-pass|failed|unverified, evidence}], artifacts[], git, release, installation, limitations[] and rollback. Use text unless marked []. No secrets.',
      },
      verification: { type: 'object', additionalProperties: false, properties: { changedFiles: { type: 'array', items: { type: 'string' }, required: true }, goal: { type: 'string', enum: ['verify', 'build', 'all'], required: true }, planDigest: { type: 'string', required: true }, receipts: { type: 'array', items: RECEIPT_SCHEMA, required: true } }, description: 'Finish only: existing verification_gate arguments; missing evidence remains unverified.' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
      presentationMeta: (_args, value) => value.status === 'needs_checks' ? 'needs_checks' : null,
    },
    async execute(args, exec) {
      if (args.action === 'begin') {
        if (!args.slug && !args.data.title) throw new Error('请提供方案标题 data.title 或任务简称 slug')
        return store.begin(args.slug ?? 'task', args.data, exec)
      }
      if (!args.taskId || !Number.isSafeInteger(args.expectedRevision) || args.expectedRevision! < 1) throw new Error('taskId and expectedRevision from document_read are required')
      if (args.action === 'update') return store.update(args.taskId, args.expectedRevision!, args.data, args.status, exec)
      let verification = '未验证：未提供可核验的原生 Project Ops 回执；验收文字仅为会话报告。'
      if (args.verification !== undefined) {
        const gate = await service.gate(exec, { ...args.verification, goal: args.verification.goal as 'verify' | 'build' | 'all', receipts: args.verification.receipts as ExecutionReceipt[] })
        verification = `原生回执门：${gate.verdict}；planDigest=${gate.planDigest}；原因=${gate.reasonCodes.join(',') || '无'}。此结果核验文档写入前的源码快照，不代表发布、安装或其他平台通过。`
      }
      try {
        return { ...await store.finish(args.taskId, args.expectedRevision!, args.data, verification, exec), recorded: true }
      } catch (error) {
        if (!(error instanceof CheckCoverageError)) throw error
        return {
          status: 'needs_checks', recorded: false, taskId: args.taskId, expectedRevision: args.expectedRevision!,
          message: '未写入交付记录。请按下面的 criterionIndex 逐项填写 checks，每项一次。未验证的项目用 unverified 并说明原因，然后重新提交完整的 finish。',
          criteria: numberedCriteria(error.plan),
        }
      }
    },
    presentCall: args => ({ card: 'generic', title: `Project Ops · ${args.action === 'finish' ? '记录交付' : '维护方案'}` }),
    presentResult: (_args, result) => !result.isError && result.meta === 'needs_checks'
      ? { card: 'generic', title: 'Project Ops · 待补验收项', content: [{ type: 'text', text: '交付记录尚未保存，需按方案逐项核对。' }] }
      : undefined,
  }))
}
