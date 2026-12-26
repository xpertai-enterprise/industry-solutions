import { roleHome } from './role-home'
import { PlatformView } from './shared'
import { FollowUps } from './follow-ups'
import { AssistantInsights } from './assistant-insights'
import type { FinanceProjection } from '../lib/session'
import { Banking } from './banking'
import { Documents } from './documents'
import { Subledger } from './subledger'
import { Settlement } from './settlement'
import { Payroll } from './payroll'
import { Controls } from './controls'
import { Migration } from './migration'
import { Analysis } from './analysis'
import { Handover, CollaborationCode, Viewer } from './handover'
import { Fx } from './fx'
import { Subscriptions } from './Subscriptions'
import { Quote } from './Quote'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Icon,
  type IconSvgElement,
  Button,
  Sheet,
  SheetTitle,
  SheetDescription,
  SheetContent,
  cn
} from '@xpert-ai/shadcn-ui'
import {
  Add01Icon,
  ArrowLeftIcon,
  ArrowRightIcon,
  BalanceScaleIcon,
  Building03Icon,
  FileAttachmentIcon,
  PackageIcon,
  Exchange01Icon,
  ChartColumnIcon,
  FolderShared01Icon,
  Coins01Icon,
  BankIcon,
  Book02Icon,
  BookCopyIcon,
  BookOpen01Icon,
  Calendar03Icon,
  CalendarCheck01Icon,
  Cancel01Icon,
  HistoryIcon,
  InfoIcon,
  Layers01Icon,
  ListTreeIcon,
  NoteEditIcon,
  NotebookTabsIcon,
  PieChart01Icon,
  RotateCcwIcon,
  SidebarLeft01Icon,
  TaskDone01Icon,
  UserGroupIcon
} from '@hugeicons/core-free-icons'
import type { FinanceProps, Page } from './view-types'
import type { PlatformClient } from './bridge'
import { FirstBook, usePlatformWrite } from './platform'
import type { Book, Locale, Command } from '../domain/types'

import { PracticeSession } from '../simulation/session'
import { checkPeriod, waiting } from '../domain/ledger'
import { tr, pageTitle, Choose, Confirm, name, title, team, Face, PendingChanges } from './shared'
import { Accounts, Books, NewBook, Opening } from './books'
import { Activity, Team } from './team'
import { Cashbook } from './cashbook'
import { Vouchers } from './vouchers'
import { Reports } from './reports'
import { Overview } from './overview'
import { Close } from './close'
const icons: Record<Page, IconSvgElement> = {
  overview: PieChart01Icon,
  team: UserGroupIcon,
  banking: Building03Icon,
  documents: FileAttachmentIcon,
  subledger: PackageIcon,
  settlement: Exchange01Icon,
  payroll: UserGroupIcon,
  migration: FolderShared01Icon,
  controls: ChartColumnIcon,
  analysis: ChartColumnIcon,
  handover: FolderShared01Icon,
  fx: Coins01Icon,
  cashbook: BankIcon,
  journal: NoteEditIcon,
  review: TaskDone01Icon,
  balance: BalanceScaleIcon,
  ledger: BookOpen01Icon,
  close: CalendarCheck01Icon,
  reports: NotebookTabsIcon,
  setup: BookCopyIcon,
  opening: Layers01Icon,
  accounts: ListTreeIcon,
  audit: HistoryIcon
}
type Route = { id: string; month: string; page: Page; focus?: string }
function initialRoute(book: Book | undefined, home: Page): Route {
  if (!book) return { id: '', month: '', page: 'overview' }
  const period = book.periods.find((p) => p.status === 'open') ?? book.periods.at(-1)!
  return {
    id: book.id,
    month: book.active ? period.id : book.periods[0].id,
    page: book.active ? home : 'opening'
  }
}
export function App({ locale, platform }: { locale: Locale; platform?: PlatformClient }) {
  const t = tr(locale)
  const activeRole = platform ? platform.assistantRole : 'director'
  if (!activeRole || (activeRole !== 'solo' && !team.includes(activeRole)))
    return <div role="alert">{t('当前助手未任职', 'No active appointment')}</div>
  const assistant = activeRole
  const home = roleHome(assistant, platform?.homePage)
  const [session, restart] = useState(() => (platform ? undefined : new PracticeSession(locale)))
  const [books, store] = useState<Book[]>(() => (platform ? platform.books : [session!.initial]))
  const [route, navigate] = useState<Route>(() => {
    const focus = platform?.focus
    const selected = focus && books.find((book) => book.id === focus.bookId)
    const initial = initialRoute(selected || books[0], home)
    if (platform) initial.page = home
    if (focus && selected?.active && selected.periods.some((p) => p.id === focus.month && p.status !== 'future'))
      return { ...initial, month: focus.month }
    return initial
  })
  useEffect(() => {
    if (platform?.focus?.fromNode && assistant === 'director' && platform.pageKeys?.includes('close'))
      void jump({ ...route, page: 'close' })
  }, [])
  const { write, feedback } = usePlatformWrite(locale, platform)
  const [selection, select] = useState(platform?.selection)
  useEffect(() => {
    const card = platform?.selection
    if (card?.kind === 'voucher' && card.focus && platform?.pageKeys?.includes('journal')) {
      select(undefined)
      void jump({ id: card.bookId, month: card.period, page: 'journal', focus: card.focus }, true, true)
    } else select(card)
  }, [platform?.selection])
  const [prior, remember] = useState<Route>()
  const [mini, collapse] = useState(false)
  const [dialog, open] = useState<'reset' | 'add' | 'menu'>()
  const [toast, show] = useState<{ text: string; error?: boolean }>()
  const pending = useRef(false)
  const [departure, hold] = useState<() => void>()
  const [generation, renew] = useState(0)
  const pane = useRef<HTMLDivElement>(null)
  const snapshot = useRef(books)
  const { id, month, page, focus } = route
  const currentBook = books.find((b) => b.id === id)
  useLayoutEffect(() => {
    if (currentBook && platform && currentBook.periods.some((p) => p.id === month))
      return platform.selectContext(currentBook, month)
    return undefined
  }, [platform, currentBook, month])
  const notify = (text: string) => show({ text })
  const update = (next: Book[]) => {
    snapshot.current = next
    store(next)
  }
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => show(undefined), toast.error ? 4500 : 2500)
    return () => clearTimeout(timer)
  }, [toast])
  useLayoutEffect(() => {
    pane.current?.scrollTo(0, 0)
  }, [route])
  const fetching = useRef(false)
  async function jump(next: Route, keep = false, reloadVoucher = false) {
    open(undefined)
    if (pending.current) {
      hold(() => () => {
        pending.current = false
        renew((i) => i + 1)
        hold(undefined)
        jump(next, keep, reloadVoucher)
      })
      return
    }
    if (platform && !platform.pageKeys?.includes(next.page))
      return notify(t('当前岗位未获该页面授权。', 'Page not granted.'))
    if (platform && (reloadVoucher || platform.pageKey !== next.page)) {
      if (fetching.current) return
      fetching.current = true
      try {
        const loaded = await platform.loadPage(next.page)
        if (!loaded?.some((b) => b.id === next.id))
          return notify(
            t('当前岗位无法读取此页，请核对授权或刷新。', 'Page unavailable. Verify your access or refresh.')
          )
        if (
          reloadVoucher &&
          !loaded
            .find((b) => b.id === next.id)
            ?.periods.find((p) => p.id === next.month)
            ?.vouchers.some((v) => v.id === next.focus)
        )
          return notify(t('凭证已不可用，请核对权限或刷新。', 'Voucher unavailable. Check access or refresh.'))
        update(loaded)
      } finally {
        fetching.current = false
      }
    }
    show(undefined)
    navigate(next)
    remember(keep ? route : undefined)
  }
  const create = () => open('add')
  async function add(
    company: string,
    name: string,
    sample: boolean,
    entityId?: string,
    preset?: boolean,
    start?: string,
    shared?: boolean
  ) {
    const b = session
      ? session.add(company, name, sample, entityId, start)
      : (
          await write({
            actionKey: 'createBook',
            input: {
              company,
              name,
              sample,
              entityId,
              preset,
              ...(start ? { start } : {}),
              ...(shared ? { shared: true } : {})
            }
          })
        )?.book
    if (!b) return
    update([b, ...books.filter((existing) => existing.id !== b.id)])
    const next = initialRoute(b, home)
    if (platform && !platform.pageKeys?.includes(next.page)) next.page = home
    jump(next)
  }
  const newBook = dialog === 'add' && (
    <NewBook
      collaboration={!!platform?.collaborationCode}
      solo={assistant === 'solo'}
      {...{ locale, books: books.filter((b) => !b.team?.as), create: add }}
      close={() => open(undefined)}
    />
  )
  if (!books.length && platform && assistant !== 'director')
    return (
      <div className="p-6">
        {t('暂无可用账簿，请由财务负责人建账或授权。', 'Ask the director to create or share a book.')}
        <CollaborationCode locale={locale} code={platform.collaborationCode ?? ''} />
      </div>
    )
  if (!books.length)
    return (
      <>
        {platform?.collaborationCode && <CollaborationCode locale={locale} code={platform.collaborationCode} />}
        <FirstBook
          locale={locale}
          add={create}
          preset={() => add('宁松设计有限公司', '企业主账', true, undefined, true)}
        />
        {newBook}
        {feedback}
      </>
    )
  const book: FinanceProjection = currentBook!
  const canVisit = (key: Page) => !platform || !!platform.pageKeys?.includes(key)
  const allows = (operation: string) => !platform || !!book.operationsAllowed?.includes(operation)
  async function refresh(silent = false) {
    if (!platform || fetching.current || pending.current) {
      if (!silent) notify(t('请先保存当前编辑', 'Save changes before refreshing'))
      return
    }
    const before = snapshot.current
    fetching.current = true
    try {
      const result = await platform.loadPage(page)
      if (snapshot.current !== before || pending.current) return
      if (!result?.some((b) => b.id === id && b.periods.some((p) => p.id === month))) {
        if (!silent) platform.reload()
        return
      }
      update(result)
    } finally {
      fetching.current = false
    }
  }
  const period = book.periods.find((p) => p.id === month)!
  const selectedBook = books.find(
    (b) => b.id === selection?.bookId && b.periods.some((p) => p.id === selection?.period)
  )
  const nextPeriod = book.periods[book.periods.indexOf(period) + 1]
  const state = checkPeriod(book, period)
  function go(page: Page, focus?: string) {
    const target =
      page === 'journal' && focus ? book.periods.find((p) => p.vouchers.some((v) => v.id === focus)) : undefined
    jump({ id, month: target?.id ?? month, page, focus }, !!target && route.page !== page)
  }
  function pickPeriod(next: string) {
    const dest = book.periods.find((p) => p.id === next)
    if (!dest || dest.status === 'future') {
      notify(t('请先完成上月结账', 'Close the previous period first'))
      return
    }
    jump({ id, month: next, page: page === 'opening' || page === 'close' ? home : page })
  }
  function selectBook(target: string) {
    const b = books.find((b) => b.id === target)!
    const next = initialRoute(b, home)
    if (platform && !platform.pageKeys?.includes(next.page)) next.page = home
    jump(next)
  }
  function reset() {
    if (platform) return
    pending.current = false
    const fresh = new PracticeSession(locale)
    restart(fresh)
    update([fresh.initial])
    jump(initialRoute(fresh.initial, home))
    notify(t('已恢复默认示例账簿', 'Example book restored'))
  }
  async function run(command: Command) {
    if (snapshot.current.find((b) => b.id === id) !== book) {
      show({ text: t('账簿已变化，请重新核对', 'Book changed, please review again'), error: true })
      return false
    }
    const result = session
      ? session.run(book, month, command, locale)
      : await write({
          actionKey: 'runCommand',
          input: {
            entityId: book.entityId,
            bookId: book.id,
            expectedRevision: book.revision,
            periodId: month,
            command,
            locale
          }
        })
    if (!result) return false
    if (!result.ok) {
      show({ text: result.message, error: true })
      return false
    }
    if (command.type === 'opening' || command.type === 'save' || command.type === 'discard') pending.current = false
    const saved: FinanceProjection = result.book
    update(books.map((b) => (b.id === id ? { ...saved, insights: book.insights, followUps: saved.followUps ?? book.followUps } : b)))
    notify('receipt' in result ? result.receipt.message : result.message)
    return true
  }
  const props: FinanceProps = {
    assistantRole: assistant,
    book,
    period,
    locale,
    page,
    focus,
    run,
    notify,
    go,
    collaborationCode: platform?.collaborationCode,
    canExport: !platform,
    authorizeExport: async () => !platform,
    client: platform,
    refresh,
    canVisit,
    allows,
    data: book.dashboard?.[month],
    followUps: book.followUps?.filter(item => item.period === month),
    quote: allows('quote') ? platform?.quote : undefined
  }
  if (book.team?.as === 'viewer')
    return (
      <Viewer {...props} books={books} select={selectBook} add={create}>
        {newBook}
        {feedback}
      </Viewer>
    )
  const canWrite = book.active && period.status === 'open' && !state.locked
  const counts: Partial<Record<Page, number>> = {
    cashbook: period.cashRecords?.filter((record) => !record.voucherId).length,
    journal: state.missing.length + state.open.filter((v) => !waiting(v)).length,
    review: state.open.filter(waiting).length
  }
  const groups: [string, Page[]][] = [
    [t('工作区', 'Workspace'), ['overview', 'team']],
    [
      t('日常核算', 'Transactions'),
      ['cashbook', 'banking', 'journal', 'documents', 'review', 'settlement', 'subledger', 'payroll']
    ],
    [t('账簿与报表', 'Books & reports'), ['ledger', 'balance', 'fx', 'close', 'reports', 'analysis']],
    [t('账簿设置', 'Configuration'), ['setup', 'opening', 'accounts', 'controls', 'migration', 'handover', 'audit']]
  ]
  const inBook = page !== 'setup' && page !== 'team' && page !== 'audit'
  function sidebar() {
    return (
      <>
        <div className="fn-brand">
          <Icon icon={Book02Icon} size={32} className="rounded-lg bg-[#83e5be] p-1 text-[#103c36]" />
          <span>
            Xpert <b>Finance</b>
          </span>
        </div>
        <nav className="fn-nav" aria-label={t('财务导航', 'Finance navigation')}>
          {groups.map(
            ([label, keys]) =>
              (!platform || keys.some((key) => platform.pageKeys?.includes(key))) && (
                <div key={label}>
                  <h2>{label}</h2>
                  {keys.map((key) => {
                    if (platform && !platform.pageKeys?.includes(key)) return null
                    if (key === 'documents' && book.team?.as && !book.team.rights?.originals) return null
                    if (
                      key === 'payroll' &&
                      book.team?.as &&
                      (!book.team.rights || book.team.rights.payroll === 'none')
                    )
                      return null
                    if (key === 'migration' && book.team?.as) return null
                    const glyph = icons[key],
                      n = pageTitle(key, locale)
                    return (
                      <Button
                        variant="ghost"
                        key={key}
                        className="fn-nav-btn"
                        aria-label={n}
                        title={n}
                        aria-current={page === key ? 'page' : undefined}
                        onClick={() => go(key)}
                      >
                        <Icon icon={glyph} strokeWidth={1.8} />
                        <span>{n}</span>
                        {!!counts[key] && <small>{counts[key]}</small>}
                      </Button>
                    )
                  })}
                </div>
              )
          )}
        </nav>
        <div className="fn-end">
          {platform && allows('prepareSubscription') && (
            <Subscriptions key={book.id} book={book} platform={platform} locale={locale} />
          )}
          {!platform && (
            <Button
              variant="ghost"
              aria-label={t('重置演练', 'Reset demo')}
              className="fn-nav-btn"
              onClick={() => open('reset')}
            >
              <Icon icon={RotateCcwIcon} />
              <span>{t('重置演练', 'Reset demo')}</span>
            </Button>
          )}
          <div className="fn-owner">
            <Face role={assistant} size={32} />
            <span>
              {name(assistant, locale)}
              <small>{title(assistant, locale)}</small>
            </span>
          </div>
        </div>
      </>
    )
  }
  function render() {
    if (platform && ['overview', 'close', 'reports', 'analysis'].includes(page) && !props.data)
      return (
        <p className="p-5 text-muted-foreground">{t('本期尚未启用或没有可用数据。', 'No data for this period.')}</p>
      )
    switch (page) {
      case 'overview':
        return <Overview {...props} />
      case 'setup':
        return <Books {...props} books={books} switchBook={selectBook} add={create} />
      case 'accounts':
        return <Accounts {...props} />
      case 'opening':
        return <Opening {...props} />
      case 'team':
        return <Team {...props} />
      case 'audit':
        return <Activity {...props} />
      case 'banking':
        return <Banking {...props} />
      case 'documents':
        return <Documents {...props} />
      case 'subledger':
        return <Subledger {...props} />
      case 'settlement':
        return <Settlement {...props} />
      case 'payroll':
        return <Payroll {...props} />
      case 'migration':
        return <Migration {...props} />
      case 'controls':
        return <Controls {...props} />
      case 'analysis':
        return <Analysis {...props} />
      case 'handover':
        return <Handover {...props} />
      case 'fx':
        return <Fx {...props} />
      case 'cashbook':
        return <Cashbook {...props} />
      case 'journal':
      case 'review':
        return <Vouchers {...props} />
      case 'balance':
      case 'ledger':
      case 'reports':
        return <Reports {...props} />
      case 'close':
        return <Close {...props} next={() => jump({ id, month: nextPeriod?.id ?? month, page: 'journal' })} />
    }
  }
  return (
    <div className={cn('fn-root', mini && 'fn-mini')}>
      <aside className="fn-sidebar">{sidebar()}</aside>
      <div className="fn-main">
        <header className="fn-top">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('切换菜单', 'Toggle navigation')}
            onClick={() => (matchMedia('(max-width:900px)').matches ? open('menu') : collapse(!mini))}
          >
            <Icon icon={SidebarLeft01Icon} />
          </Button>
          <Choose
            label={t('切换账簿', 'Switch book')}
            icon={<Icon icon={BankIcon} />}
            cls="fn-book"
            choices={books.map((b) => [b.id, b.company + ' · ' + b.name])}
            value={book.id}
            change={selectBook}
          />
          <span
            className="fn-sim"
            title={
              book.team
                ? t(
                    '本账簿由授权成员共同操作，使用各自的平台身份。',
                    'Authorized members work under their own platform identities.'
                  )
                : platform
                  ? t(
                      '按当前用户保存在 Xpert，各签署岗位均为模拟。',
                      'Saved for your Xpert account. All signatories are simulated.'
                    )
                  : t('仅模拟数据，刷新后还原', 'Demo data resets on refresh')
            }
          >
            <i />
            {book.team
              ? t('协作演练 · 实名岗位', 'Shared · Individual roles')
              : platform
                ? t('演练账簿 · 平台保存', 'Practice · Saved')
                : t('模拟演练', 'Practice')}
          </span>
          <Choose
            label={t('会计期间', 'Period')}
            icon={<Icon icon={Calendar03Icon} />}
            cls="fn-month"
            value={month}
            choices={book.periods.map(({ id: m }) => [
              m,
              t(
                m.slice(0, 4) + ' 年 ' + Number(m.slice(-2)) + ' 月',
                new Date(m + '-01T00:00:00Z').toLocaleString('en-US', {
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'UTC'
                })
              )
            ])}
            change={pickPeriod}
          />
        </header>
        <main ref={pane} className="fn-pane">
          <div className={cn('fn-content', page === 'overview' && 'fn-home')}>
            {selection !== undefined && (
              <div
                className="mb-4 flex flex-wrap items-center gap-3 rounded-md border bg-muted px-4 py-3 text-sm"
                role="status"
              >
                {selectedBook && selection && selectedBook.revision >= selection.revision ? (
                  <>
                    <span className="flex-1">
                      {selectedBook.company} · {selectedBook.name} · {selection.period} · {t('卡片快照', 'Snapshot')} v
                      {selection.revision}{' '}
                      {selectedBook.revision !== selection.revision &&
                        t('账簿已更新，请核对变动', 'Updated since this snapshot')}
                    </span>
                    <Button
                      size="sm"
                      onClick={() => {
                        jump(
                          {
                            id: selectedBook.id,
                            month: selection.period,
                            page:
                              selection.kind === 'voucher'
                                ? 'journal'
                                : selection.kind === 'cashbook'
                                  ? 'cashbook'
                                  : selection.kind === 'receivables'
                                    ? 'ledger'
                                    : 'reports',
                            focus: selection.focus
                          },
                          true
                        )
                        select(undefined)
                      }}
                    >
                      {t('定位当前账簿记录', 'Open current record')}
                    </Button>
                  </>
                ) : (
                  <span>{t('引用不可用，或账簿需要刷新。', 'Reference unavailable or refresh required.')}</span>
                )}
                <Button size="sm" variant="ghost" onClick={() => select(undefined)}>
                  {t('取消', 'Cancel')}
                </Button>
              </div>
            )}
            <div className="fn-heading">
              <div className="flex gap-2 flex-wrap items-center">
                {prior && (
                  <Button variant="ghost" size="icon" onClick={() => jump(prior)} aria-label={t('返回上一页', 'Back')}>
                    <Icon icon={ArrowLeftIcon} />
                  </Button>
                )}
                <h1>{pageTitle(page, locale)}</h1>
                {['overview', 'close', 'balance', 'analysis'].includes(page) && (
                  <Quote
                    p={props}
                    selection={{ kind: page === 'close' && assistant === 'reviewer' ? 'review' : 'overview' }}
                  />
                )}
                {inBook && (
                  <span className="fn-state">
                    {!book.active
                      ? t('待启用', 'Draft')
                      : period.published
                        ? t('已签发', 'Published')
                        : period.status === 'closed'
                          ? t('已结账', 'Closed')
                          : t('进行中', 'Open')}
                  </span>
                )}
              </div>
              {platform && (
                <Button variant="outline" size="sm" onClick={() => void refresh()}>
                  {t('刷新', 'Refresh')}
                </Button>
              )}
              {!platform && page === 'overview' && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={create}>
                    <Icon icon={Add01Icon} />
                    {t('新建账簿', 'New book')}
                  </Button>
                  {book.active && (
                    <Button variant="outline" onClick={() => go('cashbook')}>
                      <Icon icon={BankIcon} />
                      {t('查看日记账', 'Cash & bank')}
                    </Button>
                  )}
                  {canWrite && (
                    <Button onClick={() => go('journal', 'new')}>
                      <Icon icon={NoteEditIcon} />
                      {t('录入凭证', 'New voucher')}
                    </Button>
                  )}
                </div>
              )}
              {!platform && page === 'reports' && period.status === 'closed' && nextPeriod && (
                <Button variant="outline" onClick={() => jump({ id, month: nextPeriod?.id ?? month, page: 'journal' })}>
                  {month === '2026-10' ? t('继续十一月', 'Continue in November') : t('进入下期', 'Next period')}
                  <Icon icon={ArrowRightIcon} />
                </Button>
              )}
            </div>
            {platform && book.active && (page === 'close' || page === 'overview') && (
              <FollowUps key={[id,month,page].join('/')} context={props} />
            )}
            {platform && !focus && book.active && (
              <AssistantInsights
                key={[id, month, page, assistant].join('/')}
                p={props}
                role={assistant}
                book={book}
                platform={platform}
              />
            )}
            <PendingChanges.Provider value={pending}>
              <div
                key={[generation, id, month, page, focus].join('/')}
                className={cn('min-w-0', page !== 'overview' && 'fn-surface')}
              >
                <PlatformView.Provider value={!!platform}>{render()}</PlatformView.Provider>
              </div>
            </PendingChanges.Provider>
          </div>
        </main>
      </div>
      {dialog === 'menu' && (
        <Sheet open onOpenChange={(v) => !v && open(undefined)}>
          <SheetContent side="left" className="fn-drawer">
            <SheetTitle className="sr-only">Xpert Finance</SheetTitle>
            <SheetDescription className="sr-only">{book.company}</SheetDescription>
            {sidebar()}
          </SheetContent>
        </Sheet>
      )}
      {departure && (
        <Confirm
          locale={locale}
          close={() => hold(undefined)}
          heading={t('有未保存的修改', 'Unsaved edits')}
          approve={t('放弃修改并离开', 'Discard and leave')}
          action={departure}
        >
          {t(
            '离开此页会丢失刚才的修改。取消后可以先保存草稿。',
            'Leaving will discard your edits. Cancel to save a draft first.'
          )}
        </Confirm>
      )}
      {!platform && dialog === 'reset' && (
        <Confirm
          locale={locale}
          close={() => open(undefined)}
          heading={t('重置演练', 'Reset demo')}
          approve={t('确认重置', 'Confirm reset')}
          action={reset}
        >
          {t(
            '清空本次页面会话新建的模拟账簿和修改，恢复默认宁松设计账簿。',
            'Discard edits and additional demo books for this session.'
          )}
        </Confirm>
      )}
      {newBook}
      {feedback}
      {toast && (
        <div className={cn('fn-toast', toast.error && 'text-destructive')} role={toast.error ? 'alert' : 'status'}>
          <Icon icon={InfoIcon} size={16} />
          {toast.text}
          <Button size="icon-xs" variant="ghost" onClick={() => show(undefined)} aria-label={t('关闭提示', 'Dismiss')}>
            <Icon icon={Cancel01Icon} />
          </Button>
        </div>
      )}
    </div>
  )
}
