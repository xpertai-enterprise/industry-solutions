import { z } from 'zod'
import type { Book, Period, Voucher, Draft, Entry, Command, Locale } from './types.js'
import { MAX_LINE_FEN } from './amount.js'
import { validate } from './ledger.js'
import { willDiscardOnUnlink } from './cashbook.js'
import { sha256 } from './documents-hash.js'
import { addBankDrafts, bankDraftSchema, type DraftRun } from './documents-bank.js'
import { bankVerifier, usedByBank } from './documents-origins.js'
import { refKey } from './subledger-model.js'
import type { NumberRule } from './documents-number.js'

export const FILE_LIMIT = 60 * 1024
export const BOOK_LIMIT = 1024 * 1024
const name = (length: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(length)
    .refine((v) => !/[\x00-\x1f\x7f]/.test(v))
const key = name(128)
const amount = z.number().int().nonnegative().max(MAX_LINE_FEN)
const upload = z
  .object({
    type: z.literal('upload'),
    business: name(100),
    kind: z.enum(['receipt', 'invoice', 'contract', 'acceptance', 'other']),
    fileName: name(120),
    data: z
      .string()
      .min(4)
      .max((FILE_LIMIT * 4) / 3),
    amount,
    prior: key.optional()
  })
  .strict()
export const documentsSchema = z
  .object({
    type: z.literal('documents'),
    op: z.discriminatedUnion('type', [
      upload,
      z
        .object({
          type: z.literal('review'),
          file: key,
          approved: z.boolean(),
          reason: name(240),
          checkedAgainst: z.array(key).optional()
        })
        .strict(),
      z.object({ type: z.literal('download'), file: key }).strict(),
      z.object({ type: z.literal('assign'), file: key, voucher: key, amount }).strict(),
      z.object({ type: z.literal('unassign'), file: key, voucher: key }).strict(),
      z
        .object({
          type: z.literal('template'),
          voucher: key,
          revision: z.number().int().positive(),
          name: name(60),
          prior: key.optional()
        })
        .strict(),
      z
        .object({
          type: z.literal('numbering'),
          prefix: z
            .string()
            .trim()
            .regex(/^[\u3400-\u9fffA-Za-z]{1,4}$/),
          width: z.number().int().min(3).max(8),
          first: z.number().int().min(1).max(99999999)
        })
        .strict(),
      bankDraftSchema,
      z.object({ type: z.literal('release'), batch: key, voucher: key.optional() }).strict()
    ])
  })
  .strict()
export type DocumentsCommand = z.infer<typeof documentsSchema>
export type DocumentKind = z.infer<typeof upload>['kind']
type Stamp = { actor: string; revision: number }
export type Original = Stamp & {
  id: string
  period: string
  business: string
  kind: DocumentKind
  fileName: string
  data: string
  digest: string
  size: number
  amount: number
  version: number
  review?: Stamp & { approved: boolean; reason: string; checkedAgainst?: string[] }
  downloads: Stamp[]
}
export type Allocation = Stamp & { file: string; voucher: string; amount: number; released?: Stamp }
export type SavedTemplate = Stamp & { id: string; name: string; version: number; summary: string; entries: Entry[] }
export type DocumentsState = {
  files: Original[]
  allocations: Allocation[]
  templates: SavedTemplate[]
  numbering: NumberRule[]
  runs: DraftRun[]
}
export function emptyDocuments(): DocumentsState {
  return { files: [], allocations: [], templates: [], numbering: [], runs: [] }
}
export const normalizeDocument = (name: string) => name.trim().normalize('NFKC').toUpperCase()
export function sameDocument(file: Original, business: string, kind?: DocumentKind) {
  return kind === 'invoice' && file.kind === 'invoice'
    ? refKey(file.business) === refKey(business)
    : normalizeDocument(file.business) === normalizeDocument(business)
}
export function latestFile(state: DocumentsState, business: string, kind?: DocumentKind) {
  return [...state.files].reverse().find((f) => sameDocument(f, business, kind))
}
/** Match the active invoice, including scans uploaded after the subledger voucher was created. */
export function invoiceReservation(book: Book, file: Original) {
  if (file.kind !== 'invoice') return
  const ref = refKey(file.business)
  return book.subledger?.rows.find(
    (row) =>
      !row.voidedBy &&
      row.voucherId &&
      row.group === 'invoice' &&
      ['invoice', 'red', 'supplement', 'credit'].includes(row.event.kind) &&
      refKey(row.ref) === ref
  )
}
// A changed scan has a different digest. These candidates require review, never automatic merging.
export function similarFiles(state: DocumentsState, file: Pick<Original, 'business' | 'kind' | 'amount'>) {
  const key = normalizeDocument(file.business)
  const compact = (s: string) => normalizeDocument(s).replace(/[\s./_－-]+/g, '')
  const last = new Map<string, Original>()
  for (const other of state.files) {
    const ref = normalizeDocument(other.business)
    if (
      !sameDocument(other, file.business, file.kind) &&
      other.kind === file.kind &&
      ((file.amount > 0 && other.amount === file.amount) || (compact(key) && compact(key) === compact(ref)))
    )
      last.set(ref, other)
  }
  return Array.from(last.values()).filter((f) => f.review?.approved !== false)
}
export function allocated(state: DocumentsState, business: string, voucher?: string, kind?: DocumentKind) {
  const ids = new Set(state.files.filter((f) => sameDocument(f, business, kind)).map((f) => f.id))
  return state.allocations
    .filter((a) => ids.has(a.file) && !a.released && (!voucher || voucher === a.voucher))
    .reduce((n, a) => n + a.amount, 0)
}

/** A replacement scan shares both the document budget and the voucher budget with every prior scan. */
export function allocationLimit(state: DocumentsState, file: Original, voucher: Voucher) {
  return Math.max(
    0,
    Math.min(
      file.amount - allocated(state, file.business, undefined, file.kind),
      sumDebit(voucher.entries) - allocated(state, file.business, voucher.id, file.kind)
    )
  )
}

export function inspectDocument(file: string, data: string) {
  if (!data || data.length > (FILE_LIMIT * 4) / 3 || /[\\/:*?"<>|\u202a-\u202e\u2066-\u2069]/.test(file)) return null
  let bytes: string
  try {
    bytes = atob(data)
  } catch {
    return null
  }
  if (!bytes || btoa(bytes) !== data) return null
  if (/\.pdf$/i.test(file)) {
    if (!bytes.startsWith('%PDF-') || !bytes.slice(-1024).includes('%%EOF')) return null
  } else if (/\.jpe?g$/i.test(file)) {
    if (!bytes.startsWith('\xff\xd8\xff') || !bytes.endsWith('\xff\xd9')) return null
  } else if (/\.png$/i.test(file)) {
    if (!bytes.startsWith('\x89PNG\r\n\x1a\n') || !bytes.endsWith('IEND\xaeB\x60\x82')) return null
  } else if (/\.(txt|xml|csv)$/i.test(file)) {
    if (bytes.includes('\x00')) return null
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes, (ch) => ch.charCodeAt(0)))
      if (!text.trim() || (/\.xml$/i.test(file) && !text.trimStart().startsWith('<'))) return null
    } catch {
      return null
    }
  } else return null
  return { size: bytes.length, digest: sha256(bytes) }
}
export function documentsSummary(book: Book, period: Period) {
  const state = book.documents ?? emptyDocuments()
  const files = state.files.filter((f) => f.period === period.id)
  return {
    files: files.length,
    pending: files.filter((f) => !f.review).length,
    verified: files.filter((f) => f.review?.approved).length,
    allocated: files.filter((f) => state.allocations.some((a) => a.file === f.id && !a.released)).length,
    downloads: files.reduce((n, f) => n + f.downloads.length, 0),
    templates: new Set(state.templates.map((t) => normalizeDocument(t.name))).size,
    voucherBatches: state.runs.filter((run) => run.period === period.id && !run.cancelled).length
  }
}
const sumDebit = (entries: Entry[]) => entries.reduce((n, e) => n + e.debit, 0)
type Result = { ok: true; detail: string } | { ok: false; message: string }
/** Mutates the caller's private transaction copy. Evidence content stays out of logs, reference tools and approval text. */
export function applyDocuments(
  book: Book,
  period: Period,
  cmd: DocumentsCommand,
  locale: Locale,
  actor: string,
  attach: (draft: Draft) => Voucher
): Result {
  const fail = (zh: string, en: string): Result => ({ ok: false, message: locale === 'zh-CN' ? zh : en })
  const parsed = documentsSchema.safeParse(cmd)
  if (book.team?.as) return fail('仅账簿所有者可操作原件。', 'Only the book owner may manage original documents.')
  if (!parsed.success || !actor.trim())
    return fail('请核对原件操作和必填项。', 'Check the request and required fields.')
  const op = parsed.data.op
  if (
    !book.active ||
    period.status === 'future' ||
    (op.type !== 'download' && (period.status !== 'open' || period.vouchers.some((v) => v.kind === 'closing')))
  )
    return fail('本期已锁定，仅可下载原件。', 'This period is locked. Only downloads are available.')
  const state = book.documents ?? emptyDocuments()
  const stamp = { actor, revision: book.revision }
  const ok = (detail: string): Result => {
    book.documents = state
    return { ok: true, detail: op.type + ' · ' + detail }
  }
  const stale = () => fail('版本或关联关系已有变化，请重新核对。', 'Version or link changed. Review before continuing.')
  if (op.type === 'upload') {
    const meta = inspectDocument(op.fileName, op.data)
    if (!meta)
      return fail('文件为空、格式与扩展名不符，或超过 60 KiB。', 'Empty, unsupported, mismatched or oversized file.')
    if (state.files.some((f) => f.digest === meta.digest))
      return fail('该文件已经归档，改名后仍不能重复上传。', 'This content is already on file, regardless of name.')
    if (state.files.reduce((n, f) => n + f.size, meta.size) > BOOK_LIMIT)
      return fail('账簿附件累计上限为 1 MiB。', 'This book has a 1 MiB file limit.')
    const prior = latestFile(state, op.business, op.kind)
    if (prior?.id !== op.prior)
      return fail(
        '相同业务编号有其他扫描件，请明确选择追加版本。',
        'This reference already exists. Review before adding another version.'
      )
    if (prior && (prior.kind !== op.kind || prior.amount !== op.amount))
      return fail('同一单据的新版本须保持类别和金额一致。', 'Versions must preserve document type and amount.')
    const id = 'DOC-' + (state.files.length + 1)
    state.files.push({
      ...meta,
      ...stamp,
      id,
      period: period.id,
      kind: op.kind,
      business: prior?.business ?? op.business,
      fileName: op.fileName,
      amount: op.amount,
      data: op.data,
      version: (prior?.version ?? 0) + 1,
      downloads: []
    })
    return ok(id)
  }
  if (op.type === 'template') {
    const voucher = period.vouchers.find((v) => v.id === op.voucher)
    if (!voucher || voucher.revision !== op.revision || voucher.kind !== 'regular' || voucher.entries.length > 500)
      return stale()
    const error = validate(book, period, voucher, locale)
    if (error) return { ok: false, message: error }
    const prior = [...state.templates].reverse().find((t) => normalizeDocument(t.name) === normalizeDocument(op.name))
    if (prior?.id !== op.prior) return stale()
    const id = 'TPL-' + (state.templates.length + 1)
    state.templates.push({
      ...stamp,
      id,
      name: prior?.name ?? op.name,
      version: (prior?.version ?? 0) + 1,
      summary: voucher.summary,
      entries: voucher.entries.map(({ code, aux, flow, debit, credit, memo }) => ({
        code,
        aux,
        flow,
        debit,
        credit,
        memo
      }))
    })
    return ok(id)
  }
  if (op.type === 'numbering') {
    if (period.vouchers.some((v) => v.status === 'posted' || v.status === 'approved' || v.status === 'pending'))
      return fail('已有送审或记账凭证，不能修改本期编号规则。', 'Cannot renumber a pending, approved or posted period.')
    if (String(op.first).length > op.width)
      return fail('起始号超过所选位数。', 'The starting number exceeds the width.')
    state.numbering = state.numbering.filter((r) => r.period !== period.id)
    state.numbering.push({ period: period.id, prefix: op.prefix, width: op.width, first: op.first })
    return ok(period.id)
  }
  if (op.type === 'bankDraft') {
    const result = addBankDrafts(book, period, op, locale, actor, attach, state.runs)
    return result.ok ? ok(result.detail) : result
  }
  if (op.type === 'release') {
    const run = state.runs.find((r) => r.period === period.id && r.id === op.batch && !r.cancelled)
    if (!run || (op.voucher && run.mode !== 'single')) return stale()
    const items = run.items.filter((i) => !i.cancelled && (!op.voucher || i.voucher === op.voucher))
    if (!items.length) return stale()
    const ids = new Set(items.map((i) => i.voucher))
    if (
      [...ids].some(
        (id) =>
          !period.vouchers.some((v) => v.id === id && (v.status === 'draft' || v.status === 'returned')) ||
          period.cashRecords?.some((r) => r.voucherId === id) ||
          state.allocations.some((a) => a.voucher === id && !a.released)
      )
    )
      return fail(
        '请先解除原件或日记账关联。仅草稿或已退回凭证可撤销，拆分和合并须整批撤销。',
        'Unlink documents and cash entries first. Withdraw only draft or returned vouchers. Splits and merges require the entire batch.'
      )
    period.vouchers = period.vouchers.filter((v) => !ids.has(v.id))
    for (const item of items) item.cancelled = true
    run.cancelled = run.items.every((i) => i.cancelled)
    return ok(op.voucher ? run.id + ' · ' + op.voucher : run.id)
  }
  const file = state.files.find((f) => f.id === op.file && f.period === period.id)
  if (!file) return stale()
  if (op.type === 'download' || op.type === 'review') {
    if (inspectDocument(file.fileName, file.data)?.digest !== file.digest)
      return fail('原件摘要校验失败。', 'File digest mismatch.')
    if (op.type === 'download') file.downloads.push(stamp)
    else {
      if (file.review) return stale()
      const candidates = similarFiles(state, file).map((f) => f.id)
      const checked = new Set(op.checkedAgainst)
      if (
        op.approved &&
        (checked.size !== candidates.length ||
          candidates.some((id) => !checked.has(id)) ||
          checked.size !== (op.checkedAgainst?.length ?? 0))
      )
        return fail(
          '请逐一核对疑似重复的单据后再确认独立业务。',
          'Check all possible duplicates and confirm a distinct transaction.'
        )
      if (!op.approved && checked.size) return stale()
      file.review = {
        ...stamp,
        approved: op.approved,
        reason: op.reason,
        ...(checked.size ? { checkedAgainst: candidates } : {})
      }
    }
    return ok(file.id)
  }
  const target = period.vouchers.find((v) => v.id === op.voucher)
  if (!target || target.kind === 'closing') return stale()
  const allocation = state.allocations.find((a) => a.file === file.id && a.voucher === target.id && !a.released)
  if (op.type === 'unassign') {
    if (!allocation || !['draft', 'returned'].includes(target.status))
      return fail('仅草稿或已退回凭证可解除原件关联。', 'Only draft and returned vouchers allow unlinking.')
    allocation.released = stamp
  } else {
    const invoice = invoiceReservation(book, file)
    if (invoice && (invoice.voucherId !== target.id || invoice.amount !== file.amount))
      return fail(
        '同票号已由子账关联凭证。请核对票面金额，仅可分配给该凭证。',
        'This invoice is linked in the subledger. Verify the invoice total and allocate only to that voucher.'
      )
    if (
      !file.review?.approved ||
      allocation ||
      latestFile(state, file.business, file.kind) !== file ||
      inspectDocument(file.fileName, file.data)?.digest !== file.digest
    )
      return fail(
        '请选择已核验的最新版本，不可重复分配。',
        'Choose the latest verified version and a new voucher link.'
      )
    if (op.amount > allocationLimit(state, file, target) || (file.amount > 0 && !op.amount))
      return fail(
        '分配金额须大于零且不超过凭证金额和单据剩余额度。',
        'Amount must be positive and within voucher and document balances.'
      )
    state.allocations.push({ ...stamp, file: file.id, voucher: target.id, amount: op.amount })
  }
  return ok(file.id + ' · ' + target.id)
}

export function documentsGuard(book: Book, period: Period, cmd: Command, locale: Locale): string | undefined {
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  if (cmd.type === 'cashGenerate' && usedByBank(book, period, cmd.recordIds))
    return t(
      '单据号、科目、日期和收支金额与已制证或勾对的银行流水一致，请核对并关联已有凭证。',
      'The document reference, cash account, date and amount match a claimed bank movement. Check and link the existing voucher.'
    )
  const bound = () =>
    t(
      '银行日期、交易依据、收支和手续费须符合制证回执。请核对来源，必要时在原件页撤销草稿后重制。',
      'Bank date, evidence, amounts and fees must match the source receipt. Review the source or withdraw and regenerate the draft.'
    )
  if (cmd.type === 'submit' || cmd.type === 'approve' || cmd.type === 'post') {
    const selected = new Set(cmd.ids)
    const rows = period.vouchers.filter((v) => v.bankOrigins && selected.has(v.id))
    if (rows.length) {
      const verify = bankVerifier(book, period)
      if (rows.some((v) => !verify(v))) return bound()
    }
  }
  if (cmd.type === 'save' && cmd.id) {
    const prior = period.vouchers.find((v) => v.id === cmd.id)
    if (prior?.bankOrigins && !bankVerifier(book, period)(prior, cmd.draft)) return bound()
  }
  const state = book.documents
  if (!state) return
  if (cmd.type === 'save' && cmd.id) {
    const businesses = new Map(
      state.files.map((f) => [f.id, f.kind === 'invoice' ? refKey(f.business) : normalizeDocument(f.business)])
    )
    const totals = new Map<string, number>()
    const cap = sumDebit(cmd.draft.entries)
    for (const link of state.allocations) {
      if (link.released || link.voucher !== cmd.id) continue
      const business = businesses.get(link.file) ?? link.file
      const next = (totals.get(business) ?? 0) + link.amount
      if (next > cap) return t('请先解除超过新金额的原件分配。', 'Unlink excess document allocations first.')
      totals.set(business, next)
    }
  }
  if (cmd.type === 'discard' || cmd.type === 'cashUnlink') {
    const cash = cmd.type === 'cashUnlink' ? period.cashRecords?.find((r) => r.id === cmd.id) : undefined
    const id = cmd.type === 'discard' ? cmd.id : cash && willDiscardOnUnlink(period, cash) ? cash.voucherId : undefined
    if (id && state.allocations.some((a) => a.voucher === id && !a.released))
      return t('请先解除原件分配。', 'Unlink supporting documents first.')
    if (id && period.vouchers.some((v) => v.id === id && v.bankOrigins))
      return t(
        '请在原件页的流水制证回执中撤销，合并和拆分须整批撤销。',
        'Withdraw in Documents under bank draft receipts. Splits and merges require the entire batch.'
      )
  }
  if (cmd.type === 'post') {
    for (const run of state.runs) {
      if (run.cancelled || run.period !== period.id || run.mode !== 'split') continue
      if (run.items.some((i) => cmd.ids.includes(i.voucher)) && run.items.some((i) => !cmd.ids.includes(i.voucher)))
        return t('同笔流水的拆分凭证须同时记账。', 'Post all vouchers from a split movement together.')
    }
  }
  return undefined
}
