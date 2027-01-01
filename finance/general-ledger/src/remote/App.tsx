import { remoteFormat, remoteText } from './remote.locale'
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
    return <div role="alert">{t(...remoteText.app.noActiveAppointment)}</div>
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
      return notify(t(...remoteText.app.pageNotGranted))
    if (platform && (reloadVoucher || platform.pageKey !== next.page)) {
      if (fetching.current) return
      fetching.current = true
      try {
        const loaded = await platform.loadPage(next.page)
        if (!loaded?.some((b) => b.id === next.id))
          return notify(
            t(...remoteText.app.pageUnavailableVerifyYourAccessOrRefresh)
          )
        if (
          reloadVoucher &&
          !loaded
            .find((b) => b.id === next.id)
            ?.periods.find((p) => p.id === next.month)
            ?.vouchers.some((v) => v.id === next.focus)
        )
          return notify(t(...remoteText.app.voucherUnavailableCheckAccessOrRefresh))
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
        {t(...remoteText.app.askTheDirectorToCreateOrShareABook)}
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
      if (!silent) notify(t(...remoteText.app.saveChangesBeforeRefreshing))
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
      notify(t(...remoteText.app.closeThePreviousPeriodFirst))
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
    notify(t(...remoteText.app.exampleBookRestored))
  }
  async function run(command: Command) {
    if (snapshot.current.find((b) => b.id === id) !== book) {
      show({ text: t(...remoteText.app.bookChangedPleaseReviewAgain), error: true })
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
    [t(...remoteText.app.workspace), ['overview', 'team']],
    [
      t(...remoteText.app.transactions),
      ['cashbook', 'banking', 'journal', 'documents', 'review', 'settlement', 'subledger', 'payroll']
    ],
    [t(...remoteText.app.booksReports), ['ledger', 'balance', 'fx', 'close', 'reports', 'analysis']],
    [t(...remoteText.app.configuration), ['setup', 'opening', 'accounts', 'controls', 'migration', 'handover', 'audit']]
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
        <nav className="fn-nav" aria-label={t(...remoteText.app.financeNavigation)}>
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
              aria-label={t(...remoteText.app.resetDemo)}
              className="fn-nav-btn"
              onClick={() => open('reset')}
            >
              <Icon icon={RotateCcwIcon} />
              <span>{t(...remoteText.app.resetDemo)}</span>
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
        <p className="p-5 text-muted-foreground">{t(...remoteText.app.noDataForThisPeriod)}</p>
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
            aria-label={t(...remoteText.app.toggleNavigation)}
            onClick={() => (matchMedia('(max-width:900px)').matches ? open('menu') : collapse(!mini))}
          >
            <Icon icon={SidebarLeft01Icon} />
          </Button>
          <Choose
            label={t(...remoteText.app.switchBook)}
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
                    ...remoteText.app.authorizedMembersWorkUnderTheirOwnPlatformIdentities
                  )
                : platform
                  ? t(
                      ...remoteText.app.savedForYourXpertAccountAllSignatoriesAreSimulated
                    )
                  : t(...remoteText.app.demoDataResetsOnRefresh)
            }
          >
            <i />
            {book.team
              ? t(...remoteText.app.sharedIndividualRoles)
              : platform
                ? t(...remoteText.app.practiceSaved)
                : t(...remoteText.app.practice)}
          </span>
          <Choose
            label={t(...remoteText.app.period)}
            icon={<Icon icon={Calendar03Icon} />}
            cls="fn-month"
            value={month}
            choices={book.periods.map(({ id: m }) => [
              m,
              remoteFormat.monthLabel(locale, m)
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
                      {selectedBook.company} · {selectedBook.name} · {selection.period} · {t(...remoteText.app.snapshot)} v
                      {selection.revision}{' '}
                      {selectedBook.revision !== selection.revision &&
                        t(...remoteText.app.updatedSinceThisSnapshot)}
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
                      {t(...remoteText.app.openCurrentRecord)}
                    </Button>
                  </>
                ) : (
                  <span>{t(...remoteText.app.referenceUnavailableOrRefreshRequired)}</span>
                )}
                <Button size="sm" variant="ghost" onClick={() => select(undefined)}>
                  {t(...remoteText.app.cancel)}
                </Button>
              </div>
            )}
            <div className="fn-heading">
              <div className="flex gap-2 flex-wrap items-center">
                {prior && (
                  <Button variant="ghost" size="icon" onClick={() => jump(prior)} aria-label={t(...remoteText.app.back)}>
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
                      ? t(...remoteText.app.pendingActivation)
                      : period.published
                        ? t(...remoteText.app.published)
                        : period.status === 'closed'
                          ? t(...remoteText.app.closed)
                          : t(...remoteText.app.open)}
                  </span>
                )}
              </div>
              {platform && (
                <Button variant="outline" size="sm" onClick={() => void refresh()}>
                  {t(...remoteText.app.refresh)}
                </Button>
              )}
              {!platform && page === 'overview' && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={create}>
                    <Icon icon={Add01Icon} />
                    {t(...remoteText.app.newBook)}
                  </Button>
                  {book.active && (
                    <Button variant="outline" onClick={() => go('cashbook')}>
                      <Icon icon={BankIcon} />
                      {t(...remoteText.app.cashBank)}
                    </Button>
                  )}
                  {canWrite && (
                    <Button onClick={() => go('journal', 'new')}>
                      <Icon icon={NoteEditIcon} />
                      {t(...remoteText.app.newVoucher)}
                    </Button>
                  )}
                </div>
              )}
              {!platform && page === 'reports' && period.status === 'closed' && nextPeriod && (
                <Button variant="outline" onClick={() => jump({ id, month: nextPeriod?.id ?? month, page: 'journal' })}>
                  {month === '2026-10' ? t(...remoteText.app.continueInNovember) : t(...remoteText.app.nextPeriod)}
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
          heading={t(...remoteText.app.unsavedEdits)}
          approve={t(...remoteText.app.discardAndLeave)}
          action={departure}
        >
          {t(
            ...remoteText.app.leavingWillDiscardYourEditsCancelToSaveADraftFirst
          )}
        </Confirm>
      )}
      {!platform && dialog === 'reset' && (
        <Confirm
          locale={locale}
          close={() => open(undefined)}
          heading={t(...remoteText.app.resetDemo)}
          approve={t(...remoteText.app.confirmReset)}
          action={reset}
        >
          {t(
            ...remoteText.app.discardEditsAndAdditionalDemoBooksForThisSession
          )}
        </Confirm>
      )}
      {newBook}
      {feedback}
      {toast && (
        <div className={cn('fn-toast', toast.error && 'text-destructive')} role={toast.error ? 'alert' : 'status'}>
          <Icon icon={InfoIcon} size={16} />
          {toast.text}
          <Button size="icon-xs" variant="ghost" onClick={() => show(undefined)} aria-label={t(...remoteText.app.dismiss)}>
            <Icon icon={Cancel01Icon} />
          </Button>
        </div>
      )}
    </div>
  )
}
