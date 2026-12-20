import { z } from 'zod'
import { openItems } from './operations.js'
import { entryKey, linksSchema, replayLinks, transferLinks } from './migration-links.js'
import { bankingContext, bankReport, accountEnd } from './banking-view.js'
import { MAX_LINE_FEN, totalsFit } from './amount.js'
import { accountingMonths } from './book.js'
import { applyOpening, sameOpening } from './opening.js'
import { validate, validEntries, posted, statement, balances, validCorrections } from './ledger.js'
import { handoverDigest } from './handover.js'
import type { Book, Period, Locale, Entry, Voucher } from './types.js'

const text = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\u0000-\u001f]+$/)
const positive = z.number().int().min(0).max(MAX_LINE_FEN)
const signed = z.number().int().safe()
const item = z
  .object({
    code: text,
    aux: text.optional(),
    debit: positive,
    credit: positive,
    flow: z
      .enum([
        'sales',
        'vendor',
        'staff',
        'otherIn',
        'otherOut',
        'investIn',
        'investOut',
        'financeIn',
        'financeOut',
        'transfer'
      ])
      .optional()
  })
  .strict()
const mapping = z.array(z.object({ from: text, to: text }).strict()).max(500)
const journal = z
  .object({
    ref: text,
    kind: z.enum(['regular', 'reversal', 'replacement']).optional(),
    corrects: text.optional(),
    date: z.string().date(),
    summary: text,
    entries: z.array(item).min(2).max(100),
    attachments: z
      .array(z.string().regex(/^[a-f0-9]{64}$/))
      .max(20)
      .default([])
  })
  .strict()
const expected = z
  .object({
    month: text,
    bank: signed,
    ar: signed,
    ap: signed,
    assets: signed,
    liabilities: signed,
    equity: signed,
    profit: signed,
    cashChange: signed
  })
  .strict()
const dataset = z
  .object({
    format: z.literal('xpert-handoff-1'),
    currency: z.literal('CNY'),
    source: text,
    start: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
    accounts: mapping,
    parties: mapping,
    opening: z.array(item).max(1000),
    journals: z.array(journal).max(500),
    links: linksSchema.optional(),
    checks: z.array(expected).min(1).max(12),
    outstanding: z
      .array(
        z
          .object({
            kind: z.enum(['receivable', 'payable', 'bank']),
            date: z.string().date(),
            reference: text,
            amount: signed,
            party: text
          })
          .strict()
      )
      .max(500)
  })
  .strict()
export const migrationSchema = z
  .object({
    type: z.literal('migration'),
    op: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('stage'), raw: z.string().min(1).max(524288) }).strict(),
      z.object({ kind: z.literal('load') }).strict(),
      z.object({ kind: z.literal('ack'), reason: text }).strict()
    ])
  })
  .strict()
export type MigrationCommand = z.infer<typeof migrationSchema>
type Source = z.infer<typeof dataset>
type LegacyJournal = Source['journals'][number]
export type MigrationState = {
  data: Source
  digest: string
  batches: { month: string; pairs: { ref: string; voucher: string }[]; replayed?: boolean }[]
  reviews: { month: string; actor: string; reason: string; revision: number }[]
}
const keys = ['bank', 'ar', 'ap', 'assets', 'liabilities', 'equity', 'profit', 'cashChange'] as const
export function migrationFile(data: Source) {
  const body = JSON.stringify(data)
  return JSON.stringify({ body: data, digest: handoverDigest(body) }, null, 2)
}
// Corrections are reported as three separate rows. References use external IDs
// until loading has assigned every target voucher an ID, including nested corrections.
function validChains(journals: LegacyJournal[]) {
  const byRef = new Map(journals.map((j) => [j.ref, j]))
  const linked = journals.map(
    (j) =>
      ({
        id: j.ref,
        kind: j.kind ?? 'regular',
        corrects: j.corrects,
        entries: j.entries,
        date: j.date,
        summary: j.summary,
        evidence: j.ref,
        status: 'draft',
        revision: 1,
        author: 'preview'
      }) satisfies Voucher
  )
  for (const j of journals) {
    if ((j.kind ?? 'regular') === 'regular') {
      if (j.corrects) return false
      continue
    }
    const visited = new Set([j.ref])
    let next: LegacyJournal = j
    while ((next.kind ?? 'regular') !== 'regular') {
      const previous = next.corrects && byRef.get(next.corrects)
      if (
        !previous ||
        visited.has(previous.ref) ||
        previous.kind === 'reversal' ||
        previous.date.slice(0, 7) !== j.date.slice(0, 7)
      )
        return false
      visited.add(previous.ref)
      next = previous
    }
  }
  return validCorrections({ id: 'preview', vouchers: linked, sources: [], status: 'open', published: false })
}
/** Totals alone cannot detect changes to parties, expense classifications or cash-flow lines. */
export function migrationMatches(b: Book, p: Period) {
  const m = b.migration
  if (!m || !m.data.checks.some((r) => r.month === p.id)) return true
  const pairs = m.batches.find((a) => a.month === p.id)?.pairs
  const vouchers = p.vouchers.filter((v) => v.kind !== 'closing')
  if (!pairs) return !vouchers.length
  const sources = m.data.journals.filter((j) => j.date.startsWith(p.id + '-'))
  const ids = new Map(pairs.map((x) => [x.ref, x.voucher]))
  const target = new Map(vouchers.map((v) => [v.id, v]))
  if (
    ids.size !== pairs.length ||
    new Set(ids.values()).size !== ids.size ||
    sources.length !== ids.size ||
    vouchers.length !== sources.length
  )
    return false
  return sources.every((j) => {
    const v = target.get(ids.get(j.ref) ?? '')
    return (
      v &&
      v.date === j.date &&
      v.summary === j.summary &&
      v.evidence === j.ref &&
      v.kind === (j.kind ?? 'regular') &&
      v.corrects === (j.corrects ? ids.get(j.corrects) : undefined) &&
      entryKey(v.entries) === entryKey(j.entries)
    )
  })
}
export function inspectMigration(b: Book, raw: string, locale: Locale) {
  const t = (c: string, e: string) => (locale === 'zh-CN' ? c : e)
  try {
    if (new TextEncoder().encode(raw).length > 524288) throw Error()
    const { body, digest } = z
      .object({ body: z.unknown(), digest: z.string().length(64) })
      .strict()
      .parse(JSON.parse(raw))
    if (handoverDigest(JSON.stringify(body)) !== digest) return { error: t('校验摘要不符', 'Digest mismatch') }
    const d = dataset.parse(body)
    if (
      d.start !== b.periods[0].id ||
      b.active ||
      b.openingPreparedBy ||
      b.opening.length ||
      b.migration ||
      b.periods.some((p) => p.vouchers.length || p.sources.length)
    )
      return { error: t('请使用同月启用、未暂存期初的新空白账', 'Use a new empty book with the matching start month') }
    const months = accountingMonths(d.start, d.checks.length)
    if (
      months.some((m, i) => m !== d.checks[i].month) ||
      d.journals.some((j) => !months.includes(j.date.slice(0, 7))) ||
      new Set(d.journals.map((j) => j.ref)).size !== d.journals.length ||
      d.checks.some((x) => x.assets !== x.liabilities + x.equity)
    )
      return { error: t('期间不连续、单号重复或来源报表不平', 'Check periods, unique IDs and statement balance') }
    const accounts = new Map(d.accounts.map((r) => [r.from, r.to])),
      parties = new Map(d.parties.map((r) => [r.from, r.to]))
    if (
      accounts.size !== d.accounts.length ||
      parties.size !== d.parties.length ||
      d.accounts.some((a) => !b.accounts.some((x) => x.code === a.to))
    )
      return { error: t('科目映射不存在或来源重复', 'Missing account or repeated mapping') }
    const map = (r: Entry) => ({
      ...r,
      code: accounts.get(r.code) ?? r.code,
      ...(r.aux ? { aux: parties.get(r.aux) ?? r.aux } : {})
    })
    const opening = d.opening.map(map)
    if (
      opening.some((r) => r.flow) ||
      new Set(opening.map((r) => JSON.stringify([r.code, r.aux ?? '']))).size !== opening.length
    )
      throw Error()
    const copy = structuredClone(b)
    const error =
      validEntries(copy, opening, locale, true) ||
      applyOpening(copy, { type: 'opening', entries: opening, activate: false }, 'check', locale)
    if (error) return { error }
    const journals = d.journals.map((j) => ({ ...j, entries: j.entries.map(map) }))
    if (!validChains(journals))
      return {
        error: t(
          '请核对同月原凭证、冲回及重制的对应关系和金额。',
          'Check same-month originals, reversals, replacements and amounts.'
        )
      }
    if (!totalsFit([opening, ...journals.map((j) => j.entries)])) throw Error()
    for (const j of journals) {
      const invalid = validate(
        copy,
        { id: j.date.slice(0, 7), status: 'open', vouchers: [], sources: [], published: false },
        { date: j.date, entries: j.entries, summary: j.summary, evidence: j.ref },
        locale
      )
      if (invalid) return { error: j.ref + ' · ' + invalid }
    }
    const data = { ...d, opening, journals }
    if (data.links?.length) {
      // A throwaway book runs operation checks against the proposed posted facts.
      // Never copy its placeholder identities or posting decisions to the real ledger.
      if (data.links.some((link, i, arr) => !months.includes(link.month) || (i > 0 && link.month < arr[i - 1].month)))
        return { error: t('往来关联须按来源月份排列。', 'List settlement links in source month order.') }
      copy.active = true
      copy.operations = undefined
      copy.periods = months.map((id) => ({ id, status: 'open', vouchers: [], sources: [], published: false }))
      copy.migration = { digest, data, batches: [], reviews: [] }
      for (const p of copy.periods) {
        const result = applyMigration(copy, p, { type: 'migration', op: { kind: 'load' } }, locale, 'preview')
        if (!result.ok) return { error: result.message }
        for (const v of p.vouchers) v.status = 'posted'
        const failure = replayLinks(copy, p, locale, 'preview')
        if (failure) return { error: failure }
      }
    }
    return { digest, data }
  } catch {
    return {
      error: t(
        '文件格式、笔数或金额不符，须为 512 KiB 以内的交接文件',
        'Invalid handoff format, count or amount. Limit 512 KiB.'
      )
    }
  }
}
export function migrationDiff(b: Book, p: Period) {
  const target = b.migration?.data.checks.find((c) => c.month === p.id)
  if (!target) return []
  const s = p.reportRun?.statement ?? statement(b, p)
  return keys.map((key) => ({ key, target: target[key], actual: s[key], delta: s[key] - target[key] }))
}
export function applyMigration(
  b: Book,
  p: Period,
  c: MigrationCommand,
  locale: Locale,
  actor: string
): { ok: true; detail: string } | { ok: false; message: string } {
  const fail = (zh: string, en: string) => ({ ok: false as const, message: locale === 'zh-CN' ? zh : en })
  if (b.team?.as) return fail('仅账簿所有者可操作旧账迁移。', 'Only owners can transfer this book.')
  const parsed = migrationSchema.safeParse(c)
  if (!parsed.success) return fail('请检查文件和签认依据', 'Check file and acknowledgement')
  const op = parsed.data.op
  if (op.kind === 'stage') {
    const parsed = inspectMigration(b, op.raw, locale)
    if (!parsed.data || p !== b.periods[0])
      return fail(parsed.error ?? '请选择启用月份', parsed.error ?? 'Select the opening period')
    const err = applyOpening(b, { type: 'opening', entries: parsed.data.opening, activate: false }, actor, locale)
    if (err) return fail(err, err)
    b.migration = { data: parsed.data, digest: parsed.digest, batches: [], reviews: [] }
    return { ok: true as const, detail: parsed.digest.slice(0, 12) }
  }
  const m = b.migration
  if (!m || !b.active || !sameOpening(m.data.opening, b.opening) || !m.data.checks.some((x) => x.month === p.id))
    return fail('请核对启用期初和来源期间', 'Check opening balance and imported month')
  if (op.kind === 'load') {
    if (p.status !== 'open' || p.vouchers.length || m.batches.some((x) => x.month === p.id))
      return fail('仅可为没有凭证的开放月生成一次草稿', 'Only once per empty open month')
    const journals = m.data.journals.filter((j) => j.date.startsWith(p.id + '-'))
    if (!validChains(journals)) return fail('请核对更正链。', 'Review the correction chain.')
    const pairs = journals.map((j) => ({ ref: j.ref, voucher: p.id + '-' + (p.sequence = (p.sequence ?? 0) + 1) }))
    const ids = new Map(pairs.map((x) => [x.ref, x.voucher]))
    for (const j of journals) {
      const id = ids.get(j.ref)!
      p.vouchers.push({
        id,
        date: j.date,
        summary: j.summary,
        evidence: j.ref,
        entries: structuredClone(j.entries),
        attachmentCount: j.attachments.length,
        status: 'draft',
        revision: 1,
        kind: j.kind ?? 'regular',
        ...(j.corrects ? { corrects: ids.get(j.corrects) } : {}),
        author: actor
      })
    }
    m.batches.push({ month: p.id, pairs })
    if (!pairs.length) {
      const error = replayLinks(b, p, locale, actor)
      if (error) return fail(error, error)
    }
    return { ok: true as const, detail: p.id + ' · ' + pairs.length }
  }
  const batch = m.batches.find((x) => x.month === p.id)
  if (
    !p.published ||
    !migrationMatches(b, p) ||
    missingOriginals(b, p).length ||
    !batch ||
    batch.pairs.some((x) => !posted(p).some((v) => v.id === x.voucher)) ||
    balances(b, p).reduce((n, a) => n + a.closing, 0) !== 0 ||
    migrationDiff(b, p).some((v) => v.delta) ||
    m.reviews.some((r) => r.month === p.id)
  )
    return fail(
      '请先完成制证、签发、试算和逐项差异核对，不能重复签认',
      'Complete posting, publication, trial balance and reconcile all differences first.'
    )
  m.reviews.push({ month: p.id, reason: op.reason, actor, revision: b.revision })
  return { ok: true as const, detail: p.id + ' · ' + op.reason }
}
export function exampleMigration(start: string) {
  const [a, b] = accountingMonths(start, 2)
  return migrationFile({
    format: 'xpert-handoff-1',
    currency: 'CNY',
    source: '历史服务账（虚构）',
    start,
    accounts: [{ from: 'AR', to: '1122' }],
    parties: [{ from: 'C01', to: '模拟客户' }],
    opening: [],
    outstanding: [],
    journals: [
      {
        ref: 'S-001',
        date: a + '-05',
        summary: '模拟服务验收',
        attachments: [],
        entries: [
          { code: 'AR', aux: 'C01', debit: 100000, credit: 0 },
          { code: '5001', debit: 0, credit: 100000 }
        ]
      },
      {
        ref: 'P-001',
        date: b + '-08',
        summary: '模拟收款',
        attachments: [],
        entries: [
          { code: '1002', flow: 'sales', debit: 60000, credit: 0 },
          { code: 'AR', aux: 'C01', debit: 0, credit: 60000 }
        ]
      }
    ],
    checks: [
      {
        month: a,
        bank: 0,
        ar: 100000,
        ap: 0,
        assets: 100000,
        liabilities: 0,
        equity: 100000,
        profit: 100000,
        cashChange: 0
      },
      {
        month: b,
        bank: 60000,
        ar: 40000,
        ap: 0,
        assets: 100000,
        liabilities: 0,
        equity: 100000,
        profit: 0,
        cashChange: 60000
      }
    ]
  })
}

/** Transfer signed business facts only. Signatures, internal identities, salary details and system entries never migrate. */
export function signedTransfer(b: Book, through: Period) {
  if (b.team?.as) throw Error('Only owners can transfer this book.')
  const periods = b.periods.filter((p) => p.id <= through.id)
  if (!b.active || !periods.length || periods.length > 12 || periods.some((p) => !p.published || !p.reportRun))
    throw Error('Only consecutive signed periods from opening can transfer')
  const sanitize = (e: Entry) => ({ code: e.code, aux: e.aux, flow: e.flow, debit: e.debit, credit: e.credit })
  const links = transferLinks(
    b,
    through,
    periods.flatMap((p) => posted(p).filter((v) => v.kind !== 'closing'))
  )
  const journals = periods.flatMap((p) =>
    posted(p)
      .filter((v): v is Voucher & { kind: 'regular' | 'reversal' | 'replacement' } => v.kind !== 'closing')
      .map((v) => {
        const attachments = (b.documents?.allocations ?? [])
          .filter((a) => !a.released && a.voucher === v.id)
          .flatMap((a) => {
            const file = b.documents?.files.find((f) => f.id === a.file)
            return file ? [file.digest] : []
          })
        return {
          ref: p.id + '/' + v.number,
          kind: v.kind,
          ...(v.corrects ? { corrects: p.id + '/' + p.vouchers.find((r) => r.id === v.corrects)?.number } : {}),
          date: v.date,
          summary: v.summary,
          entries: v.entries.map(sanitize),
          attachments
        }
      })
  )
  const checks = periods.map((p) => {
    const { bank, ar, ap, assets, liabilities, equity, profit, cashChange } = p.reportRun!.statement
    return { month: p.id, bank, ar, ap, assets, liabilities, equity, profit, cashChange }
  })
  const outstanding: Source['outstanding'] = []
  for (const row of openItems(b, through).rows) {
    if (!row.remaining || !['1122', '2202'].includes(row.code)) continue
    outstanding.push({
      kind: row.code === '1122' ? 'receivable' : 'payable',
      date: row.date,
      reference: row.label,
      party: row.party,
      amount: row.receipt ? -row.remaining : row.remaining
    })
  }
  const ctx = bankingContext(b, through)
  for (const a of ctx.active) {
    const entries = bankReport(ctx, a, accountEnd(a, through)).snapshot.entries
    for (const e of entries)
      if (e.remaining) {
        outstanding.push({
          kind: 'bank',
          date: e.date,
          party: a.name,
          reference: a.currency + ' ' + e.side + ' ' + e.id,
          amount: Math.sign(e.amount) * Math.abs(e.remaining)
        })
      }
  }
  const source = dataset.parse({
    format: 'xpert-handoff-1',
    currency: 'CNY',
    source: b.company + ' · ' + b.name,
    start: periods[0].id,
    accounts: [],
    parties: [],
    opening: b.opening.map(sanitize),
    journals,
    ...(links.length ? { links } : {}),
    checks,
    outstanding
  })
  const raw = migrationFile(source)
  const test = inspectMigration(
    {
      ...b,
      active: false,
      operations: undefined,
      subledger: undefined,
      migration: undefined,
      opening: [],
      openingPreparedBy: undefined,
      periods: periods.map((p) => ({ id: p.id, status: 'open', vouchers: [], sources: [], published: false }))
    },
    raw,
    'en-US'
  )
  if (!test.data) throw Error('The selected period is outside the supported transfer format.')
  return raw
}
export function missingOriginals(b: Book, p: Period) {
  const m = b.migration
  if (!m) return []
  const pairs = m.batches.find((x) => x.month === p.id)?.pairs ?? []
  const ids = new Map(pairs.map((a) => [a.ref, a.voucher]))
  return m.data.journals
    .filter((j) => j.date.slice(0, 7) === p.id)
    .flatMap((j) =>
      j.attachments
        .filter((hash) => {
          const file = b.documents?.files.find((f) => f.digest === hash && f.review?.approved)
          return (
            !file ||
            !b.documents?.allocations.some((a) => a.file === file.id && a.voucher === ids.get(j.ref) && !a.released)
          )
        })
        .map((hash) => ({ ref: j.ref, hash }))
    )
}
