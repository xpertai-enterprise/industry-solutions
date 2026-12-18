import type { ConflictCandidate } from './contracts'
import type { ConflictResearch } from './investigation-contracts'

export function researchScopeIssues(research: ConflictResearch): string[] {
  return research.findings.flatMap((f, i) => f.applicability === 'unclear' || !f.scopeEvidence.length
    ? [`findings[${i}].scopeEvidence (${JSON.stringify(f.value)}): 缺少明确的适用或排除依据。定向检索该候选所属附件的标题、范围或例外条款后重新保存；仍未知时提交 outcome=undecidable，selectedValue=null，signals=[]。`]
    : [])
}

/** Mechanical input preparation only. It neither chooses a value nor validates
 * engineering precedence. Generate conditions for every candidate, not just the winner. */
export function researchSubmissionGuide(research: ConflictResearch) {
  const issues = researchScopeIssues(research)
  const signals: ConflictCandidate['signals'] = []
  research.findings.forEach((f, i) => {
    for (const field of ['valueEvidence', 'scopeEvidence'] as const) {
      f[field].forEach((e, j) => {
        const quoteContains = e.quote.trim().slice(0, 500).trimEnd()
        if (quoteContains.length < 4) issues.push(`findings[${i}].${field}[${j}]: 引文过短，补充包含该取值或适用范围的完整原文后重新保存。`)
        else if (!signals.some(s => JSON.stringify(s.value) === JSON.stringify(f.value) && e.quote.includes(s.quoteContains))) signals.push({ value: f.value, quoteContains })
      })
    }
  })
  if (!research.findings.some(f => f.applicability === 'applicable')) issues.push('selectedValue: 没有已明确适用于当前产品的候选；应提交 undecidable。')
  if (signals.length > 20) issues.push('signals: 条件超过 20 条；合并重复引用并重新保存，不能静默遗漏其他候选或范围证据。')
  return {
    recommendationInputReady: issues.length === 0,
    issues,
    signals: signals.length > 20 ? [] : signals,
    nextAction: issues.length ? '补充所列原文证据并重新保存，或用当前 researchId 提交 undecidable；不要先试提交推荐值。' : '如原文支持推荐值，提交当前 researchId 并原样复制此 signals 数组；每个条件的 value 是对应候选值，包括被排除的候选。',
    note: '此检查仅校验提交资料是否齐备，不证明候选适用性或工程选择正确。保存调查并不等于可以推荐。'
  }
}
