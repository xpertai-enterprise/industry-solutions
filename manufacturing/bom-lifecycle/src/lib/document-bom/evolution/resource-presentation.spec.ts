import { evidenceDrivenStrategy } from '@xpert-ai/contracts'
jest.mock('@xpert-ai/plugin-sdk', () => ({
  EvolutionTargetProviderStrategy: () => () => undefined,
  EvolutionRuntimeCapability: { id: 'platform.agent-evolution' }, createRuntimeCapability: (id: string) => Object.freeze({ id }), pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}`, XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities' }))
import type { EvolutionChangeOperation } from '@xpert-ai/contracts'
import type { SuperBomService } from '../../application/capabilities/master-data/super-bom.service'
import { SuperBomFamilyEntity } from '../../infrastructure/entities'
import type { DocumentBomStore } from '../runtime/document-bom.store'
import { LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import { FeatureChangeRequestEntity, ProductModelAdoptionEntity, ProductRequirementGapEntity } from './entities'
import { SuperBomFeatureEvolutionProvider } from './super-bom-feature.provider'

const operation: EvolutionChangeOperation = {
  context: { tenantId: 'tenant', organizationId: 'org', targetId: 'bom.super_bom_features', scope: { type: 'organization', key: 'org' }, correlationId: 'RSC', actor: { actorId: 'reader', actorType: 'system' } },
  change: { contractVersion: 3, strategy: {riskLevel: "R1", definition:evidenceDrivenStrategy({version:'bom.features/2',evidenceKinds:['document'],requiredChecks:[]}),hash:'TEST',providerKey:'bom.super_bom_features',providerVersion:'0.9.0'},sourceKind:'business_evidence',learningEventIds:[],candidateInput:{},datasetSnapshotIds:{},stages:[], targetId: 'bom.super_bom_features', requestId: 'REQ', changeId: 'RSC',
    scope: { type: 'organization', key: 'org', dimensions: { productFamily: 'FAMILY' } }, baseline: { resourceId: 'BASE', version: '1', hash: 'HASH' },
    evidence: [], evidenceHash: 'EVIDENCE', status: 'published', jobId: 'JOB', createdBy: 'reviewer', createdAt: '2026-09-08', updatedAt: '2026-09-08' }
}
function setup() {
  const request = { familyId: 'FAMILY', baselineVersionId: 'BASE', caseId: 'CASE', productLineId: 'PRODUCT', id: 'REQ', candidate: { kind: 'new_feature', feature: { key: 'motor_color', name: 'Motor color' } } }
  const read = jest.fn(async (entity: unknown, where: { tenantId: string; organizationId: string }) => {
    expect(where.tenantId).toBe('tenant'); expect(where.organizationId).toBe('org')
    if (entity === FeatureChangeRequestEntity) return request
    if (entity === SuperBomFamilyEntity) return { name: 'Automotive motors', code: 'AUTO-TEST' }
    if (entity === LifecycleCaseProductEntity) return { input: { lineNo: '10', model: 'AUTO-MOTOR-001' } }
    throw new Error('unexpected read')
  })
  const manager = { getRepository: (entity: unknown) => ({
    findOneBy: async () => null,
    findOneByOrFail: (where: { tenantId: string; organizationId: string }) => read(entity, where),
    find: async ({ where }: { where: { requestId: string } }) => {
      expect(where.requestId).toBe('REQ')
      if (entity === ProductRequirementGapEntity) return [{ productLineId: 'PRODUCT' }, { productLineId: 'PRODUCT' }, { productLineId: 'OTHER' }]
      if (entity === ProductModelAdoptionEntity) return [{ productLineId: 'PRODUCT' }]
      throw new Error('unexpected list')
    }
  }) }
  const requireCase = jest.fn(async () => ({ caseEntity: { caseNo: 'CASE-001', xpertId: 'ORCHESTRATOR' }, documentCase: { kind: 'contract' } }))
  const store = { dataSource: { manager }, requireCase } as unknown as DocumentBomStore
  return { provider: new SuperBomFeatureEvolutionProvider(store, {} as SuperBomService), read, requireCase }
}
it('supplies read-only business labels, distinct adoption counts and source product navigation', async () => {
  const { provider } = setup()
  const before = structuredClone(operation.change)
  const presentation = await provider.describe(operation)
  expect(presentation).toMatchObject({ title: 'Motor color', resourceLabel: 'Automotive motors · AUTO-TEST', metrics: [{ key: 'bom.product-adoption', value: 1, total: 2 }],
    workbench: { xpertId: 'ORCHESTRATOR', selectionId: 'CASE', parameters: { productLineId: 'PRODUCT', tab: 'features' } } })
  expect(presentation.workbench?.viewKey).toBe('bom_lifecycle_document_bom_studio_provider__bom_lifecycle_contract_bom_studio')
  expect(presentation.historyWorkbench?.parameters).toEqual({ productLineId: 'PRODUCT', tab: 'history' })
  expect(operation.change).toEqual(before)
})
it('rejects a mismatched family before reading business context or adoption records', async () => {
  const { provider, requireCase } = setup()
  await expect(provider.describe({ ...operation, change: { ...operation.change, scope: { type: 'organization', key: 'org', dimensions: { productFamily: 'OTHER' } } } })).rejects.toThrow()
  expect(requireCase).not.toHaveBeenCalled()
})
