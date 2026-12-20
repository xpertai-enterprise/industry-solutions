import 'reflect-metadata'
import { describe, it, expect } from 'vitest'
import { demoBook } from '../../simulation/actions.js'
import { choices, change, LedgerChoice } from './ledger-picker.js'
import { visible, renderLedger, provider } from './ledger-widget.js'
import { ledgerTool } from '../ledger-tools.js'

const book = demoBook('zh-CN')
const options = choices(
  Array.from({ length: 14 }, (_, i) => ({ ...book, company: '演练企业' + i, id: 'example-' + i, name: '企业主账' }))
)
const start = () =>
  Object.assign(new LedgerChoice(), { version: 1, value: { status: 'pending' as const, search: '', page: 1 } })
const once = { version: '1' }
describe('inline ledger selection', () => {
  it('keeps all selection states connected to host typography, spacing, colors and radius', () => {
    const row = start()
    const picked = change(row, 'pick', { ...once, book: options[0].ref, revision: String(book.revision) }, options)
    const states = [
      row.value,
      picked,
      { ...picked, status: 'submitted' as const },
      { ...row.value, status: 'cancelled' as const }
    ]
    for (const state of states) {
      const [surface] = renderLedger('w', 1, 'director', state, options).data.widgets
      const components = JSON.stringify(surface.messages?.[0].surfaceUpdate?.components)
      expect(components).toContain('"usageHint":"caption"')
      expect(components).toContain('var(--density-padding)')
      expect(components).toContain('var(--chat-item-radius)')
      expect(components).toContain('var(--accent-foreground)')
      expect(components).not.toMatch(/fontSize|[0-9]px|#[a-f0-9]{3,8}|light-dark\(/i)
      if (state.status === 'pending') {
        expect(components).toContain('"usageHint":"h2"')
        expect(components).toContain('"usageHint":"h3"')
      }
    }
  })
  it('paginates authorized options and disambiguates identical titles', () => {
    const row = start()
    const next = change(row, 'next', once, options)
    expect(visible(options, next)).toMatchObject({ pages: 4, page: 2, count: 14 })
    const filtered = change(row, 'search', { ...once, search: '企业13' }, options)
    expect(visible(options, filtered).rows).toEqual([options[13]])
    const card = renderLedger('widget', row.version, 'analyst', row.value, options)
    const surface = card.data.widgets[0]
    expect(surface.serverActions).toContain(provider + '.next')
    expect(surface.agentActions).toBeUndefined()
    expect(surface.requiresIdleThread).toBe(true)
    expect(JSON.stringify(surface)).toContain('财务分析师')
    expect(JSON.stringify(surface)).toContain('演练企业3')
    expect(JSON.stringify(surface)).not.toContain('演练企业4')
  })
  it('prevents choosing a book from another page, stale submission and revoked access', () => {
    const row = start()
    const pick = (n: number) =>
      change(row, 'pick', { ...once, book: options[n].ref, revision: String(book.revision) }, options)
    expect(() => pick(4)).toThrow()
    const chosen = Object.assign(new LedgerChoice(), { version: 2, value: pick(2) })
    expect(() => change(chosen, 'confirm', once, options)).toThrow()
    expect(() => change(chosen, 'confirm', { version: '2' }, [])).toThrow()
    expect(() =>
      change(
        chosen,
        'confirm',
        { version: '2' },
        options.map((o) => ({ ...o, revision: o.revision + 1 }))
      )
    ).toThrow()
    expect(() =>
      change(chosen, 'month', { version: '2', period: '2099-12', revision: String(book.revision) }, options)
    ).toThrow()
    const value = change(chosen, 'confirm', { version: '2' }, options)
    expect(value.choice?.book).toBe(options[2].ref)
    const surface = renderLedger('w', 3, 'analyst', value, options).data.widgets[0]
    expect(surface.name).toBe('submitted')
    expect(surface.serverActions).toEqual([])
    expect(() => change({ ...chosen, value, version: 3 }, 'confirm', { version: '3' }, options)).toThrow()
  })
  it('requires explicit valid period when requested month is unavailable', () => {
    const row = start()
    const choice = change(
      { ...row, value: { ...row.value, requested: '2099-12' } },
      'pick',
      { ...once, book: options[0].ref, revision: String(book.revision) },
      options
    )
    expect(() => change({ ...row, value: choice }, 'confirm', once, options)).toThrow()
    expect(
      change(
        { ...row, value: choice },
        'month',
        { ...once, period: '2026-10', revision: String(book.revision) },
        options
      ).choice?.period
    ).toBe('2026-10')
  })
  it('honors the changed month only for the same suspended call and rechecks access to the selected book', async () => {
    const [o] = choices([book])
    const choice = { book: o.ref, period: '2026-10', revision: book.revision }
    const calls: string[] = []
    const query = ledgerTool(
      'director',
      async () => [book],
      undefined,
      async () => {
        calls.push('books')
        return true
      },
      {
        selection: async () => ({
          status: 'submitted',
          widgetId: 'card',
          search: '',
          page: 1,
          requested: '2026-11',
          toolCallId: 'original',
          choice
        }),
        issue: async () => {
          throw Error('must not publish again')
        }
      }
    )
    const input = { type: 'tool_call' as const, name: query.name, args: { op: 'overview', period: '2026-11' } }
    const result = await query.invoke({ ...input, id: 'original' })
    expect(result.tool_call_id).toBe('original')
    expect(JSON.parse(String(result.content))).toMatchObject({
      ok: true,
      period: '2026-10',
      userSelection: choice
    })
    expect(calls).toEqual(['books'])
    const another = await query.invoke({ ...input, id: 'another' })
    expect(JSON.parse(String(another.content))).toMatchObject({ ok: false })
  })

  it('binds subsequent reads to the server choice and stops at cancellation', async () => {
    const [o] = choices([book])
    const receipt = change(start(), 'pick', { ...once, book: o.ref, revision: String(book.revision) }, [o])
    const tool = ledgerTool('director', async () => [book], undefined, undefined, {
      selection: async () => ({ ...receipt, widgetId: 'example' }),
      issue: async () => ({ ok: true, widgetId: 'example', next: 'wait' })
    })
    receipt.status = 'submitted'
    expect(JSON.parse(await tool.invoke({ op: 'overview' }))).toMatchObject({ ok: true, period: '2026-11' })
    expect(JSON.parse(await tool.invoke({ op: 'overview', period: '2026-10' }))).toMatchObject({ ok: false })
    receipt.status = 'cancelled'
    expect(JSON.parse(await tool.invoke({ op: 'overview' }))).toMatchObject({
      status: 'cancelled',
      reason: 'USER_CANCELLED',
      executed: false
    })
  })
})
