import * as React from 'react'
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
import { ReferenceSelect, type ReferenceOption } from '../../shared/ReferenceSelect'
import { objectValue, remoteBridge, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { policySelectionError, type PolicyFamilyOptions, type PolicyOption } from '../../../domain/component-substitution-options'
import type { createI18n } from './i18n'

export type PolicyDraft = {
  productFamilyKey: string; superBomVersionFrom: string; superBomVersionTo: string; sourceMaterialNo: string; materialClass: string
  componentRole: string; nodeType: string; targetMaterialNo: string; targetMaterialName: string; priority: string; autoBindAllowed: boolean
}
const EMPTY_OPTIONS: PolicyFamilyOptions = { versions: [], materialClasses: [], componentRoles: [], nodeTypes: [] }

export function PolicyDraftDialog({ open, onOpenChange, draft, setDraft, editing, busy, t, onSave }: {
  open: boolean; onOpenChange: (open: boolean) => void; draft: PolicyDraft; setDraft: React.Dispatch<React.SetStateAction<PolicyDraft>>
  editing: boolean; busy: boolean; t: ReturnType<typeof createI18n>['t']; onSave: () => void
}) {
  const [families, setFamilies] = React.useState<PolicyOption[]>([])
  const [options, setOptions] = React.useState<PolicyFamilyOptions>(EMPTY_OPTIONS)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')
  React.useEffect(() => {
    if (!open) return
    let current = true
    setLoading(true); setError(''); setOptions(EMPTY_OPTIONS)
    void Promise.all([
      remoteBridge.requestData({ parameters: { table: 'policy_options' } }),
      draft.productFamilyKey ? remoteBridge.requestData({ parameters: { table: 'policy_options', productFamilyKey: draft.productFamilyKey } }) : Promise.resolve({ item: EMPTY_OPTIONS })
    ]).then(([familyResponse, response]) => {
      if (!current) return
      setFamilies((objectValue(familyResponse['item'])?.['families'] ?? []) as unknown as PolicyOption[])
      const next = response['item'] as unknown as PolicyFamilyOptions | undefined
      if (!next || !Array.isArray(next.versions) || !Array.isArray(next.materialClasses) || !Array.isArray(next.componentRoles) || !Array.isArray(next.nodeTypes)) throw new Error(t('optionsFailed'))
      setOptions(next)
    }).catch(cause => { if (current) setError(cause instanceof Error ? cause.message : t('optionsFailed')) })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [open, draft.productFamilyKey])
  const loadMaterials = React.useCallback(async (usage: 'source' | 'target', search: string, selected: string) => {
    const parameters = { table: 'policy_materials', usage, productFamilyKey: draft.productFamilyKey }
    const [page, exact] = await Promise.all([
      remoteBridge.requestData({ search, parameters }),
      selected ? remoteBridge.requestData({ parameters: { ...parameters, materialNo: selected } }) : Promise.resolve({ items: [] })
    ])
    return [...(page['items'] as unknown as ReferenceOption[] ?? []), ...(exact['items'] as unknown as ReferenceOption[] ?? [])]
  }, [draft.productFamilyKey])
  const loadSources = React.useCallback((search: string, selected: string) => loadMaterials('source', search, selected), [loadMaterials])
  const loadTargets = React.useCallback((search: string, selected: string) => loadMaterials('target', search, selected), [loadMaterials])
  const set = (key: keyof PolicyDraft, value: string) => setDraft(current => ({ ...current, [key]: value }))
  const field = (key: keyof PolicyDraft, label: string, choices: PolicyOption[], optional = true) => <div className="min-w-0 space-y-1.5">
    <Label htmlFor={`policy-${key}`}>{label}</Label><Select value={String(draft[key]) || '__none__'} disabled={busy || loading || key !== 'productFamilyKey' && !draft.productFamilyKey}
      onValueChange={value => {
        const next = value === '__none__' ? '' : value
        if (key === 'productFamilyKey') setDraft(current => ({ ...current, productFamilyKey: next, superBomVersionFrom: '', superBomVersionTo: '', sourceMaterialNo: '', materialClass: '', componentRole: '', nodeType: '', targetMaterialNo: '', targetMaterialName: '' }))
        else set(key, next)
      }}><SelectTrigger id={`policy-${key}`} className="w-full min-w-0"><SelectValue placeholder={label}/></SelectTrigger><SelectContent>
        <SelectItem value="__none__">{optional ? t('unlimited') : t('chooseFamily')}</SelectItem>
        {choices.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
      </SelectContent></Select>
  </div>
  const invalid = policySelectionError(draft, options)
  const hasCondition = Boolean(draft.sourceMaterialNo || draft.materialClass || draft.componentRole || draft.nodeType)
  const priorityValid = draft.priority.trim() !== '' && Number.isInteger(Number(draft.priority)) && Number(draft.priority) >= 0 && Number(draft.priority) <= 1_000_000
  const unavailable = busy || loading || !draft.productFamilyKey
  const canSave = !unavailable && families.some(f => f.value === draft.productFamilyKey) && Boolean(draft.targetMaterialNo) && hasCondition && priorityValid && !error && !invalid
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
    <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{t(editing ? 'editTitle' : 'createTitle')}</DialogTitle><DialogDescription>{t('requiredHint')}</DialogDescription></DialogHeader>
    <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><div className="min-w-0 max-w-full px-4 pb-4 pt-1"><form id="policy-draft-form" className="grid min-w-0 w-full max-w-full grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); if (canSave) onSave() }}>
      {field('productFamilyKey', t('family'), families, false)}
      <div className="min-w-0 space-y-1.5"><Label htmlFor="policy-sourceMaterialNo">{t('sourceMaterial')}</Label><ReferenceSelect key={`source-${draft.productFamilyKey}`} id="policy-sourceMaterialNo" value={draft.sourceMaterialNo} placeholder={t('sourceMaterial')} clearLabel={t('unlimited')} disabled={unavailable} load={loadSources} onChange={value => set('sourceMaterialNo', value)}/></div>
      {field('materialClass', t('materialClass'), options.materialClasses)}
      {field('componentRole', t('role'), options.componentRoles)}
      {field('nodeType', t('nodeType'), options.nodeTypes)}
      <div className="min-w-0 space-y-1.5"><Label htmlFor="policy-targetMaterialNo">{t('targetMaterial')}</Label><ReferenceSelect key={`target-${draft.productFamilyKey}`} id="policy-targetMaterialNo" value={draft.targetMaterialNo} placeholder={t('targetMaterial')} disabled={unavailable} load={loadTargets} onChange={(value, option) => setDraft(current => ({ ...current, targetMaterialNo: value, targetMaterialName: option?.name ?? '' }))}/></div>
      <div className="min-w-0 space-y-1.5"><Label htmlFor="policy-targetName">{t('targetName')}</Label><Input id="policy-targetName" value={draft.targetMaterialName} readOnly className="min-w-0 bg-muted/30"/></div>
      <div className="min-w-0 space-y-1.5"><Label htmlFor="policy-priority">{t('priority')}</Label><Input id="policy-priority" type="number" min={0} max={1000000} step={1} required value={draft.priority} onChange={event => set('priority', event.target.value)} className="min-w-0"/><p className="text-xs text-muted-foreground">{t('priorityHint')}</p></div>
      {field('superBomVersionFrom', t('versionFrom'), options.versions)}
      {field('superBomVersionTo', t('versionTo'), options.versions)}
      <div className="min-w-0 rounded-md border p-3 sm:col-span-2"><label className="flex items-center gap-2"><Checkbox checked={draft.autoBindAllowed} onCheckedChange={checked => setDraft(current => ({ ...current, autoBindAllowed: checked === true }))}/><span className="text-sm">{t('autoBind')}</span></label><p className="mt-2 text-sm text-muted-foreground">{t('autoBindHint')}</p></div>
      {(error || !loading && invalid) && <p role="alert" className="text-sm text-destructive sm:col-span-2">{error || invalid}</p>}
      {!hasCondition && <p className="text-xs text-muted-foreground sm:col-span-2">{t('conditionHint')}</p>}
    </form></div></div>
    <DialogFooter className="m-0 shrink-0 px-4 pb-4 pt-2"><Button variant="outline" onClick={() => onOpenChange(false)}>{t('cancel')}</Button><Button type="submit" form="policy-draft-form" disabled={!canSave}>{t('save')}</Button></DialogFooter>
  </DialogContent></Dialog>
}
