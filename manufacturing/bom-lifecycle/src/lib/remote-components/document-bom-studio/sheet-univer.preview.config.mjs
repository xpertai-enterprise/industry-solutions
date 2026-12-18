import { createRequire } from 'node:module'
import { createDocumentBomPreviewConfig } from './preview.config.mjs'
const require = createRequire(new URL('../../../../package.json', import.meta.url))
const XLSX = require('xlsx')
const { studioRuntimeSchema, documentFeatureContractSchema } = require('./dist/lib/document-bom/runtime/ui-contracts.js')
const { createDocumentBomPreview } = require('./dist/lib/document-bom/preview.js')
const config = createDocumentBomPreviewConfig()
const sourceId = '11111111-1111-4111-8111-111111111111'
const item = JSON.parse(JSON.stringify(createDocumentBomPreview('contract')).replaceAll('source-001', sourceId))
item.mode = 'live'; item.case.status = 'active'
const product = item.products[0]
item.products = [product]
Object.assign(product, { baselineId: null, featureSnapshotId: null, pbomSelectionId: null, bomChangePlanId: null, outcome: 'blocked', nextTab: 'features', candidates: [], operations: [], materials: [], bom: [], blockers: [], checks: [] })
product.features = product.features.slice(0, 1)
const source = { sourceId, sourceRevision: 'R1', chunkId: 'SHEET-ROW-3', quote: '示例电气客户F有限公司' }
// A deterministic two-sheet workbook with merged title, custom column widths and a data grid.
const cover = XLSX.utils.aoa_to_sheet([['报  产  单'], [], ['出卖人:', '示例电气客户F有限公司'], ['买受人:', '示例能源客户E有限公司']])
cover['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }]
cover['!cols'] = [{ wpx: 110 }, { wpx: 320 }]
const detail = XLSX.utils.aoa_to_sheet([['序号', '型号、规格', '数量'], [1, 'YBX4-200L-4 30kW', 2], [2, 'YE4-100L1-4 2.2kW', 5]])
detail['!cols'] = [{ wpx: 60 }, { wpx: 240 }, { wpx: 70 }]
const book = { SheetNames: ['封面', '明细'], Sheets: { 封面: cover, 明细: detail } }
const workbookBase64 = XLSX.write(book, { type: 'base64', bookType: 'xlsx' })
const runtime = studioRuntimeSchema.parse({
  productsConfirmed: true, caseRevision: 1, completed: false,
  cases: [{ id: item.case.id, caseNo: 'AUTO-SHEET-001', title: 'Automotive sheet preview test', kind: 'contract' }],
  products: [{ id: product.id, revision: 1, phase: 'features_draft', input: { lineNo: '01', name: 'Automotive motor', model: 'AUTO-001', orderQuantity: 1, unit: 'EA', sourceReferences: [source] }, artifacts: { context: product.masterDataContextId }, observations: [], changeIntents: [], extractionComplete: false, featureContract: [documentFeatureContractSchema.parse({ revision: 1, categoryKey: 'motor', requirementCategoryCode: 'motor', purposes: ['display'], key: 'rated_voltage', definitionRef: 'rated_voltage', definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', name: '额定电压', valueType: 'number', unit: 'V' })], materialRequests: [] }],
  sources: [{ id: sourceId, name: 'Automotive production sheet.xlsx', status: 'recognized', revision: 'R1', chunks: [{ id: source.chunkId, text: source.quote }] }],
  contexts: [], boundContexts: [], permissions: ['review_feature'],
  evolution: { gaps: [], requests: [], adoptions: [] }
})
product.features[0].evidence = { sourceId, page: 1, excerpt: { zh_Hans: source.quote, en_US: source.quote } }
// The original-file entry lives on the snapshot source (StudioSource), not the runtime projection.
item.sources[0].originalFile = { fileKey: 'production-sheet.xlsx', revision: 'R1' }
config.title = 'Sheet workbook · Univer preview fixture'
config.hostContext.initialQuery = { selectionId: item.case.id, parameters: { productLineId: product.id, tab: 'features' } }
config.views[item.blueprint.viewKey].hostContext = config.hostContext
config.state = { item, runtime, actions: [], navigationRequests: [] }
config.handleRequest = async (message, { state }) => {
  if (message.type === 'requestData') return { item: state.item, runtime: state.runtime, executions: [] }
  if (message.type === 'requestFileAccess') {
    return { url: `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${workbookBase64}`, fileName: 'Automotive production sheet.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }
  }
  if (message.type === 'invokeClientCommand') {
    if (message.commandKey === 'workbench.navigation.open') state.navigationRequests.push(message.payload)
    return { success: true }
  }
  throw new Error(`Unsupported fixture request: ${message.type}`)
}
export default config
