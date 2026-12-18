jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (n: string, k: string) => `plugin_${n}_${k}` }))
import { rawExtractionFeature } from './reviewed-extraction-examples'
import { superBomFeatureSchema } from '../../domain/super-bom-model'
import { RAW_EXTRACTION_REGRESSION, runRawExtractionEvaluation, scoreRawExtraction, parseRawExtractionResponse, type RawExtractionInput, type RawExtractionResult } from './raw-extraction-evaluation'

const input: RawExtractionInput = { product: { name: 'Automotive motor', model: 'AUTO-MOTOR-A' }, feature: { key: 'cooling', name: 'Cooling', aliases: [], valueType: 'string', options: [] }, chunks: [{ sourceId: 'source', chunkId: 'clause', text: 'AUTO-MOTOR-A uses liquid cooling.' }] }
const citation = { sourceId: 'source', chunkId: 'clause', quote: 'AUTO-MOTOR-A uses liquid cooling.' }
const output: RawExtractionResult = { status: 'identified', reason: 'Explicit source clause', observations: [{ value: 'liquid', evidence: [citation], scopeEvidence: [citation] }] }

it('validates provider text output without requiring provider-specific structured output support', () => {
  expect(parseRawExtractionResponse(JSON.stringify(output))).toEqual(output)
  expect(parseRawExtractionResponse([{ type: 'text', text: '```json\n' + JSON.stringify(output) + '\n```' }])).toEqual(output)
  expect(() => parseRawExtractionResponse('Result: ' + JSON.stringify(output))).toThrow()
  expect(() => parseRawExtractionResponse(JSON.stringify({ ...output, status: 'ambiguous' }))).toThrow()
  expect(() => parseRawExtractionResponse(JSON.stringify({ ...output, approved: true }))).toThrow()
})

it('accepts a long clause when only the sentence boundary differs', () => {
  const clause = '收货到后十天内传真通知出卖人'
  const feature = { ...input.feature, valueType: 'string', options: [] }
  const text = `第七条：提出异议期限为${clause}，逾期视为所交产品符合合同规定。`
  const clauseInput: RawExtractionInput = { ...input, feature, chunks: [{ sourceId: 'source', chunkId: 'clause', text }] }
  const quote = { sourceId: 'source', chunkId: 'clause', quote: text }
  const extracted = (value: string): RawExtractionResult => ({ status: 'identified', reason: 'clause', observations: [{ value, evidence: [quote], scopeEvidence: [quote] }] })
  expect(scoreRawExtraction(clauseInput, extracted(`${clause}，逾期视为所交产品符合合同规定`), { status: 'identified', value: clause }).passed).toBe(true)
  expect(scoreRawExtraction(clauseInput, extracted('在使用一年内，但自出卖人发运日期不超过18个月内能良好地运行，两者以先到者为准'), { status: 'identified', value: `电机在使用一年内，但自出卖人发运日期不超过18个月内能良好地运行，两者以先到者为准` }).passed).toBe(true)
  const remarks = '1、中英文对照资料及铭牌，2份/台套\n2、到货单、外包装箱标注“买受人序列号”\n3、发票上需标注合同号\n4、电机颜色：RAL7001'
  const remarksInput: RawExtractionInput = { ...input, feature, chunks: [{ sourceId: 'source', chunkId: 'clause', text: remarks }] }
  const remarksQuote = { sourceId: 'source', chunkId: 'clause', quote: remarks }
  expect(scoreRawExtraction(remarksInput, { status: 'identified', reason: 'remarks', observations: [{ value: remarks, evidence: [remarksQuote], scopeEvidence: [remarksQuote] }] }, { status: 'identified', value: '中英文对照资料及铭牌，2份/台套' }).passed).toBe(false)
})

it('requires both a matching value and exact source evidence', () => {
  expect(scoreRawExtraction(input, output, { status: 'identified', value: 'liquid' }).passed).toBe(true)
  expect(scoreRawExtraction(input, output, { status: 'identified', value: 'air' }).passed).toBe(false)
  expect(scoreRawExtraction(input, { ...output, observations: [{ ...output.observations[0], evidence: [{ ...citation, quote: 'invented quote' }] }] }, { status: 'identified', value: 'liquid' })).toEqual({ passed: false, grounded: false })
  expect(scoreRawExtraction(input, { ...output, observations: [{ ...output.observations[0], scopeEvidence: [{ ...citation, sourceId: 'another-product-source' }] }] }, { status: 'identified', value: 'liquid' }).passed).toBe(false)
})

it('does not expose expected labels to the extractor and records partial failures as blocking checks', async () => {
  const runner = jest.fn(async (raw: RawExtractionInput): Promise<RawExtractionResult> => {
    expect(Object.keys(raw).sort()).toEqual(['chunks', 'feature', 'product'])
    expect(JSON.stringify(raw)).not.toContain('secret-test-label')
    if (raw.chunks[0].sourceId === 'source') return output
    throw new Error('provider unavailable')
  })
  const result = await runRawExtractionEvaluation(input, { value: 'secret-test-label' }, runner)
  expect(runner).toHaveBeenCalledTimes(1 + RAW_EXTRACTION_REGRESSION.length)
  expect(result.checks.every(check => check.blocking && !check.passed)).toBe(true)
  expect(result.records.filter(record => record.error)).toHaveLength(RAW_EXTRACTION_REGRESSION.length)
})

it('scores held-out human feedback only after extraction and keeps ambiguity separate from absence', async () => {
  const ambiguous = RAW_EXTRACTION_REGRESSION.find(example => example.id === 'automotive_conditional')!
  expect(scoreRawExtraction(ambiguous.input, { status: 'not_found', reason: '', observations: [] }, ambiguous.expected).passed).toBe(false)
  const runner = jest.fn(async (): Promise<RawExtractionResult> => output)
  const result = await runRawExtractionEvaluation(input, { value: 'liquid' }, runner, [{ id: 'feedback_review', input, expected: { status: 'identified', value: 'air' } }])
  expect(result.checks.find(check => check.checkId === 'raw_source_reextraction')?.passed).toBe(true)
  expect(result.checks.find(check => check.checkId === 'raw_feedback_review')?.passed).toBe(false)
})


const sources = [{ id: 'S1', sourceId: citation.sourceId, chunkId: citation.chunkId, text: citation.quote }]
it('resolves selected source IDs into exact citations without model-written quote text', () => {
  const response = { ...output, observations: [{ value: 'liquid', evidence: ['S1'], scopeEvidence: ['S1'] }] }
  expect(parseRawExtractionResponse(JSON.stringify(response), sources)).toEqual(output)
})
it('rejects invented IDs and model-written quote objects in the reference protocol', () => {
  const response = { ...output, observations: [{ value: 'liquid', evidence: ['S1'], scopeEvidence: ['invented product description'] }] }
  expect(() => parseRawExtractionResponse(JSON.stringify(response), sources)).toThrow('raw_evaluation_source_reference_invalid')
  expect(() => parseRawExtractionResponse(JSON.stringify(output), sources)).toThrow()
})
it('provides the frozen field meaning to the evaluator rather than its name alone', () => {
  const feature = superBomFeatureSchema.parse({ key: 'marking', definitionRef: 'marking', definitionRevision: 1, revision: 1, name: '汽车电机铭牌', categoryKey: 'marking', requirementCategoryCode: 'marking', purposes: ['display'], valueType: 'string', ownerKind: 'root', ownerRef: 'root', description: '记录原文中的标识语言及交付要求，不限定为铭牌上印刷的参数。' })
  expect(rawExtractionFeature(feature)).toMatchObject({ description: feature.description })
})
