import * as React from 'react'
import type { z } from 'zod/v3'
import type { componentGraphDiagnosticsSchema } from '../../domain/component-selection-evidence'
import type { StudioI18n } from './i18n'

export function GraphEvidenceDetails({ graph, i18n }: { graph: z.infer<typeof componentGraphDiagnosticsSchema>; i18n: StudioI18n }) {
  const graphLabel = (id: string) => {
    const entity = graph?.entities.find(e => e.id === id)
    if (!entity) return id
    const kind = entity.type.toLowerCase()
    return `${i18n.t(kind === '物料' || kind === 'material' ? 'selectionGraphMaterialNode' : kind === '组件' || kind === 'component' ? 'selectionGraphOccurrenceNode' : kind === '特征' || kind === 'feature' ? 'selectionGraphFeatureNode' : 'selectionGraphAssemblyNode')} · ${entity.name}`
  }
  return <div>
    {graph && <details><summary className="cursor-pointer font-medium">{i18n.t('selectionGraph')}</summary><div className="mt-2 space-y-1 break-words text-xs"><p>{i18n.t(graph.status === 'available' ? 'selectionGraphReady' : graph.status === 'degraded' ? 'selectionGraphDegraded' : 'selectionGraphUnconfigured')}{graph.truncated ? ` · ${i18n.t('selectionGraphBounded')}` : ''}</p>{graph.warnings.length > 0 && <p>{i18n.t('selectionGraphWarnings')}：{graph.warnings.join(', ')}</p>}{graph.sources.map(s => <p key={s.documentId}>{s.sourceVersion} · {s.status}</p>)}{graph.relations.map((r,i) => <p key={i}>{graphLabel(r.source)} → {r.type} → {graphLabel(r.target)}</p>)}</div></details>}
  </div>
}
