jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { SuperBomManifestService } from './super-bom-manifest.service'

describe('SuperBomManifestService YAML adapter', () => {
  const service = new SuperBomManifestService({} as never)
  const valid = `schemaVersion: 2
family:
  code: MOTOR_PLATFORM
  name: 通用电机平台
version: 1.0.0
model:
  sourceEvidence: []
  requirementCategories: []
  schemaVersion: 2
  objectClasses: []
  componentRoles: []
  featureDefinitions: []
  featureAssignments: []
  importDatasetRefs: []
  featureBindings: []
  nodes: []
  rules: []
`

  it('converts a schemaVersion 2 manifest into the canonical model', () => {
    expect(service.parse(valid)).toMatchObject({ schemaVersion: 2, family: { code: 'MOTOR_PLATFORM' }, model: { sourceEvidence: [] } })
  })

  it('creates only the manifest-specified version rather than an extra automatic first draft', async () => {
    const bom = {
      listLibrary: jest.fn(async () => []),
      createFamily: jest.fn(async () => ({ id: 'family' })),
      createDraft: jest.fn(async () => ({ version: { id: 'draft', revision: 1 } })),
      saveModel: jest.fn(), getVersionSummary: jest.fn()
    }
    await new SuperBomManifestService(bom as never).apply({}, { mode: 'create', manifestYaml: valid, changeSummary: 'Import' })
    expect(bom.createFamily).toHaveBeenCalledWith({}, { code: 'MOTOR_PLATFORM', name: '通用电机平台' }, { initialDraft: false })
    expect(bom.createDraft).toHaveBeenCalledTimes(1)
    expect(bom.createDraft).toHaveBeenCalledWith({}, expect.objectContaining({ familyId: 'family', version: '1.0.0' }))
  })

  it('rejects aliases, merge keys, invalid schema versions and oversized manifests', () => {
    expect(() => service.parse(valid.replace('sourceEvidence: []', 'sourceEvidence: &items []\n  requirementCategories: *items').replace('  requirementCategories: []\n', ''))).toThrow('别名或锚点')
    expect(() => service.parse(valid.replace('model:', 'model:\n  <<: {}'))).toThrow('合并键')
    expect(() => service.parse(valid.replace('schemaVersion: 2', 'schemaVersion: "2"'))).toThrow('Schema 校验失败')
    expect(() => service.parse(`schemaVersion: 2\n# ${'x'.repeat(512 * 1024)}`)).toThrow('不能超过')
  })

  it('returns line and column diagnostics for malformed YAML', () => {
    expect(() => service.parse('schemaVersion: 2\nmodel: [')).toThrow(/第 \d+ 行第 \d+ 列/)
  })
})
