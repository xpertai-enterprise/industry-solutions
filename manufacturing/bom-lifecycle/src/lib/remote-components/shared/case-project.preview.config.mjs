import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import flow from '../bom-lifecycle-flow/preview.config.mjs'
import { createDocumentBomPreviewConfig } from '../document-bom-studio/preview.config.mjs'

const directory = dirname(fileURLToPath(import.meta.url)), root = resolve(directory, '../../../..')
const require = createRequire(resolve(root, 'package.json'))
const { createDocumentBomPreview } = require(resolve(root, 'dist/lib/document-bom/preview.js'))
const { documentBomBlueprint } = require(resolve(root, 'dist/lib/document-bom/blueprints.js'))
const { studioRuntimeSchema } = require(resolve(root, 'dist/lib/document-bom/runtime/ui-contracts.js'))
const blueprint = documentBomBlueprint('contract'), base = createDocumentBomPreviewConfig()
const cases = [1, 2, 3].map(index => ({ id: `20000000-0000-4000-8000-00000000000${index}`, caseNo: `AUTO-00${index}`, title: `汽车电机 ${index}`, kind: 'contract', customerCode: 'AUTO-CUSTOMER', flowTemplateKey: blueprint.templateKey, flowTemplateVersion: blueprint.version, flowTemplateTitle: blueprint.title, viewKey: blueprint.viewKey, status: 'not_initialized', caseRevision: 1 }))
const projects = Object.fromEntries(cases.slice(0, 2).map((item, i) => [`10000000-0000-4000-8000-00000000000${i + 1}`, item.id]))
const initialQuery = { selectionId: cases[0].id, parameters: { tab: 'sources', productLineId: 'old-product' } }
const views = { ...base.views, bom_lifecycle_document_center: { component: { root: resolve(directory, '../bom-lifecycle-document-center') }, hostContext: { ...base.hostContext, manifest: { key: 'bom_lifecycle_document_center' } } } }
for (const view of Object.values(views)) view.hostContext = { ...view.hostContext, initialQuery }

export default {
  ...base, views, hostContext: views[blueprint.viewKey].hostContext,
  state: { cases, projects, projectId: Object.keys(projects)[1], reads: [], actions: [], commands: [], contexts: {}, creations: [], creationReceipts: {}, rejectNextCreate: false, rejectNextOpen: false, flow: flow.state },
  async handleRequest(message, { state }) {
    if (message.type === 'requestData') {
      const table = message.query?.parameters?.table
      if (table === 'case_project') return { item: { projectId: state.projectId, projectName: state.projectId ? '汽车项目' : null, case: state.cases.find(item => item.id === state.projects[state.projectId]) ?? null, status: !state.projectId ? 'personal' : state.projects[state.projectId] ? 'ready' : 'unlinked' } }
      state.reads.push({ viewKey: message.viewKey, query: message.query })
      if (table === 'customer_options') return { item: { customerProjectCodes: [{ value: 'AUTO-CUSTOMER', label: 'AUTO-CUSTOMER' }] } }
      if (table === 'create_case_options' || table === 'creation_options') return { meta: { canCreate: true }, item: { customerProjectCodes: [{ value: 'AUTO-CUSTOMER', label: 'AUTO-CUSTOMER' }], productFamilies: [], flowTemplates: [{ value: blueprint.templateKey, label: blueprint.title, caseType: 'bom' }] } }
      if (message.viewKey === 'bom_lifecycle_flow') {
        if (table === 'cases') return { items: state.cases, total: 3, meta: { availableActionKeys: ['create_case', 'open_case_project'], availableFeatureKeys: [], flowTemplates: [{ key: blueprint.templateKey, version: blueprint.version, title: blueprint.title }] } }
        if (table === 'document_bom_preview_templates') return { items: [] }
        const response = await flow.handleRequest(message, { state: state.flow })
        if (table === 'flow_case') Object.assign(response.data.item.overview, state.cases.find(item => item.id === message.query.parameters.caseId))
        return response
      }
      if (message.viewKey === 'bom_lifecycle_document_center') {
        if (table === 'case_scopes') return { items: state.cases.filter(item => !message.query?.parameters?.caseId || item.id === message.query.parameters.caseId), total: 3 }
        if (table === 'case_customers') return { items: [{ customerCode: 'AUTO-CUSTOMER', caseCount: 3 }] }
        return { items: [], total: 0 }
      }
      const item = state.cases.find(item => item.id === message.query?.selectionId)
      if (!item) return { meta: { mode: 'live' }, catalog: state.cases }
      const snapshot = createDocumentBomPreview('contract')
      snapshot.case = { ...snapshot.case, id: item.id, caseNo: item.caseNo, title: { en_US: item.title, zh_Hans: item.title } }
      snapshot.products = []
      const runtime = studioRuntimeSchema.parse({ productsConfirmed: false, caseRevision: 1, completed: false, products: [], sources: [], contexts: [], cases: state.cases, permissions: [] })
      return { item: snapshot, runtime, executions: [] }
    }
    if (message.type === 'executeAction' && message.actionKey === 'create_case') {
      state.creations.push(message.input)
      const operationId = message.input.operationId ?? message.input.idempotencyKey
      let receipt = state.creationReceipts[operationId]
      if (!receipt) {
        const item = { ...state.cases[0], ...message.input, id: crypto.randomUUID() }
        const workspaceProjectId = crypto.randomUUID()
        state.cases.push(item)
        state.projects[workspaceProjectId] = item.id
        receipt = state.creationReceipts[operationId] = { caseId: item.id, workspaceProjectId, revision: 1 }
      }
      if (state.rejectNextCreate) { state.rejectNextCreate = false; return { success: false, message: 'Case 已保存，项目创建尚未完成。请保持内容不变重试。' } }
      return { success: true, refresh: false, data: { receipt } }
    }
    if (message.type === 'executeAction' && message.actionKey === 'open_case_project') {
      state.actions.push(message.input)
      if (state.rejectNextOpen) { state.rejectNextOpen = false; return { success: false, message: '测试：项目关联失败，请重试。' } }
      let projectId = Object.keys(state.projects).find(id => state.projects[id] === message.input.caseId)
      if (!projectId) { projectId = state.projectId && !state.projects[state.projectId] ? state.projectId : crypto.randomUUID(); state.projects[projectId] = message.input.caseId }
      return { success: true, refresh: false, data: { projectId } }
    }
    if (message.type === 'invokeClientCommand') {
      state.commands.push(message.payload)
      if (message.commandKey === 'workbench.navigation.open' && message.payload.target === 'assistant.project') state.projectId = message.payload.projectId
      if (message.commandKey === 'assistant.context.set') {
        if (message.payload.clear) delete state.contexts[message.payload.key]
        else state.contexts[message.payload.key] = message.payload.context
      }
      return { success: true }
    }
    throw new Error(`Unexpected fixture request: ${message.type}`)
  }
}
