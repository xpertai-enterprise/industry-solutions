import * as React from 'react'
import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  DatabaseIcon,
  GitCompareArrowsIcon,
  HelpCircleIcon,
  ListChecksIcon,
  Search01Icon,
  SparklesIcon,
  TablePropertiesIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
  TooltipContent,
  TooltipTrigger
} from '@xpert-ai/shadcn-ui'
import type { RemoteLocale } from '../../i18n'
import { materialPriceReviewMessages } from './material-price-review.i18n'

type JsonValue = string | number | boolean | null | JsonObject | JsonValue[]
export interface JsonObject { [key: string]: JsonValue | undefined }

interface ConfirmationDraft {
  run: JsonObject
  candidate: JsonObject
  price: JsonObject
  adjustmentRate: number
  comment: string
}

type SourceFilter = 'all' | 'knowledgebase_vector' | 'catalog_lexical' | 'hybrid'

export function MaterialPriceReviewPanel({
  locale,
  lines,
  reviews,
  busy,
  agentReviewRequested,
  onRunAgentReview,
  onStartMatch,
  onConfirm
}: {
  locale: RemoteLocale
  lines: JsonObject[]
  reviews: JsonObject[]
  busy: boolean
  agentReviewRequested: boolean
  onRunAgentReview: () => void | Promise<void>
  onStartMatch: (technicalBomLineId: string) => void | Promise<void>
  onConfirm: (input: JsonObject) => void | Promise<void>
}) {
  const t = materialPriceReviewMessages(locale)
  const [priceByCandidate, setPriceByCandidate] = React.useState<Record<string, string>>({})
  const [adjustmentByCandidate, setAdjustmentByCandidate] = React.useState<Record<string, string>>({})
  const [commentByCandidate, setCommentByCandidate] = React.useState<Record<string, string>>({})
  const [validationError, setValidationError] = React.useState('')
  const [confirmation, setConfirmation] = React.useState<ConfirmationDraft>()
  const [sourceFilter, setSourceFilter] = React.useState<SourceFilter>('all')
  const [selectedByRun, setSelectedByRun] = React.useState<Record<string, string>>({})
  const reviewByLine = new Map(reviews.map((review) => [stringValue(objectValue(review['run'])?.['technicalBomLineId']), review]))
  const relevantLines = lines.filter((line) => ['estimated_pending', 'unpriced', 'manual'].includes(stringValue(line['pricingStatus'])))
  const reviewCandidates = reviews.flatMap((review) => arrayObjects(review['candidates']))
  const sourceCounts = sourceFilterCounts(reviewCandidates)
  const pendingAgentCount = reviews.reduce((count, review) =>
    count + arrayObjects(review['candidates']).filter((candidate) => !objectValue(candidate['judgement'])).length, 0)
  if (!relevantLines.length && !reviews.length) return null

  function prepareConfirmation(run: JsonObject, candidate: JsonObject, prices: JsonObject[]) {
    const key = candidateKey(run, candidate)
    const priceId = priceByCandidate[key] || stringValue(prices[0]?.['id'])
    const price = prices.find((item) => stringValue(item['id']) === priceId) ?? prices[0]
    const comment = commentByCandidate[key]?.trim()
      || `${t.defaultRiskComment} ${t.overallScore} ${formatPercent(candidate['score'])}`
    setValidationError('')
    setConfirmation({
      run,
      candidate,
      price,
      adjustmentRate: Number(adjustmentByCandidate[key] || 0),
      comment
    })
  }

  return <section className="qq-price-review" aria-labelledby="qq-price-review-title">
    <div className="qq-price-review-heading">
      <div className="qq-price-review-icon"><Icon icon={GitCompareArrowsIcon} size={18}/></div>
      <div><h3 id="qq-price-review-title">{t.title}</h3><p>{t.description}</p></div>
      <div className="qq-price-review-actions">
        {pendingAgentCount > 0 && <Button size="sm" disabled={busy || agentReviewRequested} onClick={() => void onRunAgentReview()}><Icon icon={SparklesIcon} size={14}/>{agentReviewRequested ? t.agentReviewRequested : t.runAgentReview}</Button>}
        <Badge variant="outline">{relevantLines.length}</Badge>
      </div>
    </div>
    <div className="qq-price-provisional-notice" role="status"><Icon icon={CheckmarkCircle02Icon} size={15}/><span>{t.provisionalNotice}</span></div>
    {reviewCandidates.length > 0 && <div className="qq-price-review-filters" aria-label={t.sourceFilterLabel}>
      <span>{t.sourceFilterLabel}</span>
      {([
        ['all', t.sourceAll, sourceCounts.all],
        ['knowledgebase_vector', t.sourceKnowledgebase, sourceCounts.knowledgebase_vector],
        ['catalog_lexical', t.sourceCatalog, sourceCounts.catalog_lexical],
        ['hybrid', t.sourceHybrid, sourceCounts.hybrid]
      ] as Array<[SourceFilter, string, number]>).map(([value, label, count]) => <Button
        aria-pressed={sourceFilter === value}
        className="qq-price-source-filter"
        data-active={sourceFilter === value}
        key={value}
        size="sm"
        variant={sourceFilter === value ? 'secondary' : 'ghost'}
        onClick={() => setSourceFilter(value)}
      >{label}<span>{count}</span></Button>)}
    </div>}
    {validationError && <div className="qq-price-review-error" role="alert">{validationError}</div>}
    <div className="qq-price-review-list">{relevantLines.map((line) => {
      const lineId = stringValue(line['technicalBomLineId']) || stringValue(line['id'])
      const review = reviewByLine.get(lineId)
      const run = objectValue(review?.['run'])
      const candidates = arrayObjects(review?.['candidates'])
      const visibleCandidates = candidates.filter((candidate) => candidateMatchesSource(candidate, sourceFilter))
      return <article className="qq-price-review-line" key={lineId}>
        <header><div><strong>{stringValue(line['materialNo']) || '—'} · {stringValue(line['description'])}</strong><span>{t.line} · {numberValue(line['quantity'])} {stringValue(line['unit'])}</span></div><Badge variant="outline">{stringValue(line['pricingStatus']) === 'estimated_pending' ? t.pending : stringValue(line['pricingStatus']) === 'manual' ? t.manualStatus : t.unpriced}</Badge></header>
        {!run && <div className="qq-price-review-empty"><span>{stringValue(line['pricingStatus']) === 'manual' ? t.manual : t.noCandidates}</span><Button size="sm" variant="outline" disabled={busy} onClick={() => void onStartMatch(lineId)}><Icon icon={Search01Icon} size={14}/>{t.startMatch}</Button></div>}
        {run && candidates.length === 0 && <div className="qq-price-review-empty">{t.noCandidates}</div>}
        {run && candidates.length > 0 && visibleCandidates.length === 0 && <div className="qq-price-review-empty">{t.noFilteredCandidates}</div>}
        {run && visibleCandidates.map((candidate) => {
          const judgement = objectValue(candidate['judgement'])
          const priceDecision = objectValue(candidate['priceDecision'])
          const prices = arrayObjects(candidate['priceConditions'])
          const provenance = objectValue(candidate['provenance'])
          const ontologyValidation = objectValue(provenance?.['ontologyValidation'])
          const priceEligibility = objectValue(provenance?.['priceEligibility'])
          const recallChannels = arrayObjects(provenance?.['recallChannels'])
          const hasKnowledgebaseRecall = recallChannels.some((item) => stringValue(item['type']) === 'knowledgebase_vector')
          const hasCatalogRecall = recallChannels.some((item) => stringValue(item['type']) === 'catalog_lexical')
          const knowledgebaseScore = recallChannelScore(recallChannels, 'knowledgebase_vector')
          const catalogScore = recallChannelScore(recallChannels, 'catalog_lexical')
          const priceListNames = uniqueStrings([
            ...arrayStrings(priceEligibility?.['priceListNames']),
            ...prices.map((price) => stringValue(price['priceListName']) || stringValue(price['priceType']))
          ])
          const key = candidateKey(run, candidate)
          const runId = stringValue(run['id'])
          const candidateId = stringValue(candidate['candidateMaterialId'])
          const relationType = stringValue(judgement?.['relationType'])
          const isDefaultProvisional = candidate['isDefaultProvisional'] === true
          const isSelected = selectedByRun[runId] === candidateId || (!selectedByRun[runId] && isDefaultProvisional)
          const belowReviewThreshold = candidate['belowReviewThreshold'] === true
          const canConfirm = prices.length > 0 && priceDecision?.['status'] !== 'confirmed'
          return <div className="qq-price-candidate" data-selected={isSelected} data-risk={belowReviewThreshold} key={key}>
            <div className="qq-price-candidate-summary">
              <span className="qq-price-candidate-rank">#{numberValue(candidate['rank'])}</span>
              <div className="qq-price-candidate-copy">
                <strong>{stringValue(candidate['materialNo']) || stringValue(candidate['candidateMaterialId'])} · {stringValue(candidate['canonicalName'])}</strong>
                <span>{stringValue(candidate['categoryCode']) || '—'} · {t.overallScore} {formatPercent(candidate['score'])} · {t.structuredScore} {formatPercent(candidate['structuredScore'])}</span>
                <div className="qq-price-provenance">
                  {hasKnowledgebaseRecall && hasCatalogRecall
                    ? <ProvenanceBadge
                      icon={<Icon icon={GitCompareArrowsIcon} size={12}/>} label={t.hybridRecall} tone="hybrid"
                      tooltip={t.hybridRecallTooltip}
                      detail={`${t.sourceKnowledgebase} ${formatPercent(knowledgebaseScore)} · ${t.sourceCatalog} ${formatPercent(catalogScore)}`}/>
                    : hasKnowledgebaseRecall
                      ? <ProvenanceBadge
                        icon={<Icon icon={DatabaseIcon} size={12}/>} label={t.knowledgebaseRecall} tone="knowledgebase"
                        tooltip={t.knowledgebaseRecallTooltip}
                        detail={`${t.recallScore} ${formatPercent(knowledgebaseScore)}`}/>
                      : hasCatalogRecall
                        ? <ProvenanceBadge
                          icon={<Icon icon={ListChecksIcon} size={12}/>} label={t.catalogRecall} tone="catalog"
                          tooltip={t.catalogRecallTooltip}
                          detail={`${t.recallScore} ${formatPercent(catalogScore)}`}/>
                        : <ProvenanceBadge icon={<Icon icon={HelpCircleIcon} size={12}/>} label={t.unknownRecall} tone="unknown" tooltip={t.unknownRecallTooltip}/>}
                  <ProvenanceBadge
                    icon={<Icon icon={CheckmarkCircle02Icon} size={12}/>} tone={ontologyValidation?.['passed'] === false ? 'risk' : 'ontology'}
                    label={ontologyValidation?.['passed'] === false ? t.ontologyRejected : t.ontologyValidated}
                    tooltip={ontologyValidation?.['passed'] === false ? t.ontologyRejectedTooltip : t.ontologyValidatedTooltip}
                    detail={stringValue(ontologyValidation?.['ontologyVersion']) ? `${t.version} ${stringValue(ontologyValidation?.['ontologyVersion'])}` : undefined}/>
                  {priceEligibility && <ProvenanceBadge
                    icon={<Icon icon={TablePropertiesIcon} size={12}/>} label={t.priceListEligible} tone="price"
                    tooltip={t.priceListEligibleTooltip}
                    detail={priceListNames.join(' · ')}/>}
                </div>
                {priceListNames.length > 0 && <div className="qq-price-evidence"><Icon icon={TablePropertiesIcon} size={12}/><span>{t.priceEvidence}: {priceListNames.join(' · ')}</span></div>}
              </div>
              <div className="qq-price-candidate-actions">
                {isDefaultProvisional && <Badge variant="secondary">{t.defaultEstimate}</Badge>}
                {belowReviewThreshold && <Badge variant="outline" className="qq-price-risk-badge"><Icon icon={Alert02Icon} size={12}/>{t.lowScoreWarning}</Badge>}
                {prices.length === 0
                  ? <Badge variant="outline">{t.noPrice}</Badge>
                  : priceDecision?.['status'] === 'confirmed'
                    ? <Badge><Icon icon={CheckmarkCircle02Icon} size={13}/>{t.confirmedStatus}</Badge>
                    : judgement ? <Badge variant="secondary">{relationType === 'substitute' ? t.relationSubstitute : relationType === 'quote_analog' ? t.relationQuoteAnalog : relationType} · {formatPercent(judgement['confidence'])}</Badge>
                      : <Badge variant="outline">{t.pendingAgent}</Badge>}
                {canConfirm && !isSelected && <Button size="sm" variant="outline" onClick={() => setSelectedByRun((current) => ({ ...current, [runId]: candidateId }))}>{t.chooseCandidate}</Button>}
              </div>
            </div>
            {isSelected && belowReviewThreshold && <div className="qq-price-risk-note" role="status"><Icon icon={Alert02Icon} size={14}/><span>{t.lowScoreDescription.replace('{threshold}', formatPercent(candidate['reviewScoreThreshold']))}</span></div>}
            {judgement && <div className="qq-price-differences">
              <Difference label={t.matched} values={arrayStrings(judgement['matchedAttributeCodes'])}/>
              <Difference label={t.conflicts} values={arrayStrings(judgement['conflictingAttributeCodes'])} tone="risk"/>
              <Difference label={t.missing} values={arrayStrings(judgement['missingCriticalAttributeCodes'])} tone="warn"/>
            </div>}
            {canConfirm && isSelected && <div className="qq-price-confirm-form">
              <div><Label htmlFor={`price-condition-${key}`}>{t.priceCondition}</Label><Select value={priceByCandidate[key] || stringValue(prices[0]?.['id'])} onValueChange={(value) => setPriceByCandidate((current) => ({ ...current, [key]: value }))}><SelectTrigger id={`price-condition-${key}`}><SelectValue/></SelectTrigger><SelectContent>{prices.map((price) => <SelectItem key={stringValue(price['id'])} value={stringValue(price['id'])}>{priceLabel(price, locale, t.priceBase)}</SelectItem>)}</SelectContent></Select></div>
              <div><Label htmlFor={`price-adjustment-${key}`}>{t.adjustmentRate}</Label><Input id={`price-adjustment-${key}`} type="number" min="-0.99" max="10" step="0.01" value={adjustmentByCandidate[key] ?? ''} placeholder={t.adjustmentPlaceholder} onChange={(event) => setAdjustmentByCandidate((current) => ({ ...current, [key]: event.target.value }))}/></div>
              <div className="qq-price-comment"><Label htmlFor={`price-comment-${key}`}>{t.comment}</Label><Input id={`price-comment-${key}`} value={commentByCandidate[key] ?? ''} placeholder={t.commentPlaceholder} onChange={(event) => setCommentByCandidate((current) => ({ ...current, [key]: event.target.value }))}/></div>
              <Button disabled={busy} onClick={() => prepareConfirmation(run, candidate, prices)}><Icon icon={CheckmarkCircle02Icon} size={14}/>{t.confirm}</Button>
            </div>}
            {priceDecision?.['status'] === 'confirmed' && <div className="qq-price-confirmed-note"><strong>{t.confirmed}: {formatCurrency(numberValue(priceDecision['finalUnitPrice']), stringValue(priceDecision['currency']) || 'CNY', locale)}</strong><span>{t.recalculate}</span></div>}
          </div>
        })}
      </article>
    })}</div>
    <AlertDialog open={Boolean(confirmation)} onOpenChange={(open) => { if (!open) setConfirmation(undefined) }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{t.confirmTitle}</AlertDialogTitle><AlertDialogDescription>{t.confirmDescription}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{t.cancel}</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={() => {
        const draft = confirmation
        setConfirmation(undefined)
        if (!draft) return
        void onConfirm({
          matchRunId: stringValue(draft.run['id']),
          candidateMaterialId: stringValue(draft.candidate['candidateMaterialId']),
          priceConditionId: stringValue(draft.price['id']),
          baseRevision: numberValue(draft.run['revision']),
          adjustmentRate: draft.adjustmentRate,
          comment: draft.comment,
          confirmationMode: (() => {
            const judgement = objectValue(draft.candidate['judgement'])
            const relationType = stringValue(judgement?.['relationType'])
            return judgement?.['status'] === 'agent_proposed' && (relationType === 'substitute' || relationType === 'quote_analog')
              ? 'agent_assisted'
              : 'manual'
          })()
        })
      }}>{t.confirm}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
    </AlertDialog>
  </section>
}

function ProvenanceBadge({
  detail,
  icon,
  label,
  tone,
  tooltip
}: {
  detail?: string
  icon: React.ReactNode
  label: string
  tone: 'knowledgebase' | 'catalog' | 'hybrid' | 'ontology' | 'price' | 'unknown' | 'risk'
  tooltip: string
}) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <Badge aria-label={`${label}: ${tooltip}`} className="qq-price-provenance-badge" data-tone={tone} tabIndex={0} variant="outline">{icon}<span>{label}</span></Badge>
    </TooltipTrigger>
    <TooltipContent className="qq-price-provenance-tooltip" side="top" sideOffset={6}>
      <strong>{label}</strong>
      <span>{tooltip}</span>
      {detail && <small>{detail}</small>}
    </TooltipContent>
  </Tooltip>
}

function Difference({ label, values, tone = 'default' }: { label: string; values: string[]; tone?: 'default' | 'warn' | 'risk' }) {
  return <div data-tone={tone}><span>{label}</span><strong>{values.length ? values.join(', ') : '—'}</strong></div>
}

function candidateKey(run: JsonObject, candidate: JsonObject) {
  return `${stringValue(run['id'])}-${stringValue(candidate['candidateMaterialId'])}`
}

function priceLabel(price: JsonObject, locale: RemoteLocale, priceBaseLabel: string) {
  const currency = stringValue(price['currency']) || 'CNY'
  return `${stringValue(price['priceListName']) || stringValue(price['priceType'])} · ${formatCurrency(numberValue(price['unitPrice']), currency, locale)} · ${priceBaseLabel} ${numberValue(price['priceBaseQuantity']) || 1} ${stringValue(price['priceUnit'])}`
}

function formatCurrency(value: number, currency: string, locale: RemoteLocale) {
  return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 6 }).format(value)
}

function formatPercent(value: JsonValue | undefined) {
  return `${(numberValue(value) * 100).toFixed(1)}%`
}

function objectValue(value: JsonValue | undefined): JsonObject | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined
}
function arrayObjects(value: JsonValue | undefined): JsonObject[] {
  return Array.isArray(value) ? value.map(objectValue).filter((item): item is JsonObject => Boolean(item)) : []
}
function arrayStrings(value: JsonValue | undefined): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}
function recallChannelScore(channels: JsonObject[], type: string) {
  return numberValue(channels.find((item) => stringValue(item['type']) === type)?.['score'])
}
function recallChannelTypes(candidate: JsonObject) {
  return new Set(arrayObjects(objectValue(candidate['provenance'])?.['recallChannels']).map((item) => stringValue(item['type'])))
}
function candidateMatchesSource(candidate: JsonObject, source: SourceFilter) {
  if (source === 'all') return true
  const channels = recallChannelTypes(candidate)
  if (source === 'hybrid') return channels.has('knowledgebase_vector') && channels.has('catalog_lexical')
  return channels.has(source)
}
function sourceFilterCounts(candidates: JsonObject[]) {
  return {
    all: candidates.length,
    knowledgebase_vector: candidates.filter((candidate) => candidateMatchesSource(candidate, 'knowledgebase_vector')).length,
    catalog_lexical: candidates.filter((candidate) => candidateMatchesSource(candidate, 'catalog_lexical')).length,
    hybrid: candidates.filter((candidate) => candidateMatchesSource(candidate, 'hybrid')).length
  }
}
function uniqueStrings(values: string[]) { return [...new Set(values.map((item) => item.trim()).filter(Boolean))] }
function stringValue(value: JsonValue | undefined): string { return typeof value === 'string' ? value : '' }
function numberValue(value: JsonValue | undefined): number { return typeof value === 'number' && Number.isFinite(value) ? value : 0 }
