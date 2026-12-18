import * as React from 'react'
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from '@xpert-ai/plugin-shadcn-ui'
import type { SuperBomFeature } from '../../domain/super-bom-model'
import type { StudioEvolution } from '../../document-bom/evolution/ui-contracts'
import { featureRevisionSchema, type FeatureRevision } from '../../document-bom/evolution/feature-revision-contracts'
import { initialRevisionFeature } from './feature-guidance'
import type { StudioI18n } from './i18n'

type Props = { i18n: StudioI18n; gap: StudioEvolution['gaps'][number]; features: SuperBomFeature[]; busy: boolean; error?: string; onClose: () => void; onSubmit: (change: FeatureRevision, reason: string) => Promise<boolean | void> }
function Choice({ label, value, options, onChange }: { label: string; value: string; options: {value: string; label: string}[]; onChange: (value: string) => void }) {
  return <div className="grid min-w-0 gap-2"><Label>{label}</Label><Select value={value} onValueChange={onChange}><SelectTrigger aria-label={label}><SelectValue placeholder={label} /></SelectTrigger><SelectContent>{options.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent></Select></div>
}

export function FeatureRevisionDialog({ i18n, gap, features, busy, error, onClose, onSubmit }: Props) {
  const t = i18n.t
  const operations = [{ value: 'valueType', label: t('revType') }, { value: 'valueDomain', label: t('revDomain') }, { value: 'valueConstraint', label: t('revConstraint') }, { value: 'required', label: t('revRequired') }, { value: 'matchPolicy', label: t('revMatch') }, { value: 'retire', label: t('revRetire') }]
  const types = [{ value: 'string', label: t('revString') }, { value: 'number', label: t('revNumber') }, { value: 'boolean', label: t('revBoolean') }, { value: 'enum', label: t('revEnum') }, { value: 'multi_enum', label: t('revMulti') }]
  const yesNo = [{ value: 'true', label: t('revYes') }, { value: 'false', label: t('revNo') }]

  const [featureKey, setFeatureKey] = React.useState(initialRevisionFeature(gap, features.map(item => item.key)))
  const feature = features.find(item => item.key === featureKey)
  const [operation, setOperation] = React.useState('required')
  const [values, setValues] = React.useState<Record<string, string>>({})
  const [reason, setReason] = React.useState('')
  const [failure, setFailure] = React.useState('')
  const set = (key: string, value: string) => setValues(prior => ({ ...prior, [key]: value }))
  const field = (key: string, fallback = '') => values[key] ?? fallback
  React.useEffect(() => { setValues({}); setFailure('') }, [featureKey, operation])
  React.useEffect(() => { if (operation === 'retire' && !['enum', 'multi_enum'].includes(feature?.valueType ?? '') || operation === 'valueDomain' && feature?.valueType !== 'number') setOperation('required') }, [featureKey, operation, feature?.valueType])
  const number = (key: string, fallback?: number) => { const value = field(key, fallback === undefined ? '' : String(fallback)); if (!value.trim()) return undefined; const parsed = Number(value); if (!Number.isFinite(parsed)) throw new Error(t('revValidNumber')); return parsed }
  const build = (): FeatureRevision => {
    if (!feature) throw new Error(t('revSelect'))
    const base = { featureKey, definitionRevision: feature.definitionRevision }
    if (operation === 'retire') return featureRevisionSchema.parse({ ...base, kind: 'enum_option_retire', values: field('retire').split('\n').map(v => v.trim()).filter(Boolean) })
    if (operation === 'valueType') return featureRevisionSchema.parse({ ...base, kind: 'feature_definition_update', change: { field: 'valueType', valueType: field('type', feature.valueType), unit: field('unit', feature.unit).trim() || null,
      options: field('options', feature.options.map(item => `${item['value'] ?? item['code']}|${item['label'] ?? item['value'] ?? item['code']}`).join('\n')).split('\n').filter(line => line.trim()).map(line => { const [value, label] = line.split('|').map(v => v.trim()); return { value, label: label || value } }) } })
    if (operation === 'required') return featureRevisionSchema.parse({ ...base, kind: 'feature_assignment_update', change: { field: 'required', required: field('required', String(feature.required)) === 'true' } })
    if (operation === 'matchPolicy') return featureRevisionSchema.parse({ ...base, kind: 'feature_assignment_update', change: { field: 'matchPolicy', matchPolicy: {
      mode: field('mode', feature.matchPolicy.mode), weight: number('weight', feature.matchPolicy.weight), requiredForMatch: field('matchRequired', String(feature.matchPolicy.requiredForMatch)) === 'true', missingPolicy: field('missing', feature.matchPolicy.missingPolicy) } } })
    const previous = operation === 'valueDomain' ? feature.valueDomain : feature.valueConstraint
    const constraint = field('clear', 'false') === 'true' ? null : { minimum: number('minimum', previous?.minimum), maximum: number('maximum', previous?.maximum),
      ...(operation === 'valueDomain' ? { precision: number('precision', feature.valueDomain?.precision), minimumInclusive: field('minimumInclusive', String(feature.valueDomain?.minimumInclusive ?? true)) === 'true', maximumInclusive: field('maximumInclusive', String(feature.valueDomain?.maximumInclusive ?? true)) === 'true' } : { allowedValues: field('allowedValues', feature.valueConstraint?.allowedValues?.join('\n')).trim() ? field('allowedValues', feature.valueConstraint?.allowedValues?.join('\n')).split('\n').filter(v => v.trim()).map(v => feature.valueType === 'number' ? Number(v) : feature.valueType === 'boolean' ? v.trim() === 'true' ? true : v.trim() === 'false' ? false : v.trim() : v.trim()) : undefined }) }
    return featureRevisionSchema.parse({ ...base, kind: operation === 'valueDomain' ? 'feature_definition_update' : 'feature_assignment_update', change: { field: operation, [operation]: constraint } })
  }

  const submit = async (event: React.FormEvent) => { event.preventDefault(); setFailure(''); try { if (await onSubmit(build(), reason)) onClose() } catch (e) { setFailure(e instanceof Error ? e.message : t('revSubmitFailure')) } }
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}><DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
    <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{t('revTitle')}</DialogTitle></DialogHeader>
    <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><div className="min-w-0 max-w-full px-4 pb-4 pt-1"><form onSubmit={submit} className="grid min-w-0 gap-4">
      <p className="text-sm text-muted-foreground">{t('guidanceAnotherHint')}</p>
      <p className="text-sm text-muted-foreground">{t('revSubmitHint')}</p>
      <div className="rounded-md border p-3 text-sm"><strong>{t('guidanceContract', { name: gap.input.label })}</strong>{gap.input.evidence.map((item, i) => <p key={i} className="mt-2 whitespace-pre-wrap break-words">{item.quote}</p>)}</div>
      <Choice label={t('revTarget')} value={featureKey} onChange={setFeatureKey} options={features.map(item => ({ value: item.key, label: `${item.name} · ${item.ownerKind}/${item.ownerRef}` }))} />
      <Choice label={t('revAction')} value={operation} onChange={setOperation} options={operations.filter(item => (item.value !== 'retire' || ['enum', 'multi_enum'].includes(feature?.valueType ?? '')) && (item.value !== 'valueDomain' || feature?.valueType === 'number'))} />
      {feature && <p className="text-xs text-muted-foreground">{t('revCurrent', { type: types.find(item => item.value === feature.valueType)?.label ?? feature.valueType, version: feature.definitionRevision })}</p>}
      {operation === 'required' && <Choice label={t('revIsRequired')} value={field('required', String(feature?.required ?? false))} onChange={v => set('required', v)} options={yesNo} />}
      {operation === 'valueType' && <><Choice label={t('revNewType')} value={field('type', feature?.valueType ?? 'string')} onChange={v => { set('type', v); if (!['enum', 'multi_enum'].includes(v)) set('options', '') }} options={types} /><Label>{t('revUnit')}<Input value={field('unit', feature?.unit)} onChange={e => set('unit', e.target.value)} /></Label><Label>{t('revOptions')}<Textarea value={field('options', feature?.options.map(item => `${item['value'] ?? item['code']}|${item['label'] ?? item['value'] ?? item['code']}`).join('\n'))} onChange={e => set('options', e.target.value)} /></Label></>}
      {['valueDomain', 'valueConstraint'].includes(operation) && <><Choice label={t('revClear')} value={field('clear', 'false')} onChange={v => set('clear', v)} options={yesNo} />{field('clear', 'false') !== 'true' && <>{['minimum', 'maximum', ...(operation === 'valueDomain' ? ['precision'] : [])].map(key => <Label key={key}>{({ minimum: t('revMin'), maximum: t('revMax'), precision: t('revPrecision') })[key]}<Input type="number" step="any" value={field(key, String(key === 'precision' ? feature?.valueDomain?.precision ?? '' : key === 'minimum' ? (operation === 'valueDomain' ? feature?.valueDomain?.minimum : feature?.valueConstraint?.minimum) ?? '' : (operation === 'valueDomain' ? feature?.valueDomain?.maximum : feature?.valueConstraint?.maximum) ?? ''))} onChange={e => set(key, e.target.value)} /></Label>)}{operation === 'valueDomain' && <><Choice label={t('revLower')} value={field('minimumInclusive', String(feature?.valueDomain?.minimumInclusive ?? true))} onChange={v => set('minimumInclusive', v)} options={yesNo} /><Choice label={t('revUpper')} value={field('maximumInclusive', String(feature?.valueDomain?.maximumInclusive ?? true))} onChange={v => set('maximumInclusive', v)} options={yesNo} /></>}</>}</>}
      {operation === 'valueConstraint' && field('clear', 'false') !== 'true' && <Label>{t('revAllowed')}<Textarea value={field('allowedValues', feature?.valueConstraint?.allowedValues?.join('\n'))} onChange={e => set('allowedValues', e.target.value)} /></Label>}
      {operation === 'matchPolicy' && <><Choice label={t('revMatchMode')} value={field('mode', feature?.matchPolicy.mode)} onChange={v => set('mode', v)} options={[{ value: 'exact', label: t('revExact') }, { value: 'set_contains', label: t('revSet') }, { value: 'numeric_range', label: t('revRange') }, { value: 'semantic', label: t('revSemantic') }]} /><Label>{t('revWeight')}<Input type="number" step="any" value={field('weight', String(feature?.matchPolicy.weight ?? 1))} onChange={e => set('weight', e.target.value)} /></Label><Choice label={t('revMatchRequired')} value={field('matchRequired', String(feature?.matchPolicy.requiredForMatch ?? false))} onChange={v => set('matchRequired', v)} options={yesNo} /><Choice label={t('revMissing')} value={field('missing', feature?.matchPolicy.missingPolicy)} onChange={v => set('missing', v)} options={[{ value: 'block', label: t('revBlock') }, { value: 'warn', label: t('revWarn') }, { value: 'ignore', label: t('revIgnore') }]} /></>}
      {operation === 'retire' && <Label>{t('revRetireValues')}<Textarea value={field('retire')} onChange={e => set('retire', e.target.value)} /><span className="text-xs text-muted-foreground">{t('revExisting')} {feature?.options.map(item => String(item['value'] ?? item['code'])).join('、')}</span></Label>}
      <div className="rounded-md bg-muted p-3 text-sm">{t('guidanceChangeFeature', { name: feature?.name ?? t('revSelect') })} · {operations.find(item => item.value === operation)?.label}</div>
      <Label>{t('revReason')}<Textarea placeholder={t('guidanceSubmitHelp')} required minLength={3} maxLength={2000} value={reason} onChange={e => setReason(e.target.value)} /></Label>
      {(failure || error) && <p role="alert" className="break-words text-sm text-destructive">{failure || error}</p>}
      <Button type="submit" disabled={busy || !feature || reason.trim().length < 3}>{t('revSubmit')}</Button>
    </form></div></div>
  </DialogContent></Dialog>
}
