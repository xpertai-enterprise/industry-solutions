jest.mock('../../../document-bom/runtime/middleware-policy', () => ({ documentMiddlewarePolicy: jest.fn(async () => null) }))
jest.mock('@xpert-ai/plugin-sdk', () => ({
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  KnowledgebaseRuntimeCapability: Symbol.for('knowledgebase-runtime'),
  RequestContext: { currentTenantId: () => undefined, getOrganizationId: () => undefined },
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

jest.mock('@langchain/core/callbacks/dispatch', () => ({ dispatchCustomEvent: jest.fn(async () => undefined) }))

jest.mock('../../core/define-agent-tool', () => ({
  defineAgentTool: (handler: unknown, fields: { name: string }) => ({ ...fields, handler }),
  defineContextualCaseAgentTool: (handler: unknown, fields: { name: string }) => ({ ...fields, handler })
}))

import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import {
  BOM_LIFECYCLE_CAPABILITY_TOOL_NAMES,
  BOM_REQUIREMENT_BASELINE_COORDINATOR_TOOL_NAMES,
  BOM_REQUIREMENT_BASELINE_FEATURE,
  BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME,
  BOM_REQUIREMENT_BASELINE_MUTATION_TOOL_NAMES,
  BOM_REQUIREMENT_BASELINE_TOOL_NAMES,
  BOM_REQUIREMENT_EVIDENCE_RETRIEVAL_TOOL_NAMES
} from '../../../constants'
import { RequirementBaselineMiddleware } from './requirement-baseline.middleware'

describe('requirement baseline middleware', () => {
  const middleware = new RequirementBaselineMiddleware(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never
  )
  const context = {
    xpertId: 'xpert-1',
    agentKey: 'Agent_RequirementEvidenceSpecialist',
    conversationId: 'conversation-1'
  } as IAgentMiddlewareContext

  it('directly owns the complete requirement-only profile', async () => {
    const result = await middleware.createMiddleware({ mode: 'full' }, context)
    expect(middleware.meta.features).toEqual([BOM_REQUIREMENT_BASELINE_FEATURE])
    expect(middleware.meta.icon).toEqual(expect.objectContaining({ type: 'svg' }))
    expect(result.name).toBe(BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME)
    expect(result.tools?.map((tool) => tool.name)).toEqual(BOM_REQUIREMENT_BASELINE_TOOL_NAMES)
    expect(BOM_REQUIREMENT_BASELINE_TOOL_NAMES.filter((name) => BOM_LIFECYCLE_CAPABILITY_TOOL_NAMES.includes(name as never))).toEqual([])
    expect(result.tools?.map((tool) => tool.name)).not.toContain('bom_lifecycle_upsert_requirement')
    for (const tool of result.tools ?? []) {
      expect(tool.metadata?.toolName?.en_US).toEqual(expect.any(String))
      expect(tool.metadata?.toolName?.zh_Hans).toEqual(expect.any(String))
      expect(tool.metadata?.toolIcon).toBeUndefined()
      expect(tool.metadata?.middlewareIcon).toBeUndefined()
    }
  })

  it('requires changeSummary on every governed requirement mutation tool', async () => {
    const result = await middleware.createMiddleware({ mode: 'full' }, context)
    for (const name of BOM_REQUIREMENT_BASELINE_MUTATION_TOOL_NAMES) {
      const tool = result.tools?.find((item) => item.name === name)
      expect((tool?.schema as unknown as { shape?: Record<string, unknown> })?.shape).toHaveProperty('changeSummary')
    }
  })

  it('uses the same provider with distinct least-privilege coordinator and deep-retrieval profiles', async () => {
    const coordinator = await middleware.createMiddleware({ mode: 'coordinator' }, context)
    const retriever = await middleware.createMiddleware({ mode: 'deep_retrieval' }, context)
    const coordinatorNames = coordinator.tools?.map((tool) => tool.name)
    const retrieverNames = retriever.tools?.map((tool) => tool.name)

    expect(coordinator.name).toBe(BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME)
    expect(retriever.name).toBe(BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME)
    expect(coordinatorNames).toEqual(BOM_REQUIREMENT_BASELINE_COORDINATOR_TOOL_NAMES)
    expect(retrieverNames).toEqual(BOM_REQUIREMENT_EVIDENCE_RETRIEVAL_TOOL_NAMES)
    expect(coordinatorNames).toContain('bom_lifecycle_lock_baseline')
    expect(coordinatorNames).toContain('bom_lifecycle_start_requirement_supplement')
    expect(coordinatorNames).toContain('bom_lifecycle_get_requirement_supplement_diff')
    expect(coordinatorNames).not.toContain('bom_lifecycle_upsert_requirement_observation')
    expect(retrieverNames).toContain('bom_lifecycle_search_requirement_source_evidence')
    expect(retrieverNames).toContain('bom_lifecycle_upsert_requirement_observation')
    expect(retrieverNames).toContain('bom_lifecycle_finalize_requirement_source')
    expect(retrieverNames).not.toContain('bom_lifecycle_resolve_requirement_candidates')
    expect(BOM_REQUIREMENT_BASELINE_TOOL_NAMES).not.toContain('bom_lifecycle_review_requirement')
    expect(retrieverNames).not.toContain('bom_lifecycle_lock_baseline')
    expect(retrieverNames).not.toContain('bom_lifecycle_start_requirement_supplement')
  })

  it('requires an auditable Case id on every Case-scoped requirement tool call', async () => {
    const result = await middleware.createMiddleware({ mode: 'full' }, context)
    const listSources = result.tools?.find((tool) => tool.name === 'bom_lifecycle_list_sources')
    const diagnostics = result.tools?.find((tool) => tool.name === 'bom_lifecycle_get_requirement_extraction_diagnostics')
    const ensure = result.tools?.find((tool) => tool.name === 'bom_lifecycle_ensure_draft_baseline')
    const start = result.tools?.find((tool) => tool.name === 'bom_lifecycle_start_requirement_extraction')

    expect(listSources?.schema.safeParse({}).success).toBe(false)
    expect(diagnostics?.schema.safeParse({
      caseId: '11111111-1111-4111-8111-111111111111',
      baselineId: '22222222-2222-4222-8222-222222222222',
      runId: '33333333-3333-4333-8333-333333333333'
    }).success).toBe(true)
    expect(diagnostics?.schema.safeParse({
      caseId: '11111111-1111-4111-8111-111111111111',
      baselineId: '22222222-2222-4222-8222-222222222222'
    }).success).toBe(true)
    expect(ensure?.schema.safeParse({
      caseId: '11111111-1111-4111-8111-111111111111',
      expectedRevision: 1,
      changeSummary: '启动中性测试需求基线',
      idempotencyKey: 'start-neutral-baseline-1'
    }).success).toBe(true)
    expect(start?.schema.safeParse({
      caseId: '11111111-1111-4111-8111-111111111111',
      baselineId: '22222222-2222-4222-8222-222222222222',
      mode: 'test',
      changeSummary: '启动隔离测试提取 Run',
      idempotencyKey: 'start-neutral-extraction-1'
    }).success).toBe(true)
    expect(result.contextSchema).toBeDefined()
    expect(result.stateSchema).toBeDefined()
  })

  it('finalizes exactly one Observation and rejects batch-shaped input', async () => {
    const tool = await toolByName('bom_lifecycle_upsert_requirement_observation')
    const input = {
      caseId: '11111111-1111-4111-8111-111111111111',
      baselineId: '22222222-2222-4222-8222-222222222222',
      runId: '33333333-3333-4333-8333-333333333333',
      sourceDocumentId: '44444444-4444-4444-8444-444444444444',
      changeSummary: '保存并完成技术协议中的额定电压观察项',
      idempotencyKey: 'observation-rated-voltage-final-1',
      rawAttribute: '额定电压',
      suggestedRequirementKey: 'rated_voltage',
      rawValue: 400,
      rawUnit: 'V',
      polarity: 'asserted',
      visualExtractionRuleId: `visual_rule_${'a'.repeat(64)}`,
      evidence: { sourceType: 'technical_agreement', evidenceText: '额定电压 400 V' },
      finalizeSource: true
    }

    const parsed = tool.schema.safeParse(input)
    expect(parsed.success).toBe(true)
    expect(parsed.data?.finalizeSource).toBe(true)
    expect(parsed.data?.visualExtractionRuleId).toBe(`visual_rule_${'a'.repeat(64)}`)
    expect(tool.schema.safeParse({ ...input, observations: [input] }).success).toBe(false)
    const { finalizeSource: _finalizeSource, ...withoutFinalization } = input
    expect(tool.schema.safeParse(withoutFinalization).data?.finalizeSource).toBe(false)
  })

  it('requires bounded change metadata for governed exact-source searches', async () => {
    const tool = await toolByName('bom_lifecycle_search_requirement_source_evidence')
    const input = {
      caseId: '11111111-1111-4111-8111-111111111111',
      baselineId: '22222222-2222-4222-8222-222222222222',
      runId: '33333333-3333-4333-8333-333333333333',
      sourceDocumentId: '44444444-4444-4444-8444-444444444444',
      changeSummary: '检索当前技术协议中的额定功率与额定电压证据',
      idempotencyKey: 'search-source-required-fields-1',
      query: '额定功率 额定电压 rated power rated voltage',
      requirementKeys: ['rated_power', 'rated_voltage'],
      k: 8
    }

    expect(tool.schema.safeParse(input).success).toBe(true)
    const { changeSummary: _changeSummary, ...withoutSummary } = input
    expect(tool.schema.safeParse(withoutSummary).success).toBe(false)
    const { idempotencyKey: _idempotencyKey, ...withoutIdempotency } = input
    expect(tool.schema.safeParse(withoutIdempotency).success).toBe(false)
  })

  it('treats the 12-key search recommendation as non-blocking while retaining an absolute safety bound', async () => {
    const tool = await toolByName('bom_lifecycle_search_requirement_source_evidence')
    const input = {
      caseId: '11111111-1111-4111-8111-111111111111',
      baselineId: '22222222-2222-4222-8222-222222222222',
      runId: '33333333-3333-4333-8333-333333333333',
      sourceDocumentId: '44444444-4444-4444-8444-444444444444',
      changeSummary: '检索汽车驱动电机询价资料中的全部候选字段',
      idempotencyKey: 'search-source-all-auto-motor-fields-1',
      query: '汽车驱动电机完整技术参数与商务要求',
      requirementKeys: Array.from({ length: 40 }, (_, index) => `feature_${index + 1}`),
      k: 8
    }

    expect(tool.schema.safeParse(input).success).toBe(true)
    expect(tool.schema.safeParse({
      ...input,
      requirementKeys: Array.from({ length: 101 }, (_, index) => `feature_${index + 1}`)
    }).success).toBe(false)
  })

  it('normalizes nullable optional evidence anchors instead of rejecting an otherwise valid Observation', async () => {
    const tool = await toolByName('bom_lifecycle_upsert_requirement_observation')
    const result = tool.schema.safeParse({
      caseId: '11111111-1111-4111-8111-111111111111',
      baselineId: '22222222-2222-4222-8222-222222222222',
      runId: '33333333-3333-4333-8333-333333333333',
      sourceDocumentId: '44444444-4444-4444-8444-444444444444',
      changeSummary: '保存汽车驱动电机额定功率观察项',
      idempotencyKey: 'observation-nullable-evidence-anchor-1',
      rawAttribute: '额定功率',
      suggestedRequirementKey: 'rated_power',
      rawValue: 160,
      rawUnit: 'kW',
      recognitionConfidence: null,
      evidence: {
        sourceType: 'inquiry_form',
        evidenceText: '汽车驱动电机额定功率 160 kW',
        chunkId: null,
        snapshotRevision: null,
        page: null,
        recognitionConfidence: null
      }
    })

    expect(result.success).toBe(true)
    expect(result.data?.recognitionConfidence).toBeUndefined()
    expect((result.data?.evidence as Record<string, unknown>)?.snapshotRevision).toBeUndefined()
    expect((result.data?.evidence as Record<string, unknown>)?.page).toBeUndefined()
  })

  it('accepts compatible confidence text while normalizing every persisted confidence to 0..1 numbers', async () => {
    const tool = await toolByName('bom_lifecycle_upsert_requirement_observation')
    const result = tool.schema.safeParse({
      caseId: '11111111-1111-4111-8111-111111111111',
      baselineId: '22222222-2222-4222-8222-222222222222',
      runId: '33333333-3333-4333-8333-333333333333',
      sourceDocumentId: '44444444-4444-4444-8444-444444444444',
      changeSummary: '保存汽车驱动电机定子测温观察项',
      idempotencyKey: 'observation-compatible-confidence-1',
      rawAttribute: '定子测温元件',
      suggestedRequirementKey: 'stator_temperature_sensor',
      rawValue: 'PT100',
      recognitionConfidence: '0.92',
      agentMappingConfidence: '88%',
      evidence: {
        sourceType: 'technical_agreement',
        evidenceText: '定子测温元件 PT100',
        recognitionConfidence: '91%'
      }
    })

    expect(result.success).toBe(true)
    expect(result.data?.recognitionConfidence).toBe(0.92)
    expect(result.data?.agentMappingConfidence).toBe(0.88)
    expect((result.data?.evidence as Record<string, unknown>)?.recognitionConfidence).toBe(0.91)
  })

  it('rejects ambiguous or semantic confidence labels instead of guessing their canonical value', async () => {
    const tool = await toolByName('bom_lifecycle_upsert_requirement_observation')
    const base = {
      caseId: '11111111-1111-4111-8111-111111111111',
      baselineId: '22222222-2222-4222-8222-222222222222',
      runId: '33333333-3333-4333-8333-333333333333',
      sourceDocumentId: '44444444-4444-4444-8444-444444444444',
      changeSummary: '保存汽车驱动电机定子测温观察项',
      idempotencyKey: 'observation-invalid-confidence-1',
      rawAttribute: '定子测温元件',
      rawValue: 'PT100',
      evidence: { sourceType: 'technical_agreement', evidenceText: '定子测温元件 PT100' }
    }

    expect(tool.schema.safeParse({ ...base, recognitionConfidence: '92' }).success).toBe(false)
    expect(tool.schema.safeParse({ ...base, recognitionConfidence: 'high' }).success).toBe(false)
    expect(tool.schema.safeParse({ ...base, recognitionConfidence: '' }).success).toBe(false)
  })

  it('bounds folder coverage and folds visual candidate controls into exact-source search', async () => {
    const scopeTool = await toolByName('bom_lifecycle_search_requirement_scope_evidence')
    const sourceTool = await toolByName('bom_lifecycle_search_requirement_source_evidence')
    const base = {
      caseId: '11111111-1111-4111-8111-111111111111',
      baselineId: '22222222-2222-4222-8222-222222222222',
      runId: '33333333-3333-4333-8333-333333333333',
      changeSummary: '检查 Case 与客户共享目录中的防护等级证据覆盖',
      idempotencyKey: 'search-scope-protection-grade-1',
      query: '防护等级 protection grade',
      requirementKeys: ['protection_grade']
    }

    expect(scopeTool.schema.safeParse({ ...base, k: 20 }).success).toBe(true)
    expect(sourceTool.schema.safeParse({
      ...base,
      sourceDocumentId: '44444444-4444-4444-8444-444444444444',
      includeVisualAssets: 'auto',
      maxVisualAssets: 6
    }).success).toBe(true)
    expect(sourceTool.schema.safeParse({
      ...base,
      sourceDocumentId: '44444444-4444-4444-8444-444444444444',
      includeVisualAssets: 'never',
      maxVisualAssets: 7
    }).success).toBe(false)
    expect(BOM_REQUIREMENT_BASELINE_TOOL_NAMES).not.toContain('bom_lifecycle_prepare_requirement_visual_review')
  })

  it('accepts a drawing-rule Observation only after the same execution viewed its governed visual asset', async () => {
    const extraction = { upsertObservation: jest.fn(async (input) => input) }
    const subject = new RequirementBaselineMiddleware(
      {} as never,
      {} as never,
      {} as never,
      extraction as never,
      {} as never,
      {} as never
    )
    const result = await subject.createMiddleware({ mode: 'deep_retrieval' }, context)
    const observationTool = result.tools?.find((item) => item.name === 'bom_lifecycle_upsert_requirement_observation') as unknown as {
      handler: (input: Record<string, unknown>, config: Record<string, unknown>) => Promise<string>
    }
    const input = {
      caseId: '11111111-1111-4111-8111-111111111111',
      baselineId: '22222222-2222-4222-8222-222222222222',
      runId: '33333333-3333-4333-8333-333333333333',
      sourceDocumentId: '44444444-4444-4444-8444-444444444444',
      changeSummary: '保存任意图纸规则字段观察项',
      idempotencyKey: 'generic-drawing-rule-visual-1',
      rawAttribute: '壳体基准圆直径',
      suggestedRequirementKey: 'frame_radius',
      rawValue: 42.5,
      rawUnit: 'mm',
      visualExtractionRuleId: `visual_rule_${'a'.repeat(64)}`,
      evidence: {
        sourceType: 'drawing',
        evidenceText: 'A-A 截面标注 Ø85，按规则换算半径为 42.5 mm',
        locator: { visualAssetId: 'visual-page-1' }
      }
    }

    await expect(observationTool.handler(input, {})).rejects.toThrow('actual knowledge_document_view_images call')

    await result.wrapModelCall?.({
      tools: [],
      messages: [{
        name: 'knowledge_document_view_images',
        content: JSON.stringify({ images: [{
          visualAssetId: 'visual-page-1',
          sourceDocumentId: input.sourceDocumentId,
          knowledgeDocumentId: 'knowledge-document-1',
          page: 1,
          sourceBlockIds: ['block-1'],
          sha256: 'b'.repeat(64),
          width: 3976,
          height: 2812
        }] })
      }]
    } as never, async () => ({}) as never)

    await observationTool.handler(input, {
      metadata: { tool_call_id: 'tool-call-1' },
      configurable: {
        thread_id: 'thread-1',
        executionId: 'execution-child-1',
        rootExecutionId: 'execution-root-1',
        taskId: 'task-1'
      }
    })
    expect(extraction.upsertObservation).toHaveBeenCalledWith(expect.objectContaining({
      evidence: expect.objectContaining({
        knowledgeDocumentId: 'knowledge-document-1',
        page: 1,
        locator: expect.objectContaining({
          visualAssetId: 'visual-page-1',
          visualConfirmation: expect.objectContaining({
            tool: 'knowledge_document_view_images',
            sha256: 'b'.repeat(64)
          })
        }),
        agentContext: {
          xpertId: 'xpert-1',
          agentKey: 'Agent_RequirementEvidenceSpecialist',
          conversationId: 'conversation-1',
          threadId: 'thread-1',
          executionId: 'execution-child-1',
          rootExecutionId: 'execution-root-1',
          taskId: 'task-1',
          toolCallId: 'tool-call-1',
          toolName: 'bom_lifecycle_upsert_requirement_observation'
        }
      })
    }))
  })

  async function toolByName(name: string) {
    const result = await middleware.createMiddleware({ mode: 'full' }, context)
    const tool = result.tools?.find((item) => item.name === name) as unknown as {
      schema: { safeParse: (input: unknown) => { success: boolean; data?: Record<string, unknown> } }
    }
    if (!tool) throw new Error(`Missing tool: ${name}`)
    return tool
  }
})

it('keeps the managed KB boundary in the evidence model hook and outside its workflow', async () => {
  const { documentMiddlewarePolicy } = await import('../../../document-bom/runtime/middleware-policy')
  const context = { xpertId: 'xpert-auto', agentKey: 'Agent_RequirementEvidenceSpecialist', workspaceId: 'workspace-auto',
    runtime: { capabilities: { get: () => ({ get: async () => ({ id: 'kb-source', description: '[xpert-managed:bom_lifecycle_four_layer;workspace:workspace-auto;key:source]' }) }) } } }
  const provider = new RequirementBaselineMiddleware({} as never, {} as never, {} as never, {} as never, {} as never, {} as never)
  for (const policy of [null, { nodeKey: 'product-features' }]) {
    ;(documentMiddlewarePolicy as jest.Mock).mockResolvedValueOnce(policy)
    const middleware = await provider.createMiddleware({ mode: 'full' }, context as never)
    const handler = jest.fn(async request => request)
    await middleware.wrapModelCall!({ tools: [{ name: 'retriever-kb-source' }], messages: [] } as never, handler as never)
    expect(handler.mock.calls[0][0].tools).toEqual([])
    const invoke = jest.fn()
    const result = await middleware.wrapToolCall!({ toolCall: { id: 'raw-auto', name: 'retriever-kb-source', args: {} } } as never, invoke as never)
    expect(String((result as { content: unknown }).content)).toContain('managed_knowledge_requires_governed_tool')
    expect(invoke).not.toHaveBeenCalled()
  }
})
