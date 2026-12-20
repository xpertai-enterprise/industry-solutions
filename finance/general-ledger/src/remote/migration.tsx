import { useMemo, useRef, useState } from 'react'
import { Button, Input, Label } from '@xpert-ai/shadcn-ui'
import {
  exampleMigration,
  inspectMigration,
  migrationDiff,
  signedTransfer,
  missingOriginals
} from '../domain/migration'
import { balances, decimal, money } from '../domain/ledger'
import { sameOpening } from '../domain/opening'
import { Choose, Confirm, tr } from './shared'
import { Stats, Grid, Field } from './operations-ui'
import type { FinanceProps } from './view-types'

const metrics = {
  bank: ['货币资金', 'Cash and bank'],
  ar: ['应收账款', 'Receivables'],
  ap: ['应付账款', 'Payables'],
  assets: ['资产', 'Assets'],
  liabilities: ['负债', 'Liabilities'],
  equity: ['所有者权益', 'Equity'],
  profit: ['本期利润', 'Period profit'],
  cashChange: ['资金净变动', 'Cash change']
} as const
const limit = 524288
export function Migration(p: FinanceProps) {
  if (p.book.team?.as)
    return <p>{tr(p.locale)('仅账簿所有者可操作旧账迁移。', 'Only the book owner can manage legacy imports.')}</p>
  return <Workspace key={p.book.id + '-' + p.period.id} {...p} />
}

function Workspace(p: FinanceProps) {
  const { book, period, locale, go, run } = p,
    t = tr(locale)
  const [raw, set] = useState(''),
    [file, label] = useState(''),
    [error, fail] = useState(''),
    [page, tab] = useState('journals')
  const [review, note] = useState(''),
    [pending, ask] = useState<'stage' | 'load' | 'ack'>(),
    [month, select] = useState(period.id)
  const request = useRef(0)
  const start = book.periods[0].id
  const m = book.migration
  const available =
    !book.active &&
    !book.openingPreparedBy &&
    !book.opening.length &&
    !book.periods.some((q) => q.vouchers.length || q.sources.length) &&
    period.id === start
  const checked = useMemo(() => (raw && !m ? inspectMigration(book, raw, locale) : undefined), [book, raw, locale, m])
  const data = m?.data ?? checked?.data
  const digest = m?.digest ?? checked?.digest
  const eligible = !!data?.checks.find((q) => q.month === period.id)
  const batch = m?.batches.find((b) => b.month === period.id)
  const matched = !!m && sameOpening(m.data.opening, book.opening)
  const sign = m?.reviews.find((r) => r.month === period.id)
  const report = book.active && m && eligible && period.status !== 'future' ? migrationDiff(book, period) : []
  const lines = data?.journals.filter((j) => j.date.startsWith(month + '-')) ?? []
  const current = data?.journals.filter((j) => j.date.startsWith(period.id + '-')) ?? []
  const numbered =
    batch?.pairs.map((pair) => ({ ...pair, row: period.vouchers.find((v) => v.id === pair.voucher) })) ?? []
  const ready = !!batch && numbered.every((r) => r.row?.status === 'posted')
  const draft = numbered.find((r) => r.row?.status === 'draft' || r.row?.status === 'returned')
  const reviewed = numbered.find((r) => r.row?.status === 'pending' || r.row?.status === 'approved')
  const missing = missingOriginals(book, period)
  const difference = report.filter((r) => r.delta !== 0)
  const trial = report.length ? balances(book, period).reduce((n, r) => n + r.closing, 0) : 0
  const canLoad =
    !!m && matched && book.active && eligible && period.status === 'open' && !batch && !period.vouchers.length
  const canAck =
    !!m &&
    matched &&
    book.active &&
    ready &&
    period.published &&
    report.length > 0 &&
    !missing.length &&
    !difference.length &&
    !trial &&
    !sign
  const gap = data?.checks.some((c) => !book.periods.some((q) => q.id === c.month))
  const issue = error || checked?.error
  const reset = () => {
    request.current++
    set('')
    fail('')
    label('')
    select(period.id)
    tab('journals')
    ask(undefined)
  }
  const pick = async (f: File) => {
    reset()
    const token = request.current
    label(f.name)
    if (!f.size || f.size > limit) {
      fail(t('请选择不超过 512 KiB 的非空文件。', 'Choose a nonempty file up to 512 KiB.'))
      return
    }
    try {
      const content = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer())
      if (token === request.current) set(content)
    } catch {
      if (token === request.current) fail(t('请检查 UTF-8 文件编码。', 'Check UTF-8 file encoding.'))
    }
  }
  const sample = () => {
    reset()
    try {
      set(exampleMigration(start))
      label('example-' + start + '.json')
    } catch {
      fail(t('所选期间超出演练样例范围。', 'Period outside the example range.'))
    }
  }
  const saveExample = async (signed = false) => {
    if (p.canExport === false || (p.authorizeExport && !(await p.authorizeExport()))) return
    try {
      const href = URL.createObjectURL(
        new Blob([signed ? signedTransfer(book, period) : exampleMigration(start)], {
          type: 'application/json;charset=utf-8'
        })
      )
      const a = document.createElement('a')
      a.href = href
      a.download = (signed ? 'xpert-ledger-' + period.id + '-' : 'xpert-handoff-example-') + start + '.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(href), 15000)
    } catch {
      p.notify(
        signed
          ? t(
              '请核对签发状态、往来核销和调汇原单。仅支持连续 12 期以内、可复算关联的已签发业务。',
              'Check the 12-period limit, signed reports, settlement links and FX journals.'
            )
          : t('无法导出样例，请检查浏览器权限。', 'Cannot export the example. Check browser permissions.')
      )
    }
  }
  const submit = async () => {
    if (pending === 'stage' && checked?.data && available) {
      if (await run({ type: 'migration', op: { kind: 'stage', raw } })) reset()
    } else if (pending === 'load' && canLoad) {
      await run({ type: 'migration', op: { kind: 'load' } })
    } else if (pending === 'ack' && canAck && review.trim() && review.trim().length <= 100) {
      if (await run({ type: 'migration', op: { kind: 'ack', reason: review.trim() } })) note('')
    }
  }
  const empty = t('暂无记录', 'No records')
  return (
    <div className="gl-work">
      <section className="gl-panel">
        <div className="gl-toolbar">
          <h2>
            {t('迁移目标', 'Target book')} · {book.company} · {book.name}
          </h2>
          <span className="gl-pill">
            {m
              ? book.active
                ? t('已启用', 'Active')
                : t('期初待审核', 'Opening pending review')
              : t('源文件预检', 'File validation')}
          </span>
          {period.published && p.canExport !== false && (
            <Button variant="outline" size="sm" onClick={() => void saveExample(true)}>
              {t('导出已签发业务', 'Export signed activity')}
            </Button>
          )}
          {p.canExport !== false && (
            <Button className="ml-auto" size="sm" variant="outline" onClick={() => void saveExample()}>
              {t('导出迁移样例', 'Download example')}
            </Button>
          )}
        </div>
        {!m && (
          <>
            <p>
              {t(
                '仅用脱敏演练资料。选择与来源起始月相同、未暂存期初且没有示例业务的新空白账。预检仅读取文件，暂存后保留迁移清单。',
                'Use synthetic data in a new empty book with no sample entries or saved opening. Start months must match. Validation reads the file locally. Staging retains the manifest.'
              )}
            </p>
            {!available ? (
              <div className="gl-toolbar">
                <span>{t('当前账簿不符合迁入条件。', 'This book is unavailable for import.')}</span>
                <Button size="sm" onClick={() => go('setup')}>
                  {t('前往账簿管理', 'Manage books')}
                </Button>
              </div>
            ) : (
              <div className="gl-toolbar">
                <Label className="gl-field max-w-sm">
                  {t('选择迁移文件预检', 'Check migration file')}
                  <Input
                    type="file"
                    accept=".json,application/json"
                    aria-label={t('选择迁移文件预检', 'Check migration file')}
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      e.target.value = ''
                      if (f) void pick(f)
                    }}
                  />
                </Label>
                <Button size="sm" variant="outline" onClick={sample}>
                  {t('加载迁移样例', 'Load example')}
                </Button>
                {file && (
                  <Button size="sm" variant="ghost" onClick={reset}>
                    {t('清除预检', 'Clear preview')}
                  </Button>
                )}
              </div>
            )}
            {file && <span className="gl-caption">{file} · UTF-8 JSON · 512 KiB</span>}
            {issue && (
              <div role="alert" className="gl-neg">
                {issue}
              </div>
            )}
          </>
        )}
        {data && (
          <>
            <div className="gl-toolbar">
              <strong>{data.source}</strong>
              <span>
                {data.start} – {data.checks.at(-1)?.month} · CNY
              </span>
              {!m && <span className="gl-pill">{t('预检通过', 'Validation passed')}</span>}
            </div>
            <p className="break-all font-mono">SHA-256 · {digest}</p>
            <Stats
              data={[
                [t('期初行', 'Opening lines'), data.opening.length],
                [t('凭证', 'Vouchers'), data.journals.length],
                [t('附件摘要', 'Attachment hashes'), data.journals.reduce((n, j) => n + j.attachments.length, 0)],
                [t('未清项目', 'Outstanding items'), data.outstanding.length]
              ]}
            />
            <p>
              {t(
                '迁移月份按来源逐行核对，不能另增业务凭证或改动映射分录。',
                'Imported months use the mapped journals exactly. No extra activity or changes to source lines.'
              )}
            </p>
            {!!data.links?.length && (
              <p>
                {t('往来及汇兑关联', 'Settlement and FX links')} · {data.links.length} ·{' '}
                {t(
                  '请先在未清与附件中核对。有关联的月份需全选本月业务凭证一起记账，无凭证月在确认装载时恢复关联。',
                  'Verify these under Open items and files. Post all vouchers for each linked month together. Empty months restore links on load.'
                )}
                {batch?.replayed && <span className="gl-pill">{t('本月关联已恢复', 'Links restored this month')}</span>}
              </p>
            )}
            {gap && (
              <p>
                {t(
                  '来源月份超出当前日历，请启用后在账簿交接中续建期间。',
                  'Extend the calendar in Handover after activation to include all source periods.'
                )}
              </p>
            )}
            {!m ? (
              <div className="gl-toolbar">
                <Button disabled={!available} onClick={() => ask('stage')}>
                  {t('暂存迁移期初', 'Stage opening')}
                </Button>
                <p>
                  {t(
                    '请先逐项核实主体、科目、客商和期初。摘要只能校验文件内容。',
                    'Check entity, accounts, parties and opening balances. The digest only checks integrity.'
                  )}
                </p>
              </div>
            ) : !book.active ? (
              <div className="gl-toolbar">
                <Button onClick={() => go('opening')}>{t('前往期初审核', 'Review opening')}</Button>
                <p>
                  {t(
                    '完成审核并启用后，回到旧账迁移装载首月草稿。',
                    'Return here after approving the opening to load the first month.'
                  )}
                </p>
              </div>
            ) : !matched ? (
              <p role="alert" className="gl-neg">
                {t('当前期初与来源不一致，请停止迁移并核对。', 'Opening differs from the manifest. Stop and review.')}
              </p>
            ) : !eligible ? (
              <p>{t('当前期间不在迁移清单内，使用顶部会计期间切换。', 'Select a source month in the header.')}</p>
            ) : !batch ? (
              <div className="gl-toolbar">
                <Button disabled={!canLoad} onClick={() => ask('load')}>
                  {t('装载本月草稿', 'Load monthly drafts')} ({current.length})
                </Button>
                <p>
                  {!canLoad
                    ? t('请切换到无凭证的开放月。', 'Choose an open month without vouchers.')
                    : !current.length && data.links?.some((link) => link.month === period.id)
                      ? t(
                          '本月无业务凭证，装载时将恢复已核对的往来或外币关联。',
                          'No journals this month. Loading restores checked settlement and FX links.'
                        )
                      : t(
                          '仅新增草稿，核实后按正常流程送审记账。',
                          'Load drafts only. Review, approve and post them separately.'
                        )}
                </p>
              </div>
            ) : (
              <>
                <div className="gl-toolbar">
                  <b>
                    {period.id} · {t('已装载', 'Loaded')} {batch.pairs.length} · {t('已记账', 'Posted')}{' '}
                    {numbered.filter((r) => r.row?.status === 'posted').length}
                  </b>
                  {draft ? (
                    <Button onClick={() => go('journal', draft.voucher)}>
                      {t('核对草稿并送审', 'Review drafts and submit')}
                    </Button>
                  ) : reviewed ? (
                    <Button onClick={() => go('review', reviewed.voucher)}>
                      {t('前往复核记账', 'Approve and post')}
                    </Button>
                  ) : ready && !period.published ? (
                    <Button onClick={() => go(period.status === 'closed' ? 'reports' : 'close')}>
                      {period.status === 'closed'
                        ? t('前往签发', 'Publish statements')
                        : t('前往期末检查', 'Check close')}
                    </Button>
                  ) : null}
                </div>
                <Grid
                  labels={[t('来源号', 'Source'), t('凭证', 'Voucher'), t('状态', 'Status')]}
                  rows={numbered.map((r) => [
                    r.ref,
                    r.row ? (
                      <Button size="sm" variant="link" onClick={() => go('journal', r.voucher)}>
                        {r.row.number ?? r.row.summary}
                      </Button>
                    ) : (
                      '—'
                    ),
                    r.row
                      ? {
                          draft: t('草稿', 'Draft'),
                          pending: t('待复核', 'Pending'),
                          approved: t('待记账', 'Approved'),
                          returned: t('已退回', 'Returned'),
                          posted: t('已记账', 'Posted')
                        }[r.row.status]
                      : t('缺失', 'Missing')
                  ])}
                  empty={empty}
                />
              </>
            )}
          </>
        )}
      </section>
      {!!report.length && (
        <section className="gl-panel">
          <div className="gl-toolbar">
            <h2>
              {t('新旧账对照', 'Source vs target')} · {period.id}
            </h2>
            <span className="gl-pill">
              {period.published ? t('已签发口径', 'Published') : t('当前已记账口径', 'Posted to date')}
            </span>
          </div>
          <Grid
            labels={[t('项目', 'Metric'), t('旧账', 'Source'), t('新账', 'Target'), t('差额', 'Difference')]}
            rows={report.map((r) => [
              metrics[r.key][locale === 'zh-CN' ? 0 : 1],
              money(r.target),
              money(r.actual),
              <span className={r.delta ? 'gl-neg' : ''}>{money(r.delta)}</span>
            ])}
            empty={empty}
          />
          <strong>
            {t('试算差额 ', 'Trial difference ')}
            {money(trial)} · {t('未对平项目 ', 'Differences ')}
            {difference.length}
          </strong>
          {!!missing.length && (
            <p className="gl-neg">
              {t('缺已核查并分配的原件，请在结账前补齐。', 'Missing verified attachments. Link before closing.')}{' '}
              {missing.map((r) => r.ref + ' · ' + r.hash.slice(0, 10)).join(' / ')}
            </p>
          )}
          {sign ? (
            <p>
              {t('负责人已核对', 'Reviewed')} · {sign.actor} · v{sign.revision} · {sign.reason}
            </p>
          ) : (
            <>
              <p>
                {t(
                  '负责人核对前需完成全月记账、试算、报表签发和差异检查。请另核附件和未清明细。',
                  'Complete posting, trial, publication and reconciliation before acknowledgement. Verify attachments and outstanding items separately.'
                )}
              </p>
              <Field
                label={t('负责人核对依据', 'Review evidence')}
                value={review}
                set={(s) => note(s.slice(0, 100))}
                disabled={!canAck}
              />
              <Button className="justify-self-start" disabled={!canAck || !review.trim()} onClick={() => ask('ack')}>
                {t('负责人确认核对', 'Acknowledge reconciliation')}
              </Button>
            </>
          )}
        </section>
      )}
      {data && (
        <section className="gl-panel">
          <h2>{t('迁移清单', 'Manifest')}</h2>
          <div className="gl-toolbar">
            <Choose
              label={t('清单内容', 'Manifest view')}
              value={page}
              change={tab}
              choices={[
                ['journals', t('分录明细', 'Entries')],
                ['opening', t('期初明细', 'Opening')],
                ['mapping', t('映射清单', 'Mappings')],
                ['outstanding', t('未清与附件', 'Open items and files')],
                ['checks', t('逐月进度', 'Monthly progress')]
              ]}
            />
            {page === 'journals' && (
              <Choose
                label={t('清单月份', 'Preview month')}
                value={month}
                change={select}
                choices={data.checks.map((c) => [c.month, c.month])}
              />
            )}
          </div>
          {page === 'journals' && (
            <Grid
              labels={[
                t('来源号', 'Ref'),
                t('日期', 'Date'),
                t('摘要', 'Summary'),
                t('科目', 'Account'),
                t('辅助', 'Dimension'),
                t('借方', 'Debit'),
                t('贷方', 'Credit')
              ]}
              rows={lines.flatMap((j) =>
                j.entries.map((e) => [
                  j.ref,
                  j.date,
                  j.corrects
                    ? j.summary +
                      ' · ' +
                      (j.kind === 'reversal' ? t('冲回', 'Reverses') : t('重制', 'Replaces')) +
                      ' ' +
                      j.corrects
                    : j.summary,
                  e.code,
                  e.aux ?? '—',
                  money(e.debit),
                  money(e.credit)
                ])
              )}
              empty={empty}
            />
          )}
          {page === 'opening' && (
            <Grid
              labels={[t('科目', 'Account'), t('辅助', 'Dimension'), t('借方', 'Debit'), t('贷方', 'Credit')]}
              rows={data.opening.map((e) => [e.code, e.aux ?? '—', money(e.debit), money(e.credit)])}
              empty={t('零余额启用', 'Zero opening balances')}
            />
          )}
          {page === 'mapping' && (
            <Grid
              labels={[t('类型', 'Kind'), t('来源', 'Source'), t('目标', 'Target')]}
              rows={[
                ...data.accounts.map((a) => [
                  t('科目', 'Account'),
                  a.from,
                  a.to + ' ' + (book.accounts.find((x) => x.code === a.to)?.name ?? '')
                ]),
                ...data.parties.map((a) => [t('客商', 'Party'), a.from, a.to])
              ]}
              empty={t('无显式映射，沿用来源值。', 'No explicit mappings. Source values retained.')}
            />
          )}
          {page === 'outstanding' && (
            <>
              {!!data.links?.length && (
                <>
                  <b>{t('按来源复算的往来与汇兑关联', 'Source settlements and FX calculations')}</b>
                  <Grid
                    labels={[
                      t('期间', 'Month'),
                      t('类型', 'Type'),
                      t('核对依据', 'Evidence'),
                      t('金额或原币', 'Amount or currency'),
                      t('汇兑凭证', 'FX voucher')
                    ]}
                    rows={data.links.map(({ month, op, voucher }) => [
                      month,
                      op.kind === 'allocate'
                        ? t('核销', 'Allocate')
                        : op.kind === 'reverse'
                          ? t('撤销核销', 'Undo allocation')
                          : op.kind === 'splitOpening'
                            ? t('拆分期初', 'Split opening')
                            : op.kind === 'restoreOpening'
                              ? t('恢复期初', 'Restore opening')
                              : op.kind === 'fx'
                                ? t('调汇', 'Revalue')
                                : op.kind === 'settleFx'
                                  ? t('结汇', 'Settle FX')
                                  : t('冲销汇兑', 'Reverse FX'),
                      'source' in op ? op.source : 'basis' in op ? op.basis : 'reason' in op ? op.reason : '—',
                      'units' in op
                        ? op.currency + ' ' + decimal(op.units) + ' × ' + op.rate
                        : 'parts' in op
                          ? money(op.parts.reduce((sum, r) => sum + r.amount, 0))
                          : '—',
                      voucher ? (data.journals[Number(voucher.slice(1))]?.ref ?? '—') : '—'
                    ])}
                    empty={empty}
                  />
                </>
              )}
              <p>
                {t(
                  '未清项目和附件摘要仅用于核对。请另核原件和待处理事项，不重复入账。',
                  'Outstanding items and hashes are for comparison only. Verify original files and open items separately without posting them twice.'
                )}
              </p>
              <Grid
                labels={[
                  t('单号', 'Ref'),
                  t('类型', 'Type'),
                  t('日期', 'Date'),
                  t('对象', 'Party'),
                  t('金额', 'Amount')
                ]}
                rows={data.outstanding.map((o) => [
                  o.reference,
                  { bank: t('银行', 'Bank'), receivable: t('应收', 'AR'), payable: t('应付', 'AP') }[o.kind],
                  o.date,
                  o.party,
                  money(o.amount)
                ])}
                empty={empty}
              />
              {data.journals.flatMap((j) =>
                j.attachments.map((hash, i) => (
                  <p key={j.ref + '-' + i} className="break-all font-mono">
                    {j.ref} · SHA-256 · {hash}
                  </p>
                ))
              )}
            </>
          )}
          {page === 'checks' && (
            <Grid
              labels={[
                t('期间', 'Month'),
                t('来源凭证', 'Source count'),
                t('来源资产', 'Source assets'),
                t('来源利润', 'Source profit'),
                t('装载', 'Loaded'),
                t('负责人核对', 'Review')
              ]}
              rows={data.checks.map((c) => [
                c.month,
                data.journals.filter((j) => j.date.startsWith(c.month)).length,
                money(c.assets),
                money(c.profit),
                m?.batches.some((x) => x.month === c.month) ? t('已装载', 'Loaded') : '—',
                m?.reviews.find((r) => r.month === c.month)?.actor ?? '—'
              ])}
              empty={empty}
            />
          )}
        </section>
      )}
      {pending && data && (
        <Confirm
          locale={locale}
          heading={
            pending === 'stage'
              ? t('暂存期初和迁移清单？', 'Stage opening and manifest?')
              : pending === 'load'
                ? t('装载本月草稿？', 'Load monthly drafts?')
                : t('确认完成本月核对？', 'Confirm reconciliation?')
          }
          approve={
            pending === 'stage'
              ? t('确认暂存', 'Stage')
              : pending === 'load'
                ? t('确认装载', 'Load drafts')
                : t('确认核对', 'Acknowledge')
          }
          close={() => ask(undefined)}
          action={submit}
        >
          {data.source} → {book.company} · {book.name} · {period.id} ·{' '}
          {pending === 'ack'
            ? review
            : pending === 'load'
              ? current.length + ' ' + t('张草稿', 'drafts')
              : digest?.slice(0, 16)}
        </Confirm>
      )}
    </div>
  )
}
