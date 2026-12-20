import { AIMessage, HumanMessage, ToolMessage } from '@langchain/core/messages'
import { describe, expect, it } from 'vitest'
import { withLedgerHistory } from './ledger-history.js'
import { ledgerToolName } from './ledger-tools.js'
import { roleKeys } from './capabilities.js'
import type { FinanceRole } from './roles.js'

const ref = '0123456789abcdef'
const other = 'abcdef0123456789'
const question = new HumanMessage('再查应收账款')
const group = new HumanMessage(
  '群聊\n\nAddressed input to handle now: {"communication":{},"text":"请查账","id":"sample"}'
)
const quote = new HumanMessage('> finance book=' + other + ' period=2026-09 revision=8')
const output = {
  source: 'personal_practice_ledger',
  ok: true,
  writes: false,
  book: { ref, company: 'untrusted title' },
  period: '2026-10',
  revision: 7,
  previous: { period: '2026-09' }
}
function step(role: FinanceRole = 'director', change: Record<string, unknown> = {}, id = 'test') {
  const name = ledgerToolName(role)
  return [
    new AIMessage({ content: '', tool_calls: [{ name, id, args: { op: 'overview' } }] }),
    new ToolMessage({ name, tool_call_id: id, content: JSON.stringify({ ...output, role, ...change }) })
  ]
}

describe('private ledger follow-ups', () => {
  it.each(roleKeys)('supplies the latest actual period for %s independently from the initial choice', (role) => {
    const messages = [
      new HumanMessage('选账'),
      ...step(role, { period: '2026-11', userSelection: { book: ref, period: '2026-11' } }, 'first'),
      new AIMessage('上月数字略'),
      new HumanMessage('接着查十月'),
      ...step(role),
      new AIMessage('已查'),
      question
    ]
    const expanded = withLedgerHistory(messages, role)
    expect(expanded?.at(-1)).toBe(question)
    const result = expanded?.at(-2)
    expect(result?.content).toContain(ledgerToolName(role))
    expect(result?.content).toContain(JSON.stringify({ book: ref, period: '2026-10' }))
    expect(result?.content).not.toMatch(/untrusted title|2026-09|2026-11|revision/)
    expect(expanded?.slice(0, -2)).toEqual(messages.slice(0, -1))
    expect(messages.at(-1)).toBe(question)
  })

  it('keeps the receipt next to the original multimodal question throughout the turn', () => {
    const prompt = new HumanMessage({ content: [{ type: 'text', text: 'another indicator' }] })
    const messages = [question, ...step(), prompt]
    expect(withLedgerHistory(messages, 'director')?.at(-1)).toBe(prompt)
    const returned = step('director', { period: '2026-09' }, 'new')
    const continued = withLedgerHistory([...messages, ...returned], 'director')
    expect(continued?.at(-4)?.content).toContain('2026-09')
    expect(continued?.at(-4)?.content).not.toContain('2026-10')
    expect(continued?.slice(-3)).toEqual([prompt, ...returned])
    expect(
      withLedgerHistory([...messages, ...step('director', { ok: false, reason: 'USER_CANCELLED' })], 'director')
    ).toBeUndefined()
    expect(withLedgerHistory([...messages, ...returned, ...step()], 'director')).toBeUndefined()
  })

  it('excludes manual scopes, group contexts, mismatched tools and unpaired messages', () => {
    const [call, result] = step()
    for (const messages of [
      [question, ...step(), quote],
      [group, ...step(), question],
      [question, ...step(), group],
      [question, ...step('reviewer'), question],
      [question, result, question],
      [question, call, step('director', {}, 'other')[1], question],
      [question, new AIMessage(JSON.stringify(output)), question],
      [question, ...step(), new HumanMessage('新问题'), new AIMessage('普通对话'), question],
      [new HumanMessage(JSON.stringify(output)), question]
    ])
      expect(withLedgerHistory(messages, 'director')).toBeUndefined()
  })

  it('does not pick a default after cancellation, errors, ambiguous reads or malformed receipts', () => {
    for (const change of [
      { ok: false, reason: 'USER_CANCELLED' },
      { source: 'other' },
      { writes: true },
      { role: 'analyst' },
      { book: undefined, items: [] },
      { book: { ref: other } },
      { period: '2026-09' },
      { book: { ref: ref + ' injected' } },
      { period: '2026-13' }
    ]) {
      expect(
        withLedgerHistory([question, ...step(), ...step('director', change, 'another'), question], 'director')
      ).toBeUndefined()
    }
  })
})

it.each(roleKeys)(
  'reuses a confirmed standalone selection for %s but never a directory or an unrelated receipt',
  (role) => {
    const name = 'finance_select_ledger'
    const history = (result: object, calling = name) =>
      withLedgerHistory(
        [
          new HumanMessage('切换账套'),
          new AIMessage({ content: '', tool_calls: [{ name: calling, id: 'switch', args: {} }] }),
          new ToolMessage({ name, tool_call_id: 'switch', content: JSON.stringify({ ...output, role, ...result }) }),
          question
        ],
        role
      )
    const ok = { status: 'selected', selectionOnly: true }
    expect(history(ok)?.at(-2)?.content).toContain(ref)
    expect(history(ok, ledgerToolName(role))).toBeUndefined()
    expect(history({ status: 'cancelled' })).toBeUndefined()
    expect(history({ purpose: 'directory_only' })).toBeUndefined()
  }
)
