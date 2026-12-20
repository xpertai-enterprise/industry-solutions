import { useState } from 'react'
import { Button } from '@xpert-ai/shadcn-ui'
import { Choose, Partner, tr, Confirm } from './shared'
import { money, parseAmount } from '../domain/ledger'
import { afterDays, openItems, partnersAt, settlementCodes } from '../domain/operations'
import { Aging, OpeningSplit, Register } from './operations-register'
import { Field, Grid, Stats } from './operations-ui'
import type { FinanceProps } from './view-types'

export function Settlement(p: FinanceProps) {
  const { book, period, locale, run, go } = p,
    t = tr(locale)
  const [code, setCode] = useState('1122'),
    [party, setParty] = useState(''),
    [payment, select] = useState(''),
    [editing, edit] = useState(''),
    [contract, sign] = useState(''),
    [due, date] = useState(''),
    [reason, basis] = useState(''),
    [explain, note] = useState(''),
    [reverse, undo] = useState('')
  const [parts, update] = useState<Record<string, string>>({})
  const [panel, show] = useState('')
  const writable = book.active && period.status === 'open' && !period.vouchers.some((v) => v.kind === 'closing')
  const all = openItems(book, period)
  const profiles = partnersAt(book, period)
  const names = [
    ...new Set([
      ...all.rows.filter((x) => x.code === code).map((x) => x.party),
      ...profiles
        .filter((r) => r.role === 'both' || r.role === book.accounts.find((a) => a.code === code)?.aux)
        .map((r) => r.party)
    ])
  ]
  const chosen = names.includes(party) ? party : names[0]
  const profile = profiles.find((r) => r.party === chosen)
  const entries = all.rows
    .filter((x) => x.party === chosen && x.code === code)
    .sort((a, b) => a.date.localeCompare(b.date))
  const documents = entries.filter((x) => !x.receipt)
  const ordinary = documents.filter((d) => !d.locked && !d.fx && d.remaining)
  const payments = entries.filter((x) => x.receipt && x.remaining > 0)
  const available = payments.filter((x) => !x.locked)
  const paid = available.find((r) => r.id === payment) ?? available[0]
  const item = documents.find((x) => x.id === editing)
  const outstanding = documents.reduce((n, d) => n + d.remaining, 0)
  const unassigned = payments.reduce((n, d) => n + d.remaining, 0)
  const slices = ordinary
    .filter((d) => d.remaining && parts[d.id]?.trim())
    .map((d) => ({ item: d.id, amount: parseAmount(parts[d.id]) ?? -1 }))
  const amount = slices.reduce((n, s) => n + s.amount, 0)
  const invalid = slices.some(
    (s) => s.amount <= 0 || s.amount > (documents.find((d) => d.id === s.item)?.remaining ?? 0)
  )
  const history = (book.operations?.allocations ?? []).filter(
    (a) => a.period <= period.id && entries.some((e) => e.id === a.payment)
  )
  const empty = t('本期没有相关记录', 'No items in this period')
  const reset = () => {
    show('')
    update({})
    select('')
    edit('')
    basis('')
    sign('')
    date('')
    note('')
    undo('')
  }
  const props = { p, entries, chosen, code, writable, close: reset }
  return (
    <div className="gl-work">
      <Partner locale={locale} role="accountant">
        {t(
          '我会按原始分录核对每笔清偿。已记账的收付款已经影响总账，分配只用来说明清了哪笔款。',
          'I trace settlements to their posted lines. Allocating a receipt does not post it again.'
        )}
      </Partner>
      <div className="gl-toolbar">
        <Choose
          label={t('往来科目', 'Account')}
          choices={settlementCodes.map((code) => [
            code,
            code + ' ' + (book.accounts.find((a) => a.code === code)?.name ?? '')
          ])}
          value={code}
          change={(v) => {
            setCode(v)
            setParty('')
            reset()
          }}
        />
        {!!chosen && (
          <Choose
            label={t('往来单位', 'Counterparty')}
            value={chosen}
            choices={names.map((n) => [n, n])}
            change={(v) => {
              setParty(v)
              reset()
            }}
          />
        )}
        <span className="gl-caption">
          {t('截至', 'As of')} {period.id} · {book.currency}
        </span>
        <Button size="sm" variant="outline" onClick={() => show('register')}>
          {t('客商档案', 'Counterparties')}
        </Button>
        {chosen && (
          <Button size="sm" variant="outline" onClick={() => show('aging')}>
            {t('账龄表', 'Aging')}
          </Button>
        )}
        {writable && entries.some((d) => d.opening) && (
          <Button size="sm" variant="outline" onClick={() => show('opening')}>
            {t('拆分期初', 'Split opening')}
          </Button>
        )}
      </div>
      {panel === 'register' && <Register {...props} />}
      {panel === 'aging' && <Aging {...props} />}
      {panel === 'opening' && <OpeningSplit {...props} />}
      <Stats
        data={[
          [t('未核销原单', 'Open charges'), money(outstanding)],
          [t('未分配清偿', 'Unallocated payments'), money(unassigned)],
          [t('账面净额', 'Net balance'), money(outstanding - unassigned)],
          [t('缺到期日或有冲突', 'Unknown or disputed dates'), documents.filter((d) => d.remaining && !d.due).length]
        ]}
      />
      <div className="gl-grid">
        <section className="gl-panel">
          <h2>{t('未清项与账龄', 'Open items & aging')}</h2>
          <Grid
            labels={[
              t('单据', 'Document'),
              t('发生日', 'Date'),
              t('账龄天数', 'Age (days)'),
              t('未清金额', 'Outstanding'),
              t('付款约定', 'Due date'),
              t('逾期天数', 'Days late')
            ]}
            empty={empty}
            rows={documents.map((d) => [
              d.voucherId ? (
                <Button size="sm" variant="link" onClick={() => go('journal', d.voucherId)}>
                  {d.label}
                </Button>
              ) : (
                d.label
              ),
              d.age === undefined ? '—' : d.date,
              d.age ?? '—',
              money(d.remaining),
              d.remaining ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    edit(d.id)
                    sign('')
                    date('')
                    note('')
                  }}
                >
                  {d.conflict ? t('约定冲突', 'Conflict') : (d.due ?? t('待确认', 'Unknown'))}
                </Button>
              ) : (
                t('已结清', 'Settled')
              ),
              d.remaining && d.late !== undefined && !unassigned ? d.late : '—'
            ])}
          />
          {item && (
            <div className="space-y-2 rounded-lg bg-muted/50 p-3">
              <b>
                {item.label} · {t('合同与到期日', 'Contract and due date')}
              </b>
              {item.contracts.map((c) => (
                <p key={c.id}>
                  {c.contract} · {c.due}
                </p>
              ))}
              {item.conflict && (
                <p className="gl-neg">
                  {t('日期不一致，请先核实合同版本。', 'Conflicting dates. Check the contract versions.')}
                </p>
              )}
              {writable && !item.locked && (
                <>
                  {profile && item.age !== undefined && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        sign(profile.source)
                        date(afterDays(item.date, profile.days))
                      }}
                    >
                      {t('按档案试算', 'Apply profile terms')} · {profile.reference} · {profile.days}
                      {t(' 天', ' d')}
                    </Button>
                  )}
                  <Field label={t('合同依据', 'Contract reference')} value={contract} set={sign} />
                  <Field type="date" label={t('约定付款日', 'Due date')} value={due} set={date} />
                  {item.conflict && <Field label={t('核实说明', 'Resolution evidence')} value={explain} set={note} />}
                  <Button
                    disabled={!contract.trim() || !due || (item.conflict && !explain.trim())}
                    onClick={async () => {
                      if (
                        await run({
                          type: 'operations',
                          op: item.conflict
                            ? { kind: 'resolve', item: item.id, contract, due, reason: explain }
                            : { kind: 'terms', item: item.id, contract, due }
                        })
                      )
                        edit('')
                    }}
                  >
                    {item.conflict ? t('确认有效约定', 'Resolve dates') : t('登记约定', 'Record terms')}
                  </Button>
                </>
              )}
            </div>
          )}
          <p>
            {t(
              '缺少约定或约定冲突的项目不判逾期。已收未分配时，先核实款项归属再联系客户。',
              'Do not infer overdue status without clear terms. Allocate receipts before following up.'
            )}
          </p>
        </section>
        <section className="gl-panel">
          <h2>{t('清偿分配', 'Allocate a payment')}</h2>
          {documents.some((r) => r.fx || r.locked) && (
            <Button variant="outline" onClick={() => go('fx', documents.find((r) => r.fx && r.remaining)?.id)}>
              {t('查看外币及结汇核销', 'Review foreign settlements')}
            </Button>
          )}
          {paid && writable && ordinary.length ? (
            <>
              <Choose
                label={t('清偿单据', 'Payment')}
                choices={available.map((d) => [d.id, d.date + ' · ' + d.label + ' · ' + money(d.remaining)])}
                value={paid.id}
                change={(v) => {
                  select(v)
                  update({})
                }}
              />
              <div className="gl-toolbar">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    let left = paid.remaining
                    const next: Record<string, string> = {}
                    for (const d of ordinary) {
                      const n = Math.min(left, d.remaining)
                      if (n > 0) next[d.id] = (n / 100).toFixed(2)
                      left -= n
                    }
                    update(next)
                  }}
                >
                  {t('按日期试分配', 'Preview oldest first')}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => update({})}>
                  {t('清空金额', 'Clear')}
                </Button>
              </div>
              {ordinary
                .filter((d) => d.remaining)
                .map((d) => (
                  <Field
                    key={d.id}
                    label={d.label + ' · ' + t('本次核销', 'Allocate')}
                    type="money"
                    value={parts[d.id] ?? ''}
                    set={(v) => update({ ...parts, [d.id]: v })}
                    hint={money(d.remaining)}
                  />
                ))}
              <Field label={t('核销依据', 'Allocation basis')} value={reason} set={basis} />
              <strong className={invalid || amount > paid.remaining ? 'gl-neg' : ''}>
                {invalid
                  ? t('请核对金额及单笔余额', 'Check amounts and balances')
                  : t('分配后剩余 ', 'Remainder ') + money(paid.remaining - amount)}
              </strong>
              <Button
                disabled={invalid || amount <= 0 || amount > paid.remaining || !reason.trim()}
                onClick={async () => {
                  if (
                    await run({
                      type: 'operations',
                      op: { kind: 'allocate', payment: paid.id, parts: slices, basis: reason }
                    })
                  )
                    reset()
                }}
              >
                {t('确认核销', 'Confirm allocation')}
              </Button>
            </>
          ) : (
            <p>
              {writable
                ? t('暂无可直接匹配的人民币原单和清偿。', 'No available CNY payments and charges to match.')
                : t('本期只读', 'Read only')}
            </p>
          )}
        </section>
      </div>
      <div className="gl-panel">
        <h2>{t('核销记录', 'Allocation history')}</h2>
        {!history.length && <p>{empty}</p>}
        {history.map((a) => (
          <div className="gl-row" key={a.id}>
            <div>
              {a.period} · {entries.find((e) => e.id === a.payment)?.label} →{' '}
              {a.parts.map((s) => entries.find((e) => e.id === s.item)?.label + ' ' + money(s.amount)).join(' / ')}
              <p>
                {a.basis} · {a.actor}
              </p>
            </div>
            {a.reversal && a.reversal.period <= period.id ? (
              <p>
                {t('已撤销', 'Reversed')} · {a.reversal.reason}
              </p>
            ) : (
              writable && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    edit('')
                    undo(a.id)
                    note('')
                  }}
                >
                  {t('撤销核销', 'Reverse allocation')}
                </Button>
              )
            )}
          </div>
        ))}
        {!!reverse && (
          <>
            <Field label={t('撤销原因', 'Reason')} value={explain} set={note} />
            <Button disabled={!explain.trim()} variant="outline" onClick={() => undo('!' + reverse)}>
              {t('核对撤销', 'Review reversal')}
            </Button>
          </>
        )}
        {reverse.startsWith('!') && (
          <Confirm
            locale={locale}
            heading={t('撤销这次分配？', 'Reverse allocation?')}
            approve={t('确认撤销', 'Confirm reversal')}
            close={() => undo('')}
            action={() =>
              void run({ type: 'operations', op: { kind: 'reverse', id: reverse.slice(1), reason: explain } })
            }
          >
            {explain}
          </Confirm>
        )}
      </div>
    </div>
  )
}
