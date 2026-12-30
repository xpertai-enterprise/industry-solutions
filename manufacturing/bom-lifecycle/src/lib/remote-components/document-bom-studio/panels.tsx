import { MatchingWorkspace } from './MatchingWorkspace'
import { ChangeTreeTable } from './ChangeTreeTable'
import { ChangeNodeInspector } from './ChangeNodeInspector'
import { planComparisonTree, referenceReuse } from './plan-review-state'
import type { PlanReviewDecision } from '../../document-bom/runtime/plan-review-contracts'
import { CandidateComparison, CandidateSummary } from './CandidateComparison'
import { matchingMessageKey, candidateReasonKey } from './matching-state'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import { FeatureReviewPanel } from './FeatureReviewPanel'
export { FeatureReviewPanel } from './FeatureReviewPanel'
import { StudioStatusBadge } from './StudioStatusBadge'
import * as React from 'react'
import {
  AlertCircleIcon,
  CheckmarkCircle02Icon,
  FileTextIcon,
  GitBranchIcon,
  Link02Icon,
  PackageIcon,
  ShieldCheckIcon
} from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, cn } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioProduct, StudioSnapshot, StudioEvidence, DocumentBomTab } from '../../document-bom/contracts'
import type { StudioI18n } from './i18n'
import { BomTree } from './BomTree'
import { SourceDocumentPreview } from './SourceDocumentPreview'
import { ValidationReasons } from './ValidationReasons'

type PanelProps = { onlyChanges: boolean; onOnlyChanges: (value: boolean) => void; onComponentEdit?: import('./ComponentDraftControls').SaveComponentEdit; featureFilter?: import('./feature-progress').FeatureFilter; onEditClauses?: () => void; planRuntime?: StudioRuntime['products'][number]; onPlanReview?: (review: PlanReviewDecision) => Promise<boolean>; planReviewDisabled?: boolean; planReviewError?: string; onInvestigateFeature?: (key: string) => void; onEditFeature?: (key: string) => void; editingDisabled?: boolean; featureReviews?: StudioRuntime['products'][number]['featureReviews']; additionalEvidence?: Record<string, StudioEvidence>; snapshot: StudioSnapshot; product: StudioProduct; i18n: StudioI18n; inspected: string; inspectionVersion: number; onInspect: (key: string) => void; onProduct: (id: string) => void; sourceStatuses?: Record<string, string> }
export function ProductLineSelector({ snapshot, product, i18n, onProduct, onInspect }: Pick<PanelProps, 'snapshot' | 'product' | 'i18n' | 'onProduct' | 'onInspect'>) {
  const complete = snapshot.products.filter((item) => ['reused', 'locked'].includes(item.outcome)).length
  return <><div className="flex min-w-0 items-center gap-2"><span className="shrink-0 text-xs text-muted-foreground">{i18n.t('product')}</span>{snapshot.products.length === 1 ? <Button variant="link" className="h-8 max-w-48 truncate p-0 text-sm" title={`${i18n.localize(product.name)} · ${product.model}`} onClick={() => onInspect(`product:${product.id}`)}>{i18n.localize(product.name)}<Icon icon={Link02Icon} className="size-3 shrink-0" /></Button> : <Select value={product.id} onValueChange={onProduct}><SelectTrigger aria-label={i18n.t('product')} className="h-8 w-56 min-w-0 text-xs" data-testid="studio-product-selector"><SelectValue /></SelectTrigger><SelectContent>{snapshot.products.map((item) => <SelectItem key={item.id} value={item.id}>{item.lineNo} · {i18n.localize(item.name)} · {i18n.t(item.outcome)}</SelectItem>)}</SelectContent></Select>}{snapshot.products.length > 1 && <Button variant="ghost" size="icon" className="size-7 shrink-0" title={i18n.t('locateEvidence')} aria-label={i18n.t('locateEvidence')} onClick={() => onInspect(`product:${product.id}`)}><Icon icon={Link02Icon} className="size-3.5" /></Button>}</div><span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground" title={`${i18n.t('completed')} ${complete} / ${snapshot.products.length} · ${i18n.t('blocked')} ${snapshot.products.filter((item) => item.outcome === 'blocked').length}`}>{i18n.t('completed')} <strong className="text-foreground">{complete}/{snapshot.products.length}</strong>{snapshot.products.some((item) => item.outcome === 'blocked') && <span className="ml-2 text-destructive">{i18n.t('blocked')} {snapshot.products.filter((item) => item.outcome === 'blocked').length}</span>}</span></>

}

export function Status({ value, i18n }: { value: StudioProduct['outcome'] | 'confirmed' | 'review' | 'missing' | 'accepted' | 'conflict' | 'resolved' | 'ready'; i18n: StudioI18n }) {
  return <StudioStatusBadge status={value}>{i18n.t(value)}</StudioStatusBadge>
}
function Heading({ title, hint }: { title: string; hint: string }) { return <div className="mb-5"><h2 className="text-base font-semibold">{title}</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">{hint}</p></div> }
function Empty({ children }: { children: React.ReactNode }) { return <div className="flex min-h-40 flex-col items-center justify-center gap-3 p-5 text-center text-sm text-muted-foreground"><Icon icon={PackageIcon} className="size-8" />{children}</div> }

export function SourcePackagePanel({ snapshot, i18n, inspected, onInspect }: PanelProps) {
  return <><Heading title={i18n.t('source')} hint={i18n.t('sourcesHint')} /><div className="space-y-2">{snapshot.sources.map((source) => <Button key={source.id} variant="outline" className={cn('h-auto w-full justify-start gap-3 p-4 text-left', inspected === source.id && 'border-primary bg-muted/40')} onClick={() => onInspect(source.id)}><Icon icon={FileTextIcon} className="size-6 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{i18n.localize(source.name)}</span><span className="mt-1 block text-xs font-normal text-muted-foreground">{snapshot.mode === 'preview' ? `${source.pages} ${i18n.t('page')} · ${i18n.t('sample')}` : i18n.t('sourcePageCountFromOriginal')}</span></span><Status value={source.status} i18n={i18n} /></Button>)}</div></>
}
export function ProductLinesPanel({ snapshot, product, i18n, onProduct, onInspect }: PanelProps) {
  return <><Heading title={i18n.t('product')} hint={i18n.t('productsHint')} />
    <Table className="whitespace-nowrap">
      <TableHeader><TableRow>
        <TableHead className="w-60 max-w-60">{i18n.t('name')}</TableHead>
        <TableHead>{i18n.t('model')}</TableHead><TableHead>{i18n.t('equipmentTag')}</TableHead>
        <TableHead>{i18n.t('quantity')}</TableHead><TableHead>{i18n.t('status')}</TableHead>
      </TableRow></TableHeader>
      <TableBody>{snapshot.products.map((item) => <TableRow key={item.id} data-state={product.id === item.id ? 'selected' : undefined}>
        <TableCell className="w-60 max-w-60">
          <Button variant="ghost" className="h-auto w-full min-w-0 justify-start p-0 text-left" title={`${item.lineNo} · ${i18n.localize(item.name)}`} onClick={() => { onProduct(item.id); onInspect(`product:${item.id}`) }}>
            <span className="block min-w-0 truncate">{item.lineNo} · {i18n.localize(item.name)}</span>
          </Button>
          {item.model && i18n.localize(item.name).trim() === item.model.trim() && <span className="block text-xs text-muted-foreground">{i18n.t('productModelName')}</span>}
        </TableCell>
        <TableCell className="whitespace-nowrap font-mono text-xs">{item.model}</TableCell>
        <TableCell className="whitespace-nowrap font-mono text-xs" title={item.equipmentTag ?? i18n.t('equipmentTagMissing')}>{item.equipmentTag ?? '—'}</TableCell>
        <TableCell className="whitespace-nowrap">{item.orderQuantity} {item.unit}</TableCell>
        <TableCell className="whitespace-nowrap"><Status value={item.outcome} i18n={i18n} /></TableCell>
      </TableRow>)}</TableBody>
    </Table>
  </>
}

export function PbomMatchPanel({ product, i18n, snapshot }: PanelProps) {
  return <MatchingWorkspace product={product} i18n={i18n} returnViewKey={snapshot.blueprint.viewKey} />
}
export function BomChangeReviewPanel({ product, i18n, inspected, inspectionVersion, onInspect, planRuntime, onPlanReview, planReviewDisabled, planReviewError, onEditClauses, onComponentEdit, onlyChanges, onOnlyChanges }: PanelProps) {
  if (product.outcome === 'reused') return <ReuseNotice i18n={i18n} />
  return <ChangeTreeTable product={product} i18n={i18n} inspected={inspected} inspectionVersion={inspectionVersion} onInspect={onInspect} runtime={planRuntime} onSave={onPlanReview} disabled={planReviewDisabled} serverError={planReviewError} onEditClauses={onEditClauses} onComponentEdit={onComponentEdit} onlyChanges={onlyChanges} onOnlyChanges={onOnlyChanges} />
}
export function TechnicalBomPanel({ product, i18n, inspected, inspectionVersion, onInspect }: PanelProps) {
  return <><Heading title={i18n.t('materialize')} hint={i18n.t('bomHint')} />{product.outcome === 'reused' ? <ReuseNotice i18n={i18n} /> : product.bom.length ? <BomTree key={product.id} nodes={product.bom} version={product.trees?.bom ? { ...product.trees.bom, caseId: product.caseId, productLineId: product.id } : undefined} i18n={i18n} selected={inspected} onSelect={onInspect} revealRequest={inspectionVersion} /> : <Empty>{i18n.t('empty')}</Empty>}</>
}
export function MaterialResolutionPanel({ product, i18n }: PanelProps) {
  return <><Heading title={i18n.t('resolve')} hint={i18n.t('materialsHint')} />{product.materials.length ? <div className="divide-y">{product.materials.map((material) => <div key={material.id} className="flex items-center justify-between gap-3 py-4"><span className="flex items-center gap-3 text-sm"><Icon icon={PackageIcon} className="size-5 text-muted-foreground" />{i18n.localize(material.name)}</span><Status value={material.status} i18n={i18n} /></div>)}</div> : <Empty>{i18n.t('noMaterials')}</Empty>}</>
}
export function ValidationPanel({ product, i18n, inspected, onInspect, planRuntime }: PanelProps) {
  const reuse = planRuntime?.phase === 'validated' && referenceReuse(product, planRuntime)
  return <><Heading title={i18n.t(reuse ? 'bomReuseReady' : 'lock')} hint={i18n.t(reuse ? 'bomReuseReadyHint' : 'validationHint')} /><div className="divide-y">{product.checks.map((check) => <div key={check.key} className="min-w-0 space-y-2 py-4">
    <div className="flex min-w-0 items-center gap-3">{check.passed ? <Icon icon={CheckmarkCircle02Icon} className="size-5 shrink-0 text-primary" /> : <Icon icon={AlertCircleIcon} className="size-5 shrink-0 text-destructive" />}<Button variant="ghost" className="h-auto min-w-0 flex-1 justify-start whitespace-normal text-left" onClick={() => onInspect(check.key)} aria-pressed={inspected === check.key}>{i18n.localize(check.label)}</Button><StudioStatusBadge status={check.passed ? 'passed' : 'notPassed'}>{i18n.t(check.passed ? 'passed' : 'notPassed')}</StudioStatusBadge></div>
    {!check.passed && <div className="min-w-0 pl-8"><ValidationReasons check={check} product={product} i18n={i18n} runtime={planRuntime} /></div>}
  </div>)}</div>{product.outcome === 'reused' && <ReuseNotice i18n={i18n} />}</>
}
export function VersionTracePanel({ snapshot, product, i18n }: PanelProps) {
  return <><Heading title={i18n.t('history')} hint={i18n.t('historyHint')} /><ol className="space-y-0">{product.history.map((entry, index) => <li key={entry.id} className="relative flex items-start gap-4 pb-6">{index < product.history.length - 1 && <span className="absolute bottom-0 left-4 top-8 w-px bg-border" />}<span className="z-10 grid size-8 shrink-0 place-items-center rounded-full border bg-background"><Icon icon={GitBranchIcon} className="size-4 text-muted-foreground" /></span><div className="pt-1"><p className="text-sm font-medium">{i18n.localize(entry.title)}</p><p className="mt-1 font-mono text-xs text-muted-foreground">{entry.revision}{snapshot.mode === 'preview' ? ` · ${i18n.t('sample')}` : ''}</p></div></li>)}</ol></>
}
function ReuseNotice({ i18n }: { i18n: StudioI18n }) { return <div className="rounded-lg border bg-muted/30 p-5"><Icon icon={Link02Icon} className="mb-3 size-6 text-primary" /><h3 className="font-medium">{i18n.t('noChanges')}</h3><p className="mt-2 text-sm leading-6 text-muted-foreground">{i18n.t('reuseHint')}</p></div> }

export function StudioStagePanel({ tab, ...props }: PanelProps & { tab: DocumentBomTab }) {
  switch (tab) {
    case 'sources': return <SourcePackagePanel {...props} />
    case 'products': return <ProductLinesPanel {...props} />
    case 'features': return <FeatureReviewPanel {...props} />
    case 'matching': return <PbomMatchPanel {...props} />
    case 'changes': return <BomChangeReviewPanel {...props} />
    case 'bom': return <TechnicalBomPanel {...props} />
    case 'materials': return <MaterialResolutionPanel {...props} />
    case 'validation': return <ValidationPanel {...props} />
    case 'history': return <VersionTracePanel {...props} />
  }
}

export function EvidencePreviewPane({ tab, snapshot, product, i18n, inspected, inspectionVersion, onInspect, additionalEvidence, planRuntime, onPlanReview, planReviewDisabled, planReviewError, onEditClauses, onComponentEdit, sourceStatuses, onlyChanges, onOnlyChanges }: PanelProps & { tab: DocumentBomTab }) {
  const feature = inspected ? product.features.find((item) => item.key === inspected) : product.features[0]
  const operation = product.operations.find((item) => item.id === inspected || item.targetKey === inspected) ?? (!inspected ? product.operations[0] : undefined)
  const productEvidence = inspected === `product:${product.id}` || tab === 'products'
  const title = tab === 'features' ? i18n.t('evidence') : ['sources', 'products'].includes(tab) ? i18n.t('sourcePreview') : tab === 'matching' ? i18n.t('reference') : tab === 'validation' ? i18n.t('validationLocation') : i18n.t('comparison')
  const check = product.checks.find((item) => item.key === inspected)
  const candidate = product.candidates.find((item) => item.id === inspected) ?? product.candidates[0]
  const documentTab = productEvidence || ['sources', 'products', 'features'].includes(tab)
  const nodes = tab === 'matching' ? product.referenceTree : tab === 'changes' ? planComparisonTree(product) : product.bom
  if (tab === 'changes' && product.outcome !== 'reused') return <ChangeNodeInspector snapshot={snapshot} product={product} i18n={i18n} inspected={inspected} inspectionVersion={inspectionVersion} onInspect={onInspect} runtime={planRuntime} onSave={onPlanReview} disabled={planReviewDisabled} serverError={planReviewError} onEditClauses={onEditClauses} onComponentEdit={onComponentEdit} onlyChanges={onlyChanges} onOnlyChanges={onOnlyChanges} />
  return <><div className="flex h-11 shrink-0 items-center gap-2 border-b pb-3 text-sm font-semibold"><Icon icon={FileTextIcon} className="size-4" />{title}<Badge variant="outline" className="ml-auto font-normal">{snapshot.mode === 'preview' ? i18n.t('sample') : '受控资料'}</Badge></div>
    {productEvidence && !product.sourceEvidence.length && <p role="status" className="px-2 py-1 text-xs text-muted-foreground">{i18n.t('noProductEvidence')}</p>}
    {tab === 'features' && !additionalEvidence?.[inspected] && !feature?.evidence && <p role="status" className="px-2 py-1 text-xs text-muted-foreground">{i18n.t('evidenceUnavailable')}</p>}
    {documentTab ? <SourceDocumentPreview caseId={snapshot.case.id} preview={snapshot.mode === 'preview'} key={`${snapshot.case.id}:${product.id}:${tab}`} sources={snapshot.sources} sourceId={tab === 'sources' ? inspected || undefined : product.sourceIds[0]} evidence={productEvidence ? product.sourceEvidence[0] : tab === 'features' ? additionalEvidence?.[inspected] ?? feature?.evidence : undefined} request={inspectionVersion} i18n={i18n} sourceStatuses={sourceStatuses} />
      : <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-4">
        {tab === 'validation' && check ? <div className="rounded-lg border p-4"><h3 className="font-medium">{i18n.localize(check.label)}</h3><Badge variant="outline" className="my-3">{i18n.t(check.passed ? 'passed' : 'notPassed')}</Badge><ValidationReasons check={check} product={product} i18n={i18n} runtime={planRuntime} /><p className="mt-3 text-sm leading-6 text-muted-foreground">{i18n.t('validationHint')}</p></div>
          : tab === 'matching' && candidate ? <><CandidateComparison key={candidate.id} candidate={candidate} i18n={i18n} />{candidate.selected && nodes.length > 0 && <details className="mt-4 border-t pt-3"><summary className="cursor-pointer text-sm font-medium">{i18n.t('referenceStructure')}</summary><div className="mt-3"><BomTree nodes={nodes} version={product.trees?.[tab === 'matching' ? 'reference' : 'bom'] ? { ...product.trees[tab === 'matching' ? 'reference' : 'bom']!, caseId: product.caseId, productLineId: product.id } : undefined} i18n={i18n} label={title} selected={inspected} revealRequest={inspectionVersion} onSelect={onInspect} /></div></details>}</>
            : product.outcome === 'reused' && tab !== 'matching' ? <ReuseNotice i18n={i18n} />
              : nodes.length ? <><div className="mb-3 flex items-center justify-between text-xs"><span className="font-mono">{tab === 'matching' ? product.referenceBom : `${product.technicalBomId ? '技术 BOM' : 'BOM · 待生成'} · ${product.model}`}</span><Icon icon={ShieldCheckIcon} className="size-4 text-muted-foreground" /></div><BomTree key={`${product.id}:${tab}`} nodes={nodes} version={product.trees?.[tab === 'matching' ? 'reference' : 'bom'] ? { ...product.trees[tab === 'matching' ? 'reference' : 'bom']!, caseId: product.caseId, productLineId: product.id } : undefined} i18n={i18n} label={title} selected={tab === 'changes' ? operation?.targetKey ?? inspected : inspected} revealRequest={inspectionVersion} onSelect={onInspect} />{tab === 'changes' && operation && <div className="mt-5 border-t pt-4"><p className="mb-2 text-xs font-medium">{i18n.t('evidence')}</p><p className="text-sm leading-7 text-muted-foreground">{operation.evidence ? i18n.localize(operation.evidence.excerpt) : i18n.t('humanFeatureValue')}</p></div>}</> : <Empty>{i18n.t('empty')}</Empty>}
      </div>}
  </>
}
