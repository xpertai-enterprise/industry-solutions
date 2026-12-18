jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
jest.mock('../../document-bom/runtime/document-flow-read', () => ({ loadDocumentFlowArtifacts: jest.fn(async () => []) }))
import { DataSource } from 'typeorm'
import { LifecycleQueryService } from './lifecycle-query.service'
import { FlowCaseProjectionService } from '../flow/flow-case-projection.service'
import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import { CaseMasterDataContextEntity, CaseFeatureSnapshotEntity, LifecycleSourceDocumentEntity, MaterialCreationRequestEntity } from '../../infrastructure/entities'
import { DocumentBomCaseEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity } from '../../document-bom/runtime/document-bom.entities'
import { loadDocumentFlowArtifacts } from '../../document-bom/runtime/document-flow-read'

it.each(['contract', 'sales_order'])('projects confirmed %s status without full source snapshots or legacy master-data reads', async kind => {
  const db = new DataSource({ type: 'postgres', driver: {} }), scope = { tenantId: 'tenant', organizationId: 'org' }
  const service = new LifecycleQueryService(db, new FlowCaseProjectionService(new FlowTemplateRegistry()), {} as never)
  jest.spyOn(service, 'getCaseSummary').mockResolvedValue({ id: 'case', caseNo: 'AUTO-001', title: '汽车电机', caseType: 'bom',
    stage: 'inquiry_draft', revision: 1, flowTemplateKey: kind === 'contract' ? 'contract_document_to_bom' : 'sales_order_to_bom',
    flowTemplateVersion: 2, counts: { sourceCount: 1, requirementCount: 0, bomLineCount: 0, openMaterialRequestCount: 0 }, references: {}, blockers: [] } as never)
  jest.spyOn(db.getRepository(DocumentBomCaseEntity), 'findOne').mockResolvedValue(Object.assign(new DocumentBomCaseEntity(), { caseId: 'case', kind, productsConfirmed: true }))
  const products = [Object.assign(new LifecycleCaseProductEntity(), { id: 'product', lineNo: '1', input: {}, artifacts: {}, phase: 'identified', extractionComplete: false, blockers: [] })]
  const findProducts = jest.spyOn(db.getRepository(LifecycleCaseProductEntity), 'find').mockResolvedValue(products)
  jest.spyOn(db.getRepository(LifecycleSourceDocumentEntity), 'find').mockResolvedValue([{ id: 'source', status: 'recognized' }] as never)
  jest.spyOn(db.getRepository(MaterialCreationRequestEntity), 'find').mockResolvedValue([])
  const snapshots = jest.spyOn(db.getRepository(DocumentBomSourceSnapshotEntity), 'find')
  const masterData = jest.spyOn(db.getRepository(CaseMasterDataContextEntity), 'findOne')
  const features = jest.spyOn(db.getRepository(CaseFeatureSnapshotEntity), 'findOne')
  const result = await service.getCaseOverview('case', scope)
  expect(result?.documentBom?.nodes['document-products'].status).toBe('completed')
  expect(result?.flow.templateVersion).toBe(2)
  expect(loadDocumentFlowArtifacts).toHaveBeenCalledWith(db.manager, scope, 'case', products)
  expect(findProducts.mock.calls[0][0]?.select).not.toContain('observations')
  expect(snapshots).not.toHaveBeenCalled()
  expect(masterData).not.toHaveBeenCalled()
  expect(features).not.toHaveBeenCalled()
})
