import { Injectable } from '@nestjs/common'
import type { KnowledgebaseDocumentFile } from '@xpert-ai/plugin-sdk'
import { DomainRuleViolation } from '../../../domain/errors'
import {
  isUploadSourceTypeAllowed,
  type UploadableSourceType
} from '../../../domain/source-document-type.catalog'
import type { EvidenceSourceType, LifecycleScope } from '../../../domain/types'
import {
  CaseKnowledgeScopeService,
  type CaseDocumentProcessor,
  type CaseSpreadsheetMode,
  type SourceDocumentTargetScope
} from './case-knowledge-scope.service'
import { InquiryLifecycleService } from '../requirement-baseline/inquiry-lifecycle.service'
import { LifecycleQueryService } from '../../core/lifecycle-query.service'

@Injectable()
export class CaseDocumentIntakeService {
  constructor(
    private readonly caseKnowledgeScope: CaseKnowledgeScopeService,
    private readonly queryService: LifecycleQueryService,
    private readonly inquiryService: InquiryLifecycleService
  ) {}

  async uploadAndRegister(input: {
    caseId: string
    expectedRevision: number
    targetScope: SourceDocumentTargetScope
    sourceType: UploadableSourceType
    processor: CaseDocumentProcessor
    spreadsheetMode?: CaseSpreadsheetMode
    transformerIntegration?: string
    changeSummary: string
    idempotencyKey: string
    file: KnowledgebaseDocumentFile
    scope: LifecycleScope
  }) {
    const caseSummary = await this.assertRevision(input.caseId, input.expectedRevision, input.scope)
    if (!isUploadSourceTypeAllowed(caseSummary.flowTemplateKey, input.sourceType)) {
      throw new DomainRuleViolation(
        'technical_notice_source_required',
        'The technical-notice BOM-change template requires a technical notice and only accepts contract or BOM supporting documents'
      )
    }
    const upload = await this.caseKnowledgeScope.uploadSourceDocument({
      caseId: input.caseId,
      targetScope: input.targetScope,
      sourceType: input.sourceType,
      processor: input.processor,
      spreadsheetMode: input.spreadsheetMode,
      transformerIntegration: input.transformerIntegration,
      file: input.file,
      scope: input.scope
    })
    const document = await this.caseKnowledgeScope.requireSourceDocumentReference({
      caseId: input.caseId,
      knowledgebaseId: upload.knowledgebaseId,
      knowledgeDocumentId: upload.document.id,
      scope: input.scope
    })
    const receipt = await this.inquiryService.registerSource({
      caseId: input.caseId,
      expectedRevision: input.expectedRevision,
      changeSummary: input.changeSummary,
      idempotencyKey: input.idempotencyKey,
      sourceType: input.sourceType,
      ...document,
      scope: input.scope
    })
    return {
      documentId: upload.document.id,
      knowledgebaseId: upload.knowledgebaseId,
      processingStarted: upload.processingStarted,
      targetScope: input.targetScope,
      receipt
    }
  }

  async moveAndRegister(input: {
    caseId: string
    expectedRevision: number
    targetScope: SourceDocumentTargetScope
    documentId: string
    sourceType: EvidenceSourceType
    expectedVersion?: number
    changeSummary: string
    idempotencyKey: string
    scope: LifecycleScope
  }) {
    await this.assertRevision(input.caseId, input.expectedRevision, input.scope)
    const moved = await this.caseKnowledgeScope.moveDocumentToScope({
      caseId: input.caseId,
      targetScope: input.targetScope,
      documentId: input.documentId,
      sourceType: input.sourceType,
      expectedVersion: input.expectedVersion,
      scope: input.scope
    })
    const document = await this.caseKnowledgeScope.requireSourceDocumentReference({
      caseId: input.caseId,
      knowledgebaseId: moved.knowledgebaseId,
      knowledgeDocumentId: moved.document.id,
      scope: input.scope
    })
    const receipt = await this.inquiryService.registerSource({
      caseId: input.caseId,
      expectedRevision: input.expectedRevision,
      changeSummary: input.changeSummary,
      idempotencyKey: input.idempotencyKey,
      sourceType: input.sourceType,
      ...document,
      scope: input.scope
    })
    return { moved, targetScope: input.targetScope, receipt }
  }

  private async assertRevision(caseId: string, expectedRevision: number, scope: LifecycleScope) {
    const caseSummary = await this.queryService.getCaseSummary(caseId, scope)
    if (!caseSummary) throw new Error('Lifecycle Case was not found')
    if (caseSummary.revision !== expectedRevision) throw new Error('Case revision changed; refresh before changing documents')
    return caseSummary
  }
}
