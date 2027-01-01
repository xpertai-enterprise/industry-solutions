import { Inject, Injectable } from '@nestjs/common'
import {
  KnowledgebaseDocumentsRuntimeCapability,
  type WorkspacePortableFileReference,
  type XpertViewFileResource,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type KnowledgebaseDocumentsApi,
  type RuntimeCapabilityRegistry
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { DomainRuleViolation } from '../../../domain/errors'
import type { LifecycleScope } from '../../../domain/types'
import { CaseKnowledgeScopeService } from './case-knowledge-scope.service'

@Injectable()
export class CaseDocumentOperationsService {
  constructor(
    private readonly caseKnowledgeScope: CaseKnowledgeScopeService,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly capabilities: RuntimeCapabilityRegistry
  ) {}

  async originalFile(caseId: string, fileKey: string, scope: LifecycleScope, projectOnly = false): Promise<XpertViewFileResource> {
    const key = z.object({ knowledgebaseId: z.string().uuid(), documentId: z.string().min(1).max(200), version: z.number().int().nonnegative() }).strict().parse(JSON.parse(fileKey))
    const reference = await this.caseKnowledgeScope.requireSourceDocumentReference({
      caseId, knowledgebaseId: key.knowledgebaseId, knowledgeDocumentId: key.documentId, scope, ...(projectOnly && { projectOnly })
    })
    const result = await this.capabilities.require(KnowledgebaseDocumentsRuntimeCapability).getDocumentStatus({
      knowledgebaseId: reference.knowledgebaseId, documentIds: [reference.knowledgeDocumentId]
    })
    const document = result.documents.find((item) => item.id === reference.knowledgeDocumentId)
    if (!document?.filePath) throw new DomainRuleViolation('original_file_unavailable', 'Original file is unavailable')
    if ((document.version ?? 0) !== key.version) throw new DomainRuleViolation('source_revision_changed', 'The document version changed. Refresh before previewing it.')
    const fileName = document.name ?? document.id
    const mimeType = document.mimeType ?? 'application/octet-stream'
    const fileReference: WorkspacePortableFileReference = {
      source: 'platform.workspace.files',
      ...(scope.tenantId ? { tenantId: scope.tenantId } : {}),
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
      ...(scope.userId ? { userId: scope.userId } : {}),
      catalog: 'knowledges',
      knowledgeId: reference.knowledgebaseId,
      scopeId: reference.knowledgebaseId,
      filePath: document.filePath,
      workspacePath: document.filePath,
      originalName: fileName,
      name: fileName,
      mimeType,
      ...(typeof document.size === 'number' ? { size: document.size } : {})
    }
    return {
      reference: fileReference,
      fileName,
      mimeType,
      ...(typeof document.size === 'number' ? { size: document.size } : {})
    }
  }

  async retryProcessing(input: {
    caseId: string
    knowledgebaseId: string
    documentId: string
    scope: LifecycleScope
  }) {
    const reference = await this.caseKnowledgeScope.requireSourceDocumentReference({
      caseId: input.caseId,
      knowledgebaseId: input.knowledgebaseId,
      knowledgeDocumentId: input.documentId,
      scope: input.scope
    })
    const api = this.capabilities.get(KnowledgebaseDocumentsRuntimeCapability) as KnowledgebaseDocumentsApi | undefined
    if (!api) throw new Error('Xpert knowledge document processing is unavailable')
    const result = await api.startProcessing({
      knowledgebaseId: reference.knowledgebaseId,
      documentIds: [reference.knowledgeDocumentId]
    })
    const document = result.documents.find((item) => item.id === reference.knowledgeDocumentId)
    return {
      knowledgebaseId: reference.knowledgebaseId,
      documentId: reference.knowledgeDocumentId,
      status: document?.status ?? 'processing',
      progress: document?.progress ?? 0
    }
  }

  async deleteDocument(input: {
    caseId: string
    knowledgebaseId: string
    documentId: string
    scope: LifecycleScope
  }) {
    const reference = await this.caseKnowledgeScope.requireSourceDocumentReference({
      caseId: input.caseId,
      knowledgebaseId: input.knowledgebaseId,
      knowledgeDocumentId: input.documentId,
      scope: input.scope
    })
    const api = this.capabilities.get(KnowledgebaseDocumentsRuntimeCapability) as KnowledgebaseDocumentsApi | undefined
    if (!api) throw new Error('Xpert knowledge document deletion is unavailable')
    const result = await api.deleteDocuments({
      knowledgebaseId: reference.knowledgebaseId,
      documentIds: [reference.knowledgeDocumentId]
    })
    if (result.deletedDocumentCount !== 1) throw new Error('The document could not be deleted or no longer exists')
    return {
      knowledgebaseId: reference.knowledgebaseId,
      documentId: reference.knowledgeDocumentId,
      deletedDocumentCount: result.deletedDocumentCount
    }
  }
}
