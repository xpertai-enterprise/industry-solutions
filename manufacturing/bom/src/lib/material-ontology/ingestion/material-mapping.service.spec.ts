import { MaterialMappingService } from './material-mapping.service'
import { UnitNormalizerService } from '../normalization/unit-normalizer.service'

describe('MaterialMappingService customer price headers', () => {
  it('auto-accepts starred price-template headers and ignores known optional references', async () => {
    const templateRepository = { findOne: jest.fn(async () => null) }
    const proposalRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const ontologyProposalRepository = { findOne: jest.fn(), create: jest.fn((value) => value), save: jest.fn() }
    const evidenceRepository = { create: jest.fn((value) => value), save: jest.fn(async (value) => value) }
    const sourceRecordRepository = { save: jest.fn(async (value) => value) }
    const catalog = { getPublishedContext: jest.fn(async () => ({ release: { version: '1.1.0' }, attributes: [] })) }
    const service = new MaterialMappingService(
      templateRepository as never,
      proposalRepository as never,
      ontologyProposalRepository as never,
      evidenceRepository as never,
      sourceRecordRepository as never,
      catalog as never,
      new UnitNormalizerService()
    )
    const sourceRecord = { id: 'source-record-1', revision: 1 } as never
    const envelope = {
      sourceObject: '价格导入模板',
      externalKey: 'STest0000017',
      values: {
        '物料号*': 'STest0000017',
        '物料描述*': '控制板组件_ZWF278D57A-VER1',
        '规格': '',
        '类别代码': '',
        '单位*': 'PC',
        '币种': '',
        '未税单价*': 1900,
        '最小起订量': '',
        '图纸文件名': '',
        '外部引用': ''
      }
    }

    const result = await service.propose({}, 'source-system-1', 'excel', sourceRecord, envelope)

    expect(result.proposals).toHaveLength(10)
    expect(result.proposals.every((item) => item.status === 'auto_accepted')).toBe(true)
    expect(result.proposals).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceField: '物料描述*', targetKind: 'identity', targetCode: 'canonical_name' }),
      expect.objectContaining({ sourceField: '未税单价*', targetKind: 'price', targetCode: 'unit_price' }),
      expect.objectContaining({ sourceField: '图纸文件名', targetKind: 'ignore', targetCode: 'unmapped' })
    ]))
    expect(result.draft).toMatchObject({
      materialNo: 'STest0000017',
      canonicalName: '控制板组件_ZWF278D57A-VER1',
      baseUnitCode: 'PC'
    })
    expect(sourceRecordRepository.save).toHaveBeenCalledWith(expect.objectContaining({ mappingStatus: 'staged' }))
    expect(ontologyProposalRepository.save).not.toHaveBeenCalled()
  })

  it('crosswalks drawing-registry motor fields into typed enterprise ontology attributes', async () => {
    const proposalRepository = {
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const ontologyProposalRepository = { findOne: jest.fn(), create: jest.fn((value) => value), save: jest.fn() }
    const sourceRecordRepository = { save: jest.fn(async (value) => value) }
    const attributes = [
      definition('model', 'text'),
      definition('drawing_revision', 'text'),
      definition('power', 'number', 'power', 'W'),
      definition('voltage', 'number', 'voltage', 'V'),
      definition('speed', 'number', 'rotational_speed', 'r/min'),
      definition('ip_rating', 'text'),
      definition('insulation_class', 'enum')
    ]
    const service = new MaterialMappingService(
      { findOne: jest.fn(async () => null) } as never,
      proposalRepository as never,
      ontologyProposalRepository as never,
      { create: jest.fn((value) => value), save: jest.fn(async (value) => value) } as never,
      sourceRecordRepository as never,
      { getPublishedContext: jest.fn(async () => ({ release: { version: '1.3.0' }, attributes })) } as never,
      new UnitNormalizerService()
    )
    const sourceRecord = { id: 'source-record-motor', revision: 1 } as never

    const result = await service.propose({}, 'drawing-source', 'drawing_snapshot', sourceRecord, {
      sourceObject: 'drawing_batch_snapshot',
      externalKey: 'MOTOR-001',
      values: {
        material_no: 'MOTOR-001',
        material_name: '永磁直流电机',
        primary_category: 'motor_assembly_bom',
        product_model: 'Z4-310',
        drawing_revision: 'A',
        rated_output: 310,
        rated_output__unit: 'W',
        rated_voltage: 'DC 310V',
        rated_speed: 850,
        rated_speed__unit: 'rpm',
        protection_grade: 'IP44',
        insulation_class: 'B',
        source_document_ids: ['document-1']
      }
    })

    expect(result.proposals).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceField: 'product_model', targetKind: 'identity', targetCode: 'model' }),
      expect.objectContaining({ sourceField: 'rated_output', targetKind: 'attribute', targetCode: 'power', conversion: { unitCode: 'W' } }),
      expect.objectContaining({ sourceField: 'rated_voltage', targetKind: 'attribute', targetCode: 'voltage' }),
      expect.objectContaining({ sourceField: 'rated_speed', targetKind: 'attribute', targetCode: 'speed', conversion: { unitCode: 'rpm' } }),
      expect.objectContaining({ sourceField: 'protection_grade', targetKind: 'attribute', targetCode: 'ip_rating' }),
      expect.objectContaining({ sourceField: 'source_document_ids', targetKind: 'ignore', targetCode: 'unmapped' })
    ]))
    expect(result.draft).toMatchObject({
      canonicalName: '永磁直流电机',
      model: 'Z4-310',
      primaryCategoryCode: 'motor_assembly_bom',
      attributes: expect.arrayContaining([
        { attributeCode: 'power', value: { kind: 'number', value: 310, unitCode: 'W' }, originalValue: '310', originalUnit: 'W', sourceField: 'rated_output' },
        { attributeCode: 'voltage', value: { kind: 'number', value: 310, unitCode: 'V' }, originalValue: 'DC 310V', sourceField: 'rated_voltage' },
        { attributeCode: 'speed', value: { kind: 'number', value: 850, unitCode: 'r/min' }, originalValue: '850', originalUnit: 'rpm', sourceField: 'rated_speed' },
        { attributeCode: 'ip_rating', value: { kind: 'text', value: 'IP44' }, originalValue: 'IP44', sourceField: 'protection_grade' },
        { attributeCode: 'insulation_class', value: { kind: 'enum', code: 'B' }, originalValue: 'B', sourceField: 'insulation_class' },
        { attributeCode: 'drawing_revision', value: { kind: 'text', value: 'A' }, originalValue: 'A', sourceField: 'drawing_revision' }
      ])
    })
    expect(ontologyProposalRepository.save).not.toHaveBeenCalled()
  })
})

function definition(
  code: string,
  dataType: 'text' | 'number' | 'enum',
  dimensionCode?: string,
  standardUnitCode?: string
) {
  return { code, nameZh: code, nameEn: code, synonyms: [], dataType, dimensionCode, standardUnitCode }
}
