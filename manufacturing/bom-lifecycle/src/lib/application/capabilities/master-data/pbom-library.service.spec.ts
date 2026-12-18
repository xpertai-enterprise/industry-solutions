import { superBomFixture } from '../../../../../scripts/super-bom-import/model-fixture'
import * as XLSX from 'xlsx'

jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import {
  PbomFeatureValueEntity,
  PbomImportRunEntity,
  PbomNodeEntity,
  PbomRootEntity,
  SuperBomFamilyEntity,
  SuperBomVersionEntity
} from '../../../infrastructure/entities'
import { PbomLibraryService } from './pbom-library.service'
import { PbomWorkbookService } from './pbom-workbook.service'

describe('PbomLibraryService workbook contract', () => {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }

  it('normalizes legacy root facts with the selected Super BOM and reports missing match features', async () => {
    const version = {
      id: 'super-version-1',
      status: 'published',
      model: superBomFixture({
        requirementCategories: [{ code: 'product_configuration', name: '产品与配置', position: 100 }],
        features: [
          feature('platform', '平台', 'enum', true, [{ code: 's51', label: 'S51', value: 'S51' }]),
          feature('machine_type', '整机类型', 'enum', true, [{ code: 'indoor', label: '内机', value: 'indoor' }]),
          feature('lead_wire_count', '引线数量', 'number', false),
          feature('rated_voltage', '额定电压', 'number', true)
        ],
        featureBindings: [],
        nodes: [],
        rules: []
      })
    }
    const manager = {
      getRepository: jest.fn((entity: Function) => entity === SuperBomVersionEntity
        ? { findOne: jest.fn(async () => version) }
        : entity === PbomRootEntity
          ? { findOne: jest.fn(async () => null) }
          : { findOne: jest.fn(async () => null) })
    }
    const service = new PbomLibraryService(
      { manager } as never,
      new PbomWorkbookService(),
      {} as never
    )

    const result = await service.previewWorkbook(scope, workbookFile([
      ['结构级别', '编号', '名称', '备注'],
      [0, 'PBOM-S51-IN-001', 'S51 内机', 'platform=s51；machine_type=内机；lead_wire_count=3']
    ]), 'super-version-1')

    expect(result.features).toEqual([
      expect.objectContaining({ featureKey: 'platform', featureName: '平台', normalizedValue: 'S51' }),
      expect.objectContaining({ featureKey: 'machine_type', featureName: '整机类型', normalizedValue: 'indoor' }),
      expect.objectContaining({ featureKey: 'lead_wire_count', featureName: '引线数量', normalizedValue: 3 })
    ])
    expect(result.featureCoverage).toMatchObject({
      providedCount: 3,
      requiredForMatchCount: 3,
      completeForMatch: false,
      missingRequiredFeatures: [{ key: 'rated_voltage', name: '额定电压' }]
    })
    expect(result.canCommit).toBe(true)
    expect(result.validationIssues).toContainEqual(expect.objectContaining({ code: 'pbom_required_features_missing', severity: 'warning' }))
  })

  it('previews a same-family Super BOM version change and blocks incompatible Feature keys', async () => {
    const fixture = rebindFixture({ targetFeatureKey: 'rated_voltage' })
    const service = new PbomLibraryService({ manager: fixture.manager } as never, new PbomWorkbookService(), {} as never)

    const result = await service.previewSuperBomRebind(scope, fixture.source.id, fixture.targetVersion.id)

    expect(result).toMatchObject({
      canCommit: false,
      disposition: 'create_new_revision',
      current: { versionId: fixture.source.superBomVersionId, pbomRevision: 2 },
      target: { versionId: fixture.targetVersion.id, version: '2.0.0' },
      outcome: { revision: 3 }
    })
    expect(result.validationIssues).toContainEqual(expect.objectContaining({
      code: 'pbom_feature_not_defined',
      severity: 'error'
    }))
  })

  it('creates a new immutable PBOM revision and deactivates the previous revision when rebinding', async () => {
    const fixture = rebindFixture({ targetFeatureKey: 'platform' })
    const dataSource = {
      manager: fixture.manager,
      transaction: jest.fn(async (work: (manager: typeof fixture.manager) => Promise<unknown>) => work(fixture.manager))
    }
    const service = new PbomLibraryService(dataSource as never, new PbomWorkbookService(), {} as never)

    const result = await service.rebindSuperBomVersion(scope, fixture.source.id, fixture.targetVersion.id, 2)

    expect(result).toMatchObject({
      status: 'succeeded',
      root: { id: 'pbom-root-new', revision: 3, superBomVersionId: fixture.targetVersion.id, superBomVersion: '2.0.0', status: 'active' },
      previousRoot: { id: fixture.source.id, status: 'inactive' },
      rebind: { disposition: 'create_new_revision' }
    })
    expect(fixture.source.status).toBe('inactive')
    expect(fixture.savedRoots).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'pbom-root-new', superBomVersionId: fixture.targetVersion.id }),
      expect.objectContaining({ id: fixture.source.id, status: 'inactive' })
    ]))
  })
})

function rebindFixture({ targetFeatureKey }: { targetFeatureKey: string }) {
  const source = {
    id: 'pbom-root-current', tenantId: 'tenant-1', organizationId: 'org-1', scopeKey: 'tenant-1:org-1',
    rootExternalKey: 'AUTO-MOTOR-ROOT-001:1.0', itemNumber: 'AUTO-MOTOR-ROOT-001', name: '汽车驱动电机总成',
    description: '标准生产修订', version: '1.0', revision: 2, productFamily: 'MOTOR_01', status: 'active',
    sourceType: 'upload', sourceSystem: 'workbook', sourceRevision: 'source-r1',
    superBomFamilyId: 'super-family-1', superBomVersionId: 'super-version-1', superBomVersion: '1.0.0',
    superBomContentHash: 'super-content-v1', sourceFileName: 'auto-motor-pbom.xlsx', sourceFileHash: 'source-file-hash',
    worksheetName: '标准PBOM', importBatchId: 'batch-1', nodeCount: 1, featureCount: 1, contentHash: 'pbom-content-v1',
    importedAt: new Date('2026-08-01T00:00:00.000Z'), createdAt: new Date('2026-08-01T00:00:00.000Z'), updatedAt: new Date('2026-08-01T00:00:00.000Z')
  }
  const targetVersion = {
    id: 'super-version-2', familyId: 'super-family-1', status: 'published', version: '2.0.0', revision: 1,
    contentHash: 'super-content-v2',
    model: superBomFixture({
      requirementCategories: [{ code: 'product_configuration', name: '产品与配置', position: 100 }],
      features: [feature(targetFeatureKey, targetFeatureKey === 'platform' ? '平台' : '额定电压', 'string', true)],
      featureBindings: [], nodes: [], rules: []
    })
  }
  const family = { id: 'super-family-1', code: 'MOTOR_01', name: '汽车驱动电机', status: 'active' }
  const nodes = [{
    id: 'node-1', rootId: source.id, nodeKey: 'root', level: 0, sortIndex: 0, itemNumber: source.itemNumber,
    name: source.name, quantity: 1, unit: 'EA', version: '1.0', attributes: {}
  }]
  const features = [{
    id: 'feature-1', rootId: source.id, featureKey: 'platform', featureName: '平台', normalizedValue: 'EV-A', valueSource: 'upload:feature_sheet'
  }]
  const savedRoots: Array<Record<string, unknown>> = []
  const rootRepository = {
    findOne: jest.fn(async () => source),
    find: jest.fn(async () => [source]),
    create: jest.fn((value: Record<string, unknown>) => value),
    save: jest.fn(async (value: Record<string, unknown>) => {
      if (!value['id']) Object.assign(value, { id: 'pbom-root-new', createdAt: new Date(), updatedAt: new Date() })
      savedRoots.push({ ...value })
      return value
    })
  }
  const passthroughRepository = { findBy: jest.fn(async () => []), update: jest.fn(async () => ({})), create: jest.fn((value: Record<string, unknown>) => value), save: jest.fn(async (value: unknown) => value) }
  const manager = {
    getRepository: jest.fn((entity: Function) => {
      if (entity === PbomRootEntity) return rootRepository
      if (entity === SuperBomVersionEntity) return { findOne: jest.fn(async () => targetVersion) }
      if (entity === SuperBomFamilyEntity) return { findOne: jest.fn(async () => family) }
      if (entity === PbomNodeEntity) return { ...passthroughRepository, find: jest.fn(async () => nodes) }
      if (entity === PbomFeatureValueEntity) return { ...passthroughRepository, findBy: jest.fn(async () => features), find: jest.fn(async () => features) }
      if (entity === PbomImportRunEntity) return { ...passthroughRepository, save: jest.fn(async (value: Record<string, unknown>) => ({ id: 'run-1', ...value })) }
      return passthroughRepository
    })
  }
  return { source, targetVersion, manager, savedRoots }
}

function feature(
  key: string,
  name: string,
  valueType: 'string' | 'number' | 'boolean' | 'enum' | 'multi_enum',
  requiredForMatch: boolean,
  options: Array<Record<string, unknown>> = []
) {
  return {
    key,
    name,
    requirementCategoryCode: 'product_configuration',
    valueType,
    required: requiredForMatch,
    matchPolicy: { mode: 'exact', requiredForMatch, weight: 1, missingPolicy: requiredForMatch ? 'block' : 'warn' },
    position: 0,
    options
  }
}

function workbookFile(rows: unknown[][]) {
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), '标准PBOM')
  return {
    buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
    originalname: 'legacy-pbom.xlsx'
  }
}
