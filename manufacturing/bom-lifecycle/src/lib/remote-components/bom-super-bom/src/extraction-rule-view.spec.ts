import {
  actionResponseMessage, drawingRuleExecutionHistory, drawingRuleForm, drawingRuleTrialResult, drawingSourceFile, featureBindingAliases, groupFeatureBindings,
  groupFeatureBindingSources, hasConfiguredDrawingRule, hasDrawingSourceFile,
  normalizeDrawingSourceMimeType, removeFeatureBindingSource, upsertFeatureBindingAliases,
  validateDrawingSourceFile
} from './extraction-rule-view'

describe('extraction rule view helpers', () => {
  it('prefers the Chinese localized API error instead of replacing it with a generic fallback', () => {
    expect(actionResponseMessage({
      success: false,
      message: {
        en_US: 'Invalid node name in Send packet',
        zh_Hans: '发送数据包中的节点名称无效'
      }
    }, '图纸规则试运行失败。')).toBe('发送数据包中的节点名称无效')
    expect(actionResponseMessage({ success: false, message: '直接错误' }, '兜底')).toBe('直接错误')
    expect(actionResponseMessage({ success: false }, '兜底')).toBe('兜底')
  })

  it('groups bindings by feature while preserving source indices and feature order', () => {
    const groups = groupFeatureBindings([
      { featureKey: 'product_series', sourceKind: 'excel_attribute' },
      { featureKey: 'frame_size', sourceKind: 'excel_attribute' },
      { featureKey: 'product_series', sourceKind: 'document_attribute' }
    ])

    expect(groups.map((group) => group.featureKey)).toEqual(['product_series', 'frame_size'])
    expect(groups[0].bindings.map((binding) => binding.index)).toEqual([0, 2])
    expect(groups[1].bindings.map((binding) => binding.index)).toEqual([1])
  })

  it('groups one feature into source-type rows and exposes de-duplicated aliases', () => {
    const featureGroups = groupFeatureBindings([
      { featureKey: 'rated_power', sourceKind: 'excel_attribute', sourceAttributeCode: '功率KW' },
      { featureKey: 'rated_power', sourceKind: 'document_attribute', sourceAttributeCode: '额定功率' },
      { featureKey: 'rated_power', sourceKind: 'excel_attribute', sourceAttributeCode: '功率 (kW)' },
      { featureKey: 'rated_power', sourceKind: 'excel_attribute', sourceAttributeCode: '功率kw' }
    ])
    const sources = groupFeatureBindingSources(featureGroups[0].bindings)

    expect(sources.map((source) => source.sourceKind)).toEqual(['excel_attribute', 'document_attribute'])
    expect(featureBindingAliases(sources[0].bindings)).toEqual(['功率KW', '功率 (kW)'])
  })

  it('adds and replaces aliases without changing the persisted binding schema', () => {
    const original = [
      { featureKey: 'rated_power', sourceKind: 'excel_attribute', sourceAttributeCode: '功率KW', priority: 10, active: true },
      { featureKey: 'rated_power', sourceKind: 'document_attribute', sourceAttributeCode: '额定功率', priority: 20, active: true }
    ]
    const merged = upsertFeatureBindingAliases(original, {
      featureKey: 'rated_power', sourceKind: 'excel_attribute', aliases: ['功率 (kW)', '功率kw']
    }, 'merge')

    expect(merged.filter((item) => item['sourceKind'] === 'excel_attribute').map((item) => item['sourceAttributeCode']))
      .toEqual(['功率KW', '功率 (kW)'])
    expect(merged[0]).toMatchObject({ priority: 10, confirmationPolicy: 'manual', active: true })

    const replaced = upsertFeatureBindingAliases(merged, {
      featureKey: 'rated_power', sourceKind: 'excel_attribute', aliases: ['输出功率']
    })
    expect(replaced.filter((item) => item['sourceKind'] === 'excel_attribute').map((item) => item['sourceAttributeCode']))
      .toEqual(['输出功率'])
    expect(replaced.some((item) => item['sourceKind'] === 'document_attribute')).toBe(true)
  })

  it('deletes only the selected source-type rule and validates empty aliases', () => {
    const bindings = [
      { featureKey: 'frame_size', sourceKind: 'excel_attribute', sourceAttributeCode: '机座号' },
      { featureKey: 'frame_size', sourceKind: 'document_attribute', sourceAttributeCode: '机座' },
      { featureKey: 'rated_power', sourceKind: 'excel_attribute', sourceAttributeCode: '功率KW' }
    ]

    expect(removeFeatureBindingSource(bindings, 'frame_size', 'excel_attribute')).toEqual([
      bindings[1], bindings[2]
    ])
    expect(() => upsertFeatureBindingAliases(bindings, {
      featureKey: 'frame_size', sourceKind: 'excel_attribute', aliases: [' ', '']
    })).toThrow('至少填写一个字段别名')
  })

  it('keeps an unconfigured drawing rule empty instead of inventing preview values', () => {
    const binding = { featureKey: 'frame_size', sourceKind: 'drawing_characteristic' }

    expect(hasConfiguredDrawingRule(binding)).toBe(false)
    expect(drawingRuleForm(binding)).toEqual({
      scope: '', reference: '', target: '', measurement: 'radius', exampleValue: '', unit: ''
    })
  })

  it('recognizes and restores a configured drawing rule', () => {
    const binding = {
      drawingLocator: {
        scope: '外形图 · 驱动端视图', reference: '输出轴中心', target: '从中心向外第 2 个同心圆',
        measurement: 'radius', exampleValue: 62.5, unit: 'mm'
      }
    }

    expect(hasConfiguredDrawingRule(binding)).toBe(true)
    expect(drawingRuleForm(binding)).toMatchObject({
      scope: '外形图 · 驱动端视图', reference: '输出轴中心', target: '从中心向外第 2 个同心圆',
      measurement: 'radius', exampleValue: '62.5', unit: 'mm'
    })
  })

  it('restores a persisted drawing source without inventing a preview file', () => {
    const binding = {
      drawingLocator: {
        sourceFile: {
          fileKey: 'super-bom/drawing-rules/auto-motor-drive-end.png',
          name: '汽车驱动电机驱动端.png', mimeType: 'image/png', size: 18_240, source: 'clipboard'
        }
      }
    }

    expect(hasDrawingSourceFile(binding)).toBe(true)
    expect(drawingSourceFile(binding)).toEqual({
      fileKey: 'super-bom/drawing-rules/auto-motor-drive-end.png',
      name: '汽车驱动电机驱动端.png', mimeType: 'image/png', size: 18_240, source: 'clipboard'
    })
    expect(hasDrawingSourceFile({ drawingLocator: {} })).toBe(false)
  })

  it('accepts browser-previewable image and PDF files and rejects unsupported input', () => {
    expect(normalizeDrawingSourceMimeType('汽车驱动电机图纸.pdf', '')).toBe('application/pdf')
    expect(validateDrawingSourceFile({ name: '汽车驱动电机图纸.png', type: 'image/png', size: 4_096 })).toBe('image/png')
    expect(() => validateDrawingSourceFile({ name: '汽车驱动电机图纸.svg', type: 'image/svg+xml', size: 4_096 })).toThrow('仅支持')
    expect(() => validateDrawingSourceFile({ name: '汽车驱动电机图纸.pdf', type: 'application/pdf', size: 25 * 1024 * 1024 + 1 })).toThrow('25 MB')
  })

  it('accepts only evidence-backed trial results and preserves diameter-to-radius derivation', () => {
    expect(drawingRuleTrialResult({
      status: 'matched', confidence: 'high',
      candidate: { value: 82.5, unit: 'mm', sourceMeasurement: 'diameter', derivation: 'Ø165 ÷ 2' },
      alternatives: [],
      evidence: [{ page: 1, location: '驱动端外圆', observedText: 'Ø165', rationale: '尺寸引线连接目标圆' }],
      message: '已找到唯一候选。'
    })).toMatchObject({
      status: 'matched', candidate: { value: 82.5, sourceMeasurement: 'diameter', derivation: 'Ø165 ÷ 2' },
      evidence: [{ page: 1, observedText: 'Ø165' }]
    })
    expect(drawingRuleTrialResult({
      status: 'matched', candidate: { value: 82.5, unit: 'mm', sourceMeasurement: 'radius' },
      alternatives: [], evidence: [], message: '没有证据。'
    })).toBeUndefined()
    expect(drawingRuleTrialResult({
      status: 'ambiguous', alternatives: [{ value: 80, unit: 'mm', sourceMeasurement: 'radius' }],
      evidence: [], message: '候选不足。'
    })).toBeUndefined()
  })

  it('parses durable trial execution references for the Workbench history', () => {
    expect(drawingRuleExecutionHistory([{
      id: 'record-1', trialId: 'trial-1', taskId: 'task-1', executionId: 'execution-1',
      conversationId: 'conversation-1', threadId: 'thread-1', sourceFileName: '驱动端.png',
      status: 'succeeded', resultStatus: 'matched', message: '已找到唯一候选。',
      startedAt: '2026-08-20T10:00:00.000Z', updatedAt: '2026-08-20T10:01:00.000Z', completedAt: '2026-08-20T10:01:00.000Z'
    }, { id: 'invalid' }])).toEqual([expect.objectContaining({
      trialId: 'trial-1', taskId: 'task-1', conversationId: 'conversation-1', status: 'succeeded', resultStatus: 'matched'
    })])
  })
})
