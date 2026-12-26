import { canStartCorrection } from '../domain/corrections'
import { Quote } from './Quote'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Icon, Button, Input, Label } from '@xpert-ai/shadcn-ui'
import {
  AlertCircleIcon,
  ArrowLeft01Icon,
  ArrowLeftIcon,
  ArrowRight01Icon,
  ArrowRightIcon,
  BookOpenCheckIcon,
  EraserIcon,
  FileAddIcon,
  FileImportIcon,
  FileTextIcon,
  FloppyDiskIcon,
  KeyboardIcon,
  LockKeyholeIcon,
  PrinterIcon,
  RotateCcwIcon,
  SentIcon,
  ShieldCheckIcon,
  Tick02Icon,
  Undo02Icon
} from '@hugeicons/core-free-icons'
import type { FinanceProps } from './view-types'
import type { Draft, Entry, Voucher } from '../domain/types'
import { money, validate } from '../domain/ledger'
import { monthEnd } from '../domain/book'
import { currentLinks, preservesCashLink } from '../domain/cash-links'
import { willDiscardOnUnlink } from '../domain/cashbook'
import { people } from '../simulation/actions.js'
import { Partner, usePending } from './shared'
import { Decide, type Decision, type Request } from './vouchers.actions'
import { editRow, Entries, parseRow } from './vouchers.entries'
import { ActionDialog, ConfirmAction, Mark, Preview, editable, fingerprint, total } from './vouchers.ui'
import { voucherText } from './vouchers.locale'
import { documentCount, voucherLabel } from './vouchers.model'
import { ShortcutDialog, TemplateDialog } from './vouchers.tools'
import { PrintDialog } from './vouchers.print'
import { SaveTemplate, FileLinks } from './vouchers.library'
import { mayHandleVoucher } from './follow-ups'
import { numberRule } from '../domain/documents-number'

type EditorProps = {
  context: FinanceProps
  voucher?: Voucher
  next?: string
  prev?: string
  newDate?: string
  openNext: (date: string) => void
  back: () => void
  view: (id: string) => void
  reset: () => void
}
const empty = (): Entry => ({ code: '', debit: 0, credit: 0 })

export function VoucherEditor({ context, voucher: v, prev, next, back, view, reset, newDate, openNext }: EditorProps) {
  const { locale, book, period, page, go, run } = context
  const t = voucherText[locale]
  const review = page === 'review'
  const open = book.active && period.status === 'open' && !(v?.kind === 'closing' && period.monthCloseStatus)
  const closing = period.vouchers.some((row) => row.kind === 'closing')
  const canEdit = context.allows?.('save') !== false && !review && open && !closing && (!v || editable(v))
  const direct = v && period.cashRecords?.find((row) => row.voucherId === v.id)
  const linked =
    direct ??
    (v?.kind === 'replacement'
      ? currentLinks(period).get(v.status === 'posted' ? v.id : (v.corrects ?? ''))
      : undefined)
  const canFill = canEdit && !direct && v?.kind !== 'reversal'
  const free = canFill && (!v || (!v.source && !v.bankOrigins && v.kind === 'regular'))
  const source = period.sources.find((s) => s.id === v?.source)
  const parent = period.vouchers.find((item) => item.id === v?.corrects)
  const children = period.vouchers.filter((item) => item.corrects && item.corrects === (v?.corrects ?? v?.id))
  const related = [parent ?? v, ...children].filter((item): item is Voucher => !!item && item !== v)
  const canCorrect = context.allows?.('correct') !== false && open && v && canStartCorrection(period, v)
  const initial: Draft = v ?? {
    date: newDate || period.id + '-01',
    summary: '',
    evidence: '',
    entries: [empty(), empty()]
  }
  const [date, setDate] = useState(initial.date)
  const [summary, setSummary] = useState(initial.summary)
  const [evidence, setEvidence] = useState(initial.evidence)
  const [count, setCount] = useState(String(initial.attachmentCount ?? ''))
  const [note, setNote] = useState(initial.note ?? '')
  const [dialog, showDialog] = useState<'print' | 'clear' | 'template' | 'shortcuts'>()
  const closeDialog = () => showDialog(undefined)
  const saving = useRef(false)
  const summaryInput = useRef<HTMLInputElement>(null)
  const [rows, setRows] = useState(() => initial.entries.map(editRow))
  const [original, setOriginal] = useState(false)
  const [request, setRequest] = useState<Request>()
  const [depart, setDepart] = useState<() => void>()
  const [restore, setRestore] = useState(false)
  const [discard, setDiscard] = useState(false)
  const id = useId()
  const entries = rows.map(parseRow)
  // Enter can start a following entry. Never submit untouched padding or discard partially filled rows.
  if (canFill) {
    while (entries.length > 2) {
      const row = rows[entries.length - 1]
      if (row.code || row.memo || row.debit || row.credit || row.aux || row.flow) break
      entries.pop()
    }
  }
  const debit = total(entries),
    credit = total(entries, 'credit')
  const difference = debit - credit
  const badAmount = !Number.isSafeInteger(debit) || !Number.isSafeInteger(credit)
  const attachmentCount = documentCount(count)
  const draft: Draft = {
    date,
    summary: summary.trim(),
    evidence: evidence.trim(),
    entries,
    attachmentCount: attachmentCount ?? undefined,
    note: note.trim() || undefined
  }
  const invalid = badAmount
    ? t.invalidMoney
    : attachmentCount === null
      ? t.countError
      : canEdit && v && !preservesCashLink(book, period, v, draft)
        ? t.cashMismatch
        : ''
  const error = invalid || validate(book, period, v?.kind === 'closing' ? v : draft, locale)
  const changed =
    canEdit &&
    (date !== initial.date ||
      summary !== initial.summary ||
      evidence !== initial.evidence ||
      count !== String(initial.attachmentCount ?? '') ||
      note !== (initial.note ?? '') ||
      fingerprint(entries) !== fingerprint(initial.entries))
  const canSave = canEdit && !invalid && (!!v || changed)
  usePending(changed)
  const differs = source && fingerprint(entries) !== fingerprint(source.entries)
  const role = context.assistantRole === 'solo' ? 'solo' : review ? 'reviewer' : 'accountant'
  const hint = !open
    ? t.routeReadOnly
    : !v
      ? t.routeManual
      : v.status === 'posted'
        ? t.routePosted
        : v.kind === 'closing'
          ? t.routeClosing
          : v.reason && editable(v)
            ? t.routeFix(v.reason)
            : v.status === 'approved'
              ? t.routePost(1)
              : source
                ? t.routeCompare(source.id, money(total(source.entries)))
                : t.routeInspect(voucherLabel(v, period.id, t))
  function leave(fn: () => void) {
    if (changed) setDepart(() => fn)
    else fn()
  }
  async function save(submit: boolean, another = false) {
    if (saving.current || !canSave || ((submit || another) && error)) return
    saving.current = true
    try {
      if (await run({ type: 'save', draft, id: v?.id, revision: v?.revision, submit })) {
        reset()
        if (another) openNext(date)
        else if (!v) back()
      }
    } finally {
      saving.current = false
    }
  }
  useEffect(() => {
    if (!canEdit) return
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if (
        event.isComposing ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== 's'
      )
        return
      event.preventDefault()
      if (event.repeat || document.querySelector('[role="dialog"],[role="alertdialog"],[role="listbox"]')) return
      if (!canSave) context.notify(invalid || error)
      else void save(false)
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  })
  const advanceHeader = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    event.preventDefault()
    const fields = Array.from(
      event.currentTarget.closest('[data-voucher]')?.querySelectorAll<HTMLInputElement>('input:not(:disabled)') ?? []
    )
    fields[fields.indexOf(event.currentTarget) + 1]?.focus()
  }
  function decide(action: Decision) {
    if (!v) return
    const batch =
      action === 'post' && v.corrects
        ? period.vouchers.filter(
            (item) => (item.id === v.corrects || item.corrects === v.corrects) && item.status !== 'posted'
          )
        : [v]
    if (action === 'post' && batch.some((item) => item.status !== 'approved')) {
      context.notify(t.correctionTogether)
      return
    }
    setRequest({ action, rows: batch })
  }
  const audience = context.assistantRole === 'solo'
    ? locale === 'zh-CN'
      ? '当前用户 · 单人自查'
      : 'Signed-in user · solo self-check'
    : book.team
    ? locale === 'zh-CN'
      ? '当前授权成员'
      : 'Signed-in member'
    : v?.status === 'approved'
      ? people.post
      : v?.status === 'pending'
        ? people.review
        : people.prepare
  const nextTarget =
    v &&
    period.vouchers.find(
      (other) =>
        other.id !== v.id && (review ? other.status === 'pending' || other.status === 'approved' : editable(other))
    )
  return (
    <div className="min-w-0 space-y-3" data-voucher="">
      <Partner locale={locale} role={role}>
        {hint}
      </Partner>
      <header className="flex flex-wrap items-center gap-2 border-b pb-3">
        <Button size="sm" variant="ghost" className="pl-1" onClick={() => leave(back)}>
          <Icon icon={ArrowLeftIcon} />
          {t.back}
        </Button>
        <span className="mx-1 h-4 border-l" />
        <h2 className="font-semibold">{t.voucher}</h2>
        {v && (
          <span className="text-xs text-muted-foreground">
            {t[v.kind]} · {voucherLabel(v, period.id, t)}
          </span>
        )}
        {!v && <span className="text-xs text-muted-foreground">{t.unsaved}</span>}
        {v && <Quote p={context} selection={{ kind: 'voucher', id: v.id }} disabled={changed} />}
        {v && !book.team?.as && <FileLinks p={context} voucher={v} disabled={changed} />}
        {v?.kind === 'regular' && !book.team?.as && !review && open && !closing && (
          <SaveTemplate p={context} voucher={v} disabled={changed || !!error} />
        )}
        {v && (
          <>
            <Mark t={t} v={v} />
            <span className="text-xs text-muted-foreground">
              {t.revision} {v.revision}
            </span>
            <div className="flex items-center gap-1">
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={t.prev}
                title={t.prev}
                disabled={!prev}
                onClick={() => prev && leave(() => view(prev))}
              >
                <Icon icon={ArrowLeft01Icon} />
              </Button>
              <Button
                size="icon-sm"
                variant="outline"
                aria-label={t.next}
                title={t.next}
                disabled={!next}
                onClick={() => next && leave(() => view(next))}
              >
                <Icon icon={ArrowRight01Icon} />
              </Button>
            </div>
          </>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {free && (
            <>
              <Button variant="outline" size="sm" onClick={() => showDialog('template')}>
                <Icon icon={FileImportIcon} />
                {t.template}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => showDialog('clear')}>
                <Icon icon={EraserIcon} />
                {t.clear}
              </Button>
            </>
          )}
          {canFill && (
            <Button variant="ghost" size="sm" onClick={() => showDialog('shortcuts')}>
              <Icon icon={KeyboardIcon} />
              {t.shortcuts}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => (invalid ? context.notify(t.invalidPrint) : showDialog('print'))}
          >
            <Icon icon={PrinterIcon} />
            {t.print}
          </Button>
        </div>
      </header>
      {v?.reason && (
        <p className="flex items-start gap-2 rounded-md bg-amber-500/10 px-3 py-2 text-[13px] text-amber-800 dark:text-amber-200">
          <Icon icon={Undo02Icon} aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">
            {t.reason} · {v.reason}
          </span>
        </p>
      )}
      {linked && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 px-3 py-1 text-xs">
          <Button variant="link" size="sm" className="h-auto px-0" onClick={() => go('cashbook', linked.account)}>
            {t.linked} · {linked.number}
            <Icon icon={ArrowRight01Icon} />
          </Button>
          <span>
            {linked.summary} · {money(linked.income || linked.expense)}
          </span>
          {canEdit && (
            <span className="text-muted-foreground">
              {!direct ? t.cashMismatch : willDiscardOnUnlink(period, direct) ? t.generatedHint : t.linkedHint}
            </span>
          )}
        </div>
      )}
      <div className="grid min-w-0 grid-cols-2 gap-3 @min-[720px]:grid-cols-[auto_auto_10rem_1fr_6.5rem_auto]">
        <div className="grid content-start gap-1.5">
          <span className="text-xs text-muted-foreground">{t.prefix}</span>
          <span className="flex h-9 w-fit min-w-10 items-center justify-center rounded-md border bg-muted/40 font-medium">
            {v?.number?.split('-')[0] ?? (book.team?.as ? '—' : numberRule(book, period).prefix)}
          </span>
        </div>
        <div className="grid content-start gap-1.5">
          <span className="text-xs text-muted-foreground">{t.no}</span>
          <span className="flex h-9 items-center text-[13px] tabular-nums">{v?.number ?? t.unnumbered}</span>
        </div>
        <div className="grid min-w-0 content-start gap-1.5">
          <Label className="text-xs text-muted-foreground" htmlFor={canEdit && !linked ? id + 'date' : undefined}>
            {t.date}
          </Label>
          {canEdit && !linked ? (
            <Input
              id={id + 'date'}
              type="date"
              value={date}
              min={period.id + '-01'}
              max={monthEnd(period.id)}
              onKeyDown={advanceHeader}
              onChange={(e) => setDate(e.target.value)}
            />
          ) : (
            <span className="font-medium tabular-nums">{date}</span>
          )}
        </div>
        <div className="grid min-w-0 content-start gap-1.5 @max-[720px]:col-span-2 @max-[720px]:row-start-3">
          <Label className="text-xs text-muted-foreground" htmlFor={canEdit ? id + 'summary' : undefined}>
            {t.memo}
          </Label>
          {canEdit ? (
            <Input
              id={id + 'summary'}
              ref={summaryInput}
              onKeyDown={advanceHeader}
              value={summary}
              maxLength={200}
              placeholder={t.memo}
              onChange={(e) => setSummary(e.target.value)}
            />
          ) : (
            <p className="font-medium [overflow-wrap:anywhere]">{summary || '—'}</p>
          )}
        </div>
        <div className="grid min-w-0 content-start gap-1.5">
          <Label htmlFor={canEdit ? id + 'count' : undefined} className="text-xs text-muted-foreground">
            {t.attachments}
          </Label>
          {canEdit ? (
            <Input
              id={id + 'count'}
              inputMode="numeric"
              className="text-right tabular-nums"
              placeholder="—"
              value={count}
              onChange={(e) => setCount(e.target.value)}
              aria-invalid={attachmentCount === null}
              onKeyDown={advanceHeader}
            />
          ) : (
            <span className="tabular-nums">{count || '—'}</span>
          )}
        </div>
        <div className="grid min-w-0 content-start gap-1.5 @max-[720px]:hidden">
          <span className="text-xs text-muted-foreground">{t.source}</span>
          <Button
            variant="link"
            size="sm"
            className="h-auto w-fit justify-start px-0"
            disabled={!source && !evidence.trim()}
            onClick={() => setOriginal(true)}
          >
            <Icon icon={FileTextIcon} />
            {source?.id ?? (linked ? linked.number : v && v.kind !== 'regular' ? t[v.kind] : t.manual)}
            <Icon icon={ArrowRight01Icon} />
          </Button>
        </div>
      </div>
      <div className="grid min-w-0 gap-3 @min-[620px]:grid-cols-[3fr_2fr]">
        <div className="grid min-w-0 content-start gap-1.5">
          <Label htmlFor={canEdit ? id + 'evidence' : undefined} className="text-xs text-muted-foreground">
            {t.evidence}
            <span aria-hidden="true" className="font-normal">
              {' '}
              · {t.attachmentIndex}
            </span>
          </Label>
          {canEdit ? (
            <Input
              id={id + 'evidence'}
              aria-label={t.evidence}
              className="min-w-0"
              placeholder={t.attachmentHint}
              onKeyDown={advanceHeader}
              value={evidence}
              maxLength={4000}
              onChange={(e) => setEvidence(e.target.value)}
            />
          ) : (
            <p className="min-w-0 text-[13px] [overflow-wrap:anywhere]">{evidence}</p>
          )}
        </div>
        <div className="grid min-w-0 content-start gap-1.5">
          <Label htmlFor={canEdit ? id + 'note' : undefined} className="text-xs text-muted-foreground">
            {t.note}
          </Label>
          {canEdit ? (
            <Input
              id={id + 'note'}
              value={note}
              placeholder={t.noteHint}
              maxLength={2000}
              onChange={(e) => setNote(e.target.value)}
              onKeyDown={advanceHeader}
            />
          ) : (
            <p className="text-[13px] [overflow-wrap:anywhere]">{note || '—'}</p>
          )}
        </div>
        <Button
          variant="link"
          className="h-auto w-fit px-0 @min-[720px]:hidden"
          size="sm"
          disabled={!source && !evidence.trim()}
          onClick={() => setOriginal(true)}
        >
          <Icon icon={FileTextIcon} />
          {source?.id ?? t.original}
          <Icon icon={ArrowRight01Icon} />
        </Button>
      </div>
      {!!related.length && (
        <div className="flex flex-wrap items-center gap-2 border-y py-1.5">
          <span className="text-xs text-muted-foreground">{t.related}</span>
          {related.map((r) => (
            <Button key={r.id} variant="link" className="h-auto px-1" size="sm" onClick={() => leave(() => view(r.id))}>
              {t[r.kind]} · {voucherLabel(r, period.id, t)}
              <Icon icon={ArrowRight01Icon} />
            </Button>
          ))}
        </div>
      )}
      {differs && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
          <Icon icon={AlertCircleIcon} className="size-4" aria-hidden />
          {t.changed}
          <Button size="xs" variant="link" onClick={() => setOriginal(true)}>
            {t.original}
          </Button>
        </div>
      )}
      <Entries
        context={context}
        canEdit={canFill}
        editMemos={canEdit && v?.kind !== 'reversal'}
        summary={summary}
        rows={rows}
        setRows={setRows}
        visit={(code) => go('ledger', code)}
      />
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        {[
          [t.author, v?.author ?? (book.team ? '—' : people.prepare)],
          [t.reviewer, v?.reviewer],
          [t.postedBy, v?.postedBy],
          ...(v?.approval ? [[locale === 'zh-CN' ? '审签版本' : 'Approved revision', 'v' + v.approval.revision]] : []),
          ...(v?.postingSeq ? [[locale === 'zh-CN' ? '过账序号' : 'Posting sequence', String(v.postingSeq)]] : [])
        ].map(([label, person]) => (
          <span key={label}>
            {label} <span className="font-medium text-foreground">{person ?? '—'}</span>
          </span>
        ))}
      </div>
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 border-t bg-background py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-[13px]" role="status">
          {!v && !changed ? (
            <span className="text-xs text-muted-foreground">{t.saveHint}</span>
          ) : error ? (
            <span className="flex items-center gap-1 text-destructive">
              <Icon icon={AlertCircleIcon} className="size-4 shrink-0" aria-hidden />
              {error}
            </span>
          ) : (
            <span className="flex items-center gap-1 font-medium text-primary">
              <Icon icon={Tick02Icon} className="size-4" aria-hidden />
              {t.balance} · {money(debit)}
            </span>
          )}
          {!!difference && !badAmount && (
            <span className="text-destructive">
              {t.delta} {money(difference)}
            </span>
          )}
          {!open || v?.status === 'posted' ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <Icon icon={LockKeyholeIcon} className="size-3.5" />
              {open ? t.immutable : t.locked}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">
              {t.operator} · {audience}
            </span>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {canEdit ? (
            <>
              {v?.kind === 'regular' && !v.source && !linked && !v.bankOrigins && (
                <Button variant="ghost" onClick={() => setDiscard(true)}>
                  {t.discard}
                </Button>
              )}
              <Button variant="outline" disabled={!canSave} onClick={() => save(false)}>
                <Icon icon={FloppyDiskIcon} />
                {t.save}
              </Button>
              {free && (
                <Button variant="outline" title={t.saveHint} disabled={!!error} onClick={() => save(false, true)}>
                  <Icon icon={FileAddIcon} />
                  {t.saveNew}
                </Button>
              )}
              <Button disabled={!!error} onClick={() => save(true)}>
                <Icon icon={SentIcon} />
                {t.submit}
              </Button>
            </>
          ) : (
            v && (
              <>
                {open &&
                  context.allows?.('submit') !== false &&
                  editable(v) &&
                  (v.kind === 'closing' ? (
                    <Button onClick={() => decide('submit')}>
                      <Icon icon={SentIcon} />
                      {t.submit}
                    </Button>
                  ) : (
                    <Button onClick={() => go('journal', v.id)}>
                      {t.write}
                      <Icon icon={ArrowRightIcon} />
                    </Button>
                  ))}
                {open && mayHandleVoucher(context, v.id) &&
                  ((v.status === 'pending' &&
                    context.allows?.('approve') !== false &&
                    (!book.team || v.author !== context.collaborationCode)) ||
                    (v.status === 'approved' && context.allows?.('post') !== false)) &&
                  (!review ? (
                    <Button onClick={() => go('review', v.id)}>
                      {t.handoff}
                      <Icon icon={ArrowRightIcon} />
                    </Button>
                  ) : v.status === 'pending' ? (
                    <>
                      <Button variant="outline" onClick={() => decide('reject')}>
                        <Icon icon={Undo02Icon} />
                        {t.reject}
                      </Button>
                      <Button disabled={!!error} onClick={() => decide('approve')}>
                        <Icon icon={ShieldCheckIcon} />
                        {context.assistantRole === 'solo' ? '自查确认' : t.approve}
                      </Button>
                    </>
                  ) : (
                    <Button disabled={!!error} onClick={() => decide('post')}>
                      <Icon icon={BookOpenCheckIcon} />
                      {t.post}
                    </Button>
                  ))}
                {canCorrect && (
                  <Button variant="outline" onClick={() => decide('correct')}>
                    <Icon icon={RotateCcwIcon} />
                    {t.correct}
                  </Button>
                )}
                {v.status === 'posted' && (
                  <>
                    <Button variant="outline" onClick={() => go('ledger', v.entries[0]?.code)}>
                      {t.ledger}
                    </Button>
                    {open &&
                      (nextTarget ? (
                        <Button onClick={() => view(nextTarget.id)}>
                          {t.nextTask}
                          <Icon icon={ArrowRightIcon} />
                        </Button>
                      ) : (
                        <Button onClick={() => go('close')}>
                          {t.periodEnd}
                          <Icon icon={ArrowRightIcon} />
                        </Button>
                      ))}
                  </>
                )}
              </>
            )
          )}
        </div>
      </div>
      {dialog === 'shortcuts' && <ShortcutDialog t={t} close={closeDialog} />}
      {dialog === 'template' && free && (
        <TemplateDialog
          context={context}
          close={closeDialog}
          apply={(data) => {
            setSummary(data.summary)
            setRows(data.entries.map(editRow))
          }}
        />
      )}
      {dialog === 'clear' && free && (
        <ConfirmAction
          title={t.clearTitle}
          detail={t.clearHint}
          action={t.clear}
          cancel={t.cancel}
          close={closeDialog}
          submit={() => {
            setSummary('')
            setNote('')
            setCount('')
            setEvidence('')
            setRows([empty(), empty()].map(editRow))
            requestAnimationFrame(() => summaryInput.current?.focus())
          }}
        />
      )}
      {dialog === 'print' && (
        <PrintDialog context={context} voucher={v} draft={draft} unsaved={!v || changed} close={closeDialog} />
      )}
      {original && (
        <ActionDialog
          title={[t.evidence, source?.id].filter(Boolean).join(' · ')}
          detail={[book.company, source?.date ?? date, source?.summary ?? summary].join(' · ')}
          cancel={t.close}
          close={() => setOriginal(false)}
          action={source && canFill && differs ? t.restore : undefined}
          submit={() => {
            setOriginal(false)
            setRestore(true)
          }}
        >
          <p className="text-[13px] leading-6 [overflow-wrap:anywhere]">{source?.evidence ?? evidence}</p>
          {source && (
            <>
              <div className="border-t pt-3 text-xs font-medium text-muted-foreground">{t.compare}</div>
              <Preview context={context} entries={source.entries} />
            </>
          )}
        </ActionDialog>
      )}
      {restore && source && (
        <ConfirmAction
          title={t.restore}
          detail={t.restoreHint}
          cancel={t.cancel}
          action={t.restore}
          close={() => setRestore(false)}
          submit={() => setRows(source.entries.map(editRow))}
        />
      )}
      {discard && v && (
        <ConfirmAction
          title={t.discard}
          detail={[voucherLabel(v, period.id, t), v.summary, t.discardNote].filter(Boolean).join(' · ')}
          cancel={t.cancel}
          action={t.discard}
          close={() => setDiscard(false)}
          submit={async () => {
            if (await run({ type: 'discard', id: v.id })) {
              reset()
              back()
            }
          }}
        />
      )}
      {depart && (
        <ConfirmAction
          title={t.cancelEdit}
          detail={t.leave}
          cancel={t.cancel}
          action={t.cancelEdit}
          close={() => setDepart(undefined)}
          submit={depart}
        />
      )}
      {request && (
        <Decide
          context={context}
          request={request}
          close={() => setRequest(undefined)}
          completed={(action) => {
            setRequest(undefined)
            if (action === 'correct') {
              reset()
              back()
              go('journal')
            }
          }}
        />
      )}
    </div>
  )
}
