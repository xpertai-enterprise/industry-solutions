import * as React from 'react'
import { Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { SuperBomFeature } from '../../domain/super-bom-model'
import { requirementValue } from './requirement-value'
import type { JsonObject } from '../../domain/types'
import type { StudioI18n } from './i18n'

type Report = StudioRuntime['products'][number]['featureInvestigations'][number]
export function RequirementResolution({ report, index, busy, i18n, onResolve, features, productName }: {
  features: SuperBomFeature[]; productName: string; report: Report; index: number; busy: boolean; i18n: StudioI18n; onResolve: (input: JsonObject) => Promise<boolean>
}) {
  const clause = report.result.requirements[index]
  const [reason, setReason] = React.useState('')
  const [category, setCategory] = React.useState('')
  const [label, setLabel] = React.useState(clause.detail.subject)
  const [featureKey, setFeatureKey] = React.useState(report.featureKey ?? '')
  const [value, setValue] = React.useState('')
  const [valueType, setValueType] = React.useState('string')
  const [unit, setUnit] = React.useState('')
  const [error, setError] = React.useState('')
  const excluded = clause.detail.applicability === 'does_not_apply'
  const disabled = busy || !report.current || clause.detail.applicability === 'unknown' || Boolean(clause.detail.unresolved.length) || report.result.outcome === 'limited'
  async function submit() {
    try {
      const parsed = requirementValue(valueType, value)
      if (!excluded && (!category || ((category === 'alias' || category === 'enum_extension') && !featureKey) || parsed === null || parsed === '')) { setError(i18n.t('clarificationValueRequired')); return }
      setError('')
      await onResolve({ gapId: report.gapId!, investigationId: report.id, requirementIndex: index, reason,
        decision: excluded ? 'not_applicable' : 'clarified',
        ...(!excluded ? { requirement: { category, label, value: parsed, ...(['alias', 'enum_extension'].includes(category) ? { featureKey } : {}), ...(unit ? { unit } : {}) } } : {}) })
    } catch { setError(i18n.t('clarificationValueRequired')) }
  }
  return <div className="space-y-3 border-t pt-3">
    <p className="text-sm">{i18n.t('guidanceCurrentProduct', { name: productName })}</p><p className="text-xs text-muted-foreground">{i18n.t('clarificationResolutionHint')}</p>
    {!excluded && <div className="grid gap-3 sm:grid-cols-2">
      <Label className="space-y-1">{i18n.t('guidanceBusinessChoice')}<Select value={category} onValueChange={value => { setCategory(value); setFeatureKey('') }} disabled={disabled}><SelectTrigger><SelectValue placeholder={i18n.t('guidanceChoose')} /></SelectTrigger><SelectContent>
        <SelectItem value="new_feature">{i18n.t('guidanceNoField')}</SelectItem><SelectItem value="alias">{i18n.t('guidanceHasField')}</SelectItem><SelectItem value="enum_extension">{i18n.t('guidanceMissingOption')}</SelectItem><SelectItem value="structure_change">{i18n.t('guidanceStructureQuestion')}</SelectItem>
      </SelectContent></Select></Label>
      <Label className="space-y-1">{i18n.t('clarificationLabel')}<Input value={label} maxLength={160} onChange={e => setLabel(e.target.value)} disabled={disabled} /></Label>
      {['alias', 'enum_extension'].includes(category) && <Label className="space-y-1">{i18n.t('revTarget')}<Select value={featureKey} onValueChange={setFeatureKey} disabled={disabled}><SelectTrigger><SelectValue placeholder={i18n.t('revSelect')} /></SelectTrigger><SelectContent>{features.filter(f => category !== 'enum_extension' || ['enum', 'multi_enum'].includes(f.valueType)).map(f => <SelectItem key={f.key} value={f.key}>{f.name} · {f.ownerRef}</SelectItem>)}</SelectContent></Select></Label>}
      <Label className="space-y-1">{i18n.t('guidanceValueType')}<Select value={valueType} onValueChange={type => { setValueType(type); setValue('') }} disabled={disabled}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{(['string', 'number', 'boolean'] as const).map(type => <SelectItem key={type} value={type}>{i18n.t(type === 'string' ? 'revString' : type === 'number' ? 'revNumber' : 'revBoolean')}</SelectItem>)}</SelectContent></Select></Label>
      <Label className="space-y-1">{i18n.t('guidanceValue')}{valueType === 'boolean' ? <Select value={value} onValueChange={setValue} disabled={disabled}><SelectTrigger><SelectValue placeholder={i18n.t('guidanceChoose')} /></SelectTrigger><SelectContent><SelectItem value="true">{i18n.t('revYes')}</SelectItem><SelectItem value="false">{i18n.t('revNo')}</SelectItem></SelectContent></Select> : <Input value={value} type={valueType === 'number' ? 'number' : 'text'} step="any" maxLength={2000} onChange={e => setValue(e.target.value)} placeholder={i18n.t('guidanceValueHint')} disabled={disabled} />}</Label>
      <Label className="space-y-1">{i18n.t('clarificationUnit')}<Input value={unit} maxLength={40} onChange={e => setUnit(e.target.value)} disabled={disabled} /></Label>
    </div>}
    <Label className="block space-y-1">{i18n.t('clarificationReason')}<Textarea placeholder={i18n.t('guidanceResolutionReason')} value={reason} maxLength={2000} onChange={e => setReason(e.target.value)} disabled={disabled} /></Label>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    <Button size="sm" disabled={disabled || reason.trim().length < 10 || !label.trim() || (!excluded && (!category || !value.trim() || (['alias', 'enum_extension'].includes(category) && !features.some(f => f.key === featureKey && (category !== 'enum_extension' || ['enum', 'multi_enum'].includes(f.valueType))))))} onClick={() => void submit()}>{i18n.t(excluded ? 'clarificationExclude' : 'clarificationConvert')}</Button>
  </div>
}
