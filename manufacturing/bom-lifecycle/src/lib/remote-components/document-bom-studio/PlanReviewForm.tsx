import { ReferenceMappingEvidence } from './ReferenceMappingEvidence'
import * as React from 'react'
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioProduct } from '../../document-bom/contracts'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import { planChangeDecisionSchema, planReviewDecisionSchema, type PlanReviewDecision } from '../../document-bom/runtime/plan-review-contracts'
import type { StudioI18n } from './i18n'
import type { planReviewRows } from './plan-review-state'
import { parseManualFeatureValue } from './manual-feature-value'
import { BomNodePicker } from './BomNodePicker'
import { changeLabels, issueText, showPlanValue, showReferenceUnit } from './plan-review-presentation'

type Props = { row: ReturnType<typeof planReviewRows>[number]; product: StudioProduct; runtime: StudioRuntime['products'][number]; i18n: StudioI18n; onSave: (review: PlanReviewDecision) => Promise<boolean>; onClose: () => void; disabled?: boolean; serverError?: string }
export function PlanReviewEditor(props: Props) {
  return <Dialog open onOpenChange={open => { if (!open && !props.disabled) props.onClose() }}><DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
    <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{props.i18n.t('planReviewTitle')} · {props.row.feature?.name ?? props.row.key}</DialogTitle></DialogHeader>
    <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><PlanReviewForm {...props} /></div>
  </DialogContent></Dialog>
}

/** Shared editor: identical domain command for inspector dialogs and table expansion. */
export function PlanReviewForm({ row, product, runtime, i18n, onSave, onClose, disabled, serverError, inline = false }: Props & { inline?: boolean }) {
  const saved = row.review
  const unresolvedTarget = row.issues.some(code => ['feature_change_unresolved', 'reference_object_unresolved', 'component_feature_target_required'].includes(code.split(':')[0]))
  const mapped = unresolvedTarget ? undefined : product.operations.find(op => op.featureKey === row.key && op.type === 'update_component_attribute') ?? product.operations.find(op => op.featureKey === row.key)
  const [referenceMode, setReferenceMode] = React.useState(saved?.reference.mode ?? 'original')
  const initialValue = saved?.reference.mode === 'known' ? saved.reference.value : row.reference?.normalizedValue
  const [referenceValue, setReferenceValue] = React.useState(initialValue == null ? '' : Array.isArray(initialValue) ? initialValue.join(', ') : String(initialValue))
  const [mode, setMode] = React.useState<PlanReviewDecision['change']['mode']>(saved?.change.mode ?? (inline ? mapped?.type === 'update_root_attribute' && row.feature?.ownerKind === 'root' ? 'root_attribute' : 'update_component_attribute' : 'automatic'))
  const [node, setNode] = React.useState(saved && 'targetNodeKey' in saved.change ? saved.change.targetNodeKey : saved?.change.mode === 'add_component' ? saved.change.parentNodeKey : mapped?.targetKey ?? '')
  const [reason, setReason] = React.useState(saved?.reason ?? '')
  const [materialName, setMaterialName] = React.useState(saved && 'materialName' in saved.change ? saved.change.materialName : '')
  const [materialNo, setMaterialNo] = React.useState(saved && 'materialNo' in saved.change ? saved.change.materialNo ?? '' : '')
  const [quantity, setQuantity] = React.useState(saved?.change.mode === 'add_component' ? String(saved.change.quantity) : '1')
  const [referenceUnit, setReferenceUnit] = React.useState(saved?.reference.mode === 'known' ? saved.reference.unit ?? '' : row.reference?.unit ?? '')
  const [unit, setUnit] = React.useState(saved?.change.mode === 'add_component' ? saved.change.unit : 'EA')
  const [error, setError] = React.useState(''); const [saving, setSaving] = React.useState(false)
  const structural = !['automatic', 'root_attribute'].includes(mode)
  const needsMaterial = mode === 'add_component' || mode === 'replace_component'
  const options = product.referenceTree.filter(n => mode === 'add_component' || mode === 'update_component_attribute' || n.parentKey)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (saving || disabled) return; setError('')
    const value = referenceMode === 'known' ? parseManualFeatureValue(row.feature?.valueType ?? 'string', referenceValue) : undefined
    if (referenceMode === 'known' && value === undefined) { setError(i18n.t('manualInvalidValue')); return }
    const change = planChangeDecisionSchema.safeParse({ mode, ...(structural ? mode === 'add_component' ? { parentNodeKey: node, quantity: Number(quantity), unit: unit.trim() } : { targetNodeKey: node } : {}), ...(needsMaterial ? { materialName: materialName.trim(), ...(materialNo.trim() ? { materialNo: materialNo.trim() } : {}) } : {}) })
    if (!change.success) { setError(structural && !node ? i18n.t('planSelectNode') : i18n.t('manualInvalidValue')); return }
    const review = planReviewDecisionSchema.safeParse({ featureKey: row.key, matchId: runtime.artifacts.match, featuresId: runtime.artifacts.features, reference: referenceMode === 'known' ? { mode: 'known', value, unit: referenceUnit.trim() } : { mode: referenceMode }, change: change.data, reason })
    if (!review.success) { setError(i18n.t('manualFeatureReasonHint')); return }
    setSaving(true)
    try { if (await onSave(review.data)) onClose(); else setError(i18n.t('error')) } catch { setError(i18n.t('error')) } finally { setSaving(false) }
  }
  const blocked = saving || disabled
  const targetNode = product.referenceTree.find(n => n.key === node)
  const formId = React.useId()
  return <form className="min-w-0 w-full max-w-full space-y-4 px-4 pb-4 pt-1" onSubmit={e => void submit(e)} data-testid="plan-review-form" aria-label={`${i18n.t('planReviewEdit')} ${row.feature?.name ?? row.key}`}>
    <ReferenceMappingEvidence mappings={row.comparison?.referenceMappings} i18n={i18n}/>
    <fieldset disabled={blocked} className="min-w-0 space-y-4">
      <Label className="grid max-w-md gap-2">{i18n.t('planChangeMode')}<Select disabled={blocked} value={mode} onValueChange={value => { setMode(value as typeof mode); setNode('') }}><SelectTrigger className="w-full" aria-label={i18n.t('planChangeMode')}><SelectValue /></SelectTrigger><SelectContent>{(['update_component_attribute', 'add_component', 'replace_component', 'remove_component', 'root_attribute', 'automatic'] as const).filter(key => key !== 'root_attribute' || row.feature?.ownerKind === 'root').map(key => <SelectItem key={key} value={key}>{i18n.t(changeLabels[key])}</SelectItem>)}</SelectContent></Select></Label>
      <div className="grid min-w-0 gap-5 md:grid-cols-2">
        <div className="min-w-0 space-y-4">
          {structural ? <BomNodePicker nodes={options} tree={product.referenceTree} value={node} onChange={setNode} i18n={i18n} disabled={blocked} label={i18n.t(mode === 'add_component' ? 'planParent' : 'planNode')} /> : <p className="text-sm text-muted-foreground">{i18n.t(changeLabels[mode])}</p>}
          {needsMaterial && <><Label className="grid gap-2">{i18n.t('planMaterialName')}<Input required value={materialName} onChange={e => setMaterialName(e.target.value)} /></Label><Label className="grid gap-2">{i18n.t('planMaterialNo')}<Input value={materialNo} onChange={e => setMaterialNo(e.target.value)} /></Label></>}
          {mode === 'add_component' && <div className="grid grid-cols-2 gap-3"><Label className="grid gap-2">{i18n.t('planQuantity')}<Input required type="number" step="any" min="0.000001" value={quantity} onChange={e => setQuantity(e.target.value)} /></Label><Label className="grid gap-2">{i18n.t('planUnit')}<Input required value={unit} onChange={e => setUnit(e.target.value)} /></Label></div>}
        </div>
        <div className="min-w-0 space-y-4 md:border-l md:pl-5">
          <h4 className="font-medium">{i18n.t('inlineAdjustment')}</h4>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">{i18n.t(mode === 'add_component' ? 'planParent' : 'planNode')}</dt><dd className="break-words">{structural ? targetNode ? i18n.localize(targetNode.name) : i18n.t('planSelectNode') : i18n.t(changeLabels[mode])}</dd>
            <dt className="text-muted-foreground">{i18n.t('feature')}</dt><dd className="break-words">{row.feature?.name ?? row.key}</dd>
            <dt className="text-muted-foreground">{i18n.t('planReference')}</dt><dd className="break-words">{referenceMode === 'known' ? referenceValue : showPlanValue(row.reference?.normalizedValue, i18n)} {showReferenceUnit(referenceMode === 'known' ? referenceUnit : row.reference?.unit, row.observation?.unit, i18n)}</dd>
            <dt className="text-muted-foreground">{i18n.t('planTarget')}</dt><dd className="break-words font-medium">{showPlanValue(row.observation?.value, i18n)} {row.observation?.unit}</dd>
          </dl>
          <details open={referenceMode === 'known' || undefined} className="rounded-md border p-3">
            <summary className="cursor-pointer text-sm font-medium">{i18n.t('planReferenceMode')}{initialValue == null && saved?.reference.mode !== 'unknown' && <span className="ml-2 text-xs text-muted-foreground">{i18n.t('inlineReferencePending')}</span>}</summary>
            <div className="mt-3 space-y-3"><Select disabled={blocked} value={referenceMode} onValueChange={value => { if (value === 'original' || value === 'known' || value === 'unknown') setReferenceMode(value) }}><SelectTrigger aria-label={i18n.t('planReferenceMode')} aria-describedby={`${formId}-reference-help`} className="h-auto min-h-9 w-full whitespace-normal text-left"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="original">{i18n.t('planOriginal')}</SelectItem>{row.reference?.normalizedValue == null && <SelectItem value="unknown">{i18n.t('planAcceptUnknown')}</SelectItem>}<SelectItem value="known">{i18n.t('planKnown')}</SelectItem></SelectContent></Select>
            <p id={`${formId}-reference-help`} className="text-xs leading-5 text-muted-foreground">{i18n.t(referenceMode === 'original' ? 'planOriginalHelp' : referenceMode === 'known' ? 'planKnownHelp' : 'planAcceptUnknownHelp')}</p>
            {referenceMode === 'known' && <><Label className="grid gap-2">{i18n.t('planReference')}{row.feature?.valueType === 'boolean' ? <Select disabled={blocked} value={referenceValue} onValueChange={setReferenceValue}><SelectTrigger aria-label={i18n.t('planReference')}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="true">{i18n.t('manualYes')}</SelectItem><SelectItem value="false">{i18n.t('manualNo')}</SelectItem></SelectContent></Select> : <Input value={referenceValue} type={row.feature?.valueType === 'number' ? 'number' : 'text'} step="any" onChange={e => setReferenceValue(e.target.value)} required />}{row.feature?.valueType === 'multi_enum' && <span className="text-xs text-muted-foreground">{i18n.t('multiValueHint')}</span>}</Label><Label className="grid gap-2">{i18n.t('planUnit')}<Input value={referenceUnit} onChange={e => setReferenceUnit(e.target.value)} /></Label></>}
            <p className="text-xs leading-5 text-muted-foreground">{i18n.t('planReviewHint')}</p></div>
          </details>
          <details className="text-sm"><summary className="cursor-pointer font-medium">{i18n.t('changeTreeSource')}</summary><div className="mt-2 space-y-2 text-muted-foreground">{row.observation?.evidence.map((e,index) => <blockquote key={index} className="border-l-2 pl-3 break-words">{e.quote}</blockquote>)}{row.review && <p>{row.review.reason}</p>}{!row.observation?.evidence.length && !row.review && <p>{i18n.t('changeTreeNoEvidence')}</p>}</div></details>
          {row.issues.length > 0 && <details className="text-sm"><summary className="cursor-pointer font-medium">{i18n.t('componentCheckCount', { count: row.issues.length })}</summary><ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">{row.issues.map(code => <li key={code}>{issueText(code,i18n)}</li>)}</ul></details>}
        </div>
      </div>
      <div className="space-y-2"><Label htmlFor={formId}>{i18n.t('manualFeatureReason')}</Label><Textarea id={formId} required value={reason} onChange={e => setReason(e.target.value)} placeholder={i18n.t('manualFeatureReasonHint')} /></div>
    </fieldset>
    {(serverError || error) && <p role="alert" className="break-words text-sm text-destructive">{serverError || error}</p>}
    <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3"><p className="mr-auto max-w-lg text-xs text-muted-foreground">{i18n.t('inlineSaveHint')}</p><Button type="button" variant="outline" disabled={saving} onClick={onClose}>{i18n.t('manualCancel')}</Button><Button type="submit" disabled={blocked || !reason.trim() || (structural && !node)}>{i18n.t(saving ? 'manualSaving' : inline ? 'inlineSaveNode' : 'planSave')}</Button></div>
  </form>
}
