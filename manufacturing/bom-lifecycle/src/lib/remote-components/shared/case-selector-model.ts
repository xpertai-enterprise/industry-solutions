import type { DocumentCaseProgress } from '../../document-bom/runtime/case-progress'
import type { CaseSelectorI18n } from './case-selector-messages'

export interface CaseSelectorItem {
  id: string
  caseNo: string
  title: string
  customerCode?: string
  status?: string
  progress?: DocumentCaseProgress
  updatedAt?: string
  flowTemplateKey?: string
  flowTemplateVersion?: number
  flowTemplateTitle?: string
}

export interface FlowTemplateOption {
  key: string
  version: number
  title: string
  description?: string
  /** Additional persisted template keys shown in this UI group. */
  includedTemplateKeys?: readonly string[]
}

interface ResolvedFlowTemplate extends FlowTemplateOption {
  caseCount: number
}

const CASE_STATUS_MESSAGE_KEYS = {
  active: 'caseStatus.active',
  completed: 'caseStatus.completed',
  draft: 'caseStatus.draft',
  reviewing: 'caseStatus.reviewing',
  validated: 'caseStatus.validated',
  locked: 'caseStatus.locked',
  superseded: 'caseStatus.superseded',
  failed: 'caseStatus.failed'
} as const

const CASE_STATUS_TONES = {
  active: 'border-primary/40 bg-primary/10 text-primary',
  completed: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  draft: 'border-border bg-muted/40 text-muted-foreground',
  reviewing: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  validated: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  locked: 'border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300',
  superseded: 'border-border bg-muted/30 text-muted-foreground',
  failed: 'border-destructive/40 bg-destructive/10 text-destructive'
} as const

export function sortCasesByUpdatedAt(cases: readonly CaseSelectorItem[]) {
  return [...cases].sort((left, right) => {
    const updatedDifference = timestamp(right['updatedAt']) - timestamp(left['updatedAt'])
    if (updatedDifference) return updatedDifference
    return caseLabel(left).localeCompare(caseLabel(right))
  })
}

export function resolveFlowTemplates(cases: readonly CaseSelectorItem[], templates: FlowTemplateOption[], activeTemplate: FlowTemplateOption) {
  const resolved = new Map<string, FlowTemplateOption>()
  for (const template of templates) if (template.key) resolved.set(template.key, template)
  const includesKey = (key: string) => [...resolved.values()].some(template => flowTemplateIncludes(template, key))
  if (activeTemplate.key && !includesKey(activeTemplate.key)) resolved.set(activeTemplate.key, activeTemplate)
  for (const item of cases) {
    const key = readString(item['flowTemplateKey'])
    if (!key || includesKey(key)) continue
    resolved.set(key, {
      key,
      version: Number(item['flowTemplateVersion'] ?? 0),
      title: item.flowTemplateTitle || key
    })
  }
  return [...resolved.values()].map((template) => ({
    ...template,
    caseCount: cases.filter((item) => flowTemplateIncludes(template, readString(item['flowTemplateKey']))).length
  } satisfies ResolvedFlowTemplate))
}

export function flowTemplateIncludes(template: FlowTemplateOption, templateKey: string) {
  return template.key === templateKey || Boolean(template.includedTemplateKeys?.includes(templateKey))
}

export function caseLabel(value: CaseSelectorItem | undefined) {
  if (!value) return ''
  return [readString(value['caseNo']), readString(value['title'])].filter(Boolean).join(' · ')
}

export function caseStatusPresentation(status: string) {
  const normalized = status.trim().toLowerCase()
  if (normalized in CASE_STATUS_MESSAGE_KEYS) {
    const key = normalized as keyof typeof CASE_STATUS_MESSAGE_KEYS
    return { messageKey: CASE_STATUS_MESSAGE_KEYS[key], tone: CASE_STATUS_TONES[key] }
  }
  return { messageKey: 'caseStatus.unknown' as const, tone: 'border-border bg-muted/30 text-muted-foreground' }
}

export function caseProgressSummary(progress: DocumentCaseProgress, i18n: Pick<CaseSelectorI18n, 't'>) {
  const stage = i18n.t(`caseStage.${progress.stage}`)
  return progress.productCount ? `${stage} · ${i18n.t('caseProgress.products', { completed: progress.completedProductCount, total: progress.productCount })}` : stage
}

function readString(value: string | undefined) {
  return typeof value === 'string' ? value : ''
}

function timestamp(value: string | undefined) {
  if (typeof value !== 'string') return 0
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}
