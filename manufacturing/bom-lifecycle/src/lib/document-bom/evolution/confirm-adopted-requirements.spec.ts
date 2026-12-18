jest.mock('@xpert-ai/plugin-sdk', () => ({ XPERT_RUNTIME_CAPABILITIES_TOKEN: 'capabilities', EvolutionChangeRuntimeCapability: class EvolutionChangeRuntimeCapability {}, createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { DataSource } from 'typeorm'
import { confirmAdoptedRequirements } from './feature-gap.service'
import { ProductRequirementGapEntity } from './entities'
import { LifecycleCaseProductEntity } from '../runtime/document-bom.entities'
import type { DocumentTransaction } from '../runtime/document-bom.store'

function openClarification(): DocumentTransaction {
  const dataSource = new DataSource({ type: 'postgres', driver: {} })
  const product = Object.assign(new LifecycleCaseProductEntity(), { id: 'product', caseId: 'case', artifacts: { context: 'context' }, observations: [], changeIntents: [], input: { sourceReferences: [] } })
  const gap = Object.assign(new ProductRequirementGapEntity(), { id: 'gap', caseId: 'case', productLineId: 'product', status: 'open', input: { category: 'clarification', label: 'Quality Standards', engineeringImpact: true, value: null, evidence: [] } })
  jest.spyOn(dataSource.getRepository(ProductRequirementGapEntity), 'find').mockResolvedValue([gap])
  return { manager: dataSource.manager, product, actor: { scope: { tenantId: 'tenant', organizationId: 'org', userId: 'user' }, agentKey: 'Agent_BomEngineer', features: [], surface: 'view' }, caseEntity: { id: 'case' }, documentCase: { productsConfirmed: true } } as DocumentTransaction
}

it('confirms features while an open clarification remains on the requirements list', async () => {
  await expect(confirmAdoptedRequirements(openClarification())).resolves.toBeUndefined()
})
