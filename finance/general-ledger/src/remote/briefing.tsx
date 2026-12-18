import { Quote } from './Quote'
import { useState } from 'react'
import { FileTextIcon, Link02Icon, TickDouble01Icon } from '@hugeicons/core-free-icons'
import { Icon, Button, Input } from '@xpert-ai/shadcn-ui'
import type { FinanceProps } from './view-types'
import type { FinanceRole as Role } from '../lib/roles'
import { canRecordDecision, exposures, type Step } from '../domain/receivables'
import { money, statement } from '../domain/ledger'
import { Choose, Face, name, title, tr } from './shared'

export function Briefing(p: FinanceProps) {
  const { book, period, locale, go } = p,
    t = tr(locale)
  const rows = exposures(book, period)
  const [customer, set] = useState('')
  const [reason, edit] = useState('')
  const r = rows.find((item) => item.customer === customer) ?? rows[0]
  if (!r)
    return (
      <div className="fn-partner">
        <Face role="director" />
        <div>
          <strong>{name('director', locale)}</strong>
          <p className="mt-1">
            {t(
              '当前没有已确认的客户应收借方余额。出现未收款项后，我会发起对账建议。',
              'No posted customer debit balances. I will suggest reconciliation when open items appear.'
            )}
          </p>
        </div>
      </div>
    )
  const cash = statement(book, period).bank
  const step = r.current?.step
  const done = step === 'adopt' || step === 'defer'
  const send = async (step: Step) => {
    if (
      await p.run({
        type: 'decision',
        step,
        customer: r.customer,
        basis: r.basis,
        note: step === 'adopt' || step === 'defer' ? reason : ''
      })
    )
      edit('')
  }
  const proof = (
    <div className="flex flex-wrap gap-2 mt-2">
      {p.quote && <Quote p={p} selection={{ kind: 'receivables', customer: r.customer }} />}
      <Button size="xs" variant="outline" onClick={() => go('ledger', 'aux:1122')}>
        <Icon icon={Link02Icon} />
        {t('辅助账', 'Subledger')}
      </Button>
      {r.origins.map((v) => (
        <Button size="xs" key={v.id} title={v.summary} variant="outline" onClick={() => go('journal', v.id)}>
          {v.period} · {v.number}
        </Button>
      ))}
    </div>
  )
  // Only the offline training session stages role-play steps. A live team speaks in the native group.
  if (p.quote)
    return (
      <section className="fn-card p-4 space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="font-semibold mr-auto">{t('客户应收核对', 'Receivables review')}</h2>
          <Choose
            label={t('核对客户', 'Customer')}
            value={r.customer}
            choices={rows.map((a) => [a.customer, a.customer])}
            change={set}
            cls="min-w-0 max-w-56"
          />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            [t('期初', 'Opening'), money(r.opening)],
            [t('本期借方', 'Debits'), money(r.debit)],
            [t('本期贷方', 'Credits'), money(r.credit)],
            [t('期末未收', 'Outstanding'), money(r.balance)]
          ].map(([label, value]) => (
            <div key={label}>
              <div className="text-xs text-muted-foreground">{label}</div>
              <strong className="tabular-nums">{value}</strong>
            </div>
          ))}
        </div>
        {proof}
        <p className="text-xs text-muted-foreground">
          {t(
            '在财务部群聊中引用客户后，@林溪核对往来，或打开凭证后引用给顾言。群成员都能看到回复。',
            'In the Finance group, quote a customer for Lin Xi or a voucher for Gu Yan. All group members can see replies.'
          )}
        </p>
      </section>
    )
  function note(role: Role, body: string, detail?: React.ReactNode) {
    return (
      <div className="flex items-start gap-3" key={role}>
        <Face role={role} size={33} />
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap gap-2 items-baseline">
            <b className="font-semibold">{name(role, locale)}</b>
            <span className="text-xs text-muted-foreground">{title(role, locale)}</span>
          </div>
          <p className="mt-1 text-[13px] leading-6 break-words">{body}</p>
          {detail}
        </div>
      </div>
    )
  }
  const options: Step[] = ['assign', 'reconcile', 'verify', 'analyze', 'adopt', 'defer']
  const recorded = (kind: Step) =>
    period.decisions?.some((d) => d.customer === r.customer && d.basis === r.basis && d.step === kind)
  const action = {
    assign: t('交办应收核对', 'Assign reconciliation'),
    reconcile: t('归集应收明细', 'Reconcile movements'),
    verify: t('复核账面依据', 'Review evidence'),
    analyze: t('测算回款情景', 'Model collection'),
    adopt: t('同意并拟对账函', 'Draft reconciliation letter'),
    defer: t('暂缓跟进', 'Defer')
  }
  return (
    <section className="fn-card overflow-hidden">
      <div className="flex gap-3 items-center justify-between flex-wrap border-b bg-muted/40 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold text-[15px]">{t('经营议题 · 应收跟进', 'Decision · Receivables')}</h2>
          <span className="fn-state">
            {done
              ? step === 'adopt'
                ? t('已有草稿', 'Draft ready')
                : t('已暂缓', 'Deferred')
              : step === 'analyze'
                ? t('请主管决定', 'Awaiting decision')
                : step
                  ? t('协作中', 'In progress')
                  : t('待交办', 'Proposed')}
          </span>
        </div>
        <div className="flex gap-2 items-center min-w-0 max-w-full">
          <Choose
            label={t('核对客户', 'Customer')}
            value={r.customer}
            choices={rows.map((a) => [a.customer, a.customer])}
            change={(v) => {
              set(v)
              edit('')
            }}
            cls="min-w-0 max-w-48"
          />
          <strong className="shrink-0 tabular-nums">{money(r.balance)}</strong>
        </div>
      </div>
      <div className="grid gap-4 p-4">
        {r.stale && (
          <p className="text-sm text-destructive">
            {t(
              '应收或资金记录已变动，旧建议已失效。请依据最新记录重新交办。',
              'The basis changed. Assign a fresh review.'
            )}
          </p>
        )}
        {note(
          'director',
          t(
            '我建议先和' +
              r.customer +
              '核对应收余额 ' +
              money(r.balance) +
              '。林溪查分录，顾言看证据，程澄评估回款对资金的影响。',
            'Reconcile ' +
              r.customer +
              ' at ' +
              money(r.balance) +
              '. I propose a ledger check, independent evidence review and liquidity scenario.'
          )
        )}
        {recorded('reconcile') &&
          note(
            'accountant',
            t(
              '我从 1122 科目按客户归集。期初 ' +
                money(r.opening) +
                '，本月借方 ' +
                money(r.debit) +
                '，贷方 ' +
                money(r.credit) +
                '，余额 ' +
                money(r.balance) +
                '。',
              'Account 1122 opened at ' +
                money(r.opening) +
                '. Debits ' +
                money(r.debit) +
                ', credits ' +
                money(r.credit) +
                ', closing ' +
                money(r.balance) +
                '.'
            ),
            proof
          )}
        {recorded('verify') &&
          note(
            'reviewer',
            t(
              '我复算了期初和已记账分录，余额相符。当前没有合同约定的到期日，不能认定逾期。请先索取对账确认和付款安排。',
              'The ledger reconciles. No contractual due date is on file. Confirm the balance and payment terms before claiming arrears.'
            )
          )}
        {recorded('analyze') &&
          note(
            'analyst',
            t(
              '假设全额回款、其他收支不变，资金会从 ' +
                money(cash) +
                ' 增至 ' +
                money(cash + r.balance) +
                '，这笔回款不会再形成销售收入。该情景未入账。',
              'If collected in full, cash would move from ' +
                money(cash) +
                ' to ' +
                money(cash + r.balance) +
                ' with no further sales income. This scenario is unposted.'
            )
          )}
        {(step === 'analyze' || done) && (
          <div className="rounded-lg bg-muted/60 p-3 text-[13px] leading-6">
            <strong>
              {name('director', locale)} · {t('建议先对账，暂不催款', 'Reconcile first')}
            </strong>
            <p>
              {t(
                '建议由林溪起草对账函。若有未入账的银行回单，先让经办人核实。',
                'Have Lin Xi prepare a statement request. Verify any unposted receipts first.'
              )}
            </p>
            {done && (
              <p className="break-words mt-1">
                <Icon icon={TickDouble01Icon} size={15} className="inline mr-2" />
                {t('主管决定', 'Decision')} · {r.current?.note}
              </p>
            )}
          </div>
        )}
        {step === 'adopt' && (
          <div className="rounded-lg p-4 border leading-6 text-sm">
            <b>
              <Icon icon={FileTextIcon} size={16} className="inline mr-2" />
              {name('accountant', locale)} · {t('对账函草稿，未发送', 'Draft only, not sent')}
            </b>
            <p className="mt-2 break-words">
              {t(
                r.customer +
                  '，您好。我司 ' +
                  book.company +
                  ' 核对至 ' +
                  period.id +
                  ' 月末的账面应收余额为 ' +
                  money(r.balance) +
                  '。请协助核对余额及预计付款安排，若已支付，烦请提供回款凭据供我们查核。谢谢。',
                'Dear ' +
                  r.customer +
                  ', our records at ' +
                  book.company +
                  ' show ' +
                  money(r.balance) +
                  ' outstanding at ' +
                  period.id +
                  ' month-end. Please confirm your balance and expected payment date, or provide remittance details if already paid.'
              )}
            </p>
          </div>
        )}
        {step !== 'adopt' && (
          <Input
            aria-label={t('决策依据', 'Rationale')}
            placeholder={t('填写主管决策依据，例如先与业务负责人核实付款条件', 'Record why you approve or defer')}
            value={reason}
            onChange={(e) => edit(e.target.value)}
          />
        )}
        <div className="flex flex-wrap gap-2 items-center">
          {options
            .filter((kind) => canRecordDecision(r.current, kind))
            .map((kind) => (
              <Button
                key={kind}
                variant={kind === 'adopt' ? 'default' : 'outline'}
                size="sm"
                disabled={(kind === 'adopt' || kind === 'defer') && !reason.trim()}
                onClick={() => send(kind)}
              >
                {action[kind]}
              </Button>
            ))}
          <Button variant="link" size="sm" onClick={() => go('audit')}>
            {t('查看协作记录', 'View activity')}
          </Button>
          <span className="text-xs text-muted-foreground">
            {t('模拟协作 · 不变更账簿，不对外发送', 'Simulation only. No posting or delivery.')}
          </span>
        </div>
      </div>
    </section>
  )
}
