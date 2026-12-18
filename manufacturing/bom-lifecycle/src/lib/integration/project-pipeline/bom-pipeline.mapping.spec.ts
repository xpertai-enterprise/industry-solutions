jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { randomUUID } from 'node:crypto'
import { projectPipelineStatistics, isProjectPipelineApplicable, projectPipelineDefinitionSchema } from '@xpert-ai/contracts'
import { findDocumentBlueprint, DOCUMENT_BOM_BLUEPRINTS } from '../../document-bom/blueprints'
import { BOM_CASE_PROJECT_TYPE } from '../../project-type'
import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import { FlowCaseProjectionService } from '../../application/flow/flow-case-projection.service'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, LifecycleCaseProductEntity } from '../../document-bom/runtime/document-bom.entities'
import { projectDocumentProducts } from '../../document-bom/runtime/document-flow-projection'
import { LifecycleAgentExecutionEntity, CaseMasterDataContextEntity, MaterialCreationRequestEntity } from '../../infrastructure/entities'
import { contextView } from '../../application/nodes/master-data-context/case-master-data-context.service'
import { bomPipelineDefinition, bomPipelineSnapshot } from './bom-pipeline.mapping'
import { bomPipelineInputDigest } from './bom-pipeline-input'

const registry = new FlowTemplateRegistry(), projector = new FlowCaseProjectionService(registry)
function overview(key: string, version: number): Parameters<FlowCaseProjectionService['project']>[0] {
  return { id: randomUUID(), caseNo: 'AUTO-PIPELINE-001', caseType: registry.require(key, version).caseType, stage: 'inquiry_draft',
    revision: 1, flowTemplateKey: key, flowTemplateVersion: version,
    counts: { sourceCount: 0, requirementCount: 0, bomLineCount: 0, openMaterialRequestCount: 0 }, references: {}, artifacts: {} }
}

it('includes the frozen Case model and ontology in legacy baseline input versions', () => {
  const source = overview('full_lifecycle', 4), flow = projector.project(source)
  const context = Object.assign(new CaseMasterDataContextEntity(), { id: randomUUID(), caseId: source.id,
    superBomVersionId: randomUUID(), superBomContentHash: 'a'.repeat(64), selectionReason: '汽车合成验收' })
  const digest = () => bomPipelineInputDigest(source, [], [], [], contextView(context))
  const original = digest()
  context.selectionReason = '汽车合成验收说明更新'
  expect(digest()).toBe(original)
  context.superBomContentHash = 'b'.repeat(64)
  const first = bomPipelineSnapshot({ caseId: source.id, title: source.caseNo, flow,
    definition: bomPipelineDefinition(registry, flow), inputDigest: original, executions: [] })
  const next = bomPipelineSnapshot({ caseId: source.id, title: source.caseNo, flow,
    definition: first.definition, inputDigest: digest(), executions: [], previous: first })
  expect(next.round.sequence).toBe(first.round.sequence + 1)
  const modelOnly = digest()
  context.ontologyResourceId = 'synthetic-automotive'; context.ontologyDefinitionId = randomUUID(); context.ontologyContentHash = 'c'.repeat(64)
  expect(digest()).not.toBe(modelOnly)
  context.caseId = randomUUID()
  expect(digest).toThrow('冻结模型')
})

it.each(registry.listOptions().map(item => [item.value, item.version] as const))('exports %s@%s from its original catalog without losing dependencies or hidden lanes', (key, version) => {
  const source = overview(key, version), flow = projector.project(source)
  const definition = projectPipelineDefinitionSchema.parse(bomPipelineDefinition(registry, flow))
  expect(definition.projectTypes).toEqual([BOM_CASE_PROJECT_TYPE])
  expect(definition.version).toBe(`${version}.2.0`)
  expect(isProjectPipelineApplicable(definition, BOM_CASE_PROJECT_TYPE)).toBe(true)
  expect(isProjectPipelineApplicable(definition, { applicationKey: 'platform', projectTypeKey: 'general' })).toBe(false)
  expect(isProjectPipelineApplicable(definition, { ...BOM_CASE_PROJECT_TYPE, projectTypeKey: 'other' })).toBe(false)
  const document = findDocumentBlueprint(key, version)
  if (document?.pipelineLayout) {
    const data = { document: Object.assign(new DocumentBomCaseEntity(), { caseId: source.id, kind: document.kind, productsConfirmed: false }), products: [], artifacts: [], requests: [] }
    const snapshot = bomPipelineSnapshot({ caseId: source.id, title: source.caseNo, definition, flow, document: data, inputDigest: 'a'.repeat(64), executions: [] })
    expect(snapshot.nodes.map(n => n.nodeKey)).toEqual(['document-intake', 'document-products', 'confirm-product-list', 'case-complete'])
    expect(snapshot.nodes.map(n => n.kind)).toEqual(['work', 'work', 'human_gate', 'terminal'])
    expect(snapshot.definition.stages).toHaveLength(5)
    return
  }
  const projected = bomPipelineSnapshot({ caseId: source.id, title: source.caseNo, definition, flow, inputDigest: 'a'.repeat(64), executions: [] })
  expect(projected.nodes.map(node => node.nodeKey)).toEqual(registry.require(key, version).nodeKeys)
  expect(projected.edges.map(edge => [edge.from, edge.to])).toEqual(flow.edges.map(edge => [edge.from, edge.to]))
  expect(projected.nodes.filter(node => node.kind === 'router' || node.kind === 'terminal').every(node => node.laneKey === null)).toBe(true)
})

function documentFixture() {
  const source = overview('contract_document_to_bom', 1)
  const document = Object.assign(new DocumentBomCaseEntity(), { caseId: source.id, kind: 'contract', productsConfirmed: true })
  const product = (lineNo: string, phase: string) => Object.assign(new LifecycleCaseProductEntity(), {
    id: randomUUID(), caseId: source.id, lineNo, phase, input: { name: `电机 ${lineNo}` }, artifacts: {}, blockers: []
  })
  const reuse = product('1', 'reused'), change = product('2', 'change_approved')
  reuse.artifacts = { features: randomUUID(), match: randomUUID(), reuse: randomUUID() }
  change.artifacts = { features: randomUUID(), match: randomUUID(), plan: randomUUID() }
  const artifacts = [Object.assign(new DocumentBomArtifactEntity(), { id: reuse.artifacts.reuse, productLineId: reuse.id,
    kind: 'reuse', revision: 2, contentHash: 'b'.repeat(64), payload: {} })]
  const products = [reuse, change], flow = projector.project({ ...source, documentBom: projectDocumentProducts(document, products, [], [], artifacts) })
  return { source, reuse, change, flow, document: { document, products, artifacts, requests: [] } }
}

it('supersedes a round when its frozen model is rebound while preserving attempts and ignoring downstream changes', () => {
  const f = documentFixture()
  const context = Object.assign(new DocumentBomArtifactEntity(), { id: randomUUID(), caseId: f.source.id,
    productLineId: f.change.id, kind: 'context', contentHash: 'a'.repeat(64) })
  f.change.artifacts.context = context.id
  const digest = () => bomPipelineInputDigest(f.source, [], f.document.products, [context])
  const firstDigest = digest()
  const attempt = Object.assign(new LifecycleAgentExecutionEntity(), { id: randomUUID(), productLineId: f.change.id,
    nodeKey: 'product-features', status: 'succeeded', createdAt: new Date() })
  const input = { caseId: f.source.id, title: f.source.caseNo, definition: bomPipelineDefinition(registry, f.flow),
    flow: f.flow, document: f.document, executions: [attempt] }
  const first = bomPipelineSnapshot({ ...input, inputDigest: firstDigest })
  f.change.artifacts.plan = randomUUID()
  f.change.revision = 50
  expect(digest()).toBe(firstDigest)
  context.id = randomUUID(); context.contentHash = 'b'.repeat(64); f.change.artifacts.context = context.id
  const rebound = bomPipelineSnapshot({ ...input, previous: first, inputDigest: digest() })
  expect(rebound.round).toMatchObject({ sequence: 2, generation: 2, supersedesKey: first.round.key })
  expect(rebound.tasks.flatMap(task => task.executions).map(item => item.key)).toEqual([attempt.id])
  expect(bomPipelineSnapshot({ ...input, previous: rebound, inputDigest: digest() }).round).toEqual(rebound.round)
})

it.each(['missing', 'wrong_case', 'wrong_product', 'wrong_kind', 'missing_hash'])('refuses an unavailable frozen model input: %s', kind => {
  const f = documentFixture(), context = Object.assign(new DocumentBomArtifactEntity(), { id: randomUUID(),
    caseId: f.source.id, productLineId: f.change.id, kind: 'context', contentHash: 'a'.repeat(64) })
  f.change.artifacts.context = context.id
  if (kind === 'wrong_case') context.caseId = randomUUID()
  if (kind === 'wrong_product') context.productLineId = randomUUID()
  if (kind === 'wrong_kind') context.kind = 'features'
  if (kind === 'missing_hash') context.contentHash = ''
  expect(() => bomPipelineInputDigest(f.source, [], f.document.products, kind === 'missing' ? [] : [context])).toThrow('冻结模型')
})

it('offers node workspace entry only when the host explicitly advertises support', () => {
  const f = documentFixture()
  const input = { caseId: f.source.id, title: f.source.caseNo, definition: bomPipelineDefinition(registry, f.flow),
    flow: f.flow, document: f.document, inputDigest: 'a'.repeat(64), executions: [] }
  expect(bomPipelineSnapshot(input).nodes.every(node => !node.navigation)).toBe(true)
  const enabled = bomPipelineSnapshot({ ...input, nodeApplicationEntry: true })
  expect(enabled.nodes.filter(node => node.kind === 'human_gate').every(node => node.navigation?.kind === 'project_application')).toBe(true)
  expect(enabled.nodes.filter(node => ['router', 'terminal'].includes(node.kind) && node.expansionKey !== f.source.id).every(node => node.navigation?.kind === 'project_application')).toBe(true)
  expect(enabled.nodes.find(node => node.nodeKey === 'case-complete')?.navigation).toBeUndefined()
})

it('offers the same opt-in workspace entry for original Case task nodes without adding entries to routers', () => {
  const source = overview('full_lifecycle', 4), flow = projector.project(source)
  const input = { caseId: source.id, title: source.caseNo, flow, definition: bomPipelineDefinition(registry, flow), inputDigest: 'a'.repeat(64), executions: [] }
  expect(bomPipelineSnapshot(input).nodes.every(node => !node.navigation)).toBe(true)
  const nodes = bomPipelineSnapshot({ ...input, nodeApplicationEntry: true }).nodes
  expect(nodes.find(node => node.nodeKey === 'requirement-baseline')?.navigation?.kind).toBe('project_application')
  expect(nodes.filter(node => node.kind === 'router' || node.kind === 'terminal').every(node => !node.navigation)).toBe(true)
})

it('exposes the actual locked BOM and validation revisions instead of a nonexistent lock artifact kind', () => {
  const f = documentFixture()
  f.change.phase = 'locked'
  for (const kind of ['bom', 'validation'] as const) {
    const id = randomUUID(); f.change.artifacts[kind] = id
    f.document.artifacts.push(Object.assign(new DocumentBomArtifactEntity(), { id, productLineId: f.change.id,
      kind, revision: 3, contentHash: 'd'.repeat(64), payload: kind === 'bom' ? { lockedAt: new Date().toISOString() } : {} }))
  }
  const snapshot = bomPipelineSnapshot({ caseId: f.source.id, title: f.source.caseNo, definition: bomPipelineDefinition(registry, f.flow),
    flow: f.flow, document: f.document, inputDigest: 'a'.repeat(64), executions: [] })
  const node = snapshot.nodes.find(node => node.nodeKey === 'product-bom-lock' && node.expansionKey === f.change.id)!
  expect(node.evidence.map(ref => [ref.schemaRef, ref.objectKey])).toEqual([
    ['bom_lifecycle.bom@1', f.change.artifacts.bom], ['bom_lifecycle.validation@1', f.change.artifacts.validation]
  ])
})

it('expands products with independent routes and immutable evidence; a successful attempt does not approve BOM work', () => {
  const f = documentFixture(), attempt = Object.assign(new LifecycleAgentExecutionEntity(), {
    id: randomUUID(), productLineId: f.change.id, nodeKey: 'product-bom-draft', status: 'succeeded', createdAt: new Date(), executionId: randomUUID()
  })
  const input = { caseId: f.source.id, title: f.source.caseNo, definition: bomPipelineDefinition(registry, f.flow), flow: f.flow,
    inputDigest: 'a'.repeat(64), executions: [attempt], document: f.document }
  const projected = bomPipelineSnapshot(input)
  const key = (node: string, productId: string) => JSON.stringify([node, productId])
  // Assistant drafting does not replace the domain's human completion gate.
  expect(projected.nodes.find(node => node.key === key('product-pbom-match', f.change.id))?.kind).toBe('human_gate')
  expect(projected.nodes.find(node => node.key === key('product-bom-draft', f.reuse.id))?.state.applicability).toBe('excluded')
  expect(projected.nodes.find(node => node.key === key('product-bom-draft', f.change.id))?.state)
    .toMatchObject({ lifecycle: 'active', runtime: 'succeeded', readiness: 'ready' })
  expect(projected.edges.find(edge => edge.from === key('product-change-router', f.reuse.id) && edge.outcome === 'reuse_approved')?.selection).toBe('selected')
  expect(projected.edges.find(edge => edge.from === key('product-change-router', f.change.id) && edge.outcome === 'change_approved')?.selection).toBe('selected')
  expect(projected.nodes.find(node => node.key === key('product-change-review', f.reuse.id))?.evidence)
    .toEqual([expect.objectContaining({ objectKey: f.reuse.artifacts.reuse, version: '2', digest: 'b'.repeat(64) })])
  expect(projected.tasks.find(task => task.key === key('product-bom-draft', f.change.id))?.status).not.toBe('done')
  const unchanged = bomPipelineSnapshot({ ...input, previous: projected })
  expect(unchanged.round).toEqual(projected.round)
  const updated = bomPipelineSnapshot({ ...input, previous: projected, inputDigest: 'c'.repeat(64) })
  expect(updated.round).toMatchObject({ sequence: 2, generation: 2, supersedesKey: projected.round.key })
  expect(updated.run.key).toBe(projected.run.key)
})

it('keeps execution identities and attempt ordinals after a failed attempt and creates a new Run only after completed work reopens', () => {
  const f = documentFixture(), attempt = Object.assign(new LifecycleAgentExecutionEntity(), {
    id: randomUUID(), productLineId: f.change.id, nodeKey: 'product-bom-draft', status: 'failed', createdAt: new Date(), executionId: randomUUID()
  })
  const input = { caseId: f.source.id, title: f.source.caseNo, definition: bomPipelineDefinition(registry, f.flow), flow: f.flow,
    inputDigest: 'a'.repeat(64), executions: [attempt], document: f.document }
  const first = bomPipelineSnapshot(input)
  const retry = Object.assign(new LifecycleAgentExecutionEntity(), { ...attempt, id: randomUUID(), executionId: randomUUID(), status: 'unknown', createdAt: new Date(Date.now() + 1000) })
  const second = bomPipelineSnapshot({ ...input, previous: first, executions: [retry, attempt] })
  expect(second.tasks.find(task => task.executions.length)?.executions.map(attempt => [attempt.attempt, attempt.status])).toEqual([[1, 'failed'], [2, 'queued']])
  const done = bomPipelineSnapshot({ ...input, previous: second, flow: { ...f.flow, flowStatus: 'completed' } })
  const reopened = bomPipelineSnapshot({ ...input, previous: done })
  expect(reopened.run.key).not.toBe(done.run.key)
  expect(reopened.round.sequence).toBe(1)
})

it('pins old Cases to their existing definition and enables actions only on a newly created Case', () => {
  const source = overview('full_lifecycle', 4), flow = projector.project(source), definition = bomPipelineDefinition(registry, flow)
  const input = { caseId: source.id, title: source.caseNo, flow, inputDigest: 'a'.repeat(64), executions: [], definition }
  const fresh = bomPipelineSnapshot(input)
  expect(fresh.definition.version).toBe('4.2.0')
  expect(fresh.definition.actionRefs).toEqual(['bom_lifecycle.run_node@1'])
  const legacy = { ...fresh, definition: { ...definition, version: '4.0.0', actionRefs: undefined } }
  const updated = bomPipelineSnapshot({ ...input, previous: legacy })
  expect(updated.definition).toEqual(legacy.definition)
  expect(updated.run.key).toBe(legacy.run.key)
})

it('replays round lineage and recovers skipped or legacy unacknowledged producer snapshots from the host checkpoint', () => {
  const source = overview('contract_document_to_bom', 1), flow = projector.project(source)
  const base = { caseId: source.id, title: source.caseNo, definition: bomPipelineDefinition(registry, flow), flow, executions: [] }
  const first = bomPipelineSnapshot({ ...base, inputDigest: 'a'.repeat(64) })
  const second = bomPipelineSnapshot({ ...base, inputDigest: 'b'.repeat(64), previous: first })
  const replay = bomPipelineSnapshot({ ...base, inputDigest: 'b'.repeat(64), previous: second })
  expect(replay.round).toEqual(second.round)
  const checkpoint = { sourceEpoch: first.sourceEpoch, sourceSequence: first.sourceSequence, run: first.run, round: first.round }
  const third = bomPipelineSnapshot({ ...base, inputDigest: 'c'.repeat(64), previous: second, checkpoint })
  expect(third.round).toMatchObject({ sequence: 3, supersedesKey: first.round.key })
  const legacy = { ...third, round: { ...third.round, supersedesKey: undefined } }
  const recovered = bomPipelineSnapshot({ ...base, inputDigest: 'c'.repeat(64), previous: legacy, checkpoint })
  expect(recovered.round).toEqual(third.round)
  const advanced = { sourceEpoch: second.sourceEpoch, sourceSequence: second.sourceSequence, run: second.run, round: second.round }
  const rebased = bomPipelineSnapshot({ ...base, inputDigest: 'c'.repeat(64), previous: recovered, checkpoint: advanced })
  expect(rebased.round).toMatchObject({ key: third.round.key, sequence: 3, supersedesKey: second.round.key })
  expect(() => bomPipelineSnapshot({ ...base, inputDigest: 'c'.repeat(64), previous: third,
    checkpoint: { ...checkpoint, sourceEpoch: randomUUID() } })).toThrow('checkpoint')
})

it('projects reserved attempts without linking a not-yet-created native conversation', () => {
  const source = overview('contract_document_to_bom', 1), flow = projector.project(source)
  const base = { caseId: source.id, title: source.caseNo, definition: bomPipelineDefinition(registry, flow), flow, inputDigest: 'a'.repeat(64) }
  const attempt = Object.assign(new LifecycleAgentExecutionEntity(), { id: randomUUID(), nodeKey: 'document-products',
    executionId: randomUUID(), conversationId: randomUUID(), threadId: randomUUID(), createdAt: new Date() })
  for (const status of ['queued', 'unknown', 'failed'] as const) {
    const projected = bomPipelineSnapshot({ ...base, executions: [Object.assign(attempt, { status })] })
    const saved = projected.tasks.find(task => task.key === 'document-products')!.executions[0]
    expect(saved.key).toBe(attempt.id)
    expect(saved.agentExecutionId).toBeUndefined(); expect(saved.conversationId).toBeUndefined(); expect(saved.threadId).toBeUndefined()
  }
  const confirmed = bomPipelineSnapshot({ ...base, executions: [Object.assign(attempt, { status: 'failed', taskId: randomUUID() })] })
  expect(confirmed.tasks.find(task => task.key === 'document-products')!.executions[0])
    .toMatchObject({ key: attempt.id, agentExecutionId: attempt.executionId, conversationId: attempt.conversationId, threadId: attempt.threadId })
})

it('projects planned role assignments before execution and never rewrites the actual executor', () => {
  const source = overview('full_lifecycle', 4), flow = projector.project(source)
  const node = flow.nodes.find(node => node.nodeKey === 'source-package')!, assigned = randomUUID(), actual = randomUUID()
  const base = { caseId: source.id, title: source.caseNo, definition: bomPipelineDefinition(registry, flow), flow, inputDigest: 'a'.repeat(64) }
  const assignments = new Map([[node.executionProfileKey, assigned]])
  const pending = bomPipelineSnapshot({ ...base, assignments, executions: [] })
  expect(pending.tasks.find(task => task.key === node.nodeKey)).toMatchObject({ assigneeXpertId: assigned, executions: [] })
  const attempt = Object.assign(new LifecycleAgentExecutionEntity(), { id: randomUUID(), nodeKey: node.nodeKey,
    executorXpertId: actual, status: 'succeeded', createdAt: new Date() })
  const executed = bomPipelineSnapshot({ ...base, previous: pending, assignments, executions: [attempt] })
  expect(executed.tasks.find(task => task.key === node.nodeKey)).toMatchObject({ assigneeXpertId: assigned, executions: [{ xpertId: actual }] })
  const removed = bomPipelineSnapshot({ ...base, previous: executed, assignments: new Map(), executions: [attempt] })
  expect(removed.tasks.find(task => task.key === node.nodeKey)?.assigneeXpertId).toBeUndefined()
  expect(removed.tasks.find(task => task.key === node.nodeKey)?.executions[0].xpertId).toBe(actual)
  expect(executed.tasks.find(task => task.key === node.nodeKey)?.assigneeXpertId).toBe(assigned)
})


it('projects configured condition labels without changing route keys or selection', () => {
  const source = overview('full_lifecycle', 4), flow = projector.project(source)
  const input = { caseId: source.id, title: source.caseNo, flow, definition: bomPipelineDefinition(registry, flow), inputDigest: 'a'.repeat(64), executions: [] }
  const snapshot = bomPipelineSnapshot(input)
  expect(snapshot.edges.find(edge => edge.outcome === 'new_material_required')?.label).toBe('需要新物料')
  expect(snapshot.edges.find(edge => edge.outcome === 'new_material_not_required')?.label).toBe('无需新物料')
  const branch = flow.edges.find(edge => edge.conditionKey === 'new_material_required')!
  branch.label = { zh_Hans: '创建汽车电动机物料', en_US: 'Create motor material' }
  const customized = bomPipelineSnapshot(input)
  expect(customized.edges.find(edge => edge.outcome === 'new_material_required')).toEqual({
    ...snapshot.edges.find(edge => edge.outcome === 'new_material_required'), label: '创建汽车电动机物料'
  })
})

it('opts into provider presentation without leaking it to hosts that did not request it', () => {
  const source = overview('full_lifecycle', 4), flow = projector.project(source)
  const input = { caseId: source.id, title: source.caseNo, flow, definition: bomPipelineDefinition(registry, flow), inputDigest: 'a'.repeat(64), executions: [] }
  expect(bomPipelineSnapshot(input).nodes.every(node => !node.presentation)).toBe(true)
  const snapshot = bomPipelineSnapshot({ ...input, nodePresentation: true })
  expect(snapshot.nodes.every(node => !!node.presentation?.description)).toBe(true)
  for (const node of snapshot.nodes) {
    const original = flow.nodes.find(item => item.nodeKey === node.nodeKey)!
    expect(node.presentation?.nextActionable).toBe(original.kind === 'task' && original.executable && ['ready', 'active'].includes(original.status))
  }
})


it.each(DOCUMENT_BOM_BLUEPRINTS)('projects approvals, excluded routes and exact product ownership for $kind', blueprint => {
  const f = documentFixture(), { change, reuse } = f
  f.document.document.kind = blueprint.kind
  f.source.flowTemplateKey = blueprint.templateKey
  f.source.flowTemplateVersion = blueprint.version
  reuse.artifacts.plan = randomUUID()
  f.document.artifacts[0].payload = { planId: reuse.artifacts.plan, matchId: reuse.artifacts.match!, confirmedById: randomUUID() }
  const add = (product: LifecycleCaseProductEntity, kind: DocumentBomArtifactEntity['kind'], id: string, payload: DocumentBomArtifactEntity['payload']) =>
    f.document.artifacts.push(Object.assign(new DocumentBomArtifactEntity(), { id, kind, productLineId: product.id, revision: 1, contentHash: 'c'.repeat(64), payload }))
  const plan = { evaluationComplete: true, blockers: [], approvedById: '' }
  add(change, 'plan', change.artifacts.plan!, plan)
  change.phase = 'bom_draft'
  change.artifacts.bom = randomUUID()
  const bom = { technicalBomId: randomUUID(), planId: change.artifacts.plan!, lockedById: '' }
  add(change, 'bom', change.artifacts.bom, bom)
  const attempt = Object.assign(new LifecycleAgentExecutionEntity(), { id: randomUUID(), nodeKey: 'product-feature-investigation', productLineId: change.id, status: 'succeeded', createdAt: new Date() })
  const snapshot = () => {
    const flow = projector.project({ ...f.source, documentBom: projectDocumentProducts(f.document.document, f.document.products, [], f.document.requests, f.document.artifacts, undefined, true) })
    return bomPipelineSnapshot({ caseId: f.source.id, title: '汽车驱动电机', flow, definition: bomPipelineDefinition(registry, flow), document: f.document, inputDigest: 'a'.repeat(64), executions: [attempt], nodePresentation: true })
  }
  let graph = snapshot()
  const node = (key: string, id = change.id) => graph.nodes.find(n => n.nodeKey === key && n.expansionKey === id)!
  expect(node('product-change-review').state.lifecycle).toBe('completed')
  expect(node('approve-product-plan')).toMatchObject({ kind: 'human_gate', state: { lifecycle: 'active', readiness: 'ready' } })
  expect(node('product-change-router').presentation?.decision).toBeUndefined()
  expect(node('product-material-resolution').state.applicability).toBe('undetermined')
  expect(node('lock-product-bom', reuse.id).state.applicability).toBe('excluded')
  expect(graph.tasks.filter(t => t.executions.length).map(t => t.key)).toEqual([node('product-features').key])
  expect(graph.tasks.find(t => t.key === node('confirm-product-features').key)?.executions).toEqual([])
  plan.approvedById = randomUUID()
  graph = snapshot()
  expect(node('product-material-router').presentation?.decision?.outcome).toBe('new_material_not_required')
  expect(node('product-material-resolution').state).toMatchObject({ applicability: 'excluded', lifecycle: 'pending' })
  expect(graph.edges.filter(e => e.from === node('product-material-router').key && e.selection === 'selected').map(e => e.to)).toEqual([node('product-bom-lock').key])
  const counts = () => projectPipelineStatistics(graph.nodes.map(projection => ({ projection, taskIds: [] })), []).work
  const skipped = counts()
  const requests: MaterialCreationRequestEntity[] = f.document.requests
  requests.push(Object.assign(new MaterialCreationRequestEntity(), { productLineId: change.id, technicalBomId: bom.technicalBomId, status: 'pending' }))
  graph = snapshot()
  expect(node('product-material-resolution').state).toMatchObject({ applicability: 'selected', readiness: 'ready' })
  expect(counts().total).toBe(skipped.total + 1)
  expect(counts().completed).toBe(skipped.completed)
  requests[0].status = 'coded'
  graph = snapshot()
  expect(counts().completed).toBe(skipped.completed + 1)
  expect(graph.run.state).toBe('active')
  change.phase = 'locked'; bom.lockedById = randomUUID()
  expect(snapshot().run.state).toBe('completed')
})
