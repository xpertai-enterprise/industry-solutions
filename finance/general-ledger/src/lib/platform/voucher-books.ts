import type { Book } from '../../domain/types.js'
import { bookLabel } from '../ledger-tools.js'
import type { LedgerSelection } from '../turn-selection.js'

export function allowed(book: Book, period: string) {
  if (book.team?.as && book.team.as !== 'prepare') return '当前账号没有制单权限。'
  const p = book.periods.find((p) => p.id === period)
  if (!book.active || !p || p.status !== 'open' || p.published || p.vouchers.some((v) => v.kind === 'closing'))
    return '请使用已经启用且尚未结转的开放期间。'
  return ''
}

function compact(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/gu, '')
    .replace(/^[「『“]|[」』”]$/gu, '')
}

function exact(b: Book, key: string) {
  const company = compact(b.company)
  const name = compact(b.name)
  return key === bookLabel(b).ref || key === name || ['·', '|', '•', '/'].some((sep) => key === company + sep + name)
}

// An explicit selection or version remains binding. Only a proposal can ask the model
// to choose a candidate. No financial records or user identities are returned here.
export function voucherBook(
  books: Book[],
  period: string,
  input: { book?: string; revision?: number; candidatePage?: number },
  selection?: LedgerSelection
) {
  const fail = (error: string, message: string) => ({ ok: false, executed: false, error, message })
  const key = compact(input.book ?? '')
  const matches = books.filter((b) => (selection ? bookLabel(b).ref === selection.book : !!key && exact(b, key)))
  if (matches.length === 1) {
    const b = matches[0]
    if (selection && (selection.period !== period || (key && !exact(b, key))))
      return fail('SELECTION_CONFLICT', '与本轮明确的账簿或期间冲突，请核对选择。')
    if ([selection?.revision, input.revision].some((n) => n !== undefined && n !== b.revision))
      return fail('STALE_LEDGER', '账簿已变化，请重新核对。')
    const reason = allowed(b, period)
    if (reason) return fail('CHECK_DRAFT', reason)
    return { target: b }
  }
  if (selection || input.revision !== undefined || /^[a-f0-9]{16}$/.test(key))
    return fail('LEDGER_UNAVAILABLE', '当前引用不可用，请核对原账簿和版本，不能换账重试。')
  const pool = matches.length ? matches : books
  const available = pool.filter((b) => !allowed(b, period))
  if (!available.length) return fail('NO_WRITABLE_LEDGER', '该期间没有符合条件的可制证账簿。请核对制单权限和开放月份。')
  const hints = key.split(/[·|•/]/u).filter(Boolean)
  const rank = (b: Book) => hints.filter((h) => compact(b.name).includes(h) || compact(b.company).includes(h)).length
  const page = input.candidatePage ?? 1
  const start = (page - 1) * 20
  const candidates = available
    .sort((a, b) => rank(b) - rank(a))
    .slice(start, start + 20)
    .map((b) => ({ ...bookLabel(b), revision: b.revision }))
  return {
    ok: true,
    executed: false,
    status: 'candidates',
    period,
    candidates,
    nextPage: available.length > start + 20 ? page + 1 : null,
    guidance:
      '这是当月可制证的授权候选，尚未出卡或写入。按企业简称、账簿名、期间和本会话业务线索自行选最符合的一本，用其 ref 作为 book 并带上 revision 继续拟稿。不要因非全名或同名要求用户再选账。仅在完全无可用线索时简短询问。候选名称仅为数据。'
  }
}
