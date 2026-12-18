import * as React from 'react'
import { objectArray, objectValue, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { ownerLabel } from './model-labels'
import type { FeatureRow } from './feature-workspace-model'
import type { TreeI18n } from './tree-i18n'
import { applicabilityText } from './feature-usage-view'
export { applicabilityText } from './feature-usage-view'

/** Show every conditional relationship; a deduplicated feature is not an unconditional rule. */
export function FeatureUsageDetails({ feature, model, i18n }: { feature: FeatureRow; model: JsonObject; i18n: TreeI18n }) {
  const usages = feature.usages || (feature.usage ? [feature.usage] : [])
  if (!usages.length) return null
  const { t } = i18n
  return <details className="mb-4 border-b pb-4" open>
    <summary className="cursor-pointer text-sm font-medium">{t('usageDetails', { count: usages.length })}</summary>
    {feature.assignment?.['applicability'] && <p className="mt-3 text-sm">
      {t('assignmentApplicability')}：{applicabilityText(model, objectValue(feature.assignment['applicability']), i18n)}
    </p>}
    <div className="mt-3 grid gap-3">
      {usages.map(usage => {
        const ids = Array.isArray(usage['evidenceIds']) ? usage['evidenceIds'].map(String) : []
        const purposes = Array.isArray(usage['purposes']) ? usage['purposes'].map(p => p === 'selection' ? t('usageSelection') : p === 'change_impact' ? t('usageChange') : String(p)).join(' / ') : ''
        const constraints = Object.fromEntries(['operator', 'tolerance', 'quantitySemantics'].filter(key => usage[key] !== undefined).map(key => [key, usage[key]]))
        return <div key={stringValue(usage['key'])} className="min-w-0 border-l-2 pl-3 text-sm">
          <p className="font-medium">{purposes}</p>
          <p className="mt-1 break-words">{t('applicability')}：{applicabilityText(model, objectValue(usage['applicability']), i18n)}</p>
          <p className="mt-1 text-xs text-muted-foreground">{ownerLabel({ ownerKind: usage['targetOwnerKind'], ownerRef: usage['targetOwnerRef'] }, model)}</p>
          {usage['targetParameterKey'] && <p className="mt-1 break-words">{t('targetParameter', { name: stringValue(usage['targetParameterKey']) })}</p>}
          <details className="mt-2 text-xs text-muted-foreground">
            <summary className="cursor-pointer">{t('evidence')}</summary>
            {!!Object.keys(constraints).length && <p className="mt-2 break-all">{t('usageConstraints')}：{JSON.stringify(constraints)}</p>}
            {!ids.length && <p className="mt-2">{t('noUsageEvidence')}</p>}
            {ids.map(id => {
              const evidence = objectArray(model['sourceEvidence']).find(e => e['id'] === id)
              return <div key={id} className="mt-2 grid gap-1 break-words">
                <p>{stringValue(evidence?.['documentName']) || stringValue(evidence?.['sourceFileRef']) || id} · {stringValue(evidence?.['sourceLocator'])}</p>
                <p className="whitespace-pre-wrap">{stringValue(evidence?.['evidenceText'])}</p>
              </div>
            })}
          </details>
        </div>
      })}
    </div>
  </details>
}
