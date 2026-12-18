jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { loadPbomOverview } from './pbom-overview'
import { PbomRootEntity, PbomFeatureValueEntity, PbomNodeEntity, PbomNodeFeatureEntity, SuperBomVersionEntity } from '../../../infrastructure/entities'
import { superBomFixture } from '../../../../../scripts/super-bom-import/model-fixture'

describe('PBOM overview data access', () => {
  it('counts owned component values once, ignores reference edges and keeps unclassified objects unassessed', async () => {
    const model = superBomFixture({ nodes: [], rules: [], requirementCategories: [{ code: 'geometry', name: '汽车参数' }],
      objectClasses: [{ key: 'bearing', revision: 1, name: '汽车轴承', featureDefinitionRefs: [] }],
      features: [{ key: 'power', name: '总成功率', valueType: 'number', ownerKind: 'root', ownerRef: 'root', requirementCategoryCode: 'geometry' },
        { key: 'bore', name: '轴承内径', valueType: 'number', ownerKind: 'object_class', ownerRef: 'bearing', requirementCategoryCode: 'geometry' }],
      featureUsages: [{ key: 'ref-power', sourceAssignmentRef: 'power', targetOwnerKind: 'object_class', targetOwnerRef: 'bearing', purposes: ['selection'] }] })
    const data = new Map<object, object[]>([
      [PbomRootEntity, [{ id: 'r1', name: '汽车总成', itemNumber: 'AUTO-001', productFamily: '汽车', sourceSystem: 'ERP', status: 'active', superBomVersionId: 'v1' }]],
      [SuperBomVersionEntity, [{ id: 'v1', model }]],
      [PbomNodeEntity, [{ rootId: 'r1', nodeKey: 'F', level: 1, attributes: { objectClassRef: 'bearing' } }, { rootId: 'r1', nodeKey: 'U', level: 1, attributes: {} }]],
      [PbomFeatureValueEntity, [{ rootId: 'r1', featureKey: 'power', normalizedValue: 150, valueSource: 'imported' }]],
      [PbomNodeFeatureEntity, [{ rootId: 'r1', nodeKey: 'F', featureKey: 'bore', normalizedValue: 40, valueSource: 'agent:reviewed' }]],
    ])
    const builder = { innerJoin: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), groupBy: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => []) }
    const manager = { getRepository: (entity: object) => ({ find: async () => data.get(entity) ?? [], createQueryBuilder: () => builder }) }
    const result = await loadPbomOverview(manager as never, { tenantId: 'tenant', organizationId: 'org' }, {})
    expect(result.summary).toMatchObject({ expected: 2, imported: 1, agent: 1, missing: 0, unassessed: 1 })
  })
  it('scopes roots, values and linked versions to the same tenant and organization', async () => {
    const roots = jest.fn(async () => [{ id: 'r1', name: '汽车电机', itemNumber: 'AUTO-MOTOR-001', productFamily: '汽车', sourceSystem: 'ERP', status: 'active', superBomVersionId: 'v1', rootExternalKey: 'AUTO-MOTOR-001' }])
    const values = jest.fn(async () => [])
    const versions = jest.fn(async () => [{ id: 'v1', model: {} }])
    const builder = { innerJoin: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), addSelect: jest.fn().mockReturnThis(), groupBy: jest.fn().mockReturnThis(), getRawMany: jest.fn(async () => []) }
    const manager = { getRepository: (entity: object) => ({ createQueryBuilder: () => builder, find: entity === PbomRootEntity ? roots : entity === PbomFeatureValueEntity ? values : entity === SuperBomVersionEntity ? versions : jest.fn(async () => []) }) }
    const result = await loadPbomOverview(manager as never, { tenantId: 'tenant-1', organizationId: 'org-1' }, {})
    for (const find of [roots, values, versions]) expect(find).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1' }) }))
    expect(roots).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: 'active' }) }))
    expect(result.summary).toMatchObject({ roots: 1, unassessed: 1, expected: 0 })
  })
})
