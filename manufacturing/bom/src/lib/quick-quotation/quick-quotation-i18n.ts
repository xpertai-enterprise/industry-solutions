import type { I18nObject } from '@xpert-ai/contracts'
import { repairBomFileNameEncoding } from '../bom-file-name'

export function quickQuotationText(en_US: string, zh_Hans: string): I18nObject {
  return { en_US, zh_Hans }
}

export function normalizeQuickQuotationUploadFileName(value: string): string {
  return repairBomFileNameEncoding(value)
}

export function quickQuotationImportedFamilyDescription(fileName: string, locale?: string): string {
  const normalized = normalizeQuickQuotationUploadFileName(fileName)
  return isZhLocale(locale) ? `导入自 ${normalized}` : `Imported from ${normalized}`
}

export function localizeQuickQuotationFamilyDescription(description: string | undefined, locale?: string): string | undefined {
  const value = description?.trim()
  if (!value) return description
  const imported = /^(?:Imported from|导入自)\s+(.+)$/.exec(value)
  return imported ? quickQuotationImportedFamilyDescription(imported[1], locale) : value
}

export function quickQuotationWorkspaceFileOwnerError(locale?: string | null): string {
  return isZhLocale(locale)
    ? 'Workspace 文件属于其他 Agent'
    : 'Workspace file belongs to another agent'
}

function isZhLocale(locale?: string | null): boolean {
  return locale?.trim().replace(/_/g, '-').toLowerCase().startsWith('zh') ?? false
}

const ACTION_MESSAGES: Record<string, I18nObject> = {
  'Quick quotation refreshed': quickQuotationText('Quick quotation refreshed', '快速报价已刷新'),
  'Super BOM family created': quickQuotationText('Super BOM family created', '超级 BOM 产品族已创建'),
  'Super BOM draft created': quickQuotationText('Super BOM draft created', '超级 BOM 草稿版本已创建'),
  'Super BOM family updated': quickQuotationText('Super BOM family updated', '超级 BOM 产品族已更新'),
  'Super BOM family activated': quickQuotationText('Super BOM family activated', '超级 BOM 产品族已恢复'),
  'Super BOM family archived': quickQuotationText('Super BOM family archived', '超级 BOM 产品族已停用'),
  'Super BOM model saved': quickQuotationText('Super BOM model saved', '超级 BOM 模型已保存'),
  'Super BOM version published': quickQuotationText('Super BOM version published', '超级 BOM 版本已发布'),
  'Super BOM draft deleted': quickQuotationText('Super BOM draft deleted', '超级 BOM 草稿已删除'),
  'Super BOM workbook imported': quickQuotationText('Super BOM workbook imported', '超级 BOM 工作簿已导入'),
  'Quick quotation project created': quickQuotationText('Quick quotation project created', '快速报价项目已创建'),
  'Quick quotation project copied': quickQuotationText('Quick quotation project copied', '已复制为新的快速报价项目'),
  'Quick quotation project revision created': quickQuotationText('Quick quotation project revision created', '报价修订已创建'),
  'Configuration fact saved': quickQuotationText('Configuration fact saved', '配置事实已保存'),
  'Product configuration saved': quickQuotationText('Product configuration saved', '产品配置已保存'),
  'Drawing linked and facts imported': quickQuotationText('Drawing linked and facts imported', '图纸已关联并导入配置事实'),
  'Quick quotation source extraction stopped': quickQuotationText('Quick quotation source extraction stopped', '资料解析已停止'),
  'Quick quotation source extraction restarted': quickQuotationText('Quick quotation source extraction restarted', '资料已重新开始解析'),
  'Quick quotation source file resolved': quickQuotationText('Quick quotation source file resolved', '来源证据文件已打开'),
  'Technical BOM generated': quickQuotationText('Technical BOM generated', '技术 BOM 已生成'),
  'Technical BOM line saved': quickQuotationText('Technical BOM line saved', '技术 BOM 行已保存'),
  'Technical BOM line deleted': quickQuotationText('Technical BOM line deleted', '技术 BOM 行已删除'),
  'Technical BOM lines reordered': quickQuotationText('Technical BOM lines reordered', '技术 BOM 行顺序已更新'),
  'Technical BOM adjustment revision created': quickQuotationText('Technical BOM adjustment revision created', '技术 BOM 调整修订已创建'),
  'Technical BOM validated': quickQuotationText('Technical BOM validated', '技术 BOM 已校验'),
  'Technical BOM locked': quickQuotationText('Technical BOM locked', '技术 BOM 已锁定'),
  'Costing revision created': quickQuotationText('Costing revision created', '成本版本已生成'),
  'Costing revision locked': quickQuotationText('Costing revision locked', '成本版本已锁定'),
  'Quotation revision created': quickQuotationText('Quotation revision created', '报价版本已生成'),
  'Quotation revision locked': quickQuotationText('Quotation revision locked', '报价版本已锁定'),
  'Quick quotation workbook exported': quickQuotationText('Quick quotation workbook exported', '快速报价工作簿已导出'),
  'Unsupported quick quotation view': quickQuotationText('Unsupported quick quotation view', '不支持的快速报价视图'),
  'Unsupported quick quotation action': quickQuotationText('Unsupported quick quotation action', '不支持的快速报价操作'),
  'Quick quotation action failed': quickQuotationText('Quick quotation action failed', '快速报价操作失败')
}

export function quickQuotationActionMessage(message: string): I18nObject {
  return ACTION_MESSAGES[message] ?? quickQuotationText(message, message)
}

/** Keep domain errors useful in the UI without leaking an English-only service message. */
export function quickQuotationErrorDetail(error: unknown): I18nObject {
  const message = error instanceof Error ? error.message : String(error)
  const exact: Record<string, I18nObject> = {
    'Active Super BOM family was not found': quickQuotationText('Active Super BOM family was not found.', '未找到可用的超级 BOM 产品族。'),
    'The Super BOM family has no published version': quickQuotationText('The Super BOM family has no published version.', '该超级 BOM 产品族尚无已发布版本。'),
    'Drawing document was not found': quickQuotationText('Drawing document was not found.', '未找到要关联的图纸。'),
    'The project has no technical BOM revision': quickQuotationText('The project has no technical BOM revision.', '当前项目尚未生成技术 BOM。'),
    'The locked technical BOM has no active material lines': quickQuotationText('The locked technical BOM has no active material lines.', '已锁定技术 BOM 中没有可计价的有效物料行。'),
    'Only a validated costing revision can be locked': quickQuotationText('Only a validated costing revision can be locked.', '只有已校验且全部定价的成本版本才能锁定。'),
    'All material lines must be priced before locking costing': quickQuotationText('All material lines must be priced before locking costing.', '锁定成本前必须为全部物料行定价。'),
    'Costing must be locked before generating a quotation revision': quickQuotationText('Costing must be locked before generating a quotation revision.', '生成报价版本前必须先锁定成本版本。'),
    'Workspace files runtime capability is not available': quickQuotationText('Workspace Files is unavailable.', '当前运行环境未提供 Workspace Files 能力。'),
    'Workspace file URL is unavailable': quickQuotationText('Workspace file URL is unavailable.', 'Workspace 文件下载地址不可用。')
  }
  if (exact[message]) return exact[message]
  if (message.includes('unresolved conflicting values') || message.includes('multiple confirmed values')) {
    return quickQuotationText(message, '产品配置仍有冲突来源值，请在“产品配置”中确认唯一值。')
  }
  if (message.includes('has not been selected')) {
    return quickQuotationText(message, '必填产品特征尚未配置，请补充后再继续。')
  }
  if (message.includes('requires a text value') || message.includes('requires a numeric value') || message.includes('requires a boolean value') || message.includes('requires one or more option values') || message.includes('requires exactly one option value')) {
    return quickQuotationText(message, '产品配置值与 Feature 定义的类型不一致，请修正后重试。')
  }
  if (message.includes('contains an unsupported option value')) {
    return quickQuotationText(message, '产品配置包含当前 Feature 未定义的选项，请重新选择。')
  }
  if (message.includes('is not defined by the selected Super BOM version')) {
    return quickQuotationText(message, '提交的产品特征不属于当前超级 BOM 发布版本，请刷新后重试。')
  }
  if (message.includes('duplicate or invalid option') || message.includes('options must use string values')) {
    return quickQuotationText(message, 'Feature 选项编码和值必须唯一；多选 Feature 的选项值必须为文本。')
  }
  const missingProjectionRole = message.match(
    /^Technical BOM projection failed: Standard PBOM does not map required structure role '([^']+)'$/
  )
  if (missingProjectionRole) {
    return quickQuotationText(
      message,
      `技术 BOM 生成失败：标准 PBOM 未映射必需结构角色“${missingProjectionRole[1]}”，请维护该 PBOM 产品画像中的角色关联。`
    )
  }
  const ambiguousProjectionRole = message.match(
    /^Technical BOM projection failed: Structure role '([^']+)' maps to multiple Standard PBOM rows but is not repeatable$/
  )
  if (ambiguousProjectionRole) {
    return quickQuotationText(
      message,
      `技术 BOM 生成失败：结构角色“${ambiguousProjectionRole[1]}”映射到多个标准 PBOM 行，但该角色不是可重复角色，请调整角色关联。`
    )
  }
  if (message.startsWith('Technical BOM projection failed:')) {
    return quickQuotationText(message, '技术 BOM 结构投影失败，请检查标准 PBOM 的结构角色关联。')
  }
  const unknownRuleFact = message.match(/^Super BOM rule '([^']+)' references unknown or not-yet-derived fact '([^']+)'$/)
  if (unknownRuleFact) {
    return quickQuotationText(message, `配置规则“${unknownRuleFact[1]}”引用了未知或尚未生成的特征“${unknownRuleFact[2]}”，请修正规则或恢复该特征编码。`)
  }
  if (message.includes('cannot be locked')) {
    return quickQuotationText(message, '当前版本仍有阻断问题，完成校验修正后才能锁定。')
  }
  if (message.includes('revision conflict')) {
    return quickQuotationText(message, '数据已被其他操作更新，请刷新后重试。')
  }
  if (message.includes('line order')) {
    return quickQuotationText(message, '技术 BOM 行顺序已变化，请刷新后重新拖动。')
  }
  if (message.includes('insertion anchor')) {
    return quickQuotationText(message, '要插入位置的技术 BOM 行已不存在，请刷新后重试。')
  }
  if (message.includes('cannot be edited')) {
    return quickQuotationText(message, '已锁定或已替代的版本不能修改，请创建新修订。')
  }
  if (message.includes('referenced by quotation projects cannot be deleted')) {
    return quickQuotationText(message, '该超级 BOM 版本已被报价项目引用，不能删除。')
  }
  if (message.includes('Only draft Super BOM versions can be edited')) {
    return quickQuotationText(message, '只有草稿版本可以修改或删除，请先创建新修订。')
  }
  if (message.startsWith('Super BOM workbook could not be read') || message === 'Super BOM workbook is empty') {
    return quickQuotationText(
      'The Super BOM workbook could not be read. Verify that it is a valid, unencrypted .xlsx file.',
      '无法读取超级 BOM 工作簿，请确认文件是有效、未加密且未损坏的 .xlsx 文件。'
    )
  }
  if (message === 'Super BOM workbook contains no worksheets') {
    return quickQuotationText('The Super BOM workbook contains no worksheets.', '超级 BOM 工作簿中没有可读取的工作表。')
  }
  const missingSheet = message.match(/^Workbook is missing required worksheet '([^']+)'$/)
  if (missingSheet) {
    return quickQuotationText(message, `超级 BOM 工作簿缺少必需的“${missingSheet[1]}”工作表。`)
  }
  if (message.startsWith("Worksheet '") || /^(Features|Nodes|Rules) row \d+/.test(message)) {
    return quickQuotationText(message, `超级 BOM 工作簿内容校验失败：${message}`)
  }
  if (message.includes('is required')) {
    return quickQuotationText(message, '缺少必填输入，请补充后重试。')
  }
  return quickQuotationText(message, '快速报价操作失败，请检查当前阶段状态和输入。')
}
