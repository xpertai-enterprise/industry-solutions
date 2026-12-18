import { type ConflictResearch } from './investigation-contracts'
import { documentHash } from '../runtime/document-bom.store'
import { distinctFeatureValues, observationValueKey } from '../runtime/feature-observations'
import type { DocumentFeatureObservation } from '../runtime/contracts'
import type { ConflictCandidate, ConflictAnalysis } from './contracts'
import { researchScopeIssues } from './research-submission'

export function conflictFingerprint(observations: DocumentFeatureObservation[], key: string) {
  return documentHash(distinctFeatureValues(observations, key).map(o => ({ value: o.value, unit: o.unit ?? '', evidence: o.evidence.map(e => ({ sourceId: e.sourceId, sourceRevision: e.sourceRevision, chunkId: e.chunkId, quote: e.quote })).sort((a,b) => documentHash(a).localeCompare(documentHash(b))) })).sort((a,b) => documentHash(a).localeCompare(documentHash(b))))
}

export interface ExperienceOrigin {
  caseId: string; caseNo: string; caseTitle: string; customerCode: string | null
  sameCase: boolean; sameCustomer: boolean; productLineId: string; productName: string | null
}

/** Experiences are family-scoped by design; label where each one came from so cross-Case reuse is explicit. */
export function experienceOrigin(
  row: { caseId: string; productLineId: string },
  currentCase: { id: string; customerCode?: string | null },
  rowCase?: { caseNo?: string; title?: string; customerCode?: string | null } | null,
  rowProduct?: { name?: unknown } | null
): ExperienceOrigin {
  const sameCase = row.caseId === currentCase.id
  const customerCode = rowCase?.customerCode ?? null
  const sameCustomer = sameCase || Boolean(customerCode && currentCase.customerCode && customerCode === currentCase.customerCode)
  const name = rowProduct?.name
  const productName = typeof name === 'string' ? name : name && typeof name === 'object' ? (Object.values(name).find(value => typeof value === 'string' && value.trim()) as string | undefined)?.trim() ?? null : null
  return { caseId: row.caseId, caseNo: rowCase?.caseNo ?? '', caseTitle: rowCase?.title ?? '', customerCode, sameCase, sameCustomer, productLineId: row.productLineId, productName }
}
export function matchingExperience(candidate: ConflictCandidate, observations: DocumentFeatureObservation[]) {
  return conflictCandidateDiagnostics(candidate, observations).length === 0
}

/** Explain the same gate used by preparation, evaluation and later experience lookup. */
export function conflictCandidateDiagnostics(candidate: ConflictCandidate, observations: DocumentFeatureObservation[]): string[] {
  if (candidate.outcome === 'undecidable') return ['undecidable: 没有可采用的建议值。']
  const distinct = distinctFeatureValues(observations, candidate.featureKey)
  const valueKey = (value: ConflictCandidate['selectedValue']) => documentHash({ value })
  // A table cell such as "PTC" corroborates the value but cannot define a reusable
  // precedence condition. Require contextual evidence for each value instead.
  const contextualEvidence = (o: DocumentFeatureObservation) => o.evidence.filter(e => e.quote.trim().length >= 4 && e.quote.replace(/\s/g, '') !== String(o.value).replace(/\s/g, ''))
  const issues: string[] = []
  if (distinct.length < 2) issues.push('observations: 至少需要当前特征的两个不同观测值。')
  if (new Set(distinct.map(o => o.unit ?? '')).size > 1) issues.push('observations.unit: 冲突值的单位不一致，不能应用取值优先经验。')
  if (!distinct.some(o => valueKey(o.value) === valueKey(candidate.selectedValue))) issues.push('selectedValue: 建议值必须是当前特征已有的观测值；不能生成新的取值。')
  for (const [index, signal] of candidate.signals.entries()) {
    const matching = distinct.filter(o => valueKey(o.value) === valueKey(signal.value))
    const quotes = matching.flatMap(o => contextualEvidence(o).map(e => e.quote))
    if (!quotes.some(quote => quote.includes(signal.quoteContains))) {
      issues.push(`signals[${index}].quoteContains: 未匹配取值 ${JSON.stringify(signal.value)} 的已绑定上下文证据。可用证据片段：${JSON.stringify([...new Set(quotes)].slice(0, 10).map(quote => quote.slice(0, 500)))}。仅复制其中的连续原文；单元格值不作为适用条件，不得拼接整行或扩写到来源全文。`)
    }
  }
  for (const observation of distinct) {
    const evidence = contextualEvidence(observation)
    if (!evidence.length) issues.push(`observations: 取值 ${JSON.stringify(observation.value)} 只有单元格值或缺少上下文证据；应回到特征提取补充真实证据，不能编造适用条件。`)
    for (const item of evidence) {
      if (!candidate.signals.some(s => valueKey(s.value) === valueKey(observation.value) && item.quote.includes(s.quoteContains))) {
        issues.push(`signals: 未覆盖取值 ${JSON.stringify(observation.value)} 的已绑定证据 ${JSON.stringify(item.quote.slice(0, 500))}；补充其连续原文条件。`)
      }
    }
  }
  return issues
}
export function selectExperienceObservation(analysis: ConflictAnalysis, observations: DocumentFeatureObservation[], contextId = analysis.contextId) {
  if (!analysisMatches(analysis, observations, contextId)) return null
  return distinctFeatureValues(observations, analysis.candidate.featureKey).find(o => observationValueKey(o) === observationValueKey({ value: analysis.candidate.selectedValue, unit: observations.find(x => x.featureKey === analysis.candidate.featureKey)?.unit })) ?? null
}

/** Source scope is validated separately from old, often truncated value observations. */
export function researchCandidateDiagnostics(candidate: ConflictCandidate, research: ConflictResearch): string[] {
  const issues: string[] = []
  const finding = research.findings.find(f => documentHash({ value: f.value }) === documentHash({ value: candidate.selectedValue }))
  if (candidate.featureKey !== research.featureKey) issues.push('featureKey: 调查与特征不一致。')
  if (!candidate.classification || !candidate.outcome) issues.push('classification/outcome: 必须说明冲突性质和调查结论。')
  if (candidate.outcome === 'undecidable') {
    if (candidate.selectedValue !== null || candidate.signals.length) issues.push('undecidable: 不得选择取值或定义采用条件。')
    return issues
  }
  if (candidate.classification === 'insufficient_evidence') issues.push('classification: 证据不足时应暂不能决定。')
  if (!finding || finding.applicability !== 'applicable' || !finding.scopeEvidence.length) issues.push('selectedValue: 建议值必须有适用于当前产品的范围证据。')
  issues.push(...researchScopeIssues(research))
  if (candidate.classification === 'contradiction' && research.findings.some(f => f.applicability === 'not_applicable')) issues.push('classification: contradiction 表示同一适用范围内的真实矛盾，与候选 not_applicable 不一致。先核实附件范围；不同适用对象的表面冲突使用 scope_mismatch，不能靠改标签代替原文调查。')
  if (candidate.classification === 'scope_mismatch' && !research.findings.some(f => f.applicability === 'not_applicable')) issues.push('classification: scope_mismatch 必须有候选被原文适用范围排除；同一范围内矛盾不能标为范围不符。')
  for (const [index, f] of research.findings.entries()) {
    const signals = candidate.signals.filter(s => documentHash({ value: s.value }) === documentHash({ value: f.value }))
    for (const field of ['valueEvidence', 'scopeEvidence'] as const) {
      for (const [j, evidence] of f[field].entries()) {
        if (!signals.some(s => evidence.quote.includes(s.quoteContains))) issues.push(`signals: 未覆盖 findings[${index}].${field}[${j}]，候选 ${JSON.stringify(f.value)}，chunkId=${evidence.chunkId}。需要该候选的连续原文条件 ${JSON.stringify(evidence.quote.trim().slice(0, 500))}。复用当前 researchId 和保存时返回的 submissionGuide.signals；仅补 signals 不需重新保存调查。`)
      }
    }
  }
  for (const [index, signal] of candidate.signals.entries()) {
    const f = research.findings.find(f => documentHash({ value: f.value }) === documentHash({ value: signal.value }))
    if (!f || ![...f.valueEvidence, ...f.scopeEvidence].some(e => e.quote.includes(signal.quoteContains))) issues.push(`signals[${index}]: 条件必须来自本次已保存的调查证据，且 value 必须对应该证据的候选。复用 submissionGuide.signals，不要改写引文。`)
  }
  return issues
}

/** New researched rules require the same reviewed source context. Another Case must
 * investigate its own attachment applicability before adopting this recommendation. */
export function analysisMatches(analysis: ConflictAnalysis, observations: DocumentFeatureObservation[], contextId: string): boolean {
  return analysis.research
    ? analysis.contextId === contextId && new Set(observations.filter(o => o.featureKey === analysis.candidate.featureKey).map(o => o.unit ?? '')).size <= 1 && conflictFingerprint(observations, analysis.candidate.featureKey) === analysis.conflictHash && researchCandidateDiagnostics(analysis.candidate, analysis.research).length === 0 && analysis.candidate.outcome === 'recommendation'
    : matchingExperience(analysis.candidate, observations)
}
