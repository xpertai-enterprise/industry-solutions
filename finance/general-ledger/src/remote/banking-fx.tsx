import { useState } from 'react'
import { Input } from '@xpert-ai/shadcn-ui'
import { decimal, money } from '../domain/ledger.js'
import { toBase } from '../domain/banking-fx.js'
import type { BankRate } from '../domain/banking.js'
import { tr } from './shared'
import type { FinanceProps } from './view-types'
export function nativeMoney(currency: string, n: number) {
  return currency === 'CNY' ? money(n) : currency + ' ' + decimal(n)
}
export function useQuote(p: FinanceProps, currency: string, amount: number | null, initial?: BankRate) {
  const t = tr(p.locale)
  const [rate, setRate] = useState(initial?.rate ?? ''),
    [source, setSource] = useState(initial?.source ?? '')
  const fx = currency === 'CNY' || amount === 0 ? undefined : { rate: rate.trim(), source: source.trim() }
  const base = amount === null ? null : toBase(amount, currency, fx)
  const fields = fx && (
    <>
      <label className="fn-label">
        {t('每单位折人民币', 'CNY per unit')}
        <Input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" placeholder="7.20000000" />
      </label>
      <label className="fn-label">
        {t('汇率来源', 'Rate source')}
        <Input value={source} maxLength={120} onChange={(e) => setSource(e.target.value)} />
      </label>
      <span className="bn-hint">{base === null ? t('填入汇率与来源', 'Enter rate and source') : money(base)}</span>
    </>
  )
  return { fx, base, fields }
}
