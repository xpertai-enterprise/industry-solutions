import { createRemoteI18n, defineRemoteMessages, type RemoteLocale } from '../../i18n'

export type TechnicalBomDisplayLocale = RemoteLocale

export interface TechnicalBomIssueDisplayInput {
  code: string
  message?: string
}

const DISPLAY_MESSAGES = defineRemoteMessages({
  'en-US': {
    unmappedOne: '{count} unmapped row was retained safely',
    unmappedMany: '{count} unmapped rows were retained safely',
    separator: '; '
  },
  'zh-Hans': {
    unmappedOne: '共 {count} 行未映射，已安全保留',
    unmappedMany: '共 {count} 行未映射，已安全保留',
    separator: '；'
  }
})

const TECHNICAL_ISSUE_LABELS: Readonly<Record<TechnicalBomDisplayLocale, Readonly<Record<string, string>>>> = {
  'en-US': {},
  'zh-Hans': {
    missing_material_number: '物料行缺少物料号',
    invalid_quantity: '物料行数量无效',
    missing_parent: 'BOM 层级缺少父节点',
    unresolved_fact_conflict: '产品配置仍有未解决冲突',
    unpriced_material: '物料尚未定价',
    missing_required_role: '标准 PBOM 缺少必需结构角色',
    ambiguous_role_mapping: '结构角色映射不唯一'
  }
}

const PROJECTION_STATUS_LABELS: Readonly<Record<TechnicalBomDisplayLocale, Readonly<Record<string, string>>>> = {
  'en-US': {
    matched: 'Matched',
    ancestor: 'Ancestor',
    unmapped: 'Unmapped'
  },
  'zh-Hans': {
    matched: '已匹配',
    ancestor: '祖先节点',
    unmapped: '未映射'
  }
}

export function technicalIssueSummary(
  issues: readonly TechnicalBomIssueDisplayInput[],
  locale: TechnicalBomDisplayLocale
): string {
  const i18n = createRemoteI18n(DISPLAY_MESSAGES, locale)
  const unmappedCount = issues.filter((issue) => issue.code === 'unmapped_pbom_node').length
  const labels = issues
    .filter((issue) => issue.code !== 'unmapped_pbom_node')
    .map((issue) => technicalIssueLabel(issue, locale))

  if (unmappedCount > 0) {
    labels.unshift(i18n.t(unmappedCount === 1 ? 'unmappedOne' : 'unmappedMany', { count: unmappedCount }))
  }

  return labels.join(i18n.messages.separator)
}

export function projectionStatusLabel(value: string, locale: TechnicalBomDisplayLocale): string {
  if (!value) return ''
  return PROJECTION_STATUS_LABELS[locale][value] ?? value.replaceAll('_', ' ')
}

function technicalIssueLabel(issue: TechnicalBomIssueDisplayInput, locale: TechnicalBomDisplayLocale): string {
  return TECHNICAL_ISSUE_LABELS[locale][issue.code] ?? issue.message ?? issue.code.replaceAll('_', ' ')
}
