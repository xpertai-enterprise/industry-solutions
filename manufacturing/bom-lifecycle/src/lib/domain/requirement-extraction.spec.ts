import { superBomFixture } from '../../../scripts/super-bom-import/model-fixture'
import {
  buildConfidenceBreakdown,
  buildRequirementExtractionContract,
  buildTechnicalNoticeRequirementExtractionContract,
  normalizeObservation,
  projectRequirementExtractionContractForReview,
  requireVisualExtractionRule,
  requirementContractFieldAppliesToScope,
  UNCATEGORIZED_REQUIREMENT_CATEGORY_CODE,
  tryParseRequirementExtractionContract,
  visualExtractionRulesForFields
} from './requirement-extraction'

describe('governed requirement extraction contract', () => {
  it('applies the pinned Feature Binding and Normalization policies without mutating the contract', () => {
    const contract = buildRequirementExtractionContract('automotive.motor')
    const result = normalizeObservation(contract, {
      rawAttribute: 'AUTO_POWER_ALIAS',
      rawValue: '1250 W',
      rawUnit: 'W'
    }, {
      featureBindings: [{
        sourceAttributeCode: 'AUTO_POWER_ALIAS',
        featureKey: 'rated_power',
        priority: 10,
        active: true
      }],
      normalization: {
        booleanTrueAliases: ['yes'],
        booleanFalseAliases: ['no'],
        unitMappings: [{ sourceUnit: 'w', targetUnit: 'kw', factor: 0.001 }],
        unknownUnitPolicy: 'reject'
      }
    })

    expect(result).toMatchObject({
      status: 'mapped',
      normalizedValue: 1.25,
      unit: 'kW'
    })
    expect(contract.fields.find((field) => field.key === 'rated_power')?.aliases).not.toContain('AUTO_POWER_ALIAS')
  })
  const contract = buildRequirementExtractionContract('汽车驱动电机')

  it('separates Super BOM, ontology and Requirement Profile fields in one pinned contract', () => {
    expect(contract.productFamily).toBe('汽车驱动电机')
    expect(contract.superBomContentHash).toHaveLength(64)
    expect(contract.fields.find((field) => field.key === 'rated_power')?.owner).toBe('super_bom')
    expect(contract.fields.find((field) => field.key === 'ambient_temperature')?.owner).toBe('ontology')
    expect(contract.fields.find((field) => field.key === 'delivery_date')?.owner).toBe('requirement_profile')
    expect(contract.fields.every((field) => field.autoConfirm === 'never')).toBe(true)
  })

  it('omits ontology-owned fields and version from dynamic contracts frozen without ontology', () => {
    const masterData = {
      masterDataContextId: 'context-1',
      selectionMode: 'explicit_version' as const,
      productFamily: 'AUTO_MOTOR',
      superBomVersionId: 'super-bom-version-1',
      superBomContentHash: 'a'.repeat(64),
      superBomModel: superBomFixture({
        requirementCategories: [{ code: 'electrical_performance', name: '电气性能', position: 200 }],
        features: [{revision: 1, categoryKey: 'electrical_performance', purposes: ['display'], definitionRef: 'rated_power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',
          key: 'rated_power', name: '额定功率', requirementCategoryCode: 'electrical_performance', valueType: 'number', required: true, position: 1, options: [],
          matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 3, missingPolicy: 'block' }
        }],
        featureBindings: [],
        nodes: [],
        rules: []
      })
    }
    const withoutOntology = buildRequirementExtractionContract(undefined, masterData)
    expect(withoutOntology.ontologyVersion).toBeUndefined()
    expect(withoutOntology.ontologyContentHash).toBeUndefined()
    expect(withoutOntology.fields.filter((field) => field.owner === 'ontology').map((field) => field.key)).toEqual([])
    expect(withoutOntology.fields.find((field) => field.key === 'rated_power')?.owner).toBe('super_bom')
    expect(withoutOntology.fields.find((field) => field.key === 'delivery_date')?.owner).toBe('requirement_profile')
    expect(tryParseRequirementExtractionContract(JSON.parse(JSON.stringify(withoutOntology)))).toEqual(withoutOntology)

    const withOntology = buildRequirementExtractionContract(undefined, {
      ...masterData,
      ontologyVersion: '1.1.0',
      ontologyContentHash: 'b'.repeat(64)
    })
    expect(withOntology.ontologyVersion).toBe('1.1.0')
    expect(withOntology.fields.filter((field) => field.owner === 'ontology').map((field) => field.key)).toEqual([
      'efficiency', 'power_factor', 'insulation_class', 'ambient_temperature', 'bearing_temp_setting', 'winding_temp_setting'
    ])
  })

  it('separates technical-notice Case identity from repeatable change scopes', () => {
    const notice = buildTechnicalNoticeRequirementExtractionContract(contract)
    const identity = notice.fields.find((field) => field.key === 'pbom_item_number')!
    const change = notice.fields.find((field) => field.key === 'change_action')!

    expect(identity.applicability).toBe('case')
    expect(change.applicability).toBe('repeatable_change')
    expect(requirementContractFieldAppliesToScope(identity, notice.contractVersion, 'case')).toBe(true)
    expect(requirementContractFieldAppliesToScope(identity, notice.contractVersion, 'change-001')).toBe(false)
    expect(requirementContractFieldAppliesToScope(change, notice.contractVersion, 'case')).toBe(false)
    expect(requirementContractFieldAppliesToScope(change, notice.contractVersion, 'change-001')).toBe(true)
  })

  it('maps aliases and deterministically converts units', () => {
    expect(normalizeObservation(contract, {
      rawAttribute: '额定功率', rawValue: '315000 W', rawUnit: 'W'
    })).toMatchObject({ status: 'mapped', normalizedValue: 315, unit: 'kW' })

    expect(normalizeObservation(contract, {
      rawAttribute: 'voltage', rawValue: '0.69 kV', rawUnit: 'kV'
    })).toMatchObject({ status: 'mapped', normalizedValue: 690, unit: 'V' })

    expect(normalizeObservation(contract, {
      rawAttribute: 'delivery_date', rawValue: '3/20/26'
    })).toMatchObject({ status: 'mapped', normalizedValue: '2026-03-20' })
  })

  it('parses JSON-serialized list observations before applying delimiter fallback', () => {
    const listContract = {
      ...contract,
      fields: [...contract.fields, {
        ...contract.fields[0],
        key: 'approved_supplier',
        name: 'Approved supplier',
        aliases: ['approved suppliers'],
        valueType: 'list' as const
      }]
    }
    expect(normalizeObservation(listContract, {
      rawAttribute: 'approved suppliers', rawValue: '["Supplier A","Supplier B"]'
    })).toMatchObject({
      status: 'mapped',
      normalizedValue: ['Supplier A', 'Supplier B']
    })
  })

  it('parses JSON-serialized object observations into structured values', () => {
    expect(normalizeObservation(contract, {
      rawAttribute: 'contract_info', rawValue: '{"contractNo":"J-25-172A"}'
    })).toMatchObject({
      status: 'mapped',
      normalizedValue: { contractNo: 'J-25-172A' }
    })
  })

  it('rejects values outside a published code set and retains unknown fields outside production keys', () => {
    expect(normalizeObservation(contract, {
      rawAttribute: 'mounting', rawValue: 'CUSTOM-ANGLE'
    }).status).toBe('invalid')
    expect(normalizeObservation(contract, {
      rawAttribute: '客户私有新字段', rawValue: 'X'
    }).status).toBe('unmapped')
  })

  it('computes confidence from evidence dimensions instead of trusting one model score', () => {
    const field = contract.fields.find((item) => item.key === 'rated_power')
    if (!field) throw new Error('rated_power field missing')
    const result = buildConfidenceBreakdown({
      recognitionConfidence: 0.92,
      mappingConfidence: 0.98,
      normalizationConfidence: 1,
      scopeId: 'line-01',
      evidence: {
        sourceType: 'technical_agreement',
        knowledgeDocumentId: 'document-1',
        chunkId: 'chunk-1',
        page: 3,
        evidenceText: 'Rated power 315 kW'
      },
      field,
      consistency: 1
    })
    expect(result.decision).toBeGreaterThan(0.9)
    expect(result).toMatchObject({ recognition: 0.92, mapping: 0.98, normalization: 1, consistency: 1 })
  })

  it('dynamically composes Super BOM Features and bindings from a frozen Case context', () => {
    const dynamic = buildRequirementExtractionContract(undefined, {
      masterDataContextId: 'context-1',
      selectionMode: 'explicit_version',
      productFamily: 'AUTO_MOTOR',
      superBomVersionId: 'super-bom-version-1',
      superBomContentHash: 'a'.repeat(64),
      ontologyVersion: '1.1.0',
      ontologyContentHash: 'b'.repeat(64),
      superBomModel: superBomFixture({
        requirementCategories: [
          { code: 'electrical_performance', name: '电气性能', position: 200 },
          { code: 'product_configuration', name: '产品与配置', position: 100 }
        ],
        features: [{revision: 1, categoryKey: 'electrical_performance', purposes: ['display'], definitionRef: 'rated_power', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',
          key: 'rated_power', name: '额定功率', requirementCategoryCode: 'electrical_performance', valueType: 'number', required: true, position: 1, options: [],
          matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 3, missingPolicy: 'block' }
        }, {revision: 1, categoryKey: 'product_configuration', purposes: ['display'], definitionRef: 'platform', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',
          key: 'platform', name: '平台', requirementCategoryCode: 'product_configuration', valueType: 'enum', required: true, position: 0,
          options: [{ code: 'S46', label: 'S46', value: 'S46' }],
          matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 2, missingPolicy: 'block' }
        }, {revision: 1, categoryKey: 'product_configuration', purposes: ['display'], definitionRef: 'frame_radius', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',
          key: 'frame_radius', name: '壳体基准半径', requirementCategoryCode: 'product_configuration', valueType: 'number', required: false, position: 2,
          options: [], matchPolicy: { mode: 'numeric_range', requiredForMatch: false, weight: 1, missingPolicy: 'warn' }
        }],
        featureBindings: [{
          featureKey: 'platform', sourceKind: 'document_attribute', sourceCategoryCode: 'motor',
          sourceAttributeCode: '产品平台', priority: 1, confirmationPolicy: 'trusted_source', active: true
        }, {
          featureKey: 'frame_radius', sourceKind: 'drawing_characteristic', sourceCategoryCode: '外形图',
          sourceAttributeCode: '壳体基准圆', priority: 5, confirmationPolicy: 'manual', active: true,
          drawingLocator: {
            scope: '汽车驱动电机外形图', reference: '输出轴中心', target: '从中心向外第二个完整同心圆',
            measurement: 'radius', exampleValue: 62.5, unit: 'mm',
            geometry: { kind: 'circle', centerX: 0.5, centerY: 0.5, size: 0.2 },
            sourceFile: { fileKey: 'runtime/super-bom/drawings/example.png', name: 'example.png', mimeType: 'image/png', size: 1024, source: 'upload' }
          }
        }],
        nodes: [], rules: []
      })
    })
    expect(dynamic).toMatchObject({
      contractVersion: '5.0.0', masterDataContextId: 'context-1', superBomVersionId: 'super-bom-version-1'
    })
    expect(dynamic.fields.filter((field) => field.owner === 'super_bom').map((field) => field.key)).toEqual(['platform', 'rated_power', 'frame_radius'])
    expect(dynamic.fields.find((field) => field.key === 'platform')).toMatchObject({
      category: 'product_configuration', aliases: expect.arrayContaining(['产品平台', 'motor']), options: ['S46'], autoConfirm: 'trusted_structured'
    })
    expect(dynamic.fields.find((field) => field.key === 'rated_power')).toMatchObject({ unit: 'kW', requiredForMatch: true })
    expect(dynamic.visualExtractionRules).toEqual([expect.objectContaining({
      id: expect.stringMatching(/^visual_rule_[a-f0-9]{64}$/),
      featureKey: 'frame_radius',
      sourceKind: 'drawing_characteristic',
      sourceAttributeCode: '壳体基准圆',
      sourceCategoryCode: '外形图',
      priority: 5,
      locator: {
        scope: '汽车驱动电机外形图', reference: '输出轴中心', target: '从中心向外第二个完整同心圆',
        measurement: 'radius', unit: 'mm'
      }
    })])
    expect(JSON.stringify(dynamic.visualExtractionRules)).not.toContain('sourceFile')
    expect(JSON.stringify(dynamic.visualExtractionRules)).not.toContain('geometry')
    expect(JSON.stringify(dynamic.visualExtractionRules)).not.toContain('exampleValue')
    const visualRule = dynamic.visualExtractionRules[0]!
    expect(visualExtractionRulesForFields(dynamic, ['frame_radius'])).toEqual([visualRule])
    expect(requireVisualExtractionRule(dynamic, visualRule.id, 'frame_radius')).toBe(visualRule)
    expect(() => requireVisualExtractionRule(dynamic, visualRule.id, 'rated_power')).toThrow(
      "does not apply to requirement field 'rated_power'"
    )
  })

  it('rejects incomplete product snapshots instead of inferring missing category metadata', () => {
    const current = buildRequirementExtractionContract('automotive.motor')
    const legacy = JSON.parse(JSON.stringify(current))
    delete legacy.categories
    delete legacy.visualExtractionRules
    for (const field of legacy.fields) delete field.position

    expect(tryParseRequirementExtractionContract(legacy)).toBeUndefined()
    const projection = projectRequirementExtractionContractForReview(legacy)
    expect(projection).toMatchObject({
      compatibility: 'legacy_uncategorized',
      uncategorizedFieldCount: current.fields.length,
      snapshot: {
        categories: [expect.objectContaining({ code: UNCATEGORIZED_REQUIREMENT_CATEGORY_CODE })]
      }
    })
    expect(projection?.snapshot.fields.every((field) => field.category === UNCATEGORIZED_REQUIREMENT_CATEGORY_CODE)).toBe(true)
    expect(projection?.snapshot.fields.map((field) => field.position)).toEqual(current.fields.map((_, index) => index))
    expect(tryParseRequirementExtractionContract(current)).toMatchObject({
      categories: expect.arrayContaining([expect.objectContaining({ code: 'electrical_performance' })]),
      fields: expect.arrayContaining([expect.objectContaining({ key: 'rated_power', position: 0 })])
    })
    expect(projectRequirementExtractionContractForReview(current)).toMatchObject({
      compatibility: 'current', uncategorizedFieldCount: 0
    })
    expect(projectRequirementExtractionContractForReview(legacy)?.snapshot.visualExtractionRules).toEqual([])
  })
})
