import { useState, type ReactNode } from 'react'
import { Button, Input, Label } from '@xpert-ai/shadcn-ui'
import { roles, type MemberRole } from '../domain/access'
import { money } from '../domain/ledger'
import { inspectPack, openingPack, reconciliation } from '../domain/handover'
import { Choose, Confirm, tr } from './shared'
import { Field, Grid, Stats } from './operations-ui'
import type { FinanceProps } from './view-types'
import type { Locale, Book } from '../domain/types'

const memberLabels: Record<MemberRole, [string, string]> = {
  sign: ['结账签发', 'Close & publish'],
  prepare: ['制单', 'Prepare'],
  review: ['复核', 'Review'],
  post: ['记账', 'Post'],
  cashier: ['出纳', 'Cashier'],
  viewer: ['老板 · 仅签发汇总', 'Owner · Signed totals only']
}
export function CollaborationCode({ locale, code }: { locale: Locale; code: string }) {
  const [visible, show] = useState(false),
    t = tr(locale)
  return (
    <div className="flex flex-wrap gap-2 items-center">
      <Button variant="outline" size="sm" onClick={() => show(!visible)}>
        {t('我的协作码', 'My member code')}
      </Button>
      {visible && (
        <Input
          className="max-w-[310px] font-mono text-xs"
          readOnly
          aria-label={t('本组织协作码', 'Member code')}
          value={code}
          onFocus={(e) => e.target.select()}
        />
      )}
    </div>
  )
}
export function Viewer({
  book,
  books,
  select,
  locale,
  collaborationCode,
  children,
  add
}: FinanceProps & { books: Book[]; select: (id: string) => void; children: ReactNode; add: () => void }) {
  const t = tr(locale),
    published = book.team?.reports ?? []
  return (
    <div className="h-full overflow-auto p-5">
      <div className="gl-work max-w-5xl mx-auto">
        <div className="gl-toolbar">
          <strong className="text-lg">Xpert Finance</strong>
          <Choose
            label={t('切换账簿', 'Books')}
            value={book.id}
            change={select}
            choices={books.map((b) => [b.id, b.company + ' · ' + b.name])}
          />
          {collaborationCode && <CollaborationCode locale={locale} code={collaborationCode} />}
          <Button variant="outline" onClick={add}>
            {t('新建账簿', 'New book')}
          </Button>
        </div>
        <section className="gl-panel">
          <h2>{t('经营者视图 · 仅限已签发报表', 'Owner view · Signed summaries')}</h2>
          <Grid
            labels={[
              t('期间', 'Period'),
              t('收入', 'Revenue'),
              t('利润', 'Profit'),
              t('资金', 'Funds'),
              t('资产', 'Assets'),
              t('负债', 'Liabilities'),
              t('所有者权益', 'Equity')
            ]}
            rows={published.map(({ month, statement: s }) => [
              month,
              ...[s.revenue, s.profit, s.bank, s.assets, s.liabilities, s.equity].map(money)
            ])}
            empty={t('还没有已签发的报表', 'No signed statements')}
          />
        </section>
        {children}
      </div>
    </div>
  )
}

function TeamAccess({ locale, collaborationCode, book, run }: FinanceProps) {
  const t = tr(locale)
  const [rights, setRights] = useState<import('../domain/access').Rights>({
    originals: false,
    export: false,
    payroll: 'none',
    employee: ''
  })
  const [code, enter] = useState(''),
    [role, select] = useState<MemberRole>('viewer'),
    [expires, setDate] = useState(''),
    [pending, ask] = useState('')
  if (!collaborationCode) return null
  return (
    <section className="gl-panel">
      <h2>{t('成员与授权', 'Members & access')}</h2>
      <CollaborationCode code={collaborationCode} locale={locale} />
      {!book.team ? (
        <p>
          {t(
            '个人账保持私有。多人演练请新建空白账，勾选协作演练账。',
            'Personal books remain private. Choose shared practice when creating an empty book.'
          )}
        </p>
      ) : book.team.as ? (
        <p>
          {t('当前岗位', 'Your role')} · {t(...memberLabels[book.team.as])}
        </p>
      ) : (
        <>
          <p>
            {t(
              '成员在同一组织打开本页查看自己的协作码。除老板外，获授权岗位可查阅完整分录、银行流水和业务子账，含交易号及工资相关总账金额。原件、人员工资与导出均需单独授权。有效期按北京时间计算。',
              'Use the member code from the same organization. Staff roles see full journals, bank lines, transaction references and subledgers including payroll journal totals. Grant separate access for files, payslips and exports. Expiry uses Beijing time.'
            )}
          </p>
          <Field label={t('成员协作码', 'Member code')} value={code} set={(v) => enter(v.trim())} />
          <Choose
            label={t('授权岗位', 'Grant role')}
            value={role}
            choices={roles.map((r) => [r, t(...memberLabels[r])])}
            change={(v) => {
              const found = roles.find((r) => r === v)
              if (found) select(found)
            }}
          />
          {role !== 'viewer' && (
            <>
              <Choose
                label={t('凭证原件', 'Originals')}
                value={rights.originals ? 'yes' : 'no'}
                choices={[
                  ['no', t('不可见', 'Hidden')],
                  ['yes', t('允许查看', 'Read')]
                ]}
                change={(v) => setRights({ ...rights, originals: v === 'yes' })}
              />
              <Choose
                label={t('下载和导出', 'Downloads & exports')}
                value={rights.export ? 'yes' : 'no'}
                choices={[
                  ['no', t('禁用', 'Disabled')],
                  ['yes', t('允许', 'Allow')]
                ]}
                change={(v) => setRights({ ...rights, export: v === 'yes' })}
              />
              <Choose
                label={t('工资条范围', 'Payslip access')}
                value={rights.payroll}
                choices={[
                  ['none', t('不含个人明细', 'No details')],
                  ['all', t('全员明细', 'All employees')],
                  ['employee', t('指定员工', 'One employee')]
                ]}
                change={(v) =>
                  setRights({
                    ...rights,
                    payroll: v === 'employee' ? 'employee' : v === 'all' ? 'all' : 'none',
                    employee: ''
                  })
                }
              />
              {rights.payroll === 'employee' && (
                <Choose
                  label={t('授权工号', 'Employee')}
                  value={rights.employee}
                  choices={(book.payroll?.employees ?? []).map((e) => [e.code, e.code + ' · ' + e.name])}
                  change={(v) => setRights({ ...rights, employee: v })}
                />
              )}
            </>
          )}
          <Field type="date" label={t('有效至', 'Expires')} value={expires} set={setDate} />
          <Button
            disabled={
              !/^[a-f0-9]{32}$/.test(code) ||
              code === collaborationCode ||
              !expires ||
              (role !== 'viewer' && rights.payroll === 'employee' && !rights.employee)
            }
            onClick={() => ask('grant')}
          >
            {t('核对授权', 'Review grant')}
          </Button>
          {book.team.members.map((m) => (
            <div className="gl-row" key={m.code}>
              …{m.code.slice(-6)} · {t(...memberLabels[m.role])} · {m.expires}
              {m.rights?.export && t(' · 导出', ' · Export')}
              {m.rights?.originals && t(' · 原件', ' · Files')}
              {m.rights && m.rights.payroll !== 'none' && (m.rights.employee || t(' · 全员工资', ' · All payslips'))}
              <Button variant="outline" size="sm" onClick={() => ask(m.code)}>
                {t('撤权', 'Revoke')}
              </Button>
            </div>
          ))}
          {pending && (
            <Confirm
              locale={locale}
              heading={
                pending === 'grant'
                  ? t('授予或更新岗位？', 'Grant or replace access?')
                  : t('撤销成员权限？', 'Revoke access?')
              }
              approve={t('确认操作', 'Confirm')}
              close={() => ask('')}
              action={() =>
                void run({
                  type: 'access',
                  ...(pending === 'grant' && role !== 'viewer' ? { rights } : {}),
                  role: pending === 'grant' ? role : 'revoke',
                  expires: pending === 'grant' ? expires : '',
                  code: pending === 'grant' ? code : pending
                })
              }
            >
              {book.company} · {book.name} ·{' '}
              {pending === 'grant'
                ? code.slice(-6) +
                  ' · ' +
                  t(...memberLabels[role]) +
                  ' · ' +
                  expires +
                  (role === 'viewer'
                    ? ''
                    : (rights.export ? t(' · 允许导出', ' · Export') : '') +
                      (rights.originals ? t(' · 原件可见', ' · Files') : '') +
                      (rights.payroll === 'none'
                        ? ''
                        : rights.employee
                          ? ' · ' + rights.employee
                          : t(' · 全员工资', ' · All payslips')))
                : pending.slice(-6)}
            </Confirm>
          )}
        </>
      )}
    </section>
  )
}

export function Handover(p: FinanceProps) {
  const { locale, book, period, go, run, notify } = p,
    t = tr(locale)
  const [count, select] = useState('1'),
    [raw, read] = useState(''),
    [show, confirm] = useState(false)
  const last = book.periods.at(-1)!
  const report = reconciliation(book, period)
  const preview = raw ? inspectPack(raw, book, locale) : undefined
  const owner = !book.team?.as
  function download() {
    try {
      const url = URL.createObjectURL(new Blob([openingPack(book, period)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'finance-opening-' + period.id + '.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch {
      notify(t('导出失败，请核对签发状态及分录数量', 'Check publication status and entry count.'))
    }
  }
  return (
    <div className="gl-work">
      <Stats
        data={[
          [t('启用月份', 'Start month'), book.periods[0].id],
          [t('最后期间', 'Last month'), last.id],
          [t('账簿版本', 'Book revision'), 'v' + book.revision],
          [t('试算差额', 'Trial difference'), money(report.total)]
        ]}
      />
      <div className="gl-grid">
        <div className="space-y-4 min-w-0">
          <section className="gl-panel">
            <h2>{t('会计日历', 'Accounting calendar')}</h2>
            <p>
              {t(
                '续建从最后一个月向后排列。上期结账后自动开放下一期，不改动历史报告。',
                'New months follow the last period. Closing a period opens its successor without changing published results.'
              )}
            </p>
            <div className="gl-toolbar">
              {book.periods.map((per) => (
                <span key={per.id} className={per.status === 'open' ? 'gl-pill' : 'gl-caption'}>
                  {per.id} {per.published ? '✓' : ''}
                </span>
              ))}
            </div>
            {owner && (
              <div className="gl-toolbar">
                <Choose
                  label={t('续建期间数', 'Add periods')}
                  choices={['1', '3', '6', '12'].map((n) => [n, n + t(' 个月', ' months')])}
                  value={count}
                  change={select}
                />
                <Button
                  disabled={!book.active || book.periods.length + Number(count) > 120}
                  onClick={() => confirm(true)}
                >
                  {t('续建期间', 'Extend calendar')}
                </Button>
              </div>
            )}
            {show && (
              <Confirm
                locale={locale}
                heading={t('确认续建会计期间？', 'Extend the calendar?')}
                approve={t('确认续建', 'Extend')}
                close={() => confirm(false)}
                action={() => void run({ type: 'operations', op: { kind: 'extend', months: Number(count) } })}
              >
                {book.name} · {last.id} + {count}
              </Confirm>
            )}
          </section>
          <section className="gl-panel">
            <h2>{t('交接核对', 'Handover checks')}</h2>
            <Grid
              labels={[t('项目', 'Check'), t('待核数量', 'Count'), t('查看', 'View')]}
              empty=""
              rows={[
                [
                  t('往来未清行', 'Open items'),
                  report.open,
                  <Button size="sm" variant="link" onClick={() => go('settlement')}>
                    {t('查看核销', 'Settlements')}
                  </Button>
                ],
                [
                  t('银行未达与账内未达', 'Unmatched lines'),
                  report.bank.unmatchedBank + report.bank.unmatchedLedger,
                  <Button size="sm" variant="link" onClick={() => go('banking')}>
                    {t('查看对账', 'Reconciliation')}
                  </Button>
                ],
                [
                  t('原件待核', 'Originals to check'),
                  owner ? report.documents.pending : '—',
                  owner && (
                    <Button size="sm" variant="link" onClick={() => go('documents')}>
                      {t('查看原件', 'Originals')}
                    </Button>
                  )
                ],
                [
                  t('业务待处理', 'Pending transactions'),
                  report.subledger.pending,
                  <Button size="sm" variant="link" onClick={() => go('subledger')}>
                    {t('查看子账', 'Subledgers')}
                  </Button>
                ]
              ]}
            />
            <p>
              {t(
                '交接文件仅含已签发期间的科目及辅助余额，含往来名称。只用于相邻期间迁移，不含未清单据、权限或附件。导出前请核实范围。',
                'The file contains signed account and dimension balances, including party names. It excludes open documents, grants and files. Use only for the next month.'
              )}
            </p>
            {owner && book.active && (
              <Button
                variant="outline"
                disabled={!period.published || !!report.total || report.unclosed}
                onClick={download}
              >
                {t('导出期末余额', 'Export closing balances')}
              </Button>
            )}
            {owner && !book.active && (
              <>
                <Label className="gl-field">
                  {t('导入交接文件预检', 'Preview transfer file')}
                  <Input
                    type="file"
                    accept=".json"
                    onChange={async (e) => {
                      const file = e.target.files?.[0]
                      read('')
                      if (file && file.size <= 700000) {
                        try {
                          read(await file.text())
                        } catch {
                          notify(t('无法读取文件', 'Cannot read file'))
                        }
                      } else if (file) notify(t('文件超过 700 KB', 'File exceeds 700 KB'))
                    }}
                  />
                </Label>
                {preview?.error && <p role="alert">{preview.error}</p>}
                {preview?.body && (
                  <>
                    <p>
                      {preview.body.month} · {preview.body.entries.length} {t('行', 'lines')} ·{' '}
                      {money(preview.body.debit)} · SHA-256 {preview.digest.slice(0, 12)}…
                    </p>
                    <Grid
                      labels={[t('科目', 'Account'), t('辅助项', 'Dimension'), t('借方', 'Debit'), t('贷方', 'Credit')]}
                      rows={preview.body.entries.map((e) => [e.code, e.aux, money(e.debit), money(e.credit)])}
                      empty={t('空白余额', 'No balances')}
                    />
                    <Button
                      onClick={async () => {
                        if (
                          preview.body &&
                          (await run({ type: 'opening', entries: preview.body.entries, activate: false }))
                        )
                          go('opening')
                      }}
                    >
                      {t('暂存期初待审核', 'Save opening for review')}
                    </Button>
                  </>
                )}
              </>
            )}
          </section>
        </div>
        <TeamAccess {...p} />
      </div>
    </div>
  )
}
