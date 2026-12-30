import { BomTreeIssues } from './BomTreeIssues'
import { useLazyBomTree } from './use-lazy-bom-tree'
import { STUDIO_BOM_SEARCH_LIMIT } from '../../document-bom/runtime/studio-tree-page'
import { isKnownComponentUnit } from '../../document-bom/runtime/component-requirements'
import { ComponentDraftControls, ComponentDraftEditor, ComponentDraftInfo, componentTypeMessage, type SaveComponentEdit } from './ComponentDraftControls'
import { ComponentChanges } from './ComponentChanges'
import * as React from 'react'
import {
  AddCircleIcon,
  AlertCircleIcon,
  ArrowRight01Icon,
  ArrowRight02Icon,
  FileTextIcon,
  Layers01Icon,
  MinusSignCircleIcon,
  Search01Icon
} from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Checkbox, Input, cn } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioProduct } from '../../document-bom/contracts'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { PlanReviewDecision } from '../../document-bom/runtime/plan-review-contracts'
import type { StudioI18n } from './i18n'
import { ancestorKeys } from './bom-tree-model'
import { buildChangeTree, filteredChangeRows, selectedChangeRow, type ChangeOperation, type ChangeTree, type ChangeTreeRow } from './change-tree-model'
import { changeReviewRows, requirementMatches } from './change-review-rows'
import { RequirementTableRows } from './RequirementTableRows'
import { issueText } from './plan-review-presentation'
import type { ComponentChangeRecord } from '../../document-bom/runtime/component-change-contracts'
import { StudioStatusBadge } from './StudioStatusBadge'

export interface ChangeReviewProps {
  product: StudioProduct; i18n: StudioI18n; inspected: string; inspectionVersion: number
  onlyChanges: boolean; onOnlyChanges?: (value: boolean) => void
  onInspect: (key: string) => void; runtime?: StudioRuntime['products'][number]
  onSave?: (review: PlanReviewDecision) => Promise<boolean>; disabled?: boolean; serverError?: string
  onEditClauses?: () => void
  onComponentEdit?: SaveComponentEdit
}
export function ChangeBadge({ change, i18n }: { change: ChangeTreeRow['change']; i18n: StudioI18n }) {
  if (change === 'unchanged') return <span className="text-muted-foreground">—</span>
  return <Badge variant="outline" className="studio-status whitespace-nowrap font-normal" data-tone={change === 'added' ? 'success' : change === 'removed' ? 'danger' : 'info'}>{i18n.t(change === 'updated' ? 'changeTreeModified' : change)}</Badge>
}
export function changeOperationLabel(operation: ChangeOperation, product: StudioProduct, i18n: StudioI18n) {
  return product.features.find(feature => feature.key === operation.featureKey)?.name
    ? i18n.localize(product.features.find(feature => feature.key === operation.featureKey)!.name)
    : i18n.localize(operation.title)
}
export function changeOperationAfter(operation: ChangeOperation, model: ChangeTree, i18n: StudioI18n) {
  if (operation.type === 'move_component' && operation.parentKey) {
    const parent = model.rows.get(operation.parentKey)
    return parent ? `${parent.node.materialNo} · ${i18n.localize(parent.node.name)}` : i18n.t('changeTreeTargetMissing')
  }
  return operation.after || i18n.t('planUnknown')
}
export function ChangeTreeTable(props: ChangeReviewProps) {
  const { product: incoming, i18n } = props
  const lazy = useLazyBomTree(incoming.referenceTree, incoming.trees?.reference ? { ...incoming.trees.reference, caseId: incoming.caseId, productLineId: incoming.id } : undefined)
  const product = React.useMemo(() => ({ ...incoming, referenceTree: lazy.nodes }), [incoming, lazy.nodes])
  const model = React.useMemo(() => { try { return buildChangeTree(product) } catch { return null } }, [product.referenceTree, product.operations])
  if (!model) return <p role="alert" className="p-4 text-destructive">{i18n.t('invalidTree')}</p>
  return <>{lazy.error && <p role="alert" className="text-sm text-destructive">{i18n.t(lazy.error)}</p>}<BomTreeIssues issues={lazy.globalIssues} i18n={props.i18n} /><IndexedChangeTree key={`${product.id}:${product.trees?.reference?.artifactId ?? ''}`} {...props} product={product} model={model} lazy={lazy} /></>
}

function IndexedChangeTree({ model, product, i18n, inspected, inspectionVersion, onInspect, runtime, onSave, disabled, serverError, onEditClauses, onComponentEdit, onlyChanges, onOnlyChanges, lazy }: ChangeReviewProps & { model: ChangeTree; lazy: ReturnType<typeof useLazyBomTree> }) {
  const [expanded, setExpanded] = React.useState(() => new Set(product.trees?.reference ? model.tree.roots.map(node => node.key) : model.tree.branchKeys))
  const [search, setSearch] = React.useState('')
  const [focused, setFocused] = React.useState<string>()
  const rowRefs = React.useRef(new Map<string, HTMLTableRowElement>())
  const [pendingOpen, setPendingOpen] = React.useState(true)
  const [requirementGroups, setRequirementGroups] = React.useState(new Set<string>())
  const [editing, setEditing] = React.useState<{ kind: 'requirement'; key: string } | { kind: 'component'; key: string; type: ComponentChangeRecord['type'] }>()
  const reviews = changeReviewRows(product, runtime, model, onlyChanges)
  const reviewProps = { product, runtime, i18n, inspected, inspectionVersion, onInspect, onSave, disabled, serverError, onlyChanges }
  const editRequirement = (key?: string) => setEditing(key ? { kind: 'requirement', key } : undefined)
  const toggleRequirements = (key: string) => {
    const opening = !requirementGroups.has(key)
    setRequirementGroups(current => { const next = new Set(current); if (opening) next.add(key); else next.delete(key); return next })
    if (opening && product.trees?.reference && lazy.remaining(key) > 0) void lazy.load(key)
  }
  const extraNodes = new Set([...reviews.byNode].filter(([, rows]) => rows.some(row => requirementMatches(row, search))).map(([key]) => key))
  const pendingRows = reviews.pending.filter(row => requirementMatches(row, search))
  const selected = selectedChangeRow(model, inspected)
  const visible = filteredChangeRows(model, expanded, search, onlyChanges, extraNodes)
  const focusKey = visible.some(row => row.node.key === focused) ? focused : visible.some(row => row.node.key === selected?.node.key) ? selected?.node.key : visible[0]?.node.key
  const filtered = Boolean(search.trim() || onlyChanges)
  const changed = [...model.rows.values()].filter(row => row.change !== 'unchanged').length
  const remaining = reviews.rows.filter(row => row.issues.length > 0).length
  const otherRows = reviews.otherBlockers.filter(row => i18n.localize(row).toLowerCase().includes(search.trim().toLowerCase()))
  const unlocated = reviews.unlocated.filter(op => `${i18n.localize(op.title)} ${op.before} ${op.after}`.toLowerCase().includes(search.trim().toLowerCase()))
  React.useEffect(() => { setExpanded(current => product.trees?.reference ? new Set([...current, ...model.tree.roots.map(node => node.key)]) : new Set(model.tree.branchKeys)) }, [model])
  React.useEffect(() => {
    if (selected) setExpanded(current => new Set([...current, ...ancestorKeys(model.tree, selected.node.key)]))
  }, [selected?.node.key, inspectionVersion, model])
  React.useEffect(() => { if (inspectionVersion && selected) rowRefs.current.get(selected.node.key)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [selected?.node.key, inspectionVersion])
  const focus = (key?: string) => { if (key) { setFocused(key); const row = rowRefs.current.get(key); row?.focus({ preventScroll: true }); row?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) } }
  const toggle = (key: string) => {
    const opening = !expanded.has(key)
    setExpanded(current => { const next = new Set(current); if (opening) next.add(key); else next.delete(key); return next })
    if (opening && product.trees?.reference && lazy.remaining(key) > 0) void lazy.load(key)
  }
  const keyDown = (event: React.KeyboardEvent<HTMLTableRowElement>, index: number) => {
    if (event.target !== event.currentTarget || !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' '].includes(event.key)) return
    event.preventDefault()
    const node = visible[index].node, children = model.tree.children.get(node.key) ?? []
    if (event.key === 'ArrowDown') focus(visible[Math.min(index + 1, visible.length - 1)]?.node.key)
    if (event.key === 'ArrowUp') focus(visible[Math.max(index - 1, 0)]?.node.key)
    if (event.key === 'Home') focus(visible[0]?.node.key)
    if (event.key === 'End') focus(visible[visible.length - 1]?.node.key)
    if (event.key === 'ArrowRight' && (children.length || node.childCount)) { if (!expanded.has(node.key) && !filtered) toggle(node.key); else focus(visible[index + 1]?.node.key) }
    if (event.key === 'ArrowLeft') { if (children.length && expanded.has(node.key) && !filtered) toggle(node.key); else focus(node.parentKey ?? undefined) }
    if (event.key === 'Enter' || event.key === ' ') onInspect(node.key)
  }
  return <section className="space-y-3" data-testid="change-tree-review">
    <ComponentChanges product={product} runtime={runtime} i18n={i18n} onSave={onComponentEdit} disabled={disabled} serverError={serverError} />
    <p className="text-xs text-muted-foreground">{product.referenceBom}</p>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="relative min-w-48 flex-1 sm:max-w-72"><Icon icon={Search01Icon} className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" maxLength={product.trees?.reference ? STUDIO_BOM_SEARCH_LIMIT : undefined} aria-label={i18n.t('inlineSearch')} placeholder={i18n.t('inlineSearch')} value={search} onChange={event => {
        setSearch(event.target.value)
        if (lazy.search && event.target.value.trim() !== lazy.search) lazy.searchAll('')
      }} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && product.trees?.reference) lazy.searchAll(search) }} /></div>
      {product.trees?.reference && <Button variant="outline" size="sm" disabled={lazy.loading} onClick={() => lazy.searchAll(search)}>搜索整棵 BOM</Button>}
      <div className="flex flex-wrap items-center gap-3"><label className="flex cursor-pointer items-center gap-2 whitespace-nowrap text-sm"><Checkbox checked={onlyChanges} onCheckedChange={checked => {
        const next = checked === true
        if (!next) setRequirementGroups(new Set(changeReviewRows(product, runtime, model, false).byNode.keys()))
        onOnlyChanges?.(next)
      }} />{i18n.t('changeTreeOnlyChanges')}</label><Button size="sm" variant="ghost" disabled={filtered || Boolean(product.trees?.reference)} onClick={() => setExpanded(new Set(product.trees?.reference ? model.tree.roots.map(node => node.key) : model.tree.branchKeys))}>{i18n.t('expandAll')}</Button><Button size="sm" variant="ghost" disabled={filtered} onClick={() => { setExpanded(new Set()); setFocused(model.tree.roots[0]?.key) }}>{i18n.t('collapseAll')}</Button></div>
    </div>
    {(model.rows.size || reviews.rows.length || otherRows.length || unlocated.length) ? <div className="max-h-[60dvh] overflow-auto rounded-lg border" data-testid="change-tree-scroll">
      <table role="treegrid" aria-label={i18n.t('changeTreeTitle')} className="w-full min-w-[820px] table-fixed text-sm">
        <colgroup><col className="w-[34%]" /><col className="w-[9%]" /><col className="w-[12%]" /><col className="w-[25%]" /><col className="w-[20%]" /></colgroup>
        <thead className="sticky top-0 z-10 bg-muted text-left text-xs text-muted-foreground"><tr>{(['changeTreeNode', 'changeTreeChange', 'changeTreeQuantity', 'changeTreeSummary', 'changeTreeReview'] as const).map(key => <th key={key} scope="col" className="px-3 py-3 font-medium">{i18n.t(key)}</th>)}</tr></thead>
        <tbody>{visible.map(({ node, level }, index) => {
          const row = model.rows.get(node.key)!, hasChildren = model.tree.children.has(node.key) || Boolean(node.childCount)
          const operations = row.operations.length ? row.operations : row.removedBy ? model.rows.get(row.removedBy)?.operations ?? [] : []
          const component = runtime?.componentChanges.find(c => !c.withdrawn && operations.some(op => op.id === `component:${c.id}`))
          const first = operations[0], name = i18n.localize(node.name)
          const accepted = operations.length > 0 && operations.every(op => op.status === 'accepted')
          const summary = component ? (component.type === 'add_component' ? `${i18n.t('componentParent')}：${(model.rows.has(component.targetNodeKey) ? i18n.localize(model.rows.get(component.targetNodeKey)!.node.name) : i18n.t('changeTreeTargetMissing'))}` : component.type === 'replace_component' ? `${i18n.t('componentReplace')}：${component.candidate?.name ?? component.materialName}` : i18n.t(componentTypeMessage[component.type])) : row.removedBy && row.removedBy !== node.key ? i18n.t('changeTreeRemovedWithParent') : first ? `${changeOperationLabel(first, product, i18n)}: ${first.before || i18n.t('planUnknown')} → ${changeOperationAfter(first, model, i18n)}` : '—'
          const icon = row.change === 'added' ? AddCircleIcon : row.change === 'removed' ? MinusSignCircleIcon : Layers01Icon
          const requirements = (reviews.byNode.get(node.key) ?? []).filter(r => requirementMatches(r, search))
          const showRequirements = Boolean(search.trim()) || requirementGroups.has(node.key)
          return <React.Fragment key={node.key}><tr ref={element => { if (element) rowRefs.current.set(node.key, element); else rowRefs.current.delete(node.key) }} role="row" aria-level={level} aria-expanded={hasChildren ? filtered || expanded.has(node.key) : undefined} aria-selected={selected?.node.key === node.key}
            tabIndex={focusKey === node.key ? 0 : -1} onFocus={() => setFocused(node.key)} onKeyDown={event => keyDown(event, index)} onClick={() => onInspect(node.key)} data-node-key={node.key} data-change={row.change}
            className={cn('change-tree-row cursor-pointer border-t outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', selected?.node.key === node.key && 'change-tree-selected')}>
            <td className="py-2 pr-3" style={{ paddingLeft: 8 + (level - 1) * 18 }}><div className="flex min-w-0 items-center gap-2">
              {hasChildren ? <Button size="icon" variant="ghost" tabIndex={-1} disabled={filtered && !product.trees?.reference} className="size-6 shrink-0" aria-label={`${i18n.t(filtered || expanded.has(node.key) ? 'collapse' : 'expand')} ${name}`} onClick={event => { event.stopPropagation(); toggle(node.key); focus(node.key) }}><Icon icon={ArrowRight01Icon} className={cn('size-4', (filtered || expanded.has(node.key)) && 'rotate-90')} /></Button> : <span className="w-6 shrink-0" />}
              {(node.descendantChanges ?? 0) > 0 && <span className="text-xs text-muted-foreground">分支变更 {node.descendantChanges}</span>}{(node.descendantIssues ?? 0) > 0 && <span className="text-xs text-amber-700">待处理 {node.descendantIssues}</span>}
              <Icon icon={icon} className="size-4 shrink-0 text-muted-foreground" /><span className="min-w-0"><span className={cn('block break-words font-medium leading-5', row.change === 'removed' && 'line-through text-muted-foreground')}>{name}</span>{Boolean(node.descendantChanges || node.descendantIssues) && <span className="block text-xs text-muted-foreground">变更 {node.descendantChanges ?? 0} · 待处理 {node.descendantIssues ?? 0}</span>}<span className="mt-0.5 block truncate font-mono text-xs text-muted-foreground" title={node.materialNo}>{node.materialNo || i18n.t('changeTreeUncoded')}</span></span>
            </div></td>
            <td className="px-3 py-2">{component ? <Badge variant="outline" className="whitespace-nowrap font-normal">{i18n.t(componentTypeMessage[component.type])}</Badge> : <ChangeBadge change={row.change} i18n={i18n} />}</td>
            <td className="px-3 py-2 tabular-nums"><div className="flex flex-wrap items-center gap-1.5"><span>{row.before?.quantity ?? '—'}</span><Icon icon={ArrowRight02Icon} className="size-3 text-muted-foreground" /><span>{row.after?.quantity ?? '—'}</span></div><span className="text-xs text-muted-foreground">{row.before && row.after && row.before.unit !== row.after.unit ? `${isKnownComponentUnit(row.before.unit) ? row.before.unit : i18n.t('componentUnitUnknown')} → ${isKnownComponentUnit(row.after.unit) ? row.after.unit : i18n.t('componentUnitUnknown')}` : isKnownComponentUnit(row.node.unit) ? row.node.unit : i18n.t('componentUnitUnknown')}</span></td>
            <td className="px-3 py-2"><p className="line-clamp-2 break-words text-xs leading-5" title={summary}>{summary}</p>{operations.length > 1 && <p className="mt-1 text-xs text-muted-foreground">{i18n.t('changeTreeMore', { count: operations.length - 1 })}</p>}</td>
            <td className="px-3 py-2">{component ? <div><ComponentDraftControls record={component} product={product} i18n={i18n} onSave={onComponentEdit} disabled={disabled} serverError={serverError} onEdit={type => setEditing({ kind: 'component', key: component.id, type })} /><ComponentDraftInfo record={component} product={product} i18n={i18n} /></div> : operations.length ? <div><StudioStatusBadge status={accepted ? 'accepted' : first?.status === 'conflict' ? 'conflict' : 'review'}>{i18n.t(accepted ? 'accepted' : first?.status === 'conflict' ? 'conflict' : 'review')}</StudioStatusBadge></div> : <span className="text-muted-foreground">—</span>}{requirements.length > 0 && <Button size="sm" variant="ghost" className="mt-1 h-auto whitespace-normal px-1 text-xs" aria-expanded={showRequirements} onClick={e => { e.stopPropagation(); toggleRequirements(node.key) }}>{i18n.t(onlyChanges ? 'inlineNodeRequirements' : 'inlineNodeComparisons', { count: requirements.length })}<Icon icon={ArrowRight01Icon} className={cn('ml-1 size-3 shrink-0', showRequirements && 'rotate-90')} /></Button>}</td>
          </tr>
          {product.trees?.reference && (expanded.has(node.key) || filtered) && lazy.remaining(node.key) > 0 && <tr><td colSpan={5}><Button variant="link" size="sm" disabled={lazy.loading} onClick={() => void lazy.load(node.key)}>加载 {name} 的子项（剩余 {lazy.remaining(node.key)}）</Button></td></tr>}
          {component && editing?.kind === 'component' && editing.key === component.id && <tr role="row" className="border-t bg-muted/30"><td colSpan={5} className="p-0"><ComponentDraftEditor key={`${component.id}:${editing.type}`} record={component} product={product} i18n={i18n} initialType={editing.type} inline onSave={onComponentEdit} disabled={disabled} serverError={serverError} onClose={() => setEditing(undefined)} /></td></tr>}
          {showRequirements && <RequirementTableRows {...reviewProps} rows={requirements} level={level + 1} editing={editing?.kind === 'requirement' ? editing.key : undefined} onEdit={editRequirement} />}
          </React.Fragment>
        })}
        {pendingRows.length > 0 && <tr role="row" aria-level={1} aria-expanded={pendingOpen || Boolean(search.trim())} className="border-t bg-muted/40" data-testid="change-tree-unlocated"><td colSpan={5} className="p-2"><Button size="sm" variant="ghost" aria-expanded={pendingOpen || Boolean(search.trim())} onClick={() => setPendingOpen(open => !open)}><Icon icon={ArrowRight01Icon} className={cn('mr-2 size-4', (pendingOpen || search.trim()) && 'rotate-90')} /><Icon icon={FileTextIcon} className="mr-2 size-4" />{i18n.t('inlineRequirements')}<Badge variant="outline" className="ml-2 font-normal">{pendingRows.length}</Badge></Button></td></tr>}
        {(pendingOpen || Boolean(search.trim())) && <RequirementTableRows {...reviewProps} rows={pendingRows} pending editing={editing?.kind === 'requirement' ? editing.key : undefined} onEdit={editRequirement} />}
        {unlocated.map(op => <tr key={`unlocated:${op.id}`} role="row" aria-level={1} className="border-t"><td className="px-3 py-3"><div className="flex items-center gap-2"><Icon icon={AlertCircleIcon} className="size-4 shrink-0 text-muted-foreground" />{i18n.localize(op.title)}</div></td><td className="px-3 py-3"><Badge variant="outline">{i18n.t('inlinePending')}</Badge></td><td className="px-3 py-3">—</td><td className="px-3 py-3 text-xs text-muted-foreground">{product.trees?.reference ? '目标节点尚未加载' : i18n.t('changeTreeTargetMissing')}</td><td className="px-3 py-3">{product.trees?.reference && <Button size="sm" variant="outline" disabled={lazy.loading} onClick={() => { void lazy.load(op.targetKey); onInspect(op.targetKey) }}>加载目标节点</Button>}{onEditClauses && <Button size="sm" variant="outline" disabled={disabled} onClick={onEditClauses}>{i18n.t('planEditClauses')}</Button>}</td></tr>)}
        {otherRows.map((issue, index) => <tr key={`check:${index}`} role="row" aria-level={1} className="border-t"><td className="px-3 py-3"><div className="flex items-center gap-2"><Icon icon={AlertCircleIcon} className="size-4 shrink-0 text-muted-foreground" />{i18n.t('inlineChecks')}</div></td><td colSpan={3} className="px-3 py-3 text-sm text-muted-foreground">{issueText(i18n.localize(issue),i18n)}</td><td className="px-3 py-3"><Badge variant="outline">{i18n.t('pending')}</Badge></td></tr>)}
        </tbody>
      </table>
      {!visible.length && !pendingRows.length && !otherRows.length && !unlocated.length && <p role="status" className="p-8 text-center text-sm text-muted-foreground">{i18n.t('changeTreeNoResults')}</p>}
    </div> : <p className="rounded-lg border p-8 text-center text-sm text-muted-foreground">{i18n.t('changeTreeEmpty')}</p>}
    {lazy.results && <div className="flex gap-2"><Button variant="outline" disabled={lazy.results.page <= 1 || lazy.loading} onClick={() => lazy.searchAll(lazy.search, lazy.results!.page - 1)}>上一页</Button><span>匹配 {lazy.results.matching} 项</span><Button variant="outline" disabled={!lazy.results.hasMore || lazy.loading} onClick={() => lazy.searchAll(lazy.search, lazy.results!.page + 1)}>下一页</Button></div>}
    <div className="text-xs text-muted-foreground">{i18n.t('changeTreeCount', { count: changed })} · {i18n.t('inlineReviewCount', { count: remaining })} · {i18n.t('changeTreeDraftHint')}</div>

  </section>
}
