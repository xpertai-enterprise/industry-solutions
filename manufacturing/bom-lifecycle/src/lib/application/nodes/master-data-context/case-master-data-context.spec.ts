jest.mock('@xpert-ai/plugin-sdk', () => ({
  PLUGIN_CONFIG_RESOLVER_TOKEN: 'XPERT_PLUGIN_CONFIG_RESOLVER',
  RequestContext: { currentTenantId: () => undefined, getOrganizationId: () => undefined },
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { CaseMasterDataContextEntity } from '../../../infrastructure/entities/case-configuration.entities'
import { contextVersionBundle, contextView } from './case-master-data-context.service'

function contextFixture(ontology: Partial<Pick<CaseMasterDataContextEntity,
  'ontologyDefinitionId' | 'ontologyResourceId' | 'ontologySemanticVersion' | 'ontologyRevision' | 'ontologyContentHash'
>>): CaseMasterDataContextEntity {
  const entity = new CaseMasterDataContextEntity()
  entity.id = '11111111-1111-4111-8111-111111111111'
  entity.caseId = '22222222-2222-4222-8222-222222222222'
  entity.revision = 1
  entity.selectionMode = 'explicit_version'
  entity.productFamily = 'AUTO_MOTOR'
  entity.superBomFamilyId = '33333333-3333-4333-8333-333333333333'
  entity.superBomFamilyCode = 'AUTO_MOTOR'
  entity.superBomFamilyName = '汽车电机'
  entity.superBomVersionId = '44444444-4444-4444-8444-444444444444'
  entity.superBomVersion = 'v1'
  entity.superBomRevision = 2
  entity.superBomContentHash = 'super-bom-hash'
  entity.frozenAt = new Date('2026-09-17T00:00:00.000Z')
  Object.assign(entity, ontology)
  return entity
}

describe('frozen Case master data context projection', () => {
  it('omits the ontology block and version keys for contexts frozen without ontology', () => {
    const entity = contextFixture({})
    expect(contextView(entity).ontology).toBeUndefined()
    expect(contextVersionBundle(entity)).toEqual({
      masterDataContextRevision: 1,
      superBomVersion: 'v1',
      superBomContentHash: 'super-bom-hash'
    })
  })

  it('keeps the ontology block for legacy contexts frozen with ontology', () => {
    const entity = contextFixture({
      ontologyDefinitionId: '55555555-5555-4555-8555-555555555555',
      ontologyResourceId: 'bom-quick-quotation-ontology',
      ontologySemanticVersion: '1.2.0',
      ontologyRevision: 3,
      ontologyContentHash: 'ontology-hash'
    })
    expect(contextView(entity).ontology).toEqual({
      definitionId: '55555555-5555-4555-8555-555555555555',
      resourceId: 'bom-quick-quotation-ontology',
      semanticVersion: '1.2.0',
      revision: 3,
      contentHash: 'ontology-hash'
    })
    expect(contextVersionBundle(entity)).toMatchObject({
      ontologyRevision: '1.2.0',
      ontologyContentHash: 'ontology-hash'
    })
  })
})
