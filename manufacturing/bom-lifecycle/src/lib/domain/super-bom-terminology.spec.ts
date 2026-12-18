import { createTerminologyValueNormalizer, superBomTerminologySchema, terminologyProfile } from './super-bom-terminology'
import { emptySuperBomModel, superBomModelSchema } from './super-bom-model'
import { encodeSuperBomModelV3, decodeSuperBomModelV3 } from './super-bom-exchange'
import { buildRequirementExtractionContract } from './requirement-extraction'
const terminology = [{canonicalTerm: '汽车电动机', aliases: ['驱动电机', '牵引电机']}]
it('defaults old models to an empty glossary and roundtrips terms in full packages', () => {
  const old = emptySuperBomModel(); delete (old as Partial<typeof old>).terminology
  expect(superBomModelSchema.parse(old).terminology).toEqual([])
  const model = {...emptySuperBomModel(), terminology}
  expect(decodeSuperBomModelV3(encodeSuperBomModelV3(model)).terminology).toEqual(terminology)
})
it('rejects ambiguous aliases and duplicate canonical terms without guessing equivalence', () => {
  expect(() => superBomTerminologySchema.parse([...terminology, {canonicalTerm: '其他电机', aliases: ['驱动电机']}])).toThrow('terminology_ambiguous_term')
  expect(() => superBomTerminologySchema.parse([...terminology, terminology[0]])).toThrow()
  expect(() => superBomTerminologySchema.parse([{canonicalTerm: ' ', aliases: []}])).toThrow()
  expect(terminologyProfile(terminology).terminologyGuidance).toContain('Preserve the original source quote')
})

it('includes the bound glossary in the legacy extraction profile', () => {
 const contract = buildRequirementExtractionContract('AUTO', {masterDataContextId: 'context-1', selectionMode: 'explicit_version', productFamily: 'AUTO', superBomVersionId: 'version-1', superBomContentHash: 'hash', superBomModel: {...emptySuperBomModel(), terminology}, ontologyVersion: '1', ontologyContentHash: 'hash'})
 expect(contract.terminology).toEqual(terminology)
 expect(contract.terminologyGuidance).toContain('reference data')
})

it('normalizes only configured whole terms, including multi-selection values, without mutating inputs', () => {
  const normalize = createTerminologyValueNormalizer(terminology)
  for (const value of ['汽车电动机', '驱动电机', '牵引电机', ' 驱动电机 ']) expect(normalize(value)).toBe('汽车电动机')
  expect(normalize('驱动电机总成')).toBe('驱动电机总成')
  const values = ['驱动电机', '牵引电机', '未配置的汽车部件']
  expect(normalize(values)).toEqual(['汽车电动机', '汽车电动机', '未配置的汽车部件'])
  expect(values).toEqual(['驱动电机', '牵引电机', '未配置的汽车部件'])
  for (const value of [null, false, 0, 2, { min: 1, max: 3 }]) expect(normalize(value)).toBe(value)
  expect(createTerminologyValueNormalizer([])('驱动电机')).toBe('驱动电机')
})

it('uses the glossary schema Unicode normalization without guessing case or punctuation aliases', () => {
  const normalize = createTerminologyValueNormalizer([{ canonicalTerm: '汽车涂层', aliases: ['É-AUTO'] }])
  expect(normalize('E\u0301-AUTO')).toBe('汽车涂层')
  expect(normalize('é-auto')).toBe('é-auto')
  expect(normalize('É AUTO')).toBe('É AUTO')
})
