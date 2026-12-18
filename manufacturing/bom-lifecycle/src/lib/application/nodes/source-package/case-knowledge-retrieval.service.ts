import type { KnowledgeFilterNode, KnowledgeFilterGroupLevel1 } from '@xpert-ai/contracts'
import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import type { KnowledgebaseApi, KnowledgebaseDocument, KnowledgebaseSearchResult } from '@xpert-ai/plugin-sdk'
import { lifecycleArtifactName } from '../../../constants'
import { DomainRuleViolation } from '../../../domain/errors'
import type { LifecycleScope } from '../../../domain/types'
import { CaseKnowledgeScopeService } from './case-knowledge-scope.service'

export interface CaseKnowledgeSearchInput {
  caseId: string
  query: string
  k: number
  /** Stable lifecycle Source UUID used for exact, governed single-document retrieval. */
  sourceDocumentId?: string
  selectedKnowledgebaseId?: string
  selectedDocumentIds?: string[]
  scope: LifecycleScope
}

export type CaseKnowledgeSearchRuntime = Pick<KnowledgebaseApi, 'search'>

const CITATION_INSTRUCTION =
  'When using a chunk in the final answer, append its citationMarkdown immediately after the supported sentence or paragraph. Use the exact citationMarkdown string verbatim as an inline Markdown link; do not expose internal document or knowledgebase identifiers as prose.'

@Injectable()
export class CaseKnowledgeRetrievalService {
  constructor(private readonly caseKnowledgeScope: CaseKnowledgeScopeService) {}

  async search(input: CaseKnowledgeSearchInput, runtime: CaseKnowledgeSearchRuntime) {
    const lifecycleSource = input.sourceDocumentId
      ? await this.caseKnowledgeScope.requireLifecycleSourceDocumentReference({
          caseId: input.caseId,
          sourceDocumentId: input.sourceDocumentId,
          scope: input.scope
        })
      : undefined
    if (
      lifecycleSource
      && input.selectedKnowledgebaseId
      && input.selectedKnowledgebaseId !== lifecycleSource.knowledgebaseId
    ) {
      throw new DomainRuleViolation(
        'case_knowledgebase_out_of_scope',
        'The selected knowledgebase conflicts with the governed lifecycle Source document'
      )
    }
    const selectedDocumentIds = uniqueStrings([
      ...(input.selectedDocumentIds ?? []),
      ...(lifecycleSource ? [lifecycleSource.knowledgeDocumentId] : [])
    ]).slice(0, 20)
    const selectedKnowledgebaseId = input.selectedKnowledgebaseId ?? lifecycleSource?.knowledgebaseId
    const manifest = await this.caseKnowledgeScope.getEffectiveSourceManifest({
      caseId: input.caseId,
      scope: input.scope,
      maxDocuments: 1000
    })

    if (
      selectedKnowledgebaseId
      && !manifest.knowledgebaseIds.includes(selectedKnowledgebaseId)
    ) {
      throw new DomainRuleViolation(
        'case_knowledgebase_out_of_scope',
        'The selected knowledgebase is outside the current Case Source boundary'
      )
    }

    const authorizedDocuments = await Promise.all(selectedDocumentIds.map(async (knowledgeDocumentId) => {
      const reference = await this.caseKnowledgeScope.requireSourceDocumentReference({
        caseId: input.caseId,
        knowledgebaseId: selectedKnowledgebaseId,
        knowledgeDocumentId,
        scope: input.scope
      })
      if (reference.status !== 'recognized') {
        throw new DomainRuleViolation(
          'case_document_not_searchable',
          'One or more selected documents have not completed knowledge processing'
        )
      }
      return reference
    }))

    const knowledgebaseIds = selectedKnowledgebaseId
      ? [selectedKnowledgebaseId]
      : manifest.knowledgebaseIds
    const filter = requestFilter({
      caseFolderPath: manifest.folders.caseSpecific.folderPath,
      sharedFolderPath: manifest.folders.customerShared.folderPath,
      selectedDocumentIds: authorizedDocuments.map((document) => document.knowledgeDocumentId)
    })
    const result = normalizeSearchResult(await runtime.search({
      tenantId: input.scope.tenantId,
      organizationId: input.scope.organizationId,
      knowledgebaseIds,
      query: input.query,
      k: input.k,
      filter,
      retrieval: { mode: 'vector' },
      source: lifecycleArtifactName('search_case_knowledge'),
      requestId: randomUUID()
    }))
    const selectedAllowList = new Set(authorizedDocuments.map((document) => document.knowledgeDocumentId))
    const caseAllowList = new Set([
      ...manifest.documents.map((document) => document.knowledgeDocumentId),
      ...selectedAllowList
    ])
    const manifestNames = new Map(manifest.documents.map((document) => [
      document.knowledgeDocumentId,
      document.name
    ]))
    const documents = result.documents
      .filter((document) => {
        const id = knowledgeDocumentId(document)
        if (!id || !caseAllowList.has(id)) return false
        return !selectedAllowList.size || selectedAllowList.has(id)
      })
      .slice(0, input.k)
    const chunks = documents.map((document, index) => citationChunk(
      document,
      index + 1,
      knowledgebaseIds.length === 1 ? knowledgebaseIds[0] : undefined,
      manifestNames
    ))

    return {
      scope: selectedAllowList.size ? 'selected_documents' : 'current_case',
      selectedDocumentCount: selectedAllowList.size,
      hitCount: chunks.length,
      chunks,
      citations: chunks.map(({ content: _content, ...citation }) => citation),
      instructions: CITATION_INSTRUCTION,
      diagnosticCount: result.diagnosticCount,
      scopeManifestComplete: manifest.complete
    }
  }
}

function requestFilter(input: {
  caseFolderPath: string
  sharedFolderPath: string
  selectedDocumentIds: string[]
}): KnowledgeFilterNode {
  const folderBoundary: KnowledgeFilterGroupLevel1 = {
    kind: 'group',
    operator: 'or',
    children: [input.caseFolderPath, input.sharedFolderPath].map((value) => ({
      kind: 'condition',
      field: 'document.folderPath',
      operator: 'under',
      value: { kind: 'literal', value }
    }))
  }
  if (!input.selectedDocumentIds.length) return folderBoundary
  return {
    kind: 'group',
    operator: 'and',
    children: [
      folderBoundary,
      {
        kind: 'condition',
        field: 'document.id',
        operator: 'in',
        value: { kind: 'literal', value: input.selectedDocumentIds }
      }
    ]
  }
}

function citationChunk(
  document: KnowledgebaseDocument,
  index: number,
  fallbackKnowledgebaseId: string | undefined,
  manifestNames: Map<string, string>
) {
  const documentId = knowledgeDocumentId(document)
  const chunkId = cleanString(document.metadata?.['chunkId'])
    ?? cleanString(document.metadata?.['docPageId'])
  const knowledgebaseId = cleanString(document.metadata?.['knowledgebaseId'])
    ?? fallbackKnowledgebaseId
  const documentName = documentId ? manifestNames.get(documentId) : undefined
  const citationLabel = `⟦${index}⟧`
  const citationUrl = documentId && knowledgebaseId
    ? knowledgebaseCitationUrl({ knowledgebaseId, documentId, chunkId })
    : undefined
  const content = document.pageContent.slice(0, 6000)
  const page = knowledgePage(document.metadata)
  const sourceBlockIds = knowledgeSourceBlockIds(document.metadata)
  const score = knowledgeScore(document.metadata)
  return {
    index,
    ...(knowledgebaseId ? { knowledgebaseId } : {}),
    ...(documentId ? { documentId } : {}),
    ...(chunkId ? { chunkId } : {}),
    ...(documentName ? { documentName } : {}),
    ...(page ? { page } : {}),
    ...(sourceBlockIds.length ? { sourceBlockIds } : {}),
    ...(score !== undefined ? { score } : {}),
    snippet: content.replace(/\s+/g, ' ').trim().slice(0, 1200),
    citationLabel,
    ...(citationUrl ? { citationUrl, citationMarkdown: `[${citationLabel}](${citationUrl})` } : {}),
    content
  }
}

function knowledgebaseCitationUrl(input: {
  knowledgebaseId: string
  documentId: string
  chunkId?: string
}) {
  const search = new URLSearchParams({
    knowledgebaseId: input.knowledgebaseId,
    documentId: input.documentId
  })
  if (input.chunkId) search.set('chunkId', input.chunkId)
  return `xpert://knowledgebase/chunk?${search.toString()}`
}

// Legacy runtimes may return a document array or untyped diagnostics; this view only exposes their count.
function normalizeSearchResult(value: unknown): Pick<KnowledgebaseSearchResult, 'documents'> & { diagnosticCount: number } {
  if (Array.isArray(value)) {
    return { documents: value.filter(isKnowledgeDocument), diagnosticCount: 0 }
  }
  if (!isRecord(value)) return { documents: [], diagnosticCount: 0 }
  return {
    documents: Array.isArray(value['documents'])
      ? value['documents'].filter(isKnowledgeDocument)
      : [],
    diagnosticCount: Array.isArray(value['diagnostics']) ? value['diagnostics'].length : 0
  }
}

function knowledgeDocumentId(document: KnowledgebaseDocument) {
  const relation = isRecord(Reflect.get(document, 'document'))
    ? Reflect.get(document, 'document') as Record<string, unknown>
    : undefined
  return cleanString(document.metadata?.['documentId'])
    ?? cleanString(document.metadata?.['knowledgeId'])
    ?? cleanString(relation?.['id'])
    ?? cleanString(document.id)
}

function knowledgePage(metadata?: Record<string, unknown>) {
  const value = metadata?.['page'] ?? metadata?.['pageNumber'] ?? metadata?.['pageIndex']
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined
}

function knowledgeScore(metadata?: Record<string, unknown>) {
  const value = metadata?.['relevanceScore'] ?? metadata?.['score']
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function knowledgeSourceBlockIds(metadata?: Record<string, unknown>) {
  const value = metadata?.['sourceBlockIds']
  return Array.isArray(value) ? uniqueStrings(value.filter((item): item is string => typeof item === 'string')).slice(0, 20) : []
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}

function cleanString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function isKnowledgeDocument(value: unknown): value is KnowledgebaseDocument {
  return isRecord(value) && typeof value['pageContent'] === 'string'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
