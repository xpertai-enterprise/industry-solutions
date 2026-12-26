import { Quote } from './Quote'
import { useRef, useState } from 'react'
import {
  Icon,
  Button,
  Checkbox,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn
} from '@xpert-ai/shadcn-ui'
import {
  Add01Icon,
  ArrowRight01Icon,
  ArrowRightIcon,
  BookOpenCheckIcon,
  FilesIcon,
  ListFilterIcon,
  Search01Icon,
  SentIcon,
  TickDouble01Icon,
  Undo02Icon
} from '@hugeicons/core-free-icons'
import type { FinanceProps } from './view-types'
import type { Voucher } from '../domain/types'
import { money, parseAmount, validate } from '../domain/ledger'
import { currentLinks } from '../domain/cash-links'
import { Partner } from './shared'
import { FollowUps, mayHandleVoucher } from './follow-ups'
import { Decide, SourcePicker, type Request } from './vouchers.actions'
import { VoucherEditor } from './vouchers.editor'
import { Choice, Mark, editable, total } from './vouchers.ui'
import { voucherText } from './vouchers.locale'
import { voucherLabel } from './vouchers.model'
import { JournalLibrary } from './vouchers.library'

const defaults = { query: '', status: 'all', kind: 'all', from: '', to: '', min: '', max: '' }
const statuses = ['all', 'draft', 'returned', 'pending', 'approved', 'posted'] as const
const kinds = ['all', 'regular', 'reversal', 'replacement', 'closing', 'manual', 'linked'] as const

export function Vouchers(context: FinanceProps) {
  return <Journal key={[context.book.id, context.period.id, context.page, context.focus].join('/')} context={context} />
}

function Journal({ context }: { context: FinanceProps }) {
  const { page, period, book, focus, go, locale } = context
  const t = voucherText[locale]
  const review = page === 'review'
  const open =
    book.active &&
    period.status === 'open' &&
    (!context.client || (review ? context.allows?.('approve') || context.allows?.('post') : context.allows?.('save')))
  const permitted = (v: Voucher) =>
    mayHandleVoucher(context, v.id) &&
    !(period.monthCloseStatus && v.kind === 'closing') &&
    (!book.team || !context.client || v.author !== context.collaborationCode)
  const sorted = [...period.vouchers].sort((a, b) => a.date.localeCompare(b.date))
  const closing = sorted.some((v) => v.kind === 'closing')
  const links = currentLinks(period)
  const sources = period.sources.filter((s) => !sorted.some((v) => v.source === s.id))
  const [picker, setPicker] = useState(false)
  const [chosen, setChosen] = useState<string[]>([])
  const [expanded, expand] = useState(false)
  const [filters, setFilters] = useState(defaults)
  const [request, setRequest] = useState<Request>()
  const [active, setActive] = useState(focus)
  const [sequence, renew] = useState(0)
  const [newDate, startOn] = useState<string>()
  const top = useRef<HTMLDivElement>(null)
  const current = sorted.find((v) => v.id === active)
  const view = (target?: string) => {
    setChosen([])
    setActive(target)
    requestAnimationFrame(() => top.current?.scrollIntoView({ block: 'start' }))
  }
  const filter = (updates: Partial<typeof filters>) => {
    setFilters({ ...filters, ...updates })
    setChosen([])
  }
  const min = parseAmount(filters.min)
  const max = filters.max.trim() ? parseAmount(filters.max) : Number.MAX_SAFE_INTEGER
  const invalid = min == null || max == null || min > max || !!(filters.from && filters.to && filters.from > filters.to)
  const query = filters.query.normalize('NFKC').trim().toLowerCase()
  const visible = sorted.filter((v) => {
    if (invalid || (filters.status !== 'all' && v.status !== filters.status)) return false
    const cash = links.get(v.id)
    if (filters.kind === 'manual') {
      if (cash || v.source || v.kind !== 'regular') return false
    } else if (filters.kind === 'linked') {
      if (!cash) return false
    } else if (filters.kind !== 'all' && filters.kind !== v.kind) return false
    if ((filters.from && v.date < filters.from) || (filters.to && v.date > filters.to)) return false
    if (total(v.entries) < min || total(v.entries) > max) return false
    const fields = [
      voucherLabel(v, period.id, t),
      v.summary,
      v.evidence,
      v.note,
      cash?.number,
      cash?.document,
      v.source,
      v.author,
      v.reason,
      ...v.entries.flatMap((e) => [e.code, e.aux, e.memo, book.accounts.find((a) => a.code === e.code)?.name])
    ]
    return !query || fields.some((f) => f?.normalize('NFKC').toLowerCase().includes(query))
  })
  const scope = chosen.length ? visible.filter((v) => chosen.includes(v.id)) : visible
  const edit = scope.filter(editable),
    pending = scope.filter((v) => v.status === 'pending' && permitted(v))
  const approved = scope.filter((v) => v.status === 'approved' && mayHandleVoucher(context, v.id) && !(v.kind === 'closing' && period.monthCloseStatus))
  const toReview = sorted.filter((v) => v.status === 'pending' || v.status === 'approved')
  const drafts = sorted.filter(editable)
  const posted = sorted.filter((v) => v.status === 'posted')
  const role = context.assistantRole === 'solo' ? 'solo' : review ? 'reviewer' : 'accountant'
  const hint = !open
    ? book.active
      ? t.routeReadOnly
      : t.inactive
    : review && pending.length
      ? t.routeReview(pending.length)
      : review && approved.length
        ? t.routePost(approved.length)
        : !review && sources.length && !closing
          ? t.routeGenerate(sources.length)
          : !review && edit.length
            ? t.routeSubmit(edit.length)
            : !review && toReview.length
              ? t.routeReview(toReview.length)
              : posted.length
                ? t.routeDone(posted.length)
                : review
                  ? t.routeEmpty
                  : t.routeManual
  const reset = () => filter(defaults)
  const requestRows = (action: Request['action'], rows: Voucher[]) => {
    if (rows.length) setRequest({ action, rows })
    else context.notify(t.emptySelection)
  }
  const onDone = () => {
    setRequest(undefined)
    setChosen([])
    setFilters({ ...filters, status: 'all' })
  }
  const newDraft = active === 'new' && open && !review && !closing
  const list = current && !visible.includes(current) ? sorted : visible
  const index = list.findIndex((v) => v.id === current?.id)
  const available = visible.filter((v) =>
    review
      ? (v.status === 'pending' && permitted(v) && context.allows?.('approve') !== false) ||
        (v.status === 'approved' && mayHandleVoucher(context, v.id) &&
          context.allows?.('post') !== false &&
          !(v.kind === 'closing' && period.monthCloseStatus))
      : editable(v)
  )
  const all = chosen.length > 0 && chosen.length === available.length
  const earlier = filters.kind !== 'all' || filters.min || filters.max || filters.from || filters.to
  return (
    <div ref={top} className="@container min-w-0 text-sm">
      {!newDraft&&<FollowUps context={context} view={view} selected={current?.id}/>}
      {current || newDraft ? (
        <VoucherEditor
          key={[active, current?.revision, sequence].join('/')}
          context={context}
          voucher={current}
          newDate={newDate}
          openNext={(date) => {
            startOn(date)
            renew((n) => n + 1)
            view('new')
          }}
          prev={index > 0 ? list[index - 1]?.id : undefined}
          next={index >= 0 ? list[index + 1]?.id : undefined}
          back={() => view()}
          view={view}
          reset={reset}
        />
      ) : (
        <div className="space-y-3">
          {!context.client && (
            <Partner locale={locale} role={role}>
              {hint}
            </Partner>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto flex items-center gap-2 font-semibold">
              {review ? (context.assistantRole === 'solo' ? '自查清单' : t.checklist) : t.current}
              <span className="text-xs font-normal text-muted-foreground tabular-nums">
                {visible.length} / {sorted.length}
              </span>
            </h2>
            {review && <Quote p={context} selection={{ kind: 'review' }} />}
            {!review && book.active && <JournalLibrary p={context} />}
            {!book.active && (
              <Button onClick={() => go('opening')}>
                {t.opening}
                <Icon icon={ArrowRightIcon} />
              </Button>
            )}
            {open && !review && (
              <>
                {!closing && (
                  <Button variant={sources.length ? 'outline' : 'default'} onClick={() => view('new')}>
                    <Icon icon={Add01Icon} />
                    {t.new}
                  </Button>
                )}
                {!closing && sources.length > 0 && (
                  <Button onClick={() => setPicker(true)}>
                    <Icon icon={FilesIcon} />
                    {t.generate} ({sources.length})
                  </Button>
                )}
                {edit.length > 0 && (
                  <Button onClick={() => requestRows('submit', edit)}>
                    <Icon icon={SentIcon} />
                    {t.bulkSubmit} ({edit.length})
                  </Button>
                )}
                {context.canVisit?.('review') !== false && !!toReview.length && (
                  <Button variant={edit.length ? 'outline' : 'default'} onClick={() => go('review')}>
                    {t.handoff} ({toReview.length})<Icon icon={ArrowRightIcon} />
                  </Button>
                )}
              </>
            )}
            {open && review && (
              <>
                {context.canVisit?.('journal') !== false && !!drafts.length && (
                  <Button variant="outline" onClick={() => go('journal', drafts[0].id)}>
                    {t.write} ({drafts.length})
                  </Button>
                )}
                {context.allows?.('reject') !== false && !!chosen.length && !!pending.length && (
                  <Button variant="outline" onClick={() => requestRows('reject', pending)}>
                    <Icon icon={Undo02Icon} />
                    {t.reject}
                  </Button>
                )}
                {context.allows?.('approve') !== false && !!pending.length && (
                  <Button onClick={() => requestRows('approve', pending)}>
                    <Icon icon={TickDouble01Icon} />
                    {context.assistantRole === 'solo' ? '批量自查确认' : t.bulkApprove} ({pending.length})
                  </Button>
                )}
                {context.allows?.('post') !== false && !!approved.length && (
                  <Button
                    variant={pending.length ? 'outline' : 'default'}
                    onClick={() => requestRows('post', approved)}
                  >
                    <Icon icon={BookOpenCheckIcon} />
                    {t.bulkPost} ({approved.length})
                  </Button>
                )}
              </>
            )}
            {book.active && !!posted.length && !drafts.length && !toReview.length && (
              <>
                <Button variant="outline" onClick={() => go('ledger')}>
                  {t.ledger}
                </Button>
                {open && (
                  <Button onClick={() => go('close')}>
                    {t.periodEnd}
                    <Icon icon={ArrowRightIcon} />
                  </Button>
                )}
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 basis-60 @min-[820px]:max-w-80">
              <Icon icon={Search01Icon} aria-hidden className="absolute top-2 left-2.5 size-4 text-muted-foreground" />
              <Input
                className="pl-8"
                aria-label={t.query}
                placeholder={t.query}
                value={filters.query}
                onChange={(e) => filter({ query: e.target.value })}
              />
            </div>
            <Choice
              label={t.status}
              value={filters.status}
              className="w-36"
              change={(status) => filter({ status })}
              options={statuses.map((s) => [s, (s === 'all' ? t.status + ' · ' : '') + t[s]])}
            />
            <Button
              variant={expanded || earlier ? 'secondary' : 'outline'}
              aria-expanded={expanded}
              onClick={() => expand(!expanded)}
            >
              <Icon icon={ListFilterIcon} />
              {t.filters}
            </Button>
            {(earlier || filters.status !== 'all' || filters.query) && (
              <Button size="sm" variant="ghost" onClick={reset}>
                {t.reset}
              </Button>
            )}
            <span className="ml-auto text-xs text-muted-foreground">
              {chosen.length ? t.selected + ' ' + chosen.length : t.unit}
            </span>
          </div>
          {expanded && (
            <div className="flex flex-wrap items-end gap-2 border-y py-2">
              <div className="space-y-1 text-xs text-muted-foreground">
                {t.kind}
                <Choice
                  label={t.kind}
                  value={filters.kind}
                  className="mt-1 w-32 bg-background text-foreground"
                  options={kinds.map((k) => [k, t[k]])}
                  change={(kind) => filter({ kind })}
                />
              </div>
              {(['from', 'to', 'min', 'max'] as const).map((key) => (
                <div key={key} className="flex min-w-0 flex-1 basis-32 flex-col gap-1 text-xs text-muted-foreground">
                  {t[key]}
                  <Input
                    type={key === 'from' || key === 'to' ? 'date' : 'text'}
                    aria-label={t[key]}
                    className="min-w-0 bg-background text-foreground"
                    value={filters[key]}
                    onChange={(e) => filter({ [key]: e.target.value })}
                  />
                </div>
              ))}
            </div>
          )}
          {invalid && (
            <p role="alert" className="text-xs text-destructive">
              {t.range}
            </p>
          )}
          {visible.length ? (
            <>
              <div className="min-w-0 overflow-hidden rounded-lg border">
                <Table aria-label={t.journal} className="text-[13px] tabular-nums @max-[620px]:block">
                  <TableHeader className="bg-muted/50 @max-[620px]:block">
                    <TableRow className="@max-[620px]:flex">
                      {open && (
                        <TableHead className="w-9 pl-3 @max-[620px]:flex @max-[620px]:w-auto @max-[620px]:items-center @max-[620px]:gap-2">
                          <Checkbox
                            disabled={!available.length}
                            aria-label={t.selectAll}
                            checked={all ? true : chosen.length ? 'indeterminate' : false}
                            onCheckedChange={() => setChosen(all ? [] : available.map((v) => v.id))}
                          />
                          <span className="@min-[620px]:hidden">{t.selectAll}</span>
                        </TableHead>
                      )}
                      <TableHead
                        className={cn(
                          'pl-3',
                          open ? '@max-[620px]:sr-only' : '@max-[620px]:flex @max-[620px]:items-center'
                        )}
                      >
                        {t.date} / {t.no}
                      </TableHead>
                      <TableHead className="@max-[620px]:sr-only">{t.memo}</TableHead>
                      <TableHead className="hidden @min-[900px]:table-cell">{t.source}</TableHead>
                      <TableHead className="text-right @max-[620px]:ml-auto @max-[620px]:flex @max-[620px]:items-center">
                        {t.amount}
                      </TableHead>
                      <TableHead className="@max-[620px]:sr-only">{t.state}</TableHead>
                      <TableHead className="hidden @min-[1040px]:table-cell">
                        {t.author} / {t.reviewer}
                      </TableHead>
                      <TableHead className="w-9 @max-[620px]:hidden">
                        <span className="sr-only">{t.open}</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="@max-[620px]:block">
                    {visible.map((v) => {
                      const canSelect = open && available.includes(v)
                      const marked = chosen.includes(v.id)
                      const entry = v.entries[0]
                      const label = voucherLabel(v, period.id, t)
                      const cash = links.get(v.id)
                      const account = book.accounts.find((a) => a.code === entry?.code)
                      const error = editable(v) && validate(book, period, v, locale)
                      return (
                        <TableRow
                          key={v.id}
                          className={cn(
                            'cursor-pointer @max-[620px]:grid @max-[620px]:grid-cols-[auto_minmax(0,1fr)_auto]',
                            marked && 'bg-primary/5'
                          )}
                          onClick={() => view(v.id)}
                        >
                          {open && (
                            <TableCell
                              className="pl-3 @max-[620px]:row-span-2 @max-[620px]:self-center"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <Checkbox
                                aria-label={t.selectedVoucher + ' ' + label}
                                disabled={!canSelect}
                                checked={marked}
                                onCheckedChange={(checked) =>
                                  setChosen(checked ? [...chosen, v.id] : chosen.filter((id) => id !== v.id))
                                }
                              />
                            </TableCell>
                          )}
                          <TableCell className="py-2.5 pl-3 @max-[620px]:col-start-2 @max-[620px]:row-start-1 @max-[620px]:flex @max-[620px]:flex-wrap @max-[620px]:items-center @max-[620px]:gap-x-2 @max-[620px]:pb-0 @max-[620px]:pl-2">
                            <Button
                              size="sm"
                              variant="link"
                              className="h-auto p-0"
                              onClick={(e) => {
                                e.stopPropagation()
                                view(v.id)
                              }}
                            >
                              {label}
                            </Button>
                            <p className="mt-1 text-xs text-muted-foreground @max-[620px]:mt-0">{v.date}</p>
                          </TableCell>
                          <TableCell className="min-w-44 max-w-80 @max-[620px]:col-start-2 @max-[620px]:row-start-2 @max-[620px]:min-w-0 @max-[620px]:max-w-full">
                            <p className="truncate font-medium" title={v.summary}>
                              {v.summary || '—'}
                            </p>
                            <p
                              className={cn(
                                'mt-1 truncate text-xs',
                                error ? 'text-destructive' : 'text-muted-foreground'
                              )}
                            >
                              {error ||
                                [v.source || cash?.number || t[v.kind], account?.name, entry?.aux]
                                  .filter(Boolean)
                                  .join(' · ')}
                            </p>
                          </TableCell>
                          <TableCell className="hidden @min-[900px]:table-cell">
                            {v.source ?? (cash ? t.linked : v.kind === 'regular' ? t.manual : t[v.kind])}
                          </TableCell>
                          <TableCell className="text-right font-medium @max-[620px]:col-start-3 @max-[620px]:row-start-1 @max-[620px]:pb-0">
                            {money(total(v.entries))}
                          </TableCell>
                          <TableCell className="@max-[620px]:col-start-3 @max-[620px]:row-start-2 @max-[620px]:text-right">
                            <Mark t={t} v={v} />
                          </TableCell>
                          <TableCell className="hidden text-xs text-muted-foreground @min-[1040px]:table-cell">
                            <span>{v.author}</span>
                            <p className="mt-1">{v.reviewer ?? '—'}</p>
                          </TableCell>
                          <TableCell className="@max-[620px]:hidden">
                            <Icon icon={ArrowRight01Icon} className="size-4 text-muted-foreground" aria-hidden />
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
              <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
                <p>{open && available.length ? t.selectionHint : t.postedOnly}</p>
                <div className="flex flex-wrap gap-3 font-medium text-foreground tabular-nums">
                  {(['debit', 'credit'] as const).map((side) => (
                    <span key={side}>
                      {t[side]} {money(scope.reduce((s, v) => s + total(v.entries, side), 0))}
                    </span>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="flex min-h-40 flex-col items-center justify-center gap-3 border-y text-[13px] text-muted-foreground">
              <Icon icon={FilesIcon} className="size-6" aria-hidden />
              <p>
                {!sorted.length
                  ? !open
                    ? book.active
                      ? t.closed
                      : t.inactive
                    : review
                      ? t.noReview
                      : t.noDraft
                  : t.empty}
              </p>
              {review && !sorted.length && open && (
                <Button variant="outline" onClick={() => go('journal')}>
                  {t.write}
                  <Icon icon={ArrowRightIcon} />
                </Button>
              )}
            </div>
          )}
          {picker && <SourcePicker context={context} sources={sources} close={() => setPicker(false)} />}
          {request && (
            <Decide context={context} request={request} close={() => setRequest(undefined)} completed={onDone} />
          )}
        </div>
      )}
    </div>
  )
}
