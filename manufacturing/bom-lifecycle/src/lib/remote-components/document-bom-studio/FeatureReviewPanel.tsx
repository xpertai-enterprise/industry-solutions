import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import * as React from 'react'
import { FileTextIcon, Link02Icon, PencilIcon, SparklesIcon } from '@hugeicons/core-free-icons'
import { Icon, Accordion, AccordionContent, AccordionItem, AccordionTrigger, Button, cn } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioFeatureGroup, StudioProduct } from '../../document-bom/contracts'
import type { StudioI18n } from './i18n'
import { StudioStatusBadge } from './StudioStatusBadge'
import { featureProgress, featureState, featureStateLabels, type FeatureFilter } from './feature-progress'
import { featureGroupProgress, presentFeature as present } from './feature-group-progress'

type Props = { fieldSearchReports?: StudioRuntime['products'][number]['fieldSearchReports']; featureFilter?: FeatureFilter; product: StudioProduct; i18n: StudioI18n; inspected: string; onInspect: (key: string) => void; onInvestigateFeature?: (key: string) => void; onEditFeature?: (key: string) => void; editingDisabled?: boolean; featureReviews?: StudioRuntime['products'][number]['featureReviews'] }
type Field = StudioFeatureGroup['fields'][number]
const groupId = (group: StudioFeatureGroup) => group.code === null ? 'uncategorized' : `category:${group.code}`

/** The same requirement-topic accordion for every document entry; the right pane keeps source evidence. */
export function FeatureReviewPanel(props: Props) {
  return <FeatureReviewGroups key={`${props.product.id}:${props.product.masterDataContextId ?? ''}`} {...props} />
}

function FeatureReviewGroups({ product, i18n, inspected, onInspect, onEditFeature, onInvestigateFeature, editingDisabled, featureReviews, fieldSearchReports, featureFilter = 'all' }: Props) {
  const groups = product.featureGroups.map((group) => {
    const counts = featureProgress({ ...product, featureGroups: [group] }, featureReviews, fieldSearchReports)
    return { ...group, progress: { ...featureGroupProgress(group, product), blocking: counts.blocking, pending: counts.blocking + counts.review } }
  })
    .sort((a, b) => Number(b.progress.blocking > 0) - Number(a.progress.blocking > 0) || a.position - b.position || groupId(a).localeCompare(groupId(b)))
  const visibleGroups = groups.map(g => ({ ...g, fields: g.fields.filter(f => featureFilter === 'all' || featureState(f, product, featureReviews, fieldSearchReports) === featureFilter) })).filter(g => g.fields.length > 0)
  const selected = groups.find((group) => group.fields.some((field) => field.key === inspected))
  const [expanded, setExpanded] = React.useState<string[] | null>(null)
  const selectedId = selected ? groupId(selected) : undefined
  const expandedGroups = featureFilter !== 'all' ? visibleGroups.map(groupId) : expanded ?? (selectedId ? [selectedId] : groups.slice(0, 1).map(groupId))
  const allExpanded = groups.length > 0 && groups.every((group) => expandedGroups.includes(groupId(group)))
  React.useEffect(() => {
    if (selectedId) setExpanded((current) => [...new Set([...(current ?? []), selectedId])])
  }, [inspected, selectedId])

  return <section className="space-y-3" data-testid="studio-feature-review">
    <div className="flex items-start justify-between gap-3">
      <div><h2 className="text-base font-semibold">{i18n.t('featureTopics')}</h2><p className="mt-1 text-xs text-muted-foreground">{i18n.t('featuresHint')}</p></div>
      {groups.length > 0 && <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => setExpanded(allExpanded ? [] : groups.map(groupId))}>{i18n.t(allExpanded ? 'collapseAll' : 'expandAll')}</Button>}
    </div>
    {featureFilter !== 'all' && <p role="status" className="text-xs text-muted-foreground">{i18n.t(featureStateLabels[featureFilter])}</p>}
    {groups.length > 0 && !visibleGroups.length && <p className="p-4 text-sm text-muted-foreground">{i18n.t('progressEmpty')}</p>}
    {groups.length === 0 ? <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">{i18n.t(product.masterDataContextId ? 'noFeatureDefinitions' : 'bindFeatureModel')}</p> : <Accordion type="multiple" value={expandedGroups} onValueChange={setExpanded} className="space-y-2" data-testid="studio-feature-groups">
      {visibleGroups.map((group) => <AccordionItem key={groupId(group)} value={groupId(group)} data-category-code={group.code ?? ''} className={cn('overflow-hidden rounded-lg border bg-card last:border-b', selectedId === groupId(group) && 'border-amber-500/30')}>
        <AccordionTrigger className="min-h-14 rounded-none px-4 py-2.5 hover:bg-muted/30 hover:no-underline [&>svg]:mt-2.5">
          <span className="flex min-w-0 flex-1 items-center gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground" aria-hidden="true"><Icon icon={FileTextIcon} className="size-4" /></span>
            <span className="min-w-0 flex-1 text-left"><span className="flex flex-wrap items-center gap-x-3"><span className="text-sm font-semibold">{group.name ? i18n.localize(group.name) : i18n.t('uncategorizedFeatures')}</span><span className="text-sm font-normal tabular-nums text-muted-foreground">{group.progress.covered}/{group.progress.total}</span></span><span className="mt-0.5 block text-xs font-normal text-muted-foreground">{i18n.t('featureGroupCoverage', { covered: group.progress.covered, total: group.progress.total })}</span></span>
            <span className="flex flex-wrap justify-end gap-1">{group.progress.blocking > 0 && <StudioStatusBadge status="blocked">{group.progress.blocking} {i18n.t('progressBlocking')}</StudioStatusBadge>}{group.progress.pending > group.progress.blocking && <StudioStatusBadge status="review">{group.progress.pending - group.progress.blocking} {i18n.t('progressReview')}</StudioStatusBadge>}{!group.progress.pending && <StudioStatusBadge status="confirmed">{i18n.t('featureGroupNoBlockers')}</StudioStatusBadge>}</span>
          </span>
        </AccordionTrigger>
        <AccordionContent className="border-t bg-card pb-0">{group.fields.map((field) => <FeatureField key={field.key} field={field} product={product} i18n={i18n} selected={inspected === field.key} onInspect={onInspect} onEditFeature={onEditFeature} onInvestigateFeature={onInvestigateFeature} editingDisabled={editingDisabled} featureReviews={featureReviews} fieldSearchReports={fieldSearchReports} />)}</AccordionContent>
      </AccordionItem>)}
    </Accordion>}
  </section>
}

function FeatureField({ field, product, i18n, selected, onInspect, onEditFeature, onInvestigateFeature, editingDisabled, featureReviews, fieldSearchReports }: Omit<Props, 'inspected'> & { field: Field; selected: boolean }) {
  const observations = product.features.filter((feature) => feature.key === field.key && present(feature))
  const review = featureReviews?.find(r => r.featureKey === field.key && r.current)
  const mappingPending = product.features.find(feature => feature.key === field.key && feature.derivation?.pendingReason)?.derivation?.pendingReason
  const notApplicable = review?.mode === 'not_applicable'
  const missing = observations.length === 0
  const conflict = field.issues.includes('feature_conflict')
  const pendingDecision = field.issues.includes('source_conflict_unresolved')
  const invalid = field.issues.some((issue) => !['required_feature_missing', 'feature_value_missing', 'feature_confidence_low', 'feature_conflict'].includes(issue))
  const unitMismatch = field.unit && field.issues.includes('feature_unit_mismatch')
  const unitHint = unitMismatch ? i18n.t(observations.some(o => !o.unit) ? 'featureMissingUnit' : 'featureWrongUnit', { unit: field.unit }) : ''
  const modelDefault = field.warnings?.includes('feature_model_default')
  const lowConfidence = field.issues.includes('feature_confidence_low')
  const warning = Boolean(field.warnings?.length) && !lowConfidence
  const progressState = featureState(field, product, featureReviews, fieldSearchReports)
  const state = conflict ? 'conflict' : progressState === 'blocking' ? 'blocked' : ['optional', 'unprocessed'].includes(progressState) ? 'neutral' : progressState === 'review' ? 'review' : 'confirmed'
  const label = progressState === 'unprocessed' ? 'progressUnprocessed' : progressState === 'optional' ? 'progressOptional' : mappingPending ? 'featureMappingNeedsReview' : pendingDecision ? 'progressConflictReview' : notApplicable ? 'featureNotApplicable' : review ? 'humanFeatureValue' : lowConfidence && !invalid && !conflict ? 'featureLowConfidence' : modelDefault && !invalid && !conflict ? 'featureModelDefault' : warning && !invalid && !conflict ? (field.warnings?.includes('feature_row_association_unverified') ? 'rowAssociationWarning' : 'unlistedEnumWarning') : conflict ? 'conflict' : unitMismatch ? 'featureUnitPending' : invalid ? 'invalidFeatureValue' : missing ? (field.required ? 'missing' : 'optionalFeatureMissing') : state === 'review' ? 'review' : 'confirmed'
  return <div data-feature-key={field.key} className={cn('grid min-h-[68px] w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b px-4 py-3 text-left last:border-b-0 hover:bg-muted/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', selected && 'bg-amber-500/[0.07]')}>
    <button type="button" aria-pressed={selected} onClick={() => onInspect(field.key)} className="min-w-0 rounded-sm text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"><span className="flex items-center gap-2 text-sm font-medium">{i18n.localize(field.name)}{field.required && <span className="text-destructive" aria-label={i18n.t('requiredFeature')}>*</span>}{observations.some((feature) => feature.evidence) && <Icon icon={Link02Icon} className="size-3 shrink-0 text-muted-foreground" />}</span><span className="mt-1 block break-words text-sm text-muted-foreground">{notApplicable ? i18n.t('featureNotApplicable') : missing ? i18n.t('featureNotExtracted') : observations.map((feature) => `${feature.value}${feature.unit ? ` ${feature.unit}` : ''}`).join(' / ')}</span>{observations.filter(feature => feature.derivation).map(feature => <span key={feature.derivation!.ruleId} className="mt-1 block break-words text-xs text-muted-foreground">{i18n.t('featureDerivedFrom', { rule: feature.derivation!.ruleName, source: product.featureGroups.flatMap(group => group.fields).find(field => field.key === feature.derivation!.sourceFeatureKey)?.name ? i18n.localize(product.featureGroups.flatMap(group => group.fields).find(field => field.key === feature.derivation!.sourceFeatureKey)!.name) : feature.derivation!.sourceFeatureKey, value: String(feature.derivation!.sourceValue), unit: feature.derivation!.sourceUnit ?? '' })}</span>)}{mappingPending && <span className="mt-1 block break-words text-xs text-muted-foreground">{i18n.t(mappingPending === 'ambiguous' ? 'featureMappingAmbiguous' : mappingPending === 'unmapped' ? 'featureMappingUnmapped' : 'featureMappingUnresolved')}</span>}{field.warnings?.includes('feature_row_association_unverified') && <span className="mt-1 block text-xs text-amber-700">{i18n.t('rowAssociationWarningHint')}</span>}{field.description && <span className="mt-1 line-clamp-2 text-xs text-muted-foreground">{field.description}</span>}{unitHint && <span className="mt-1 block text-xs text-destructive">{unitHint} · {i18n.t('featureUnitEditHint')}</span>}
      {lowConfidence && !conflict && <span className="mt-1 block text-xs text-destructive">{i18n.t('featureLowConfidenceHint')}</span>}
      {modelDefault && !review && <span className="mt-1 block text-xs text-muted-foreground">{i18n.t('featureModelDefaultHint')}</span>}
      {((!unitHint && !lowConfidence && !modelDefault) || pendingDecision) && <span className="mt-1 block text-xs text-muted-foreground">{i18n.t(pendingDecision ? 'progressConflictReviewHint' : field.required ? 'requiredFeatureHint' : 'optionalFeatureHint')}</span>}
    </button>
    <span className="flex flex-col items-end gap-2"><StudioStatusBadge status={warning && !invalid && !conflict ? 'review' : state}>{i18n.t(label)}</StudioStatusBadge>{observations.length > 0 && !review && <span className="whitespace-nowrap text-xs text-muted-foreground">{i18n.t('confidence')} {Math.round(Math.min(...observations.map((feature) => feature.confidence)) * 100)}%</span>}<span className="flex items-center gap-2">{onInvestigateFeature && <Button type="button" variant="outline" size="sm" aria-label={`${i18n.t('investigateFeature')} ${i18n.localize(field.name)}`} onClick={() => onInvestigateFeature(field.key)}><Icon icon={SparklesIcon} className="size-3" />{i18n.t('investigateFeature')}</Button>}{onEditFeature && <Button type="button" variant="outline" size="sm" disabled={editingDisabled} aria-label={`${i18n.t(missing ? 'fillFeature' : 'editFeature')} ${i18n.localize(field.name)}`} onClick={() => onEditFeature(field.key)}><Icon icon={PencilIcon} className="size-3" />{i18n.t(missing ? 'fillFeature' : 'editFeature')}</Button>}</span></span>
  </div>
}
