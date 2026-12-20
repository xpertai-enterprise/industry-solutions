import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { Book, Command, Draft } from './types.js'
import { demoBook, execute } from '../simulation/actions.js'
import { createBook, openingExample } from '../simulation/fixtures.js'
import { documentsSchema, documentsSummary, inspectDocument, FILE_LIMIT, type DocumentsCommand } from './documents.js'
import { sha256 } from './documents-hash.js'
import { hasValidApproval } from './journal.js'
import { bankingDraftSources, bankingContext, bankingSummary } from './banking.js'

const month = '2026-10'
const draft: Draft = {
  date: '2026-10-03',
  summary: 'Receipt',
  evidence: 'Test evidence',
  entries: [
    { code: '1002', debit: 10000, credit: 0, flow: 'sales' },
    { code: '5001', debit: 0, credit: 10000 }
  ]
}
const doc = (op: DocumentsCommand['op']): DocumentsCommand => ({ type: 'documents', op })
const original = {
  type: 'upload',
  kind: 'invoice',
  business: 'B1',
  amount: 10000,
  fileName: 'private.txt',
  data: btoa('sample document')
} as const
function apply(book: Book, ...commands: Command[]) {
  for (const command of commands) {
    const result = execute(book, month, command)
    if (!result.ok) throw Error(command.type + ' ' + result.message)
    book = result.book
  }
  return book
}
function rejected(book: Book, command: Command) {
  const before = structuredClone(book)
  const result = execute(book, month, command)
  expect(result.ok).toBe(false)
  expect(book).toEqual(before)
}
const active = () =>
  apply(
    createBook('unit', 'Demo', 'Journal', false),
    { type: 'opening', entries: openingExample(), activate: false },
    { type: 'opening', entries: openingExample(), activate: true }
  )
describe('Document controls', () => {
  const register: Command = {
    type: 'subledger',
    op: {
      kind: 'record',
      event: {
        kind: 'invoice',
        date: month + '-03',
        ref: 'ｂ １',
        party: 'Practice client',
        route: 'sale',
        amount: original.amount,
        tax: 0,
        format: 'manual'
      }
    }
  }
  const review = (file: string) => doc({ type: 'review', file, approved: true, reason: 'checked' })
  const assign = (file: string, voucher: string, amount: number = original.amount) =>
    doc({ type: 'assign', file, voucher, amount })
  it('reserves an invoice for its subledger voucher across released allocations and new scans', () => {
    const start = apply(active(), { type: 'save', draft }, doc(original), review('DOC-1'), register)
    const id = start.subledger!.rows[0].id
    const other = start.periods[0].vouchers[0].id
    const generate: Command = { type: 'subledger', op: { kind: 'draft', id } }
    rejected(apply(start, assign('DOC-1', other)), generate)
    const linked = apply(start, generate)
    const own = linked.subledger!.rows[0].voucherId!
    rejected(linked, assign('DOC-1', other))
    const allocated = apply(linked, assign('DOC-1', own, 4000))
    rejected(allocated, doc({ ...original, business: 'B １', data: btoa('same ID under another spelling') }))
    const updated = apply(
      allocated,
      doc({ ...original, prior: 'DOC-1', data: btoa('a clearer scan') }),
      review('DOC-2')
    )
    rejected(updated, assign('DOC-2', other, 6000))
    expect(apply(updated, assign('DOC-2', own, 6000)).documents!.allocations).toHaveLength(2)
    const freed = apply(allocated, doc({ type: 'unassign', file: 'DOC-1', voucher: own }))
    rejected(freed, assign('DOC-1', other))
    const cancelled = apply(freed, { type: 'subledger', op: { kind: 'void', id } })
    expect(apply(cancelled, assign('DOC-1', other)).documents!.allocations.at(-1)?.voucher).toBe(other)
  })
  it('protects invoices uploaded after voucher generation without capturing unrelated supporting documents', () => {
    const start = apply(active(), { type: 'save', draft }, register)
    const id = start.subledger!.rows[0].id
    const generated = apply(start, { type: 'subledger', op: { kind: 'draft', id } })
    const own = generated.subledger!.rows[0].voucherId!
    const other = start.periods[0].vouchers[0].id
    const scanned = apply(generated, doc(original), review('DOC-1'))
    rejected(scanned, assign('DOC-1', other))
    const mismatch = apply(generated, doc({ ...original, amount: 1000 }), review('DOC-1'))
    rejected(mismatch, assign('DOC-1', own, 1000))
    const receipt = apply(generated, doc({ ...original, kind: 'receipt' }), review('DOC-1'))
    expect(apply(receipt, assign('DOC-1', other)).documents!.allocations).toHaveLength(1)
  })
  it('hashes exact bytes with standard SHA-256 including block boundaries and attachment limit', () => {
    for (const length of [0, 1, 55, 56, 64, 65, 1000, FILE_LIMIT]) {
      const bytes = Uint8Array.from({ length }, (_, i) => i % 256)
      expect(sha256(Buffer.from(bytes).toString('latin1'))).toBe(createHash('sha256').update(bytes).digest('hex'))
    }
    expect(inspectDocument('receipt.pdf', original.data)).toBeNull()
    expect(inspectDocument('../report.txt', original.data)).toBeNull()
    expect(inspectDocument('report.txt', btoa('a'.repeat(FILE_LIMIT + 1)))).toBeNull()
    expect(documentsSchema.safeParse(doc({ ...original, data: 'a'.repeat(90000) })).success).toBe(false)
    expect(documentsSchema.safeParse({ type: 'documents', op: { ...original, actor: 'self' } }).success).toBe(false)
  })
  it('preserves file versions and historical uses, limits allocations, and records verified downloads', () => {
    let book = apply(active(), { type: 'save', draft }, { type: 'save', draft }, doc(original))
    const [one, two] = book.periods[0].vouchers
    const link = doc({ type: 'assign', file: 'DOC-1', voucher: one.id, amount: 7200 })
    const revision = { ...original, fileName: 'v2.txt', data: btoa('new content') }
    rejected(book, doc({ ...original, fileName: 'renamed.txt' }))
    rejected(book, link)
    rejected(book, doc(revision))
    book = apply(book, doc({ type: 'review', file: 'DOC-1', approved: true, reason: 'ok' }), link)
    rejected(book, link)
    rejected(book, { type: 'discard', id: one.id })
    rejected(book, { type: 'save', draft: { ...draft, entries: [] }, id: one.id, revision: one.revision })
    book = apply(
      book,
      doc({ ...revision, prior: 'DOC-1' }),
      doc({ type: 'review', file: 'DOC-2', approved: true, reason: 'checked' })
    )
    rejected(book, doc({ type: 'assign', file: 'DOC-2', voucher: two.id, amount: 2801 }))
    book = apply(
      book,
      doc({ type: 'assign', file: 'DOC-2', voucher: two.id, amount: 2800 }),
      doc({ type: 'download', file: 'DOC-1' })
    )
    expect(book.periods[0].vouchers).toHaveLength(2)
    expect(book.documents!.files.map((f) => [f.version, f.downloads.length])).toEqual([
      [1, 1],
      [2, 0]
    ])
    const summary = documentsSummary(book, book.periods[0])
    expect(summary).toMatchObject({ files: 2, allocated: 2, verified: 2, downloads: 1 })
    const publicData = JSON.stringify([summary, book.logs])
    for (const s of [original.data, original.fileName, revision.data, 'sample document'])
      expect(publicData).not.toContain(s)
    book.documents!.files[0].data = revision.data
    rejected(book, doc({ type: 'download', file: 'DOC-1' }))
  })
  it('reserves voucher amounts across scans, and rejects members, tampered files and shrinking the linked voucher', () => {
    const reduceDraft = (n: number) => ({
      ...draft,
      entries: draft.entries.map((e) => ({ ...e, debit: e.debit ? n : 0, credit: e.credit ? n : 0 }))
    })
    const first = apply(
      active(),
      { type: 'save', draft: reduceDraft(5000) },
      doc(original),
      doc({ type: 'review', file: 'DOC-1', approved: true, reason: 'ok' })
    )
    const voucher = first.periods[0].vouchers[0].id
    const assign = (file: string, amount: number) => doc({ type: 'assign', file, amount, voucher })
    for (const as of ['prepare', 'review', 'post', 'cashier', 'viewer'] as const) {
      const member = { ...first, team: { members: [], as } }
      rejected(member, doc({ type: 'download', file: 'DOC-1' }))
      rejected(member, assign('DOC-1', 1))
    }
    const copy = structuredClone(first)
    copy.documents!.files[0].data = btoa('tampered')
    rejected(copy, assign('DOC-1', 4000))
    const second = apply(
      first,
      assign('DOC-1', 4000),
      doc({ ...original, business: 'ｂ1', prior: 'DOC-1', data: btoa('second') }),
      doc({ type: 'review', file: 'DOC-2', approved: true, reason: 'ok' })
    )
    rejected(second, assign('DOC-2', 1001))
    const full = apply(second, assign('DOC-2', 1000))
    rejected(full, { type: 'save', draft: reduceDraft(4999), id: voucher, revision: 1 })
    expect(
      apply(full, doc({ type: 'unassign', file: 'DOC-1', voucher }), {
        type: 'save',
        draft: reduceDraft(4999),
        id: voucher,
        revision: 1
      }).periods[0].vouchers[0].revision
    ).toBe(2)
  })
  it('keeps numbered posted vouchers and downloads immutable across closed periods', () => {
    let b = apply(
      active(),
      doc(original),
      { type: 'save', draft },
      doc({ type: 'numbering', prefix: '银收', width: 4, first: 8 })
    )
    const v = b.periods[0].vouchers[0],
      ids = [v.id]
    b = apply(
      b,
      doc({ type: 'template', name: 'Receipt', voucher: v.id, revision: 1 }),
      doc({ type: 'template', name: 'Receipt', voucher: v.id, revision: 1, prior: 'TPL-1' }),
      { type: 'submit', ids }
    )
    expect(b.documents!.templates.map((t) => t.version)).toEqual([1, 2])
    expect(b.documents!.templates[0]).not.toHaveProperty('evidence')
    expect(b.documents!.templates[0]).not.toHaveProperty('approval')
    rejected(b, doc({ type: 'numbering', prefix: 'X', width: 3, first: 1 }))
    b = apply(b, { type: 'approve', ids }, { type: 'post', ids }, { type: 'closing' })
    const last = [b.periods[0].vouchers.at(-1)!.id]
    b = apply(b, { type: 'approve', ids: last }, { type: 'post', ids: last }, { type: 'close' })
    const prior = b.periods[0]
    expect(prior.vouchers.map((v) => v.number)).toEqual(['银收-0008', '银收-0009'])
    b = apply(b, doc({ type: 'download', file: 'DOC-1' }))
    expect(b.periods[0]).toEqual(prior)
    rejected(b, doc({ ...original, data: btoa('other file') }))
    const demo = demoBook('zh-CN')
    expect(demo.periods[0].vouchers[0].number).toBe('记-001')
  })
})
const imports = () =>
  apply(
    active(),
    {
      type: 'banking',
      op: {
        kind: 'open',
        name: 'Demo',
        code: '1002',
        type: 'bank',
        bank: 'Sample bank',
        tail: '1234',
        currency: 'CNY',
        start: '2026-10-01',
        opening: 5000000
      }
    },
    {
      type: 'banking',
      op: {
        kind: 'import',
        accountId: 'B1',
        provider: 'bank',
        file: 'demo.csv',
        rows: [9800, 10200].map((amount, i) => ({
          row: i + 2,
          transaction: 'T' + i,
          date: '2026-10-0' + (3 + i),
          summary: 'Test',
          amount,
          currency: 'CNY',
          kind: 'normal'
        }))
      }
    }
  )
const item = { id: 'F1.2', amount: 9800, fee: 200, counter: '1122', aux: 'Example', flow: 'sales' } as const
describe('Bank vouchers', () => {
  it('withdraws an individual unused movement even if a peer in a single run is already posted', () => {
    const second = { ...item, id: 'F1.3', amount: 10200, fee: 0 }
    const base = apply(imports(), doc({ type: 'bankDraft', mode: 'single', rows: [item, second] }))
    const [first, last] = base.periods[0].vouchers
    const ids = [first.id]
    const posted = apply(base, { type: 'submit', ids }, { type: 'approve', ids }, { type: 'post', ids })
    const release = (voucher?: string) => doc({ type: 'release', batch: 'BATCH-1', voucher })
    rejected(posted, release())
    rejected(posted, release(first.id))
    rejected(posted, release('bad'))
    const released = apply(posted, release(last.id))
    expect(released.periods[0].vouchers).toEqual([posted.periods[0].vouchers[0]])
    expect(released.documents!.runs[0].items.map((i) => !!i.cancelled)).toEqual([false, true])
    expect(bankingDraftSources(released, released.periods[0]).map((r) => r.id)).toEqual([second.id])
    rejected(released, release(last.id))
    const regenerated = apply(released, doc({ type: 'bankDraft', mode: 'single', rows: [second] }))
    expect(regenerated.periods[0].vouchers).toHaveLength(2)
    expect(regenerated.periods[0].vouchers.at(-1)!.id).not.toBe(last.id)
    rejected(regenerated, release(last.id))
    expect(apply(base, release(first.id), release()).documents!.runs[0].cancelled).toBe(true)
  })
  it('reserves a normalized journal reference across generation order, including split or fee-bearing movements', () => {
    const record = {
      date: '2026-10-03',
      summary: 'receipt',
      category: 'receipt',
      account: '1002',
      counter: '1122',
      flow: 'sales',
      aux: 'Example',
      document: ' ｔ０ ',
      income: 9800,
      expense: 0
    } as const
    const cash: Command = { type: 'cashAdd', records: [record] }
    const bank = doc({ type: 'bankDraft', mode: 'single', rows: [item] })
    const journal = apply(imports(), cash)
    const generate: Command = { type: 'cashGenerate', recordIds: [journal.periods[0].cashRecords![0].id] }
    rejected(journal, bank)
    const fromJournal = apply(journal, generate)
    rejected(fromJournal, bank)
    rejected(
      fromJournal,
      doc({
        type: 'bankDraft',
        mode: 'split',
        rows: [
          { ...item, amount: 4000 },
          { ...item, amount: 5800 }
        ]
      })
    )
    const fromBank = apply(imports(), bank, cash)
    rejected(fromBank, generate)
    const ids = [fromBank.periods[0].vouchers[0].id]
    rejected(apply(fromBank, { type: 'submit', ids }, { type: 'approve', ids }, { type: 'post', ids }), generate)
    expect(apply(fromBank, doc({ type: 'release', batch: 'BATCH-1' }), generate).periods[0].vouchers).toHaveLength(1)
    expect(
      apply(imports(), { type: 'cashAdd', records: [{ ...record, document: 'OTHER' }] }, generate, bank).periods[0]
        .vouchers
    ).toHaveLength(2)
  })
  it('checks fee legs and transaction evidence against the receipt through edits, posting and corrections', () => {
    const base = apply(imports(), doc({ type: 'bankDraft', mode: 'single', rows: [item] }))
    const v = base.periods[0].vouchers[0]
    const ids = [v.id]
    const noFee = [v.entries[0], { ...v.entries[1], credit: 9800 }]
    const save = (changes: Partial<Draft>): Command => ({
      type: 'save',
      id: v.id,
      revision: 1,
      draft: { ...draft, summary: 'reviewed', entries: v.entries, evidence: v.evidence, ...changes }
    })
    rejected(base, save({ entries: noFee }))
    rejected(base, save({ evidence: 'other' }))
    rejected(base, save({ entries: [...v.entries.slice(0, 2), { ...v.entries[2], code: '5602' }] }))
    const old = structuredClone(base)
    old.periods[0].vouchers[0].entries = noFee
    rejected(old, { type: 'submit', ids })
    const approved = apply(base, save({}), { type: 'submit', ids }, { type: 'approve', ids })
    const altered = structuredClone(approved)
    altered.documents!.runs[0].items[0].fee = 0
    rejected(altered, { type: 'post', ids })
    const wrongSource = structuredClone(approved)
    wrongSource.banking!.batches[0].rows[0].amount++
    rejected(wrongSource, { type: 'post', ids })
    const correction = apply(
      approved,
      { type: 'post', ids },
      { type: 'correct', id: v.id, reason: 'Customer correction' }
    )
    const replacement = correction.periods[0].vouchers.at(-1)!
    const revise = (entries: Draft['entries']): Command => ({
      type: 'save',
      id: replacement.id,
      revision: 1,
      draft: { date: v.date, summary: 'Customer correction', evidence: replacement.evidence, entries }
    })
    rejected(correction, revise(noFee))
    const pair = correction.periods[0].vouchers.slice(-2).map((v) => v.id)
    const fixed = apply(
      correction,
      revise(v.entries.map((e) => (e.code === '1122' ? { ...e, aux: 'Correct customer' } : e))),
      { type: 'submit', ids: pair },
      { type: 'approve', ids: pair },
      { type: 'post', ids: pair }
    )
    expect(bankingContext(fixed, fixed.periods[0]).ledger.map((l) => [l.originId, l.amount])).toEqual([
      [item.id, item.amount]
    ])
  })
  it('balances fees, prevents duplicate generation, rejects stale legs and pins the approved source', () => {
    const op = doc({ type: 'bankDraft', mode: 'single', rows: [item] })
    let b = apply(imports(), op)
    const v = b.periods[0].vouchers[0]
    expect(v.entries.map((e) => [e.code, e.debit, e.credit])).toEqual([
      ['1002', 9800, 0],
      ['1122', 0, 10000],
      ['5603', 200, 0]
    ])
    expect(bankingDraftSources(b, b.periods[0])).toHaveLength(1)
    rejected(b, op)
    rejected(b, { type: 'discard', id: v.id })
    rejected(b, { type: 'save', draft, id: v.id, revision: v.revision })
    const ids = [v.id]
    b = apply(b, { type: 'submit', ids }, { type: 'approve', ids })
    b.periods[0].vouchers[0].bankOrigins![0].amount++
    rejected(b, { type: 'post', ids })
  })
  it('keeps splits atomic for release and posting, and merges several movements without losing their identities', () => {
    const split = doc({
      type: 'bankDraft',
      mode: 'split',
      rows: [
        { ...item, amount: 4000 },
        { ...item, amount: 5800, fee: 0 }
      ]
    })
    let b = apply(imports(), split)
    const ids = b.periods[0].vouchers.map((v) => v.id)
    expect(ids).toHaveLength(2)
    rejected(b, doc({ type: 'release', batch: 'BATCH-1', voucher: ids[0] }))
    b = apply(b, { type: 'submit', ids }, { type: 'approve', ids })
    rejected(b, { type: 'post', ids: [ids[0]] })
    b = apply(b, { type: 'post', ids })
    expect(b.periods[0].vouchers.every((v) => hasValidApproval(b, b.periods[0], v))).toBe(true)
    const released = apply(imports(), split, doc({ type: 'release', batch: 'BATCH-1' }))
    expect(bankingDraftSources(released, released.periods[0])).toHaveLength(2)
    const merged = apply(
      released,
      doc({ type: 'bankDraft', mode: 'merge', rows: [item, { ...item, id: 'F1.3', amount: 10200, fee: 0 }] })
    )
    expect(merged.periods[0].vouchers).toHaveLength(1)
    rejected(merged, doc({ type: 'release', batch: 'BATCH-2', voucher: merged.periods[0].vouchers[0].id }))
    expect(merged.periods[0].vouchers[0].bankOrigins).toEqual([
      { id: 'F1.2', amount: 9800 },
      { id: 'F1.3', amount: 10200 }
    ])
    expect(merged.documents!.runs.at(-1)!.items).toHaveLength(2)
    const entries = merged.periods[0].vouchers.map((v) => v.id)
    const posted = apply(
      merged,
      { type: 'submit', ids: entries },
      { type: 'approve', ids: entries },
      { type: 'post', ids: entries }
    )
    for (const candidate of [posted, b]) {
      const legs = bankingContext(candidate, candidate.periods[0]).ledger
      expect(legs).toHaveLength(2)
      const rows = legs.map((l) => ({ ledgerId: l.id, bankId: l.originId!, amount: l.amount }))
      rejected(candidate, {
        type: 'banking',
        op: { kind: 'match', accountId: 'B1', rows: [{ ...rows[0], bankId: 'F1.3', amount: 1 }] }
      })
      const matched = apply(candidate, { type: 'banking', op: { kind: 'match', accountId: 'B1', rows } })
      expect(bankingSummary(matched, matched.periods[0])).toMatchObject({
        unmatchedBank: candidate === posted ? 0 : 1,
        unmatchedLedger: 0
      })
    }
  })
})
it('requires explicit confirmation of different scans across references and records the comparison', () => {
  const first = apply(
    active(),
    doc(original),
    doc({ type: 'review', file: 'DOC-1', approved: true, reason: 'verified' })
  )
  const second = apply(first, doc({ ...original, business: 'B-1', data: btoa('second scan') }))
  const op = { type: 'review' as const, file: 'DOC-2', approved: true, reason: 'checked distinct' }
  rejected(second, doc(op))
  rejected(second, doc({ ...op, checkedAgainst: ['DOC-9'] }))
  rejected(second, doc({ ...op, checkedAgainst: ['DOC-1', 'DOC-1'] }))
  const ok = apply(second, doc({ ...op, checkedAgainst: ['DOC-1'] }))
  expect(ok.documents!.files[1].review?.checkedAgainst).toEqual(['DOC-1'])
  const duplicate = apply(second, doc({ ...op, approved: false, reason: 'repeated scan' }))
  expect(duplicate.documents!.files[1].review?.approved).toBe(false)
})
