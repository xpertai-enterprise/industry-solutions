import { superBomFeatureSchema } from '../../domain/super-bom-model'
import { documentFeatureContract, documentFeatureContractSchema, studioRuntimeSchema } from './ui-contracts'
import { studioSourceSchema } from '../contracts'

describe('frozen document feature contract', () => {
  it('preserves enum values and normalization guidance through the runtime DTO', () => {
    const feature = superBomFeatureSchema.parse({revision: 1, categoryKey: 'vehicle', purposes: ['display'], definitionRef: 'vehicle_voltage_class', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root',
      key: 'vehicle_voltage_class', name: '车辆电压等级', requirementCategoryCode: 'vehicle', valueType: 'enum',
      description: '八百伏规范为800V；不使用自造编码。', aliases: ['整车高压平台'],
      options: [{ code: '800V', value: '800V', label: '800伏', active: true }, { value: '400V', active: false }],
      matchPolicy: { requiredForMatch: true }
    })
    const result = documentFeatureContractSchema.parse(JSON.parse(JSON.stringify(documentFeatureContract(feature))))
    expect(result).toMatchObject({ required: true, unit: '', description: feature.description, aliases: feature.aliases, options: feature.options })
  })
  it('keeps the target object boundary for component-owned features', () => {
    const feature = superBomFeatureSchema.parse({revision: 1, categoryKey: 'vehicle', purposes: ['display'], definitionRef: 'housing_material', definitionRevision: 1,  key: 'housing_material', name: '壳体材质', requirementCategoryCode: 'vehicle', valueType: 'string', ownerKind: 'component_role', ownerRef: 'motor_housing' })
    expect(documentFeatureContract(feature)).toMatchObject({ ownerKind: 'component_role', ownerRef: 'motor_housing' })
  })
})

it('preserves a source failure reason in both the upload list and preview contracts', () => {
  const processMessage = '404 Unsupported embedding model'
  expect(studioRuntimeSchema.shape.sources.parse([{ id: 'source-1', name: '汽车驱动电机合同.pdf', status: 'failed', processMessage, chunks: [] }])[0].processMessage).toBe(processMessage)
  expect(studioSourceSchema.parse({ id: 'source-1', name: { zh_Hans: '汽车驱动电机合同.pdf', en_US: 'Automotive drive motor contract.pdf' }, sourceType: 'contract', status: 'review', processMessage, pages: 0, excerpts: [], previewPages: [] }).processMessage).toBe(processMessage)
})
