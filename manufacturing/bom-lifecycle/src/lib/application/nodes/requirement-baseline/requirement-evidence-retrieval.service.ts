import { Injectable } from '@nestjs/common'
import type { KnowledgeFilterCondition, KnowledgeFilterGroupLevel1 } from '@xpert-ai/contracts'
import type { KnowledgebaseApi, KnowledgebaseDocument } from '@xpert-ai/plugin-sdk'
import { lifecycleArtifactName } from '../../../constants'
import type { LifecycleScope } from '../../../domain/types'
import { CaseKnowledgeScopeService, type EffectiveSourceManifestDocument } from '../source-package/case-knowledge-scope.service'
import { RequirementExtractionService } from './requirement-extraction.service'
import type { KnowledgeDocumentVisualAssetsApi } from '../../../agent/core/knowledge-document-visual-assets.runtime'
import type { RequirementVisualExtractionRule } from '../../../domain/requirement-extraction'

export type RequirementEvidenceRuntime = Pick<KnowledgebaseApi, 'search'>
export type RequirementSourceEvidenceRuntime = {
  knowledgebase: RequirementEvidenceRuntime
  visualAssets?: Pick<KnowledgeDocumentVisualAssetsApi, 'issueCandidates'>
}

export const RECOMMENDED_REQUIREMENT_KEYS_PER_SEARCH = 8
export const MAX_REQUIREMENT_KEYS_PER_SEARCH = 100

export interface RequirementEvidenceRetrievalWarning {
  code:
    | 'recommended_requirement_key_count_exceeded'
    | 'duplicate_requirement_keys_removed'
    | 'visual_candidates_unavailable'
  severity: 'warning'
  message: string
  inputCount: number
  uniqueCount: number
  recommendedMaximum: number
}

interface ScopeSearchInput {
  caseId: string
  baselineId: string
  runId: string
  query: string
  requirementKeys: string[]
  k: number
  changeSummary: string
  idempotencyKey: string
  scope: LifecycleScope
}

interface SourceSearchInput extends ScopeSearchInput {
  sourceDocumentId: string
  changeSummary: string
  idempotencyKey: string
  includeVisualAssets?: 'auto' | 'never'
  maxVisualAssets?: number
}

@Injectable()
export class RequirementEvidenceRetrievalService {
  constructor(
    private readonly caseKnowledgeScope: CaseKnowledgeScopeService,
    private readonly extraction: RequirementExtractionService
  ) {}

  /**
   * Searches the complete Case + customer-shared folder scope for routing and
   * coverage only. Returned chunks are not valid Observation evidence until
   * the Agent searches the exact lifecycle source document, which starts its
   * extraction state automatically when needed.
   */
  async searchScope(input: ScopeSearchInput, runtime: RequirementEvidenceRuntime) {
    const keySelection = requirementKeySelection(input.requirementKeys)
    const [manifest, lifecycleBoundary] = await Promise.all([
      this.caseKnowledgeScope.getEffectiveSourceManifest({
        caseId: input.caseId,
        scope: input.scope,
        maxDocuments: 500
      }),
      this.extraction.getRetrievalScopeBoundary(input)
    ])
    const allowList = new Set(manifest.documents.map((document) => document.knowledgeDocumentId))
    const registeredByDocument = new Map(lifecycleBoundary.sources
      .filter((source) => source.knowledgeDocumentId)
      .map((source) => [source.knowledgeDocumentId as string, source]))
    const unregisteredDocuments = manifest.documents
      .filter((document) => !registeredByDocument.has(document.knowledgeDocumentId))
      .map(compactManifestDocument)
    const notReadyDocuments = manifest.documents
      .filter((document) => document.status !== 'recognized')
      .map(compactManifestDocument)
    const rawResult = await runtime.search({
      tenantId: input.scope.tenantId,
      organizationId: input.scope.organizationId,
      knowledgebaseIds: manifest.knowledgebaseIds,
      query: input.query,
      k: input.k,
      filter: folderFilter(
        manifest.folders.caseSpecific.folderPath,
        manifest.folders.customerShared.folderPath
      ),
      retrieval: { mode: 'hybrid' },
      source: lifecycleArtifactName('search_requirement_scope_evidence'),
      requestId: input.idempotencyKey.slice(0, 512)
    })
    const result = knowledgeSearchResult(rawResult)
    const routes = result.documents
      .filter((document) => {
        const id = knowledgeDocumentId(document)
        return Boolean(id && allowList.has(id))
      })
      .slice(0, input.k)
      .map((document) => {
        const id = knowledgeDocumentId(document) as string
        const manifestDocument = manifest.documents.find((item) => item.knowledgeDocumentId === id)
        const source = registeredByDocument.get(id)
        return {
          knowledgebaseId: manifestDocument?.knowledgebaseId ?? null,
          knowledgeDocumentId: id,
          sourceDocumentId: source?.sourceDocumentId ?? null,
          sourceName: source?.sourceName ?? manifestDocument?.name ?? id,
          sourceType: source?.sourceType ?? null,
          origin: manifestDocument?.origin ?? null,
          chunkId: knowledgeChunkId(document.metadata),
          page: knowledgePage(document.metadata),
          sourceBlockIds: knowledgeSourceBlockIds(document.metadata),
          score: knowledgeScore(document.metadata),
          preview: document.pageContent.slice(0, 1200),
          requirementKeys: keySelection.keys,
          routeOnly: true
        }
      })
    const coverage = coverageResult({
      complete: manifest.complete,
      enabledDocumentCount: manifest.enabledDocumentCount,
      registeredDocumentCount: manifest.documents.length - unregisteredDocuments.length,
      excludedDisabledCount: manifest.excludedDisabledCount,
      unregisteredDocuments,
      notReadyDocuments
    })
    return {
      runId: input.runId,
      coverage,
      routes,
      routeCount: routes.length,
      warnings: keySelection.warnings,
      retrievalDiagnostics: { diagnosticCount: result.diagnostics.length },
      message: coverage.complete
        ? 'The complete Case and customer-shared source folders were checked. Hits are routing candidates, not final evidence.'
        : 'Folder coverage is incomplete. Resolve the reported document registration or processing blockers before claiming extraction completeness.',
      nextAction: routes.length
        ? 'For each routed sourceDocumentId, call search_requirement_source_evidence to obtain exact evidence; the first exact-source retrieval starts extraction automatically.'
        : 'Do not infer a value. Resolve coverage blockers or try one narrower contract-field query.'
    }
  }

  async searchSource(input: SourceSearchInput, runtime: RequirementSourceEvidenceRuntime, gapPass = false) {
    const keySelection = requirementKeySelection(input.requirementKeys)
    const normalizedInput = { ...input, requirementKeys: keySelection.keys }
    const boundary = await this.extraction.getSourceRetrievalBoundary(input)
    const visualExtractionRules = boundary.visualExtractionRules ?? []
    const effectiveQuery = requirementEvidenceQuery(input.query, visualExtractionRules)
    try {
      const rawResult = await runtime.knowledgebase.search({
        tenantId: input.scope.tenantId,
        organizationId: input.scope.organizationId,
        knowledgebaseIds: [boundary.knowledgebaseId],
        query: effectiveQuery,
        k: input.k,
        filter: exactDocumentFilter(boundary.knowledgeDocumentId),
        retrieval: { mode: 'hybrid' },
        source: lifecycleArtifactName('search_requirement_source_evidence'),
        requestId: input.idempotencyKey.slice(0, 512)
      })
      const result = knowledgeSearchResult(rawResult)
      const hits = result.documents
        .filter((document) => knowledgeDocumentId(document) === boundary.knowledgeDocumentId)
        .slice(0, input.k)
        .map((document) => ({
          evidenceText: document.pageContent.slice(0, 8000),
          knowledgebaseId: boundary.knowledgebaseId,
          knowledgeDocumentId: boundary.knowledgeDocumentId,
          sourceDocumentId: boundary.sourceDocumentId,
          chunkId: knowledgeChunkId(document.metadata) ?? undefined,
          sourceBlockIds: knowledgeSourceBlockIds(document.metadata),
          page: knowledgePage(document.metadata) ?? undefined,
          score: knowledgeScore(document.metadata),
          sourceType: boundary.sourceType,
          snapshotRevision: boundary.snapshotRevision ?? undefined,
          recognitionConfidence: boundary.recognitionConfidence ?? undefined,
          locator: {
            requirementKeys: keySelection.keys,
            query: effectiveQuery,
            visualExtractionRuleIds: visualExtractionRules.map((rule) => rule.id)
          }
        }))
      await this.extraction.recordSourceRetrieval({
        ...normalizedInput,
        successful: true,
        gapPass
      })
      const visualWarnings: RequirementEvidenceRetrievalWarning[] = []
      let visualCandidates: Awaited<ReturnType<KnowledgeDocumentVisualAssetsApi['issueCandidates']>>['candidates'] = []
      if ((input.includeVisualAssets ?? 'auto') === 'auto') {
        if (!runtime.visualAssets) {
          visualWarnings.push(visualWarning('KnowledgeDocument visual assets capability is unavailable. Text retrieval completed normally.'))
        } else {
          try {
            const visualResult = await runtime.visualAssets.issueCandidates({
              knowledgebaseId: boundary.knowledgebaseId,
              knowledgeDocumentId: boundary.knowledgeDocumentId,
              query: effectiveQuery,
              textAnchors: hits.map((hit) => ({
                ...(hit.page ? { page: hit.page } : {}),
                ...(hit.chunkId ? { chunkId: hit.chunkId } : {}),
                sourceBlockIds: hit.sourceBlockIds
              })),
              maxAssets: Math.min(6, Math.max(1, input.maxVisualAssets ?? 3)),
              businessScope: {
                namespace: 'bom.requirement-evidence',
                attributes: { caseId: input.caseId, baselineId: input.baselineId, runId: input.runId },
                sourceDocumentId: boundary.sourceDocumentId
              }
            })
            visualCandidates = visualResult.candidates
            visualWarnings.push(...visualResult.warnings.map(visualWarning))
          } catch (error) {
            visualWarnings.push(visualWarning(
              error instanceof Error
                ? `Visual candidates could not be prepared: ${error.message.slice(0, 500)}`
                : 'Visual candidates could not be prepared. Text retrieval completed normally.'
            ))
          }
        }
      }
      return {
        runId: input.runId,
        sourceDocumentId: boundary.sourceDocumentId,
        knowledgeDocumentId: boundary.knowledgeDocumentId,
        requirementKeys: keySelection.keys,
        query: effectiveQuery,
        hits,
        hitCount: hits.length,
        visualExtractionRules,
        visualExtractionRuleCount: visualExtractionRules.length,
        visualConfirmationRequired: visualExtractionRules.length > 0,
        visualCandidates,
        visualCandidateCount: visualCandidates.length,
        sourceStatus: boundary.sourceStatus,
        warnings: [...keySelection.warnings, ...visualWarnings],
        retrievalDiagnostics: result.diagnostics,
        message: hits.length
          ? 'Evidence chunks were retrieved from the exact governed KnowledgeDocument.'
          : 'No evidence chunk from the exact governed KnowledgeDocument matched this query; do not infer a value.',
        nextAction: visualCandidates.length
          ? visualExtractionRules.length
            ? 'Visual confirmation is mandatory for these governed drawing-rule fields even when OCR/text hits exist. Inspect at least 1 and at most 3 returned governed filePaths with knowledge_document_view_images. Apply the returned visualExtractionRules in scope -> reference -> target -> measurement order. Save the selected visualExtractionRuleId plus the viewed visualAssetId and stable evidence anchors; do not persist the execution-scoped filePath.'
            : 'Inspect at most 3 returned governed filePaths with knowledge_document_view_images. Save only explicitly supported text or visual observations with stable anchors; do not persist the execution-scoped filePath.'
              + ' Skip image viewing entirely when the delegated group has maxVisualCalls=0.'
          : visualExtractionRules.length
            ? 'Do not save an OCR/text-only Observation for these drawing-rule fields. No governed visual candidate is available, so report no_result or a source processing blocker.'
            : hits.length
              ? 'Save only supported observations, then search the next field group.'
            : 'Try one narrower contract-field query or finalize this source with no observation for these fields.'
      }
    } catch (error) {
      await this.extraction.recordSourceRetrieval({
        ...normalizedInput,
        successful: false,
        gapPass
      }).catch(() => undefined)
      throw error
    }
  }

}

function requirementEvidenceQuery(query: string, rules: RequirementVisualExtractionRule[]) {
  return [...new Set([
    query,
    ...rules.flatMap((rule) => [
      rule.sourceAttributeCode,
      rule.sourceCategoryCode,
      rule.locator.scope,
      rule.locator.reference,
      rule.locator.target
    ])
  ].filter((value): value is string => Boolean(value?.trim())).map((value) => value.trim()))]
    .join(' ')
    .slice(0, 1000)
}

function coverageResult(input: {
  complete: boolean
  enabledDocumentCount: number
  registeredDocumentCount: number
  excludedDisabledCount: number
  unregisteredDocuments: ReturnType<typeof compactManifestDocument>[]
  notReadyDocuments: ReturnType<typeof compactManifestDocument>[]
}) {
  const status = !input.complete
    ? 'truncated'
    : input.notReadyDocuments.length
      ? 'processing_required'
      : input.unregisteredDocuments.length
        ? 'registration_required'
        : 'ready'
  return {
    status,
    complete: status === 'ready',
    manifestComplete: input.complete,
    enabledDocumentCount: input.enabledDocumentCount,
    registeredDocumentCount: input.registeredDocumentCount,
    excludedDisabledCount: input.excludedDisabledCount,
    unregisteredDocuments: input.unregisteredDocuments,
    notReadyDocuments: input.notReadyDocuments
  }
}

function compactManifestDocument(document: EffectiveSourceManifestDocument) {
  return {
    origin: document.origin,
    knowledgebaseId: document.knowledgebaseId,
    knowledgeDocumentId: document.knowledgeDocumentId,
    name: document.name,
    folderPath: document.folderPath,
    status: document.status,
    platformStatus: document.platformStatus ?? null
  }
}

function folderFilter(caseFolderPath: string, sharedFolderPath: string) {
  return {
    kind: 'group',
    operator: 'or',
    children: [caseFolderPath, sharedFolderPath].map((value) => ({
      kind: 'condition' as const,
      field: 'document.folderPath' as const,
      operator: 'under' as const,
      value: { kind: 'literal' as const, value }
    }))
  } satisfies KnowledgeFilterGroupLevel1
}

function exactDocumentFilter(value: string) {
  return { kind: 'condition', field: 'document.id' as const, operator: 'eq', value: { kind: 'literal', value } } satisfies KnowledgeFilterCondition
}

function requirementKeySelection(input: string[]): {
  keys: string[]
  warnings: RequirementEvidenceRetrievalWarning[]
} {
  const keys = [...new Set(input.map((key) => key.trim()).filter(Boolean))]
  const warningBase = {
    severity: 'warning' as const,
    inputCount: input.length,
    uniqueCount: keys.length,
    recommendedMaximum: RECOMMENDED_REQUIREMENT_KEYS_PER_SEARCH
  }
  const warnings: RequirementEvidenceRetrievalWarning[] = []
  if (input.length > RECOMMENDED_REQUIREMENT_KEYS_PER_SEARCH) {
    warnings.push({
      ...warningBase,
      code: 'recommended_requirement_key_count_exceeded',
      message: `This search was executed without truncation. Prefer at most ${RECOMMENDED_REQUIREMENT_KEYS_PER_SEARCH} focused requirementKeys in future calls for better retrieval precision.`
    })
  }
  if (keys.length < input.length) {
    warnings.push({
      ...warningBase,
      code: 'duplicate_requirement_keys_removed',
      message: 'Duplicate requirementKeys were removed before retrieval; the current search was executed normally.'
    })
  }
  return { keys, warnings }
}

export function knowledgeSearchResult(result: unknown): { documents: KnowledgebaseDocument[]; diagnostics: unknown[] } {
  if (Array.isArray(result)) return { documents: result.filter(isKnowledgeDocument), diagnostics: [] }
  if (!result || typeof result !== 'object') return { documents: [], diagnostics: [] }
  const value = result as Record<string, unknown>
  return {
    documents: Array.isArray(value['documents']) ? value['documents'].filter(isKnowledgeDocument) : [],
    diagnostics: Array.isArray(value['diagnostics']) ? value['diagnostics'] : []
  }
}

function isKnowledgeDocument(value: unknown): value is KnowledgebaseDocument {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value)
    && typeof (value as { pageContent?: unknown }).pageContent === 'string')
}

export function knowledgeDocumentId(document: KnowledgebaseDocument) {
  const value = document as KnowledgebaseDocument & { documentId?: unknown; document?: { id?: unknown } }
  return cleanString(value.documentId)
    ?? cleanString(value.document?.id)
    ?? cleanString(document.metadata?.['documentId'])
    ?? cleanString(document.metadata?.['knowledgeId'])
}

function knowledgeChunkId(metadata?: Record<string, unknown>) {
  return cleanString(metadata?.['chunkId']) ?? cleanString(metadata?.['docPageId']) ?? null
}

function knowledgePage(metadata?: Record<string, unknown>) {
  const value = metadata?.['page'] ?? metadata?.['pageNumber'] ?? metadata?.['pageIndex']
  return finiteInteger(value)
}

function knowledgeScore(metadata?: Record<string, unknown>) {
  const value = metadata?.['score'] ?? metadata?.['relevanceScore']
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function knowledgeSourceBlockIds(metadata?: Record<string, unknown>) {
  const values = metadata?.['sourceBlockIds']
  return Array.isArray(values) ? values.map(cleanString).filter((value): value is string => Boolean(value)).slice(0, 100) : []
}

function cleanString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function finiteInteger(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return Math.max(1, Math.trunc(value))
}

function visualWarning(message: string): RequirementEvidenceRetrievalWarning {
  return {
    code: 'visual_candidates_unavailable',
    severity: 'warning',
    message,
    inputCount: 0,
    uniqueCount: 0,
    recommendedMaximum: 3
  }
}
