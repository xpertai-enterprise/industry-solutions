import { BomTreeIssues } from './BomTreeIssues'
import { useLazyBomTree } from './use-lazy-bom-tree'
import * as React from 'react'
import { ComponentDraftControls, ComponentDraftDetails, componentTypeMessage } from './ComponentDraftControls'
import { ArrowRight02Icon, FileTextIcon, InfoIcon, Layers01Icon } from '@hugeicons/core-free-icons'
import { Icon, Accordion, AccordionContent, AccordionItem, AccordionTrigger, Button, Dialog, DialogContent, DialogHeader, DialogTitle } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioEvidence, StudioSnapshot } from '../../document-bom/contracts'
import { ancestorKeys } from './bom-tree-model'
import { buildChangeTree, selectedChangeRow } from './change-tree-model'
import { ChangeBadge, changeOperationAfter, changeOperationLabel, type ChangeReviewProps } from './ChangeTreeTable'
import { planReviewRows } from './plan-review-state'
import { changeReviewRows, requirementReference } from './change-review-rows'
import { issueText, planReviewStatus, requirementReviewStatus, showPlanValue, showReferenceUnit } from './plan-review-presentation'
import { PlanReviewEditor } from './PlanDifferenceReview'
import { SourceDocumentPreview } from './SourceDocumentPreview'
import { StudioStatusBadge } from './StudioStatusBadge'
import { StudioActionTooltip } from './StudioActionTooltip'

export function ChangeNodeInspector({ snapshot, ...props }: ChangeReviewProps & { snapshot: StudioSnapshot }) {
  const { product: incoming, i18n, inspected, runtime, onSave, disabled, serverError, onEditClauses, onComponentEdit, onlyChanges } = props
  const lazy = useLazyBomTree(incoming.referenceTree, incoming.trees?.reference ? { ...incoming.trees.reference, caseId: incoming.caseId, productLineId: incoming.id } : undefined)
  const product = React.useMemo(() => ({ ...incoming, referenceTree: lazy.nodes }), [incoming, lazy.nodes])
  const targetKey = incoming.operations.find(operation => operation.id === inspected)?.targetKey ?? inspected
  React.useEffect(() => { if (incoming.trees?.reference && targetKey && !lazy.nodes.some(node => node.key === targetKey) && !targetKey.startsWith('change:')) void lazy.load(targetKey) }, [incoming.trees?.reference?.artifactId, targetKey])
  const [editing, setEditing] = React.useState<string | null>(null)
  const [evidence, setEvidence] = React.useState<StudioEvidence>()
  const model = React.useMemo(() => { try { return buildChangeTree(product) } catch { return null } }, [product.referenceTree, product.operations])
  const row = model && (!incoming.trees?.reference || !targetKey || model.rows.has(targetKey) || model.operationNodes.has(inspected)) ? selectedChangeRow(model, inspected) : undefined
  const reviewRows = runtime ? planReviewRows(product, runtime, true) : []
  const editingRow = reviewRows.find(item => item.key === editing)
  const operations = row?.operations.length ? row.operations : row?.removedBy ? model?.rows.get(row.removedBy)?.operations ?? [] : []
  const comparisons = model && row ? (changeReviewRows(product, runtime, model, onlyChanges).byNode.get(row.node.key) ?? [])
    .filter(requirement => !operations.some(operation => operation.featureKey === requirement.key || operation.id === `review:${requirement.key}:structure`)) : []
  const component = runtime?.componentChanges.find(c => !c.withdrawn && operations.some(op => op.id === `component:${c.id}`))
  const path = model && row ? [...ancestorKeys(model.tree, row.node.key)].reverse().map(key => i18n.localize(model.rows.get(key)!.node.name)).join(' / ') : ''
  React.useEffect(() => { setEditing(null); setEvidence(undefined) }, [product.id, inspected])
  return <>
    <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4 text-sm font-semibold"><Icon icon={FileTextIcon} className="size-4" />{i18n.t(onlyChanges ? 'changeTreeNodeDetails' : 'inlineNodeComparisonDetails')}</div>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-testid="change-node-inspector">
      <div className="min-w-0 p-4">
      {lazy.error && <p role="alert" className="text-sm text-destructive">{i18n.t(lazy.error)}</p>}
      <BomTreeIssues issues={lazy.globalIssues} i18n={i18n} />
      {!row || !model ? <p className="p-4 text-sm text-muted-foreground">{i18n.t('changeTreeEmpty')}</p> : <>
        <p className="break-words text-xs leading-5 text-muted-foreground">{path || i18n.t('changeTreeRoot')}</p>
        <div className="my-5 flex items-start gap-3"><Icon icon={Layers01Icon} className="mt-1 size-6 shrink-0 text-muted-foreground" /><div className="min-w-0 flex-1"><h2 className="break-words text-base font-semibold">{i18n.localize(row.node.name)}</h2><p className="mt-1 break-all font-mono text-xs text-muted-foreground">{row.node.materialNo || i18n.t('changeTreeUncoded')}</p></div><ChangeBadge change={row.change} i18n={i18n} /></div>
        {row.removedBy && row.removedBy !== row.node.key && <p className="mb-3 text-sm text-destructive">{i18n.t('changeTreeRemovedWithParent')}</p>}
        {!operations.length && !comparisons.length && <p className="border-t py-5 text-sm text-muted-foreground">{i18n.t('changeTreeUnchanged')}</p>}
        {component && <div className="space-y-4 border-t pt-4"><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{i18n.t(componentTypeMessage[component.type])} · {component.quantity} {component.unit}</span><ComponentDraftControls record={component} product={product} i18n={i18n} onSave={onComponentEdit} disabled={disabled} serverError={serverError} /></div><ComponentDraftDetails record={component} product={product} i18n={i18n} /></div>}
        <Accordion key={`${product.id}:${row.node.key}`} type="multiple" defaultValue={[]} className="border-t" data-testid="change-node-operations">
        {!component && operations.map(operation => {
          const review = reviewRows.find(item => item.key === operation.featureKey)
          const status = operation.status === 'accepted' || !review ? operation.status : planReviewStatus(review)
          const before = operation.before || i18n.t('planUnknown')
          const after = changeOperationAfter(operation, model, i18n)
          const definition = runtime?.featureContract.find(feature => feature.key === operation.featureKey)
          const label = definition?.name ?? changeOperationLabel(operation, product, i18n)
          return <AccordionItem key={operation.id} value={operation.id} className="last:border-b" data-operation-id={operation.id}>
            <AccordionTrigger className="gap-3 hover:no-underline">
              <span className="min-w-0 flex-1 space-y-2">
                <span className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words text-sm font-medium">{label}</span><StudioStatusBadge status={status}>{i18n.t(status)}</StudioStatusBadge></span>
                <span className="block break-words text-xs font-normal leading-5 text-muted-foreground [overflow-wrap:anywhere]">{before} → {after}</span>
              </span>
            </AccordionTrigger>
            <AccordionContent className="px-1 pb-4 pt-1"><div className="space-y-4">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2"><div className="min-w-0 rounded-md border bg-muted/20 p-3"><p className="mb-2 text-xs text-muted-foreground">{i18n.t('changeTreeBefore')}</p><p className="break-words text-sm font-medium [overflow-wrap:anywhere]">{before}</p></div><Icon icon={ArrowRight02Icon} className="size-4 text-muted-foreground" /><div className="min-w-0 rounded-md border border-blue-500/20 bg-blue-500/5 p-3"><p className="mb-2 text-xs text-muted-foreground">{i18n.t('changeTreeAfter')}</p><p className="break-words text-sm font-medium [overflow-wrap:anywhere]">{after}</p></div></div>
            {(operation.type === 'add_component' || operation.type === 'update_quantity' || operation.type === 'remove_component') && <p className="text-sm"><span className="text-muted-foreground">{i18n.t('changeTreeQuantity')}：</span>{row.before?.quantity ?? '—'} → {row.after?.quantity ?? '—'} {row.node.unit}</p>}
            <div><h4 className="mb-2 text-sm font-medium">{i18n.t('changeTreeSource')}</h4><p className="break-words text-sm leading-6 text-muted-foreground">{operation.evidence ? i18n.localize(operation.evidence.excerpt) : review?.review?.reason ?? i18n.t('changeTreeNoEvidence')}</p>{operation.evidence && <Button variant="link" className="mt-1 h-auto whitespace-normal px-0 text-left" onClick={() => setEvidence(operation.evidence)}>{i18n.t('changeTreeViewSource')}<Icon icon={ArrowRight02Icon} className="size-4" /></Button>}</div>
            <div className="space-y-2"><p className="text-xs text-muted-foreground">{i18n.t('planChangeMode')}</p><p className="text-sm">{i18n.localize(operation.title)}</p><p className="flex items-center gap-2 text-xs text-muted-foreground"><Icon icon={InfoIcon} className="size-3.5 shrink-0" />{i18n.t('changeTreeLocated')}</p></div>
            {review && runtime && onSave ? <StudioActionTooltip label={i18n.t('planReviewEdit')} description={i18n.t('planReviewEditHelp')} disabled={disabled}><Button size="sm" variant="outline" disabled={disabled} onClick={() => setEditing(review.key)}>{i18n.t('planReviewEdit')}</Button></StudioActionTooltip> : onEditClauses && <StudioActionTooltip label={i18n.t('planEditClauses')} description={i18n.t('planEditClausesHelp')} disabled={disabled}><Button size="sm" variant="outline" disabled={disabled} onClick={onEditClauses}>{i18n.t('planEditClauses')}</Button></StudioActionTooltip>}
            </div></AccordionContent>
          </AccordionItem>
        })}
        {comparisons.map(requirement => {
          const reference = requirementReference(requirement)
          const before = `${showPlanValue(reference.value, i18n)} ${showReferenceUnit(reference.unit, requirement.observation?.unit, i18n)}`.trim()
          const after = `${showPlanValue(requirement.observation?.value, i18n)} ${requirement.observation?.unit ?? ''}`.trim()
          const reviewable = requirement.comparisonState !== 'unchanged' || Boolean(requirement.review)
          const status = requirementReviewStatus(requirement)
          return <AccordionItem key={`requirement:${requirement.key}`} value={`requirement:${requirement.key}`} className="last:border-b" data-requirement-key={requirement.key}>
            <AccordionTrigger className="gap-3 hover:no-underline"><span className="min-w-0 flex-1 space-y-2">
              <span className="flex flex-wrap items-center justify-between gap-2"><span className="min-w-0 break-words text-sm font-medium">{requirement.feature?.name ?? requirement.key}</span><StudioStatusBadge status={status} className="font-normal">{i18n.t(status)}</StudioStatusBadge></span>
              <span className="block break-words text-xs font-normal leading-5 text-muted-foreground [overflow-wrap:anywhere]">{before} → {after}</span>
            </span></AccordionTrigger>
            <AccordionContent className="px-1 pb-4 pt-1"><div className="space-y-3">
              <div className="grid grid-cols-2 gap-2"><div className="min-w-0 rounded-md border bg-muted/20 p-3"><p className="mb-2 text-xs text-muted-foreground">{i18n.t('changeTreeBefore')}</p><p className="break-words text-sm font-medium [overflow-wrap:anywhere]">{before}</p></div><div className="min-w-0 rounded-md border bg-muted/20 p-3"><p className="mb-2 text-xs text-muted-foreground">{i18n.t('changeTreeAfter')}</p><p className="break-words text-sm font-medium [overflow-wrap:anywhere]">{after}</p></div></div>
              {requirement.issues.map(issue => <p key={issue} className="text-sm text-muted-foreground">{issueText(issue, i18n)}</p>)}
              {reviewable && requirement.observation?.value != null && runtime && onSave && <Button size="sm" variant="outline" disabled={disabled} onClick={() => setEditing(requirement.key)}>{i18n.t('planReviewEdit')}</Button>}
            </div></AccordionContent>
          </AccordionItem>
        })}
        </Accordion>
      </>}
      </div>
    </div>
    {editingRow && runtime && onSave && <PlanReviewEditor key={`${product.id}:${editingRow.key}`} row={editingRow} product={product} runtime={runtime} i18n={i18n} onSave={onSave} onClose={() => setEditing(null)} disabled={disabled} serverError={serverError} />}
    <Dialog open={Boolean(evidence)} onOpenChange={open => { if (!open) setEvidence(undefined) }}><DialogContent className="flex h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl"><DialogHeader className="shrink-0 px-4 py-4 pr-12"><DialogTitle>{i18n.t('changeTreeSource')}</DialogTitle></DialogHeader><div className="min-h-0 min-w-0 flex-1 overflow-auto"><div className="flex h-full min-h-0 min-w-0 flex-col px-4 pb-4">{evidence && <SourceDocumentPreview sources={snapshot.sources} caseId={snapshot.case.id} sourceId={evidence.sourceId} evidence={evidence} preview={snapshot.mode === 'preview'} request={1} i18n={i18n} />}</div></div></DialogContent></Dialog>
  </>
}
