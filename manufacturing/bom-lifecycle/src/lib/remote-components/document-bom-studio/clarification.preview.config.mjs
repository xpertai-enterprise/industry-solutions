import base from './requirement-discovery.preview.config.mjs'
const config = { ...base, state: structuredClone(base.state) }
const { item, runtime } = config.state
const product = runtime.products[0]
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const evidence = { sourceId: runtime.sources[0].id, sourceRevision: 'R1', chunkId: 'AUTO-CLAUSE-1', quote: '汽车电机未选用高海拔选项，特殊环境冷却要求不适用于此配置。' }
const detail = { subject: '汽车电机特殊环境冷却', condition: '选用高海拔选项时', applicability: 'unknown', strength: 'mandatory', relation: 'exception', relatedClause: '选项配置表', constraint: '特殊环境下冷却能力应适当提高', unresolved: ['是否选用高海拔选项？'] }
runtime.coverage[0] = { productLineId: product.id, total: 1, reviewed: 1, missingChunkIds: [], unavailableSourceIds: [] }
runtime.sources[0].chunks = [{ id: evidence.chunkId, text: evidence.quote }]
runtime.permissions.push('resolve_requirement_gap')
runtime.evolution = { gaps: [{ id: id(1), productLineId: product.id, input: { label: detail.subject, category: 'clarification', value: null, detail, explanation: '附件对特殊环境增加含糊要求，需要核实适用条件。', engineeringImpact: true, evidence: [evidence] }, status: 'open', taskStatus: null, taskError: null, requestId: null, resolutionReason: null }], requests: [], adoptions: [] }
item.products[0].blockers = [{ en_US: 'Clarification required', zh_Hans: '特殊环境冷却要求待澄清' }]
config.title = 'Clarification · Automotive acceptance fixture'
config.handleRequest = async (message, ctx) => {
  if (message.type !== 'executeAction' || !['run_document_node', 'resolve_requirement_gap'].includes(message.actionKey)) return base.handleRequest(message, ctx)
  const current = ctx.state.runtime.products[0]
  ctx.state.actions.push({ key: message.actionKey, input: message.input })
  if (message.actionKey === 'run_document_node') {
    if (message.input.nodeKey !== 'product-feature-investigation' || message.input.gapId !== id(1) || message.input.featureKey) throw new Error('Wrong requirement target')
    const clarified = current.featureInvestigations.length > 0
    current.featureInvestigations.push({ id: id(10 + current.featureInvestigations.length), gapId: id(1), groupId: id(2), contextId: id(3), operationId: message.input.operationId, productRevision: current.revision, sourceHash: 'fixture', workflowHash: 'fixture', requestHash: 'fixture', result: { outcome: 'requires_clarification', summary: clarified ? '配置表明确排除此选项，等待人工复核。' : '仍需确认特殊环境的适用条件。', limitations: '', candidates: [], supportingEvidence: [], requirements: [{ detail: clarified ? { ...detail, applicability: 'does_not_apply', unresolved: [] } : detail, evidence: [evidence] }] }, queries: [{ query: '特殊环境 冷却 高海拔选项', sourceId: null, warnings: [] }], sources: [{ sourceId: evidence.sourceId, revision: 'R1' }], readReferences: [{ sourceId: evidence.sourceId, sourceRevision: 'R1', chunkId: evidence.chunkId }], previous: [], current: true, createdAt: '2026-09-14T00:00:00Z' })
  } else {
    if (message.input.decision !== 'not_applicable' || message.input.reason.trim().length < 10) throw new Error('Human evidence review is required')
    ctx.state.runtime.evolution.gaps[0].status = 'resolved'
    current.revision++; current.extractionComplete = false
    ctx.state.item.products[0].blockers = []
  }
  return { success: true }
}
export default config
