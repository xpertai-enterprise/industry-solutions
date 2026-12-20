import { useState } from 'react'
import { Button } from '@xpert-ai/shadcn-ui'
import { Choose, Confirm, tr } from './shared'
import { Field, Grid, Stats } from './operations-ui'
import { posted, parseAmount, money, decimal, value, profitAccount } from '../domain/ledger'
import { postingLines } from '../domain/report-run'
import { carriedTotals, effectiveFormulas, priorEligible, projectOf } from '../domain/controls'
import { monthEnd } from '../domain/book'
import type { FinanceProps } from './view-types'
import { download } from './cashbook.forms'
import { csv } from './reports.model'

export function Controls(props: FinanceProps) {
  const { book, period, run, go, locale } = props,
    t = tr(locale)
  const [view, tab] = useState(book.active ? 'projects' : 'ytd')
  const [tag, change] = useState(''),
    [project, setProject] = useState('')
  const [name, enter] = useState(''),
    [expression, setExpr] = useState('-5001-5401'),
    [basis, note] = useState('')
  const [formula, show] = useState('')
  const [legacy, choose] = useState(''),
    [reason, explain] = useState(''),
    [ask, confirm] = useState(false)
  const [opening, set] = useState(() =>
    Object.fromEntries((book.controls?.prior?.rows ?? []).map((r) => [r.code, [decimal(r.debit), decimal(r.credit)]]))
  )
  const list = postingLines([period]).filter(
    (r) =>
      r.voucher.kind !== 'closing' &&
      r.voucher.kind !== 'reversal' &&
      !period.vouchers.some((v) => v.corrects === r.voucher.id)
  )
  const rowKey = (r: (typeof list)[number]) => r.voucher.id + '#' + r.index
  const selected = list.find((r) => rowKey(r) === tag) ?? list[0]
  const inactive = !book.active || period.status !== 'open' || period.vouchers.some((v) => v.kind === 'closing')
  const canManage = !book.team?.as
  const code = (n: string) => n + ' ' + (book.accounts.find((a) => a.code === n)?.name ?? '')
  const prior = book.periods
    .filter((p) => p.status === 'closed' && p.id < period.id)
    .flatMap(posted)
    .filter((v) => priorEligible(book, v))
  const totals = carriedTotals(book, period)
  const yearly = totals.reduce((n, r) => n + (profitAccount(r.account) ? r.credit - r.debit : 0), 0)
  const rows = Object.entries(opening)
    .map(([code, [d, c]]) => ({ code, debit: parseAmount(d ?? '') ?? -1, credit: parseAmount(c ?? '') ?? -1 }))
    .filter((x) => x.credit || x.debit)
  const dr = rows.reduce((n, r) => n + r.debit, 0),
    cr = rows.reduce((n, r) => n + r.credit, 0)
  const priorOpen = !book.active && canManage && !period.id.endsWith('-01')
  const formulas = effectiveFormulas(book, period)
  const trimmed = expression.replaceAll(' ', '')
  const valid = /^[+-]?\d{4,8}([+-]\d{4,8})*$/.test(trimmed)
  const terms = Array.from(trimmed.matchAll(/([+-]?)(\d+)/g), (m) => ({
    code: m[2],
    factor: m[1] === '-' ? (-1 as const) : (1 as const)
  }))
  const link = (id: string, label?: string) => (
    <Button size="sm" variant="link" onClick={() => go('journal', id)}>
      {label ?? id}
    </Button>
  )
  const current = formulas.find((f) => f.name === formula) ?? formulas[0]
  const empty = t('暂无匹配记录', 'No records')
  const col = (a: string, b: string) => t(a, b)
  const label = [
    t('科目', 'Account'),
    t('启用前借方', 'Prior debits'),
    t('启用前贷方', 'Prior credits'),
    t('本年借方', 'YTD debit'),
    t('本年贷方', 'YTD credit')
  ]
  return (
    <div className="gl-work">
      <Stats
        data={[
          [t('本年累计利润', 'YTD profit'), money(yearly)],
          [
            t('已分配项目', 'Projects'),
            new Set(list.map((r) => projectOf(book, r.voucher, r.index)).filter(Boolean)).size
          ],
          [t('有效管理公式', 'Active definitions'), formulas.length],
          [t('启用月', 'First month'), book.periods[0].id]
        ]}
      />
      <div className="gl-toolbar">
        {[
          ['projects', t('分录与项目', 'Projects')],
          ['ytd', t('年内累计', 'YTD movements')],
          ['formula', t('报表公式', 'Reporting rules')],
          ['adjust', t('跨期调整', 'Prior adjustments')]
        ].map(([id, label]) => (
          <Button key={id} size="sm" variant={view === id ? 'default' : 'outline'} onClick={() => tab(id)}>
            {label}
          </Button>
        ))}
      </div>
      {view === 'projects' && (
        <section className="gl-panel">
          <h2>{t('给已记账分录分配项目', 'Assign projects to posted lines')}</h2>
          <p>
            {t(
              '项目仅影响管理分析，不改凭证内容和签署。结转后锁定，未分配项单列。',
              'Analysis only. Signed vouchers stay unchanged. Unassigned lines stay visible.'
            )}
          </p>
          {selected && (
            <div className="gl-toolbar">
              <Choose
                label={t('分录行', 'Entry')}
                value={rowKey(selected)}
                choices={list.map((r) => [
                  rowKey(r),
                  r.voucher.number +
                    ' · ' +
                    r.voucher.summary +
                    ' · ' +
                    code(r.entry.code) +
                    ' · ' +
                    money(value(r.entry))
                ])}
                change={(v) => {
                  change(v)
                  const r = list.find((x) => rowKey(x) === v)
                  setProject(r ? (projectOf(book, r.voucher, r.index) ?? '') : '')
                }}
              />
              <Field label={t('项目名称', 'Project')} value={project} set={setProject} />
              <Button
                disabled={inactive || !project.trim() || (!canManage && book.team?.as !== 'prepare')}
                onClick={() =>
                  void run({
                    type: 'controls',
                    op: { kind: 'project', voucher: selected.voucher.id, line: selected.index, project }
                  })
                }
              >
                {t('分配项目', 'Assign project')}
              </Button>
              <Button variant="outline" onClick={() => go('analysis')}>
                {t('前往管理报表', 'Open analysis')}
              </Button>
            </div>
          )}
          <Grid
            labels={[
              t('凭证', 'Journal'),
              t('摘要', 'Summary'),
              label[0],
              t('辅助项', 'Dimension'),
              t('借减贷', 'Net debit'),
              t('项目', 'Project')
            ]}
            rows={list.map((r) => {
              const tag = projectOf(book, r.voucher, r.index)
              return [
                link(r.voucher.id, r.voucher.number),
                r.voucher.summary,
                code(r.entry.code),
                r.entry.aux ?? '—',
                money(value(r.entry)),
                tag ? (
                  <div className="flex gap-1 items-center">
                    {tag}
                    {!inactive && (canManage || book.team?.as === 'prepare') && (
                      <Button
                        size="sm"
                        variant="link"
                        onClick={() =>
                          void run({
                            type: 'controls',
                            op: { kind: 'project', voucher: r.voucher.id, line: r.index, project: null }
                          })
                        }
                      >
                        {t('移除', 'Clear')}
                      </Button>
                    )}
                  </div>
                ) : (
                  t('未分配', 'Unassigned')
                )
              ]
            })}
            empty={empty}
          />
        </section>
      )}
      {view === 'ytd' && (
        <section className="gl-panel">
          <h2>{t('年内累计发生额 · 剔除系统结转', 'Year-to-date movements · Excludes closing')}</h2>
          <p>
            {t(
              '年中启用前，按科目登记本年此前各月累计借贷发生额。金额只计入本页累计分析，不改启用期初余额。',
              'Enter prior movements before midyear activation. These YTD comparatives never change opening balances.'
            )}
          </p>
          <div className="gl-toolbar">
            {priorOpen ? (
              <>
                <Field label={t('来源报表', 'Source report')} value={basis} set={note} />
                <span>
                  {t('借贷差额', 'Gap')} {money(dr - cr)}
                </span>
                <Button
                  disabled={dr !== cr || !basis.trim() || rows.some((r) => r.debit < 0 || r.credit < 0)}
                  onClick={() => void run({ type: 'controls', op: { kind: 'prior', basis, rows } })}
                >
                  {t('保存累计发生额', 'Save prior movements')}
                </Button>
              </>
            ) : (
              <span>{book.controls?.prior?.basis ?? '—'}</span>
            )}
            <Button
              variant="outline"
              disabled={props.canExport === false}
              onClick={() =>
                void download(
                  props,
                  csv([
                    label,
                    ...totals.map((r) => [
                      code(r.account.code),
                      ...[r.previousDebit, r.previousCredit, r.debit, r.credit].map(decimal)
                    ])
                  ]),
                  'year-movements'
                )
              }
            >
              {t('导出累计表', 'Download YTD')}
            </Button>
          </div>
          <Grid
            labels={label}
            rows={totals.map((r) => {
              const a = r.account.code
              return [
                code(a),
                ...[0, 1].map((i) =>
                  priorOpen ? (
                    <Field
                      key={i}
                      type="money"
                      label={a + ' ' + label[i + 1]}
                      value={opening[a]?.[i] ?? ''}
                      set={(v) => {
                        const pair = [...(opening[a] ?? ['', ''])]
                        pair[i] = v
                        set({ ...opening, [a]: pair })
                      }}
                    />
                  ) : (
                    money(i ? r.previousCredit : r.previousDebit)
                  )
                ),
                money(r.debit),
                money(r.credit)
              ]
            })}
            empty={empty}
          />
        </section>
      )}
      {view === 'formula' && (
        <section className="gl-panel">
          <h2>{t('管理报表行 · 按生效期间保留版本', 'Management rows · Effective versions')}</h2>
          <p>
            {t(
              '输入科目编码与加减号，借方为正，贷方为负。例如 -5001-5401 表示主营收入减成本。只取本期已过账业务行，不改变法定报表。',
              'Combine account codes with + or −. Debits are positive. Posted activity only, excluding closing.'
            )}
          </p>
          {canManage && !inactive && (
            <div className="gl-toolbar">
              <Field label={t('行名称', 'Row name')} value={name} set={enter} />
              <Field label={t('计算式', 'Expression')} value={expression} set={setExpr} />
              <Field label={t('制度与依据', 'Policy reference')} value={basis} set={note} />
              <Button
                disabled={!valid || !name.trim() || !basis.trim()}
                onClick={() => void run({ type: 'controls', op: { kind: 'formula', terms, name, basis } })}
              >
                {t('保存新版本', 'Save version')}
              </Button>
            </div>
          )}
          <Grid
            labels={[
              t('报表行', 'Row'),
              t('版本', 'Version'),
              t('生效月', 'Applies from'),
              t('依据', 'Basis'),
              t('计算式', 'Expression'),
              t('当期金额', 'Amount')
            ]}
            rows={formulas.map((f) => [
              <Button variant="link" onClick={() => show(f.name)}>
                {f.name}
              </Button>,
              f.version,
              f.start,
              f.basis,
              f.terms.map((i) => (i.factor > 0 ? '+' : '-') + i.code).join(''),
              money(f.amount)
            ])}
            empty={empty}
          />
          {current && (
            <>
              <h2>
                {current.name} · {t('取数明细', 'Sources')}
              </h2>
              <Grid
                labels={[t('凭证', 'Voucher'), label[0], t('贡献金额', 'Contribution')]}
                rows={current.lines.map((r) => [link(r.voucher.id, r.voucher.number), code(r.code), money(r.amount)])}
                empty={empty}
              />
            </>
          )}
        </section>
      )}
      {view === 'adjust' && (
        <section className="gl-panel">
          <h2>{t('跨期调整草稿', 'Prior-period adjustment draft')}</h2>
          <p>
            {t(
              '保留原签发报告，在当前月生成反向草稿。仅支持无资金、往来和子账关联的普通业务。确认前请核对适用期间与制度。',
              'Reverse an eligible prior journal in the current period. Check the applicable policy. No cash, settlement or subledger links.'
            )}
          </p>
          {!prior.length && (
            <p>
              {t(
                '暂无可调整的历史凭证。已调整及关联资金、往来或子账的业务不重复列出。',
                'No eligible prior entries. Already adjusted journals and linked business transactions are excluded.'
              )}
            </p>
          )}
          {prior.length > 0 && !inactive && canManage && (
            <div className="gl-toolbar">
              <Choose
                label={t('历史凭证', 'Prior journal')}
                value={legacy}
                choices={prior.map((v) => [v.id, v.date + ' · ' + v.number + ' · ' + v.summary])}
                change={choose}
              />
              <Field label={t('调整依据', 'Adjustment basis')} value={reason} set={explain} />
              <Button disabled={!prior.some((v) => v.id === legacy) || !reason.trim()} onClick={() => confirm(true)}>
                {t('生成调整草稿', 'Draft adjustment')}
              </Button>
            </div>
          )}
          <Grid
            labels={[col('原凭证', 'Original'), t('依据', 'Basis'), t('调整凭证', 'Adjustment')]}
            rows={(book.controls?.adjustments ?? []).map((a) => [
              link(a.source),
              a.reason,
              book.periods.some((m) => m.vouchers.some((v) => v.id === a.draft))
                ? link(a.draft)
                : t('已撤下', 'Removed')
            ])}
            empty={empty}
          />
          {ask && (
            <Confirm
              locale={locale}
              heading={t('在本期生成反向草稿？', 'Reverse in this month?')}
              approve={t('确认生成', 'Confirm')}
              close={() => confirm(false)}
              action={() =>
                void run({
                  type: 'controls',
                  op: { kind: 'adjust', reason, voucher: legacy, date: monthEnd(period.id) }
                })
              }
            >
              {legacy} · {reason}
            </Confirm>
          )}
        </section>
      )}
    </div>
  )
}
