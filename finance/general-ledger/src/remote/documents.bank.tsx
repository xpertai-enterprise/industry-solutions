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
          {t('未核对且未制证的流水，按人民币制证', 'Unmatched movements · amounts in CNY')} · {sources.length}
        </div>
        <Button variant="outline" size="sm" onClick={() => p.go('banking')}>
          {t('管理银行流水', 'Bank feeds')}
        </Button>
      </div>
      {writable && sources.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Choice
              label={t('制证方式', 'Draft method')}
              value={mode}
              options={[
                ['single', t('逐笔制证', 'One per movement')],
                ['merge', t('合并制证', 'Merge movements')],
                ['split', t('拆分制证', 'Split a movement')]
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
                ? t('选择一笔，再填写各张的净收支。', 'Allocate one movement across multiple vouchers.')
                : mode === 'merge'
                  ? t(
                      '同账户、同方向合并，取最晚交易日期。',
                      'One account and direction. Uses the last transaction date.'
                    )
                  : t('每批限同一账户，最多 100 笔。', 'One account per batch, up to 100 movements.')}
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
                    '收款按净额加手续费核销，付款按实际支出减手续费核销，手续费记入 5603。',
                    'Receipt settlement adds fees to net cash. Payment settlement subtracts fees. Fees debit 5603.'
                  )}
                </span>
                {mode === 'split' && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={rows.length >= 100}
                    onClick={() => set([...rows, { ...rows[0], amount: '', fee: '' }])}
                  >
                    {t('增加分配', 'Add split')}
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
                          {t('移除', 'Remove')}
                        </Button>
                      )}
                    </div>
                    <div className="doc-draft-row">
                      <Label className="fn-label">
                        {t('净收支（元）', 'Net (CNY)')}
                        <Input
                          aria-label={t('净收支', 'Net') + num}
                          inputMode="decimal"
                          disabled={mode !== 'split'}
                          value={r.amount}
                          onChange={(e) => update(i, { amount: e.target.value })}
                        />
                      </Label>
                      <Label className="fn-label">
                        {t('手续费（元）', 'Fee (CNY)')}
                        <Input
                          aria-label={t('手续费', 'Fee') + num}
                          inputMode="decimal"
                          placeholder="0.00"
                          value={r.fee}
                          onChange={(e) => update(i, { fee: e.target.value })}
                        />
                      </Label>
                      <div className="fn-label">
                        {t('对方科目', 'Counter account')}
                        <AccountPicker
                          label={t('对方科目', 'Counter account') + num}
                          value={r.counter}
                          options={accounts}
                          prompt={t('选择科目', 'Choose account')}
                          change={(code) => update(i, { counter: code, aux: '' })}
                          empty={t('暂无科目', 'No account')}
                        />
                      </div>
                      <div className="fn-label">
                        {t('现金流项目', 'Cash flow')}
                        <Choice
                          className="w-full"
                          value={r.flow}
                          label={t('现金流项目', 'Cash flow') + num}
                          options={options(item.amount > 0).map((f) => [f, t(...flowNames[f])])}
                          change={(s) => {
                            const flow = options(item.amount > 0).find((a) => a === s)
                            if (flow) update(i, { flow })
                          }}
                        />
                      </div>
                      {counter?.aux && (
                        <Label className="fn-label">
                          {t('辅助核算', 'Dimension')}
                          <Input
                            aria-label={t('辅助核算', 'Dimension') + num}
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
                    ? t('核对净收支和手续费金额。', 'Check amount and fee.')
                    : result && !result.ok
                      ? result.message
                      : ''}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => set([])}>
                  {t('清空选择', 'Clear selection')}
                </Button>
                <Button size="sm" disabled={!plans.length} onClick={submit}>
                  {t('生成流水草稿', 'Create bank drafts')} ({plans.length})
                </Button>
              </div>
            </>
          )}
        </>
      )}
      <div className="flex items-center justify-between gap-2 border-t pt-3">
        <b>{t('逐笔制证回执', 'Voucher receipts')}</b>
        <Button size="sm" variant="link" onClick={() => p.go('journal')}>
          {t('前往凭证序时簿', 'Journal')}
        </Button>
      </div>
      {!history.length && (
        <p className="text-xs text-muted-foreground">
          {t('暂无制证回执。请先导入银行流水。', 'No receipts yet. Import bank transactions first.')}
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
                <Badge variant="secondary">{t('已撤销', 'Withdrawn')}</Badge>
              ) : (
                writable &&
                vouchers.every(
                  (v, i) => run.items[i].cancelled || (v && (v.status === 'draft' || v.status === 'returned'))
                ) && (
                  <Button variant="outline" size="xs" onClick={() => ask({ batch: run.id })}>
                    {t('撤销批次', 'Withdraw batch')}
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
                    {item.fee > 0 && ' · ' + t('手续费 ', 'Fee ') + money(item.fee)}
                  </span>
                  {v && (
                    <Button variant="link" size="xs" className="ml-auto px-0" onClick={() => p.go('journal', v.id)}>
                      {voucherLabel(v, period.id, voucherText[locale])} · {voucherText[locale][v.status]}
                    </Button>
                  )}
                  {!run.cancelled && item.cancelled && <Badge variant="secondary">{t('已撤销', 'Withdrawn')}</Badge>}
                  {writable &&
                    run.mode === 'single' &&
                    run.items.length > 1 &&
                    !item.cancelled &&
                    v &&
                    (v.status === 'draft' || v.status === 'returned') && (
                      <Button variant="outline" size="xs" onClick={() => ask({ batch: run.id, voucher: v.id })}>
                        {t('撤销本笔', 'Withdraw draft')}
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
          heading={target ? t('撤销本笔草稿？', 'Withdraw this draft?') : t('撤销整批草稿？', 'Withdraw all drafts?')}
          approve={target ? t('确认撤销本笔', 'Withdraw draft') : t('确认撤销批次', 'Withdraw batch')}
          close={() => ask(undefined)}
          action={() => p.run({ type: 'documents', op: { type: 'release', ...confirm } })}
        >
          {batch.id} ·{' '}
          {target
            ? [
                target.source,
                money(target.amount),
                t(
                  '仅撤销本笔草稿及后续编辑，保留流水、回执和其他凭证。',
                  'Withdraw this draft and its edits only. Keep the movement, receipts and other vouchers.'
                )
              ].join(' · ')
            : t(
                '撤销本批次草稿及后续编辑，保留交易流水和回执。',
                'Remove all drafts in this batch, including edits. Movements and receipts remain on file.'
              )}
        </Confirm>
      )}
    </div>
  )
}
