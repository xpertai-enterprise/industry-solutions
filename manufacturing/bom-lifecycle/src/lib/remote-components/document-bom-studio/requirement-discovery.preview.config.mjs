import base from './feature-progress.preview.config.mjs'

// Neutral automotive fixture; server transaction tests separately verify actual persistence and gates.
const config = { ...base, state: structuredClone(base.state) }
const { item, runtime } = config.state
const product = item.products[0], live = runtime.products[0], source = runtime.sources[0]
product.featureGroups.forEach(group => group.fields.forEach(field => { field.issues = []; field.required = false }))
runtime.evolution = { gaps: [], requests: [], adoptions: [] }
runtime.coverage = [{ productLineId: product.id, total: 3, reviewed: 1, missingChunkIds: ['AUTO-APPENDIX-2', 'AUTO-APPENDIX-3'], unavailableSourceIds: [] }]
source.chunks = [
  { id: 'AUTO-CLAUSE-1', text: '汽车电机防护等级 IP67。' },
  { id: 'AUTO-APPENDIX-2', text: '汽车电机外壳采用蓝色涂层。' },
  { id: 'AUTO-APPENDIX-3', text: '汽车电机随附验收记录。' }
]
product.blockers = runtime.coverage[0].missingChunkIds.map(id => ({ en_US: `source_requirement_coverage_missing:${source.id}:${id}`, zh_Hans: `source_requirement_coverage_missing:${source.id}:${id}` }))
live.extractionComplete = false
config.title = 'Requirement discovery · Automotive acceptance fixture'
config.handleRequest = async (message, ctx) => {
  if (message.type !== 'executeAction' || message.actionKey !== 'run_document_node') return base.handleRequest(message, ctx)
  if (message.input.nodeKey !== 'product-features' || message.input.productLineId !== ctx.state.runtime.products[0].id) throw new Error('Unexpected extraction scope')
  ctx.state.actions.push({ key: message.actionKey, input: message.input })
  const coverage = ctx.state.runtime.coverage[0]
  coverage.missingChunkIds.shift(); coverage.reviewed++
  const completed = coverage.missingChunkIds.length === 0
  ctx.state.runtime.products[0].extractionComplete = completed
  ctx.state.runtime.products[0].revision++
  ctx.state.item.products[0].revision++
  ctx.state.item.products[0].blockers = completed ? [] : ctx.state.item.products[0].blockers.slice(1)
  return { success: true }
}
export default config
