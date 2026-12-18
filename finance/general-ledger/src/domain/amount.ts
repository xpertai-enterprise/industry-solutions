/** Value object for CNY. Always carry integer fen between boundaries. */
export class Cny {
  private constructor(readonly fen: number) {
    Object.freeze(this)
  }
  static of(fen: number) {
    if (!Number.isSafeInteger(fen)) throw new RangeError('CNY requires a safe integer count of fen')
    return new Cny(fen === 0 ? 0 : fen)
  }
  static parseEntry(text: string): Cny | null {
    const raw = text.normalize('NFKC').trim()
    if (!raw) return Cny.of(0)
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(raw)) return null
    const [unit, frac = ''] = raw.replaceAll(',', '').split('.')
    if (unit.length > 11) return null
    return Cny.of(Number(unit) * 100 + Number(frac.padEnd(2, '0')))
  }
  plus(other: Cny) {
    return Cny.of(this.fen + other.fen)
  }
  decimal(grouped = false) {
    const digits = Math.abs(this.fen).toString().padStart(3, '0')
    const units = digits.slice(0, -2)
    return (
      (this.fen < 0 ? '-' : '') +
      (grouped ? units.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : units) +
      '.' +
      digits.slice(-2)
    )
  }
}

export const MAX_LINE_FEN = 9_999_999_999_999

/** A valid line contains a positive amount on exactly one side. A zero opening has no lines. */
export function isOneSided(line: { debit: number; credit: number }) {
  return (
    [line.debit, line.credit].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= MAX_LINE_FEN) &&
    line.debit > 0 !== line.credit > 0
  )
}

/** Bound both gross totals independently. A small net difference can hide an unsafe sum. */
export function totalsFit(groups: Iterable<readonly { debit: number; credit: number }[]>) {
  let debit = 0,
    credit = 0
  for (const rows of groups)
    for (const r of rows) {
      debit += r.debit
      credit += r.credit
      if (!Number.isSafeInteger(debit) || !Number.isSafeInteger(credit)) return false
    }
  return true
}
