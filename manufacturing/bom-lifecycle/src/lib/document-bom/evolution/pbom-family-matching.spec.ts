import { getSuperBomFeatures } from '../../domain/super-bom-model'
import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DataSource } from 'typeorm'
import { PbomFeatureValueEntity, PbomRootEntity } from '../../infrastructure/entities'
import { parseSuperBomModel } from '../../domain/super-bom-model'
import { activeFamilyPbomWhere } from '../../application/core/pbom-family-scope'
import { rankDocumentCandidates } from '../runtime/engineering'
import { familyReferenceValues } from './pbom-compatibility'

const scope = { tenantId: 'tenant', organizationId: 'org' }
function root(id: string, overrides: Partial<PbomRootEntity> = {}) {
  return Object.assign(new PbomRootEntity(), { ...scope, id, itemNumber: `AUTO-MOTOR-${id}`, version: 'TEST-1',
    superBomFamilyId: 'auto-motor', superBomVersionId: 'model-old', status: 'active', contentHash: 'original' }, overrides)
}
function setup() {
  const manager = new DataSource({ type: 'postgres', driver: {} }).manager
  const rows = [root('old'), root('new', { superBomVersionId: 'model-new' }), root('other-family', { superBomFamilyId: 'other' }),
    root('inactive', { status: 'inactive' }), root('other-org', { organizationId: 'other' })]
  const findRoots = jest.spyOn(manager.getRepository(PbomRootEntity), 'find').mockImplementation(async options =>
    rows.filter(row => Object.entries(options?.where ?? {}).every(([key, value]) => Reflect.get(row, key) === value)))
  const values = [Object.assign(new PbomFeatureValueEntity(), { rootId: 'old', featureKey: 'power', featureName: 'Power', normalizedValue: 150, unit: 'kW' })]
  const findValues = jest.spyOn(manager.getRepository(PbomFeatureValueEntity), 'find').mockResolvedValue(values)
  return { manager, rows, findRoots, findValues }
}

it('recalls old and new model versions in the same family without compatibility records or writes', async () => {
  const { manager, rows, findRoots, findValues } = setup()
  const before = JSON.stringify(rows)
  const result = await familyReferenceValues(manager, scope, { familyId: 'auto-motor' })
  expect(result.roots.map(row => row.id)).toEqual(['old', 'new'])
  expect(findRoots.mock.calls[0][0]?.where).toEqual({ ...scope, status: 'active', superBomFamilyId: 'auto-motor' })
  expect(findValues).toHaveBeenCalledTimes(1)
  expect(JSON.stringify(rows)).toBe(before)
})

it('still enforces an explicitly requested standard BOM identity and revision', async () => {
  const { manager } = setup()
  const available = await familyReferenceValues(manager, scope, { familyId: 'auto-motor' }, { itemNumber: 'AUTO-MOTOR-old', version: 'TEST-1' })
  expect(available.roots.map(row => row.id)).toEqual(['old'])
  const absent = await familyReferenceValues(manager, scope, { familyId: 'auto-motor' }, { itemNumber: 'AUTO-MOTOR-old', version: 'TEST-2' })
  expect(absent.roots).toEqual([])
})

it('never expands an absent model family to all library data', () => {
  expect(() => activeFamilyPbomWhere(scope, '')).toThrow('Bind a Super BOM')
})

it('keeps an old PBOM eligible after an optional feature addition, but preserves required-value and unit checks', async () => {
  const { manager } = setup()
  const reference = await familyReferenceValues(manager, scope, { familyId: 'auto-motor' })
  const model = parseSuperBomModel(superBomFixture({ sourceEvidence: [], requirementCategories: [{ code: 'auto', name: 'Automotive' }], features: [
    {revision: 1, categoryKey: 'auto', purposes: ['display'], definitionRef: 'power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'power', name: 'Power', valueType: 'number', unit: 'kW', requirementCategoryCode: 'auto', required: true, matchPolicy: { requiredForMatch: true } },
    {revision: 1, categoryKey: 'auto', purposes: ['display'], definitionRef: 'paint', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',  key: 'paint', name: 'Paint', valueType: 'string', requirementCategoryCode: 'auto', matchPolicy: { requiredForMatch: false, missingPolicy: 'warn' } }
  ], nodes: [], rules: [], featureBindings: [] }))
  const observations = [{ featureKey: 'power', value: 150, unit: 'kW', confidence: 1, evidence: [] },
    { featureKey: 'paint', value: 'AUTO-BLUE', confidence: 1, evidence: [] }]
  const rank = () => rankDocumentCandidates(model, observations, [reference.roots[0]], reference.values)[0]
  expect(rank().eligible).toBe(true)
  model.featureAssignments[1].matchPolicy.requiredForMatch = true
  expect(rank().eligible).toBe(false)
  model.featureAssignments[1].matchPolicy.requiredForMatch = false
  observations[0].value = 180
  expect(rank().eligible).toBe(false)
  observations[0].value = 150
  observations[0].unit = 'W'
  expect(rank()).toMatchObject({ eligible: false, reason: 'partial_reference_match' })
  expect(rank().comparisons.find(row => row.featureKey === 'power')?.status).toBe('unit_mismatch')
})
