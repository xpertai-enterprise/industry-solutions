import * as React from 'react'
import { Download01Icon, Upload01Icon } from '@hugeicons/core-free-icons'
import { Icon, Button } from '@xpert-ai/plugin-shadcn-ui'
import type { JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import type { TreeI18n } from './tree-i18n'
import { featureValuesTemplate, importFeatureValues } from './feature-options'

export function FeatureOptionsImport({ model, editable, onChange, guard, onError, i18n: { t } }: {
  model: JsonObject; editable: boolean; onChange: (model: JsonObject) => void
  onError: (message: string) => void
  guard: (action: () => void) => void; i18n: TreeI18n
}) {
  const input = React.useRef<HTMLInputElement>(null)
  const [busy, setBusy] = React.useState(false)
  return <>
    <Button size="sm" className="h-8" variant="outline" onClick={() => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(featureValuesTemplate(model), null, 2)], { type: 'application/json' }))
      const link = document.createElement('a'); link.href = url; link.download = t('valuesFile'); link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    }}><Icon icon={Download01Icon} size={16}/>{t('valuesTemplate')}</Button>
    {editable && <Button size="sm" className="h-8" variant="outline" disabled={busy} onClick={() => guard(() => input.current?.click())}><Icon icon={Upload01Icon} size={16}/>{t('importValues')}</Button>}
    <input ref={input} hidden type="file" accept=".json,application/json" onChange={async event => {
      const file = event.target.files?.[0]; event.target.value = ''; if (!file) return
      setBusy(true); onError('')
      try {
        if (/\.zip$/i.test(file.name)) { onError(t('valuesPackageFile')); return }
        onChange(importFeatureValues(await file.text(), model))
      } catch (cause) {
        const code = cause instanceof Error ? cause.message : ''
        onError(t(code === 'unknown_features' ? 'valuesUnknownFeatures' : code === 'duplicate_features' ? 'valuesDuplicateFeatures' : code === 'invalid_options' ? 'valuesInvalidType' : 'invalidImport'))
      } finally { setBusy(false) }
    }}/>
  </>
}
