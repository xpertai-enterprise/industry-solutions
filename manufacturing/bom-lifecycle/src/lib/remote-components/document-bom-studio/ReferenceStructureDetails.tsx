import { GraphEvidenceDetails } from './GraphEvidenceDetails'
import * as React from 'react'
import type { StudioProduct } from '../../document-bom/contracts'
import type { StudioI18n } from './i18n'

type Candidate = StudioProduct['candidates'][number]
export function ReferenceStructureSummary({ candidate, i18n }: { candidate: Candidate; i18n: StudioI18n }) {
  const s = candidate.structureComparison
  if (!s) return null
  return <div className="space-y-1 text-xs text-muted-foreground" data-testid="reference-structure-summary">
    {candidate.admission && <p>{i18n.t(candidate.admission === 'passed' ? candidate.objectSummary?.required === 0 ? 'matchNoMandatory' : 'matchAdmissionPassed' : candidate.admission === 'blocked' ? 'matchAdmissionBlocked' : 'matchAdmissionUnknown')}</p>}
    <p>{s.status === 'evaluated' ? i18n.t('matchStructureSummary', { score: s.score ?? '—', aligned: s.aligned, targets: s.targets, missing: s.missing, extra: s.extra, unknown: s.unknown }) : i18n.t('matchStructureNotEvaluated')}</p>
  </div>
}

export function ReferenceStructureDetails({ candidate, product, i18n }: { candidate: Candidate; product: StudioProduct; i18n: StudioI18n }) {
  const s = candidate.structureComparison, g = candidate.graphSearch
  if (!s) return null
  return <section className="space-y-3 rounded-lg border p-3" data-testid="reference-structure-details">
    <h4 className="text-sm font-medium">{i18n.t('matchStructureTitle')}</h4>
    <ReferenceStructureSummary candidate={candidate} i18n={i18n}/>
    {product.matchRetrieval && <p className="text-xs text-muted-foreground">{i18n.t('matchRetrievalSummary', { scanned: product.matchRetrieval.scanned, qualified: product.matchRetrieval.qualified, blocked: product.matchRetrieval.blocked, unresolved: product.matchRetrieval.unresolved, returned: product.matchRetrieval.returned })}</p>}
    <p className="text-xs">{i18n.t('matchStructureChanges', { parents: s.relationshipChanges, quantities: s.quantityChanges })}</p>
    <ul className="space-y-2 text-xs">{s.mappings.map(m => <li key={m.target} className="break-words border-t pt-2">
      {m.target} → {m.candidate ?? '—'} · {i18n.t(m.status === 'aligned' ? 'matchStructureAligned' : m.status === 'missing' ? 'matchStructureMissing' : 'matchStructureAmbiguous')}
      {m.differences.length > 0 && <p className="mt-1 text-muted-foreground">{i18n.t('matchStructureDifference', { count: m.differences.length })}</p>}
    </li>)}</ul>
    {s.detailsTruncated && <p className="text-xs text-muted-foreground">{i18n.t('matchStructureDetailsLimited')}</p>}
    {g && <div className="space-y-2 border-t pt-3 text-xs">
      <GraphEvidenceDetails graph={g} i18n={i18n}/>
      <p className="text-muted-foreground">{i18n.t('matchGraphScope', { count: g.evidencePaths?.length ?? 0 })}</p>
      {g.evidencePaths?.map(p => <p key={p.nodeKey}>{p.nodeKey} · {p.relations} · {i18n.t(p.complete ? 'matchGraphAvailable' : 'matchGraphDegraded')}</p>)}
    </div>}
  </section>
}
