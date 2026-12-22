import * as React from 'react'
import { Loading02Icon } from '@hugeicons/core-free-icons'
import { Icon, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import type { createPbomLibraryI18n } from './i18n'
import { availableFeature, hasCustomOption, listedOptionChoices, manualFeatureValue, usesListedOptions, type AvailableFeature } from './feature-entry'
import { ComboboxSelect } from '../../bom-lifecycle-flow/src/shared/combobox-select'
import { FeatureOptionSelect, FeatureValueCombobox } from './FeatureValueCombobox'

export function AddFeatureDialog({ root, i18n, onClose, onSaved }: {
  root: JsonObject; i18n: ReturnType<typeof createPbomLibraryI18n>; onClose: () => void; onSaved: (rootId: string) => Promise<void>
}) {
  const [features, setFeatures] = React.useState<AvailableFeature[]>([])
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState('')
  const [key, setKey] = React.useState('')
  const [text, setText] = React.useState('')
  const [selected, setSelected] = React.useState<string[]>([])
  const [attempt, setAttempt] = React.useState(0)
  const rootId = stringValue(root['id'])
  React.useEffect(() => {
    let disposed = false
    setLoading(true); setError('')
    void remoteBridge.requestData({ parameters: { table: 'feature_options', rootId } }).then(response => {
      if (!disposed) setFeatures(objectArray(response['items']).flatMap(item => { const feature = availableFeature(item); return feature ? [feature] : [] }))
    }).catch(cause => { if (!disposed) setError(cause instanceof Error ? cause.message : i18n.t('feature.failed')) }).finally(() => { if (!disposed) setLoading(false) })
    return () => { disposed = true }
  }, [rootId, attempt, i18n])
  const feature = features.find(item => item.key === key)
  const value = feature ? manualFeatureValue(feature, text, selected) : undefined
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!feature || value === undefined || saving) return
    setSaving(true); setError('')
    try {
      const response = await remoteBridge.executeAction('add_pbom_feature', { rootId, expectedRevision: numberValue(root['revision']), featureKey: feature.key, value })
      if (response['success'] !== true) throw new Error(stringValue(response['message']) || i18n.t('feature.failed'))
      const next = objectValue(objectValue(response['data'])?.['root'])
      const nextId = stringValue(next?.['id'])
      if (!nextId) throw new Error(i18n.t('feature.failed'))
      remoteBridge.notify('success', i18n.t('feature.saved', { revision: numberValue(next?.['revision']) }))
      await onSaved(nextId)
      onClose()
    } catch (cause) { setError(cause instanceof Error ? cause.message : i18n.t('feature.failed')) } finally { setSaving(false) }
  }
  return <Dialog open onOpenChange={open => { if (!open && !saving) onClose() }}>
    <DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
      <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{i18n.t('feature.add')}</DialogTitle><DialogDescription>{i18n.t('feature.description')}</DialogDescription></DialogHeader>
      <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto">
        <form onSubmit={event => void save(event)} className="grid min-w-0 max-w-full gap-4 px-4 pb-4 pt-1">
          <p className="break-words text-sm text-muted-foreground">{stringValue(root['itemNumber'])} · R{numberValue(root['revision'])}</p>
          {loading ? <p role="status" className="flex items-center gap-2 text-sm"><Icon icon={Loading02Icon} className="size-4 animate-spin"/>{i18n.t('feature.loading')}</p> : <>
            <div className="grid min-w-0 gap-2"><Label htmlFor="pbom-feature-key">{i18n.t('feature.field')}</Label>
              <ComboboxSelect id="pbom-feature-key" value={key} options={features.map(item => ({ value: item.key, label: `${item.name} · ${item.key}` }))}
                placeholder={i18n.t('feature.choose')} searchPlaceholder={i18n.t('feature.search')} emptyLabel={i18n.t('feature.noMatch')}
                triggerClassName="w-full min-w-0" disabled={saving || !features.length} onChange={value => { setKey(value); setText(''); setSelected([]) }}/>
              <p className="text-sm text-muted-foreground">{i18n.t(features.length ? 'feature.available' : 'feature.none', { count: features.length })}</p>
            </div>
            {feature && <>
              <div className="grid min-w-0 gap-2"><Label htmlFor="pbom-feature-value">{i18n.t('feature.value')}{feature.unit && ` (${feature.unit})`}</Label>
                {feature.valueType === 'boolean' ? <Select value={text} onValueChange={setText} disabled={saving}><SelectTrigger id="pbom-feature-value" className="w-full"><SelectValue placeholder={i18n.t('feature.chooseOption')}/></SelectTrigger><SelectContent><SelectItem value="true">{i18n.t('feature.yes')}</SelectItem><SelectItem value="false">{i18n.t('feature.no')}</SelectItem></SelectContent></Select>
                  : usesListedOptions(feature) ? <FeatureOptionSelect key={feature.key} id="pbom-feature-value" options={listedOptionChoices(feature, text)} value={text} disabled={saving} placeholder={i18n.t('feature.chooseOption')} onChange={setText}/>
                  : feature.valueType === 'enum' || feature.valueType === 'multi_enum' ? <FeatureValueCombobox key={feature.key} id="pbom-feature-value" options={feature.options} text={text} selected={selected} multiple={feature.valueType === 'multi_enum'} disabled={saving} i18n={i18n} onTextChange={setText} onSelectedChange={setSelected}/>
                  : <Input id="pbom-feature-value" type={feature.valueType === 'number' ? 'number' : 'text'} step="any" value={text} onChange={event => setText(event.target.value)} disabled={saving}/>}
              </div>
              {hasCustomOption(feature, value) && <p role="status" className="text-sm text-amber-700">{i18n.t('feature.customWarning')}</p>}
            </>}
          </>}
          {error && <div role="alert" className="break-words text-sm text-destructive">{error}{!features.length && !loading && <Button type="button" variant="outline" onClick={() => setAttempt(value => value + 1)}>{i18n.t('feature.retry')}</Button>}</div>}
          <div className="flex flex-wrap justify-end gap-2 pt-1"><Button type="button" variant="outline" disabled={saving} onClick={onClose}>{i18n.t('rebind.cancel')}</Button><Button type="submit" disabled={loading || saving || value === undefined}>{saving && <Icon icon={Loading02Icon} className="size-4 animate-spin"/>}{i18n.t(saving ? 'feature.saving' : 'feature.save')}</Button></div>
        </form>
      </div>
    </DialogContent>
  </Dialog>
}
