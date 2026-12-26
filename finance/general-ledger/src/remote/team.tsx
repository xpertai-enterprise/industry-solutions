import { Briefing } from './briefing'
import { Icon, Button, Table, TableHeader, TableHead, TableRow, TableBody, TableCell } from '@xpert-ai/shadcn-ui'
import { ArrowRightIcon, UserCheck01Icon } from '@hugeicons/core-free-icons'
import { roles } from '../lib/roles'
import type { FinanceProps, Page } from './view-types'
import type { FinanceRole as Role } from '../lib/roles'
import { auditLabel } from '../domain/audit'
import { checkPeriod, balances, statement, money, posted, validate } from '../domain/ledger'
import { Face, team, name, title, tr, pageTitle } from './shared'
type Brief = { role: Role; page: Page; focus?: string; message: string; label: string }
export function priority(p: FinanceProps): Brief {
  const { book, period, locale } = p
  const t = tr(locale),
    s = checkPeriod(book, period)
  const draft = s.open.filter((v) => v.status === 'draft' || v.status === 'returned')
  const review = s.open.filter((v) => v.status === 'pending')
  if (!book.active)
    return {
      role: 'accountant',
      page: 'opening',
      label: t('录入期初', 'Enter balances'),
      message: t(
        '我已准备好科目表。先核对银行、往来与资本余额，再由复核人签署期初。',
        'I have prepared the chart. Reconcile the opening balances with your reviewer.'
      )
    }
  if (period.status === 'closed')
    return period.published
      ? {
          role: 'analyst',
          page: 'reports',
          label: t('查看已发布报表', 'View published statements'),
          message: t(
            '三张报表已签发。我可以沿每个项目追查当时的原始凭证。',
            'The statements are published. I can trace amounts to the source entries.'
          )
        }
      : {
          role: 'analyst',
          page: 'reports',
          label: t('核对并签发报表', 'Review & publish'),
          message: t(
            '账簿已锁定。我已准备好资产负债表、利润表和现金流量表，等主管核对签发。',
            'The period is closed. All three statements await publication.'
          )
        }
  const unmatched = period.cashRecords?.filter((row) => !row.voucherId).length ?? 0
  if (unmatched)
    return {
      role: 'accountant',
      page: 'cashbook',
      label: t('核对日记账', 'Reconcile cashbook'),
      message: t(
        '有 ' + unmatched + ' 笔收支尚未关联凭证。请先核对已有凭证，避免重复制证。',
        unmatched + ' cashbook records have no voucher. Check for existing postings before drafting new ones.'
      )
    }
  if (s.missing.length)
    return {
      role: 'accountant',
      page: 'journal',
      label: t('查看待制证业务', 'Prepare vouchers'),
      message: t(
        '我整理了 ' + s.missing.length + ' 笔业务依据，可以批量拟稿。请核对日期、摘要和科目后再送审。',
        'I found ' + s.missing.length + ' business events to prepare. Review dates and accounts before submission.'
      )
    }
  if (draft.length)
    return {
      role: 'accountant',
      page: 'journal',
      label: t('检查凭证', 'Check drafts'),
      message: t(
        '我在跟进 ' +
          draft.length +
          ' 张待处理凭证。' +
          (draft.find((v) => v.reason)?.reason ?? '请确认分录并交给顾言复核。'),
        'I am following ' + draft.length + ' drafts. Check entries and submit for review.'
      )
    }
  if (review.length)
    return {
      role: 'reviewer',
      page: 'review',
      label: t('复核凭证', 'Review'),
      message: t(
        '我收到 ' + review.length + ' 张待审凭证。原件、科目和辅助项需要逐项核对。',
        'I have ' + review.length + ' vouchers to verify with their evidence.'
      )
    }
  if (s.open.length)
    return {
      role: 'reviewer',
      page: 'review',
      label: t('办理记账', 'Post entries'),
      message: t(
        '复核意见已经签署。请记账人确认 ' + s.open.length + ' 张凭证的入账范围。',
        'Review signed. Confirm posting for ' + s.open.length + ' vouchers.'
      )
    }
  return {
    role: 'director',
    page: 'close',
    label: s.canClose ? t('确认结账', 'Close period') : t('期末检查', 'Check close'),
    message: !s.ready
      ? t('我发现期末核对有未通过项，请先排查差异。', 'Close checks require investigation.')
      : s.canClose
        ? t(
            '余额、现金与损益都已核对。请主管确认锁定本月账簿。',
            'The ledger reconciles. Supervisor approval is required to close.'
          )
        : t(
            '本月业务已记账。建议由林溪编制损益结转凭证，再交顾言复核。',
            'Business entries are posted. I suggest Lin Xi prepare the transfer and Gu Yan review it.'
          )
  }
}
function insight(p: FinanceProps, role: Role): Brief {
  const { book, period, locale } = p
  const t = tr(locale),
    task = priority(p),
    s = statement(book, period),
    rows = balances(book, period),
    state = checkPeriod(book, period)
  const detail = (message: string, page: Page, focus?: string): Brief => ({
    role,
    message,
    page,
    focus,
    label: pageTitle(page, locale)
  })
  if (!book.active)
    return detail(
      t('账簿尚未启用。我会等期初签署后再引用正式余额。', 'I need the opening approved before quoting balances.'),
      'opening'
    )
  const op = rows.reduce((n, r) => n + r.debit, 0),
    delta = s.cashChange - s.profit
  const adjustment = (code: string) =>
    rows.find((r) => r.account.code === code)!.opening - rows.find((r) => r.account.code === code)!.closing
  const [ar, ap, wages] = ['1122', '2202', '2211'].map(adjustment)
  if (role === 'analyst') {
    const base = t(
      '本月利润 ' + money(s.profit) + '，资金净变动 ' + money(s.cashChange) + '。',
      'Profit ' + money(s.profit) + ', net cash movement ' + money(s.cashChange) + '. '
    )
    return detail(
      base +
        (delta === ar + ap + wages
          ? t(
              '差额来自应收 ' + money(ar) + '、应付 ' + money(ap) + '、薪酬 ' + money(wages) + '。',
              'Effects of receivables ' + money(ar) + ', payables ' + money(ap) + ' and payroll ' + money(wages) + '.'
            )
          : t(
              '尚有 ' + money(delta - ar - ap - wages) + ' 需核对其他项目。',
              'Other items account for ' + money(delta - ar - ap - wages) + '.'
            )),
      'reports',
      'cash'
    )
  }
  if (role === 'reviewer') {
    const bad = state.open.find((v) => validate(book, period, v, locale))
    if (bad) return detail(bad.summary + ' · ' + validate(book, period, bad, locale), 'journal', bad.id)
    const pair = period.vouchers.find((v) => v.kind === 'reversal')
    if (pair)
      return detail(
        t('我核对了冲回和重制记录。', 'I checked the correction chain. ') +
          (state.checks.corrections
            ? t(
                '原凭证与冲回分录相抵，重制凭证需单独确认成本归类。',
                'The reversal offsets the original. Verify the new expense classification.'
              )
            : t('更正链不完整，先核对原件。', 'Correction chain incomplete.')),
        'journal',
        pair.id
      )
    return detail(
      t(
        '我检查了 ' +
          period.vouchers.length +
          ' 张凭证，待处理 ' +
          state.open.length +
          ' 张。请在期末检查中核对来源和过账状态。',
        'I checked ' + period.vouchers.length + ' vouchers. ' + state.open.length + ' are outstanding.'
      ),
      'close'
    )
  }
  if (role === 'accountant')
    return detail(
      t(
        '本月已记账 ' + posted(period).length + ' 张，借贷各 ' + money(op) + '。我建议先核对发生额，再看科目明细。',
        'I found ' + posted(period).length + ' posted vouchers. Each side totals ' + money(op) + '.'
      ),
      'balance'
    )
  return {
    ...task,
    role,
    message:
      task.role === 'director'
        ? task.message
        : t(
            '建议请' + name(task.role, locale) + '跟进。下一步先' + task.label + '。',
            'I suggest ' + name(task.role, locale) + ' take this forward. Next step · ' + task.label
          )
  }
}

// Short, role-specific signals for the team panel.
export function signal(p: FinanceProps, role: Role) {
  const t = tr(p.locale),
    m = statement(p.book, p.period),
    s = checkPeriod(p.book, p.period)
  if (!p.book.active) return priority(p).message
  if (role === 'director') {
    if (m.ar > 0)
      return t('应收余额 ' + money(m.ar) + '，建议发起客户对账。', 'Reconcile receivables of ' + money(m.ar) + '.')
    return priority(p).message
  }
  if (role === 'accountant')
    return t(
      '已记账 ' + posted(p.period).length + ' 张，待制证业务 ' + s.missing.length + ' 笔。',
      posted(p.period).length + ' posted · ' + s.missing.length + ' sources ready.'
    )
  if (role === 'reviewer') {
    const pending = s.open.filter((v) => v.status === 'pending').length
    const changes = p.period.vouchers.filter((v) => v.kind === 'reversal').length
    return t(
      '待审核 ' + pending + ' 张，' + (changes ? '请留意 ' + changes + ' 组更正分录。' : '请核对原件和辅助项。'),
      pending + ' pending · ' + changes + ' corrections.'
    )
  }
  if (role === 'solo')
    return t(
      '由同一用户完成制证、自查确认、记账和结账，所有操作均保留审计记录。',
      'The same user prepares, self-checks, posts and closes. Every action is audited.'
    )
  return t(
    '资金净变动 ' + money(m.cashChange) + '，与利润相差 ' + money(Math.abs(m.cashChange - m.profit)) + '。',
    'Cash change ' + money(m.cashChange) + ' · profit gap ' + money(Math.abs(m.cashChange - m.profit)) + '.'
  )
}
const enDuty = {
  director: 'Coordinate closing, cash and business decisions.',
  accountant: 'Organize evidence, draft entries and reconcile balances.',
  reviewer: 'Independently check journal entries and their support.',
  analyst: 'Explain profit, cash movements and changes in margins.',
  solo: 'Prepare, self-check, post and close a personal book with an audit trail.'
}
export function Team(p: FinanceProps) {
  const t = tr(p.locale)
  return (
    <div className="space-y-5">
      <Briefing {...p} />
      <div className="grid gap-4 lg:grid-cols-2">
        {team.map((r) => {
          const note = insight(p, r)
          return (
            <section className="fn-card p-5 grid gap-4" key={r}>
              <div className="flex items-center gap-3">
                <Face role={r} size={46} />
                <div className="mr-auto">
                  <h2 className="font-semibold text-base">{name(r, p.locale)}</h2>
                  <p className="text-xs text-muted-foreground">{title(r, p.locale)}</p>
                </div>
              </div>
              <div className="space-y-1">
                <p>{t(roles[r].responsibility, enDuty[r])}</p>
                <p className="text-muted-foreground text-[13px]">{t(roles[r].voice, '')}</p>
              </div>
              <div className="bg-muted/60 p-3 rounded-lg text-[13px] leading-6">
                <strong>
                  {p.quote ? t('账簿提示 · 系统计算', 'System calculation') : t('本期意见', 'Period note')}
                </strong>
                <p>{note.message}</p>
              </div>
              <Button className="justify-self-start px-0" variant="link" onClick={() => p.go(note.page, note.focus)}>
                {note.label}
                <Icon icon={ArrowRightIcon} />
              </Button>
            </section>
          )
        })}
      </div>
      <div className="flex gap-3 text-[13px] leading-6">
        <Icon icon={UserCheck01Icon} className="shrink-0 text-primary" />
        <div>
          <strong>
            {p.book.team ? t('协作账簿岗位', 'Individual roles') : t('模拟人类岗位', 'Simulated human signatories')}
          </strong>
          <p>
            {p.book.team
              ? t(
                  '通过账簿交接页授权成员。制单人和复核人必须使用不同账号。助手可以核查，不参与签字。',
                  'Manage members in Book administration. Authors cannot self-approve. Assistants cannot sign.'
                )
              : t(
                  '张禾制单，王宁复核，陆远记账，陈岚负责结账与报表签发。演练时由你分别确认。助手提供意见与拟稿，没有签署权。',
                  'Zhang He prepares, Wang Ning reviews, Lu Yuan posts, and Chen Lan closes and signs reports. You simulate all four. Assistants cannot sign.'
                )}
          </p>
        </div>
      </div>
    </div>
  )
}
export function Activity(p: FinanceProps) {
  const t = tr(p.locale)
  return (
    <div className="fn-card overflow-hidden">
      <Table className="text-[13px]">
        <TableHeader className="bg-muted/60">
          <TableRow>
            {[t('期间', 'Period'), t('经办岗位', 'Signer'), t('操作', 'Action'), t('记录', 'Details')].map((k) => (
              <TableHead key={k}>{k}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {p.book.logs.map((e, i) => (
            <TableRow key={i}>
              <TableCell>{e.period}</TableCell>
              <TableCell>{e.actor}</TableCell>
              <TableCell>{auditLabel(e, p.locale)}</TableCell>
              <TableCell className="max-w-64 whitespace-normal break-words text-muted-foreground">{e.detail}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
