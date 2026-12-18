import base from './toolbar.preview.config.mjs'

// Isolated automotive preview of owned values, references and extraction planning.
const state = structuredClone(base.state)
state.mappingRuns = {}
for (const detail of Object.values(state.details)) {
  detail.nodes = detail.nodes.slice(0, 4)
  detail.nodes[1].name = '汽车前轴承'; detail.nodes[2].name = '汽车后轴承'; detail.nodes[3].name = '待分类汽车组件'
  detail.nodes[1].attributes = { objectClassRef: 'bearing' }
  detail.nodes[2].attributes = { objectClassRef: 'bearing' }
  detail.nodes.push(...Array.from({ length: 20 }, (_, index) => ({ nodeKey: `pending-auto-${index}`, parentNodeKey: 'auto-node-0', level: 1,
    itemNumber: `AUTO-PENDING-${index}`, name: `待分类汽车零部件 ${index + 1}`, attributes: {} })))
  detail.workspace.objectClasses = [{ key: 'bearing', name: '汽车轴承' }]
  detail.workspace.definitions.push(
    { key: 'cooling', name: '总成冷却方式', ownerKind: 'root', valueType: 'string', categoryKey: 'configuration', categoryName: '汽车产品参数' },
    { key: 'bore', name: '轴承内径', ownerKind: 'object_class', ownerRef: 'bearing', valueType: 'number', unit: 'mm', categoryKey: 'geometry', categoryName: '尺寸参数' },
  )
  detail.workspace.nodeFeatureKeys = detail.nodes.slice(1, 3).map(n => ({ nodeKey: n.nodeKey, featureKeys: ['bore'] }))
  detail.nodeFeatures = [{ nodeKey: 'auto-node-1', featureKey: 'bore', normalizedValue: 40, valueSource: 'imported' }]
  detail.workspace.featureReferences = detail.nodes.slice(1, 3).flatMap(n => ['rated_power', 'cooling'].map(featureKey => ({
    nodeKey: n.nodeKey, featureKey, sourceResolved: true, sourceNodeKey: '', sourceName: '整机',
    usages: [{ key: `use-${n.nodeKey}-${featureKey}`, purposes: ['selection'], applicabilityStatus: 'applicable' }], evidence: [],
  })))
  detail.workspace.extractionPlan = { rootMissing: 1, componentMissing: 1, referenceCount: 4, pendingCandidateCount: 0,
    classificationRequired: detail.nodes.filter(n => n.level !== 0 && !n.attributes?.objectClassRef).map(n => ({ nodeKey: n.nodeKey, name: n.name })), noEvidence: [], batchCount: 2 }
  const mappingTargets = [
    { nodeKey: 'super-front-bearing', name: '汽车前轴承', path: '动力总成 / 前轴承', rootReferences: [{ featureKey: 'rated_power', name: '额定功率' }] },
    { nodeKey: 'super-rear-bearing', name: '汽车后轴承', path: '动力总成 / 后轴承', rootReferences: [{ featureKey: 'rated_power', name: '额定功率' }] },
    { nodeKey: 'super-drive-unit', name: '汽车驱动电机总成', path: '动力总成 / 驱动电机总成', rootReferences: [] },
  ]
  detail.workspace.componentMapping = {
    targets: mappingTargets,
    items: detail.nodes.filter(node => node.level !== 0).map((node, index) => {
      const mapped = node.nodeKey === 'auto-node-1'
      const candidates = mapped ? [{ nodeKey: 'super-front-bearing', targetName: '汽车前轴承', score: 100, reason: 'exact_name' }] : index === 2 ? [
        { nodeKey: 'super-front-bearing', targetName: '汽车前轴承', score: 88, reason: 'name_contains' },
        { nodeKey: 'super-rear-bearing', targetName: '汽车后轴承', score: 88, reason: 'name_contains' },
      ] : []
      return { nodeKey: node.nodeKey, name: node.name, itemNumber: node.itemNumber, status: mapped ? 'mapped' : 'unmapped', superBomNodeKey: mapped ? 'super-front-bearing' : '', targetName: mapped ? '汽车前轴承' : '', targetReferences: mapped ? mappingTargets[0].rootReferences : [], evidenceFeatureKeys: [], reason: '', candidates }
    }),
    summary: { total: detail.nodes.filter(node => node.level !== 0).length, mapped: 1, unmapped: detail.nodes.filter(node => node.level !== 0).length - 1, unmodeled: 0, notRequired: 0 },
  }
}
export default {
  ...base, title: 'Automotive PBOM · Value ownership and extraction', instanceId: 'pbom-extraction-ownership-preview', state,
  async handleRequest(message, context) {
    const { state } = context
    if (message.type === 'invokeClientCommand') state.navigationLog.push(structuredClone(message.payload))
    if (message.type === 'executeAction' && message.actionKey === 'begin_pbom_mapping_review') {
      const input = message.input
      const id = crypto.randomUUID()
      const run = { id, rootId: input.rootId, status: 'running', total: input.nodeKeys.length, checked: 0, decisions: [], expiresAt: new Date(Date.now() + 1_800_000).toISOString(), nodeKeys: input.nodeKeys }
      state.mappingRuns[id] = run
      state.actionLog.push({ actionKey: message.actionKey, input: structuredClone(input) })
      return { result: { success: true, data: run } }
    }
    if (message.type === 'executeAction' && message.actionKey === 'get_pbom_mapping_review') {
      const run = state.mappingRuns[message.input.runId]
      if (!run) return { result: { success: false, message: '预览任务不存在' } }
      if (run.status === 'running') {
        run.status = 'completed'; run.checked = run.total
        run.decisions = run.nodeKeys.map((nodeKey, index) => index === 0
          ? { nodeKey, superBomNodeKey: 'super-front-bearing', confidence: 0.92, reason: '组件名称与目标节点一致', quote: '汽车前轴承' }
          : { nodeKey, superBomNodeKey: null, confidence: 0.45, reason: '预览中保留多义组件待人工确认', quote: '' })
      }
      return { result: { success: true, data: structuredClone(run) } }
    }
    if (message.type === 'executeAction' && message.actionKey === 'cancel_pbom_mapping_review') {
      const run = state.mappingRuns[message.input.runId]
      if (!run) return { result: { success: false, message: '预览任务不存在' } }
      run.status = 'cancelled'
      return { result: { success: true, data: structuredClone(run) } }
    }
    if (message.type === 'requestData' && message.query?.parameters?.table === 'extractions') return { data: { items: [], total: 0 } }
    if (message.type === 'executeAction' && message.actionKey === 'start_pbom_extraction') {
      context.state.actionLog.push({ actionKey: message.actionKey, input: structuredClone(message.input) })
      return { result: { success: true, data: { run: { status: 'succeeded', extractedCount: 0 } } } }
    }
    return base.handleRequest(message, context)
  },
}
