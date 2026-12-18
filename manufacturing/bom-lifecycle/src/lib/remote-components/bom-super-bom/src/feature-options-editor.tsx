import * as React from 'react'
import { Textarea } from '@xpert-ai/plugin-shadcn-ui'
import { objectArray, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import type { TreeI18n } from './tree-i18n'
import { parseOptionLines } from './feature-options'

export function FeatureOptionsEditor({ definition, onChange, onInvalidChange, i18n: { t } }: {
  definition: JsonObject; onChange: (options: JsonObject[]) => void; i18n: TreeI18n; onInvalidChange: (invalid: boolean) => void
}) {
  const [text, setText] = React.useState(() => objectArray(definition['options']).map(option => String(option['value'] ?? option['code'] ?? option['label'] ?? '')).join('\n'))
  const [error, setError] = React.useState(false)
  React.useEffect(() => {
    try { parseOptionLines(text, definition); setError(false); onInvalidChange(false) }
    catch { setError(true); onInvalidChange(true) }
  }, [text, definition['valueType'], onInvalidChange])
  return <label className="grid min-w-0 gap-2 text-sm font-medium">
    {t('availableValues')}
    <Textarea aria-label={t('availableValues')} rows={6} value={text} aria-invalid={error}
      onChange={event => { const next = event.target.value; setText(next)
        try { onChange(parseOptionLines(next, definition)); setError(false) } catch { setError(true) }
      }}/>
    <span className="text-xs font-normal leading-5 text-muted-foreground">{t('optionsHelp')}</span>
    {error && <span role="alert" className="text-destructive">{t('invalidOptions')}</span>}
  </label>
}
