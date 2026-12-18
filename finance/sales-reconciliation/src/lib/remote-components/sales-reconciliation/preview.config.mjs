import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const componentRoot = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(componentRoot, '../../../../../..')
const batch = {
  workspaceProjectId: '99999999-9999-4999-8999-999999999999',
  workspaceSyncStatus: 'ready', canRetryProject: true,
  projectName: '示例客户 · 2026-06 销售对账',
  id: '11111111-1111-4111-8111-111111111111',
  batchCode: 'DEMO-2026-06-R1',
  companyCode: 'DEMO',
  companyName: '示例汽车系统有限公司',
  fiscalYear: 2026,
  period: 6,
  revisionNo: 1,
  status: 'reviewing',
  rowVersion: 6,
  sourceReadiness: {
    golden_tax: { ready: true, fileName: '02-金税发票明细样例.xlsx', rowCount: 7 },
    sap_invoice: { ready: true, fileName: '01-SAP销售发票样例.xlsx', rowCount: 8 },
    customer_master: { ready: true, fileName: '03-客户主数据样例.xlsx', rowCount: 4 },
    material_master: { ready: true, fileName: '04-物料开票用户主数据样例.xlsx', rowCount: 3 }
  },
  totals: {
    sapGross: 644100,
    goldenGross: 417600,
    differenceGross: 226500,
    invoiceCount: 8,
    matchedCount: 4,
    exceptionCount: 5,
    blockingCount: 2,
    customerCount: 4
  }
}

const invoices = [
  invoice('20000000-0000-4000-8000-000000000001', 'DEMO-INV-202606-001', 'C1001', '示例客户视觉科技（示例地区）有限公司', 'M1001', '智能座舱控制器', 113000, 13000, 100000, 'matched', '成品', '财务共享-A组', '主营业务收入'),
  invoice('20000000-0000-4000-8000-000000000002', 'DEMO-INV-202606-002', 'C1001', '示例客户视觉科技（示例地区）有限公司', 'M1002', '车身电子模块', 56500, 6500, 50000, 'difference', '成品', '财务共享-B组', '主营业务收入', 500, 50),
  invoice('20000000-0000-4000-8000-000000000003', 'DEMO-INV-202606-003', 'C1002', '示例汽车客户B有限公司', 'M1003', '底盘控制单元', 226000, 26000, 200000, 'missing', '成品', '财务共享-A组', '主营业务收入', 226000, 26000),
  invoice('20000000-0000-4000-8000-000000000004', 'DEMO-INV-202606-004', 'C1002', '示例汽车客户B有限公司', 'M9999', '试制服务包', 33900, 3900, 30000, 'mapping'),
  invoice('20000000-0000-4000-8000-000000000005', 'DEMO-INV-202606-005', 'C1003', '示例汽车技术客户G有限公司', 'M1001', '智能座舱控制器', 11300, 1300, 10000, 'difference', '成品', '财务共享-A组', '主营业务收入'),
  invoice('20000000-0000-4000-8000-000000000006', 'DEMO-INV-202606-006', 'C1003', '示例汽车技术客户G有限公司', 'M1002', '车身电子模块', 90400, 10400, 80000, 'matched', '成品', '财务共享-B组', '主营业务收入'),
  invoice('20000000-0000-4000-8000-000000000007', 'DEMO-INV-202606-007', 'C1004', '示例汽车客户C有限公司', 'M1003', '底盘控制单元', 67800, 7800, 60000, 'matched', '成品', '财务共享-A组', '主营业务收入'),
  invoice('20000000-0000-4000-8000-000000000008', 'DEMO-INV-202606-008', 'C1004', '示例汽车客户C有限公司', 'M1002', '车身电子模块', 45200, 5200, 40000, 'matched', '成品', '财务共享-B组', '主营业务收入')
]

const exceptions = [
  exceptionCase('30000000-0000-4000-8000-000000000001', invoices[1].id, 'amount_difference', 'medium', '价税合计差异 DEMO-INV-202606-002', 'SAP 与金税价税合计相差 500.00 元。', { sapGross: 56500, goldenGross: 56000, difference: 500 }, '检查折扣、红字冲销与开票拆分。'),
  exceptionCase('30000000-0000-4000-8000-000000000002', invoices[1].id, 'tax_difference', 'medium', '税额差异 DEMO-INV-202606-002', 'SAP 与金税税额相差 50.00 元。', { sapTax: 6500, goldenTax: 6450, difference: 50 }, '核对税率、舍入及价税分离方式。'),
  exceptionCase('30000000-0000-4000-8000-000000000003', invoices[2].id, 'missing_golden_invoice', 'high', '金税侧缺少发票 DEMO-INV-202606-003', '未找到匹配的金税记录。', { invoiceNo: 'DEMO-INV-202606-003', grossAmount: 226000 }, '核对是否漏开、红冲或跨期开票。'),
  exceptionCase('30000000-0000-4000-8000-000000000004', invoices[3].id, 'missing_enrichment', 'medium', '主数据映射缺失 DEMO-INV-202606-004', '缺少受控字段：materialGroup、invoiceUser、incomeType。', { materialCode: 'M9999', missingFields: ['materialGroup', 'invoiceUser', 'incomeType'] }, '补充物料/开票用户主数据或提交受控草稿。'),
  exceptionCase('30000000-0000-4000-8000-000000000005', invoices[4].id, 'customer_tax_mismatch', 'high', '购方税号不一致 DEMO-INV-202606-005', 'SAP/客户主数据样例与金税购方纳税人识别号不一致。', { sapTaxNo: 'TAX-C1003', goldenTaxNo: 'TAX-C1003-WRONG' }, '暂停封账，核对客户主数据样例与票面购方信息。')
]

const rules = [
  rule('40000000-0000-4000-8000-000000000001', 'MATCH_GROSS_TOLERANCE', '金额匹配容差', 'matching', 10, { metric: 'grossAmount' }, { tolerance: 0.01 }),
  rule('40000000-0000-4000-8000-000000000002', 'ENRICH_PRODUCT_INCOME', '成品收入类型映射', 'enrichment', 20, { field: 'materialGroup', equals: '成品' }, { targetField: 'incomeType', value: '主营业务收入' }),
  rule('40000000-0000-4000-8000-000000000003', 'BLOCK_HIGH_EXCEPTION', '高风险异常阻断封账', 'exception', 30, { severity: 'high', status: 'open' }, { blockSeal: true })
]

const config = {
  title: 'Sales Reconciliation · Remote View Preview',
  workspaceRoot,
  instanceId: 'sales-reconciliation-preview',
  component: { root: componentRoot, runtime: 'react' },
  hostContext: {
    manifest: { key: 'sales_reconciliation-workbench' },
    payload: {},
    initialQuery: { page: 1, pageSize: 100, parameters: {} },
    runtimeScope: { projectId: '99999999-9999-4999-8999-999999999999' },
    locale: 'zh-Hans',
    theme: { mode: 'light', density: 'compact', tokens: {} },
    debug: { enabled: false, production: true }
  },
  state: {
    batches: [batch],
    invoices,
    exceptions,
    rules,
    runs: [{
      id: '50000000-0000-4000-8000-000000000001',
      status: 'success',
      phase: 'completed',
      progress: 100,
      jobId: 'sales-reconciliation-demo-job',
      execution: { conversationId: 'conversation-one', threadId: 'thread-one', executionId: 'execution-one' },
      metrics: { invoiceCount: 8, matchedCount: 4, exceptionCount: 5 },
      startedAt: '2026-07-24T08:20:00.000Z',
      finishedAt: '2026-07-24T08:20:03.000Z',
      createdAt: '2026-07-24T08:20:00.000Z'
    }, {
      id: '50000000-0000-4000-8000-000000000002', status: 'failed', phase: 'failed', progress: 45,
      execution: { conversationId: 'conversation-two', threadId: 'thread-two', executionId: 'execution-two' },
      errorMessage: 'Source validation failed', createdAt: '2026-07-24T08:10:00.000Z',
      finishedAt: '2026-07-24T08:10:01.000Z'
    }],
    audit: [
      { ...audit('对账完成，进入异常复核', '2026-07-24T08:20:03.000Z'), entityType: 'run', entityId: '50000000-0000-4000-8000-000000000001', action: 'completed', execution: { conversationId: 'conversation-one', threadId: 'thread-one', executionId: 'execution-one' }, detail: { invoiceCount: 8, matchedCount: 4 } },
      audit('四类源文件校验通过', '2026-07-24T08:19:58.000Z'),
      audit('导入物料/开票用户主数据', '2026-07-24T08:19:50.000Z')
    ],
    requestCount: 0,
    mutationCount: 0,
    resizeCount: 0, commands: [], dataRequests: 0
  },
  async handleRequest(message, { state }) {
    state.requestCount += 1
    if (message.type === 'invokeClientCommand') {
      if (message.commandKey !== 'workbench.navigation.open') return { result: { success: false, code: 'unsupported' } }
      state.commands.push(message.payload)
      return { result: { success: true, status: 'opened' } }
    }
    if (message.type === 'requestData') {
      state.dataRequests += 1
      const query = message.query ?? {}
      const parameters = query.parameters ?? {}
      const table = parameters.table ?? 'batches'
      if (table === 'overview') return { data: { item: overview(state), meta: { tableKey: table, detail: overview(state) } } }
      if (table === 'batches') return { data: tableData(table, state.batches) }
      if (table === 'invoices') return { data: tableData(table, state.invoices) }
      if (table === 'customers') return { data: tableData(table, customerSummaries(state.invoices)) }
      if (table === 'exceptions') return { data: tableData(table, state.exceptions) }
      if (table === 'rules') return { data: tableData(table, state.rules) }
      if (table === 'runs') return { data: tableData(table, state.runs) }
      throw new Error(`Unsupported preview table '${table}'`)
    }
    if (message.type === 'executeFileAction') {
      state.mutationCount += 1
      const role = message.input?.role
      const batchItem = state.batches[0]
      if (batchItem.sourceReadiness[role]) {
        batchItem.sourceReadiness[role] = {
          ready: true,
          fileName: message.file?.name ?? `${role}.xlsx`,
          rowCount: role === 'sap_invoice' ? 8 : role === 'golden_tax' ? 7 : role === 'customer_master' ? 4 : 3
        }
      }
      return { data: { success: true, data: { role } } }
    }
    if (message.type === 'executeAction') {
      state.mutationCount += 1
      const input = message.input ?? {}
      if (message.actionKey === 'refresh') return { data: { success: true } }
      if (message.actionKey === 'save_invoice_drafts') {
        for (const change of input.changes ?? []) {
          const row = state.invoices.find((item) => item.id === change.id)
          if (row) Object.assign(row, change, { rowVersion: row.rowVersion + 1 })
        }
        state.audit.unshift(audit(input.changeSummary, new Date().toISOString()))
        return { data: { success: true, data: input.changes } }
      }
      if (message.actionKey === 'submit_exception_review') {
        const item = state.exceptions.find((candidate) => candidate.id === input.exceptionId)
        if (!item) throw new Error('Exception not found')
        Object.assign(item, {
          status: 'resolved',
          decision: input.decision,
          ownerId: input.ownerId || 'preview-user',
          reviewNote: input.reviewNote
        })
        recalculateOpenCounts(state)
        state.audit.unshift(audit(input.changeSummary, new Date().toISOString()))
        return { data: { success: true, data: item } }
      }
      if (message.actionKey === 'set_rule_status') {
        const source = state.rules.find((candidate) => candidate.id === input.ruleId)
        if (!source) throw new Error('Rule not found')
        const previous = state.rules
          .filter((candidate) => candidate.ruleCode === source.ruleCode)
          .sort((left, right) => right.version - left.version)[0]
        if (previous?.status === 'active') previous.status = 'paused'
        const item = {
          ...source,
          id: crypto.randomUUID(),
          status: input.status,
          version: (previous?.version ?? 0) + 1,
          updatedAt: new Date().toISOString()
        }
        state.rules.push(item)
        state.audit.unshift(audit(input.changeSummary, new Date().toISOString()))
        return { data: { success: true, data: item } }
      }
      if (message.actionKey === 'upsert_rule') {
        const previous = state.rules.filter((item) => item.ruleCode === input.ruleCode).sort((a, b) => b.version - a.version)[0]
        const item = { ...input, id: crypto.randomUUID(), version: (previous?.version ?? 0) + 1, updatedAt: new Date().toISOString() }
        state.rules.push(item)
        return { data: { success: true, data: item } }
      }
      if (message.actionKey === 'start_run') {
        const item = { id: crypto.randomUUID(), status: 'success', phase: 'completed', progress: 100, createdAt: new Date().toISOString(), finishedAt: new Date().toISOString() }
        state.runs.unshift(item)
        return { data: { success: true, data: { runId: item.id, status: 'queued' } } }
      }
      if (message.actionKey === 'seal_batch') {
        if (state.exceptions.some((item) => item.status === 'open' && item.severity === 'high')) {
          return { data: { success: false, message: { zh_Hans: '仍有高风险异常未解决', en_US: 'High-risk exceptions remain open' } } }
        }
        state.batches[0].status = 'sealed'
        state.batches[0].sealedAt = new Date().toISOString()
        return { data: { success: true, data: state.batches[0] } }
      }
      if (message.actionKey === 'export_batch') {
        return { data: { success: true, data: { exportId: 'preview-export', file: { fileKey: 'preview-export', targetId: batch.id, name: 'DEMO-2026-06-R1-sales-reconciliation-result.xlsx' } } } }
      }
      if (message.actionKey === 'open_project') return { data: { success: true, data: { workspaceProjectId: batch.workspaceProjectId } } }
      if (message.actionKey === 'create_revision') return { data: { success: true, data: state.batches[0] } }
      return { data: { success: true } }
    }
    if (message.type === 'requestFileAccess') {
      return { data: { url: 'data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,UEs=', fileName: 'DEMO-2026-06-R1-sales-reconciliation-result.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } }
    }
    throw new Error(`Unsupported preview request '${message.type}'`)
  },
  handleEvent(message, { state }) {
    if (message.type === 'resize') state.resizeCount += 1
  }
}

function invoice(id, invoiceNo, customerCode, customerName, materialCode, materialName, grossAmount, taxAmount, netAmount, status, materialGroup, invoiceUser, incomeType, grossDifference = 0, taxDifference = 0) {
  return { id, invoiceNo, customerCode, customerName, customerTaxNo: `TAX-${customerCode}`, invoiceDate: '2026-06-18', materialCode, materialName, grossAmount, taxAmount, netAmount, status, materialGroup, invoiceUser, incomeType, grossDifference, taxDifference, netDifference: grossDifference - taxDifference, rowVersion: 1 }
}

function exceptionCase(id, invoiceRecordId, type, severity, title, reason, evidence, aiSuggestion) {
  return { id, invoiceRecordId, type, severity, status: 'open', title, reason, evidence, aiSuggestion, createdAt: '2026-07-24T08:20:03.000Z' }
}

function rule(id, ruleCode, name, ruleType, priority, conditionJson, actionJson) {
  return { id, ruleCode, name, ruleType, status: 'active', version: 1, priority, conditionJson, actionJson, description: `${name} demo configuration`, updatedAt: '2026-07-24T08:10:00.000Z' }
}

function audit(summary, createdAt) {
  return { id: crypto.randomUUID(), entityType: 'batch', entityId: batch.id, action: 'preview', summary, createdById: 'preview-user', createdAt }
}

function tableData(key, items) {
  return { items, total: items.length, summary: { tableKey: key }, meta: { tableKey: key, table: { key, items, total: items.length, page: 1, pageSize: 100 } } }
}

function overview(state) {
  return { batch: state.batches[0], totals: state.batches[0].totals, sourceReadiness: state.batches[0].sourceReadiness, priorityExceptions: state.exceptions.filter((item) => item.status === 'open').slice(0, 6), recentAudit: state.audit.slice(0, 10), recentRuns: state.runs.slice(0, 3) }
}

function recalculateOpenCounts(state) {
  const open = state.exceptions.filter((item) => item.status === 'open')
  state.batches[0].totals.exceptionCount = open.length
  state.batches[0].totals.blockingCount = open.filter((item) => item.severity === 'high').length
}

function customerSummaries(rows) {
  const goldenGross = { C1001: 169000, C1002: 33900, C1003: 101700, C1004: 113000 }
  const result = new Map()
  for (const row of rows) {
    const current = result.get(row.customerCode) ?? { customerCode: row.customerCode, customerName: row.customerName, invoiceCount: 0, sapGross: 0, sapTax: 0, sapNet: 0, goldenGross: goldenGross[row.customerCode] ?? 0, goldenTax: 0, goldenNet: 0 }
    current.invoiceCount += 1
    current.sapGross += row.grossAmount
    current.sapTax += row.taxAmount
    current.sapNet += row.netAmount
    result.set(row.customerCode, current)
  }
  return [...result.values()].map((item) => ({ ...item, grossDifference: item.sapGross - item.goldenGross, taxDifference: item.sapTax - item.goldenTax, netDifference: item.sapNet - item.goldenNet }))
}

config.views = { [config.hostContext.manifest.key]: { component: config.component, hostContext: config.hostContext } }
export default config
