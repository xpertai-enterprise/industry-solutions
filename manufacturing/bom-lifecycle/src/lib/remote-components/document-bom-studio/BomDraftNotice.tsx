import * as React from 'react'
import { Button } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioProduct, DocumentBomTab } from '../../document-bom/contracts'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import type { StudioI18n } from './i18n'

const checkLabels = {
  reference_feature_unknown: 'bomDraftUnknown',
  component_baseline_unknown: 'bomDraftBaseline',
  component_material_unresolved: 'bomDraftMaterial',
  material_request_missing: 'bomDraftMaterial',
  material_code_missing: 'bomDraftMaterial',
  component_unit_unresolved: 'bomDraftUnit',
  bom_unit_unresolved: 'bomDraftUnit',
  component_constraints_unverified: 'bomDraftConstraints',
  component_requirements_unresolved: 'bomDraftConstraints',
  component_feature_target_required: 'bomDraftUnlocated',
  feature_change_unresolved: 'bomDraftUnlocated',
  draft_operation_omitted: 'bomDraftUnlocated',
} as const

export function BomDraftNotice({ tab, product, runtime, i18n, busy, onNavigate }: {
  tab: DocumentBomTab
  product: StudioProduct; runtime: StudioRuntime['products'][number]; i18n: StudioI18n; busy: boolean
  onNavigate: (tab: DocumentBomTab) => void
}) {
  const rows = [...new Set(product.blockers.map(check => {
    const raw = check.en_US || check.zh_Hans || ''
    const separator = raw.indexOf(':')
    const code = separator < 0 ? raw : raw.slice(0, separator)
    const key = separator < 0 ? '' : raw.slice(separator + 1)
    const component = runtime.componentChanges.find(c => c.id === key || `component:${c.id}` === key)
    const name = runtime.featureContract.find(f => f.key === key)?.name ?? component?.materialName ?? product.bom.find(n => n.key === key)?.name
    const label = i18n.t(Object.prototype.hasOwnProperty.call(checkLabels, code) ? checkLabels[code as keyof typeof checkLabels] : 'bomDraftOther')
    return `${typeof name === 'string' ? name : name ? i18n.localize(name) : ''}${name ? '：' : ''}${label}`
  }))]
  return <section className="space-y-2 rounded-lg border bg-muted/20 p-3 text-sm" data-testid="bom-draft-notice">
    <div className="flex flex-wrap items-center justify-between gap-2"><strong>{i18n.t('bomDraftReady')}</strong>{rows.length > 0 && <span className="text-amber-700 dark:text-amber-400">{i18n.t('bomDraftPending', { count: rows.length })}</span>}</div>
    {rows.length > 0 && <details><summary className="cursor-pointer text-muted-foreground">{i18n.t('bomDraftDetails')}</summary><ul className="mt-2 list-disc space-y-1 pl-5">{rows.map(row => <li key={row}>{row}</li>)}</ul><p className="mt-2 text-xs text-muted-foreground">{i18n.t('bomDraftCarried')}</p></details>}
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" disabled={busy} onClick={() => onNavigate('changes')}>{i18n.t('bomDraftReview')}</Button>
      {product.materials.some(m => m.status !== 'resolved') && <Button variant="outline" size="sm" disabled={busy} onClick={() => onNavigate('materials')}>{i18n.t('bomDraftMaterials')}</Button>}
      {tab === 'bom' && <Button variant="ghost" size="sm" disabled={busy} onClick={() => onNavigate('validation')}>{i18n.t('bomDraftValidate')}</Button>}
    </div>
  </section>
}
