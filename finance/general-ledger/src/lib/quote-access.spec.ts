import 'reflect-metadata'
import { describe, expect, it, vi } from 'vitest'
import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import { demoBook } from '../simulation/actions.js'
import { bindings, roleKeys } from './capabilities.js'
import { jobRoles } from './job-roles.js'
import { FinanceViewProvider } from './provider.js'
import type { FinanceRole } from './roles.js'
import { FEATURE, SLOT, VIEW } from './workbench.js'
import { brief, ledgerReference } from './ledger-tools.js'
import type { Book } from '../domain/types.js'

const book = demoBook('zh-CN')
const period = book.periods[1]
const v = period.vouchers.find((row) => row.source === 'R03')!
const voucher = { kind: 'voucher', id: v.id }
const base = {
  requestId: 'quote-test',
  entityId: book.entityId,
  bookId: book.id,
  expectedRevision: book.revision,
  locale: 'zh-CN',
  periodId: period.id
}

function subject(role: FinanceRole, books: Book[] = [book]) {
  const access = jobRoles.find((r) => r.key === role)!.access
  const store = {
    list: vi.fn(async () => books),
    act: vi.fn(async () => ({ ok: false as const, code: 'invalid_request', message: 'unexpected write' })),
    inspect: vi.fn(async () => ({ inspection: null }))
  }
  const provider = new FinanceViewProvider(store)
  const context: XpertResolvedViewHostContext = {
    tenantId: 'tenant',
    organizationId: 'organization',
    userId: 'reader',
    hostType: 'agent',
    hostId: role,
    slots: [{ key: SLOT, mode: 'tabs' }],
    capabilities: { features: [FEATURE, bindings[role].feature] },
    appAccess: { appName: 'finance', roleKey: role, landingPage: access.landing!.pageKey, pages: access.views[0].pages }
  }
  const quote = (pageKey: string, selection: object, overrides: object = {}) =>
    provider.executeViewAction(context, VIEW, 'quote', {
      parameters: { pageKey },
      input: { ...base, selection, ...overrides }
    })
  return { store, quote, context, provider }
}

describe('Finance page-scoped draft references', () => {
  for (const role of roleKeys) {
    it(
      role + ' can quote only its authorized landing page selection, without posting or sharing raw data',
      async () => {
        const { store, quote, context } = subject(role)
        const page = context.appAccess!.landingPage!
        const detail = role === 'reviewer' || role === 'accountant'
        const expected = detail ? 'op=voucher voucher=' + brief(book, v).ref : 'op=overview'
        const before = JSON.stringify(book)
        const result = await quote(page, detail ? voucher : { kind: 'overview' })
        expect(result).toMatchObject({
          success: true,
          refresh: false,
          data: {
            reference: {
              type: 'quote',
              source: 'Xpert Finance',
              text: expect.stringContaining(
                'book=' +
                  ledgerReference(book.entityId, book.id) +
                  ' period=' +
                  period.id +
                  ' revision=' +
                  book.revision +
                  ' ' +
                  expected
              )
            }
          }
        })
        expect(JSON.stringify(result)).not.toContain(book.company)
        expect(JSON.stringify(result)).not.toContain(v.summary)
        expect(JSON.stringify(book)).toBe(before)
        expect(store.list).toHaveBeenCalledWith({
          tenantId: 'tenant',
          organizationId: 'organization',
          userId: 'reader'
        })
        expect(store.act).not.toHaveBeenCalled()
        await expect(
          quote(page, detail ? { kind: 'report', metric: 'profit', comparison: false } : voucher)
        ).rejects.toThrow('FINANCE_ACTION_DENIED')
        await expect(quote(role === 'reviewer' ? 'journal' : 'review', voucher)).rejects.toThrow(
          'FINANCE_ACTION_DENIED'
        )
        expect(store.list).toHaveBeenCalledTimes(1)
      }
    )
  }
  it('supports review lists, report rows, bank and subsidiary account links with the correct page', async () => {
    const ref = { data: { reference: { type: 'quote' } } }
    expect(await subject('reviewer').quote('review', { kind: 'review' })).toMatchObject(ref)
    expect(
      await subject('analyst').quote('reports', { kind: 'report', metric: 'profit', comparison: false })
    ).toMatchObject(ref)
    expect(await subject('accountant').quote('cashbook', { kind: 'cashbook', account: '1002' })).toMatchObject(ref)
    const { quote } = subject('reviewer')
    expect(await quote('ledger', { kind: 'account', account: '1122' })).toMatchObject(ref)
    await expect(quote('audit', voucher)).rejects.toThrow('FINANCE_ACTION_DENIED')
  })
  it('rechecks the same actor, book, period, revision and record and rejects a revoked read', async () => {
    const { store, quote } = subject('reviewer')
    for (const override of [
      { expectedRevision: book.revision - 1 },
      { periodId: '2099-12' },
      { selection: { ...voucher, id: 'missing' } }
    ]) {
      expect(await quote('review', voucher, override)).toMatchObject({ data: { reference: null } })
    }
    for (const override of [{ userId: 'other' }, { bookId: 'another' }, { entityId: 'another' }]) {
      await expect(quote('review', voucher, override)).rejects.toThrow('FINANCE_ACTION_DENIED')
    }
    store.list.mockResolvedValueOnce([])
    await expect(quote('review', voucher)).rejects.toThrow('FINANCE_ACTION_DENIED')
    expect(store.act).not.toHaveBeenCalled()
  })
  it('checks the operation even when the page is visible', async () => {
    const { context, store, provider } = subject('reviewer')
    const access = context.appAccess!
    const restricted = {
      ...context,
      appAccess: {
        ...access,
        pages: access.pages.map((p) => ({
          ...p,
          actions: p.actions.map((a) => (a.actionKey === 'quote' ? { ...a, operations: [] } : a))
        }))
      }
    }
    await expect(
      provider.executeViewAction(restricted, VIEW, 'quote', {
        parameters: { pageKey: 'review' },
        input: { ...base, selection: voucher }
      })
    ).rejects.toThrow('FINANCE_OPERATION_DENIED')
    expect(store.list).not.toHaveBeenCalled()
  })
})
