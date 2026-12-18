import { featureChangeCandidateSchema, featureGapSchema } from './contracts'
import { FEATURE_NAMING_RULES, repairGeneratedFeatureName } from './feature-candidate-naming'

function fixture(name = 'paint_color') {
  const proposal = featureGapSchema.parse({ category: 'new_feature', label: '汽车电机涂装颜色：蓝色', value: '蓝色',
    explanation: '汽车电机需要保存涂装颜色', evidence: [{ sourceId: '11111111-1111-4111-8111-111111111111',
      sourceRevision: 'R1', chunkId: 'auto-paint', quote: '汽车电机涂装颜色：蓝色' }] })
  const candidate = featureChangeCandidateSchema.parse({ kind: 'new_feature', feature: {
    key: 'paint_color', name, revision: 1, definitionRef: 'paint_color', definitionRevision: 1,
    categoryKey: 'automotive', requirementCategoryCode: 'automotive', purposes: ['display'], valueType: 'string',
    ownerKind: 'root', ownerRef: 'root'
  }, bindings: [{ featureKey: 'paint_color', sourceKind: 'document_attribute', sourceAttributeCode: '汽车电机涂装颜色' }] })
  return { candidate, proposal }
}

it.each(['paint_color', '蓝色'])('repairs %s using frozen evidence and preserves all non-name fields', async name => {
  const { candidate, proposal } = fixture(name), before = JSON.stringify({ candidate, proposal })
  const repair = jest.fn(async () => ({ name: '汽车电机涂装颜色' }))
  const result = await repairGeneratedFeatureName(candidate, proposal, repair)
  expect(repair).toHaveBeenCalledTimes(1)
  expect(repair).toHaveBeenCalledWith(expect.objectContaining({ featureKey: 'paint_color', currentName: name, proposal }))
  expect(result.kind).toBe('new_feature')
  if (result.kind !== 'new_feature' || candidate.kind !== 'new_feature') throw new Error('Expected an automotive feature')
  expect(result).toEqual({ ...candidate, feature: { ...candidate.feature, name: '汽车电机涂装颜色' } })
  expect(JSON.stringify({ candidate, proposal })).toBe(before)
})

it.each(['汽车电机涂装颜色', 'Motor paint color', 'IP 防护等级', 'ABS'])('keeps readable names and standard abbreviations without another model call: %s', async name => {
  const { candidate, proposal } = fixture(name)
  const repair = jest.fn(async () => ({ name: 'unused' }))
  expect(await repairGeneratedFeatureName(candidate, proposal, repair)).toBe(candidate)
  expect(repair).not.toHaveBeenCalled()
})

it('does not translate enum values or modify existing feature names', async () => {
  const { proposal } = fixture()
  const candidate = featureChangeCandidateSchema.parse({ kind: 'enum_extension', featureKey: 'protection',
    options: [{ value: 'IP67', label: 'IP67' }], bindings: [] })
  const repair = jest.fn(async () => ({ name: 'unused' }))
  expect(await repairGeneratedFeatureName(candidate, proposal, repair)).toBe(candidate)
  expect(repair).not.toHaveBeenCalled()
})

it('does not loop or accept the same invalid name when the one repair fails', async () => {
  const { candidate, proposal } = fixture()
  const repair = jest.fn(async () => ({ name: 'paint_color' }))
  await expect(repairGeneratedFeatureName(candidate, proposal, repair)).rejects.toMatchObject({ code: 'feature_display_name_invalid' })
  expect(repair).toHaveBeenCalledTimes(1)
})

it('rejects attempts to smuggle a changed key through display-name repair', async () => {
  const { candidate, proposal } = fixture()
  await expect(repairGeneratedFeatureName(candidate, proposal, async () => ({ name: '汽车电机涂装颜色', key: 'changed_key' }))).rejects.toThrow()
})

it('grounds the naming language in the proposal and distinguishes names, identifiers and values', () => {
  expect(FEATURE_NAMING_RULES).toContain('language of the proposal label')
  expect(FEATURE_NAMING_RULES).toContain('Chinese requirements must have Chinese business names')
  expect(FEATURE_NAMING_RULES).toContain('English requirements keep English names')
  expect(FEATURE_NAMING_RULES).toContain('not a global default')
})
