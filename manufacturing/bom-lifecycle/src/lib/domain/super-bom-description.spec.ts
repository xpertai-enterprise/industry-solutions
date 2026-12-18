import { descriptionCoverageSchema, parseDescription, validateDescriptionCoverage } from './super-bom-description'
import { emptySuperBomModel, superBomModelSchema, getSuperBomFeatures } from './super-bom-model'
import { superBomApplicabilitySchema, validateSuperBomValueConstraints } from './super-bom-characteristics'

it('extracts explicit fastener data while retaining each character and never claiming human review', () => {
  const row = parseDescription('component_specification_text', 'GB/T5783 六角头螺栓_M10X35_镀锌钝化_8.8', 4)
  expect(row.fragments.map(f => f.text).join('')).toBe(row.text)
  expect(row.fragments.filter(f => f.status === 'candidate').map(f => [f.definitionRef, f.value])).toEqual(expect.arrayContaining([
    ['description_standard_identifier', 'GB/T5783'], ['description_thread_specification', 'M10X35'], ['description_strength_grade', '8.8'], ['description_surface_treatment', '镀锌钝化']
  ]))
  expect(row.status).toBe('review_required'); expect(row.review).toBeUndefined(); expect(row.classCandidate).toBe('fastener')
})
it('leaves truncated grades unresolved, preserving source spelling and avoiding guessed completions', () => {
  const row = parseDescription('component_specification_text', '端盖 灰铸铁HT25', 1)
  expect(row.fragments.find(f => f.text === 'HT25')?.status).toBe('unprocessed')
  expect(row.fragments.some(f => f.value === 'HT250')).toBe(false)
})
it('rejects omitted/overlapping fragments, engineering text disguised as punctuation and unevidenced review', () => {
  const row = parseDescription('component_specification_text', 'M10X35 未知', 1)
  expect(descriptionCoverageSchema.safeParse({ ...row, fragments: row.fragments.slice(1) }).success).toBe(false)
  expect(descriptionCoverageSchema.safeParse({ ...row, fragments: row.fragments.map(f => ({ ...f, status: 'formatting' })) }).success).toBe(false)
  expect(descriptionCoverageSchema.safeParse({ ...row, status: 'reviewed' }).success).toBe(false)
  expect(descriptionCoverageSchema.safeParse({ ...row, fragments: row.fragments.map(f => ({ ...f, status: 'ordinary' })) }).success).toBe(false)
})
it('rejects coverage for a different set of source texts, even when counts match', () => {
  const a = parseDescription('parent_specification_text', '灰铸铁HT250', 1), b = parseDescription('component_specification_text', '灰铸铁HT250', 1)
  expect(() => validateDescriptionCoverage([a], [b])).toThrow('source_mismatch')
})
it('requires an engineering class in reviewed snapshots imported from files as well as UI review', () => {
  const parsed = parseDescription('component_specification_text', 'M10X35', 1)
  const reviewed = { ...parsed, status: 'reviewed', fragments: parsed.fragments.map(f => ({ ...f, status: 'structured' })), review: { actorId: 'engineer', reviewedAt: '2026-09-11T00:00:00.000Z', note: '依据汽车紧固件图纸确认' } }
  expect(descriptionCoverageSchema.safeParse(reviewed).success).toBe(false)
  expect(descriptionCoverageSchema.safeParse({ ...reviewed, objectClassRef: 'source_object' }).success).toBe(false)
  expect(descriptionCoverageSchema.safeParse({ ...reviewed, objectClassRef: 'fastener' }).success).toBe(true)
})
it('validates applicability operator arguments', () => {
  expect(superBomApplicabilitySchema.safeParse({ all: [{ featureKey: 'voltage', operator: 'gte', value: '380' }] }).success).toBe(false)
  expect(superBomApplicabilitySchema.safeParse({ all: [{ featureKey: 'voltage', operator: 'in', value: [] }] }).success).toBe(false)
})
it('rejects empty ranges and widening constraints, and enforces inclusive bounds and precision', () => {
  const model = emptySuperBomModel()
  model.requirementCategories.push({ code: 'geometry', name: '几何', position: 0, evidenceIds: [] })
  model.featureDefinitions.push({ key: 'length', revision: 1, name: '长度', categoryKey: 'geometry', requirementCategoryCode: 'geometry', purposes: ['inspection'], valueType: 'number', unit: 'mm', aliases: [], position: 0, options: [], optionValidation: 'block', evidenceIds: [], valueDomain: { minimum: 0, maximum: 10, minimumInclusive: false, maximumInclusive: true, precision: 2 } })
  model.featureAssignments.push({ key: 'length_root', definitionRef: 'length', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', required: false, evidenceIds: [], matchPolicy: { mode: 'exact', weight: 1, requiredForMatch: false, missingPolicy: 'warn' }, valueConstraint: { minimum: 1, maximum: 9 } })
  const feature = getSuperBomFeatures(superBomModelSchema.parse(model))[0]
  expect(() => validateSuperBomValueConstraints(feature, 1.23)).not.toThrow()
  for (const value of [0, 0.9, 10, 1.234]) expect(() => validateSuperBomValueConstraints(feature, value)).toThrow()
  model.featureAssignments[0].valueConstraint = { minimum: -1 }
  expect(superBomModelSchema.safeParse(model).success).toBe(false)
  model.featureDefinitions[0].valueDomain!.minimum = 11
  expect(superBomModelSchema.safeParse(model).success).toBe(false)
})

it('does not interpret motor frame suffixes or sheet thickness as fastener properties', () => {
  const model = parseDescription('parent_specification_text', 'WE4_160M1_2_11kW', 1)
  expect(model.fragments.some(f => f.definitionRef === 'description_thread_specification')).toBe(false)
  expect(model.fragments.some(f => f.value === 'WE4_160M1_2')).toBe(true)
  const plate = parseDescription('component_specification_text', '冷轧钢板2.0 Q235A', 1)
  expect(plate.fragments.some(f => f.definitionRef === 'description_strength_grade')).toBe(false)
})

it('inherits class bounds at execution and rejects child constraints that loosen them', () => {
  const model = emptySuperBomModel()
  model.requirementCategories = [{code:'geometry',name:'几何',position:0,evidenceIds:[]}]
  model.featureDefinitions = [{key:'diameter',revision:1,name:'直径',valueType:'number',categoryKey:'geometry',requirementCategoryCode:'geometry',purposes:['inspection'],unit:'mm',aliases:[],options:[],optionValidation:'block',position:0,evidenceIds:[]}]
  model.objectClasses = [{key:'part',revision:1,name:'零件',featureDefinitionRefs:['diameter'],evidenceIds:[]},{key:'bushing',revision:1,name:'衬套',parentClassId:'part',featureDefinitionRefs:[],evidenceIds:[]}]
  const binding = {definitionRef:'diameter',definitionRevision:1,ownerKind:'object_class' as const,required:false,evidenceIds:[],matchPolicy:{mode:'exact' as const,weight:1,requiredForMatch:false,missingPolicy:'warn' as const}}
  model.featureAssignments = [{...binding,key:'part_diameter',ownerRef:'part',valueConstraint:{minimum:2,maximum:8}}, {...binding,key:'bushing_diameter',ownerRef:'bushing'}]
  const feature = getSuperBomFeatures(superBomModelSchema.parse(model)).find(f=>f.key==='bushing_diameter')!
  expect(feature.valueConstraint).toEqual({minimum:2,maximum:8})
  expect(()=>validateSuperBomValueConstraints(feature,9)).toThrow()
  model.featureAssignments[1].valueConstraint = {maximum:10}
  expect(superBomModelSchema.safeParse(model).success).toBe(false)
})
