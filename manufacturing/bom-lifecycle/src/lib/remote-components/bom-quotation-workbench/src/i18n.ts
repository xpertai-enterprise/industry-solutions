export type Locale = 'zh-Hans' | 'en-US'
const messages = {
  'zh-Hans': {
    title: '成本与报价工作台', subtitle: '从锁定技术 BOM 生成完整成本分析表和客户产品报价单。', refresh: '刷新', case: 'BOM 业务任务', priceList: '物料价格表',
    assumptions: '成本假设', calculate: '自动核价', validate: '校验成本', lockCost: '锁定成本', createQuote: '生成报价版本', lockQuote: '锁定报价', export: '导出 Excel 报价单',
    workbook: '正式成本报价簿', costLines: '核价叶子明细', integration: '报价系统对接', materialNo: '物料号', description: '物料名称', quantity: '数量', unitPrice: '未税单价', amount: '金额', source: '价格来源',
    materialCost: '材料成本', scrapCost: '损耗成本', manufacturingCost: '制造成本', salesCost: '销售成本', totalCost: '内部总成本', subtotal: '未税报价', tax: '税额', total: '价税合计', margin: '目标毛利率',
    noCosting: '尚未生成成本修订。请选择价格表并执行自动核价。', noQuote: '成本锁定后可生成客户报价版本。', configure: '未配置', connected: '已配置', test: '测试连接', submit: '提交报价系统',
    integrationPlaceholder: '报价系统适配器已就绪；未配置接口时仅返回占位状态，不会伪造提交结果。', confirmLockCost: '锁定当前成本修订？', confirmLockCostDesc: '锁定后该成本修订不可修改，新的价格或假设必须创建新修订。',
    confirmLockQuote: '锁定并提交当前报价门禁？', confirmLockQuoteDesc: '锁定报价将使 Case 进入合同准备阶段。', cancel: '取消', confirm: '确认', customer: '客户名称', validDays: '有效天数', currency: '币种',
    scrapRate: '损耗率', laborCost: '人工成本', depreciationCost: '折旧成本', energyCost: '能源成本', otherCost: '其他制造成本', salesCostInput: '销售成本', taxRate: '税率', marginRate: '目标毛利率',
    save: '应用并核价', unpriced: '未定价', priceMatched: '价格表匹配', loading: '正在加载成本与报价工作台…', selectCase: '请选择一个 BOM 业务任务。', status: '状态', revision: '版本'
  },
  'en-US': {
    title: 'Quotation Workbench', subtitle: 'Create internal costing and customer quotation revisions from a locked Technical BOM.', refresh: 'Refresh', case: 'BOM business task', priceList: 'Material price list',
    assumptions: 'Cost assumptions', calculate: 'Auto cost', validate: 'Validate costing', lockCost: 'Lock costing', createQuote: 'Create quotation', lockQuote: 'Lock quotation', export: 'Export Excel quotation',
    workbook: 'Quotation workbook', costLines: 'Cost details', integration: 'Quotation system', materialNo: 'Material No.', description: 'Description', quantity: 'Quantity', unitPrice: 'Unit price', amount: 'Amount', source: 'Price source',
    materialCost: 'Material cost', scrapCost: 'Scrap cost', manufacturingCost: 'Manufacturing cost', salesCost: 'Sales cost', totalCost: 'Internal total cost', subtotal: 'Subtotal', tax: 'Tax', total: 'Total', margin: 'Target margin',
    noCosting: 'No costing revision yet. Select a price list and run auto costing.', noQuote: 'Lock costing before creating a customer quotation.', configure: 'Not configured', connected: 'Configured', test: 'Test connection', submit: 'Submit quotation',
    integrationPlaceholder: 'The integration adapter is ready. Without configuration it returns a placeholder and never fabricates submission.', confirmLockCost: 'Lock this costing revision?', confirmLockCostDesc: 'A locked costing revision is immutable. New prices or assumptions require a new revision.',
    confirmLockQuote: 'Lock the current quotation?', confirmLockQuoteDesc: 'Locking the quotation advances the case to contract preparation.', cancel: 'Cancel', confirm: 'Confirm', customer: 'Customer', validDays: 'Valid days', currency: 'Currency',
    scrapRate: 'Scrap rate', laborCost: 'Labor cost', depreciationCost: 'Depreciation', energyCost: 'Energy cost', otherCost: 'Other manufacturing', salesCostInput: 'Sales cost', taxRate: 'Tax rate', marginRate: 'Target margin',
    save: 'Apply and calculate', unpriced: 'Unpriced', priceMatched: 'Price list', loading: 'Loading quotation workbench…', selectCase: 'Select a BOM business task.', status: 'Status', revision: 'Revision'
  }
} as const
export type MessageKey = keyof typeof messages['zh-Hans']
export function normalizeLocale(value: unknown): Locale { return typeof value === 'string' && value.toLowerCase().startsWith('en') ? 'en-US' : 'zh-Hans' }
export function createI18n(locale: Locale) { return { locale, t: (key: MessageKey) => messages[locale][key] } }
