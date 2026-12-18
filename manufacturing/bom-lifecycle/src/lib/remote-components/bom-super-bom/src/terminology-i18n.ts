const en = {
  title: 'Unified terminology', features: 'Object features', canonical: 'Canonical term', aliases: 'Equivalent terms',
  add: 'Add term', edit: 'Edit term', remove: 'Delete term', export: 'Export terms', import: 'Import terms', template: 'Download Excel template',
  search: 'Search terms and aliases', empty: 'No terms yet', save: 'Apply to draft', cancel: 'Cancel',
  help: 'Enter one equivalent term per line. Save the model to persist changes. Extraction uses the glossary frozen with the Super BOM version.',
  importHelp: 'Excel has two columns: Canonical term and Equivalent terms (one per line within the cell). Import adds terms or updates matching canonical terms; other terms are retained.',
  invalid: 'Unable to apply terms. Check required names, duplicate or ambiguous aliases, and the Excel column headers. Maximum 500 terms, 50 aliases per term; formulas are not supported.',
  count: '{count} terms', prev: 'Previous', next: 'Next', page: '{page} / {pages}', file: 'super-bom-terminology.xlsx'
} as const
const zh: Record<keyof typeof en, string> = {
  title: '统一术语表', features: '对象特征', canonical: '最终术语', aliases: '等价术语',
  add: '新增术语', edit: '编辑术语', remove: '删除术语', export: '导出术语', import: '导入术语', template: '下载 Excel 模板',
  search: '搜索最终术语或等价术语', empty: '暂无术语', save: '应用到草稿', cancel: '取消',
  help: '每行一个等价术语。应用后保存模型；特征提取使用随超级 BOM 版本冻结的术语表。',
  importHelp: 'Excel 包含“最终术语”和“等价术语”两列；等价术语在单元格内按换行分隔。导入新增或更新同名最终术语，保留其他术语。',
  invalid: '术语未应用。请检查必填名称、重复或歧义别名以及 Excel 表头。最多 500 条术语，每条 50 个别名；不支持公式。',
  count: '共 {count} 条', prev: '上一页', next: '下一页', page: '{page} / {pages}', file: '超级BOM统一术语表.xlsx'
}
export function createTerminologyI18n(locale: string) {
  const catalog = ['zh', 'zh-CN', 'zh-SG', 'zh-Hans', 'zh_Hans'].includes(locale) ? zh : en
  return (key: keyof typeof en, values: Record<string, number> = {}) => catalog[key].replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''))
}
