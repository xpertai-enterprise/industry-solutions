import {
  bomLifecycleRequestContextSchema,
  buildBomLifecycleViewContextPrompt,
  readBomLifecycleRuntimeContext,
  resolveBomLifecycleCaseId
} from './bom-lifecycle-runtime-context'

const selectedCaseId = '11111111-1111-4111-8111-111111111111'

describe('BOM lifecycle runtime context', () => {
  const context = {
    bomLifecycleFlow: {
      currentCase: {
        caseId: selectedCaseId,
        caseNo: 'CASE-001',
        title: 'Neutral motor project',
        customerCode: 'CUST-001',
        productFamily: 'MOTOR-PLATFORM-A',
        stage: 'requirement_baseline',
        status: 'active',
        revision: 7
      },
      currentView: {
        viewKey: 'bom_lifecycle_flow',
        selectedNodeId: 'requirement-baseline',
        activeWorkspaceId: 'requirement-baseline'
      }
    },
    env: {
      workspaceId: 'workspace-1',
      xpertId: 'assistant-1',
      bomLifecycleCaseId: selectedCaseId
    }
  }

  it('accepts the complete host request context without rejecting unrelated host env fields', () => {
    expect(bomLifecycleRequestContextSchema.safeParse(context).success).toBe(true)
    expect(readBomLifecycleRuntimeContext({ configurable: { context } })).toEqual(context)
  })

  it.each([null, { workingDirectory: '/automotive-workspace' }])('reads business task context alongside native sandbox context: %j', sandbox => {
    const task = {
      ...context,
      caseId: selectedCaseId,
      nodeKey: 'document-products',
      allowedAgentToolNames: ['bom_lifecycle_document_save_product_rows'],
      documentBomExecution: { caseId: selectedCaseId, nodeKey: 'document-products', operationId: 'intake-1' }
    }
    const runtime = { context: { sandbox }, configurable: { context: task, runtimeState: { caseId: 'stale-case' } } }
    expect(readBomLifecycleRuntimeContext(runtime)).toEqual(task)
    expect(resolveBomLifecycleCaseId(undefined, runtime)).toBe(selectedCaseId)
    expect(buildBomLifecycleViewContextPrompt(runtime)).toContain(selectedCaseId)
  })

  it('keeps an explicitly empty business context from inheriting stale native or graph state', () => {
    expect(readBomLifecycleRuntimeContext({ context, configurable: { context: {}, runtimeState: context } })).toEqual({})
  })

  it('prefers an explicit Case and otherwise resolves the selected extension-view Case', () => {
    const explicitCaseId = '22222222-2222-4222-8222-222222222222'
    expect(resolveBomLifecycleCaseId(explicitCaseId, { configurable: { context } })).toBe(explicitCaseId)
    expect(resolveBomLifecycleCaseId(undefined, { configurable: { context } })).toBe(selectedCaseId)
    expect(resolveBomLifecycleCaseId(undefined, { context })).toBe(selectedCaseId)
    expect(resolveBomLifecycleCaseId(undefined, { configurable: { runtimeState: context } })).toBe(selectedCaseId)
  })

  it('resolves task-oriented flat and bomLifecycle Case contexts', () => {
    expect(resolveBomLifecycleCaseId(undefined, { context: { caseId: selectedCaseId } })).toBe(selectedCaseId)
    expect(resolveBomLifecycleCaseId(undefined, { configurable: { context: { bomLifecycle: { caseId: selectedCaseId } } } })).toBe(selectedCaseId)
  })

  it('fails with an actionable message when neither input nor View context identifies a Case', () => {
    expect(() => resolveBomLifecycleCaseId(undefined, { configurable: { context: {} } }))
      .toThrow('Select a Case in the BOM Lifecycle Flow view or provide caseId explicitly')
  })

  it('injects only compact locator fields and excludes user-controlled descriptive text', () => {
    const prompt = buildBomLifecycleViewContextPrompt(context)
    expect(prompt).toContain(selectedCaseId)
    expect(prompt).toContain('CASE-001')
    expect(prompt).toContain('requirement-baseline')
    expect(prompt).not.toContain('Neutral motor project')
    expect(prompt).not.toContain('CUST-001')
    expect(prompt).not.toContain('MOTOR-PLATFORM-A')
    expect(prompt).toContain('locator')
  })
})

it('maps the generic pipeline locator only for this plugin and drops old Case selection', () => {
  const id = '11111111-1111-4111-8111-111111111111'
  const context = { projectPipeline: { projectId: id, instanceId: id, roundId: id, historical: false,
    ownerRef: 'bom_lifecycle.pipeline@1', subject: { resolverRef: 'bom_lifecycle.case@1', objectKey: id }, node: { key: 'requirement-baseline', expansionKey: id } } }
  expect(resolveBomLifecycleCaseId(undefined, { configurable: { context } })).toBe(id)
  expect(buildBomLifecycleViewContextPrompt(context)).toContain('requirement-baseline')
  expect(readBomLifecycleRuntimeContext({ projectPipeline: { ...context.projectPipeline, ownerRef: 'another.pipeline@1' } }).bomLifecycleFlow).toBeUndefined()
  expect(readBomLifecycleRuntimeContext({ configurable: { context: {} }, context }).bomLifecycleFlow).toBeUndefined()
})
