import { createRequire } from 'node:module'
import { createDocumentBomPreviewConfig } from './preview.config.mjs'
const require = createRequire(import.meta.url)
const { createChangeTreePreview } = require('../../../../dist/lib/document-bom/change-tree-preview.js')
const config = createDocumentBomPreviewConfig('contract')
const handle = config.handleRequest
config.title = 'BOM tree change review'
config.hostContext.initialQuery = { selectionId: 'preview-contract-001', parameters: { productLineId: 'product-001', tab: 'changes' } }
config.handleRequest = async (message, context) => {
  const response = await handle(message, context)
  if (message.type === 'requestData' && response.item?.blueprint.kind === 'contract') response.item = createChangeTreePreview()
  return response
}
export default config
