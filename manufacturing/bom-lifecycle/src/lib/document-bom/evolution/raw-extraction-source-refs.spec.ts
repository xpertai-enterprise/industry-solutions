jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { rawExtractionModelInput, RAW_EXTRACTION_SOURCE_PROTOCOL } from './raw-extraction-source-refs'
import { parseRawExtractionResponse, runRawExtractionEvaluation, scoreRawExtraction, type RawExtractionInput } from './raw-extraction-evaluation'

const row = '| 1 | AUTO-MOTOR-A | BRAND-A | 双向 | AUTO-TAG-001 |'
const input: RawExtractionInput = {
  product: { name: 'Automotive drive motor', model: 'AUTO-MOTOR-A', equipmentTag: 'AUTO-TAG-001' },
  feature: { key: 'bearing_brand', name: '轴承品牌', description: '提取原文要求并保留出处。', aliases: [], valueType: 'string', options: [] },
  chunks: [{ sourceId: 'automotive-source', chunkId: 'table', text: `| 行号 | 型号 | 轴承品牌 | 方向 | 位号 |\n${row}` }]
}
const response = (value: string, evidence = ['S2'], scopeEvidence = ['S2']) => ({
  status: 'identified', reason: 'The value belongs to the requested automotive product row.',
  observations: [{ value, evidence, scopeEvidence }]
})

it.each(['BRAND-A', '双向', 'AUTO-TAG-001'])('keeps %s and its product row citation exact', value => {
  const modelInput = rawExtractionModelInput(input)
  const result = parseRawExtractionResponse(JSON.stringify(response(value)), modelInput.sourceSpans)
  expect(result.observations[0].value).toBe(value)
  expect(result.observations[0].scopeEvidence).toEqual([{ sourceId: 'automotive-source', chunkId: 'table', quote: row }])
  expect(scoreRawExtraction(input, result, { status: 'identified', value })).toEqual({ passed: true, grounded: true })
})
it('does not treat metadata, abbreviated headers, or another attempt as source evidence', () => {
  const { sourceSpans } = rawExtractionModelInput(input)
  for (const invented of ['AUTO-MOTOR-A BRAND-A 双向', '| 型号 | ... | 位号 |', 'equipmentTag:AUTO-TAG-001', 'S999']) {
    expect(() => parseRawExtractionResponse(JSON.stringify(response('BRAND-A', ['S2'], [invented])), sourceSpans)).toThrow('raw_evaluation_source_reference_invalid')
  }
})
it('keeps identical source text in different chunks separately attributable', () => {
  const raw = { ...input, chunks: [...input.chunks, { sourceId: 'another-source', chunkId: 'table', text: row }] }
  const { sourceSpans } = rawExtractionModelInput(raw)
  const result = parseRawExtractionResponse(JSON.stringify(response('BRAND-A', ['S3'], ['S3'])), sourceSpans)
  expect(result.observations[0].evidence[0].sourceId).toBe('another-source')
  expect(scoreRawExtraction(input, result, { status: 'identified', value: 'BRAND-A' }).passed).toBe(false)
})
it('bounds long Unicode spans while retaining verbatim text and blank-line boundaries', () => {
  const line = '汽🚗'.repeat(RAW_EXTRACTION_SOURCE_PROTOCOL.maxSpanCodePoints)
  const raw = { ...input, chunks: [{ sourceId: 'automotive-source', chunkId: 'long', text: `\r\n ${line}\r\n\n尾行` }] }
  const { sourceSpans } = rawExtractionModelInput(raw)
  expect(new Set(sourceSpans.map(span => span.id)).size).toBe(sourceSpans.length)
  for (const span of sourceSpans) {
    expect(span.text.length).toBeLessThanOrEqual(8000)
    expect(raw.chunks[0].text.includes(span.text)).toBe(true)
  }
  expect(sourceSpans.slice(0, -1).map(span => span.text).join('')).toBe(` ${line}\r`)
})
it('never changes values, units or absence judgments to make a citation pass', () => {
  const { sourceSpans } = rawExtractionModelInput(input)
  const result = parseRawExtractionResponse(JSON.stringify(response('BRAND-B')), sourceSpans)
  expect(scoreRawExtraction(input, result, { status: 'identified', value: 'BRAND-A' }).passed).toBe(false)
  const wrongUnit = parseRawExtractionResponse(JSON.stringify({ ...response('BRAND-A'), observations: [
    { ...response('BRAND-A').observations[0], unit: 'mm' }
  ] }), sourceSpans)
  expect(scoreRawExtraction(input, wrongUnit, { status: 'identified', value: 'BRAND-A', unit: 'cm' }).passed).toBe(false)
  const absent = parseRawExtractionResponse(JSON.stringify({ status: 'not_found', reason: 'Not stated', observations: [] }), sourceSpans)
  expect(absent.observations).toEqual([])
  expect(scoreRawExtraction(input, absent, { status: 'identified', value: 'BRAND-A' }).passed).toBe(false)
  expect(() => parseRawExtractionResponse(JSON.stringify({ ...response('BRAND-A'), status: 'not_found' }), sourceSpans)).toThrow()
})
it('records unresolved references as blocking errors without dropping the bad citation', async () => {
  const result = await runRawExtractionEvaluation(input, { value: 'BRAND-A' }, async raw => {
    const { sourceSpans } = rawExtractionModelInput(raw)
    return parseRawExtractionResponse(JSON.stringify(response('BRAND-A', ['S1'], ['missing'])), sourceSpans)
  })
  expect(result.checks.every(check => check.blocking && !check.passed && check.details?.startsWith('raw_evaluation_source_reference_invalid [release_scope:'))).toBe(true)
  expect(result.records.every(record => record.error === 'raw_evaluation_source_reference_invalid' && !record.output)).toBe(true)
})
