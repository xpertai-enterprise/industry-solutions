import { totalsFit } from './amount.js'
import { validEntries } from './ledger.js'
import { isSoloBook, type Book, type Command, type Entry, type Locale } from './types.js'

function normalized(line: Entry): Entry {
  return { ...line, aux: line.aux?.trim() || undefined }
}

// The reviewer echoes the displayed draft. The ledger keeps only the preparer's values.
export function sameOpening(saved: readonly Entry[], submitted: readonly Entry[]): boolean {
  return (
    saved.length === submitted.length &&
    saved.every((entry, i) => {
      const other = normalized(submitted[i])
      return (
        entry.code === other.code &&
        entry.aux === other.aux &&
        entry.debit === other.debit &&
        entry.credit === other.credit &&
        (entry.memo ?? '') === (other.memo ?? '') &&
        entry.flow === other.flow
      )
    })
  )
}

export function applyOpening(
  book: Book,
  command: Extract<Command, { type: 'opening' }>,
  actor: string,
  locale: Locale
) {
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  if (!command.activate) {
    if (command.entries.some((e) => !book.accounts.some((a) => a.code === e.code)))
      return t('期初科目无效', 'Invalid opening account')
    if (!totalsFit([command.entries])) return t('期初金额超出精确范围', 'Opening totals exceed the exact amount range')
    book.opening = command.entries.map(normalized)
    book.openingPreparedBy = actor
    return ''
  }
  if (!book.openingPreparedBy || !sameOpening(book.opening, command.entries))
    return t('请先暂存当前期初，再核对已保存的版本', 'Save the opening draft and review the saved version first')
  if (!isSoloBook(book) && book.openingPreparedBy === actor)
    return t('期初录入与复核人员必须分离', 'Opening preparer and reviewer must be different people')
  const error = validEntries(book, book.opening, locale, true)
  if (error) return error
  const keys = book.opening.map((e) => JSON.stringify([e.code, e.aux]))
  if (new Set(keys).size !== keys.length)
    return t('请合并相同科目与辅助项的余额', 'Combine lines with identical account and dimension')
  book.openingReviewedBy = actor
  book.active = true
  return ''
}
