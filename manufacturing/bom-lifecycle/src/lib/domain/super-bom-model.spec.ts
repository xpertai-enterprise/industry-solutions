import { getSuperBomFeatures } from './super-bom-model'
import { superBomFixture } from '../../../scripts/super-bom-import/model-fixture'
import { parseSuperBomModel } from './super-bom-model'

describe('Super BOM product requirement taxonomy', () => {
  it('requires every Feature to reference a category defined by the same version', () => {
    expect(() => parseSuperBomModel(superBomFixture({
      requirementCategories: [{ code: 'electrical_performance', name: '电气性能', position: 100 }],
      features: [{revision: 1, categoryKey: 'mechanical_structure', purposes: ['display'], definitionRef: 'rated_voltage', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',
        key: 'rated_voltage', name: '额定电压', requirementCategoryCode: 'mechanical_structure',
        valueType: 'number', required: true, position: 0, options: [],
        matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 1, missingPolicy: 'block' }
      }],
      featureBindings: [], nodes: [], rules: []
    }))).toThrow('引用了不存在的需求分类')
  })

  it('accepts a product-specific taxonomy and preserves its display order', () => {
    const model = parseSuperBomModel(superBomFixture({
      requirementCategories: [
        { code: 'product_configuration', name: '产品与配置', position: 100 },
        { code: 'electrical_performance', name: '电气性能', position: 200 }
      ],
      features: [{revision: 1, categoryKey: 'electrical_performance', purposes: ['display'], definitionRef: 'rated_voltage', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',
        key: 'rated_voltage', name: '额定电压', requirementCategoryCode: 'electrical_performance',
        valueType: 'number', required: true, position: 0, options: [],
        matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 1, missingPolicy: 'block' }
      }],
      featureBindings: [], nodes: [], rules: []
    }))
    expect(model.requirementCategories.map((category) => category.code)).toEqual(['product_configuration', 'electrical_performance'])
    expect(getSuperBomFeatures(model)[0].requirementCategoryCode).toBe('electrical_performance')
    expect(model.sourceEvidence).toEqual([])
    expect(getSuperBomFeatures(model)[0].evidenceIds).toEqual([])
  })

  it('rejects model items that reference unknown evidence ids', () => {
    expect(() => parseSuperBomModel(superBomFixture({
      sourceEvidence: [],
      requirementCategories: [{ code: 'configuration', name: '产品配置', evidenceIds: [] }],
      features: [{revision: 1, categoryKey: 'configuration', purposes: ['display'], definitionRef: 'platform', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',
        key: 'platform', name: '平台', requirementCategoryCode: 'configuration', valueType: 'string',
        required: true, evidenceIds: ['missing-evidence']
      }],
      featureBindings: [], nodes: [], rules: []
    }))).toThrow('引用了不存在的证据')
  })

  it('requires KnowledgeDocument evidence to retain both knowledgebase and document anchors', () => {
    expect(() => parseSuperBomModel(superBomFixture({
      sourceEvidence: [{ id: 'e-1', sourceType: 'knowledge_document', evidenceText: '受控证据' }],
      requirementCategories: [], features: [], featureBindings: [], nodes: [], rules: []
    }))).toThrow('必须同时声明')
  })

  it('normalizes nullable optional anchors returned by knowledge retrieval', () => {
    const model = parseSuperBomModel(superBomFixture({
      sourceEvidence: [{
        id: 'e-1',
        sourceType: 'knowledge_document',
        knowledgebaseId: 'kb-source',
        knowledgeDocumentId: 'doc-auto-motor',
        evidenceText: '汽车驱动电机额定功率 160 kW',
        page: null,
        chunkId: null,
        confidence: null,
        sourceBlockIds: null
      }],
      requirementCategories: [], features: [], featureBindings: [], nodes: [], rules: []
    }))

    expect(model.sourceEvidence[0]).toMatchObject({ sourceBlockIds: [] })
    expect(model.sourceEvidence[0].page).toBeUndefined()
    expect(model.sourceEvidence[0].chunkId).toBeUndefined()
    expect(model.sourceEvidence[0].confidence).toBeUndefined()
  })

  it('preserves a structured drawing locator for geometry-based extraction', () => {
    const model = parseSuperBomModel(superBomFixture({
      requirementCategories: [{ code: 'mechanical_structure', name: '机械结构' }],
      features: [{revision: 1, categoryKey: 'mechanical_structure', purposes: ['display'], definitionRef: 'flange_register_radius', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',
        key: 'flange_register_radius', name: '安装法兰止口半径', requirementCategoryCode: 'mechanical_structure',
        valueType: 'number'
      }],
      featureBindings: [{
        featureKey: 'flange_register_radius', sourceKind: 'drawing_characteristic', sourceAttributeCode: 'flange_register_radius',
        drawingLocator: {
          scope: '外形图 · 驱动端视图', reference: '输出轴中心', target: '从中心向外第 2 个同心圆',
          measurement: 'radius', exampleValue: 62.5, unit: 'mm',
          geometry: { kind: 'circle', centerX: 0.5, centerY: 0.5, size: 0.46 },
          sourceFile: {
            fileKey: 'super-bom/drawing-rules/auto-motor-drive-end.png',
            name: '汽车驱动电机驱动端.png', mimeType: 'image/png', size: 18_240, source: 'upload'
          }
        }
      }],
      nodes: [], rules: []
    }))

    expect(model.featureBindings[0].drawingLocator).toMatchObject({
      reference: '输出轴中心', measurement: 'radius', exampleValue: 62.5,
      sourceFile: { name: '汽车驱动电机驱动端.png', mimeType: 'image/png' }
    })
  })

  it('rejects unsupported or oversized drawing source files', () => {
    const base = superBomFixture({
      requirementCategories: [], features: [], nodes: [], rules: [],
      featureBindings: [{
        featureKey: 'frame_size', sourceKind: 'drawing_characteristic', sourceAttributeCode: '机座号',
        drawingLocator: {
          scope: '外形图', reference: '输出轴中心', target: '机座标注', measurement: 'length',
          sourceFile: { fileKey: 'drawing.exe', name: 'drawing.exe', mimeType: 'application/octet-stream', size: 1, source: 'upload' }
        }
      }]
    })

    expect(() => parseSuperBomModel(base)).toThrow()
    expect(() => parseSuperBomModel({
      ...base,
      featureBindings: [{
        ...base.featureBindings[0],
        drawingLocator: {
          ...base.featureBindings[0].drawingLocator,
          sourceFile: { fileKey: 'drawing.pdf', name: 'drawing.pdf', mimeType: 'application/pdf', size: 25 * 1024 * 1024 + 1, source: 'upload' }
        }
      }]
    })).toThrow()
  })
})
