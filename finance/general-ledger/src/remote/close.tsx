import { useState } from 'react'
import { Icon, Button, Table, TableRow, TableBody, TableHeader, TableHead, TableCell } from '@xpert-ai/shadcn-ui'
import {
  ArrowRightIcon,
  CheckmarkCircle02Icon,
  CircleDashedIcon,
  LockKeyholeIcon,
  RefreshIcon
} from '@hugeicons/core-free-icons'
import type { FinanceProps, Page } from './view-types'
import { checkPeriod, closingOnlyMessage, money, statement, posted } from '../domain/ledger'
import { Confirm, Partner, tr, pageTitle } from './shared'
import { CloseProgress } from './close-progress'
import { priority } from './team'
export function Close(p: FinanceProps & { next: () => void }) {
  const { period, book, locale, run, go } = p,
    t = tr(locale),
    preview = p.data?.closing,
    state = preview ?? checkPeriod(book, period),
    note = priority(p)
  const [confirm, set] = useState<'closing' | 'close' | null>(null)
  const closed = period.status === 'closed'
  const s = p.data?.snapshot ?? statement(book, period)
  const checkRows: [string, boolean, Page, string][] = [
    [t('期初审核', 'Opening'), state.checks.active, 'opening', t('启用日 ', 'Enabled ') + book.periods[0].id + '-01'],
    [
      t('银行对账', 'Bank matching'),
      state.checks.banking,
      'banking',
      state.checks.banking
        ? t('无待处理的银行核对', 'No blocking discrepancies')
        : t('核实未达项并确认余额调节表', 'Review outstanding items and sign off')
    ],
    [
      t('业务子账', 'Subledgers'),
      state.checks.subledger,
      'subledger',
      state.checks.subledger
        ? t('未发现待处理业务', 'No outstanding items')
        : t('请核对未处理的业务和凭证', 'Check entries and vouchers')
    ],
    [
      t('外币与核销', 'FX and allocations'),
      state.checks.operations,
      'fx',
      state.checks.operations
        ? t('未发现失效关联', 'No broken links')
        : t('请检查期末调汇和核销依据', 'Check FX and allocations')
    ],
    [
      t('日记账与凭证核对', 'Cashbook reconciliation'),
      state.checks.cashbook,
      'cashbook',
      state.checks.cashbook
        ? t('已登记收支均已核对', 'All recorded movements reconciled')
        : t('检查未关联、未记账或不匹配的收支', 'Check unlinked, unposted or unmatched entries')
    ],
    [
      t('业务原件已制证', 'Evidence covered'),
      state.checks.sources,
      'journal',
      (typeof state.missing === 'number' ? state.missing : state.missing.length) + t(' 笔待制证', ' remaining')
    ],
    [
      t('有效凭证全部记账', 'All vouchers posted'),
      state.checks.posted,
      'review',
      (preview?.posted ?? posted(period).length) + ' / ' + (preview?.total ?? period.vouchers.length)
    ],
    [
      t('冲回与重制完整', 'Correction integrity'),
      state.checks.corrections,
      'journal',
      (preview?.reversals ?? period.vouchers.filter((v) => v.kind === 'reversal').length) + t(' 组', ' sets')
    ],
    [
      t('资产与负债权益勾稽', 'Balance sheet'),
      state.checks.balance,
      'reports',
      t('差额 ', 'Gap ') + money(s.assets - s.liabilities - s.equity)
    ],
    [
      t('现金净增加与账面一致', 'Cash roll-forward'),
      state.checks.cash,
      'balance',
      t('差额 ', 'Gap ') + money(s.bank - s.bankOpening - s.cashChange)
    ],
    [
      t('本年利润变动与本期利润一致', 'Earnings roll-forward'),
      state.checks.profit,
      'journal',
      state.reservedUsed ? closingOnlyMessage(locale) : t('差额 ', 'Gap ') + money(state.profitGap)
    ],
    [
      t('损益结转', 'Close profit and loss'),
      !(typeof state.remaining === 'number' ? state.remaining : state.remaining.length) && state.ready,
      'journal',
      (typeof state.remaining === 'number' ? state.remaining : state.remaining.length) / 2 +
        t(' 个待结转余额', ' pending balances')
    ]
  ]
  const transfer = period.vouchers.find((v) => v.kind === 'closing')
  return (
    <div className="space-y-5">
      {p.client ? (
        <CloseProgress p={p} />
      ) : (
        <Partner {...p} role={note.role}>
          {note.message}
        </Partner>
      )}
      <div className="flex flex-wrap justify-between items-center gap-2">
        <h2 className="text-base font-semibold flex items-center gap-2">
          {t('月结检查', 'Period checks')}
          <span className="text-xs text-muted-foreground">
            {checkRows.filter((r) => r[1]).length} / {checkRows.length}
          </span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {p.client ? (
            <Button variant="outline" onClick={() => go('reports')}>
              {t('查看财务报表', 'View statements')}
            </Button>
          ) : closed ? (
            <>
              {!!book.periods[book.periods.indexOf(period) + 1] && (
                <Button variant="outline" onClick={p.next}>
                  {period.id === '2026-10' ? t('继续十一月', 'Continue in November') : t('进入下期', 'Next period')}
                </Button>
              )}
              <Button onClick={() => go('reports')}>
                {t('查看财务报表', 'View statements')}
                <Icon icon={ArrowRightIcon} />
              </Button>
            </>
          ) : !state.ready ? (
            <Button onClick={() => go(note.page)} disabled={note.page === 'close'}>
              {note.label}
              <Icon icon={ArrowRightIcon} />
            </Button>
          ) : state.canClose ? (
            <Button onClick={() => set('close')}>
              <Icon icon={LockKeyholeIcon} />
              {t('确认结账', 'Close period')}
            </Button>
          ) : (
            <Button disabled={state.locked} onClick={() => set('closing')}>
              <Icon icon={RefreshIcon} />
              {t('生成结转凭证', 'Create closing voucher')}
            </Button>
          )}
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.1fr_1fr]">
        <section className="fn-card px-4 divide-y">
          {checkRows.map(([k, ok, link, detail]) => (
            <div className="flex flex-wrap items-center gap-2 py-3.5" key={k}>
              {ok ? (
                <Icon icon={CheckmarkCircle02Icon} className="size-4 text-primary" />
              ) : (
                <Icon icon={CircleDashedIcon} className="size-4 text-amber-600" />
              )}
              <span className="mr-auto text-[13px]">{k}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{detail}</span>
              {p.canVisit?.(link) !== false && (
                <Button size="sm" variant="link" className="px-0" onClick={() => go(link)}>
                  {pageTitle(link, locale)}
                  <Icon icon={ArrowRightIcon} />
                </Button>
              )}
            </div>
          ))}
        </section>
        <section className="fn-card overflow-hidden self-start">
          <div className="p-4 flex flex-wrap gap-2 justify-between">
            <h3 className="font-semibold">
              {transfer || preview?.transfer ? t('结转凭证', 'Closing voucher') : t('损益结转预览', 'Closing preview')}
            </h3>
            {transfer && (
              <Button variant="link" className="p-0 h-auto" onClick={() => go('journal', transfer.id)}>
                {transfer.number ?? t('查看凭证', 'Open voucher')}
                <Icon icon={ArrowRightIcon} />
              </Button>
            )}
          </div>
          <Table className="text-[13px]">
            <TableHeader className="bg-muted/60">
              <TableRow>
                <TableHead>{t('科目', 'Account')}</TableHead>
                <TableHead className="text-right">{t('借方', 'Debit')}</TableHead>
                <TableHead className="text-right">{t('贷方', 'Credit')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(preview?.rows ?? transfer?.entries ?? (typeof state.remaining === 'number' ? [] : state.remaining)).map(
                (r, i) => (
                  <TableRow key={i}>
                    <TableCell>
                      {preview?.rows[i]?.name ?? book.accounts.find((a) => a.code === r.code)?.name ?? r.code}{' '}
                      {'aux' in r ? r.aux : null}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.debit ? money(r.debit) : '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.credit ? money(r.credit) : '—'}</TableCell>
                  </TableRow>
                )
              )}
            </TableBody>
          </Table>
          <div className="p-4 space-y-3">
            <div className="flex justify-between gap-2 font-semibold">
              <span>{t('本月利润', 'Monthly profit')}</span>
              <span>{money(s.profit)}</span>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">
              {t(
                '按已记账发生额取数。结转凭证进入账簿，不重复计入利润表。未发生损益的月份无需生成结转凭证。',
                'Based on posted entries. Closing entries are excluded from profit. Skip transfer if there is no activity.'
              )}
            </p>
          </div>
        </section>
      </div>
      {confirm && (
        <Confirm
          locale={locale}
          close={() => set(null)}
          heading={confirm === 'closing' ? t('确认结转损益', 'Transfer earnings') : t('确认结账', 'Close period')}
          approve={confirm === 'closing' ? t('生成并送审', 'Create & submit') : t('锁定本期', 'Lock period')}
          action={async () => {
            if ((await run({ type: confirm })) && confirm === 'closing') go('review')
          }}
        >
          {book.company} · {period.id} ·{' '}
          {confirm === 'closing'
            ? t(
                '生成一张损益结转凭证并交给复核人。之后停止本月普通制证，请先确认业务已完整。',
                'Create a closing voucher and submit for review. This stops ordinary posting.'
              )
            : book.team
              ? t(
                  '由本账管理员签署并锁定本期，余额自动结转。',
                  'The administrator will lock this period and carry balances forward.'
                )
              : t(
                  '模拟主管陈岚签署。本期凭证将锁定，余额自动承接至后续期间。',
                  'Simulate approval by Chen Lan. Entries will be locked and balances carried forward.'
                )}
        </Confirm>
      )}
    </div>
  )
}
