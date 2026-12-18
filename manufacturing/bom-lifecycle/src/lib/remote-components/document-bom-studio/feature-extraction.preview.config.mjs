import base from './requirement-discovery.preview.config.mjs'

const config = { ...base, state: structuredClone(base.state) }
const { item, runtime } = config.state
const product = item.products[0], live = runtime.products[0]
const group = product.featureGroups[0], field = group.fields[0]
product.featureGroups = [{ ...group, fields: Array.from({ length: 66 }, (_, i) => ({ ...field, key: `auto_parameter_${i}`, name: { zh_Hans: `汽车参数 ${i + 1}`, en_US: `Automotive parameter ${i + 1}` }, required: false, issues: [], warnings: [] })) }]
product.features = []
live.fieldSearchReports = []
live.featureContract = product.featureGroups[0].fields.map(f => ({ ...live.featureContract[0], key: f.key, name: f.name.zh_Hans, required: false }))
runtime.coverage = [{ productLineId: product.id, total: 26, reviewed: 14, missingChunkIds: Array.from({ length: 12 }, (_, i) => `AUTO-CHUNK-${i + 15}`), unavailableSourceIds: [] }]
config.title = 'Feature extraction and source scan · Automotive fixture'
config.handleRequest = async (message, ctx) => {
  if (message.type !== 'executeAction' || message.actionKey !== 'run_document_node') return base.handleRequest(message, ctx)
  if (message.input.nodeKey !== 'product-features' || message.input.productLineId !== live.id) throw new Error('Unexpected product task')
  ctx.state.actions.push({ key: message.actionKey, input: message.input })
  if (message.input.workflowKey === 'bom-scan-source-requirements') {
    const coverage = ctx.state.runtime.coverage[0]
    coverage.missingChunkIds.shift(); coverage.reviewed++
  } else if (message.input.workflowKey) throw new Error('Unexpected extraction workflow')
  ctx.state.runtime.products[0].revision++
  ctx.state.item.products[0].revision++
  return { success: true }
}
export default config
