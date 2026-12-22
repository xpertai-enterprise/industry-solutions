import * as React from 'react'
import {
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowRight01Icon,
  ArrowRight02Icon,
  BoxesIcon,
  Cancel01Icon,
  DatabaseIcon,
  ExternalLinkIcon,
  FileSearchCornerIcon,
  GitBranchIcon,
  InfoIcon,
  ListFilterIcon,
  PackageIcon,
  PencilIcon,
  Search01Icon,
  Tick02Icon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  Badge, Button, Checkbox, HoverCard, HoverCardContent, HoverCardTrigger, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, cn
} from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, objectValue, stringValue, type JsonObject } from '../../bridge'
import { knowledgeEvidenceNavigation, pbomRootNavigation, superBomVersionNavigation } from '../../navigation'
import type { StepWorkspaceProps } from '../../shared/contracts'
import { remoteBridge } from '../../bridge'

type ReviewTreeProps = {
  projection?: JsonObject
  busy: string
  embedded?: boolean
  i18n: StepWorkspaceProps['i18n']
  onAccept: (item: JsonObject) => void
  onBatchAccept: (items: JsonObject[]) => void
  onEdit: (item: JsonObject) => void
  onOpenDiagnostics: () => void
  onNavigateToPbomSelection: () => void
  pbomSelectionIntegrated?: boolean
  reviewActionsEnabled?: boolean
}

type TreeNode = {
  nodeKey: string
  parentNodeKey: string
  nodeType: string
  description: string
  specification: string
  quantity: number
  unit: string
  position: number
  metadata: JsonObject
  features: JsonObject[]
  changes: JsonObject[]
}

type StatusFilter = 'all' | 'pending' | 'accepted' | 'conflict' | 'recognized'
type ItemFilter = 'all' | 'component' | 'feature' | 'change'

/** Renders the selected PBOM hierarchy, falling back to the frozen Super BOM until selection. */
export function TechnicalNoticeReviewTree({
  projection, busy, embedded = false, i18n, onAccept, onBatchAccept, onEdit, onOpenDiagnostics, onNavigateToPbomSelection,
  pbomSelectionIntegrated = false, reviewActionsEnabled = true
}: ReviewTreeProps) {
  const nodes = React.useMemo(() => parseNodes(projection), [projection])
  const unlocated = React.useMemo(() => objectArray(projection?.['unlocated']), [projection])
  const awaitingPbom = !objectValue(projection?.['selectedPbom'])
  const [query, setQuery] = React.useState('')
  const [status, setStatus] = React.useState<StatusFilter>('all')
  const [operation, setOperation] = React.useState('all')
  const [itemFilter, setItemFilter] = React.useState<ItemFilter>('all')
  const [confidence, setConfidence] = React.useState('0')
  const [onlyChanged, setOnlyChanged] = React.useState(false)
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set())
  const [selectedNodeKey, setSelectedNodeKey] = React.useState('')
  const [selectedItemId, setSelectedItemId] = React.useState('')
  const [checkedIds, setCheckedIds] = React.useState<Set<string>>(new Set())

  const indexes = React.useMemo(() => buildIndexes(nodes), [nodes])
  React.useEffect(() => {
    setExpanded(new Set(nodes.map((node) => node.nodeKey)))
    const firstChanged = nodes.find((node) => node.changes.length)
    const first = firstChanged ?? nodes[0]
    setSelectedNodeKey(first?.nodeKey ?? '')
    setSelectedItemId(stringValue(first?.changes[0]?.['id']))
  }, [stringValue(projection?.['interpretationId'])])

  React.useEffect(() => setCheckedIds(new Set()), [numberValue(projection?.['interpretationRevision'])])

  const filteredKeys = React.useMemo(() => filterNodeKeys(nodes, indexes, {
    query, status, operation, itemFilter, confidence: Number(confidence), onlyChanged
  }), [nodes, indexes, query, status, operation, itemFilter, confidence, onlyChanged])
  const rows = React.useMemo(() => flattenVisible(indexes, filteredKeys, expanded), [indexes, filteredKeys, expanded])
  const pendingVisible = React.useMemo(() => rows.flatMap(({ node }) => node.changes)
    .filter((item) => isPending(item)), [rows])
  const selectedNode = indexes.byKey.get(selectedNodeKey) ?? rows[0]?.node
  const selectedLocation = unlocated.find((entry) => stringValue(objectValue(entry['item'])?.['id']) === selectedItemId)
  const selectedItem = selectedItemId
    ? [...(selectedNode?.changes ?? []), ...(selectedNode?.features ?? [])].find((item) => stringValue(item['id']) === selectedItemId)
      ?? findItem(nodes, selectedItemId)
      ?? objectValue(selectedLocation?.['item'])
    : undefined
  const allVisibleChecked = pendingVisible.length > 0 && pendingVisible.every((item) => checkedIds.has(stringValue(item['id'])))

  const toggleExpanded = (nodeKey: string) => setExpanded((current) => {
    const next = new Set(current)
    if (next.has(nodeKey)) next.delete(nodeKey)
    else next.add(nodeKey)
    return next
  })
  const selectNode = (node: TreeNode) => {
    setSelectedNodeKey(node.nodeKey)
    setSelectedItemId(stringValue(node.changes[0]?.['id']) || stringValue(node.features[0]?.['id']))
  }
  const toggleChecked = (ids: string[], checked: boolean) => setCheckedIds((current) => {
    const next = new Set(current)
    ids.forEach((id) => checked ? next.add(id) : next.delete(id))
    return next
  })
  const resetFilters = () => {
    setQuery(''); setStatus('all'); setOperation('all'); setItemFilter('all'); setConfidence('0'); setOnlyChanged(false)
  }
  const filtersActive = Boolean(query || status !== 'all' || operation !== 'all' || itemFilter !== 'all' || confidence !== '0' || onlyChanged)

  return <div className={cn('overflow-hidden bg-background', !embedded && 'rounded-lg border shadow-sm')} data-testid="technical-notice-review-tree">
    <div className="grid gap-2 border-b p-2 xl:grid-cols-[minmax(250px,1.35fr)_150px_170px_160px_140px_minmax(220px,1fr)]">
      <div className="relative"><Icon icon={Search01Icon} className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={query} onChange={(event) => setQuery(event.target.value)} className="pl-9" placeholder={i18n.t('notice.tree.search')} /></div>
      <FilterSelect label={i18n.t('notice.status')} value={status} onValueChange={(value) => setStatus(value as StatusFilter)} options={[
        ['all', i18n.t('notice.filter.all')], ['pending', i18n.t('notice.filter.pending')], ['accepted', i18n.t('notice.accepted')], ['conflict', i18n.t('notice.filter.conflict')], ['recognized', i18n.t('notice.filter.recognized')]
      ]} />
      <FilterSelect label={i18n.t('notice.operation')} value={operation} onValueChange={setOperation} options={[
        ['all', i18n.t('notice.filter.all')], ...OPERATION_TYPES.map((value) => [value, operationLabel(value, i18n)] as [string, string])
      ]} />
      <FilterSelect label={i18n.t('notice.tree.itemType')} value={itemFilter} onValueChange={(value) => setItemFilter(value as ItemFilter)} options={[
        ['all', i18n.t('notice.filter.all')], ['component', i18n.t('notice.tree.components')], ['feature', i18n.t('notice.featuresTitle')], ['change', i18n.t('notice.tree.changes')]
      ]} />
      <FilterSelect label={i18n.t('notice.confidence')} value={confidence} onValueChange={setConfidence} options={[
        ['0', i18n.t('notice.filter.all')], ['0.8', '≥ 80%'], ['0.9', '≥ 90%'], ['0.95', '≥ 95%']
      ]} />
      <div className="flex min-h-9 items-center justify-between gap-2 rounded-md border px-3">
        <label className="flex min-w-0 items-center gap-2 text-sm"><Switch checked={onlyChanged} onCheckedChange={setOnlyChanged} /><span className="truncate">{i18n.t('notice.tree.changedPathsOnly')}</span></label>
        <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => setExpanded(new Set())}>{i18n.t('notice.tree.collapseAll')}</Button>
      </div>
    </div>

    <StructureBasisBar
      projection={projection}
      i18n={i18n}
      onNavigateToPbomSelection={onNavigateToPbomSelection}
      pbomSelectionIntegrated={pbomSelectionIntegrated}
    />

    <div className="grid min-h-[560px] xl:grid-cols-[minmax(0,2fr)_minmax(340px,1fr)]">
      <div className="min-w-0 border-b xl:border-b-0 xl:border-r">
        {reviewActionsEnabled ? <div className="flex min-h-12 flex-wrap items-center gap-2 border-b px-3 py-2">
          <Checkbox checked={allVisibleChecked} onCheckedChange={(value) => toggleChecked(pendingVisible.map((item) => stringValue(item['id'])), value === true)} aria-label={i18n.t('notice.tree.selectVisible')} />
          <span className="text-sm text-muted-foreground">{i18n.t('notice.tree.selectedCount', { count: checkedIds.size })}</span>
          <Button type="button" variant="outline" size="sm" className="border-emerald-500/35 text-emerald-700" disabled={!checkedIds.size || busy !== ''} onClick={() => onBatchAccept(nodes.flatMap((node) => node.changes).filter((item) => checkedIds.has(stringValue(item['id']))))}><Icon icon={Tick02Icon} className="size-4" />{i18n.t('notice.tree.batchAccept')}</Button>
          <Button type="button" variant="outline" size="sm" disabled={checkedIds.size !== 1} onClick={() => {
            const item = nodes.flatMap((node) => node.changes).find((candidate) => checkedIds.has(stringValue(candidate['id'])))
            if (item) onEdit(item)
          }}><Icon icon={PencilIcon} className="size-4" />{i18n.t('notice.tree.batchCorrect')}</Button>
          {filtersActive ? <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={resetFilters}><Icon icon={Cancel01Icon} className="size-4" />{i18n.t('notice.tree.clearFilters')}</Button> : null}
        </div> : null}
        <div className="max-h-[calc(100vh-310px)] min-h-[510px] overflow-auto">
          <Table className="min-w-[760px] table-fixed">
            <TableHeader className="sticky top-0 z-10 bg-background"><TableRow>
              <TableHead className="w-10"><span className="sr-only">{i18n.t('notice.tree.selectVisible')}</span></TableHead>
              <TableHead className="w-[54%]">{i18n.t('notice.tree.positionMaterialName')}</TableHead>
              <TableHead className="w-20 text-center">{i18n.t('notice.quantity')}</TableHead>
              <TableHead className="w-28">{i18n.t('notice.operation')}</TableHead>
              <TableHead className="w-28">{i18n.t('notice.status')}</TableHead>
              <TableHead className="w-24 text-right">{i18n.t('notice.confidence')}</TableHead>
            </TableRow></TableHeader>
            <TableBody>{rows.map(({ node, depth }) => {
              const children = indexes.children.get(node.nodeKey) ?? []
              const pending = node.changes.filter(isPending)
              const selected = selectedNode?.nodeKey === node.nodeKey
              const confidenceValue = nodeConfidence(node)
              return <TableRow key={node.nodeKey} className={cn('cursor-pointer align-top', selected && 'bg-primary/5 outline outline-1 -outline-offset-1 outline-primary/45')} onClick={() => selectNode(node)}>
                <TableCell className="pt-3">{reviewActionsEnabled ? <Checkbox checked={pending.length > 0 && pending.every((item) => checkedIds.has(stringValue(item['id'])))} disabled={!pending.length} onClick={(event) => event.stopPropagation()} onCheckedChange={(value) => toggleChecked(pending.map((item) => stringValue(item['id'])), value === true)} /> : null}</TableCell>
                <TableCell className="relative p-0">
                  <TreeGuides depth={depth} />
                  <div className="relative z-[1] flex min-h-14 min-w-0 items-start py-2.5 pr-4" style={{ paddingLeft: 12 + depth * 24 }}>
                    <Button type="button" variant="ghost" size="icon-sm" className="mr-1 size-7 shrink-0" disabled={!children.length} onClick={(event) => { event.stopPropagation(); toggleExpanded(node.nodeKey) }} aria-label={expanded.has(node.nodeKey) ? i18n.t('notice.tree.collapse') : i18n.t('notice.tree.expand')}>
                      {children.length ? expanded.has(node.nodeKey) ? <Icon icon={ArrowDown01Icon} className="size-4" /> : <Icon icon={ArrowRight01Icon} className="size-4" /> : <span className="size-4" />}
                    </Button>
                    <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md border bg-muted/30"><Icon icon={PackageIcon} className="size-4" /></span>
                    <div className="ml-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium">{node.position || '—'} {node.description}</span>{node.specification ? <span className="text-muted-foreground">/ {node.specification}</span> : null}{operationBadges(node, i18n)}</div>
                      {node.features.length ? <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">{i18n.t('notice.tree.featureSummary')}: {node.features.slice(0, 4).map(featureSummary).join(' · ')}</p> : null}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="py-3 text-center">{node.quantity} {node.unit}</TableCell>
                <TableCell className="py-3 text-sm">{node.changes.length ? operationLabel(primaryOperation(node), i18n) : '—'}</TableCell>
                <TableCell className="py-3"><NodeStatus node={node} i18n={i18n} /></TableCell>
                <TableCell className="py-3 text-right text-sm font-medium">{confidenceValue ? `${Math.round(confidenceValue * 100)}%` : '—'}</TableCell>
              </TableRow>
            })}</TableBody>
          </Table>
          {!rows.length ? <div className="grid min-h-64 place-items-center px-6 text-center"><div><Icon icon={ListFilterIcon} className="mx-auto mb-3 size-7 text-muted-foreground" /><p className="text-sm font-medium">{i18n.t('notice.tree.noMatches')}</p><Button type="button" variant="link" onClick={resetFilters}>{i18n.t('notice.tree.clearFilters')}</Button></div></div> : null}
          {unlocated.length ? <UnlocatedRows entries={unlocated} awaitingPbom={awaitingPbom} selectedItemId={selectedItemId} onSelect={(entry) => { const item = objectValue(entry['item']); setSelectedNodeKey(''); setSelectedItemId(stringValue(item?.['id'])) }} i18n={i18n} /> : null}
        </div>
        <div className="flex min-h-11 items-center justify-between border-t px-4 text-xs text-muted-foreground"><span>{i18n.t('notice.tree.itemCount', { count: rows.length })}</span><Button type="button" variant="ghost" size="sm" onClick={onOpenDiagnostics}><Icon icon={AlertCircleIcon} className="size-4" />{i18n.t('notice.openDiagnostics')}</Button></div>
      </div>
      <ReviewInspector node={selectedNode} item={selectedItem} unlocated={selectedLocation} awaitingPbom={awaitingPbom} busy={busy} indexes={indexes} i18n={i18n} onAccept={onAccept} onEdit={onEdit} reviewActionsEnabled={reviewActionsEnabled} />
    </div>
  </div>
}

function TreeGuides({ depth }: { depth: number }) {
  if (depth <= 0) return null
  return <span className="pointer-events-none absolute inset-0" aria-hidden>
    {Array.from({ length: depth }, (_, index) => {
      const level = index + 1
      return <span
        key={level}
        className="absolute inset-y-0 w-px bg-border"
        style={{ left: 12 + level * 24 - 14 }}
      />
    })}
    <span
      className="absolute h-px w-[14px] bg-border"
      style={{ left: 12 + depth * 24 - 14, top: '50%' }}
    />
  </span>
}

function StructureBasisBar({
  projection,
  i18n,
  onNavigateToPbomSelection,
  pbomSelectionIntegrated
}: {
  projection?: JsonObject
  i18n: StepWorkspaceProps['i18n']
  onNavigateToPbomSelection: () => void
  pbomSelectionIntegrated: boolean
}) {
  const superBom = objectValue(projection?.['superBom'])
  const selectedPbom = objectValue(projection?.['selectedPbom'])
  const structureSource = stringValue(projection?.['structureSource'])
  const superBomVersionId = stringValue(superBom?.['versionId'])
  const pbomRootId = stringValue(selectedPbom?.['rootId'])
  const open = async (navigation: ReturnType<typeof superBomVersionNavigation>) => {
    try {
      await remoteBridge.invokeClientCommand(navigation.commandKey, navigation.payload)
    } catch {
      remoteBridge.notify('error', i18n.t('notice.tree.navigationFailed'))
    }
  }

  return <div className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1.5 border-b bg-muted/[0.025] px-3 py-1.5 text-sm">
    <Icon icon={DatabaseIcon} className="size-4 shrink-0 text-muted-foreground" />
    <span className="shrink-0 text-muted-foreground">{i18n.t('notice.tree.structureBasis')}</span>
    <Badge variant="outline" className={cn(structureSource === 'selected_pbom' && 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700')}>
      {i18n.t(structureSource === 'selected_pbom' ? 'notice.tree.actualPbomTree' : 'notice.tree.superBomPreview')}
    </Badge>
    <span className="font-medium">
      {stringValue(superBom?.['familyName']) || stringValue(superBom?.['familyCode']) || 'Super BOM'}
      {' · '}{stringValue(superBom?.['version']) || '—'}
      {numberValue(superBom?.['revision']) ? ` · R${numberValue(superBom?.['revision'])}` : ''}
    </span>
    {superBomVersionId ? <Button type="button" variant="link" size="sm" className="h-auto px-0" onClick={() => void open(superBomVersionNavigation(superBomVersionId))}>
      {i18n.t('notice.tree.openSuperBom')}<Icon icon={ExternalLinkIcon} className="size-3.5" />
    </Button> : null}
    <span className="hidden h-4 w-px bg-border sm:block" />
    {selectedPbom ? <>
      <Badge variant="outline" className="border-emerald-500/35 bg-emerald-500/10 text-emerald-700">{i18n.t('notice.tree.selectedPbom')}</Badge>
      <span className="font-medium">{stringValue(selectedPbom['itemNumber'])} · {stringValue(selectedPbom['name'])}</span>
      <span className="text-muted-foreground">v{stringValue(selectedPbom['version']) || '—'} · R{numberValue(selectedPbom['revision'])}</span>
      {pbomRootId ? <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={() => void open(pbomRootNavigation(pbomRootId))}>
        {i18n.t('notice.tree.openOriginalPbom')}<Icon icon={ExternalLinkIcon} className="size-3.5" />
      </Button> : null}
    </> : <>
      <Badge variant="outline" className="border-amber-500/35 bg-amber-500/10 text-amber-700">{i18n.t('notice.tree.pbomNotSelected')}</Badge>
      <HoverCard openDelay={150} closeDelay={100}><HoverCardTrigger asChild><Button type="button" variant="ghost" size="icon-sm" className="size-6 text-muted-foreground" aria-label={i18n.t(pbomSelectionIntegrated ? 'notice.tree.pbomIntegratedExplanation' : 'notice.tree.pbomSelectionExplanation')}><Icon icon={InfoIcon} className="size-3.5" /></Button></HoverCardTrigger><HoverCardContent className="w-80 text-sm text-muted-foreground">{i18n.t(pbomSelectionIntegrated ? 'notice.tree.pbomIntegratedExplanation' : 'notice.tree.pbomSelectionExplanation')}</HoverCardContent></HoverCard>
      {pbomSelectionIntegrated
        ? <span className="text-muted-foreground">{i18n.t('notice.tree.pbomIntegrated')}</span>
        : <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={onNavigateToPbomSelection}>
          {i18n.t('notice.tree.goToPbomSelection')}<Icon icon={ArrowRight02Icon} className="size-3.5" />
        </Button>}
    </>}
  </div>
}

function FilterSelect({ label, value, options, onValueChange }: { label: string; value: string; options: Array<[string, string]>; onValueChange: (value: string) => void }) {
  return <Select value={value} onValueChange={onValueChange}><SelectTrigger aria-label={label}><span className="flex min-w-0 items-center gap-2"><span className="shrink-0 text-muted-foreground">{label}</span><SelectValue /></span></SelectTrigger><SelectContent>{options.map(([optionValue, optionLabel]) => <SelectItem key={optionValue} value={optionValue}>{optionLabel}</SelectItem>)}</SelectContent></Select>
}

function ReviewInspector({ node, item, unlocated, awaitingPbom, busy, indexes, i18n, onAccept, onEdit, reviewActionsEnabled }: { node?: TreeNode; item?: JsonObject; unlocated?: JsonObject; awaitingPbom: boolean; busy: string; indexes: ReturnType<typeof buildIndexes>; i18n: StepWorkspaceProps['i18n']; onAccept: (item: JsonObject) => void; onEdit: (item: JsonObject) => void; reviewActionsEnabled: boolean }) {
  if (!node && !item) return <aside className="grid min-h-[420px] place-items-center bg-muted/5 p-8 text-center text-sm text-muted-foreground"><div><Icon icon={BoxesIcon} className="mx-auto mb-3 size-8" />{i18n.t('notice.tree.selectPrompt')}</div></aside>
  const isChange = stringValue(item?.['kind']) === 'clause'
  const isFeature = stringValue(item?.['kind']) === 'feature'
  const value = payloadValue(item)
  const accepted = stringValue(item?.['reviewStatus']) === 'accepted'
  const path = node ? pathFor(node, indexes).map((entry) => entry.description) : []
  const affected = node ? descendantNodes(node.nodeKey, indexes).slice(0, 8) : []
  const evidence = objectArray(item?.['evidence'])
  const firstEvidence = evidence[0]
  return <aside className="max-h-[calc(100vh-260px)] min-h-[560px] overflow-y-auto bg-muted/[0.025] p-4" data-testid="technical-notice-review-inspector">
    <div className="space-y-5">
      <div>
        <p className="text-xs text-muted-foreground">{i18n.t('notice.tree.bomPath')}</p>
        <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">{path.length ? path.map((label, index) => <React.Fragment key={`${label}-${index}`}><span className={cn(index === path.length - 1 && 'font-medium text-foreground')}>{label}</span>{index < path.length - 1 ? <Icon icon={ArrowRight01Icon} className="size-3" /> : null}</React.Fragment>) : <span>{i18n.t('notice.tree.unlocated')}</span>}</div>
      </div>
      <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">{node?.description || stringValue(item?.['itemKey']) || i18n.t('notice.tree.unlocated')}</h2>{node?.specification ? <p className="mt-1 text-sm text-muted-foreground">{node.specification}</p> : null}</div>{item ? <ItemStatus item={item} i18n={i18n} /> : null}</div>

      {unlocated ? <div className={cn('rounded-md border p-3 text-sm', awaitingPbom ? 'bg-muted/25' : 'border-amber-500/35 bg-amber-500/5')}><div className={cn('flex items-center gap-2 font-medium', !awaitingPbom && 'text-amber-700')}><Icon icon={GitBranchIcon} className="size-4" />{i18n.t(awaitingPbom ? 'notice.tree.pbomLocationPending' : 'notice.tree.locationRequired')}</div><p className="mt-1 text-xs leading-5 text-muted-foreground">{awaitingPbom ? i18n.t('notice.tree.awaitingPbomExplanation') : locationReasonLabel(stringValue(unlocated['reason']), i18n)}</p></div> : null}

      {isChange ? <>
        <section><div className="mb-2 flex items-center gap-2"><h3 className="text-sm font-semibold">{i18n.t('notice.tree.change')}</h3><OperationBadge value={stringValue(value?.['operationType'])} i18n={i18n} /></div><div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-md border bg-background p-3"><div><p className="text-xs text-muted-foreground">{i18n.t('notice.tree.before')}</p><p className="mt-1 break-all font-medium">{targetLabel(value)}</p></div><Icon icon={ArrowRight02Icon} className="size-4 text-muted-foreground" /><div><p className="text-xs text-muted-foreground">{i18n.t('notice.tree.after')}</p><p className="mt-1 break-all font-medium text-emerald-700">{replacementLabel(value) || displayValue(value?.['newValue'], stringValue(value?.['unit']))}</p></div></div></section>
        <AttributeSection title={i18n.t('notice.tree.changedAttributes')} entries={changeAttributes(value, i18n)} />
      </> : null}

      {isFeature ? <AttributeSection title={i18n.t('notice.tree.featureDetail')} entries={[
        [i18n.t('notice.attribute'), stringValue(value?.['featureKey'])],
        [i18n.t('notice.recognizedValue'), displayValue(value?.['normalizedValue'], stringValue(value?.['unit']))],
        [i18n.t('notice.confidence'), confidenceLabel(item)]
      ]} /> : null}

      {!item && node ? <>
        <AttributeSection title={i18n.t('notice.tree.componentAttributes')} entries={[
          [i18n.t('notice.tree.nodeType'), node.nodeType],
          [i18n.t('notice.quantity'), `${node.quantity} ${node.unit}`],
          ...Object.entries(node.metadata).slice(0, 8).map(([key, value]) => [key, String(value ?? '—')] as [string, string])
        ]} />
        {node.features.length ? <AttributeSection title={i18n.t('notice.featuresTitle')} entries={node.features.map((feature) => [stringValue(payloadValue(feature)?.['featureKey']), displayValue(payloadValue(feature)?.['normalizedValue'], stringValue(payloadValue(feature)?.['unit']))])} /> : null}
      </> : null}

      {firstEvidence ? <EvidencePanel evidence={firstEvidence} count={numberValue(item?.['evidenceCount'])} i18n={i18n} /> : item ? <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">{i18n.t('notice.evidenceUnavailable')}</div> : null}

      {isChange && reviewActionsEnabled ? <section><h3 className="mb-2 text-sm font-semibold">{i18n.t('notice.tree.reviewActions')}</h3><div className="grid grid-cols-2 gap-2"><Button type="button" variant="outline" className="border-emerald-500/40 text-emerald-700" disabled={accepted || busy !== ''} onClick={() => item && onAccept(item)}><Icon icon={Tick02Icon} className="size-4" />{accepted ? i18n.t('notice.accepted') : i18n.t('notice.accept')}</Button><Button type="button" variant="outline" disabled={busy !== ''} onClick={() => item && onEdit(item)}><Icon icon={PencilIcon} className="size-4" />{i18n.t('notice.correct')}</Button></div></section> : null}

      {node && affected.length ? <section><h3 className="mb-2 text-sm font-semibold">{i18n.t('notice.tree.affectedChildren', { count: affected.length })}</h3><div className="divide-y rounded-md border bg-background">{affected.map((child) => <div key={child.nodeKey} className="flex items-center justify-between gap-3 px-3 py-2 text-sm"><span className="min-w-0 truncate"><span className="mr-2 text-muted-foreground">{child.position}</span>{child.description}{child.specification ? ` / ${child.specification}` : ''}</span><Badge variant="secondary" className="shrink-0">{child.changes.length ? operationLabel(primaryOperation(child), i18n) : i18n.t('notice.tree.noChange')}</Badge></div>)}</div></section> : null}
    </div>
  </aside>
}

function AttributeSection({ title, entries }: { title: string; entries: Array<[string, string]> }) {
  const visible = entries.filter(([, value]) => value && value !== '—')
  if (!visible.length) return null
  return <section><h3 className="mb-2 text-sm font-semibold">{title}</h3><dl className="divide-y rounded-md border bg-background">{visible.map(([label, value], index) => <div key={`${label}-${index}`} className="grid grid-cols-[minmax(110px,.8fr)_1.2fr] gap-3 px-3 py-2 text-sm"><dt className="text-muted-foreground">{label}</dt><dd className="break-words font-medium">{value}</dd></div>)}</dl></section>
}

function EvidencePanel({ evidence, count, i18n }: { evidence: JsonObject; count: number; i18n: StepWorkspaceProps['i18n'] }) {
  const openSource = async () => {
    try {
      const navigation = knowledgeEvidenceNavigation(evidence)
      const result = await remoteBridge.invokeClientCommand(navigation.commandKey, navigation.payload)
      if (result['success'] === false) throw new Error(stringValue(result['message']))
    } catch { remoteBridge.notify('error', i18n.t('notice.openSourceFailed')) }
  }
  return <section><h3 className="mb-2 text-sm font-semibold">{i18n.t('notice.tree.evidenceSource')}</h3><div className="rounded-md border bg-background p-3"><div className="flex items-start gap-2"><Icon icon={FileSearchCornerIcon} className="mt-0.5 size-4 shrink-0" /><div className="min-w-0"><p className="truncate text-sm font-medium" title={stringValue(evidence['sourceName'])}>{stringValue(evidence['sourceName']) || i18n.t('notice.unknownSource')}</p><p className="mt-1 text-xs text-muted-foreground">{evidenceLocator(evidence, i18n)}</p></div></div><p className="mt-3 text-xs leading-5 text-muted-foreground">{stringValue(evidence['evidenceText']) || i18n.t('notice.evidenceUnavailable')}</p><div className="mt-3 flex items-center justify-between"><Button type="button" variant="link" size="sm" className="h-auto px-0" onClick={() => void openSource()}>{i18n.t('notice.viewSource')}<Icon icon={ArrowRight02Icon} className="size-3" /></Button><span className="text-xs text-muted-foreground">{i18n.t('notice.evidenceCount', { count })}</span></div></div></section>
}

function UnlocatedRows({ entries, awaitingPbom, selectedItemId, onSelect, i18n }: { entries: JsonObject[]; awaitingPbom: boolean; selectedItemId: string; onSelect: (entry: JsonObject) => void; i18n: StepWorkspaceProps['i18n'] }) {
  return <section className={cn('border-t', awaitingPbom ? 'bg-muted/20' : 'bg-amber-500/[0.035]')}><div className={cn('flex items-center gap-2 px-4 py-2.5 text-sm font-semibold', !awaitingPbom && 'text-amber-800')}><Icon icon={GitBranchIcon} className="size-4" />{i18n.t(awaitingPbom ? 'notice.tree.awaitingPbomItems' : 'notice.tree.unlocatedItems')}<Badge variant="outline" className={cn(!awaitingPbom && 'border-amber-500/40')}>{entries.length}</Badge><HoverCard openDelay={150} closeDelay={100}><HoverCardTrigger asChild><Button type="button" size="icon-sm" variant="ghost" className="size-6 text-muted-foreground" aria-label={i18n.t(awaitingPbom ? 'notice.tree.awaitingPbomExplanation' : 'notice.tree.unlocatedExplanation')}><Icon icon={InfoIcon} className="size-3.5" /></Button></HoverCardTrigger><HoverCardContent className="w-96 text-sm text-muted-foreground">{i18n.t(awaitingPbom ? 'notice.tree.awaitingPbomExplanation' : 'notice.tree.unlocatedExplanation')}</HoverCardContent></HoverCard></div><div className="divide-y">{entries.map((entry) => {
    const item = objectValue(entry['item'])
    const value = payloadValue(item)
    const selected = stringValue(item?.['id']) === selectedItemId
    return <button type="button" key={stringValue(item?.['id'])} className={cn('flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-muted/35', selected && 'bg-primary/5 outline outline-1 -outline-offset-1 outline-primary/45')} onClick={() => onSelect(entry)}><Icon icon={AlertCircleIcon} className={cn('size-4 shrink-0', awaitingPbom ? 'text-muted-foreground' : 'text-amber-600')} /><span className="min-w-0 flex-1 truncate">{stringValue(item?.['kind']) === 'clause' ? `${operationLabel(stringValue(value?.['operationType']), i18n)} · ${targetLabel(value)}` : featureSummary(item ?? {})}</span><Badge variant="outline">{awaitingPbom ? i18n.t('notice.tree.awaitingPbomLocation') : locationStatusLabel(stringValue(entry['locationStatus']), i18n)}</Badge></button>
  })}</div></section>
}

function locationStatusLabel(status: string, i18n: StepWorkspaceProps['i18n']) {
  if (status === 'ambiguous') return i18n.t('notice.tree.locationStatusAmbiguous')
  if (status === 'matched') return i18n.t('notice.tree.locationStatusMatched')
  return i18n.t('notice.tree.locationStatusUnmatched')
}

function locationReasonLabel(reason: string, i18n: StepWorkspaceProps['i18n']) {
  if (reason === 'node_not_in_frozen_tree') return i18n.t('notice.tree.locationReasonNodeMissing')
  if (reason.endsWith('_missing')) return i18n.t('notice.tree.locationReasonHintMissing')
  if (reason.endsWith('_ambiguous')) return i18n.t('notice.tree.locationReasonAmbiguous')
  if (reason.endsWith('_unmatched')) return i18n.t('notice.tree.locationReasonUnmatched')
  return i18n.t('notice.tree.locationReason', { reason: reason || '—' })
}

function NodeStatus({ node, i18n }: { node: TreeNode; i18n: StepWorkspaceProps['i18n'] }) {
  const statuses = node.changes.map((item) => stringValue(item['reviewStatus']))
  if (statuses.includes('conflict')) return <StatusDot color="bg-destructive" label={i18n.t('notice.filter.conflict')} />
  if (node.changes.some(isPending)) return <StatusDot color="bg-amber-500" label={i18n.t('notice.filter.pending')} />
  if (node.changes.length) return <StatusDot color="bg-emerald-500" label={i18n.t('notice.accepted')} />
  if (node.features.length) return <StatusDot color="bg-emerald-500" label={i18n.t('notice.filter.recognized')} />
  return <span className="text-sm text-muted-foreground">—</span>
}

function ItemStatus({ item, i18n }: { item: JsonObject; i18n: StepWorkspaceProps['i18n'] }) {
  const status = stringValue(item['reviewStatus'])
  const label = status === 'accepted' ? i18n.t('notice.accepted') : status === 'conflict' ? i18n.t('notice.filter.conflict') : i18n.t('notice.filter.pending')
  return <Badge variant="outline" className={cn(status === 'accepted' ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700' : status === 'conflict' ? 'border-destructive/35 bg-destructive/10 text-destructive' : 'border-amber-500/35 bg-amber-500/10 text-amber-700')}>{label}</Badge>
}

function StatusDot({ color, label }: { color: string; label: string }) { return <span className="inline-flex items-center gap-2 text-sm"><span className={cn('size-2 rounded-full', color)} />{label}</span> }
function OperationBadge({ value, i18n }: { value: string; i18n: StepWorkspaceProps['i18n'] }) { return <Badge variant="outline" className={cn('font-normal', operationTone(value))}>{operationLabel(value, i18n)}</Badge> }
function operationBadges(node: TreeNode, i18n: StepWorkspaceProps['i18n']) { return [...new Set(node.changes.map((item) => stringValue(payloadValue(item)?.['operationType'])))].filter(Boolean).slice(0, 2).map((value) => <OperationBadge key={value} value={value} i18n={i18n} />) }
function operationTone(value: string) { return value === 'add_component' ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700' : value === 'remove_component' ? 'border-destructive/35 bg-destructive/10 text-destructive' : value.includes('update') ? 'border-amber-500/35 bg-amber-500/10 text-amber-700' : 'border-rose-500/35 bg-rose-500/10 text-rose-700' }

function parseNodes(projection?: JsonObject): TreeNode[] {
  return objectArray(projection?.['nodes']).map((node) => ({
    nodeKey: stringValue(node['nodeKey']), parentNodeKey: stringValue(node['parentNodeKey']),
    nodeType: stringValue(node['nodeType']), description: stringValue(node['description']), specification: stringValue(node['specification']),
    quantity: numberValue(node['quantity']), unit: stringValue(node['unit']), position: numberValue(node['position']),
    metadata: objectValue(node['metadata']) ?? {}, features: objectArray(node['features']), changes: objectArray(node['changes'])
  }))
}

function buildIndexes(nodes: TreeNode[]) {
  const byKey = new Map(nodes.map((node) => [node.nodeKey, node]))
  const children = new Map<string, TreeNode[]>()
  const roots: TreeNode[] = []
  nodes.forEach((node) => {
    if (!node.parentNodeKey || !byKey.has(node.parentNodeKey)) roots.push(node)
    else children.set(node.parentNodeKey, [...(children.get(node.parentNodeKey) ?? []), node])
  })
  children.forEach((items) => items.sort(sortNodes)); roots.sort(sortNodes)
  return { byKey, children, roots }
}

function filterNodeKeys(nodes: TreeNode[], indexes: ReturnType<typeof buildIndexes>, filters: { query: string; status: StatusFilter; operation: string; itemFilter: ItemFilter; confidence: number; onlyChanged: boolean }) {
  const direct = new Set<string>()
  const normalizedQuery = filters.query.trim().toLocaleLowerCase()
  for (const node of nodes) {
    const items = [...node.features, ...node.changes]
    const searchText = [node.nodeKey, node.description, node.specification, ...Object.values(node.metadata).map(String), ...items.map((item) => JSON.stringify(item))].join(' ').toLocaleLowerCase()
    const operationMatch = filters.operation === 'all' || node.changes.some((item) => stringValue(payloadValue(item)?.['operationType']) === filters.operation)
    const statusMatch = filters.status === 'all' || nodeStatusKey(node) === filters.status
    const typeMatch = filters.itemFilter === 'all' || filters.itemFilter === 'component' || (filters.itemFilter === 'feature' ? node.features.length > 0 : node.changes.length > 0)
    const confidenceMatch = !filters.confidence || nodeConfidence(node) >= filters.confidence
    const changedMatch = !filters.onlyChanged || node.changes.length > 0
    if ((!normalizedQuery || searchText.includes(normalizedQuery)) && operationMatch && statusMatch && typeMatch && confidenceMatch && changedMatch) direct.add(node.nodeKey)
  }
  const included = new Set(direct)
  direct.forEach((nodeKey) => {
    let current = indexes.byKey.get(nodeKey)
    while (current?.parentNodeKey && indexes.byKey.has(current.parentNodeKey)) {
      included.add(current.parentNodeKey)
      current = indexes.byKey.get(current.parentNodeKey)
    }
  })
  return included
}

function flattenVisible(indexes: ReturnType<typeof buildIndexes>, included: Set<string>, expanded: Set<string>) {
  const rows: Array<{ node: TreeNode; depth: number }> = []
  const visit = (node: TreeNode, depth: number) => {
    if (!included.has(node.nodeKey)) return
    rows.push({ node, depth })
    if (expanded.has(node.nodeKey)) (indexes.children.get(node.nodeKey) ?? []).forEach((child) => visit(child, depth + 1))
  }
  indexes.roots.forEach((root) => visit(root, 0))
  return rows
}

function pathFor(node: TreeNode, indexes: ReturnType<typeof buildIndexes>) {
  const path = [node]
  let current = node
  while (current.parentNodeKey && indexes.byKey.has(current.parentNodeKey)) {
    current = indexes.byKey.get(current.parentNodeKey)!
    path.unshift(current)
  }
  return path
}

function descendantNodes(nodeKey: string, indexes: ReturnType<typeof buildIndexes>) {
  const result: TreeNode[] = []
  const visit = (key: string) => (indexes.children.get(key) ?? []).forEach((child) => { result.push(child); visit(child.nodeKey) })
  visit(nodeKey)
  return result
}

function findItem(nodes: TreeNode[], itemId: string) { return nodes.flatMap((node) => [...node.changes, ...node.features]).find((item) => stringValue(item['id']) === itemId) }
function sortNodes(left: TreeNode, right: TreeNode) { return left.position - right.position || left.nodeKey.localeCompare(right.nodeKey) }
function isPending(item: JsonObject) { return !['accepted', 'excluded'].includes(stringValue(item['reviewStatus'])) }
function nodeStatusKey(node: TreeNode): StatusFilter { if (node.changes.some((item) => stringValue(item['reviewStatus']) === 'conflict')) return 'conflict'; if (node.changes.some(isPending)) return 'pending'; if (node.changes.length) return 'accepted'; if (node.features.length) return 'recognized'; return 'all' }
function nodeConfidence(node: TreeNode) { const values = [...node.features, ...node.changes].map(itemConfidence).filter((value) => value > 0); return values.length ? Math.min(...values) : 0 }
function itemConfidence(item: JsonObject) { const value = payloadValue(item); return numberValue(value?.['confidence']) || numberValue(objectArray(item['evidence'])[0]?.['confidence']) }
function confidenceLabel(item?: JsonObject) { const confidence = item ? itemConfidence(item) : 0; return confidence ? `${Math.round(confidence * 100)}%` : '—' }
function primaryOperation(node: TreeNode) { return stringValue(payloadValue(node.changes[0])?.['operationType']) }
function featureSummary(item: JsonObject) { const value = payloadValue(item); return `${stringValue(value?.['featureKey'])}: ${displayValue(value?.['normalizedValue'], stringValue(value?.['unit']))}` }
function changeAttributes(value: JsonObject | undefined, i18n: StepWorkspaceProps['i18n']): Array<[string, string]> {
  return [
    [i18n.t('notice.tree.featureKey'), stringValue(value?.['featureKey'])],
    [i18n.t('notice.tree.oldValue'), displayValue(value?.['oldValue'], '')],
    [i18n.t('notice.tree.newValue'), displayValue(value?.['newValue'], stringValue(value?.['unit']))],
    [i18n.t('notice.quantity'), displayValue(value?.['quantity'], stringValue(value?.['unit']))],
    [i18n.t('notice.confidence'), value?.['confidence'] === undefined ? '—' : `${Math.round(numberValue(value['confidence']) * 100)}%`]
  ]
}

const OPERATION_TYPES = ['add_component', 'remove_component', 'replace_component', 'update_quantity', 'update_component_attribute', 'update_root_attribute', 'move_component'] as const
function payloadValue(item?: JsonObject) { return objectValue(objectValue(item?.['payload'])?.['value']) }
function targetLabel(value?: JsonObject) { const reference = objectValue(value?.['sourceComponent']) ?? objectValue(value?.['destinationParent']); return stringValue(reference?.['materialNumber']) || stringValue(reference?.['componentRole']) || stringValue(reference?.['nodeType']) || '—' }
function replacementLabel(value?: JsonObject) { const replacement = objectValue(value?.['replacementMaterial']); return stringValue(replacement?.['materialName']) || stringValue(replacement?.['materialNumber']) }
function operationLabel(value: string, i18n: StepWorkspaceProps['i18n']) { const key = OPERATION_TYPES.includes(value as typeof OPERATION_TYPES[number]) ? value : 'replace_component'; return i18n.t(`notice.operation.${key}` as never) }
function displayValue(value: unknown, unit: string) { const text = value === undefined || value === null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value); return unit && text !== '—' ? `${text} ${unit}` : text }
function evidenceLocator(evidence: JsonObject, i18n: StepWorkspaceProps['i18n']) { if (numberValue(evidence['page'])) return i18n.t('notice.pageLocator', { page: numberValue(evidence['page']) }); if (stringValue(evidence['sheet'])) return i18n.t('notice.sheetLocator', { sheet: stringValue(evidence['sheet']) }); return i18n.t('notice.documentLocator') }
