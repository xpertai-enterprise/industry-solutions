import { useState } from 'react'
import { Button, Input } from '@xpert-ai/shadcn-ui'
import { accountEnd, bankReport, type BankStatement, type BankSign } from '../domain/banking.js'
import { nativeMoney } from './banking-fx'
import { decimal, money as cny } from '../domain/ledger.js'
import { tr } from './shared'
import { ActionDialog } from './vouchers.ui'
import type { AccountView } from './banking-forms'
import { enteredAmount } from './banking-import'
import { download } from './cashbook.forms'
import { csv } from './reports.model'
import type { FinanceProps } from './view-types'

type Selected = { side: 'bank' | 'ledger'; id: string }
export function Matching({ ctx, account, p, writable, busy, send }: AccountView) {
  const t = tr(p.locale)
  const money = (n: number) => nativeMoney(account.currency, n)
  const report = bankReport(ctx, account, accountEnd(account, p.period))
  const [external, bank] = useState(''),
    [posted, ledger] = useState('')
  const [amount, write] = useState('')
  const [reason, describe] = useState(''),
    [owner, assign] = useState('')
  const [undo, revoke] = useState(''),
    [note, explain] = useState<Selected>()
  const source = report.bankOpen.find((l) => l.id === external),
    entry = report.ledgerOpen.find((l) => l.id === posted)
  const max = source && entry ? Math.min(Math.abs(source.remaining), Math.abs(entry.remaining)) : 0
  const correct =
    !!source &&
    !!entry &&
    (account.currency === 'CNY' || Number(source.fx?.rate) === Number(entry.fx?.rate)) &&
    Math.sign(source.amount) === Math.sign(entry.amount) &&
    (entry.originId ? entry.originId === source.id : !ctx.owned.has(source.id))
  const allocated = amount ? enteredAmount(amount) : max
  const matches = ctx.matches.filter((m) => m.accountId === account.id && m.period === p.period.id)
  const close = () => {
    describe('')
    assign('')
    revoke('')
    explain(undefined)
  }
  function table(side: Selected['side']) {
    const lines = side === 'bank' ? report.bankOpen : report.ledgerOpen
    return (
      <div className="fn-card">
        <div className="bn-title">
          <h2>{side === 'bank' ? t('外部流水', 'Statement items') : t('已记账分录', 'Posted entries')}</h2>
          <span>
            {lines.length} {t('笔未达', 'outstanding')}
          </span>
        </div>
        <div className="bn-scroll max-h-80">
          <table>
            <thead>
              <tr>
                <th>{t('选择', 'Pick')}</th>
                <th>{t('日期与依据', 'Date / source')}</th>
                <th>{t('剩余 / 原额', 'Open / original')}</th>
                <th>{t('未达说明', 'Explanation')}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const pick = side === 'bank' ? bank : ledger
                const checked = l.id === (side === 'bank' ? external : posted)
                return (
                  <tr key={l.id} data-selected={checked}>
                    <td>
                      {writable && (
                        <input
                          type="radio"
                          name={side}
                          aria-label={t('勾对 ', 'Match ') + l.id}
                          checked={checked}
                          onChange={() => {
                            pick(l.id)
                            write('')
                          }}
                        />
                      )}
                    </td>
                    <td className="bn-wrap">
                      {'transaction' in l ? (
                        <strong>{l.transaction}</strong>
                      ) : (
                        <button className="bn-link" onClick={() => p.go('journal', l.voucherId)}>
                          {l.number}
                        </button>
                      )}
                      <small>
                        {l.date} · {l.id}
                      </small>
                      <small>{l.summary}</small>
                    </td>
                    <td>
                      {money(l.remaining)}
                      <small>
                        {money(l.amount)} {l.fx && `× ${l.fx.rate} · ${cny(l.base)}`}
                      </small>
                    </td>
                    <td className="bn-wrap">
                      {l.explanation && (
                        <small>
                          {l.explanation.owner} · {l.explanation.reason}
                        </small>
                      )}
                      {writable && (
                        <button
                          className="bn-link"
                          onClick={() => {
                            explain({ side, id: l.id })
                            assign(l.explanation?.owner ?? '')
                            describe(l.explanation?.reason ?? '')
                          }}
                        >
                          {l.explanation ? t('修改说明', 'Edit reason') : t('记录原因', 'Explain')}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!lines.length && <p className="bn-hint p-3">{t('没有未达项', 'No outstanding items')}</p>}
      </div>
    )
  }
  return (
    <>
      <p className="bn-hint">
        {t(
          '各选一笔同向收支，可按剩余金额分次勾对。多笔合并或单笔拆分时重复选择剩余项。跨月未达项会保留原日期。',
          'Select one item on each side. Allocate a partial amount and repeat to split or combine payments. Carried items keep their original date.'
        )}
      </p>
      <div className="bn-pair">
        {table('bank')}
        {table('ledger')}
      </div>
      {writable && (
        <div className="bn-bar fn-card p-3">
          <span className="text-sm">
            {source?.transaction || '—'} ↔ {entry?.number || '—'}
          </span>
          <span className="bn-hint">
            {source && entry && !correct
              ? t('方向、汇率或制证来源不符', 'Check direction, rate or voucher origin')
              : t('可勾对 ', 'Available ') + money(max)}
          </span>
          <label className="ml-auto flex items-center gap-2 text-sm">
            {t('本次金额', 'Allocate')}
            <Input
              className="w-32"
              inputMode="decimal"
              value={amount}
              placeholder={decimal(max)}
              onChange={(e) => write(e.target.value)}
            />
          </label>
          <Button
            size="sm"
            disabled={busy || !correct || !allocated || allocated < 0 || allocated > max}
            onClick={() =>
              send({
                kind: 'match',
                accountId: account.id,
                rows: [{ bankId: external, ledgerId: posted, amount: allocated ?? 0 }]
              })
            }
          >
            {t('确认勾对', 'Confirm match')}
          </Button>
        </div>
      )}
      <div className="fn-card">
        <div className="bn-title">
          <h2>{t('本期勾对记录', 'Matches this period')}</h2>
          <span>
            {matches.length} {t('笔有效', 'active')}
          </span>
        </div>
        <div className="bn-scroll">
          <table>
            <thead>
              <tr>
                {[
                  t('编号', 'ID'),
                  t('交易号', 'Transaction'),
                  t('凭证', 'Voucher'),
                  t('勾对金额', 'Allocated'),
                  t('状态', 'Status'),
                  t('操作', 'Action')
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ctx.state.matches
                .filter((m) => m.accountId === account.id && m.period === p.period.id)
                .slice()
                .reverse()
                .map((m) => (
                  <tr key={m.id}>
                    <td>{m.id}</td>
                    <td>{ctx.rows.find((l) => l.id === m.bankId)?.transaction ?? m.bankId}</td>
                    <td>{ctx.byLedger.get(m.ledgerId)?.number ?? m.ledgerId}</td>
                    <td>{money(m.amount)}</td>
                    <td className="bn-wrap">
                      {m.undone
                        ? t('已撤销 ', 'Undone ') + m.undone
                        : ctx.stale.includes(m)
                          ? t('已失效', 'Stale')
                          : t('已勾对', 'Matched')}
                    </td>
                    <td>
                      {writable && !m.undone && (
                        <button className="bn-link" onClick={() => revoke(m.id)}>
                          {t('撤销勾对', 'Undo')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
      {(note || undo) && (
        <ActionDialog
          title={note ? t('未达项说明', 'Outstanding item') : t('撤销勾对', 'Undo match')}
          detail={
            (note?.id ?? undo) +
            ' · ' +
            t(
              '变动会影响当前调节结果，已签版本仍可查。',
              'Reconciliation changes are tracked. Prior signatures are preserved.'
            )
          }
          close={close}
          cancel={t('取消', 'Cancel')}
          action={note ? t('保存说明', 'Save explanation') : t('确认撤销', 'Confirm undo')}
          disabled={busy || !reason.trim() || (!!note && !owner.trim())}
          submit={() =>
            send(
              note
                ? { kind: 'explain', accountId: account.id, side: note.side, lineId: note.id, reason, owner }
                : { kind: 'undo', accountId: account.id, matchId: undo, reason }
            )
          }
        >
          {note && (
            <label className="fn-label">
              {t('跟进人', 'Owner')}
              <Input maxLength={60} value={owner} onChange={(e) => assign(e.target.value)} />
            </label>
          )}
          <label className="fn-label">
            {t('原因及依据', 'Reason and evidence')}
            <Input maxLength={240} value={reason} onChange={(e) => describe(e.target.value)} />
          </label>
        </ActionDialog>
      )}
    </>
  )
}
function Reconciliation({ s, p, actual }: { s: BankStatement; p: FinanceProps; actual?: number | null }) {
  const t = tr(p.locale)
  const money = (n: number) => nativeMoney(s.currency ?? 'CNY', n)
  const remaining = s.entries.filter((l) => l.remaining)
  const total = (side: 'bank' | 'ledger', sign: number) =>
    remaining
      .filter((l) => l.side === side && Math.sign(l.remaining) === sign)
      .reduce((n, l) => n + Math.abs(l.remaining), 0)
  const balance = actual ?? s.balance
  const delta = balance - s.balance
  return (
    <>
      <div className="fn-card">
        <div className="bn-title">
          <h2>{t('余额调节表', 'Balance reconciliation')}</h2>
          <span>
            {s.date} · {s.currency ?? 'CNY'}{' '}
            {s.currency && (
              <small>
                {t('账面折算', 'GL in CNY')} {cny(s.baseLedger ?? 0)} · {t('流水折算', 'Bank in CNY')}{' '}
                {cny(s.baseStatement ?? 0)}
              </small>
            )}
          </span>
        </div>
        <div className="bn-scroll">
          <table>
            <thead>
              <tr>
                <th>{t('银行方', 'Statement')}</th>
                <th>{t('金额', 'Amount')}</th>
                <th>{t('企业方', 'Company')}</th>
                <th>{t('金额', 'Amount')}</th>
              </tr>
            </thead>
            <tbody>
              {[
                [
                  actual == null ? t('据流水推算余额', 'Calculated ending') : t('实录对账单余额', 'Actual ending'),
                  balance,
                  t('已记账余额', 'GL balance'),
                  s.ledger
                ],
                [
                  t('加 企业已收银行未收', 'Add receipts in transit'),
                  total('ledger', 1),
                  t('加 银行已收企业未收', 'Add unposted receipts'),
                  total('bank', 1)
                ],
                [
                  t('减 企业已付银行未付', 'Less outstanding payments'),
                  total('ledger', -1),
                  t('减 银行已付企业未付', 'Less unposted payments'),
                  total('bank', -1)
                ],
                [
                  t('银行调节后余额', 'Adjusted statement'),
                  s.bankAdjusted + delta,
                  t('企业调节后余额', 'Adjusted GL'),
                  s.ledgerAdjusted
                ]
              ].map(([left, a, right, b]) => (
                <tr key={left}>
                  <td>{left}</td>
                  <td>{money(Number(a))}</td>
                  <td>{right}</td>
                  <td>{money(Number(b))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="bn-hint p-3">
          {t('调节后差额 ', 'Adjusted difference ')}
          {money(s.bankAdjusted + delta - s.ledgerAdjusted)} ·{' '}
          {t('余额相符仍须跟进未达项。', 'Outstanding items require follow-up even when totals agree.')}
        </p>
      </div>
      <div className="fn-card">
        <div className="bn-title">
          <h2>{t('未达事项清单', 'Outstanding items')}</h2>
          <span>{remaining.length}</span>
        </div>
        <div className="bn-scroll">
          <table>
            <thead>
              <tr>
                {[
                  t('一方', 'Side'),
                  t('日期', 'Date'),
                  t('来源', 'Source'),
                  t('未达金额', 'Open amount'),
                  t('跟进人', 'Owner'),
                  t('依据', 'Evidence')
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {remaining.map((l) => (
                <tr key={l.id}>
                  <td>{l.side === 'bank' ? t('银行', 'Bank') : t('企业', 'GL')}</td>
                  <td>{l.date}</td>
                  <td>{l.id}</td>
                  <td>{money(l.remaining)}</td>
                  <td>{l.owner || '—'}</td>
                  <td className="bn-wrap">{l.reason || t('未说明', 'No explanation')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
export function DailyReport({ ctx, p, account, send, writable, busy }: AccountView) {
  const t = tr(p.locale),
    end = accountEnd(account, p.period)
  const [date, setDate] = useState(end)
  const [value, balance] = useState(''),
    [note, write] = useState('')
  const report = bankReport(ctx, account, date)
  const actual = enteredAmount(value)
  const groups = new Map<string, { count: number; income: number; expense: number; base: number }>()
  const kinds = {
    normal: t('未分类', 'Other'),
    fee: t('手续费', 'Fees'),
    refund: t('退款', 'Refunds'),
    reversal: t('冲正', 'Reversals')
  }
  for (const l of report.bank.filter((l) => l.date === date)) {
    const key = l.category || kinds[l.kind],
      g = groups.get(key) ?? { count: 0, income: 0, expense: 0, base: 0 }
    g.count++
    g.income += Math.max(0, l.amount)
    g.expense += Math.max(0, -l.amount)
    g.base += l.base
    groups.set(key, g)
  }
  const money = (n: number) => nativeMoney(account.currency, n)
  const log = report.snapshot.entries.filter((l) => l.side === 'ledger' && l.date === date)
  const income = log.reduce((n, l) => n + Math.max(0, l.amount), 0)
  const expense = log.reduce((n, l) => n + Math.max(0, -l.amount), 0)
  const opening = report.snapshot.ledger - income + expense
  return (
    <>
      <div className="bn-bar">
        <label className="flex max-w-full items-center gap-2 text-sm">
          <span className="shrink-0">{t('核对日', 'As of')}</span>
          <Input
            type="date"
            value={date}
            min={[account.start, p.period.id + '-01'].sort().at(-1)}
            max={end}
            onChange={(e) => {
              if (e.target.validity.valid && e.target.value) {
                setDate(e.target.value)
                balance('')
                write('')
              }
            }}
          />
        </label>
        <span className="bn-hint">
          {t(
            '资金日报以已记账收支为准。月末签字后，新增或更正需再次核对。',
            'Daily figures use posted entries. Review changes after signing.'
          )}
        </span>
      </div>
      <dl className="bn-stats fn-card">
        {[
          [t('当日初余额', 'Day opening'), opening],
          [t('当日收入', 'Receipts'), income],
          [t('当日支出', 'Payments'), expense],
          [t('当日末余额', 'Day closing'), report.snapshot.ledger]
        ].map(([label, n]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{money(Number(n))}</dd>
          </div>
        ))}
      </dl>
      <div className="fn-card">
        <div className="bn-title">
          <h2>{t('资金日报 · 当日流水分类', 'Daily report · Statement categories')}</h2>
          <span>
            {date} · {account.currency}
          </span>
        </div>
        {groups.size ? (
          <div className="bn-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    t('类别', 'Category'),
                    t('笔数', 'Count'),
                    t('收入', 'Receipts'),
                    t('支出', 'Payments'),
                    t('净额折人民币', 'Net CNY')
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from(groups, ([key, g]) => (
                  <tr key={key}>
                    <td>{key}</td>
                    <td>{g.count}</td>
                    <td>{money(g.income)}</td>
                    <td>{money(g.expense)}</td>
                    <td>{cny(g.base)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="bn-hint p-3">{t('当日无有效外部流水', 'No statement movements on this date')}</p>
        )}
      </div>
      <Reconciliation p={p} s={report.snapshot} actual={actual} />
      <div className="fn-surface space-y-3">
        <h2>
          {t('日结签字', 'Daily sign-off')} · {report.signed ? t('已签字', 'Signed') : t('待签字', 'Pending')}
        </h2>
        <p className="bn-hint">
          {t(
            '模拟岗位留痕。请独立核对对账单或现金盘点结果，不会发起银行操作。',
            'Simulated role. Check the statement or cash count independently. No bank action is performed.'
          )}
        </p>
        {!report.clear && (
          <p className="bn-warning">
            {t('待处理', 'Review')} · {t('期初差额 ', 'Opening gap ')}
            {cny(report.scope.difference)} · {t('折算差额 ', 'FX gap ')}
            {Number.isFinite(report.baseGap) ? cny(report.baseGap) : '—'} · {t('待分配 ', 'Unassigned ')}
            {report.missing.length} · {t('未说明 ', 'Unexplained ')}
            {report.unexplained.length} · {t('外币 ', 'FX ')}
            {report.pending.length} · {t('失效勾对 ', 'Stale ')}
            {report.stale.length}
          </p>
        )}
        {writable && !report.signed && (
          <>
            <div className="bn-form">
              <label className="fn-label">
                {t('对账单或盘点实际余额', 'Actual balance')}
                <Input value={value} inputMode="decimal" placeholder="0.00" onChange={(e) => balance(e.target.value)} />
              </label>
              <label className="fn-label">
                {t('签字依据', 'Sign-off evidence')}
                <Input value={note} maxLength={240} onChange={(e) => write(e.target.value)} />
              </label>
            </div>
            {actual !== null && actual !== report.snapshot.balance && (
              <p className="bn-warning">
                {t(
                  '实际余额与导入流水不符，请补充或核查源行。',
                  'Check missing or incorrect statement rows before signing.'
                )}
              </p>
            )}
            <Button
              disabled={busy || !report.clear || actual !== report.snapshot.balance || !note.trim()}
              onClick={() => send({ kind: 'sign', date, balance: actual!, note, accountId: account.id })}
            >
              {t('确认日结签字', 'Sign reconciliation')}
            </Button>
          </>
        )}
      </div>
    </>
  )
}
export function SignedReports({ ctx, p, account }: AccountView) {
  const t = tr(p.locale)
  const versions = ctx.state.signs
    .filter((s) => s.accountId === account.id && s.date.slice(0, 7) <= p.period.id)
    .slice()
    .reverse()
  function exportReport(s: BankSign) {
    if (p.canExport === false) return
    const rows = [
      [t('账户', 'Account'), account.name, s.date, 'v' + s.revision, s.actor, s.note, s.currency ?? 'CNY'],
      [t('实际余额', 'Actual balance'), s.balance, t('已记账余额', 'GL balance'), s.ledger],
      [t('银行调节后', 'Adjusted bank'), s.bankAdjusted, t('企业调节后', 'Adjusted GL'), s.ledgerAdjusted],
      [
        t('一方', 'Side'),
        t('来源', 'Source'),
        t('日期', 'Date'),
        t('金额', 'Amount'),
        t('未达金额', 'Outstanding'),
        t('跟进人', 'Owner'),
        t('依据', 'Evidence'),
        t('折人民币', 'CNY'),
        t('汇率', 'Rate'),
        t('来源', 'Rate source')
      ],
      ...s.entries.map((l) => [
        l.side,
        l.id,
        l.date,
        l.amount,
        l.remaining,
        l.owner ?? '',
        l.reason ?? '',
        l.base ?? l.amount,
        l.fx?.rate ?? '',
        l.fx?.source ?? ''
      ])
    ]
    download(p, csv(rows), account.id + '-' + s.date + '-v' + s.revision)
  }
  if (!versions.length)
    return (
      <p className="fn-surface bn-hint">
        {t(
          '暂无日结签字。请在余额调节中核对实际余额和未达事项。',
          'Verify the actual balance and outstanding items before signing.'
        )}
      </p>
    )
  return (
    <>
      {versions.map((s, i) => (
        <details className="fn-surface space-y-3 bn-history" key={s.revision} open={i === 0}>
          <summary>
            {s.date} · v{s.revision} · {s.actor} · {s.note}
          </summary>
          <div className="bn-bar">
            <span className="bn-hint">
              {t('签字时点快照，后续勾对不会改写。', 'Historical snapshot. Later matches do not modify this version.')}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="ml-auto"
              disabled={p.canExport === false}
              onClick={() => exportReport(s)}
            >
              {t('导出签字清单', 'Export signed items')}
            </Button>
          </div>
          <Reconciliation s={s} p={p} actual={s.balance} />
        </details>
      ))}
    </>
  )
}
