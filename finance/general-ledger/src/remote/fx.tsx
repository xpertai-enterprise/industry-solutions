import { useState } from 'react'
import { Button } from '@xpert-ai/shadcn-ui'
import { Choose, Partner, tr, Confirm } from './shared'
import { Field, Grid, Stats } from './operations-ui'
import type { FinanceProps } from './view-types'
import { carryingPart, equivalent, fxAt, openItems, type Item, type Revaluation } from '../domain/operations'
import { decimal, money, parseAmount } from '../domain/ledger'
import { monthEnd } from '../domain/book'

const currencies = ['USD', 'EUR', 'GBP', 'HKD'] as const
export function Fx(p: FinanceProps) {
  const { book, period, locale, run, go } = p
  const t = tr(locale),
    [item, choose] = useState(p.focus ?? ''),
    [currency, select] = useState<(typeof currencies)[number]>('USD'),
    [foreign, setAmount] = useState(''),
    [rate, price] = useState(''),
    [source, setSource] = useState(''),
    [ask, confirm] = useState(false)
  const [reason, explain] = useState(''),
    [withdraw, cancel] = useState(false)
  const rows = openItems(book, period).rows
  const lines = rows.filter(
    (x) => ['1122', '2202'].includes(x.code) && !x.receipt && !!x.remaining && (x.fx || x.amount === x.remaining)
  )
  const selected =
    lines.find((d) => d.id === item) ?? lines.find((d) => d.period === period.id && d.code === '1122') ?? lines[0]
  const history = fxAt(book, period)
  const revisions = history.records
  const prior = [...history.active, ...history.pending]
    .filter((x) => !x.payment && !x.reverses && x.item === selected?.id)
    .at(-1)
  const units = selected?.fx?.units ?? prior?.units ?? parseAmount(foreign) ?? 0
  const result = equivalent(units, rate)
  const base = selected?.remaining ?? 0
  const change = result === null ? 0 : (result - base) * (selected?.code === '2202' ? -1 : 1)
  const date = monthEnd(period.id)
  const writable = book.active && period.status === 'open' && !period.vouchers.some((v) => v.kind === 'closing')
  const enabled = writable && !selected?.locked && prior?.period !== period.id
  return (
    <div className="gl-work">
      <Partner role="reviewer" locale={locale}>
        {t(
          '我会核对原币余额与汇差。先确认原单与汇率依据，再用已记账的收付款结汇。仅汇差进入新凭证。',
          'I check units and translation differences. Match posted payments to the foreign item. Only exchange differences need new entries.'
        )}
      </Partner>
      <section className="gl-panel">
        <h2>
          {t('期末折算', 'Period-end translation')} · {date}
        </h2>
        {selected ? (
          <>
            <Choose
              label={t('往来项目', 'Open item')}
              value={selected.id}
              change={(v) => {
                choose(v)
                price('')
                setSource('')
                setAmount('')
              }}
              choices={lines.map((d) => [d.id, [d.party, d.code, d.label, money(d.remaining)].join(' · ')])}
            />
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="gl-field">
                {t('原币', 'Currency')}
                <Choose
                  label={t('原币', 'Currency')}
                  disabled={!!prior}
                  choices={currencies.map((k) => [k, k])}
                  value={prior?.currency ?? currency}
                  change={(v) => {
                    const c = currencies.find((x) => x === v)
                    if (c) {
                      select(c)
                      price('')
                    }
                  }}
                />
              </div>
              <Field
                label={t('原币金额', 'Foreign amount')}
                type="money"
                disabled={!!prior}
                value={prior ? decimal(units) : foreign}
                set={setAmount}
              />
              <Field label={t('期末汇率', 'Closing rate')} type="money" value={rate} set={price} hint="CNY / 1" />
              <Field label={t('汇率依据', 'Rate source')} value={source} set={setSource} />
            </div>
            <Stats
              data={[
                [t('账面本位币', 'Carrying value'), money(base)],
                [t('期末折算', 'Translated'), result ? money(result) : '—'],
                [t('汇兑收益 / 损失', 'FX gain / loss'), result ? money(change) : '—']
              ]}
            />
            <p>
              {t(
                '汇率最多八位小数，人民币按分四舍五入。调汇后按剩余原币折算。零差额只登记折算依据。',
                'Rates use up to eight decimals. Round to CNY cents. Revalue remaining units only. Zero differences record the rate without posting.'
              )}
            </p>
            <div className="gl-toolbar">
              <Button disabled={!enabled || !result || !source.trim()} onClick={() => confirm(true)}>
                {result && !change ? t('登记等值折算', 'Register conversion') : t('生成调汇草稿', 'Draft revaluation')}
              </Button>
              {prior?.period === period.id && <span className="gl-pill">{t('本期已处理', 'Already recorded')}</span>}
            </div>
            {prior?.period === period.id &&
              period.status === 'open' &&
              period.vouchers.some((v) => v.id === prior.voucherId && ['draft', 'returned'].includes(v.status)) && (
                <>
                  <Field label={t('撤销原因', 'Withdrawal reason')} value={reason} set={explain} />
                  <Button variant="outline" disabled={!reason.trim()} onClick={() => cancel(true)}>
                    {t('撤销调汇草稿', 'Withdraw FX draft')}
                  </Button>
                  {withdraw && (
                    <Confirm
                      locale={locale}
                      heading={t('撤销调汇并释放原单？', 'Withdraw revaluation?')}
                      approve={t('确认撤销', 'Confirm withdrawal')}
                      close={() => cancel(false)}
                      action={() => void run({ type: 'operations', op: { kind: 'withdrawFx', id: prior.id, reason } })}
                    >
                      {reason}
                    </Confirm>
                  )}
                </>
              )}
            {ask && (
              <Confirm
                locale={locale}
                heading={
                  change
                    ? t('确认折算并制证？', 'Create revaluation draft?')
                    : t('仅登记等值折算？', 'Record a zero-difference conversion?')
                }
                approve={t('确认生成', 'Confirm draft')}
                close={() => confirm(false)}
                action={() =>
                  void run({
                    type: 'operations',
                    op: {
                      kind: 'fx',
                      item: selected.id,
                      units,
                      currency: prior?.currency ?? currency,
                      rate,
                      source,
                      date
                    }
                  })
                }
              >
                {selected.party} · {source} · {money(base)} → {money(result ?? 0)}
              </Confirm>
            )}
          </>
        ) : (
          <p>{t('没有全额未清的应收或应付。', 'No fully open items.')}</p>
        )}
      </section>
      {selected?.fx && (
        <FxPayment key={selected.id + '-' + book.revision} p={p} selected={selected} rows={rows} writable={writable} />
      )}
      <section className="gl-panel">
        <h2>{t('调汇与结汇记录', 'Revaluation and settlement')}</h2>
        <Grid
          labels={[
            t('日期', 'Date'),
            t('处理', 'Action'),
            t('项目', 'Item'),
            t('原币', 'Units'),
            t('账面 / 实收付', 'Carrying / Payment'),
            t('汇率', 'Rate'),
            t('依据', 'Basis'),
            t('差额', 'Change'),
            t('凭证', 'Voucher'),
            t('更正', 'Correction')
          ]}
          rows={revisions.map((f) => [
            f.date,
            f.reverses ? t('冲销', 'Reversal') : f.payment ? t('结汇', 'Settlement') : t('调汇', 'Revaluation'),
            rows.find((x) => x.id === f.item)?.label ?? f.item,
            f.currency + ' ' + decimal(f.units),
            f.payment ? money(f.carrying ?? 0) + ' / ' + money(f.actual ?? 0) : money(f.base) + ' → ' + money(f.target),
            f.currency + ' ' + f.rate,
            f.source,
            money(f.adjustment),
            !f.voucherId ? (
              t('无差额', 'No difference')
            ) : (
              <Button size="sm" variant="link" onClick={() => go('journal', f.voucherId)}>
                {book.periods.find((p) => p.id === f.period)?.vouchers.find((v) => v.id === f.voucherId)?.number ??
                  t('未记账', 'Unposted')}
              </Button>
            ),
            history.cancelled.has(f.id) ? (
              t('已冲销', 'Reversed')
            ) : writable &&
              ((history.active.filter((r) => r.item === f.item).at(-1)?.id === f.id &&
                !history.pending.some((r) => r.item === f.item)) ||
                ((f.payment || f.reverses || f.item !== selected?.id) &&
                  period.vouchers.some((v) => v.id === f.voucherId && ['draft', 'returned'].includes(v.status)))) ? (
              <FxCorrection p={p} row={f} pending={history.pending.includes(f)} />
            ) : (
              '—'
            )
          ])}
          empty={t('尚未产生调汇', 'No revaluations')}
        />
      </section>
    </div>
  )
}

function FxPayment({
  p,
  selected,
  rows,
  writable
}: {
  p: FinanceProps
  selected: Item
  rows: Item[]
  writable: boolean
}) {
  const t = tr(p.locale)
  const fx = selected.fx!
  const [payment, pick] = useState(''),
    [amount, change] = useState(''),
    [rate, price] = useState(''),
    [source, note] = useState(''),
    [date, day] = useState(monthEnd(p.period.id)),
    [ask, confirm] = useState(false)
  const choices = rows.filter(
    (r) => r.receipt && !r.locked && r.remaining && r.party === selected.party && r.code === selected.code
  )
  const paid = choices.find((r) => r.id === payment) ?? choices[0]
  const units = parseAmount(amount) ?? 0
  const actual = equivalent(units, rate)
  const carrying = carryingPart(selected.remaining, fx.units, units)
  const difference = actual && carrying ? (actual - carrying) * (selected.code === '1122' ? 1 : -1) : null
  const previous = fxAt(p.book, p.period)
    .active.filter((r) => r.item === selected.id)
    .at(-1)
  const invalidDate =
    !!paid &&
    (!date.startsWith(p.period.id + '-') ||
      date < paid.date ||
      date < selected.date ||
      (!!previous && previous.date > date))
  return (
    <section className="gl-panel">
      <div className="gl-toolbar">
        <h2>{t('原币结汇核销', 'Foreign settlement')}</h2>
        <span className="gl-pill">
          {selected.party} · {selected.label} · {fx.currency} {decimal(fx.units)}
        </span>
      </div>
      {selected.locked ? (
        <p>{t('请先处理本项待记账的调汇或结汇凭证。', 'Post or withdraw the pending FX entry first.')}</p>
      ) : paid && writable ? (
        <>
          <Choose
            label={t('已记账收付款', 'Posted payment')}
            value={paid.id}
            choices={choices.map((r) => [r.id, [r.date, r.label, money(r.remaining)].join(' · ')])}
            change={pick}
          />
          <div className="op-fields">
            <Field
              label={t('本次原币', 'Units settled')}
              type="money"
              value={amount}
              hint={decimal(fx.units)}
              set={change}
            />
            <Field label={t('实际结汇汇率', 'Settlement rate')} type="money" value={rate} set={price} />
            <Field label={t('结汇生效日', 'Settlement date')} type="date" value={date} set={day} />
            <Field label={t('结汇依据', 'Settlement reference')} value={source} set={note} />
          </div>
          <Stats
            data={[
              [t('本次转出账面额', 'Carrying portion'), carrying ? money(carrying) : '—'],
              [t('实际清偿人民币', 'Actual CNY'), actual ? money(actual) : '—'],
              [t('汇兑收益 / 损失', 'FX gain / loss'), difference === null ? '—' : money(difference)],
              [t('剩余原币', 'Remaining units'), carrying ? decimal(fx.units - units) : '—']
            ]}
          />
          {actual && actual > paid.remaining ? (
            <p className="gl-neg">
              {t('换算金额超出该收付款已记账人民币余额。', 'Converted amount exceeds the available CNY payment.')}
            </p>
          ) : invalidDate ? (
            <p className="gl-neg">
              {t(
                '生效日须在本期且不早于收付款或最近折算日。',
                'Use this period and a date on or after the payment and last conversion.'
              )}
            </p>
          ) : units && !carrying ? (
            <p className="gl-neg">
              {t('请核对原币金额和剩余人民币分位。', 'Check foreign units and the smallest CNY settlement amount.')}
            </p>
          ) : (
            <p>
              {t(
                '按原币比例转出账面额，尾差归最后一笔。实际人民币金额须与结汇依据相符。',
                'Allocate carrying value proportionally. The final settlement absorbs rounding. Verify actual CNY against the payment evidence.'
              )}
            </p>
          )}
          <div className="gl-toolbar">
            <Button variant="outline" onClick={() => change(decimal(fx.units))}>
              {t('填入全部原币', 'Use all units')}
            </Button>
            <Button
              disabled={!actual || actual > paid.remaining || !carrying || !source.trim() || invalidDate}
              onClick={() => confirm(true)}
            >
              {difference === 0 ? t('等值核销', 'Settle at par') : t('生成结汇差额草稿', 'Draft settlement difference')}
            </Button>
          </div>
          {ask && (
            <Confirm
              locale={p.locale}
              heading={
                difference
                  ? t('差额记账后生效', 'Takes effect when posted')
                  : t('等值核销立即生效', 'Settle immediately')
              }
              approve={t('确认结汇', 'Confirm settlement')}
              close={() => confirm(false)}
              action={() =>
                p.run({
                  type: 'operations',
                  op: {
                    kind: 'settleFx',
                    item: selected.id,
                    payment: paid.id,
                    currency: fx.currency,
                    units,
                    rate,
                    source,
                    date
                  }
                })
              }
            >
              {selected.party} · {paid.label} · {decimal(units)} {fx.currency} · {money(actual ?? 0)} · {source}
            </Confirm>
          )}
        </>
      ) : (
        <p>
          {writable
            ? t('暂无同客商、同科目的已记账清偿。', 'No posted payments for this party and account.')
            : t('本期只读', 'Read only')}
        </p>
      )}
    </section>
  )
}

function FxCorrection({ p, row, pending }: { p: FinanceProps; row: Revaluation; pending: boolean }) {
  const t = tr(p.locale)
  const [reason, note] = useState(''),
    [ask, confirm] = useState(false)
  const title = pending ? t('撤销草稿', 'Withdraw draft') : t('冲销', 'Reverse')
  return (
    <div className="flex gap-1">
      <Field label={t('更正原因 ', 'Reason ') + row.id} value={reason} set={note} />
      <Button size="sm" variant="outline" className="self-end" disabled={!reason.trim()} onClick={() => confirm(true)}>
        {title}
      </Button>
      {ask && (
        <Confirm
          locale={p.locale}
          heading={title + ' · ' + row.id}
          approve={t('确认更正', 'Confirm correction')}
          close={() => confirm(false)}
          action={() =>
            p.run({
              type: 'operations',
              op: pending ? { kind: 'withdrawFx', id: row.id, reason } : { kind: 'reverseFx', id: row.id, reason }
            })
          }
        >
          {pending
            ? t('撤销未记账记录及草稿。', 'Withdraw this unposted transaction and draft.')
            : row.adjustment
              ? t(
                  '生成相反差额凭证，记账后恢复可用余额。',
                  'Generate the opposite adjustment and restore balances once posted.'
                )
              : t('无差额，直接恢复余额。', 'No difference. Restore balances immediately.')}{' '}
          · {reason}
        </Confirm>
      )}
    </div>
  )
}
