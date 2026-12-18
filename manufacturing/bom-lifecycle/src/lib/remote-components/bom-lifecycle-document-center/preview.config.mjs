import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const componentRoot = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(componentRoot, '../../../../../../../xpert-pro')
const caseId = '7d4ac2c7-6c8e-43a5-a8e3-2087fca76e21'
const knowledgebaseId = '32e327ee-c02e-40b5-80e4-f049c6d875df'
const caseItem = { id: caseId, caseNo: 'CASE-001', title: '示例汽车驱动电机项目', customerCode: 'CUST-001', status: 'active', caseRevision: 7, scopeRevision: 2, updatedAt: '2026-08-23T09:18:00.000Z' }
const documentRows = [
  ['AUTO-MOTOR-001 技术协议.pdf', 'technical_agreement', 'finish', 100, '02-技术协议', 'customer_shared', 128, 382, 'application/pdf', '2026-08-23T09:18:00.000Z'],
  ['CASE-001 电机外形图.pdf', 'drawing', 'finish', 100, '04-图纸', 'case_specific', 32, 86, 'application/pdf', '2026-08-22T14:06:00.000Z'],
  ['AUTO-MOTOR-001 报价清单.xlsx', 'quotation', 'finish', 100, '06-报价资料', 'case_specific', 18, 64, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '2026-08-21T11:40:00.000Z'],
  ['CASE-001 合同技术附件.docx', 'contract', 'running', 72, '03-合同', 'case_specific', 0, 0, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '2026-08-24T08:16:00.000Z'],
  ['汽车驱动电机通用数据表.pdf', 'datasheet', 'finish', 100, '05-供应商资料', 'customer_shared', 76, 214, 'application/pdf', '2026-08-19T16:32:00.000Z'],
  ['CASE-001 技术通知单-01.pdf', 'technical_notice', 'failed', 0, '07-技术通知单', 'case_specific', 0, 0, 'application/pdf', '2026-08-24T09:02:00.000Z']
].map(([name, sourceType, status, progress, folder, targetScope, tokenNum, chunkNum, mimeType, updatedAt]) => ({ id: crypto.randomUUID(), name, sourceType, status, progress, folderPath: `customers/CUST-001/${targetScope === 'customer_shared' ? 'shared' : 'cases/CASE-001'}/${folder}`, targetScope, knowledgebaseId, tokenNum, chunkNum, mimeType, version: 1, updatedAt }))

function page(items, message) { const page = Number(message.query?.page ?? 1); const pageSize = Number(message.query?.pageSize ?? 20); const search = String(message.query?.search ?? '').trim().toLowerCase(); const filtered = search ? items.filter((item) => JSON.stringify(item).toLowerCase().includes(search)) : items; return { data: { items: filtered.slice((page - 1) * pageSize, page * pageSize), total: filtered.length, meta: { page, pageSize } } } }

export default {
  title: 'BOM Lifecycle Document Center Preview', workspaceRoot, instanceId: 'bom-lifecycle-document-center-preview', component: { root: componentRoot, runtime: 'react' },
  hostContext: { manifest: { key: 'bom_lifecycle_document_center' }, payload: {}, initialQuery: {}, locale: 'zh-Hans', theme: { mode: 'light', density: 'compact', tokens: {} }, debug: { enabled: false, production: true } },
  state: { canCreate: true, customers: [{ customerCode: 'CUST-001' }], cases: [caseItem], documents: documentRows, connections: [{ id: '987f7b87-9f2b-4e65-9fc8-16d5570c1b24', name: 'Baidu OCR · 生产连接' }], actionLog: [] },
  async handleRequest(message, { state }) {
    if (message.type === 'requestData') {
      const parameters = message.query?.parameters ?? {}, table = parameters.table ?? 'case_scopes'
      if (table === 'creation_options') return { data: { item: { productFamilies: [{ value: 'AUTO-MOTOR', label: 'AUTO-MOTOR · 汽车驱动电机' }], flowTemplates: [{ value: 'full_lifecycle', label: { en_US: 'Full lifecycle', zh_Hans: 'BOM 全生命周期' }, caseType: 'bom' }] }, meta: { canCreate: state.canCreate } } }
      if (table === 'case_customers') {
        const rows = state.customers.map(customer => ({ ...customer, caseCount: state.cases.filter(item => item.customerCode === customer.customerCode).length }))
        const result = page(rows, message)
        result.data.meta.hasMore = result.data.total > result.data.meta.page * result.data.meta.pageSize
        return result
      }
      if (table === 'case_scopes') return page(state.cases.filter(item => (!parameters.customerCode || item.customerCode === parameters.customerCode) && (!parameters.caseId || item.id === parameters.caseId)), message)
      if (table === 'extraction_runs') return page([], message)
      if (table === 'effective_documents') return page(parameters.caseId === caseId ? state.documents : [], message)
      if (table === 'processor_connections') return page(state.connections, message)
    }
    if (message.type === 'executeAction' && ['create_customer', 'create_case'].includes(message.actionKey)) {
      if (!state.canCreate) return { result: { success: false } }
      const input = message.input ?? {}
      state.actionLog.push({ actionKey: message.actionKey, input })
      if (message.actionKey === 'create_customer') {
        if (!state.customers.some(item => item.customerCode === input.customerCode)) state.customers.unshift({ customerCode: input.customerCode })
        return { result: { success: true, refresh: false, data: { customerCode: input.customerCode } } }
      }
      const replay = state.cases.find(item => item.operationId === input.idempotencyKey)
      if (replay) return { result: { success: true, refresh: false, data: { receipt: { caseId: replay.id, revision: 1 } } } }
      if (state.cases.some(item => item.caseNo === input.caseNo)) return { result: { success: false } }
      const item = { ...input, id: crypto.randomUUID(), operationId: input.idempotencyKey, caseRevision: 1, status: 'not_initialized' }
      state.cases.unshift(item)
      return { result: { success: true, refresh: false, data: { receipt: { caseId: item.id, revision: 1 } } } }
    }
    if (message.type === 'executeAction') { if (message.actionKey === 'retry_document_processing') { const document = state.documents.find((item) => item.id === message.input?.documentId); if (document) { document.status = 'running'; document.progress = 1 } } return { result: { success: true, refresh: true, message: { zh_Hans: message.actionKey === 'retry_document_processing' ? '文档解析已重新启动' : '资料中心已刷新' } } } }
    if (message.type === 'executeFileAction') { state.actionLog.push({ actionKey: message.actionKey, fileName: message.file?.name }); state.documents.unshift({ id: crypto.randomUUID(), name: message.file?.name ?? 'uploaded.pdf', sourceType: message.input?.sourceType ?? 'other', status: 'running', progress: 12, folderPath: 'customers/CUST-001/cases/CASE-001/99-其他资料', targetScope: message.input?.targetScope ?? 'case_specific', knowledgebaseId, tokenNum: 0, chunkNum: 0, mimeType: message.file?.type, version: 1, updatedAt: new Date().toISOString() }); return { result: { success: true, refresh: true, message: { zh_Hans: '资料已上传并开始解析' } } } }
    if (message.type === 'invokeClientCommand') { state.actionLog.push({ commandKey: message.commandKey, payload: message.payload }); return { result: { success: true } } }
    throw new Error(`Unsupported preview request '${message.type}'`)
  }
}
