import { parseRuleContent } from './rule-content'
import type { BomRuleStatus } from '../../../evolution/bom-rule-admin.contracts'
import type { ruleAdminI18n } from './rule-admin-i18n'

export function RuleContent({ title, content, targetId, t }: { title: string; content?: string | null; targetId: BomRuleStatus['targetId']; t: ReturnType<typeof ruleAdminI18n> }) {
  const rule = parseRuleContent(content, targetId)
  const rows: { label: string; value: string }[] = []
  if (rule?.kind === 'bom.feature_binding') {
    for (const binding of rule.bindings) rows.push({
      label: `${t(binding.sourceKind)} · ${binding.sourceAttributeCode} → ${binding.featureKey}`,
      value: `${t(binding.active ? 'enabled' : 'disabled')} · ${t(binding.confirmationPolicy)} · ${t(binding.conflictPolicy)} · ${t('priority')}: ${binding.priority} · ${t('family')}: ${binding.productFamilyId} · ${t('modelVersion')}: ${binding.superBomVersionId}`
    })
  } else if (rule?.kind === 'bom.normalization_policy') {
    rows.push({ label: t('trueAliases'), value: rule.booleanTrueAliases.join(', ') || t('none') }, { label: t('falseAliases'), value: rule.booleanFalseAliases.join(', ') || t('none') })
    for (const mapping of rule.unitMappings) rows.push({ label: t('unitConversion'), value: `${mapping.sourceUnit} × ${mapping.factor} → ${mapping.targetUnit}` })
    for (const alias of rule.valueAliases ?? []) rows.push({ label: `${t('valueAlias')} · ${alias.featureKey}`, value: `${alias.alias} → ${alias.value}` })
    rows.push({ label: t('unknownUnit'), value: t(rule.unknownUnitPolicy === 'reject' ? 'rejectUnit' : 'reviewUnit') }, { label: t('enumMatch'), value: t('normalizedExact') })
  } else if (rule?.kind === 'bom.pbom_matching_policy') {
    rows.push({ label: t('recommendationThreshold'), value: `${rule.recommendationThreshold * 100}%` }, { label: t('featureWeight'), value: String(rule.defaultFeatureWeight) },
      { label: t('requiredFeatures'), value: t('requiredFeaturesHint') }, { label: t('developmentOverride'), value: t(rule.developmentOverrideAllowed ? 'enabled' : 'disabled') })
  } else if (rule?.kind === 'bom.ocr_routing_policy') {
    rows.push({ label: t('observationMode'), value: t('observationOnly') }, { label: t('capturedFields'), value: rule.capturedFields.map(field => t(field)).join(', ') })
  }
  return <div className="min-w-0 space-y-2">
    <h3 className="text-sm font-medium">{title}</h3>
    {!rule ? <p className="text-sm text-muted-foreground">{t(content ? 'unreadable' : 'noVersion')}</p> : !rows.length ? <p className="text-sm text-muted-foreground">{t('none')}</p> : <>
      <dl className="space-y-3">{rows.slice(0, 8).map((row, index) => <div key={index} className="min-w-0 text-sm"><dt className="break-words font-medium">{row.label}</dt><dd className="break-words text-muted-foreground">{row.value}</dd></div>)}</dl>
      {rows.length > 8 && <details><summary className="cursor-pointer text-sm">{t('allRules')} ({rows.length})</summary><dl className="mt-3 space-y-3">{rows.slice(8).map((row, index) => <div key={index} className="min-w-0 text-sm"><dt className="break-words font-medium">{row.label}</dt><dd className="break-words text-muted-foreground">{row.value}</dd></div>)}</dl></details>}
    </>}
    {content && <details><summary className="cursor-pointer text-xs text-muted-foreground">{t('technical')}</summary><pre className="mt-2 max-h-80 max-w-full overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-xs">{content}</pre></details>}
  </div>
}
