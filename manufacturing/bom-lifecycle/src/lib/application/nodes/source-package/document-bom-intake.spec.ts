jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import type { EntityManager } from 'typeorm'
import { DOCUMENT_FLOW_TEMPLATES } from '../../../document-bom/flow-catalog'
import { FlowTemplateRegistry } from '../../../domain/flow-template.registry'
import { LifecycleCaseEntity, LifecycleSourceDocumentEntity, OutboxEventEntity } from '../../../infrastructure/entities'
import { LifecycleStore } from '../../core/lifecycle-store.service'
import { InquiryLifecycleService } from '../requirement-baseline/inquiry-lifecycle.service'
import { CaseDocumentIntakeService } from './case-document-intake.service'

// Exercise the real intake -> registration -> template gate, rather than mocking registration.
describe.each(DOCUMENT_FLOW_TEMPLATES)('document center intake for $templateKey', template => {
  it.each(['customer_shared', 'case_specific'] as const)('registers uploaded and moved supporting documents in %s', async targetScope => {
    const scope = { tenantId: 'tenant-1', organizationId: 'org-1' }
    const caseEntity = Object.assign(new LifecycleCaseEntity(), {
      ...scope, id: '11111111-1111-4111-8111-111111111111', revision: 2,
      stage: 'inquiry_draft', status: 'draft', flowTemplateKey: template.templateKey,
      flowTemplateVersion: template.version, blockers: [], versionBundle: {}
    })
    const reference = { knowledgebaseId: 'auto-knowledge', knowledgeDocumentId: 'auto-drawing', name: 'AUTO-MOTOR-001.pdf', platformStatus: 'running' }
    let savedSource: LifecycleSourceDocumentEntity | null = null
    const sourceRepository = {
      findOne: jest.fn(async () => savedSource),
      create: (input: Partial<LifecycleSourceDocumentEntity>) => Object.assign(new LifecycleSourceDocumentEntity(), input),
      save: jest.fn(async (source: LifecycleSourceDocumentEntity) => { source.id ??= 'auto-source'; savedSource = source; return source })
    }
    const caseRepository = { findOne: async () => caseEntity, save: async (entity: LifecycleCaseEntity) => entity }
    const eventRepository = {
      findOne: async () => null,
      create: (input: Partial<OutboxEventEntity>) => Object.assign(new OutboxEventEntity(), input),
      save: jest.fn(async (event: OutboxEventEntity) => event)
    }
    const manager = { getRepository: (entity: object) => {
      if (entity === LifecycleCaseEntity) return caseRepository
      if (entity === LifecycleSourceDocumentEntity) return sourceRepository
      if (entity === OutboxEventEntity) return eventRepository
      throw new Error('Unexpected repository')
    } }
    const templates = new FlowTemplateRegistry()
    const store = new LifecycleStore({ transaction: <T>(work: (manager: EntityManager) => Promise<T>) => work(manager as never) } as never, templates, { reconcile: async () => [] } as never)
    const registration = new InquiryLifecycleService(store, templates, {} as never, {} as never)
    const knowledge = {
      uploadSourceDocument: jest.fn(async () => ({ knowledgebaseId: reference.knowledgebaseId, document: { id: reference.knowledgeDocumentId }, processingStarted: true })),
      moveDocumentToScope: jest.fn(async () => ({ knowledgebaseId: reference.knowledgebaseId, document: { id: reference.knowledgeDocumentId } })),
      requireSourceDocumentReference: jest.fn(async () => reference)
    }
    const intake = new CaseDocumentIntakeService(knowledge as never, { getCaseSummary: async () => caseEntity } as never, registration)
    const input = { caseId: caseEntity.id, expectedRevision: 2, targetScope, sourceType: template.templateKey === 'technical_notice_bom_change' ? 'contract' as const : 'drawing' as const, changeSummary: 'Import automotive drawing', idempotencyKey: 'auto-drawing-upload', scope }
    const uploaded = await intake.uploadAndRegister({ ...input, processor: 'baidu-paddleocr-vl', transformerIntegration: 'auto-ocr', file: { originalname: reference.name, mimetype: 'application/pdf', size: 7, buffer: Buffer.from('drawing') } })
    expect(uploaded).toMatchObject({ documentId: reference.knowledgeDocumentId, processingStarted: true, receipt: { aggregateId: 'auto-source', revision: 3 } })
    expect(sourceRepository.save).toHaveBeenCalledWith(expect.objectContaining({ ...scope, caseId: caseEntity.id, sourceType: input.sourceType, knowledgeDocumentId: reference.knowledgeDocumentId }))
    expect(knowledge.uploadSourceDocument).toHaveBeenCalledWith(expect.objectContaining({ targetScope, processor: 'baidu-paddleocr-vl', transformerIntegration: 'auto-ocr' }))
    const moved = await intake.moveAndRegister({ ...input, expectedRevision: 3, documentId: reference.knowledgeDocumentId, idempotencyKey: 'auto-drawing-move' })
    expect(moved.receipt).toMatchObject({ aggregateId: 'auto-source', revision: 4 })
    expect(eventRepository.save).toHaveBeenCalledTimes(2)
  })
})
