import { CandidateComparisonDialog } from './CandidateComparisonDialog'
import { ComponentSelectionDetails } from './ComponentSelectionDetails'
import * as React from 'react'
import { InfoIcon, MoreHorizontalIcon, PencilIcon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, HoverCard, HoverCardContent, HoverCardTrigger, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from '@xpert-ai/plugin-shadcn-ui'
import { BomNodePicker } from './BomNodePicker'
import type { ComponentChangeRecord, ComponentEdit } from '../../document-bom/runtime/component-change-contracts'
import type { StudioProduct } from '../../document-bom/contracts'
import type { StudioI18n } from './i18n'
import { isKnownComponentUnit } from '../../document-bom/runtime/component-requirements'

export type SaveComponentEdit = (edit: ComponentEdit) => Promise<boolean>
type Props = { record: ComponentChangeRecord; product: StudioProduct; i18n: StudioI18n; onSave?: SaveComponentEdit; disabled?: boolean; serverError?: string }
export const componentTypeMessage = { add_component: 'componentAdd', replace_component: 'componentReplace', update_quantity: 'componentQuantity', remove_component: 'componentRemove', reuse_component: 'componentReuse' } as const
export function componentPendingReasons(c: ComponentChangeRecord, i18n: StudioI18n) {
  if (c.withdrawn) return []
  return [...(c.baseline === 'unknown' ? [i18n.t('componentBaselineUnknown')] : []), ...(!c.candidate ? [i18n.t('componentCodeUnknown')] : c.candidate.status !== 'compatible' ? [i18n.t('componentConstraintsUnknown')] : []), ...(c.type !== 'reuse_component' && !isKnownComponentUnit(c.unit) ? [i18n.t('componentUnitUnknown')] : []), ...c.unresolved]
}
export function ComponentDraftDetails({ record: c, product, i18n, onCompare }: Pick<Props, 'record' | 'product' | 'i18n'> & { onCompare?: () => void }) {
  const pending = componentPendingReasons(c, i18n)
  return <div className="space-y-3 text-sm" data-testid="component-draft-details">
    <ComponentSelectionDetails key={c.searchId} record={c} product={product} i18n={i18n} onCompare={onCompare} />
    <p className="leading-6">{c.type === 'reuse_component' ? i18n.t('componentReuseReason') : c.rationale}</p>
    {pending.length > 0 && <div><p className="font-medium text-amber-800 dark:text-amber-300">{i18n.t('componentRemaining')}</p><ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">{pending.map((reason, index) => <li key={index}>{reason}</li>)}</ul></div>}
    <details><summary className="cursor-pointer font-medium">{i18n.t('componentEvidence')}</summary><div className="mt-2 space-y-2">{c.evidence.map((e, index) => <blockquote className="border-l-2 pl-3 text-muted-foreground" key={index}>{e.quote}</blockquote>)}<p>{i18n.t(c.catalogStatus === 'available' ? 'componentCatalogAvailable' : c.catalogStatus === 'unavailable' ? 'componentCatalogUnavailable' : 'componentCatalogLocal')}</p>{c.candidate?.checks.map(check => <p key={check.key}>{check.key}：{i18n.t(check.status === 'matched' ? 'componentMatched' : check.status === 'unknown' ? 'componentUnknown' : 'componentDifferent')}</p>)}</div></details>
    {c.humanEdit && <details><summary className="cursor-pointer text-muted-foreground">{i18n.t('componentEditHistory')}</summary><p className="mt-2">{c.humanEdit.reason}</p><time className="text-xs text-muted-foreground">{new Date(c.humanEdit.at).toLocaleString()}</time></details>}
  </div>
}
export function ComponentDraftInfo({ record, product, i18n }: Pick<Props, 'record' | 'product' | 'i18n'>) {
  const [open, setOpen] = React.useState(false), [compare, setCompare] = React.useState(false)
  const pending = componentPendingReasons(record, i18n)
  return <><HoverCard open={open} onOpenChange={setOpen} openDelay={200} closeDelay={200}><HoverCardTrigger asChild><Button variant="ghost" size="sm" className="h-auto max-w-full gap-1 px-1 py-1 text-xs" aria-label={i18n.t('componentDetails')} aria-expanded={open} onClick={e => { e.stopPropagation(); setOpen(true) }} onFocus={() => setOpen(true)} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }}><Icon icon={InfoIcon} className="size-3.5 shrink-0" /><span className={pending.length ? 'text-amber-800 dark:text-amber-300' : 'text-muted-foreground'}>{pending.length ? i18n.t('componentCheckCount', { count: pending.length }) : i18n.t('componentDetails')}</span></Button></HoverCardTrigger><HoverCardContent align="end" className="max-h-[60dvh] w-96 max-w-[calc(100vw-2rem)] overflow-y-auto break-words" onClick={e => e.stopPropagation()} onEscapeKeyDown={() => setOpen(false)}><ComponentDraftDetails record={record} product={product} i18n={i18n} onCompare={() => { setOpen(false); setCompare(true) }} /></HoverCardContent></HoverCard><CandidateComparisonDialog open={compare} onOpenChange={setCompare} query={{ caseId: product.caseId, productLineId: product.id, mode: 'component', searchId: record.searchId }} i18n={i18n}/></>
}
export function ComponentDraftControls(props: Props & { onEdit?: (type: ComponentChangeRecord['type']) => void }) {
  const { record, product, i18n, onSave, disabled } = props
  const [editing, setEditing] = React.useState<ComponentChangeRecord['type']>()
  const edit = props.onEdit ?? setEditing
  const [saving, setSaving] = React.useState(false)
  const toggle = async () => {
    if (!onSave) return
    setSaving(true)
    try { await onSave({ id: record.id, matchId: record.matchId, featuresId: record.featuresId, reason: i18n.t(record.withdrawn ? 'componentRestoreReason' : 'componentWithdrawReason'), command: { mode: record.withdrawn ? 'restore' : 'withdraw' } }) } finally { setSaving(false) }
  }
  if (!onSave) return null
  return <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
    {record.withdrawn ? <Button size="sm" variant="outline" disabled={disabled || saving} onClick={() => void toggle()}>{i18n.t('componentRestore')}</Button> : <>
      <Button size="sm" variant="ghost" className="gap-1 px-2" disabled={disabled || saving} onClick={() => edit(record.type)}><Icon icon={PencilIcon} className="size-3.5" />{i18n.t('componentEdit')}</Button>
      <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-8" disabled={disabled || saving} aria-label={i18n.t('componentMore')}><Icon icon={MoreHorizontalIcon} className="size-4" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end">
        {(['add_component', 'replace_component', 'update_quantity', 'remove_component', 'reuse_component'] as const).filter(type => type !== record.type).map(type => <DropdownMenuItem key={type} onSelect={() => edit(type)}>{i18n.t('componentConvert', { type: i18n.t(componentTypeMessage[type]) })}</DropdownMenuItem>)}
        <DropdownMenuItem onSelect={() => void toggle()}>{i18n.t(record.type === 'remove_component' ? 'componentUndoRemoval' : 'componentWithdraw')}</DropdownMenuItem>
      </DropdownMenuContent></DropdownMenu>
    </>}
    {editing && <ComponentDraftEditor key={`${record.id}:${editing}`} {...props} initialType={editing} onClose={() => setEditing(undefined)} />}
  </div>
}
export function ComponentDraftEditor({ record, product, i18n, onSave, disabled, serverError, initialType, onClose, inline = false }: Props & { initialType: ComponentChangeRecord['type']; onClose: () => void; inline?: boolean }) {
  const originalTarget = product.referenceTree.find(n => n.key === record.targetNodeKey)
  const initialTarget = initialType === record.type ? record.targetNodeKey : initialType === 'add_component' ? originalTarget?.parentKey ?? record.targetNodeKey : record.type === 'add_component' ? '' : record.targetNodeKey
  const [type, setType] = React.useState(initialType)
  const [targetKey, setTargetKey] = React.useState(initialTarget)
  const [quantity, setQuantity] = React.useState(String(record.quantity))
  const [unit, setUnit] = React.useState(record.unit)
  const [name, setName] = React.useState(record.candidate?.name ?? record.materialName)
  const [reason, setReason] = React.useState('')
  const [error, setError] = React.useState('')
  const formId = React.useId()
  const [saving, setSaving] = React.useState(false)
  const original = ['update_quantity', 'remove_component', 'reuse_component'].includes(type)
  const noQuantity = ['remove_component', 'reuse_component'].includes(type)
  const target = product.referenceTree.find(n => n.key === targetKey)
  const leafOnly = type === 'replace_component'
  const candidates = product.referenceTree.filter(n => (type === 'add_component' || n.parentKey) && (!leafOnly || !product.referenceTree.some(c => c.parentKey === n.key)))
  const applyTarget = (key: string, nextType = type) => {
    setTargetKey(key)
    const n = product.referenceTree.find(row => row.key === key)
    if (n && ['update_quantity', 'remove_component', 'reuse_component'].includes(nextType)) { setUnit(n.unit); setQuantity(String(n.quantity)); setName(i18n.localize(n.name)) }
  }
  React.useEffect(() => { applyTarget(initialTarget, initialType) }, [])
  const changeType = (next: ComponentChangeRecord['type']) => {
    const key = next === 'add_component' && type !== 'add_component' ? target?.parentKey ?? targetKey : type === 'add_component' && next !== 'add_component' ? '' : targetKey
    setType(next); applyTarget(key, next)
  }
  const submit = async () => {
    if (saving || disabled || !onSave || !target || !reason.trim() || !Number.isFinite(Number(quantity)) || Number(quantity) <= 0) return
    setSaving(true)
    try {
      const ok = await onSave({ id: record.id, matchId: record.matchId, featuresId: record.featuresId, reason, command: { mode: 'edit', type, targetNodeKey: targetKey, quantity: noQuantity ? target.quantity : Number(quantity), unit: original ? target.unit : unit, materialName: original ? i18n.localize(target.name) : name } })
      if (ok) onClose(); else setError(i18n.t('error'))
    } catch { setError(i18n.t('error')) } finally { setSaving(false) }
  }
  const fields = <fieldset disabled={disabled || saving} className="min-w-0 space-y-4">
      <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">{i18n.t('componentDetails')}</summary><p className="mt-2">{i18n.t('componentEditorHint')}</p></details>
      <div className="space-y-2"><Label>{i18n.t('componentEditType')}</Label><Select value={type} onValueChange={v => changeType(v as typeof type)}><SelectTrigger className="w-full" aria-label={i18n.t('componentEditType')}><SelectValue /></SelectTrigger><SelectContent>{Object.entries(componentTypeMessage).map(([key, label]) => <SelectItem value={key} key={key}>{i18n.t(label)}</SelectItem>)}</SelectContent></Select></div>
      <div className={inline ? "grid min-w-0 gap-5 md:grid-cols-2" : "space-y-4"}><BomNodePicker nodes={candidates} tree={product.referenceTree} value={targetKey} onChange={key => applyTarget(key)} i18n={i18n} disabled={disabled || saving} label={i18n.t(type === 'add_component' ? 'componentParent' : 'componentOriginal')} />
      <div className="min-w-0 space-y-4">{!original && <div className="space-y-2"><Label htmlFor={`${formId}-component-material-name`}>{i18n.t('componentMaterialName')}</Label><Input id={`${formId}-component-material-name`} value={name} onChange={e => setName(e.target.value)} /><p className="text-xs text-muted-foreground">{i18n.t('componentUncodedEditHint')}</p></div>}
      {!noQuantity && <div className="grid grid-cols-2 gap-3"><div className="space-y-2"><Label htmlFor={`${formId}-component-quantity`}>{i18n.t('componentEditQuantity')}</Label><Input id={`${formId}-component-quantity`} type="number" min="0" step="any" value={quantity} onChange={e => setQuantity(e.target.value)} /></div><div className="space-y-2"><Label htmlFor={`${formId}-component-unit`}>{i18n.t('componentEditUnit')}</Label><Input id={`${formId}-component-unit`} value={original ? target?.unit ?? unit : unit} readOnly={original} onChange={e => setUnit(e.target.value)} /></div></div>}
      {record.quantityFeatureKey && !noQuantity && <p className="text-xs text-muted-foreground">{i18n.t('componentRequiredQuantity', { quantity: String(record.requirements[record.quantityFeatureKey]) })}</p>}
      <div className="space-y-2"><Label htmlFor={`${formId}-component-edit-reason`}>{i18n.t('componentEditReason')}</Label><Textarea id={`${formId}-component-edit-reason`} value={reason} onChange={e => setReason(e.target.value)} /></div>
      </div></div>{(serverError || error) && <p role="alert" className="text-sm text-destructive">{serverError || error}</p>}
  </fieldset>
  const actions = <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={saving} onClick={onClose}>{i18n.t('manualCancel')}</Button><Button disabled={disabled || saving || !target || !reason.trim() || !name.trim() || !unit.trim() || !Number.isFinite(Number(quantity)) || Number(quantity) <= 0} onClick={() => void submit()}>{i18n.t('componentSaveEdit')}</Button></div>
  if (inline) return <div className="min-w-0 space-y-4 p-4" data-testid="component-inline-editor" onClick={e => e.stopPropagation()}>{fields}<div className="border-t pt-3">{actions}</div></div>
  return <Dialog open onOpenChange={open => { if (!open && !saving) onClose() }}><DialogContent className="flex max-h-[90dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl" onClick={e => e.stopPropagation()}><DialogHeader className="shrink-0 px-4 py-4 pr-12"><DialogTitle>{i18n.t('componentEditorTitle')}</DialogTitle></DialogHeader><div className="min-h-0 flex-1 overflow-y-auto"><div className="px-4 pb-4">{fields}</div></div><DialogFooter className="m-0 shrink-0 border-t px-4 py-3">{actions}</DialogFooter></DialogContent></Dialog>
}
