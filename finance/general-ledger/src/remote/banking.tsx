import { useState, useMemo, useRef } from 'react'
import { Button, Icon, Input } from '@xpert-ai/shadcn-ui'
import { Add01Icon, BankIcon, FileInputIcon } from '@hugeicons/core-free-icons'
import { accountEnd, bankingContext, bankReport, enabledOn } from '../domain/banking.js'
import { money, decimal } from '../domain/ledger.js'
import { monthEnd } from '../domain/book.js'
import type { FinanceProps } from './view-types'
import { Choose, tr } from './shared'
import { ActionDialog } from './vouchers.ui'
import { OpenAccount, ImportDialog, providerName, type AccountView, type BankSubmit, type Base } from './banking-forms'
import { useQuote, nativeMoney } from './banking-fx'
import { enteredAmount } from './banking-import'
import { Matching, DailyReport, SignedReports } from './banking-reports'

type Tab = 'accounts' | 'statements' | 'match' | 'daily' | 'signs'
export function Banking(p: FinanceProps) {
  const t = tr(p.locale)
  const ctx = useMemo(() => bankingContext(p.book, p.period), [p.book, p.period])
  const [selected, set] = useState(p.focus ?? '')
  const account = ctx.accounts.find((a) => a.id === selected) ?? ctx.active[0] ?? ctx.accounts[0]
  const [tab, go] = useState<Tab>(() => (!account || ctx.mapped.some((m) => !m.balanced) ? 'accounts' : 'match'))
  const [modal, open] = useState<'open' | 'import'>()
  const [busy, setBusy] = useState(false)
  const guard = useRef(false)
  const writable =
    (!p.book.team?.as || p.book.team.as === 'cashier') &&
    p.book.active &&
    p.period.status === 'open' &&
    !p.period.vouchers.some((v) => v.kind === 'closing')
  const send: BankSubmit = async (op) => {
    if (!writable || guard.current) return false
    guard.current = true
    setBusy(true)
    try {
      const ok = await p.run({ type: 'banking', op })
      if (ok) {
        open(undefined)
        if (op.kind === 'open') {
          set('B' + (ctx.state.accounts.length + 1))
          go('accounts')
        } else if (op.kind === 'import') go('statements')
        else if (op.kind === 'sign') go('signs')
      }
      return ok
    } finally {
      guard.current = false
      setBusy(false)
    }
  }
  const base: Base = { ctx, p, send, busy, writable }
  const view: AccountView = { ...base, account, writable: writable && !!account && ctx.active.includes(account) }
  const report = account && bankReport(ctx, account, accountEnd(account, p.period))
  const tabs: [Tab, string][] = [
    ['accounts', t('资金账户', 'Accounts')],
    ['statements', t('外部流水', 'Statements')],
    ['match', t('逐笔勾对', 'Match items')],
    ['daily', t('余额调节', 'Reconciliation')],
    ['signs', t('签字记录', 'Signatures')]
  ]
  return (
    <section className="bn-page space-y-3">
      <div className="bn-bar">
        {account && (
          <Choose
            label={t('切换资金账户', 'Select account')}
            icon={<Icon icon={BankIcon} />}
            value={account.id}
            change={set}
            cls="max-w-full"
            choices={ctx.accounts.map((a) => [
              a.id,
              a.name + ' · ' + a.code + (a.end ? t('（停用）', ' (inactive)') : '')
            ])}
          />
        )}
        {account && (
          <span className="bn-hint">
            {account.currency} ·{' '}
            {account.type === 'bank' ? account.bank + ' ••' + account.tail : t('现金箱', 'Cash box')}
          </span>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          {writable && (
            <Button size="sm" variant={account ? 'outline' : 'default'} onClick={() => open('open')}>
              <Icon icon={Add01Icon} />
              {t('新增资金账户', 'New account')}
            </Button>
          )}
          {writable && account && !account.end && (
            <Button size="sm" onClick={() => open('import')}>
              <Icon icon={FileInputIcon} />
              {t('导入外部流水', 'Import statement')}
            </Button>
          )}
        </div>
      </div>
      {!writable && (
        <p className="bn-hint">
          {t('仅已启用且未结转的开放期间可以操作。', 'Changes require an active, open period before closing entries.')}
        </p>
      )}
      {!account ? (
        <div className="fn-surface bn-empty">
          <Icon icon={BankIcon} className="size-8 text-primary" />
          <h2>{t('为资金科目建立对账账户', 'Set up a reconciliation account')}</h2>
          <p className="bn-hint">
            {t(
              '一个科目可以关联多个银行账户或现金箱。分配已有期初和已记账分录后，再导入对账单逐笔核对。',
              'A GL code can cover several accounts. Assign opening balances and posted entries, then import a statement to reconcile.'
            )}
          </p>
          <p className="bn-hint">
            {t('本页仅使用模拟资料，不连接银行。', 'Use fictional data only. No bank connection.')}
          </p>
        </div>
      ) : (
        <>
          <dl className="bn-stats fn-card">
            {[
              [t('总账已分配', 'Allocated GL'), nativeMoney(account.currency, report.snapshot.ledger)],
              [t('流水推算余额', 'Statement balance'), nativeMoney(account.currency, report.snapshot.balance)],
              [t('流水未达', 'Open bank items'), report.bankOpen.length],
              [t('账面未达', 'Open GL items'), report.ledgerOpen.length],
              [t('科目待分配', 'Unassigned'), report.scope.unassigned.length],
              [t('月末签字', 'Month-end sign-off'), report.signed ? t('已签字', 'Signed') : t('待签字', 'Pending')]
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="bn-tabs">
            {tabs.map(([id, label]) => (
              <Button
                key={id}
                aria-pressed={id === tab}
                size="sm"
                variant={id === tab ? 'secondary' : 'ghost'}
                onClick={() => go(id)}
              >
                {label}
              </Button>
            ))}
          </div>
          {!!report.stale.length && (
            <p role="alert" className="bn-warning">
              {t(
                '原凭证已更正，请在逐笔勾对中撤销失效关联并重新分配。',
                'A voucher was corrected. Undo stale matches and reassign its replacement.'
              )}
            </p>
          )}
          <div key={account.id + ':' + p.book.revision} className="space-y-3">
            {tab === 'accounts' && <Accounts {...view} select={set} />}
            {tab === 'statements' && <Statements {...view} />}
            {tab === 'match' && <Matching {...view} />}
            {tab === 'daily' && <DailyReport {...view} />}
            {tab === 'signs' && <SignedReports {...view} />}
          </div>
        </>
      )}
      {modal === 'open' && <OpenAccount {...base} close={() => open(undefined)} />}
      {modal === 'import' && account && <ImportDialog {...view} close={() => open(undefined)} />}
    </section>
  )
}
function Accounts({ p, ctx, account, send, busy, writable, select }: AccountView & { select: (id: string) => void }) {
  const t = tr(p.locale)
  const scope = ctx.mapped.find((m) => m.code === account.code)!
  const [picked, choose] = useState<string[]>([])
  const [modal, setModal] = useState<'opening' | 'retire' | 'resume'>()
  const [opening, adjust] = useState(decimal(account.opening))
  const [date, stop] = useState(monthEnd(p.period.id))
  const [target, to] = useState(account.id)
  const eligible = ctx.active.filter((a) => a.code === account.code && !a.end)
  const dest = eligible.find((a) => a.id === target)
  const [units, writeUnits] = useState('')
  const fx = useQuote(p, dest?.currency ?? 'CNY', enteredAmount(units))
  const startFx = useQuote(p, account.currency, enteredAmount(opening), account.fx)
  const assigned = ctx.ledger.filter((l) => l.code === account.code && l.date.startsWith(p.period.id + '-'))
  const movable = assigned.filter(
    (l) =>
      dest &&
      !ctx.active.find((a) => a.id === l.accountId)?.end &&
      enabledOn(dest, l.date) &&
      (l.accountId !== dest.id || dest.currency !== 'CNY') &&
      !l.originId &&
      !ctx.matches.some((m) => m.ledgerId === l.id)
  )
  const unassigned = movable.filter((l) => !l.accountId)
  return (
    <>
      <div className="fn-card">
        <div className="bn-title">
          <h2>{t('账户档案', 'Account register')}</h2>
          <span>
            {account.code} · {t('已分配', 'Allocated')} {money(scope.allocated)} / {t('科目余额', 'GL total')}{' '}
            {money(scope.closing)}
          </span>
        </div>
        <div className="bn-scroll">
          <table>
            <thead>
              <tr>
                {[
                  t('资金账户', 'Account'),
                  t('科目', 'GL code'),
                  t('开户信息', 'Bank'),
                  t('启用 / 停用', 'Start / end'),
                  t('初始分配', 'Initial opening'),
                  t('本期余额', 'Closing'),
                  t('状态', 'Status')
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ctx.accounts.map((a) => {
                const report = bankReport(ctx, a, accountEnd(a, p.period))
                return (
                  <tr key={a.id} data-selected={a.id === account.id}>
                    <td>
                      <button className="bn-link" onClick={() => select(a.id)}>
                        {a.name}
                      </button>
                    </td>
                    <td>{a.code}</td>
                    <td>{a.type === 'bank' ? a.bank + ' ••' + a.tail : t('现金箱', 'Cash box')}</td>
                    <td>
                      {a.start} / {a.end || '—'}
                    </td>
                    <td>{nativeMoney(a.currency, a.opening)}</td>
                    <td>{nativeMoney(a.currency, report.snapshot.ledger)}</td>
                    <td>
                      {a.end ? t('已停用', 'Inactive') : report.signed ? t('已签字', 'Signed') : t('待核对', 'Review')}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="bn-bar p-3">
          <span className="bn-hint">
            {account.name} · {t('科目期初待分配', 'Unallocated opening')} {money(scope.difference)}
          </span>
          {writable && account.end && (
            <Button className="ml-auto" variant="outline" size="sm" onClick={() => setModal('resume')}>
              {t('撤销本期停用', 'Cancel retirement')}
            </Button>
          )}
          {writable && !account.end && (
            <div className="ml-auto flex flex-wrap gap-2">
              {scope.first === p.period.id && account.start.endsWith('-01') && (
                <Button size="sm" variant="outline" onClick={() => setModal('opening')}>
                  {t('调整期初分配', 'Edit opening allocation')}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setModal('retire')}>
                {t('停用账户', 'Retire account')}
              </Button>
            </div>
          )}
        </div>
      </div>
      <div className="fn-card">
        <div className="bn-title">
          <h2>{t('分配已记账分录', 'Assign posted lines')}</h2>
          <span>
            {scope.unassigned.length} {t('笔待确认', 'unassigned')}
          </span>
        </div>
        <div className="bn-bar px-3 pb-3">
          {writable &&
          p.book.active &&
          p.period.status === 'open' &&
          eligible.length > 0 &&
          !p.period.vouchers.some((v) => v.kind === 'closing') ? (
            <>
              <Choose
                label={t('分配到', 'Assign to')}
                value={dest?.id ?? ''}
                choices={eligible.map((a) => [a.id, a.name])}
                change={(v) => {
                  to(v)
                  choose([])
                }}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!unassigned.length}
                onClick={() => choose(unassigned.slice(0, 500).map((l) => l.id))}
              >
                {t('选择待分配', 'Select unassigned')}
              </Button>
              <Button
                size="sm"
                disabled={
                  busy ||
                  !picked.length ||
                  !dest ||
                  picked.length > 500 ||
                  (dest.currency !== 'CNY' &&
                    (picked.length !== 1 || !fx.base || fx.base !== ctx.byLedger.get(picked[0])?.base))
                }
                onClick={() =>
                  send({
                    kind: 'assign',
                    accountId: target,
                    ledgerIds: picked,
                    fx: fx.fx ? { ...fx.fx, units: enteredAmount(units) ?? 0 } : undefined
                  })
                }
              >
                {t('确认分配', 'Assign selected')} ({picked.length})
              </Button>
              {dest && dest.currency !== 'CNY' && (
                <div className="bn-form w-full">
                  <label className="fn-label">
                    {t('仅选一笔，原币收正付负', 'Select one line, signed amount')} ({dest.currency})
                    <Input value={units} onChange={(e) => writeUnits(e.target.value)} />
                  </label>
                  {fx.fields}
                </div>
              )}
            </>
          ) : null}
          <p className="bn-hint">
            {t(
              '仅确定账户归属。改分配前先撤销勾对，流水制证分录按来源归户。',
              'Assignments do not change postings. Undo matches before reassigning. Bank-generated vouchers retain their source account.'
            )}
          </p>
        </div>
        <div className="bn-scroll">
          <table>
            <thead>
              <tr>
                {[
                  t('选择', 'Select'),
                  t('日期', 'Date'),
                  t('凭证', 'Voucher'),
                  t('摘要', 'Summary'),
                  t('金额', 'Amount'),
                  t('归属账户', 'Assigned account')
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {assigned.map((l) => (
                <tr key={l.id}>
                  <td>
                    {writable && movable.includes(l) && (
                      <input
                        type="checkbox"
                        aria-label={t('选择分录 ', 'Select line ') + l.id}
                        checked={picked.includes(l.id)}
                        onChange={(e) =>
                          choose(e.target.checked ? [...picked, l.id] : picked.filter((k) => k !== l.id))
                        }
                      />
                    )}
                  </td>
                  <td>{l.date}</td>
                  <td>
                    <button className="bn-link" onClick={() => p.go('journal', l.voucherId)}>
                      {l.number}
                    </button>
                  </td>
                  <td className="bn-wrap">{l.summary}</td>
                  <td>
                    {money(l.base)}{' '}
                    {l.fx && (
                      <small>
                        {' '}
                        · {decimal(l.amount)} × {l.fx.rate}
                      </small>
                    )}
                  </td>
                  <td>{ctx.accounts.find((a) => a.id === l.accountId)?.name ?? t('待分配', 'Unassigned')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!assigned.length && (
          <p className="bn-hint p-3">{t('本期没有已记账的资金分录。', 'No posted cash lines this month.')}</p>
        )}
      </div>
      {modal === 'opening' && (
        <ActionDialog
          title={t('调整期初分配', 'Edit opening allocation')}
          detail={account.name}
          close={() => setModal(undefined)}
          cancel={t('取消', 'Cancel')}
          action={t('保存分配', 'Save allocation')}
          disabled={busy || startFx.base === null}
          submit={() =>
            send({ kind: 'opening', accountId: account.id, opening: enteredAmount(opening) ?? 0, fx: startFx.fx })
          }
        >
          <label className="fn-label">
            {t('本户期初', 'Opening balance')}
            <Input value={opening} onChange={(e) => adjust(e.target.value)} />
          </label>
          {startFx.fields}
        </ActionDialog>
      )}
      {modal === 'resume' && (
        <ActionDialog
          title={t('撤销本期停用', 'Cancel retirement')}
          detail={account.name + ' · ' + account.end}
          close={() => setModal(undefined)}
          cancel={t('取消', 'Cancel')}
          action={t('恢复使用', 'Reactivate')}
          disabled={busy}
          submit={() => send({ kind: 'resume', accountId: account.id })}
        />
      )}
      {modal === 'retire' && (
        <ActionDialog
          title={t('停用账户', 'Retire account')}
          detail={t(
            '需已清零且无未达项。停用后不再导入，历史仍可查。',
            'Zero balance and no outstanding items required. History is retained.'
          )}
          close={() => setModal(undefined)}
          cancel={t('取消', 'Cancel')}
          action={t('确认停用', 'Confirm retirement')}
          disabled={busy || !date}
          submit={() => send({ kind: 'retire', accountId: account.id, date })}
        >
          <label className="fn-label">
            {t('停用日', 'End date')}
            <Input
              type="date"
              min={p.period.id + '-01'}
              max={monthEnd(p.period.id)}
              value={date}
              onChange={(e) => stop(e.target.value)}
            />
          </label>
        </ActionDialog>
      )}
    </>
  )
}
function Statements({ ctx, p, account, send, writable, busy }: AccountView) {
  const t = tr(p.locale)
  const [item, edit] = useState(''),
    [category, setCategory] = useState('')
  const [row, exclude] = useState(''),
    [reason, write] = useState('')
  const batches = ctx.batches.filter((b) => b.accountId === account.id && b.period === p.period.id)
  const types = {
    normal: t('普通', 'Normal'),
    fee: t('手续费', 'Fee'),
    refund: t('退款', 'Refund'),
    reversal: t('冲正', 'Reversal')
  }
  return (
    <>
      <div className="bn-bar">
        <p className="bn-hint">
          {t(
            '保留原始批次。按账户原币核对，币种不符时请核实并排除。',
            'Reconcile in account currency. Review and exclude rows with mismatched currencies.'
          )}
        </p>
        {writable && !p.book.team?.as && (
          <Button className="ml-auto" variant="outline" size="sm" onClick={() => p.go('documents', 'bank')}>
            {t('流水制证', 'Bank drafts')}
          </Button>
        )}
      </div>
      {batches.length === 0 && (
        <p className="fn-surface bn-hint">{t('本期尚无流水，请导入对账单。', 'Import a statement to begin.')}</p>
      )}
      {batches
        .slice()
        .reverse()
        .map((b) => (
          <div key={b.id} className="fn-card">
            <div className="bn-title">
              <h2>
                {b.id} · {b.file}
              </h2>
              <span>
                {providerName(b.provider, p)} · {b.rows.length} {t('条记录', 'rows')}
              </span>
            </div>
            {b.mapping && (
              <details className="bn-details mx-3 mb-3">
                <summary>{t('原列映射', 'Source mapping')}</summary>
                {Object.entries(b.mapping)
                  .map(([k, v]) => k + ' ← ' + v)
                  .join(' · ')}
              </details>
            )}
            <div className="bn-scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      t('源行', 'Row'),
                      t('日期', 'Date'),
                      t('交易号', 'Reference'),
                      t('交易类型', 'Type'),
                      t('摘要 / 类别', 'Summary / category'),
                      t('金额', 'Amount'),
                      t('状态', 'Status'),
                      t('处理', 'Actions')
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((l) => {
                    const used = ctx.matches.filter((m) => m.bankId === l.id).reduce((s, m) => s + m.amount, 0)
                    const valid = ctx.byBank.get(l.id)
                    const canExclude = writable && !l.duplicateOf && !l.excluded && !used && !ctx.owned.has(l.id)
                    return (
                      <tr key={l.id}>
                        <td>{l.row}</td>
                        <td>{l.date}</td>
                        <td>{l.transaction}</td>
                        <td>{types[l.kind]}</td>
                        <td className="bn-wrap">
                          {[l.summary, valid?.category ?? l.category].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td>
                          {l.currency} {decimal(l.amount)}
                          {l.fx && valid && (
                            <small>
                              {' '}
                              × {l.fx.rate} · {l.fx.source} · {money(valid.base)}
                            </small>
                          )}
                        </td>
                        <td className="bn-wrap">
                          {l.duplicateOf
                            ? t('重复 ', 'Duplicate ') + l.duplicateOf
                            : l.excluded
                              ? t('已排除 ', 'Excluded ') + l.excluded
                              : l.currency !== account.currency
                                ? t('外币待处理', 'Pending FX')
                                : used === Math.abs(l.amount)
                                  ? t('已勾对', 'Matched')
                                  : used
                                    ? t('部分勾对', 'Partial')
                                    : ctx.owned.has(l.id)
                                      ? t('已制证', 'Drafted')
                                      : t('未勾对', 'Unmatched')}
                        </td>
                        <td>
                          {writable && valid && (
                            <button
                              className="bn-link mr-2"
                              onClick={() => {
                                edit(l.id)
                                setCategory(valid.category ?? '')
                              }}
                            >
                              {t('改类别', 'Edit category')}
                            </button>
                          )}
                          {canExclude && (
                            <button className="bn-link" onClick={() => exclude(l.id)}>
                              {t('排除', 'Exclude')}
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      {item && (
        <ActionDialog
          title={t('调整收支类别', 'Edit category')}
          detail={item}
          action={t('保存类别', 'Save category')}
          cancel={t('取消', 'Cancel')}
          close={() => edit('')}
          disabled={busy || !category.trim()}
          submit={() => send({ kind: 'category', accountId: account.id, bankId: item, category })}
        >
          <label className="fn-label">
            {t('收支类别', 'Category')}
            <Input maxLength={80} value={category} onChange={(e) => setCategory(e.target.value)} />
          </label>
        </ActionDialog>
      )}
      {row && (
        <ActionDialog
          title={t('排除流水', 'Exclude row')}
          detail={
            row +
            ' · ' +
            t(
              '排除后保留源行和原因，不计入对账金额。',
              'The source and reason are retained. Excluded rows have no impact on balances.'
            )
          }
          cancel={t('取消', 'Cancel')}
          close={() => exclude('')}
          action={t('确认排除', 'Confirm exclusion')}
          disabled={busy || !reason.trim()}
          submit={() => send({ kind: 'exclude', accountId: account.id, bankId: row, reason })}
        >
          <label className="fn-label">
            {t('排除原因', 'Reason')}
            <Input value={reason} maxLength={240} onChange={(e) => write(e.target.value)} />
          </label>
        </ActionDialog>
      )}
    </>
  )
}
