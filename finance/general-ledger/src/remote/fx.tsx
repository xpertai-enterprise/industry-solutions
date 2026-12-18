import { useState } from 'react'
import { Button } from '@xpert-ai/shadcn-ui'
import { Choose, Partner, tr, Confirm } from './shared'
import { Field, Grid, Stats } from './operations-ui'
import type { FinanceProps } from './view-types'
import { equivalent, openItems } from '../domain/operations'
import { money, parseAmount } from '../domain/ledger'
import { monthEnd } from '../domain/book'

const currencies = ['USD', 'EUR', 'GBP', 'HKD'] as const
export function Fx({ book, period, locale, run, go }: FinanceProps) {
  const t = tr(locale),
    [item, choose] = useState(''),
    [currency, select] = useState<(typeof currencies)[number]>('USD'),
    [foreign, setAmount] = useState(''),
    [rate, price] = useState(''),
    [source, setSource] = useState(''),
    [ask, confirm] = useState(false)
  const [reason, explain] = useState(''),
    [withdraw, cancel] = useState(false)
  const lines = openItems(book, period).rows.filter(
    (x) => ['1122', '2202'].includes(x.code) && !x.receipt && x.amount === x.remaining
  )
  const selected = lines.find((d) => d.id === item) ?? lines[0]
  const revisions = (book.operations?.fx ?? []).filter((x) => x.period <= period.id)
  const prior = revisions.filter((x) => x.item === selected?.id).at(-1)
  const units = prior?.units ?? parseAmount(foreign) ?? 0
  const result = equivalent(units, rate)
  const base = selected?.remaining ?? 0
  const change = result === null ? 0 : (result - base) * (selected?.code === '2202' ? -1 : 1)
  const date = monthEnd(period.id)
  const enabled =
    book.active &&
    period.status === 'open' &&
    !period.vouchers.some((v) => v.kind === 'closing') &&
    prior?.period !== period.id
  return (
    <div className="gl-work">
      <Partner role="reviewer" locale={locale}>
        {t(
          '我会检查原币、汇率日和分录方向。仅对未核销的应收应付整笔调汇，原币信息由你依据合同确认。',
          'I check currency, effective date and entry direction for fully open receivables and payables.'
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
                value={prior ? (prior.units / 100).toFixed(2) : foreign}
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
                '每单位原币折合人民币，汇率最多八位小数，按分四舍五入。调汇草稿锁定原单，撤销后可重新登记。暂不支持部分结汇。',
                'CNY per unit, up to eight decimals, rounded to fen. Drafting locks the original amount and item. Partial settlement is unavailable.'
              )}
            </p>
            <div className="gl-toolbar">
              <Button disabled={!enabled || !result || !change || !source.trim()} onClick={() => confirm(true)}>
                {t('生成调汇草稿', 'Draft revaluation')}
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
                heading={t('确认折算并制证？', 'Create revaluation draft?')}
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
      <section className="gl-panel">
        <h2>{t('调汇记录', 'Revaluation history')}</h2>
        <Grid
          labels={[
            t('日期', 'Date'),
            t('项目', 'Item'),
            t('汇率', 'Rate'),
            t('依据', 'Basis'),
            t('差额', 'Change'),
            t('凭证', 'Voucher')
          ]}
          rows={revisions.map((f) => [
            f.date,
            lines.find((x) => x.id === f.item)?.label,
            f.currency + ' ' + f.rate,
            f.source,
            money(f.adjustment),
            <Button size="sm" variant="link" onClick={() => go('journal', f.voucherId)}>
              {book.periods.find((p) => p.id === f.period)?.vouchers.find((v) => v.id === f.voucherId)?.number ??
                t('未记账', 'Unposted')}
            </Button>
          ])}
          empty={t('尚未产生调汇', 'No revaluations')}
        />
      </section>
    </div>
  )
}
