export type Locale = 'zh-Hans' | 'en-US'

const messages = {
  'zh-Hans': {
    title: '物料价格表', subtitle: '维护导入、模拟及未来外部同步价格，供技术 BOM 自动核价。', refresh: '刷新', download: '下载模板',
    upload: '上传价格表', simulate: '生成模拟价格', searchList: '搜索价格表', all: '全部', active: '启用中', inactive: '已停用',
    materialNo: '物料号', description: '物料名称', specification: '规格', unit: '单位', currency: '币种', unitPrice: '未税单价',
    minimum: '最低数量', supplier: '供应商', plant: '工厂', updatedAt: '更新时间', empty: '尚未维护物料价格。',
    selectList: '请选择价格表查看明细。', importTitle: '上传物料价格工作簿', importDescription: '使用模板填写；导入后形成新的受控价格表，不覆盖历史版本。',
    priceListName: '价格表名称', cancel: '取消', confirmImport: '确认导入', simulateTitle: '生成开发模拟价格？',
    simulateDescription: '系统将从当前工作区正式技术 BOM 物料生成确定性模拟价格，仅用于流程演示与测试。', confirm: '确认生成',
    status: '状态', entries: '条目', source: '来源', imported: '已导入', simulated: '模拟', external: '外部', manual: '手工', loading: '正在加载物料价格表…'
  },
  'en-US': {
    title: 'Material Price Lists', subtitle: 'Govern imported, simulated and future external prices used by Technical BOM costing.', refresh: 'Refresh', download: 'Download template',
    upload: 'Upload prices', simulate: 'Generate simulated prices', searchList: 'Search price lists', all: 'All', active: 'Active', inactive: 'Inactive',
    materialNo: 'Material No.', description: 'Description', specification: 'Specification', unit: 'Unit', currency: 'Currency', unitPrice: 'Unit price',
    minimum: 'Minimum qty', supplier: 'Supplier', plant: 'Plant', updatedAt: 'Updated', empty: 'No material prices yet.',
    selectList: 'Select a price list to inspect its entries.', importTitle: 'Upload material price workbook', importDescription: 'Use the template. Import creates a governed price list without overwriting history.',
    priceListName: 'Price list name', cancel: 'Cancel', confirmImport: 'Import', simulateTitle: 'Generate development-only simulated prices?',
    simulateDescription: 'Deterministic simulated prices are created from formal Technical BOM materials for demonstration and testing only.', confirm: 'Generate',
    status: 'Status', entries: 'Entries', source: 'Source', imported: 'Imported', simulated: 'Simulated', external: 'External', manual: 'Manual', loading: 'Loading material prices…'
  }
} as const

export type MessageKey = keyof typeof messages['zh-Hans']
export function normalizeLocale(value: unknown): Locale { return typeof value === 'string' && value.toLowerCase().startsWith('en') ? 'en-US' : 'zh-Hans' }
export function createI18n(locale: Locale) { return { locale, t: (key: MessageKey) => messages[locale][key] } }
