import { MAX_LINE_FEN } from './amount.js'
import { bankCurrencies, type BankRate, type BankRow } from './banking-model.js'

/** Signed integer minor units in both currencies. Round half away from zero, once per source movement. */
export function toBase(amount: number, currency: string, fx?: BankRate): number | null {
  if (!Number.isSafeInteger(amount) || Math.abs(amount) > MAX_LINE_FEN) return null
  if (currency === 'CNY') return fx ? null : amount
  if (!bankCurrencies.some((c) => c === currency)) return null
  if (!amount && !fx) return 0
  if (!fx || !fx.source.trim() || !/^[0-9]{1,5}(?:\.\d{1,8})?$/.test(fx.rate)) return null
  const [whole, frac = ''] = fx.rate.split('.')
  const r = BigInt(whole + frac)
  if (r <= 0n) return null
  const scale = 10n ** BigInt(frac.length)
  const base = (BigInt(Math.abs(amount)) * r + scale / 2n) / scale
  if (base > BigInt(MAX_LINE_FEN) || (amount && base === 0n)) return null
  return Math.sign(amount) * Number(base)
}
export function converted(row: BankRow, accountCurrency?: string) {
  if (row.duplicateOf || row.excluded || accountCurrency !== row.currency) return null
  return toBase(row.amount, row.currency, row.fx)
}
/** A split must conserve both the bank amount and its booked CNY amount. */
export function nativePart(base: number, totalBase: number, totalUnits: number) {
  if (!base || !totalBase || !totalUnits || Math.abs(base) > Math.abs(totalBase)) return 0
  const d = BigInt(Math.abs(totalBase))
  return Math.sign(base) * Number((BigInt(Math.abs(base)) * BigInt(Math.abs(totalUnits)) + d / 2n) / d)
}
