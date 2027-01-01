import { remoteText } from './remote.locale'
import { useState } from 'react'
import { Badge, Button, Checkbox, Input, Label } from '@xpert-ai/shadcn-ui'
import { bankingDraftSources } from '../domain/banking.js'
import { mergedDraft, planVouchers, type BankDraft } from '../domain/documents-bank.js'
import { decimal, flowNames, money, parseAmount, manualAccount } from '../domain/ledger.js'
import { Confirm, tr } from './shared'
import { Choice, Preview, AccountPicker } from './vouchers.ui'
import { voucherText } from './vouchers.locale'
import { voucherLabel } from './vouchers.model'
import type { FinanceProps } from './view-types'

type Source = ReturnType<typeof bankingDraftSources>[number]
type Line = BankDraft['rows'][number]
type FormLine = Omit<Line, 'amount' | 'fee'> & { amount: string; fee: string }
const options = (positive: boolean): Line['flow'][] =>
  positive ? ['sales', 'otherIn', 'investIn', 'financeIn'] : ['vendor', 'staff', 'otherOut', 'investOut', 'financeOut']
const initial = (r: Source, fen = Math.abs(r.amount)): FormLine => ({
  id: r.id,
  amount: decimal(fen),
  counter: r.kind === 'fee' ? '5603' : r.amount > 0 ? '1122' : '2202',
  flow: r.kind === 'fee' ? 'otherOut' : r.amount > 0 ? 'sales' : 'vendor',
  fee: ''
})
export function BankDrafts({ p, writable }: { p: FinanceProps; writable: boolean }) {
  const { book, period, locale } = p,
    t = tr(locale)
  const sources = bankingDraftSources(book, period)
  const [mode, select] = useState<BankDraft['mode']>('single')
  const [rows, set] = useState<FormLine[]>([])
  const [confirm, ask] = useState<{ batch: string; voucher?: string }>()
  const accounts = book.accounts.filter((a) => !a.cash && manualAccount(a))
  const history = (book.documents?.runs ?? []).filter((r) => r.period === period.id).reverse()
  const byId = new Map(sources.map((r) => [r.id, r]))
  const update = (index: number, change: Partial<FormLine>) =>
    set(rows.map((row, i) => (i === index ? { ...row, ...change } : row)))
  const pick = (source: Source, checked: boolean) => {
    if (!checked) return set(rows.filter((r) => r.id !== source.id))
    if (mode === 'split') {
      const half = Math.floor(Math.abs(source.amount) / 2)
      set([initial(source, half), initial(source, Math.abs(source.amount) - half)])
    } else set([...rows, initial(source)])
  }
  const op: BankDraft = {
    type: 'bankDraft',
    mode,
    rows: rows.map((r) => ({
      ...r,
      aux: r.aux?.trim() || undefined,
      amount: parseAmount(r.amount) ?? 0,
      fee: parseAmount(r.fee) ?? -1
    }))
  }
  const bad = op.rows.some((r) => !r.amount || r.fee < 0)
  const result = bad || !rows.length ? null : planVouchers(book, period, op, locale)
  const plans = result?.ok ? result.plans.map((group) => mergedDraft(group, locale)) : []
  const batch = history.find((r) => r.id === confirm?.batch)
  const target = confirm?.voucher && batch?.items.find((i) => i.voucher === confirm.voucher)
  const submit = async () => {
    if (!plans.length || !(await p.run({ type: 'documents', op }))) return
    set([])
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
        <div>
          {t(...remoteText.documents.bank.unmatchedMovementsAmountsInCny)} · {sources.length}
        </div>
        <Button variant="outline" size="sm" onClick={() => p.go('banking')}>
          {t(...remoteText.documents.bank.bankFeeds)}
        </Button>
      </div>
      {writable && sources.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Choice
              label={t(...remoteText.documents.bank.draftMethod)}
              value={mode}
              options={[
                ['single', t(...remoteText.documents.bank.onePerMovement)],
                ['merge', t(...remoteText.documents.bank.mergeMovements)],
                ['split', t(...remoteText.documents.bank.splitAMovement)]
              ]}
              change={(v) => {
                if (v === 'single' || v === 'merge' || v === 'split') {
                  select(v)
                  set([])
                }
              }}
            />
            <span className="text-xs text-muted-foreground">
              {mode === 'split'
                ? t(...remoteText.documents.bank.allocateOneMovementAcrossMultipleVouchers)
                : mode === 'merge'
                  ? t(
                      ...remoteText.documents.bank.oneAccountAndDirectionUsesTheLastTransactionDate
                    )
                  : t(...remoteText.documents.bank.oneAccountPerBatchUpTo100Movements)}
            </span>
          </div>
          <div className="max-h-56 divide-y overflow-auto rounded-lg border">
            {sources.map((source) => {
              const checked = rows.some((r) => r.id === source.id)
              return (
                <Label key={source.id} className="flex min-w-0 items-center gap-3 p-3 text-[13px]">
                  <Checkbox
                    aria-label={source.transaction}
                    checked={checked}
                    disabled={
                      !checked &&
                      mode !== 'split' &&
                      !!rows.length &&
                      (rows.length >= 100 || byId.get(rows[0].id)?.accountId !== source.accountId)
                    }
                    onCheckedChange={(v) => pick(source, v === true)}
                  />
                  <span className="min-w-0 flex-1 break-words">
                    {source.summary} · {source.transaction}
                    <small className="block text-muted-foreground">
                      {source.date} · {source.code} · {source.accountId}{' '}
                      {source.fx && [source.currency, decimal(source.original), '×', source.fx.rate].join(' ')}
                    </small>
                  </span>
                  <span className="tabular-nums">{money(source.amount)}</span>
                </Label>
              )
            })}
          </div>
          {!!rows.length && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs leading-5 text-muted-foreground">
                  {t(
                    ...remoteText.documents.bank.receiptSettlementAddsFeesToNetCashPaymentSettlementSubtractsFeesFeesDebit5603
                  )}
                </span>
                {mode === 'split' && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={rows.length >= 100}
                    onClick={() => set([...rows, { ...rows[0], amount: '', fee: '' }])}
                  >
                    {t(...remoteText.documents.bank.addSplit)}
                  </Button>
                )}
              </div>
              {rows.map((r, i) => {
                const item = byId.get(r.id),
                  counter = accounts.find((a) => a.code === r.counter)
                if (!item) return null
                const num = ' ' + (i + 1)
                return (
                  <div key={r.id + i} className="space-y-2 rounded-lg border bg-muted/20 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-medium">
                      <span>
                        {i + 1} · {item.transaction} · {item.date}
                      </span>
                      {mode === 'split' && rows.length > 2 && (
                        <Button size="xs" variant="ghost" onClick={() => set(rows.filter((_, idx) => i !== idx))}>
                          {t(...remoteText.documents.bank.remove)}
                        </Button>
                      )}
                    </div>
                    <div className="doc-draft-row">
                      <Label className="fn-label">
                        {t(...remoteText.documents.bank.netCny)}
                        <Input
                          aria-label={t(...remoteText.documents.bank.net) + num}
                          inputMode="decimal"
                          disabled={mode !== 'split'}
                          value={r.amount}
                          onChange={(e) => update(i, { amount: e.target.value })}
                        />
                      </Label>
                      <Label className="fn-label">
                        {t(...remoteText.documents.bank.feeCny)}
                        <Input
                          aria-label={t(...remoteText.banking.fee) + num}
                          inputMode="decimal"
                          placeholder="0.00"
                          value={r.fee}
                          onChange={(e) => update(i, { fee: e.target.value })}
                        />
                      </Label>
                      <div className="fn-label">
                        {t(...remoteText.cashbook.forms.counterAccount)}
                        <AccountPicker
                          label={t(...remoteText.cashbook.forms.counterAccount) + num}
                          value={r.counter}
                          options={accounts}
                          prompt={t(...remoteText.cashbook.forms.chooseAccount)}
                          change={(code) => update(i, { counter: code, aux: '' })}
                          empty={t(...remoteText.documents.bank.noAccount)}
                        />
                      </div>
                      <div className="fn-label">
                        {t(...remoteText.documents.bank.cashFlow)}
                        <Choice
                          className="w-full"
                          value={r.flow}
                          label={t(...remoteText.documents.bank.cashFlow) + num}
                          options={options(item.amount > 0).map((f) => [f, t(...flowNames[f])])}
                          change={(s) => {
                            const flow = options(item.amount > 0).find((a) => a === s)
                            if (flow) update(i, { flow })
                          }}
                        />
                      </div>
                      {counter?.aux && (
                        <Label className="fn-label">
                          {t(...remoteText.books.auxiliaryDimension)}
                          <Input
                            aria-label={t(...remoteText.books.auxiliaryDimension) + num}
                            maxLength={240}
                            value={r.aux ?? ''}
                            onChange={(e) => update(i, { aux: e.target.value })}
                          />
                        </Label>
                      )}
                    </div>
                  </div>
                )
              })}
              {plans.length ? (
                <div className="max-h-52 divide-y overflow-auto rounded-lg bg-muted/50 px-3">
                  {plans.map((draft, i) => (
                    <div key={i} className="space-y-1 py-2">
                      <b className="text-xs">
                        {i + 1} · {draft.date} · {draft.summary}
                      </b>
                      <Preview context={p} entries={draft.entries} />
                    </div>
                  ))}
                </div>
              ) : (
                <p role="status" className="text-sm text-destructive">
                  {bad
                    ? t(...remoteText.documents.bank.checkAmountAndFee)
                    : result && !result.ok
                      ? result.message
                      : ''}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => set([])}>
                  {t(...remoteText.documents.bank.clearSelection)}
                </Button>
                <Button size="sm" disabled={!plans.length} onClick={submit}>
                  {t(...remoteText.documents.bank.createBankDrafts)} ({plans.length})
                </Button>
              </div>
            </>
          )}
        </>
      )}
      <div className="flex items-center justify-between gap-2 border-t pt-3">
        <b>{t(...remoteText.documents.bank.voucherReceipts)}</b>
        <Button size="sm" variant="link" onClick={() => p.go('journal')}>
          {t(...remoteText.documents.bank.journal)}
        </Button>
      </div>
      {!history.length && (
        <p className="text-xs text-muted-foreground">
          {t(...remoteText.documents.bank.noReceiptsYetImportBankTransactionsFirst)}
        </p>
      )}
      {history.map((run) => {
        const vouchers = run.items.map((item) => period.vouchers.find((v) => v.id === item.voucher))
        return (
          <section key={run.id} className="rounded-lg border px-3">
            <div className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
              <strong>
                {run.id} · {run.actor}
              </strong>
              {run.cancelled ? (
                <Badge variant="secondary">{t(...remoteText.documents.bank.withdrawn)}</Badge>
              ) : (
                writable &&
                vouchers.every(
                  (v, i) => run.items[i].cancelled || (v && (v.status === 'draft' || v.status === 'returned'))
                ) && (
                  <Button variant="outline" size="xs" onClick={() => ask({ batch: run.id })}>
                    {t(...remoteText.documents.bank.withdrawBatch)}
                  </Button>
                )
              )}
            </div>
            {run.items.map((item, i) => {
              const v = vouchers[i]
              return (
                <div key={i} className="flex flex-wrap items-center gap-3 border-t py-2 text-[13px]">
                  <span>{item.source}</span>
                  <span className="tabular-nums">
                    {money(item.amount)}
                    {item.fee > 0 && ' · ' + t(...remoteText.documents.bank.feePrefix) + money(item.fee)}
                  </span>
                  {v && (
                    <Button variant="link" size="xs" className="ml-auto px-0" onClick={() => p.go('journal', v.id)}>
                      {voucherLabel(v, period.id, voucherText[locale])} · {voucherText[locale][v.status]}
                    </Button>
                  )}
                  {!run.cancelled && item.cancelled && <Badge variant="secondary">{t(...remoteText.documents.bank.withdrawn)}</Badge>}
                  {writable &&
                    run.mode === 'single' &&
                    run.items.length > 1 &&
                    !item.cancelled &&
                    v &&
                    (v.status === 'draft' || v.status === 'returned') && (
                      <Button variant="outline" size="xs" onClick={() => ask({ batch: run.id, voucher: v.id })}>
                        {t(...remoteText.documents.bank.withdrawDraft)}
                      </Button>
                    )}
                </div>
              )
            })}
          </section>
        )
      })}
      {batch && confirm && (
        <Confirm
          locale={locale}
          heading={target ? t(...remoteText.documents.bank.withdrawThisDraft) : t(...remoteText.documents.bank.withdrawAllDrafts)}
          approve={target ? t(...remoteText.documents.bank.confirmWithdrawDraft) : t(...remoteText.documents.bank.confirmWithdrawBatch)}
          close={() => ask(undefined)}
          action={() => p.run({ type: 'documents', op: { type: 'release', ...confirm } })}
        >
          {batch.id} ·{' '}
          {target
            ? [
                target.source,
                money(target.amount),
                t(
                  ...remoteText.documents.bank.withdrawThisDraftAndItsEditsOnlyKeepTheMovementReceiptsAndOtherVouchers
                )
              ].join(' · ')
            : t(
                ...remoteText.documents.bank.removeAllDraftsInThisBatchIncludingEditsMovementsAndReceiptsRemainOnFile
              )}
        </Confirm>
      )}
    </div>
  )
}
