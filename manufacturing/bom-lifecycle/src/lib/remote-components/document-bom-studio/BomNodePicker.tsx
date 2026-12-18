import * as React from 'react'
import { Tick02Icon } from '@hugeicons/core-free-icons'
import { Icon, Command, CommandInput, CommandList, CommandItem, Label, cn } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioBomNode } from '../../document-bom/contracts'
import type { StudioI18n } from './i18n'

/** Select real reference nodes; names are never used as node identity. */
export function BomNodePicker({ nodes, tree, value, onChange, i18n, disabled, label }: {
  nodes: StudioBomNode[]; tree: StudioBomNode[]; value: string; onChange: (key: string) => void; i18n: StudioI18n; disabled?: boolean; label: string
}) {
  const [search, setSearch] = React.useState('')
  const id = React.useId()
  const parents = new Map(tree.map(n => [n.key, n]))
  const path = (node: StudioBomNode) => {
    const names: string[] = [], visited = new Set([node.key])
    let parent = node.parentKey ? parents.get(node.parentKey) : undefined
    while (parent && !visited.has(parent.key)) { visited.add(parent.key); names.unshift(i18n.localize(parent.name)); parent = parent.parentKey ? parents.get(parent.parentKey) : undefined }
    return names.join(' / ')
  }
  const query = search.trim().toLowerCase()
  const visible = nodes.filter(n => !query || `${n.materialNo} ${n.key} ${i18n.localize(n.name)} ${path(n)}`.toLowerCase().includes(query))
  return <div className="min-w-0 space-y-2" data-testid="bom-node-picker">
    <Label htmlFor={`${id}-search`}>{label}</Label>
    <Command shouldFilter={false} className="rounded-md border"><CommandInput id={`${id}-search`} disabled={disabled} aria-label={i18n.t('planSearchNodes')} placeholder={i18n.t('planSearchNodes')} value={search} onValueChange={setSearch} /><CommandList aria-label={label} className="max-h-64 p-1">
        {visible.map(n => <CommandItem key={n.key} value={n.key} disabled={disabled} onSelect={() => onChange(n.key)} className={cn('flex min-w-0 cursor-pointer items-center gap-3 rounded-md p-3 hover:bg-muted/50', value === n.key && 'bg-accent text-accent-foreground')}>
          <Icon icon={Tick02Icon} className={cn("size-4 shrink-0", value !== n.key && "opacity-0")} />
          <span className="min-w-0 space-y-1"><span className="block break-words text-sm font-medium">{i18n.localize(n.name)}</span><span className="block break-words text-xs font-normal text-muted-foreground">{n.materialNo || i18n.t('changeTreeUncoded')}</span><span className="block truncate text-xs font-normal text-muted-foreground" title={path(n)}>{path(n) || i18n.t('changeTreeRoot')}</span></span>
        </CommandItem>)}
      {!visible.length && <p role="status" className="p-3 text-sm text-muted-foreground">{i18n.t('inlineNoNodes')}</p>}
    </CommandList></Command>
    {value && query && parents.has(value) && !visible.some(n => n.key === value) && <p className="text-xs text-muted-foreground">{i18n.t('planNode')}：{i18n.localize(parents.get(value)!.name)}</p>}
  </div>
}
