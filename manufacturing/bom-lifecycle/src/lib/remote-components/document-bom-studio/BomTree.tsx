import { BomTreeIssues } from './BomTreeIssues'
import { useLazyBomTree, type LazyBomVersion } from './use-lazy-bom-tree'
import * as React from 'react'
import { isKnownComponentUnit } from '../../document-bom/runtime/component-requirements'
import { ArrowRight01Icon, ArrowRight02Icon, Layers01Icon } from '@hugeicons/core-free-icons'
import { StudioSearchBar } from './StudioSearchBar'
import { Icon, Badge, Button, cn } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioBomNode, StudioProduct } from '../../document-bom/contracts'
import { ancestorKeys, indexBomTree, visibleBomRows, type BomTreeIndex } from './bom-tree-model'
import type { StudioI18n } from './i18n'

export interface BomTreeProps {
  version?: LazyBomVersion
  nodes: StudioBomNode[]
  i18n: StudioI18n
  selected?: string
  onSelect?: (key: string) => void
  operations?: StudioProduct['operations']
  onOperationSelect?: (id: string) => void
  revealRequest?: number
  label?: string
}

/** Shared by reference, change-review and Technical BOM surfaces. */
export function BomTree(props: BomTreeProps) {
  const lazy = useLazyBomTree(props.nodes, props.version)
  const { i18n, version } = props
  const index = React.useMemo(() => {
    try { return indexBomTree(lazy.nodes) } catch { return undefined }
  }, [lazy.nodes])
  if (!index) return <p role="alert" className="rounded-lg border p-4 text-sm text-destructive">{i18n.t('invalidTree')}</p>
  const results = lazy.results
  return <div className="space-y-2">
    {version && <StudioSearchBar key={version.artifactId} i18n={i18n} label={i18n.t('bomSearch')}
      loading={lazy.loading} search={lazy.search} onSearch={lazy.searchAll} />}
    {lazy.error && <p role="alert" className="text-xs text-destructive">{i18n.t(lazy.error)}</p>}
    <BomTreeIssues issues={lazy.globalIssues} i18n={i18n} />
    {results?.matching === 0 ? <p role="status" className="py-3 text-sm text-muted-foreground">{i18n.t('bomSearchEmpty')}</p> :
      <IndexedBomTree {...props} tree={index} searching={Boolean(results)} loadChildren={version ? lazy.load : undefined} remaining={lazy.remaining} loading={lazy.loading} />}
    {results && results.matching > 0 && <div className="flex items-center gap-2">
      <Button variant="outline" size="sm" disabled={results.page <= 1 || lazy.loading} onClick={() => lazy.searchAll(lazy.search, results.page - 1)}>{i18n.t('previousPage')}</Button>
      <span className="text-xs">{i18n.t('bomSearchPage', { count: results.matching, page: results.page })}</span>
      <Button variant="outline" size="sm" disabled={!results.hasMore || lazy.loading} onClick={() => lazy.searchAll(lazy.search, results.page + 1)}>{i18n.t('nextPage')}</Button>
    </div>}
  </div>
}

function IndexedBomTree({ tree, i18n, selected, onSelect, operations = [], onOperationSelect, revealRequest, label, version, loadChildren, remaining, loading, searching }: BomTreeProps & { tree: BomTreeIndex; loadChildren?: (key: string) => Promise<void>; remaining: (key: string) => number; loading: boolean; searching: boolean }) {
  const [manualExpanded, setExpanded] = React.useState(() => new Set(version ? tree.roots.map(node => node.key) : tree.branchKeys))
  const expanded = searching ? new Set(tree.branchKeys) : manualExpanded
  const [focused, setFocused] = React.useState(tree.roots[0]?.key)
  const itemRefs = React.useRef(new Map<string, HTMLDivElement>())
  const rows = visibleBomRows(tree, expanded)
  const focusKey = rows.some((row) => row.node.key === focused) ? focused : rows[0]?.node.key

  React.useEffect(() => { setExpanded(current => version ? new Set([...current, ...tree.roots.map(node => node.key)]) : new Set(tree.branchKeys)); setFocused(current => current && tree.byKey.has(current) ? current : tree.roots[0]?.key) }, [tree, version?.artifactId])
  React.useEffect(() => {
    if (selected) setExpanded((current) => new Set([...current, ...ancestorKeys(tree, selected)]))
  }, [tree, selected, revealRequest])
  React.useEffect(() => {
    if (selected && revealRequest) itemRefs.current.get(selected)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' })
  }, [selected, revealRequest, expanded])

  const focus = (key?: string) => { if (key) { setFocused(key); itemRefs.current.get(key)?.focus({ preventScroll: true }) } }
  const toggle = (key: string) => {
    const opening = !expanded.has(key)
    setExpanded(current => { const next = new Set(current); if (opening) next.add(key); else next.delete(key); return next })
    if (opening && loadChildren && remaining(key) > 0) void loadChildren(key)
  }
  const keyDown = (event: React.KeyboardEvent<HTMLDivElement>, rowIndex: number) => {
    if (event.target !== event.currentTarget) return
    const node = rows[rowIndex].node
    const children = tree.children.get(node.key) ?? []
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' '].includes(event.key)) return
    event.preventDefault()
    if (event.key === 'ArrowDown') focus(rows[Math.min(rowIndex + 1, rows.length - 1)]?.node.key)
    if (event.key === 'ArrowUp') focus(rows[Math.max(rowIndex - 1, 0)]?.node.key)
    if (event.key === 'Home') focus(rows[0]?.node.key)
    if (event.key === 'End') focus(rows[rows.length - 1]?.node.key)
    if (event.key === 'ArrowRight' && (children.length || node.childCount)) { if (!expanded.has(node.key)) toggle(node.key); else if (children[0]) focus(children[0].key) }
    if (event.key === 'ArrowLeft') { if (children.length && expanded.has(node.key)) toggle(node.key); else focus(node.parentKey ?? undefined) }
    if (event.key === 'Enter' || event.key === ' ') onSelect?.(node.key)
  }

  return <div className="overflow-hidden rounded-lg border" data-testid="bom-tree">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2">
      <span className="text-xs font-medium text-muted-foreground">{label ?? i18n.t('bomStructure')} · {version?.total ?? tree.byKey.size}{version && <span> · 已加载 {tree.byKey.size}</span>}</span>
      <div className="flex items-center gap-1">{!version && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setExpanded(new Set(tree.branchKeys))}>{i18n.t('expandAll')}</Button>}<Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => { setExpanded(new Set()); setFocused(tree.roots[0]?.key) }}>{i18n.t('collapseAll')}</Button></div>
    </div>
    <div role="tree" aria-label={label ?? i18n.t('bomStructure')}>
      {rows.map(({ node, level, position, siblings }, rowIndex) => {
        const children = tree.children.get(node.key) ?? []
        const changes = operations.filter((operation) => operation.targetKey === node.key)
        const name = i18n.localize(node.name)
        return <div key={node.key} ref={(element) => { if (element) itemRefs.current.set(node.key, element); else itemRefs.current.delete(node.key) }}
          role="treeitem" tabIndex={focusKey === node.key ? 0 : -1} aria-label={`${name} · ${node.materialNo}`} aria-level={level} aria-posinset={position} aria-setsize={siblings}
          aria-expanded={children.length || node.childCount ? expanded.has(node.key) : undefined} aria-selected={selected === node.key}
          data-node-key={node.key} onFocus={() => setFocused(node.key)} onKeyDown={(event) => keyDown(event, rowIndex)}
          onClick={() => { focus(node.key); onSelect?.(node.key) }}
          className={cn('border-b last:border-b-0 cursor-pointer px-3 py-2.5 outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', selected === node.key && 'bg-muted/70')}
          style={{ paddingLeft: `${(level - 1) * 20 + 8}px` }}>
          <div className="flex min-w-0 items-center gap-2">
            {children.length || node.childCount ? <Button variant="ghost" size="icon" tabIndex={-1} className="size-6 shrink-0" aria-label={`${i18n.t(expanded.has(node.key) ? 'collapse' : 'expand')} ${name}`} onClick={(event) => { event.stopPropagation(); focus(node.key); toggle(node.key) }}><Icon icon={ArrowRight01Icon} className={cn('size-4 transition-transform motion-reduce:transition-none', expanded.has(node.key) && 'rotate-90')} /></Button> : <span className="w-6 shrink-0" aria-hidden="true" />}
            <Icon icon={Layers01Icon} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{name}{children.length > 0 && <span className="ml-2 text-xs font-normal text-muted-foreground">({children.length})</span>}</span><span className="block font-mono text-xs text-muted-foreground">{node.materialNo || i18n.t('changeTreeUncoded')}</span></span>
            {(node.descendantChanges ?? 0) > 0 && <Badge variant="outline">分支变更 {node.descendantChanges}</Badge>}{(node.descendantIssues ?? 0) > 0 && <Badge variant="outline">待处理 {node.descendantIssues}</Badge>}{node.change !== 'unchanged' && <Badge variant="secondary" className="text-xs">{i18n.t(node.change)}</Badge>}
            <span className="whitespace-nowrap text-xs text-muted-foreground" title={i18n.t('perUnit')}>{node.quantity} {isKnownComponentUnit(node.unit) ? node.unit : i18n.t('componentUnitUnknown')}</span>
          </div>
          {loadChildren && expanded.has(node.key) && remaining(node.key) > 0 && <Button variant="link" size="sm" disabled={loading} onClick={event => { event.stopPropagation(); void loadChildren(node.key) }}>加载下一页子项（剩余 {remaining(node.key)}）</Button>}
          {changes.map((operation) => <div key={operation.id} className="ml-8 mt-3 rounded-md border bg-background p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><Button variant="link" tabIndex={-1} className="h-auto whitespace-normal p-0 text-left text-xs" onClick={(event) => { event.stopPropagation(); onOperationSelect?.(operation.id) }}>{i18n.localize(operation.title)}</Button><Badge variant="outline" className="text-xs font-normal">{i18n.t(operation.status)}</Badge></div>
            <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs"><div className="min-w-0"><p className="text-muted-foreground">{i18n.t('before')}</p><p className="mt-1 break-words font-mono">{operation.before}</p></div><Icon icon={ArrowRight02Icon} className="size-3 text-muted-foreground" /><div className="min-w-0"><p className="text-muted-foreground">{i18n.t('after')}</p><p className="mt-1 break-words font-mono">{operation.after}</p></div></div>
          </div>)}
        </div>
      })}
    </div>
  </div>
}
