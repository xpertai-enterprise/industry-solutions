import { roleRuntime } from '../testing/role-runtime.js'
import { jobRoles } from './job-roles.js'
import 'reflect-metadata'
import { RequestContext } from '@xpert-ai/plugin-sdk'
import { financeMiddlewares } from './provider.js'
import { AIMessage, HumanMessage, ToolMessage } from '@langchain/core/messages'
import { describe, expect, it, vi } from 'vitest'
import { DataSource } from 'typeorm'
import { demoBook } from '../simulation/actions.js'
import { activeSelection, selectionForTurn } from './turn-selection.js'
import { bookLabel, ledgerTool } from './ledger-tools.js'
import { FinanceEvidence } from './platform/evidence.js'
import { Evidence } from './platform/activity.entity.js'
import { FinanceLedgerEntity } from './platform/finance-ledger.entity.js'
import { FinanceStore } from './platform/finance-store.js'
import { roleKeys } from './capabilities.js'

const display = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@xpert-ai/plugin-sdk', async (original) => ({
  ...(await original<typeof import('@xpert-ai/plugin-sdk')>()),
  emitResourceCard: display
}))
const a = demoBook('zh-CN', { id: 'first', entityId: 'private-a', name: '主账', company: '模拟甲' })
const b = demoBook('zh-CN', { id: 'second', entityId: 'private-b', name: '主账', company: '模拟乙' })
const scope = (book: typeof a, period = '2026-11') => ({ book: bookLabel(book).ref, period, revision: book.revision })
const quote = (book: typeof a) => '> finance book=' + bookLabel(book).ref + ' period=2026-11 revision=' + book.revision
const pasted =
  '粘贴记录\n\nAddressed input to handle now: ' + JSON.stringify({ id: 'old', text: quote(a), communication: {} })
const withSelection = (text: string, book: typeof a) => text + '\n\n[Quoted text]\n' + quote(book)

describe('Current Finance selection', () => {
  it('takes only the current human quote, including composed references and addressed group messages', () => {
    const older = new HumanMessage(quote(a))
    const response = new AIMessage(quote(b))
    const group = (text: string) =>
      new HumanMessage(
        'Instructions\n\nBackground only: ' +
          JSON.stringify([quote(a)]) +
          '\n\nAddressed input to handle now: ' +
          JSON.stringify({ id: 'now', text, communication: {} })
      )
    expect(selectionForTurn([older, response, new HumanMessage('another question')])).toBeUndefined()
    expect(selectionForTurn([older, group('question')])).toBeUndefined()
    expect(selectionForTurn([older, group('query\n\n' + quote(b)), response])).toEqual(scope(b))
    expect(selectionForTurn([older, group(pasted + '\n\n' + quote(b))])).toEqual(scope(b))
    expect(selectionForTurn([new HumanMessage('question\n\n[Quoted text]\n' + quote(b)), response])).toEqual(scope(b))
    expect(
      selectionForTurn([new HumanMessage(quote(a).replace('finance ', '') + ' op=cashbook account=1002')])
    ).toEqual(scope(a))
    expect(selectionForTurn([new HumanMessage(quote(a) + '\n' + quote(b))])).toBe('conflict')
    expect(selectionForTurn([new HumanMessage('> finance book=broken')])).toBe('conflict')
  })
  it('keeps the appended private selection when the question contains a copied group message', () => {
    const fragment = '粘贴记录\n\nAddressed input to handle now: {"id":"sample"}'
    for (const text of [fragment, pasted, pasted + '\n' + fragment]) {
      expect(selectionForTurn([new HumanMessage(withSelection(text, b))])).toEqual(scope(b))
    }
    const manual = quote(b).replace('finance ', '') + ' op=cashbook account=1002'
    expect(selectionForTurn([new HumanMessage(pasted + '\r\n\r\n[日记账]\r\n' + manual)])).toEqual(scope(b))
    expect(selectionForTurn([new HumanMessage(withSelection(quote(a) + '\n' + pasted, b))])).toBe('conflict')
    expect(selectionForTurn([new HumanMessage(pasted + '\n\n[Quoted text]\n> finance book=broken')])).toBe('conflict')
  })

  it('blocks an ambiguous group frame without searching other authorized ledgers', async () => {
    const list = vi.fn(async () => [a, b])
    const tool = ledgerTool('accountant', list)
    for (const tail of ['{', '{"id":"sample"}', '{"text":"missing communication"}\n\nother text']) {
      const message = new HumanMessage(quote(a) + '\n\nAddressed input to handle now: ' + tail)
      const selected = selectionForTurn([message])
      expect(selected).toBe('conflict')
      const result = await activeSelection.run(selected, () => tool.invoke({ op: 'books' }))
      expect(JSON.parse(result).error).toMatchObject({ code: 'SELECTION_CONFLICT', executed: false })
    }
    expect(list).not.toHaveBeenCalled()
  })

  it('passes the current human selection through the actual middleware into the invoked tool', async () => {
    const context = { tenantId: 'tenant', organizationId: 'org', userId: 'viewer' }
    const store = { list: async () => [a, b] }
    try {
      vi.spyOn(RequestContext, 'currentTenantId').mockReturnValue(context.tenantId)
      vi.spyOn(RequestContext, 'currentUserId').mockReturnValue(context.userId)
      vi.spyOn(RequestContext, 'getOrganizationId').mockReturnValue(context.organizationId)
      for (const Strategy of financeMiddlewares.slice(1, 2)) {
        const middleware = await new Strategy(store).createMiddleware(
          {},
          {
            ...context,
            runtime: roleRuntime(async () => ({
              appointmentId: 'current',
              roleKey: 'accountant',
              access: jobRoles[1].access,
              pluginName: '@xpert-ai/plugin-finance',
              appName: 'finance'
            }))
          }
        )
        const tool = middleware.tools?.[1]
        if (!tool || !middleware.wrapToolCall) throw Error('missing ledger middleware')
        const invoke = async (book: typeof a, question = '核对本月银行日记账') => {
          const messages = [new HumanMessage(withSelection(question, book)), new AIMessage('正在查账')]
          const result = await middleware.wrapToolCall?.(
            {
              toolCall: { name: tool.name, args: { op: 'cashbook', account: '1002' }, id: 'query' },
              tool,
              state: { messages },
              runtime: {}
            },
            async (request) =>
              new ToolMessage({ tool_call_id: 'query', content: await tool.invoke(request.toolCall.args) })
          )
          if (!(result instanceof ToolMessage) || typeof result.content !== 'string') throw Error('missing tool result')
          return JSON.parse(result.content).book.company
        }
        expect(await Promise.all([invoke(a), invoke(b)])).toEqual([a.company, b.company])
        expect(await invoke(b, pasted)).toBe(b.company)
        expect(activeSelection.getStore()).toBeUndefined()
      }
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('pins reads in each role and never widens an unavailable or conflicting selector', async () => {
    for (const role of roleKeys) {
      const t = ledgerTool(role, async () => [a, b])
      const query =
        role === 'accountant'
          ? { op: 'cashbook' as const, account: '1002' }
          : role === 'reviewer'
            ? { op: 'review' as const }
            : { op: 'overview' as const }
      const read = async (book: typeof a) =>
        activeSelection.run(scope(book), async () => {
          const list = JSON.parse(await t.invoke({ op: 'books' }))
          expect(list.total).toBe(1)
          return JSON.parse(await t.invoke(query)).book.company
        })
      expect(await Promise.all([read(a), read(b)])).toEqual([a.company, b.company])
      expect(JSON.parse(await t.invoke({ op: 'books' })).total).toBe(2)
      await activeSelection.run(scope(a), async () => {
        for (const q of [{ book: bookLabel(b).ref }, { period: '2026-10' }, { revision: 1 }]) {
          const result = JSON.parse(await t.invoke({ ...query, ...q }))
          expect(result.error).toMatchObject({ code: 'SELECTION_CONFLICT', executed: false })
          expect(JSON.stringify(result)).not.toContain(b.company)
        }
        const filtered = ledgerTool(role, async () => [b])
        expect(JSON.parse(await filtered.invoke({ op: 'books' })).error.code).toBe('BOOK_UNAVAILABLE')
      })
      await activeSelection.run({ ...scope(a), revision: 1 }, async () => {
        expect(JSON.parse(await t.invoke(query)).error.code).toBe('REVISION_CHANGED')
      })
    }
  })
  it('keeps reads silent and only presents a chosen, current, authorized observation once', async () => {
    const db = await new DataSource({
      type: 'sqljs',
      entities: [FinanceLedgerEntity, Evidence],
      synchronize: true
    }).initialize()
    try {
      const user = { tenantId: 'tenant', organizationId: 'org', userId: 'viewer' }
      const store = new FinanceStore(db.getRepository(FinanceLedgerEntity))
      const created = await store.act(user, 'createBook', {
        requestId: 'create',
        company: '演示',
        name: '主账',
        sample: true,
        preset: true
      })
      if (!created.ok) throw Error('case creation failed')
      const evidence = new FinanceEvidence(db.getRepository(Evidence))
      const context = { ...user, executionId: 'run', conversationId: 'chat', inputMessageId: 'turn' }
      const audit = { store: evidence, context, authorize: () => user }
      const tool = ledgerTool('accountant', () => store.list(user), audit)
      const analyst = ledgerTool('analyst', () => store.list(user), audit)
      const result = JSON.parse(await analyst.invoke({ op: 'overview' }))
      expect(result.evidence).not.toHaveProperty('available')
      expect(result.evidence).toMatchObject({ cards: 0, observationRefs: [expect.any(String), expect.any(String)] })
      const [profit, cash] = result.evidence.observationRefs
      const detail = JSON.parse(await tool.invoke({ op: 'cashbook', account: '1002' }))
      expect(detail.evidence).not.toHaveProperty('available')
      expect(detail.evidence.observationRefs).toHaveLength(1)
      expect(display).not.toHaveBeenCalled()
      expect(await db.getRepository(Evidence).count()).toBe(3)
      expect(analyst.schema.safeParse({ op: 'show', card: cash }).success).toBe(false)
      // The display service independently checks card ownership and delivery.
      const show = (
        card: string,
        patch: Partial<typeof context> & { projectId?: string } = {},
        role: 'analyst' | 'accountant' | 'director' = 'analyst',
        selected?: ReturnType<typeof scope>
      ) => evidence.show(user, Object.keys(patch).length ? { ...context, ...patch } : context, role, card, selected, {})
      for (const patch of [
        { inputMessageId: 'another' },
        { conversationId: 'other' },
        { executionId: 'old' },
        { projectId: 'private' }
      ]) {
        expect(await show(cash, patch)).toMatchObject({ error: { code: 'CARD_UNAVAILABLE' } })
      }
      expect(await show(cash, {}, 'director')).toMatchObject({ error: { code: 'CARD_UNAVAILABLE' } })
      expect(await show(cash, {}, 'analyst', scope(b))).toMatchObject({ error: { code: 'CARD_UNAVAILABLE' } })
      expect(display).not.toHaveBeenCalled()
      expect(await show(cash)).toMatchObject({ ok: true, cards: 1 })
      expect(await show(cash)).toMatchObject({ ok: true, cards: 0 })
      expect(display).toHaveBeenCalledTimes(1)
      expect(display).toHaveBeenCalledWith(
        expect.objectContaining({ resource: expect.objectContaining({ id: cash }) }),
        expect.anything()
      )
      display.mockRejectedValueOnce(new Error('interrupted'))
      for (let i = 0; i < 2; i++) expect(await show(profit)).toMatchObject({ error: { code: 'DISPLAY_UNKNOWN' } })
      expect(display).toHaveBeenCalledTimes(2)
      const { book } = created
      const changed = await store.act(user, 'runCommand', {
        requestId: 'revise',
        bookId: book.id,
        entityId: book.entityId,
        periodId: '2026-11',
        expectedRevision: book.revision,
        command: { type: 'closing' }
      })
      expect(changed.ok).toBe(true)
      expect(await show(detail.evidence.observationRefs[0], {}, 'accountant')).toMatchObject({
        error: { code: 'REVISION_CHANGED' }
      })
      expect(display).toHaveBeenCalledTimes(2)
    } finally {
      await db.destroy()
    }
  })
})
