import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { Icon, Badge, Button } from '@xpert-ai/plugin-shadcn-ui'
import { objectArray, objectValue, stringValue } from '../../bom-lifecycle-flow/src/bridge'
import { factKey, valueText, type FeatureRow } from './object-feature-model'
import type { createPbomLibraryI18n } from './i18n'

export function PbomReferenceInspector({ row, i18n, onClose, onSource }: {
  row: FeatureRow; i18n: ReturnType<typeof createPbomLibraryI18n>; onClose: () => void; onSource: (key: string) => void
}) {
  const reference = row.reference!, resolved = reference['sourceResolved'] === true
  const sourceName = reference['sourceNodeKey'] === '' ? i18n.t('referenceFeature.root') : stringValue(reference['sourceName'])
  const evidence = objectValue(row.fact?.['evidence'])
  return <aside className="pbom-feature-inspector" aria-label={i18n.t('referenceFeature.title')}>
    <div className="flex shrink-0 items-start justify-between gap-2 border-b p-5"><div><Badge variant="outline">{i18n.t('referenceFeature.label')}</Badge><h2 className="mt-2 text-xl font-semibold">{stringValue(row.node['name'])} · {stringValue(row.definition['name'])}</h2></div><Button size="icon" variant="ghost" aria-label={i18n.t('referenceFeature.close')} onClick={onClose}><Icon icon={Cancel01Icon} className="size-4"/></Button></div>
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
      <p className="rounded-md border bg-muted/30 p-3 text-sm">{i18n.t('referenceFeature.hint')}</p>
      <div><p className="text-sm text-muted-foreground">{i18n.t('referenceFeature.source')}</p><p className="mt-2 font-medium">{resolved ? sourceName : i18n.t('referenceFeature.unresolved')}</p></div>
      <div><p className="text-sm text-muted-foreground">{i18n.t('referenceFeature.value')}</p><p className="mt-2 text-xl font-semibold">{row.fact ? `${valueText(row.fact['normalizedValue'])} ${stringValue(row.definition['unit'])}` : i18n.t(resolved ? 'referenceFeature.missing' : 'referenceFeature.unresolved')}</p></div>
      {row.candidates.length > 0 && <p className="text-sm text-amber-700 dark:text-amber-300">{i18n.t('referenceFeature.pending')} · {valueText(row.candidates[0]['value'])}</p>}
      {stringValue(evidence?.['quote']) && <blockquote className="whitespace-pre-wrap border-l-2 pl-3 text-sm">{stringValue(evidence?.['quote'])}</blockquote>}
      <div className="space-y-3"><p className="text-sm text-muted-foreground">{i18n.t('referenceFeature.rules')}</p>{objectArray(reference['usages']).map(usage => <div key={stringValue(usage['key'])} className="space-y-2 rounded-md border p-3 text-sm">
        <p>{Array.isArray(usage['purposes']) && usage['purposes'].map(p => i18n.t(p === 'selection' ? 'referenceFeature.selection' : 'referenceFeature.change')).join(' · ')}</p>
        <Badge variant="outline">{i18n.t(usage['applicabilityStatus'] === 'applicable' ? 'referenceFeature.applicable' : usage['applicabilityStatus'] === 'inapplicable' ? 'referenceFeature.inapplicable' : 'referenceFeature.unknown')}</Badge>
        {stringValue(usage['targetParameterKey']) && <p>{stringValue(usage['targetParameterKey'])} {stringValue(usage['operator'])} {usage['tolerance'] != null ? `±${String(usage['tolerance'])}` : ''}</p>}
      </div>)}</div>
    </div>
    <div className="shrink-0 border-t p-5"><Button className="w-full" variant="outline" disabled={!resolved} onClick={() => onSource(factKey(stringValue(reference['sourceNodeKey']), stringValue(row.definition['key'])))}>{i18n.t('referenceFeature.openSource')}</Button></div>
  </aside>
}
