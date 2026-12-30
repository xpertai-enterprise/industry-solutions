import { DomainRuleViolation } from '../../domain/errors'
import type { FeatureGapInput } from './contracts'

/** Shared by both discovery entry points; product scope and evidence stay separate. */
export const REQUIREMENT_CLASSIFICATION_GUIDANCE = `要求分类使用统一规则：先核对原文适用范围，再按含义选择类别，不按是否填写 detail 决定类别。
- 明确但模型没有字段的产品属性用 new_feature；已有字段选项缺失用 enum_extension；已有字段别名用 alias；单位换算用 normalization。
- 商务、交付、发票、质保、验收程序条款用 business_info，不能因不在特征模型中就一律新增特征；明确的组件或结构约束用 structure_change。业务归类不表示交付义务已完成。
- 仅在适用范围、含义或取值确实尚未明确时用 clarification，并在 detail 中写出具体 unresolved 问题；原文已有明确条件不等于条件不明。已适用、有明确值且 unresolved=[] 的要求必须选具体类别。
- 任意类别都可以保留 detail 说明条件和依据；detail 的存在不会将明确要求转为待澄清。不得编造未决问题来绕过分类校验。
- 同一合同公共条款在各适用产品使用同一含义和分类，名称不包含当前型号、行号或取值；产品身份由 productLineId 和证据范围记录。已由字段完整表达的要求不重复建缺口。`

export function hasUnresolvedRequirement(gap: FeatureGapInput) {
  return Boolean(gap.detail && (gap.detail.applicability !== 'applies' || gap.detail.unresolved.length > 0))
}

/** Discovery must choose a concrete channel; investigation may still await human resolution. */
export function assertDiscoveredRequirement(gap: FeatureGapInput) {
  if (gap.category === 'clarification' && gap.detail?.applicability === 'applies' && !gap.detail.unresolved.length && gap.value !== null && gap.value !== '') {
    throw new DomainRuleViolation('clear_requirement_category_required',
      '该要求已明确适用且有明确取值，没有未决问题。请根据原文改用 new_feature、enum_extension、alias、normalization、business_info 或 structure_change；保留真实条件及证据，不编造澄清问题。')
  }
}

// A model's category or impact flag alone cannot exempt a clause from review.
// Require financial wording in both the label and every original excerpt.
// Any unrecognized text (including a second obligation) stays in review.
const financialSubject = /付款|支付|结算|收款|预付|尾款|货款|账期|发票|开票|税率|增值税|含税|单价|总价|价款|币种|\b(?:payment|invoice|invoicing|vat|currency|price|tax)\b/i
const financialSubjects = new RegExp(financialSubject.source, 'gi')
const paymentTerms = /方式|条件|条款|要求|类型|金额|比例|期限|日期|时间|信息|合同|签订|生效|人民币|美元|欧元|银行|电汇|汇款|转账|转帐|承兑|汇票|现金|现款|全额|款项|定金|订金|分期|一次性|付清|专用|普通|电子|开具|提供|收到|采用|按|为|的|和|及|或|不|后|前|内|天|日|月|元|款|付|\b(?:terms?|method|by|bank|transfer|wire|electronic|rate|net|days?|cny|rmb|usd|eur)\b/gi

function financialOnly(text: string) {
  return text.replace(financialSubjects, '').replace(paymentTerms, '').replace(/[\d\s.,，。:：、;；%％()（）¥￥$/-]/g, '') === ''
}

export function isCommercialReference(input: FeatureGapInput): boolean {
  if (input.category !== 'business_info' || input.featureKey || input.modelChange || hasUnresolvedRequirement(input)) return false
  if (input.detail && input.detail.relation !== 'standalone') return false
  if (typeof input.value !== 'string' && typeof input.value !== 'number') return false
  const fields = [input.label, String(input.value), input.unit ?? '', input.suggestion ?? '']
  if (input.detail) fields.push(input.detail.subject, input.detail.condition, input.detail.constraint, input.detail.relatedClause)
  return financialSubject.test(input.label) && fields.every(financialOnly) && input.evidence.length > 0 &&
    input.evidence.every(({ quote }) => financialSubject.test(quote) && financialOnly(quote))
}
