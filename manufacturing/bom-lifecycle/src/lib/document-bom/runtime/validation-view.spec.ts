jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
jest.mock('../../application/core/master-data-access', () => ({ canManageMasterData: () => false }))
import { DocumentQueryService } from './document-query.service'
import type { DocumentBomStore } from './document-bom.store'
import type { DocumentActor } from './contracts'
import { DocumentBomArtifactEntity, LifecycleCaseProductEntity } from './document-bom.entities'
import type { FeatureEvolutionQueryService } from '../evolution/feature-evolution-query.service'
import type { ConflictExperienceService } from '../conflicts/conflict-experience.service'

const productId = 'product-1'
const actor: DocumentActor = { scope: { tenantId: 'tenant', organizationId: 'organization', userId: 'user' }, agentKey: 'Agent_InquiryEngineer', surface: 'view', features: ['bom_lifecycle.workbench'] }
function fixture(phase = 'bom_draft', issues = ['reference_feature_unknown:voltage', 'bom_unit_unresolved:change:component:bearing']) {
  const product = { id: productId, caseId: 'case-1', lineNo: '1', revision: 3, phase, input: { lineNo: '1', name: '汽车驱动电机', model: 'AUTO-MOTOR-001', orderQuantity: 1, unit: 'EA', sourceReferences: [{ sourceId: '11111111-1111-4111-8111-111111111111', sourceRevision: 'R1', chunkId: 'motor-row', quote: '汽车驱动电机' }] }, artifacts: { validation: 'validation-current' }, observations: [], changeIntents: [], blockers: ['unrelated-current-blocker'], extractionComplete: false }
  const artifacts = [
    { id: 'validation-old', productLineId: productId, kind: 'validation', payload: { issues: ['old-validation-issue'] }, revision: 1, createdAt: new Date('2026-01-01') },
    { id: 'validation-current', productLineId: productId, kind: 'validation', payload: { issues }, revision: 2, createdAt: new Date('2026-01-02') },
    { id: 'validation-other', productLineId: 'product-2', kind: 'validation', payload: { issues: ['another-product-issue'] }, revision: 3, createdAt: new Date('2026-01-03') }
  ]
  const manager = { getRepository: (entity: unknown) => ({ find: async () => entity === LifecycleCaseProductEntity ? [product] : entity === DocumentBomArtifactEntity ? artifacts : [], findOneBy: async () => null }) }
  const store = { dataSource: { manager }, requireCase: async () => ({ caseEntity: { id: 'case-1', flowTemplateKey: 'contract_document_to_bom', flowTemplateVersion: 1, caseNo: 'CASE-001', title: '汽车驱动电机合同', revision: 3 }, documentCase: { kind: 'contract', revision: 3, productsConfirmed: true } }) } as unknown as DocumentBomStore
  const evolution = { get: async () => ({ gaps: [], requests: [], adoptions: [] }) } as unknown as FeatureEvolutionQueryService
  const query = new DocumentQueryService(store, evolution, {} as ConflictExperienceService)
  jest.spyOn(query, 'catalog').mockResolvedValue([])
  return { query, product, issues }
}

it('returns the exact current validation reasons rather than historical or unrelated blockers', async () => {
  const { query, issues } = fixture()
  const { item } = await query.get(actor, 'contract', 'case-1')
  expect(item.products[0].checks).toEqual([{ key: 'structure', label: expect.any(Object), passed: false, issues }])
})

it.each(['validated', 'locked'])('keeps %s validation successful with no failure reasons', async phase => {
  const { query } = fixture(phase, [])
  expect((await query.get(actor, 'contract', 'case-1')).item.products[0].checks[0]).toMatchObject({ passed: true, issues: [] })
})

it('does not show an old validation after its product pointer has been cleared', async () => {
  const { query, product } = fixture()
  delete (product.artifacts as { validation?: string }).validation
  expect((await query.get(actor, 'contract', 'case-1')).item.products[0].checks).toEqual([])
})
