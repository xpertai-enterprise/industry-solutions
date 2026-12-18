import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const componentRoot = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(componentRoot, '../../../../../..')

const status = {
  apiConfigured: true,
  state: 'outdated',
  resourceId: 'bom-quick-quotation-ontology',
  semanticVersion: '1.1.1',
  currentSemanticVersion: '1.1.0',
  baseIri: 'https://xpert.ai/ontology/bom/quick-quotation/1.1#',
  definitionId: 'definition-preview-1',
  currentVersionNo: 2,
  counts: { entityTypes: 15, relationTypes: 19, actionTypes: 0 }
}

export default {
  title: 'BOM Ontology Management Preview',
  workspaceRoot,
  instanceId: 'bom-ontology-management-preview',
  component: { root: componentRoot, runtime: 'react' },
  hostContext: {
    manifest: { key: 'ontology-management' },
    payload: {},
    initialQuery: { page: 1, pageSize: 1, parameters: {} },
    locale: 'zh-Hans',
    theme: { mode: 'light', density: 'compact', tokens: {} },
    debug: { enabled: false, production: true }
  },
  state: { status, resizeCount: 0 },
  async handleRequest(message, { state }) {
    if (message.type === 'requestData') {
      return {
        data: {
          item: state.status,
          summary: {
            resourceId: state.status.resourceId,
            semanticVersion: state.status.semanticVersion,
            state: state.status.state
          },
          meta: { status: state.status }
        }
      }
    }
    if (message.type === 'executeAction') {
      if (message.actionKey === 'sync_quick_quotation_ontology_definition') {
        state.status = {
          ...state.status,
          state: 'current',
          currentSemanticVersion: state.status.semanticVersion,
          currentVersionNo: 3
        }
        return {
          data: {
            success: true,
            message: {
              en_US: 'BOM ontology imported and published to Data Xpert',
              zh_Hans: 'BOM 本体已导入并发布到 Data Xpert'
            },
            data: {
              changed: true,
              operation: 'updated_and_published',
              status: state.status
            }
          }
        }
      }
      if (message.actionKey === 'export_quick_quotation_ontology_template') {
        const turtle = message.input?.format === 'turtle'
        return {
          data: {
            success: true,
            message: {
              en_US: 'Ontology template downloaded',
              zh_Hans: '本体模板已下载'
            },
            data: {
              artifact: {
                content: turtle
                  ? '@prefix owl: <http://www.w3.org/2002/07/owl#> .'
                  : '<?xml version="1.0"?><rdf:RDF/>',
                fileName: turtle
                  ? 'bom-quick-quotation-ontology-1.1.1.ttl'
                  : 'bom-quick-quotation-ontology-1.1.1.owl',
                mediaType: turtle ? 'text/turtle' : 'application/rdf+xml'
              }
            }
          }
        }
      }
      return { data: { success: true } }
    }
    throw new Error(`Unsupported preview request '${message.type}'`)
  },
  handleEvent(message, { state }) {
    if (message.type === 'resize') state.resizeCount += 1
  }
}
