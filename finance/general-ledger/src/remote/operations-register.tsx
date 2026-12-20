import { useState } from 'react'
import { Button } from '@xpert-ai/shadcn-ui'
import { Choose, tr } from './shared'
import type { FinanceProps } from './view-types'
import { Field, Grid } from './operations-ui'
import { aging, openingsAt, partnersAt, type Item, type PartnerProfile } from '../domain/operations'
import { money, decimal, parseAmount } from '../domain/ledger'
import { monthEnd } from '../domain/book'
import { csv } from './reports.model'
import { download } from './cashbook.forms'

type Props = { p: FinanceProps; entries: Item[]; chosen?: string; code: string; writable: boolean; close: () => void }
const roles = ['customer', 'supplier', 'both'] as const
export function Register({ p, chosen, code, writable, close }: Props) {
  const { locale, book, period } = p,
    t = tr(locale)
  const profiles = partnersAt(book, period)
  const [creating, create] = useState(!chosen)
  const current = profiles.find((r) => r.party === chosen)
  const [party, set] = useState(chosen ?? '')
  const [role, select] = useState<PartnerProfile['role']>(
    current?.role ?? (book.accounts.find((a) => a.code === code)?.aux === 'supplier' ? 'supplier' : 'customer')
  )
  const [reference, ref] = useState(current?.reference ?? ''),
    [days, count] = useState(String(current?.days ?? 30)),
    [source, note] = useState(current?.source ?? '')
  const labels = { supplier: t('供应商', 'Supplier'), customer: t('客户', 'Customer'), both: t('双向往来', 'Both') }
  return (
    <section className="gl-panel">
      <div className="gl-toolbar">
        <h2>
          {t('客商档案', 'Counterparties')} · {profiles.length}
        </h2>
        {writable && chosen && !creating && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              create(true)
              set('')
              ref('')
              count('30')
              note('')
            }}
          >
            {t('新增客商', 'New counterparty')}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={close}>
          {t('收起', 'Close')}
        </Button>
      </div>
      {writable && (
        <>
          <div className="op-fields">
            <Field label={t('客商名称', 'Name')} disabled={!creating} value={party} set={set} />
            <Field label={t('客商编码', 'Reference')} value={reference} set={ref} />
            <div className="gl-field">
              {t('身份', 'Role')}
              <Choose
                label={t('客商身份', 'Counterparty role')}
                choices={roles.map((r) => [r, labels[r]])}
                value={role}
                change={(v) => {
                  const r = roles.find((k) => v === k)
                  if (r) select(r)
                }}
              />
            </div>
            <Field label={t('约定账期（天）', 'Payment terms (days)')} value={days} set={count} />
            <Field label={t('合同或条件依据', 'Contract or terms')} value={source} set={note} />
          </div>
          <div className="gl-toolbar">
            <Button
              disabled={
                !party.trim() || !source.trim() || !reference.trim() || !/^\d{1,4}$/.test(days) || Number(days) > 3650
              }
              onClick={async () => {
                if (
                  await p.run({
                    type: 'operations',
                    op: {
                      kind: 'partner',
                      party,
                      role,
                      reference,
                      days: Number(days),
                      source,
                      prior: creating ? undefined : current?.id
                    }
                  })
                )
                  close()
              }}
            >
              {t('保存档案', 'Save profile')}
            </Button>
            <p>
              {t(
                '以辅助核算名称匹配。账期用于试算单据到期日，需核对后逐笔确认。',
                'Match by exact dimension name. Check each proposed due date before recording it.'
              )}
            </p>
          </div>
        </>
      )}
      <Grid
        empty={t('暂无已登记客商', 'No saved counterparties')}
        labels={[
          t('编码', 'Ref'),
          t('客商', 'Name'),
          t('身份', 'Role'),
          t('账期天数', 'Days'),
          t('依据', 'Basis'),
          t('更新期间', 'Updated')
        ]}
        rows={profiles.map((r) => [r.reference, r.party, labels[r.role], r.days, r.source, r.period])}
      />
    </section>
  )
}
const empty = () => ({ ref: '', date: '', due: '', amount: '' })
export function OpeningSplit({ p, entries, close }: Props) {
  const { locale, book, period } = p,
    t = tr(locale)
  const roots = [...new Set(entries.flatMap((r) => (r.opening ? [r.opening] : [])))]
  const [idx, pick] = useState(roots[0]),
    [basis, note] = useState('')
  const originals = entries.filter((r) => r.opening === idx)
  const current = openingsAt(book, period).get(idx)
  const total = originals.reduce((n, i) => n + i.amount, 0)
  const initial = (id: string) =>
    entries
      .filter((r) => r.opening === id && r.age !== undefined)
      .map((r) => ({ ref: r.label, date: r.date, due: r.due ?? '', amount: decimal(r.amount) }))
  const seed = (id: string) => (initial(id).length ? initial(id) : [empty(), empty()])
  const [lines, set] = useState(() => seed(idx))
  const parts = lines.map((l) => ({ ...l, due: l.due || undefined, amount: parseAmount(l.amount) ?? 0 }))
  const delta = total - parts.reduce((n, l) => n + l.amount, 0)
  const locked = originals.some((r) => r.locked || r.fx || r.amount !== r.remaining)
  return (
    <section className="gl-panel">
      <div className="gl-toolbar">
        <h2>{t('期初原单明细', 'Opening documents')}</h2>
        <Choose
          label={t('期初行', 'Opening line')}
          value={idx}
          choices={roots.map((id) => [
            id,
            id + ' · ' + money(entries.filter((r) => r.opening === id).reduce((n, r) => n + r.amount, 0))
          ])}
          change={(v) => {
            pick(v)
            set(seed(v))
            note('')
          }}
        />
        <Button size="sm" variant="ghost" onClick={close}>
          {t('收起', 'Close')}
        </Button>
      </div>
      <p>
        {t(
          '按原始日期和业务单号拆分，不修改总账期初。重新保存会替换当前明细和约定，保留历史版本。发生日应早于 ',
          'Split by source date and reference. This replaces details and terms, preserving prior versions and GL. Use dates before '
        )}
        {book.periods[0].id}-01
      </p>
      {locked ? (
        <p>
          {t(
            '已有核销或外币处理，请先核实并撤销相关记录。',
            'Settle outstanding corrections and reverse linked operations first.'
          )}
        </p>
      ) : (
        <>
          {lines.map((l, i) => {
            const edit = (k: keyof typeof l, v: string) =>
              set(lines.map((row, j) => (j === i ? { ...row, [k]: v } : row)))
            return (
              <div className="op-fields" key={i}>
                <Field label={t('原单号 ', 'Reference ') + (i + 1)} value={l.ref} set={(v) => edit('ref', v)} />
                <Field
                  type="date"
                  label={t('发生日 ', 'Date ') + (i + 1)}
                  value={l.date}
                  set={(v) => edit('date', v)}
                />
                <Field
                  type="date"
                  label={t('到期日（选填） ', 'Due (optional) ') + (i + 1)}
                  value={l.due}
                  set={(v) => edit('due', v)}
                />
                <Field
                  type="money"
                  label={t('明细金额 ', 'Amount ') + (i + 1)}
                  value={l.amount}
                  set={(v) => edit('amount', v)}
                />
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={lines.length === 1}
                  onClick={() => set(lines.filter((_, j) => j !== i))}
                >
                  {t('移除', 'Remove')}
                </Button>
              </div>
            )
          })}
          <div className="gl-toolbar">
            <Button variant="outline" size="sm" disabled={lines.length >= 100} onClick={() => set([...lines, empty()])}>
              {t('新增明细', 'Add line')}
            </Button>
            <strong className={delta ? 'gl-neg' : ''}>
              {t('待分配差额 ', 'Difference ')}
              {money(delta)}
            </strong>
          </div>
          <Field label={t('拆分依据或更正原因', 'Evidence or correction reason')} value={basis} set={note} />
          <div className="gl-toolbar">
            <Button
              disabled={!!delta || !basis.trim() || parts.some((l) => !l.ref.trim() || !l.date || !l.amount)}
              onClick={async () => {
                if (
                  await p.run({
                    type: 'operations',
                    op: { kind: 'splitOpening', parts, basis, item: idx, prior: current?.id }
                  })
                )
                  close()
              }}
            >
              {t('保存期初明细', 'Save opening details')}
            </Button>
            {current?.kind === 'splitOpening' && (
              <Button
                variant="outline"
                disabled={!basis.trim()}
                onClick={async () => {
                  if (
                    await p.run({
                      type: 'operations',
                      op: { kind: 'restoreOpening', item: idx, prior: current.id, reason: basis }
                    })
                  )
                    close()
                }}
              >
                {t('恢复期初汇总行', 'Restore original opening')}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
export function Aging({ p, entries, chosen, close }: Props) {
  const t = tr(p.locale),
    date = monthEnd(p.period.id)
  const rows = entries.filter((r) => r.remaining > 0 && !r.receipt)
  const unknown = t('未知', 'Unknown')
  const bands = [unknown, '0–30', '31–60', '61–90', '91–180', '181–365', '366+']
  const unpaid = entries.some((r) => r.receipt && r.remaining)
  const labels = [
    t('客商', 'Name'),
    t('科目', 'Account'),
    t('单据', 'Document'),
    t('发生日', 'Date'),
    t('账龄天数', 'Age'),
    t('未清金额', 'Balance'),
    t('到期日', 'Due'),
    t('逾期天数', 'Overdue days')
  ]
  return (
    <section className="gl-panel">
      <div className="gl-toolbar">
        <h2>
          {t('账龄表', 'Aging')} · {chosen} · {date}
        </h2>
        {p.canExport !== false && (
          <Button
            variant="outline"
            size="sm"
            disabled={!rows.length}
            onClick={async () => {
              if (p.authorizeExport && !(await p.authorizeExport())) return
              download(
                p,
                csv([
                  labels,
                  ...rows.map((r) => [
                    r.party,
                    r.code,
                    r.label,
                    r.age === undefined ? unknown : r.date,
                    r.age?.toString() ?? unknown,
                    r.remaining,
                    r.due ?? unknown,
                    unpaid ? unknown : (r.late?.toString() ?? unknown)
                  ])
                ]),
                t('账龄表', 'Aging')
              )
            }}
          >
            {t('导出账龄表', 'Export aging')}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={close}>
          {t('收起', 'Close')}
        </Button>
      </div>
      <Grid labels={bands} rows={[aging(rows).map((b) => money(b.amount) + ' · ' + b.count)]} empty="—" />
      <p>
        {t(
          '按月末距发生日的天数分组，列示未核销原单金额和笔数。未拆分的期初账龄未知。存在未分配收付款时，暂不判逾期。',
          'Open charges by days since issue, amount and count at month end. Undated openings have unknown age. Unallocated payments defer overdue conclusions.'
        )}
      </p>
    </section>
  )
}
