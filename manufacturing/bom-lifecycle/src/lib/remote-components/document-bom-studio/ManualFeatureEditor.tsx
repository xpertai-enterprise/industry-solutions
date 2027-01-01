import { parseManualFeatureValue } from './manual-feature-value'
import * as React from 'react'
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { JsonObject, JsonValue } from '../../domain/types'
import type { StudioI18n } from './i18n'

type Product = StudioRuntime['products'][number]
type Definition = Product['featureContract'][number]
type Mode = 'select' | 'custom' | 'not_applicable'
const valueText = (value: JsonValue) => Array.isArray(value) ? value.join(', ') : typeof value === 'string' ? value : JSON.stringify(value)
type Props = { product: Product; featureKey: string; i18n: StudioI18n; busy: boolean; error?: string; onClose: () => void; onSave: (input: JsonObject) => Promise<boolean> }

export function ManualFeatureEditor({ product, featureKey, i18n, busy, error, onClose, onSave }: Props) {
  const definition = product.featureContract.find(f => f.key === featureKey)
  // A single-choice review preserves the selected observation's unit. Multi-select builds a new set.
  const requiredUnit = definition?.valueType === 'multi_enum' ? '' : definition?.unit
  const options = product.observations.filter(o => o.featureKey === featureKey).map((observation, index) => ({
    observation, index, unitMismatch: Boolean(requiredUnit && observation.unit !== requiredUnit)
  }))
  const [mode, setMode] = React.useState<Mode>(options.length > 1 && options.some(o => !o.unitMismatch) ? 'select' : 'custom')
  const [choice, setChoice] = React.useState('')
  const [choices, setChoices] = React.useState<string[]>([])
  const single = options.length === 1 ? options[0] : undefined
  const [raw, setRaw] = React.useState(single && (!single.unitMismatch || !single.observation.unit) ? valueText(single.observation.value) : '')
  const [reason, setReason] = React.useState('')
  const [evidenceIndex, setEvidenceIndex] = React.useState(single?.observation.evidence.length ? '0' : 'none')
  const evidence = options.flatMap(o => o.observation.evidence).filter((e, n, all) => all.findIndex(other => JSON.stringify(other) === JSON.stringify(e)) === n)
  if (!definition) return null
  const value = parseManualFeatureValue(definition.valueType, raw)
  const multi = definition.valueType === 'multi_enum'
  const selected = options.filter(o => !o.unitMismatch && (multi ? choices.includes(String(o.index)) : String(o.index) === choice))
  const valid = reason.trim().length > 0 && (mode === 'not_applicable' ? !definition.required : mode === 'select' ? selected.length > 0 : value !== undefined)
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); if (!valid) return
    const chosen = selected[0]?.observation
    const decision: JsonObject = mode === 'select' ? {
      mode,
      value: multi ? [...new Set(selected.flatMap(o => Array.isArray(o.observation.value) ? o.observation.value : [o.observation.value]))] : chosen.value,
      ...(chosen.unit ? { unit: chosen.unit } : {})
    } : mode === 'custom' ? { mode, value: value!, ...(definition.unit ? { unit: definition.unit } : {}), evidence: evidenceIndex === 'none' ? [] : [evidence[Number(evidenceIndex)]] } : { mode }
    if (await onSave({ featureKey, reason, decision, expectedRevision: product.revision })) onClose()
  }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}><DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl" data-testid="manual-feature-editor">
    <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{i18n.t('manualFeatureTitle')} · {definition.name}</DialogTitle></DialogHeader>
    <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><div className="min-w-0 max-w-full px-4 pb-4 pt-1"><form className="grid min-w-0 w-full max-w-full grid-cols-1 gap-4" onSubmit={submit}>
      <p className="text-xs leading-6 text-muted-foreground">{i18n.t('manualFeatureScope')}</p>
      <fieldset disabled={busy} className="grid min-w-0 gap-4">
        <div className="grid gap-2"><Label htmlFor="manual-mode">{i18n.t('manualFeatureChoice')}</Label><Select value={mode} onValueChange={v => { if (v === 'select' || v === 'custom' || v === 'not_applicable') setMode(v) }}><SelectTrigger id="manual-mode"><SelectValue /></SelectTrigger><SelectContent>{options.length > 0 && <SelectItem value="select">{i18n.t('selectFeatureValue')}</SelectItem>}<SelectItem value="custom">{i18n.t('customFeatureValue')}</SelectItem>{!definition.required && <SelectItem value="not_applicable">{i18n.t('featureNotApplicable')}</SelectItem>}</SelectContent></Select></div>
        {mode === 'select' && <div role={definition.valueType === 'multi_enum' ? 'group' : 'radiogroup'} aria-label={i18n.t('selectFeatureValue')} className="space-y-2">
          {options.map(({ observation, index, unitMismatch }) => <label key={index} className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-[:disabled]:cursor-not-allowed has-[:disabled]:bg-muted/40">
            <input type={definition.valueType === 'multi_enum' ? 'checkbox' : 'radio'} name="observed-value" value={index} disabled={unitMismatch}
              checked={definition.valueType === 'multi_enum' ? choices.includes(String(index)) : choice === String(index)}
              onChange={e => definition.valueType === 'multi_enum' ? setChoices(prev => e.target.checked ? [...prev, String(index)] : prev.filter(v => v !== String(index))) : setChoice(e.target.value)} className="mt-1" />
            <span className="min-w-0 space-y-1 text-sm">
              <strong>{valueText(observation.value)} {observation.unit}</strong>
              {unitMismatch && <span className="ml-2 text-xs text-destructive">{i18n.t(observation.unit ? 'featureWrongUnit' : 'featureMissingUnit', { unit: definition.unit })}</span>}
              {observation.evidence.map((e, n) => <span key={n} className="block break-words text-xs leading-5 text-muted-foreground">{e.quote}</span>)}
            </span>
          </label>)}
        </div>}
        {mode === 'custom' && <><FeatureValueInput definition={definition} raw={raw} setRaw={setRaw} i18n={i18n} /><p className="text-xs text-muted-foreground">{i18n.t('manualValueEvidenceHint')}</p>{evidence.length > 0 && <div className="grid gap-2"><Label htmlFor="manual-evidence">{i18n.t('manualEvidence')}</Label><Select value={evidenceIndex} onValueChange={setEvidenceIndex}><SelectTrigger id="manual-evidence" className="min-w-0 [&>span]:truncate"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">{i18n.t('manualNoEvidence')}</SelectItem>{evidence.map((e, n) => <SelectItem key={n} value={String(n)}>{e.quote.slice(0, 100)}</SelectItem>)}</SelectContent></Select></div>}</>}
        {mode === 'not_applicable' && <p className="rounded-lg bg-muted p-3 text-sm leading-6">{i18n.t('featureNotApplicableHint')}</p>}
        <div className="grid gap-2"><Label htmlFor="manual-reason">{i18n.t('manualFeatureReason')}</Label><Textarea id="manual-reason" value={reason} onChange={e => setReason(e.target.value)} placeholder={i18n.t('manualFeatureReasonHint')} required maxLength={2000} /></div>
      </fieldset>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>{i18n.t('manualCancel')}</Button><Button type="submit" disabled={busy || !valid}>{i18n.t(busy ? 'manualSaving' : 'manualSave')}</Button></div>
    </form></div></div>
  </DialogContent></Dialog>
}

function FeatureValueInput({ definition, raw, setRaw, i18n }: { definition: Definition; raw: string; setRaw: (v: string) => void; i18n: StudioI18n }) {
  const options = definition.options.flatMap(o => typeof o['value'] === 'string' ? [o['value']] : typeof o['code'] === 'string' ? [o['code']] : [])
  return <div className="grid min-w-0 gap-2"><Label htmlFor="manual-value">{i18n.t('featureValue')}{definition.unit && ` (${definition.unit})`}</Label>
    {definition.valueType === 'boolean' ? <Select value={raw} onValueChange={setRaw}><SelectTrigger id="manual-value"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="true">{i18n.t('manualYes')}</SelectItem><SelectItem value="false">{i18n.t('manualNo')}</SelectItem></SelectContent></Select> : <>
      {options.length > 0 && <Select value="" onValueChange={v => setRaw(definition.valueType === 'multi_enum' ? [raw, v].filter(Boolean).join(', ') : v)}><SelectTrigger aria-label={i18n.t('suggestedValues')}><SelectValue placeholder={i18n.t('suggestedValues')} /></SelectTrigger><SelectContent>{options.map(v => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select>}
      {definition.valueType === 'multi_enum' ? <Textarea id="manual-value" value={raw} onChange={e => setRaw(e.target.value)} placeholder={i18n.t('multiValueHint')} required /> : <Input id="manual-value" type={definition.valueType === 'number' ? 'number' : 'text'} step={definition.valueType === 'number' ? 'any' : undefined} value={raw} onChange={e => setRaw(e.target.value)} required />}
    </>}
    {definition.optionValidation === 'warn' && options.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">{i18n.t('unlistedEnumWarning')}</p>}
  </div>
}
