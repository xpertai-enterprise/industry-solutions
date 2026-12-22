import { describe, expect, it } from 'vitest'
import { bindings, roleKeys } from './capabilities.js'
import { insightToolName } from './insight-model.js'
import { monthCloseToolName } from './month-close/index.js'
import type { FinanceRole } from './roles.js'
import { financeTemplates } from './template.js'

// Exercise the primary agent exported for installation, not just the source fragments.
function generatedPrompt(role: FinanceRole): string {
  const template = financeTemplates.find((item) => item.key === 'finance-' + role)
  if (!template?.dslContent) throw Error('Missing template for ' + role)
  const graph = JSON.parse(template.dslContent)
  const agent = graph.nodes.find((n: { key: string }) => n.key === graph.team.agent.key)
  expect(agent?.key).toBe(bindings[role].agent)
  return agent.entity.prompt
}

describe('Generated Finance instructions', () => {
  it.each(roleKeys)('separates balances, settlement, and current-turn scope for %s', (role) => {
    const text = generatedPrompt(role)
    expect(text).toContain('账面余额、款项收付、逐笔核销和是否逾期分别举证')
    expect(text).not.toContain('未收回，是否逾期待核')
    expect(text).toMatch(/本轮查账中固定.*上期对比可以直接使用.*下一条用户消息可以改期/)
    expect(text).not.toMatch(/只对当次调用有效|只覆盖发起该卡/)
    expect(text).toContain('取消表示结束该次查询，不能用旧账簿代替')
    expect(text).toContain('账簿引用不授予权限')
  })

  it.each(roleKeys)('preserves the role and distinguishes ordinary chat from assigned deliveries for %s', (role) => {
    const text = generatedPrompt(role)
    expect(text).toContain(bindings[role].prompt)
    expect(text.includes('普通经营问答中')).toBe(role === 'analyst')
    expect(text.includes('私聊制证使用上面的制证候选规则')).toBe(role === 'accountant')
    expect(text.includes('close_status')).toBe(role === 'director')
    expect(text).toContain('群内内容对全部成员可见')
    expect(text).toContain('缺少有效 trigger 时停止查证')
    expect(text).toContain('以本次 evidence.observationRefs 为依据，通过 ' + insightToolName(role))
    expect(text).toContain('仅在已分派给本岗的受管项目月结任务中使用 ' + monthCloseToolName(role))
    expect(text).toContain('不得通过对话代签')
  })

  it('distinguishes a new read from an explanation of previous evidence', () => {
    const text = generatedPrompt('analyst')
    expect(text).toMatch(/查账或复查.*同账同月.*本轮调用只读查账工具/)
    expect(text).toContain('未取得新结果就说明缺口')
    expect(text).toContain('仅解释旧答时可注明沿用历史')
    expect(text).not.toContain('已有证据足够时可直接作答')
  })

  it('keeps the shortened analysis instructions specific to ordinary analyst questions', () => {
    const prompt = bindings.analyst.prompt
    expect(Array.from(prompt).length).toBeLessThanOrEqual(300)
    expect(generatedPrompt('analyst').split(prompt)).toHaveLength(2)
    for (const role of roleKeys.filter((role) => role !== 'analyst')) {
      expect(generatedPrompt(role)).not.toContain(prompt)
    }
  })

  it('keeps the limits on settlement and available funds in the recommendations', () => {
    const prompt = bindings.analyst.prompt
    expect(prompt).toMatch(/无逐笔核销依据.*收款归属及哪笔未收均待核/)
    expect(prompt).toContain('注明安排和期限是否核实')
    expect(prompt).toContain('未核实可用资金和到期日，偿付能力待核')
    expect(prompt).toContain('零值不能证明漏记')
  })

  it('grounds business claims in the applicable evidence without embedding fixture answers', () => {
    const text = generatedPrompt('analyst')
    expect(text).toContain('分列销售收款、经营现金净额、现金余额')
    expect(text).toContain('列出未解释部分')
    expect(text).toContain('余额保留科目和时点，累计注明实查起止')
    expect(text).toContain('连续期数逐月核实')
    expect(text).toContain('结转按凭证张数、分组方向、单边合计和转后余额解释')
    expect(text).not.toMatch(/\d+\s*(?:年|月|元|%|个百分点)|\d{4}-\d{2}/)
  })
})
