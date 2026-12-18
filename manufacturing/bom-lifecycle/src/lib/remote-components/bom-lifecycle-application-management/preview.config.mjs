import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const componentRoot = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(componentRoot, '../../../../../../../xpert-pro')
const caseId = '7d4ac2c7-6c8e-43a5-a8e3-2087fca76e21'

const layers = [
  ['source', 'BOM 原始资料库 · 3ad87d56', 18, 382],
  ['requirement', 'BOM 需求基线库 · 3ad87d56', 9, 61],
  ['domain', 'BOM 领域知识库 · 3ad87d56', 246, 1830],
  ['experience', 'BOM 经验知识库 · 3ad87d56', 24, 117]
].map(([key, name, documentNum, chunkNum]) => ({ key, name, documentNum, chunkNum, provisioned: true, connected: true, knowledgebaseId: crypto.randomUUID() }))

const caseItem = {
  id: caseId,
  caseNo: 'CASE-001',
  title: '示例汽车驱动电机合同附件',
  customerCode: 'CUST-001',
  status: 'active',
  caseRevision: 7,
  scopeRevision: 2,
  layerFolders: Object.fromEntries(layers.map((layer) => [layer.key, { knowledgebaseId: layer.knowledgebaseId, folderId: crypto.randomUUID(), folderPath: 'customers/CUST-001/cases/CASE-001' }])),
  validationIssues: [],
  updatedAt: '2026-08-11T09:18:00.000Z'
}

const documents = [
  ['01 示例汽车电动机合同 CASE-001.pdf', '03-合同', 'finish', 100],
  ['02 Automotive Traction Motor Data Sheet.pdf', '05-供应商资料', 'finish', 100],
  ['03 Automotive Motor General Specification.pdf', '02-技术协议', 'finish', 100],
  ['04 315kW 汽车驱动电机技术数据.docx', '05-供应商资料', 'finish', 100],
  ['05 315kW 汽车驱动电机外形图.pdf', '04-图纸', 'failed', 73]
].map(([name, folder, status, progress], index) => ({
  id: crypto.randomUUID(), name, status, progress, version: 1,
  folderPath: `customers/CUST-001/cases/CASE-001/${folder}`,
  knowledgebaseId: layers[0].knowledgebaseId,
  chunkNum: status === 'finish' ? 32 + index * 9 : 0,
  updatedAt: `2026-08-${String(23 - index).padStart(2, '0')}T09:18:00.000Z`
}))

function page(items, message) {
  const page = Number(message.query?.page ?? 1)
  const pageSize = Number(message.query?.pageSize ?? 20)
  const search = String(message.query?.search ?? '').trim().toLowerCase()
  const filtered = search ? items.filter((item) => JSON.stringify(item).toLowerCase().includes(search)) : items
  return { data: { items: filtered.slice((page - 1) * pageSize, page * pageSize), total: filtered.length, meta: { page, pageSize } } }
}

export default {
  title: 'Application Management Preview',
  workspaceRoot,
  instanceId: 'bom-lifecycle-application-management-preview',
  component: { root: componentRoot, runtime: 'react' },
  hostContext: {
    manifest: { key: 'bom_lifecycle_knowledge_governance' }, payload: {}, initialQuery: {}, locale: 'zh-Hans',
    theme: { mode: 'light', density: 'compact', tokens: {} }, debug: { enabled: false, production: true }
  },
  state: {
    setup: { state: 'ready', provisionedCount: 4, connectedCount: 4, processorMode: 'platform_document_processor', recommendedProcessor: 'baidu_ocr', layers },
    cases: [caseItem],
    customerFolders: layers.map((layer) => ({ id: crypto.randomUUID(), customerCode: 'CUST-001', layer: layer.key, folderKind: 'root', knowledgebaseId: layer.knowledgebaseId, folderPath: 'customers/CUST-001' })),
    documents,
    processorConnections: [{ id: '987f7b87-9f2b-4e65-9fc8-16d5570c1b24', name: 'Baidu OCR · 生产连接', provider: 'baidu-ocr' }],
    featureEvaluationModel: {
      current: { copilotId: '25d2c170-4980-41b3-9022-0736c0d27e32', model: 'qwen3.6-plus' },
      copilots: [{ id: '25d2c170-4980-41b3-9022-0736c0d27e32', name: '组织主模型', role: 'primary', defaultModel: 'qwen3.6-plus', models: ['qwen3.6-flash', 'qwen3.6-plus'] }]
    },
    actionLog: []
  },
  async handleRequest(message, { state }) {
    if (message.type === 'requestData') {
      const table = message.query?.parameters?.table ?? 'case_scopes'
      if (table === 'knowledge_setup') return { data: { item: state.setup } }
      if (table === 'case_scopes') return page(state.cases, message)
      if (table === 'customer_folders') return page(state.customerFolders, message)
      if (table === 'case_documents') return page(state.documents, message)
      if (table === 'customer_shared_documents') return page(state.documents.slice(0, 2), message)
      if (table === 'processor_connections') return page(state.processorConnections, message)
      if (table === 'feature_evaluation_model') return { data: { item: state.featureEvaluationModel } }
    }
    if (message.type === 'executeAction') {
      state.actionLog.push({ type: message.type, actionKey: message.actionKey, input: message.input })
      if (message.actionKey === 'save_feature_evaluation_model') {
        state.featureEvaluationModel.current = { copilotId: message.input.copilotId, model: message.input.model }
      }
      if (message.actionKey === 'ensure_case_scope') state.cases[0].status = 'active'
      if (message.actionKey === 'validate_case_scope') state.cases[0].validationIssues = []
      if (message.actionKey === 'move_document_to_scope') {
        state.documents.push({ id: message.input.documentId, name: '迁移的历史文档.pdf', status: 'finish', progress: 100, version: 2, folderPath: 'customers/CUST-001/cases/CASE-001/99-其他资料', knowledgebaseId: layers[0].knowledgebaseId })
        state.cases[0].caseRevision += 1
      }
      if (message.actionKey === 'retry_document_processing') {
        const document = state.documents.find((item) => item.id === message.input.documentId)
        if (document) { document.status = 'running'; document.progress = 1 }
      }
      return { result: { success: true, refresh: true, message: { zh_Hans: '操作完成' } } }
    }
    if (message.type === 'executeFileAction') {
      state.actionLog.push({ type: message.type, actionKey: message.actionKey, input: message.input, fileName: message.file?.name })
      state.documents.push({ id: crypto.randomUUID(), name: message.file?.name ?? 'uploaded.pdf', status: 'waiting', progress: 0, version: 1, folderPath: 'customers/CUST-001/cases/CASE-001/02-技术协议', knowledgebaseId: layers[0].knowledgebaseId })
      state.cases[0].caseRevision += 1
      return { result: { success: true, refresh: true, message: { zh_Hans: '文档已上传并自动关联 Case' } } }
    }
    throw new Error(`Unsupported preview request '${message.type}'`)
  }
}
