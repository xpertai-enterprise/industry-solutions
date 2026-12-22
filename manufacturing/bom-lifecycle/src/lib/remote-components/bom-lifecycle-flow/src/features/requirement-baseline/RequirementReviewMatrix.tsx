import * as React from 'react'
import {
  ArrowRight01Icon,
  BadgeCheckIcon,
  BotIcon,
  BoxIcon,
  FileTextIcon,
  InfoIcon,
  PencilIcon,
  Search01Icon,
  Settings02Icon,
  ShieldCheckIcon,
  SparklesIcon,
  ThermometerIcon,
  Tick02Icon,
  ZapIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  type IconSvgElement,
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Badge,
  Button,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  cn
} from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, objectValue, stringValue, type JsonObject } from '../../bridge'
import type { I18n, MessageKey } from '../../i18n'
import { displayValue } from '../../shared/data'
import { LoadingBlock, StatusBadge } from '../../shared/status'
import { ReadinessRingGauge } from './ReadinessRingGauge'

export interface RequirementReviewMatrixProps {
  i18n: I18n
  rows: JsonObject[]
  loading: boolean
  selectedId: string
  detail?: JsonObject
  detailLoading: boolean
  locked: boolean
  onSelect: (row: JsonObject) => void
  onOpenEvidence: (evidence: JsonObject) => void
  onOpenEvidenceExecution: (evidence: JsonObject) => void
  onEdit: (row: JsonObject) => void
  onSupplement: (row: JsonObject) => void
}

export function RequirementReviewMatrix({
  i18n,
  rows,
  loading,
  selectedId,
  detail,
  detailLoading,
  locked,
  onSelect,
  onOpenEvidence,
  onOpenEvidenceExecution,
  onEdit,
  onSupplement
}: RequirementReviewMatrixProps) {
  const [expanded, setExpanded] = React.useState<Set<string> | null>(null)
  const covered = rows.filter((row) => stringValue(row['status']) !== 'missing').length
  const blockers = rows.filter((row) => row['isBlocking'] === true).length
  const groups = groupRows(rows, i18n)
  const selected = rows.find((row) => stringValue(row['id']) === selectedId)
  const selectedGroup = stringValue(selected?.['categoryCode']) || 'uncategorized'
  const readiness = rows.length ? Math.round((covered / rows.length) * 100) : 0
  const expandedGroups = expanded === null ? groups.slice(0, 1).map((group) => group.code) : [...expanded]
  const allExpanded = groups.length > 0 && groups.every((group) => expandedGroups.includes(group.code))

  const selectNextBlocker = () => {
    const next = rows.find((row) => row['isBlocking'] === true) ?? rows[0]
    if (!next) return
    const code = stringValue(next['categoryCode']) || 'uncategorized'
    setExpanded((current) => new Set([...(current ?? expandedGroups), code]))
    onSelect(next)
  }

  return <section className="space-y-3" data-testid="requirement-review-matrix">
    <header className="grid min-h-28 items-center gap-3 rounded-xl border bg-card px-4 py-4 sm:grid-cols-[auto_minmax(0,1fr)] lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:gap-5 lg:px-5">
      <ReadinessRingGauge value={readiness} label={`${i18n.t('baseline.matrixTitle')} ${readiness}%`} />
      <div className="min-w-0">
        <p className="text-xs font-medium text-muted-foreground">{i18n.t('baseline.matrixTitle')}</p>
        <h2 className="mt-1 text-lg font-semibold leading-7">
          {locked
            ? i18n.t('baseline.lockedStatus')
            : blockers
              ? i18n.t('baseline.readinessRemaining', { count: blockers })
              : i18n.t('baseline.readinessReady')}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">{i18n.t('baseline.readinessDescription')}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:col-start-2 lg:col-start-auto lg:flex-col lg:items-end">
        {!locked && blockers > 0 ? <Button type="button" onClick={selectNextBlocker} data-testid="requirement-next-blocker">
          <Icon icon={SparklesIcon} className="size-4" />{i18n.t('baseline.handleNextBlocker')}
        </Button> : null}
        <Button
          type="button"
          variant="ghost"
          onClick={() => setExpanded(allExpanded ? new Set() : new Set(groups.map((group) => group.code)))}
        >
          {allExpanded ? i18n.t('baseline.collapseFields') : i18n.t('baseline.viewAllFields', { count: rows.length })}
          <Icon icon={ArrowRight01Icon} className={cn('size-4 transition-transform', allExpanded && 'rotate-90')} />
        </Button>
      </div>
    </header>

    {loading ? <div className="rounded-xl border bg-card"><LoadingBlock label={i18n.t('state.loading')} /></div> : rows.length ? <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="min-w-0 space-y-2">
        <div className="flex min-h-9 items-end justify-between gap-3 px-1">
          <h3 className="text-base font-semibold">{i18n.t('baseline.businessTopics')}</h3>
          <span className="text-xs text-muted-foreground">{i18n.t('baseline.readinessHint')}</span>
        </div>
        <Accordion
          type="multiple"
          value={expandedGroups}
          onValueChange={(value) => setExpanded(new Set(value))}
          className="space-y-2"
          data-testid="requirement-topic-accordion"
        >
          {groups.map((group) => {
            const groupBlockers = group.rows.filter((row) => row['isBlocking'] === true).length
            const groupCovered = group.rows.filter((row) => stringValue(row['status']) !== 'missing').length
            return <AccordionItem
              key={group.code}
              value={group.code}
              className={cn(
                'overflow-hidden rounded-lg border bg-card last:border-b',
                selectedGroup === group.code && 'border-amber-500/30 bg-amber-500/[0.025]'
              )}
              data-testid={`requirement-topic-${group.code}`}
            >
              <AccordionTrigger
                className="min-h-14 rounded-none px-4 py-2.5 hover:bg-muted/30 hover:no-underline [&>svg]:mt-2.5"
              >
                <span className="flex min-w-0 flex-1 items-center gap-3">
                  <RequirementGroupIcon code={group.code} />
                  <span className="min-w-0 flex-1 text-left">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="truncate text-sm font-semibold">{group.name}</span>
                      <span className="text-sm font-normal tabular-nums text-muted-foreground">{groupCovered}/{group.rows.length}</span>
                    </span>
                    <span className="mt-0.5 block text-xs font-normal text-muted-foreground">{i18n.t('baseline.groupProgress', { covered: groupCovered, total: group.rows.length })}</span>
                  </span>
                  {groupBlockers ? <Badge variant="outline" className="shrink-0 border-amber-500/40 bg-amber-500/8 text-amber-700">
                    {i18n.t('baseline.groupBlockers', { count: groupBlockers })}
                  </Badge> : <Badge variant="outline" className="shrink-0 border-emerald-500/35 bg-emerald-500/8 text-emerald-700">
                    <Icon icon={Tick02Icon} className="mr-1 size-3" />{i18n.t('baseline.groupComplete')}
                  </Badge>}
                </span>
              </AccordionTrigger>
              <AccordionContent className="border-t bg-card pb-0">
                {group.rows.map((row) => <RequirementFieldCard
                  key={stringValue(row['id'])}
                  i18n={i18n}
                  row={row}
                  detail={stringValue(row['id']) === selectedId ? detail : undefined}
                  selected={stringValue(row['id']) === selectedId}
                  detailLoading={stringValue(row['id']) === selectedId && detailLoading}
                  onSelect={() => onSelect(row)}
                  onOpenEvidence={onOpenEvidence}
                  onOpenEvidenceExecution={onOpenEvidenceExecution}
                />)}
              </AccordionContent>
            </AccordionItem>
          })}
        </Accordion>
      </div>

      <RecommendedActionPanel
        i18n={i18n}
        row={selected}
        detail={detail}
        loading={detailLoading}
        locked={locked}
        onEdit={onEdit}
        onSupplement={onSupplement}
        onOpenEvidence={onOpenEvidence}
        onOpenEvidenceExecution={onOpenEvidenceExecution}
      />
    </div> : <div className="grid min-h-[360px] place-items-center rounded-xl border bg-card px-5 text-center text-sm text-muted-foreground">{i18n.t('baseline.matrixEmpty')}</div>}
  </section>
}

const requirementGroupVisuals: Record<string, { icon: IconSvgElement; className: string }> = {
  product_configuration: { icon: BoxIcon, className: 'bg-amber-500/10 text-amber-700' },
  electrical_performance: { icon: ZapIcon, className: 'bg-blue-500/10 text-blue-700' },
  mechanical_structure: { icon: Settings02Icon, className: 'bg-slate-500/10 text-slate-700' },
  environmental_protection: { icon: ShieldCheckIcon, className: 'bg-emerald-500/10 text-emerald-700' },
  accessories: { icon: ThermometerIcon, className: 'bg-orange-500/10 text-orange-700' },
  certification: { icon: BadgeCheckIcon, className: 'bg-violet-500/10 text-violet-700' }
}

function RequirementGroupIcon({ code }: { code: string }) {
  const visual = requirementGroupVisuals[code] ?? { icon: FileTextIcon, className: 'bg-muted text-muted-foreground' }
  return <span className={cn('grid size-8 shrink-0 place-items-center rounded-md', visual.className)} aria-hidden="true">
    <Icon icon={visual.icon} className="size-4" />
  </span>
}

function RequirementFieldCard({ i18n, row, detail, selected, detailLoading, onSelect, onOpenEvidence, onOpenEvidenceExecution }: {
  i18n: I18n
  row: JsonObject
  detail?: JsonObject
  selected: boolean
  detailLoading: boolean
  onSelect: () => void
  onOpenEvidence: (evidence: JsonObject) => void
  onOpenEvidenceExecution: (evidence: JsonObject) => void
}) {
  const status = stringValue(row['status'])
  const missing = status === 'missing'
  return <div className={cn(
    'grid min-h-[68px] gap-3 border-b px-4 py-3 last:border-b-0 md:grid-cols-[minmax(180px,.72fr)_minmax(260px,1.28fr)_auto]',
    selected ? 'border-l-2 border-l-primary bg-amber-500/[0.07]' : 'hover:bg-muted/20'
  )}>
    <button type="button" className="min-w-0 text-left" onClick={onSelect}>
      <div className="flex items-center gap-2">
        <span className="truncate text-sm font-medium">{stringValue(row['fieldName']) || stringValue(row['fieldKey'])}</span>
        {isRequiredPolicy(row) ? <span className="text-xs text-destructive">*</span> : null}
      </div>
      <p className="mt-1 truncate text-xs text-muted-foreground">
        {missing ? missingReasonLabel(row, i18n) : `${requirementDisplayValue(row)}${stringValue(row['unit']) ? ` ${stringValue(row['unit'])}` : ''}`}
      </p>
    </button>
    <button type="button" className="min-w-0 text-left" onClick={onSelect}>
      <p className="line-clamp-2 text-sm leading-5 text-muted-foreground">{contractRequirement(row, i18n)}</p>
    </button>
    <div className="flex items-center justify-end gap-2">
      <FieldStatus i18n={i18n} status={status} corrected={numberValue(row['humanEvidenceCount']) > 0} />
      <TechnicalDetailsHoverCard
        i18n={i18n}
        row={row}
        detail={detail}
        loading={detailLoading}
        onOpenEvidence={onOpenEvidence}
        onOpenEvidenceExecution={onOpenEvidenceExecution}
        triggerTestId={`requirement-more-${stringValue(row['id'])}`}
      />
    </div>
  </div>
}

function TechnicalDetailsHoverCard({ i18n, row, detail, loading, onOpenEvidence, onOpenEvidenceExecution, triggerTestId }: {
  i18n: I18n
  row: JsonObject
  detail?: JsonObject
  loading: boolean
  onOpenEvidence: (evidence: JsonObject) => void
  onOpenEvidenceExecution: (evidence: JsonObject) => void
  triggerTestId: string
}) {
  const evidence = objectArray(detail?.['evidence'])
  const confidence = numberValue(detail?.['confidence']) || numberValue(row['confidence'])
  const valueType = stringValue(detail?.['valueType']) || stringValue(row['valueType']) || '—'
  return <HoverCard openDelay={140} closeDelay={120}>
    <HoverCardTrigger asChild>
      <Button type="button" variant="ghost" size="sm" className="h-8 shrink-0 px-2 text-xs text-muted-foreground" data-testid={triggerTestId}>
        <Icon icon={InfoIcon} className="size-3.5" />{i18n.t('baseline.moreInformation')}
      </Button>
    </HoverCardTrigger>
    <HoverCardContent align="end" side="top" className="w-[360px] space-y-3 p-4" data-testid="requirement-technical-hover-card">
      <div>
        <p className="text-sm font-semibold">{i18n.t('baseline.fieldDetails', { field: stringValue(row['fieldName']) || stringValue(row['fieldKey']) })}</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{i18n.t('baseline.contractDescription')}</p>
      </div>
      {loading ? <LoadingBlock label={i18n.t('state.loading')} /> : <>
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border bg-muted/20 p-3 text-xs">
          <MetadataFact label={i18n.t('baseline.fieldIdentifier')} value={stringValue(row['fieldKey']) || '—'} />
          <MetadataFact label={i18n.t('baseline.dataType')} value={valueType} />
          <MetadataFact label={i18n.t('baseline.unit')} value={stringValue(row['unit']) || '—'} />
          <MetadataFact label={i18n.t('baseline.risk')} value={i18n.t(`baseline.risk.${stringValue(row['riskLevel']) || 'medium'}` as MessageKey)} />
          <MetadataFact label={i18n.t('baseline.confidence')} value={confidence ? i18n.formatPercent(confidence) : '—'} />
          <MetadataFact label={i18n.t('baseline.columnEvidence')} value={String(numberValue(row['evidenceCount']))} />
        </div>
        {evidence.length ? <div className="space-y-1">
          {evidence.slice(0, 2).map((item, index) => {
            const agentContext = objectValue(item['agentContext'])
            return <div key={`${stringValue(item['chunkId'])}-${index}`} className="flex items-center gap-1 rounded-md border p-1">
              <Button type="button" variant="ghost" size="sm" className="min-w-0 flex-1 justify-start" onClick={() => onOpenEvidence(item)}>
                <Icon icon={FileTextIcon} className="size-3.5 shrink-0" />
                <span className="truncate">{stringValue(item['sourceName']) || i18n.t('baseline.drawerUnknownSource')}</span>
              </Button>
              {stringValue(agentContext?.['conversationId']) ? <Button type="button" variant="ghost" size="icon-sm" aria-label={i18n.t('baseline.openEvidenceExecution')} onClick={() => onOpenEvidenceExecution(item)}><Icon icon={BotIcon} className="size-3.5" /></Button> : null}
            </div>
          })}
        </div> : <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">{i18n.t('baseline.drawerNoEvidence')}</p>}
      </>}
    </HoverCardContent>
  </HoverCard>
}

function RecommendedActionPanel({ i18n, row, detail, loading, locked, onEdit, onSupplement, onOpenEvidence, onOpenEvidenceExecution }: {
  i18n: I18n
  row?: JsonObject
  detail?: JsonObject
  loading: boolean
  locked: boolean
  onEdit: (row: JsonObject) => void
  onSupplement: (row: JsonObject) => void
  onOpenEvidence: (evidence: JsonObject) => void
  onOpenEvidenceExecution: (evidence: JsonObject) => void
}) {
  const evidence = objectArray(detail?.['evidence'])
  const status = stringValue(row?.['status'])
  const missing = status === 'missing'
  return <aside className="space-y-4 rounded-xl border bg-card p-4 lg:sticky lg:top-[72px] lg:min-h-[600px]" data-testid="requirement-recommended-action">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{i18n.t('baseline.suggestedNext')}</p>
        <h3 className="mt-1.5 truncate text-lg font-semibold">{row ? stringValue(row['fieldName']) || stringValue(row['fieldKey']) : i18n.t('baseline.drawerNoSelection')}</h3>
        {row ? <p className="mt-0.5 text-xs text-muted-foreground">{categoryDisplayName(row, i18n)}</p> : null}
      </div>
      {row ? <TechnicalDetailsHoverCard
        i18n={i18n}
        row={row}
        detail={detail}
        loading={loading}
        onOpenEvidence={onOpenEvidence}
        onOpenEvidenceExecution={onOpenEvidenceExecution}
        triggerTestId={`requirement-panel-more-${stringValue(row['id'])}`}
      /> : null}
    </div>
    {!row ? <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{i18n.t('baseline.drawerNoSelection')}</div> : loading ? <LoadingBlock label={i18n.t('state.loading')} /> : <>
      <div className={cn('rounded-lg border p-3', missing ? 'border-amber-500/35 bg-amber-500/[0.07]' : 'border-emerald-500/30 bg-emerald-500/[0.05]')}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold">{missing ? i18n.t('baseline.valueMissing') : requirementDisplayValue(row)}</p>
          <FieldStatus i18n={i18n} status={status} corrected={numberValue(row['humanEvidenceCount']) > 0} />
        </div>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{missing ? missingReasonLabel(row, i18n) : contractRequirement(row, i18n)}</p>
      </div>
      <div className="space-y-3">
        <div>
          <p className="text-xs font-medium text-muted-foreground">{i18n.t('baseline.drawerContract')}</p>
          <p className="mt-1 text-sm leading-6">{contractRequirement(row, i18n)}</p>
        </div>
        {missing ? <p className="rounded-lg bg-muted/35 p-3 text-xs leading-5 text-muted-foreground">
          <Icon icon={Search01Icon} className="mr-1 inline size-3.5" />
          {numberValue(row['searchedSourceCount'])
            ? i18n.t('baseline.missingSearchedSources', { count: numberValue(row['searchedSourceCount']) })
            : i18n.t('baseline.checkedSourcesMissing')}
        </p> : null}
        {evidence[0] ? <Button type="button" variant="outline" className="w-full justify-start" onClick={() => onOpenEvidence(evidence[0])}>
          <Icon icon={FileTextIcon} className="size-4" />{i18n.t('baseline.viewSourceEvidence')}
        </Button> : null}
      </div>
      {!locked ? <div className="space-y-2 border-t pt-4">
        {missing || row['isBlocking'] === true ? <Button type="button" className="w-full" onClick={() => onSupplement(row)}>
          <Icon icon={SparklesIcon} className="size-4" />{i18n.t('baseline.continueSearching')}
        </Button> : null}
        <Button type="button" variant={missing || row['isBlocking'] === true ? 'outline' : 'default'} className="w-full" onClick={() => onEdit(row)}>
          <Icon icon={PencilIcon} className="size-4" />{missing ? i18n.t('baseline.fillMyself') : i18n.t('baseline.editValue')}
        </Button>
      </div> : <StatusBadge label={i18n.t('baseline.lockedStatus')} tone="success" />}
    </>}
  </aside>
}

function FieldStatus({ i18n, status, corrected = false }: { i18n: I18n; status: string; corrected?: boolean }) {
  const known = ['candidate', 'confirmed', 'rejected', 'conflict', 'missing'].includes(status) ? status : 'missing'
  const label = corrected && known === 'candidate' ? i18n.t('baseline.status.corrected') : i18n.t(`baseline.status.${known}` as MessageKey)
  return <StatusBadge label={label} tone={known === 'candidate' || known === 'confirmed' ? 'success' : known === 'conflict' ? 'danger' : known === 'rejected' ? 'neutral' : 'warning'} />
}

function MetadataFact({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><p className="truncate text-muted-foreground">{label}</p><p className="mt-1 truncate font-medium text-foreground" title={value}>{value}</p></div>
}

function isRequiredPolicy(row?: JsonObject) {
  return row?.['required'] === true || row?.['requiredForMatch'] === true || stringValue(row?.['missingPolicy']) === 'block'
}

function contractRequirement(row: JsonObject, i18n: I18n) {
  const description = stringValue(row['fieldDescription'])
  if (description) return description
  if (row['requiredForMatch'] === true) return i18n.t('baseline.contractMatchRequired')
  if (row['required'] === true || stringValue(row['missingPolicy']) === 'block') return i18n.t('baseline.contractRequired')
  return i18n.t('baseline.contractOptional')
}

function groupRows(rows: JsonObject[], i18n: I18n) {
  const groups = new Map<string, { code: string; name: string; position: number; fallback: boolean; rows: JsonObject[] }>()
  for (const row of rows) {
    const code = stringValue(row['categoryCode']) || 'uncategorized'
    const fallback = row['categoryFallback'] === true || code === 'uncategorized'
    const group = groups.get(code) ?? {
      code,
      name: fallback ? i18n.t('baseline.categoryUncategorized') : stringValue(row['categoryName']) || code,
      position: numberValue(row['categoryPosition']),
      fallback,
      rows: []
    }
    group.rows.push(row)
    groups.set(code, group)
  }
  return [...groups.values()].sort((left, right) => {
    const leftBlockers = left.rows.filter((row) => row['isBlocking'] === true).length
    const rightBlockers = right.rows.filter((row) => row['isBlocking'] === true).length
    return Number(rightBlockers > 0) - Number(leftBlockers > 0) || left.position - right.position || left.code.localeCompare(right.code)
  })
}

function categoryDisplayName(row: JsonObject, i18n: I18n) {
  return row['categoryFallback'] === true
    ? i18n.t('baseline.categoryUncategorized')
    : stringValue(row['categoryName']) || stringValue(row['categoryCode'])
}

function requirementDisplayValue(row: JsonObject) {
  const value = row['normalizedValue']
  const structured = objectValue(value)
  if (structured && Object.prototype.hasOwnProperty.call(structured, 'value')) return displayValue(structured['value'])
  if (structured && (Object.prototype.hasOwnProperty.call(structured, 'min') || Object.prototype.hasOwnProperty.call(structured, 'max'))) {
    return `${displayValue(structured['min']) || '—'} – ${displayValue(structured['max']) || '—'}`
  }
  return displayValue(value)
}

function missingReasonLabel(row: JsonObject, i18n: I18n) {
  const reason = stringValue(row['missingReason'])
  const known = ['mapped', 'validation_failed', 'unmapped', 'searched_no_evidence', 'not_searched'].includes(reason)
    ? reason
    : 'not_searched'
  return i18n.t(`baseline.missingReason.${known}` as MessageKey)
}
