import { Badge } from '@xpert-ai/plugin-shadcn-ui'
import type { ReferenceMapping } from '../../domain/pbom-reference-mapping'
import type { StudioI18n } from './i18n'

const statusKeys = {
  derived: 'matchMappingDerived', unmapped: 'matchMappingUnmapped', ambiguous: 'matchMappingAmbiguous',
  source_conflict: 'matchMappingSourceConflict', condition_unresolved: 'matchMappingCondition',
  invalid_input: 'matchMappingInput', invalid_output: 'matchMappingOutput', value_conflict: 'matchMappingConflict', contract_mismatch: 'matchMappingContract'
} as const

export function ReferenceMappingBadge({ mappings, i18n }: { mappings?: ReferenceMapping[]; i18n: StudioI18n }) {
  if (!mappings?.length) return null
  return <Badge variant="outline" className="ml-2 whitespace-normal text-xs">{i18n.t(mappings.some(m => m.status !== 'derived') ? 'matchMappingPending' : 'matchMappingDerived')}</Badge>
}

export function ReferenceMappingEvidence({ mappings, i18n }: { mappings?: ReferenceMapping[]; i18n: StudioI18n }) {
  if (!mappings?.length) return null
  return <section className="min-w-0 space-y-3 text-sm" aria-label={i18n.t('matchMappingEvidence')}>
    <h4 className="font-medium">{i18n.t('matchMappingEvidence')}</h4>
    {mappings.map((mapping, index) => <div key={`${mapping.rule.id}:${index}`} className="min-w-0 space-y-2 rounded-md border p-3">
      <p className="break-words font-medium">{mapping.rule.name}</p>
      <p className="break-words text-xs text-muted-foreground">{i18n.t(statusKeys[mapping.status])}</p>
      {mapping.inputs.map((input, i) => <div key={`${input.featureKey}:${i}`} className="min-w-0">
        <p className="break-words">{input.featureName}：{input.value ?? i18n.t('matchUnknown')} {input.unit ?? ''}</p>
        {input.evidence && <blockquote className="mt-1 whitespace-pre-wrap break-words border-l-2 pl-3 text-xs text-muted-foreground">{input.evidence}</blockquote>}
      </div>)}
      {mapping.proposedValue !== null && <p className="break-words">{i18n.t('matchMappingResult')}：{mapping.proposedValue} {mapping.proposedUnit ?? ''}</p>}
      <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">{mapping.rule.rationale}</p>
    </div>)}
    <p className="text-xs text-muted-foreground">{i18n.t('matchMappingScope')}</p>
  </section>
}
