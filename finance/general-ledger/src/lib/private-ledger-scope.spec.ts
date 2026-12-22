import { AIMessage, HumanMessage, ToolMessage, type BaseMessage } from '@langchain/core/messages'
import { describe, expect, it, vi } from 'vitest'
import { demoBook } from '../simulation/actions.js'
import { bookLabel, ledgerTool, ledgerToolName } from './ledger-tools.js'
import { activeSelection, privateLedgerTurn } from './turn-selection.js'
import { DataSource } from 'typeorm'
import { LedgerChoice, LedgerPicker } from './platform/ledger-picker.js'
import { roleRuntime } from '../testing/role-runtime.js'
import { privateReadScope } from './private-ledger-scope.js'

const books = ['星月设计', '春林商贸'].map((company) =>
  demoBook('zh-CN', {
    id: company + '-book',
    entityId: company + '-entity',
    company,
    name: '测试主账'
  })
)
const labels = books.map(bookLabel)
const name = ledgerToolName('analyst')
const book = labels[0].ref
const period = '2026-11'
const selection = { book, period, revision: books[0].revision }
const picker = () => ({
  selection: vi.fn(async () => undefined),
  issue: vi.fn(async () => ({ ok: true, widgetId: 'widget' }))
})
const read = (
  data: BaseMessage[],
  requested?: string,
  card: Pick<ReturnType<LedgerPicker['bindTurn']>, 'selection' | 'issue'> = picker(),
  allowed = true,
  requestedPeriod: string | null = period,
  granted = books
) => {
  const query = ledgerTool(
    'analyst',
    async () => granted,
    undefined,
    async () => allowed,
    card
  )
  return privateLedgerTurn.run(true, async () =>
    JSON.parse(
      await query.invoke(
        { op: 'overview', book: requested, period: requestedPeriod ?? undefined },
        { configurable: { runtimeState: { messages: data } } }
      )
    )
  )
}
const question = new HumanMessage('请核对十一月经营情况')
const pair = (op: string, content: object) => [
  new AIMessage({ content: '', tool_calls: [{ id: 'sample', name, args: { op } }] }),
  new ToolMessage({ name, tool_call_id: 'sample', content: JSON.stringify(content) })
]
describe('verified private ledger scope', () => {
  it('retains the selected period on a conflicting read and points to the available cross-month facts', async () => {
    const choice = { ...selection, period: '2026-12' }
    const card = {
      ...picker(),
      selection: vi.fn(async () => ({ status: 'submitted' as const, widgetId: 'chosen', search: '', page: 1, choice }))
    }
    const result = await read([question], book, card)
    expect(result).toMatchObject({
      ok: false,
      executed: false,
      writes: false,
      error: {
        code: 'SELECTION_CONFLICT',
        selectedPeriod: '2026-12',
        requestedPeriod: '2026-11',
        reason: expect.stringMatching(/previous.*comparison.*sinceActivation.*下一条消息/)
      }
    })
    expect(card.issue).not.toHaveBeenCalled()
    expect(choice.period).toBe('2026-12')
  })

  it('offers the built-in card after a directory lookup even if the model picked a readable candidate', async () => {
    const card = picker()
    const out = await read(
      [question, ...pair('books', { ok: true, items: labels, purpose: 'directory_only' })],
      book,
      card
    )
    expect(out).toMatchObject({ status: 'awaiting_selection', executed: false })
    expect(card.issue).toHaveBeenCalledTimes(1)
    expect(out).not.toHaveProperty('current')
    expect(JSON.stringify(out)).not.toContain(books[1].company)
  })
  it('does not accept a guessed selector without a current message or a uniquely named book', async () => {
    for (const msgs of [[], [question], [new HumanMessage('查测试主账')], [new HumanMessage('春林商贸和星月设计')]]) {
      expect((await read(msgs, book)).status).toBe('awaiting_selection')
    }
    expect((await read([question], book, picker(), false)).error).toBe('FINANCE_OPERATION_DENIED')
    expect((await read([question], '0123456789abcdef')).error.code).toBe('BOOK_UNAVAILABLE')
  })
  it('accepts an explicit unique name or full caption and refuses a conflict', async () => {
    const card = picker()
    const prompt = [new HumanMessage('查星月设计 · 测试主账')]
    expect((await read(prompt, '星月设计·测试主账', card)).book.ref).toBe(book)
    expect((await read([new HumanMessage('查星月设计')], book, card)).book.ref).toBe(book)
    expect((await read(prompt, labels[1].ref, card)).error.code).toBe('SELECTION_CONFLICT')
    expect(card.issue).not.toHaveBeenCalled()
  })
  it('reuses the last paired response only within private visible history', async () => {
    const receipt = {
      source: 'personal_practice_ledger',
      role: 'analyst',
      ok: true,
      writes: false,
      book: { ref: book },
      period,
      revision: 1
    }
    const prior = pair('overview', receipt)
    const ask = new HumanMessage('再查现金')
    expect((await read([question, ...prior, ask], book)).book.ref).toBe(book)
    for (const messages of [
      [question, prior[1], ask],
      [question, ...prior, new HumanMessage('换个问题'), ask],
      [question, ...prior, ...pair('report', { ...receipt, book: { ref: labels[1].ref } }), ask],
      [question, ...pair('overview', { ...receipt, role: 'director' }), ask],
      [new HumanMessage('群聊\n\nAddressed input to handle now: {}'), ...prior, ask]
    ])
      expect(privateReadScope({ messages }, labels, 'analyst', name)).toBe('choose')
  })
  it('does not infer a selection from a negative, an incomplete label, a second target or a switch', async () => {
    const prior = pair('overview', {
      source: 'personal_practice_ledger',
      role: 'analyst',
      ok: true,
      writes: false,
      book: labels[0],
      period,
      revision: 1
    })
    for (const text of [
      '不要查星月设计',
      '请查星月设计集团',
      '不要查星月设计 · 测试主账，查春林商贸',
      '查星月设计 · 测试主账，也查春林商贸',
      '查星月设计 · 账外账',
      '换一本账核对',
      '改用另一家公司',
      '切换账套',
      '请查「新企业」',
      '星月设计 · 测试主账之外的情况'
    ]) {
      const out = await read([question, ...prior, new HumanMessage(text)], book)
      expect(out, text).toMatchObject({ status: 'awaiting_selection', executed: false })
      expect(out).not.toHaveProperty('current')
    }
  })

  it('preserves the verified prior month, accepts an explicit new period, and never defaults to a remaining book after revocation', async () => {
    const envelope = { source: 'personal_practice_ledger', role: 'analyst', ok: true, writes: false }
    const prior = pair('overview', { ...envelope, book: labels[0], period: '2026-10', revision: 1 })
    const dir = pair('books', { ...envelope, purpose: 'directory_only', items: labels })
    const ask = new HumanMessage('再看现金')
    const history = [question, ...dir, ...prior, ask]
    expect(await read(history, undefined, picker(), true, null)).toMatchObject({ period: '2026-10', book: labels[0] })
    expect(await read(history, book, picker(), true, null)).toMatchObject({ period: '2026-10', book: labels[0] })
    for (const text of ['换到十一月看应收账款', '我们公司11月呢', '这本账簿上个月呢']) {
      expect(await read([question, ...prior, ...dir, new HumanMessage(text)])).toMatchObject({
        period,
        book: labels[0]
      })
    }
    expect((await read(history, undefined, picker(), true, null, [books[1]])).error.code).toBe('BOOK_UNAVAILABLE')
    expect((await read([question, ...dir, ask], book)).status).toBe('awaiting_selection')
    expect(
      (
        await read(
          [question, ...prior, ...pair('report', { ...envelope, book: labels[0], period, revision: 1 }), ask],
          book
        )
      ).status
    ).toBe('awaiting_selection')
  })

  it('uses bounded names without model suggestions, preserving single-ledger reads', async () => {
    for (const text of ['请查「星月设计 · 测试主账」的现金', '查星月设计', '星月设计 · 测试主账']) {
      expect((await read([new HumanMessage(text)])).book.ref).toBe(book)
    }
    expect((await read([question], undefined, picker(), true, null, [books[0]])).book.ref).toBe(book)
    expect(
      (await read([new HumanMessage('请分析本公司十一月现金')], undefined, picker(), true, null, [books[0]])).book.ref
    ).toBe(book)
  })

  it('preserves a current workbench reference and leaves the group path intact', async () => {
    const card = picker()
    expect((await activeSelection.run(selection, () => read([question], undefined, card))).book.ref).toBe(book)
    const query = ledgerTool(
      'analyst',
      async () => books,
      undefined,
      async () => true,
      card
    )
    expect(
      JSON.parse(await privateLedgerTurn.run(false, () => query.invoke({ op: 'overview', book, period }))).ok
    ).toBe(true)
    expect(card.issue).not.toHaveBeenCalled()
  })
  it('issues a single card per turn across parallel calls, even on uncertain publication', async () => {
    const service = new LedgerPicker(new DataSource({ type: 'sqljs' }).getRepository(LedgerChoice), {
      list: async () => []
    })
    const issue = vi.spyOn(service, 'issue').mockRejectedValue(new Error('unknown'))
    const turn = service.bindTurn(
      { tenantId: 'org', userId: 'user', executionId: 'run', threadId: 'chat', runtime: roleRuntime() },
      'appointment',
      'analyst'
    )
    const results = await Promise.allSettled([turn.issue(period, 'one'), turn.issue(period, 'two')])
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected'])
    expect(issue).toHaveBeenCalledTimes(1)
  })
})
