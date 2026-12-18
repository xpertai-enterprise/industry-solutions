import {
  BOM_MATERIAL_ONTOLOGY_RESOURCE_ID,
  BOM_MATERIAL_ONTOLOGY_UOSE_MANIFEST,
  buildMaterialOntologyDefinitionDraft
} from './material-ontology-definition'

describe('material ontology UOSE definition', () => {
  it('builds a reusable schema-only definition for classification and material identity governance', () => {
    const draft = buildMaterialOntologyDefinitionDraft()

    expect(BOM_MATERIAL_ONTOLOGY_RESOURCE_ID).toBe('bom-material-ontology')
    expect(draft.instances).toEqual([])
    expect(draft.relations).toEqual([])
    expect(draft.entityTypes.map((item) => item.code)).toEqual(expect.arrayContaining([
      'canonical_material',
      'material_category',
      'attribute_definition',
      'source_material_record',
      'material_identity_decision'
    ]))
    expect(draft.relationTypes.map((item) => item.code)).toEqual(expect.arrayContaining([
      'classified_as',
      'governs_attribute',
      'represents',
      'has_identity_decision',
      'resolves_identity_as',
      'quote_analog_of'
    ]))
    expect(draft.entityTypes.map((item) => item.code)).not.toEqual(expect.arrayContaining([
      'price_condition',
      'material_match_judgement'
    ]))
    expect(BOM_MATERIAL_ONTOLOGY_UOSE_MANIFEST.version.semanticVersion).toBe('1.3.0')
    expect(draft.entityTypes.find((item) => item.code === 'canonical_material')?.attributes)
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ code: 'canonical_name', valueType: 'string', required: true }),
        expect.objectContaining({ code: 'nominal_diameter', valueType: 'number' }),
        expect.objectContaining({ code: 'temperature_range', valueType: 'json' })
      ]))
  })
})
