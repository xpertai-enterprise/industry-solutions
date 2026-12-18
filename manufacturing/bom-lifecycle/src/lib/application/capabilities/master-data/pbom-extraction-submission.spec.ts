jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { toJsonSchema } from '@langchain/core/utils/json_schema'
import { normalizeExtractionTarget } from '../../../domain/pbom-extraction-submission'
import { submitExtractionBatchSchema } from './pbom-batch-extraction'

const root = { objects: [{ name: '汽车驱动总成' }] }
const components = { objects: [{ name: '前轴承', owner: { nodeKey: 'front' } }, { name: '后轴承', owner: { nodeKey: 'rear' } }] }
const unresolved = { featureKey: 'heater', status: 'no_evidence' as const, reason: '原文未提供加热器信息' }
const base = { batchId: '00000000-0000-4000-8000-000000000001', attempt: 1 }

describe('PBOM extraction submission ownership contract', () => {
  it.each([undefined, null, '', 'root'])('accepts root form %s for both candidates and unresolved outcomes', nodeKey => {
    const input = submitExtractionBatchSchema.parse({ ...base, features: [{ nodeKey, featureKey: 'power', value: 150,
      sourceId: 'root:description', quote: '额定功率150kW', rationale: '原文直接给出' }], unresolved: [{ ...unresolved, nodeKey }] })
    for (const item of [...input.features, ...input.unresolved]) {
      const normalized = normalizeExtractionTarget(root, item)
      expect(normalized).not.toHaveProperty('nodeKey')
      expect(normalized.featureKey).toBe(item.featureKey)
    }
  })

  it.each([undefined, null, '', 'root', 'AUTO-MOTOR-001', 'node:front:name'])('does not guess component ownership from %s', nodeKey => {
    expect(() => normalizeExtractionTarget(components, { ...unresolved, nodeKey })).toThrow('PBOM_EXTRACTION_OWNER_MISMATCH')
  })

  it('preserves distinct component occurrences and does not reserve a legitimate component named root', () => {
    for (const nodeKey of ['front', 'rear']) expect(normalizeExtractionTarget(components, { ...unresolved, nodeKey }).nodeKey).toBe(nodeKey)
    expect(normalizeExtractionTarget({ objects: [{ name: '汽车组件', owner: { nodeKey: 'root' } }] }, { ...unresolved, nodeKey: 'root' }).nodeKey).toBe('root')
  })

  it.each(['AUTO-MOTOR-001', '2:AUTO-MOTOR-001', 'node:2:AUTO-MOTOR-001:remark'])('rejects guessed root identity %s with a concrete correction', nodeKey => {
    expect(() => normalizeExtractionTarget(root, { ...unresolved, nodeKey })).toThrow('请删除 nodeKey 或填 null')
  })

  it('exposes an optional nullable nodeKey with the same root rule for features and unresolved', () => {
    const json = toJsonSchema(submitExtractionBatchSchema.innerType())
    for (const key of ['features', 'unresolved']) {
      const item = json.properties[key].items
      expect(item.required).not.toContain('nodeKey')
      expect(JSON.stringify(item.properties.nodeKey)).toContain('null')
      expect(item.properties.nodeKey.description).toContain('整机省略或填 null')
    }
  })

  it('retains the twelve-outcome limit across candidates and unresolved records', () => {
    expect(submitExtractionBatchSchema.safeParse({ ...base, unresolved: Array.from({ length: 13 }, () => unresolved) }).success).toBe(false)
    expect(submitExtractionBatchSchema.safeParse({ ...base, features: [{ featureKey: 'power', value: 150, sourceId: 'root:name', quote: '汽车', rationale: '测试' }],
      unresolved: Array.from({ length: 12 }, () => unresolved) }).success).toBe(false)
  })
})
