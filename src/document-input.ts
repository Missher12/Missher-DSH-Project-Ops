import { rust } from './rust-core.ts'
import { parsePlan, parseReport, type DevelopmentPlan, type DeliveryReport } from './task-documents.ts'

// Only tool input is flexible. Files on disk always use the strict v1 format.
function fields(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('请在 data 中提供方案或交付记录对象')
  return value as Record<string, unknown>
}

function nonBlank(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`data.${field} 需要非空文字`)
  return value
}

// Models also send notes as lists and designs or release details as named fields.
// Preserve the keys and boolean values. Never coerce nested objects to strings.
function notes(value: unknown, field: string): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value) && value.length <= 80) return value.map(item => nonBlank(item, field)).join('\n')
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const entries = Object.entries(value)
    if (entries.length <= 80) return entries.map(([key, item]) => {
      const label = nonBlank(key, field)
      const content = typeof item === 'boolean' || typeof item === 'number' ? String(item) : nonBlank(item, field)
      return `${label}: ${content}`
    }).join('\n')
  }
  throw new Error(`data.${field} 需要文字、文字列表或简短的分项说明`)
}

function stepText(value: unknown): string {
  if (typeof value === 'string') return value
  const step = fields(value)
  if (Object.keys(step).some(key => key !== 'title' && key !== 'state')) throw new Error('请将 data.steps 的每一步写成一条文字')
  const title = nonBlank(step.title, 'steps')
  return step.state === undefined ? title : `${title} (${nonBlank(step.state, 'steps')})`
}

export function planInput(value: unknown, source: { slug: string } | { previous: DevelopmentPlan }): DevelopmentPlan {
  const data = fields(value)
  if ('previous' in source) {
    const keys = Object.keys(data)
    if (!keys.length || keys.some(key => !Object.hasOwn(source.previous, key))) {
      throw new Error('请在 data 中只提供要更新的方案字段，例如 progress')
    }
  }
  const previous = 'previous' in source ? source.previous : { title: source.slug, progress: '尚未记录进度' }
  const row: Record<string, unknown> = { ...previous, ...data }
  const steps = typeof row.steps === 'string' ? [row.steps] : row.steps
  return parsePlan({
    title: row.title,
    requirements: notes(row.requirements, 'requirements'),
    design: notes(row.design, 'design'),
    steps: Array.isArray(steps) && steps.length <= 80 ? steps.map(stepText) : steps,
    acceptance: typeof row.acceptance === 'string' ? [row.acceptance] : row.acceptance,
    progress: notes(row.progress, 'progress'),
  })
}

export function numberedCriteria(plan: DevelopmentPlan) {
  return plan.acceptance.map((criterion, i) => ({ criterionIndex: i + 1, criterion }))
}

/** A recoverable request for missing evidence. Never infer a match by position. */
export class CheckCoverageError extends Error {
  constructor(readonly plan: DevelopmentPlan) {
    super('Report every PLAN acceptance criterion exactly once')
  }
}

export function reportInput(value: unknown, plan: DevelopmentPlan): DeliveryReport {
  const row = fields(value)
  if (!Array.isArray(row.checks) || row.checks.length !== plan.acceptance.length) throw new CheckCoverageError(plan)
  const items = row.checks.map(fields)
  const refs = items.map(({ criterionIndex: index, criterion }) => {
    if (index !== undefined && (typeof index !== 'number' || !Number.isInteger(index) || index < 1 || index > plan.acceptance.length)) {
      throw new CheckCoverageError(plan)
    }
    if (criterion !== undefined && typeof criterion !== 'string') throw new CheckCoverageError(plan)
    return [index, criterion] as const
  })
  const order = rust<number[] | null>('coverage', [plan.acceptance, refs])
  if (order === null) throw new CheckCoverageError(plan)
  const remaining = new Set(plan.acceptance)
  const checks = items.map((check, i) => {
    const [index, text] = refs[i]!
    const criterion = order ? plan.acceptance[order[i]!] : index === undefined ? text : plan.acceptance[index - 1]
    if (criterion === undefined || (text !== undefined && text !== criterion) || !remaining.delete(criterion)) {
      throw new CheckCoverageError(plan)
    }
    return { ...check, criterion }
  })
  return parseReport({
    ...row, checks,
    git: notes(row.git, 'git'),
    release: notes(row.release, 'release'),
    installation: notes(row.installation, 'installation'),
  }, plan)
}
