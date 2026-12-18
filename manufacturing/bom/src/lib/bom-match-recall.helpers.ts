import type {
  BomKnowledgebaseGraphState,
  BomKnowledgebaseRetrievalMode,
  BomMatchRetrievalProvider,
  BomRecallProviderName
} from './types'

export function resolveRecallProviders(
  requestedRetrievalProvider: BomMatchRetrievalProvider,
  knowledgebaseIds: string[],
  knowledgebaseAvailable: boolean,
  ontologyAvailable: boolean,
  warnings: string[]
): BomRecallProviderName[] {
  if (requestedRetrievalProvider === 'internal') {
    return ['internal']
  }
  if (requestedRetrievalProvider === 'knowledgebase') {
    if (knowledgebaseIds.length && knowledgebaseAvailable) {
      return ['knowledgebase']
    }
    warnings.push(
      knowledgebaseIds.length
        ? 'knowledgebase retrieval was requested but the platform knowledgebase runtime capability is not available; internal matcher was used.'
        : 'knowledgebase retrieval was requested but no knowledgebaseIds were provided; internal matcher was used.'
    )
    return ['internal']
  }
  if (requestedRetrievalProvider === 'ontology') {
    if (ontologyAvailable) {
      return ['ontology']
    }
    warnings.push('ontology retrieval was requested but the ontology client is not configured; internal matcher was used.')
    return ['internal']
  }
  if (requestedRetrievalProvider === 'multi') {
    const providers: BomRecallProviderName[] = ['internal']
    if (knowledgebaseIds.length && knowledgebaseAvailable) {
      providers.push('knowledgebase')
    } else {
      warnings.push(
        knowledgebaseIds.length
          ? 'multi retrieval requested knowledgebase recall but the platform knowledgebase runtime capability is not available.'
          : 'multi retrieval requested knowledgebase recall but no knowledgebaseIds were provided.'
      )
    }
    if (ontologyAvailable) {
      providers.push('ontology')
    } else {
      warnings.push('multi retrieval requested ontology recall but the ontology client is not configured.')
    }
    return uniqueTokens(providers) as BomRecallProviderName[]
  }
  if (knowledgebaseIds.length && knowledgebaseAvailable) {
    return ['internal', 'knowledgebase']
  }
  warnings.push(
    knowledgebaseIds.length
      ? 'dual retrieval was requested but the platform knowledgebase runtime capability is not available; internal matcher was used.'
      : 'dual retrieval was requested but no knowledgebaseIds were provided; internal matcher was used.'
  )
  return ['internal']
}

export function resolveRetrievalProvider(recallProviders: BomRecallProviderName[]): BomMatchRetrievalProvider {
  if (recallProviders.includes('ontology') && recallProviders.length > 1) {
    return 'multi'
  }
  if (recallProviders.includes('ontology')) {
    return 'ontology'
  }
  if (recallProviders.includes('internal') && recallProviders.includes('knowledgebase')) {
    return 'dual'
  }
  if (recallProviders.includes('knowledgebase')) {
    return 'knowledgebase'
  }
  return 'internal'
}

export function resolveEffectiveKnowledgebaseRetrievalMode(
  requestedMode: BomKnowledgebaseRetrievalMode | undefined,
  knowledgebaseIds: string[],
  graphStatuses: Record<string, BomKnowledgebaseGraphState> | undefined,
  usesKnowledgebase: boolean,
  warnings: string[]
): BomKnowledgebaseRetrievalMode | undefined {
  if (!usesKnowledgebase || !requestedMode) {
    return undefined
  }
  if (requestedMode === 'vector') {
    return 'vector'
  }
  const selectedStates = knowledgebaseIds.map((id) => graphStatuses?.[id]).filter(Boolean)
  const graphReady =
    selectedStates.length === knowledgebaseIds.length &&
    selectedStates.length > 0 &&
    selectedStates.every((state) => state?.graphRagEnabled === true && state?.graphStatus === 'ready')
  if (graphReady) {
    return requestedMode
  }
  warnings.push(
    `knowledgebase retrieval mode '${requestedMode}' requires GraphRAG to be enabled and ready; vector retrieval was used.`
  )
  return 'vector'
}

export function expandedCandidateCount(
  topK: number,
  config: { recall: { expansionMultiplier: number; minCandidates: number } }
) {
  return Math.max(config.recall.minCandidates, topK * config.recall.expansionMultiplier)
}

function uniqueTokens(values: Array<string | undefined | null>) {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const normalized = typeof value === 'string' ? value.trim() : ''
    if (!normalized) {
      continue
    }
    const key = normalized.toLowerCase()
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    result.push(normalized)
  }
  return result
}
