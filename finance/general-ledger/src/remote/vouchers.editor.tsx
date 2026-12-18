import { canStartCorrection } from '../domain/corrections'
import { Quote } from './Quote'
import { useId, useState } from 'react'
import { Icon, Button, Input, Label, cn } from '@xpert-ai/shadcn-ui'
import {
  AlertCircleIcon,
  ArrowLeft01Icon,
  ArrowLeftIcon,
  ArrowRight01Icon,
  ArrowRightIcon,
  BookOpenCheckIcon,
  FileTextIcon,
  FloppyDiskIcon,
  LockKeyholeIcon,
  RotateCcwIcon,
  SentIcon,
  ShieldCheckIcon,
  Tick02Icon,
  Undo02Icon
} from '@hugeicons/core-free-icons'
import type { FinanceProps } from './view-types'
import type { Draft, Entry, Voucher } from '../domain/types'
import { money, validate } from '../domain/ledger'
import { people } from '../simulation/actions.js'
import { Partner, usePending } from './shared'
import { Decide, type Decision, type Request } from './vouchers.actions'
import { editRow, Entries, parseRow } from './vouchers.entries'
import { ActionDialog, ConfirmAction, Mark, Preview, editable, fingerprint, total } from './vouchers.ui'
import { voucherText } from './vouchers.locale'

type EditorProps = {
  context: FinanceProps
  voucher?: Voucher
  next?: string
  prev?: string
  back: () => void
  view: (id: string) => void
  reset: () => void
}
const empty = (): Entry => ({ code: '', debit: 0, credit: 0 })

export function VoucherEditor({ context, voucher: v, prev, next, back, view, reset }: EditorProps) {
  const { locale, book, period, page, go, run } = context
  const t = voucherText[locale]
  const review = page === 'review'
  const open = book.active && period.status === 'open'
  const closing = period.vouchers.some((row) => row.kind === 'closing')
  const canEdit = !review && open && !closing && (!v || editable(v))
  const canFill = canEdit && v?.kind !== 'reversal'
  const source = period.sources.find((s) => s.id === v?.source)
  const parent = period.vouchers.find((item) => item.id === v?.corrects)
  const children = period.vouchers.filter((item) => item.corrects && item.corrects === (v?.corrects ?? v?.id))
  const related = [parent ?? v, ...children].filter((item): item is Voucher => !!item && item !== v)
  const canCorrect = open && v && canStartCorrection(period, v)
  const initial = v ?? { date: period.id + '-01', summary: '', evidence: '', entries: [empty(), empty()] }
  const [date, setDate] = useState(initial.date)
  const [summary, setSummary] = useState(initial.summary)
  const [evidence, setEvidence] = useState(initial.evidence)
  const [rows, setRows] = useState(() => initial.entries.map(editRow))
  const [original, setOriginal] = useState(false)
  const [request, setRequest] = useState<Request>()
  const [depart, setDepart] = useState<() => void>()
  const [restore, setRestore] = useState(false)
  const [discard, setDiscard] = useState(false)
  const id = useId()
  const entries = rows.map(parseRow)
  const debit = total(entries),
    credit = total(entries, 'credit')
  const difference = debit - credit
  const badAmount = !Number.isSafeInteger(debit) || !Number.isSafeInteger(credit)
  const draft: Draft = { date, summary: summary.trim(), evidence: evidence.trim(), entries }
  const error = badAmount ? t.invalidMoney : validate(book, period, v?.kind === 'closing' ? v : draft, locale)
  const changed =
    canEdit &&
    (date !== initial.date ||
      summary !== initial.summary ||
      evidence !== initial.evidence ||
      fingerprint(entries) !== fingerprint(initial.entries))
  usePending(changed)
  const differs = source && fingerprint(entries) !== fingerprint(source.entries)
  const role = review ? 'reviewer' : 'accountant'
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
                : t.routeInspect(v.id)
  function leave(fn: () => void) {
    if (changed) setDepart(() => fn)
    else fn()
  }
  async function save(submit: boolean) {
    if (!canEdit || badAmount || (submit && error)) return
    if (await run({ type: 'save', draft, id: v?.id, revision: v?.revision, submit })) {
      reset()
      if (!v) back()
    }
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
  const audience = v?.status === 'approved' ? people.post : v?.status === 'pending' ? people.review : people.prepare
  const nextTarget =
    v &&
    period.vouchers.find(
      (other) =>
        other.id !== v.id && (review ? other.status === 'pending' || other.status === 'approved' : editable(other))
    )
  return (
    <div className="min-w-0 space-y-3">
      <Partner locale={locale} role={role}>
        {hint}
      </Partner>
      <header className="flex flex-wrap items-center gap-2 border-b pb-3">
        <Button size="sm" variant="ghost" className="pl-1" onClick={() => leave(back)}>
          <Icon icon={ArrowLeftIcon} />
          {t.back}
        </Button>
        <span className="mx-1 h-4 border-l" />
        <h2 className="font-semibold">{v ? t[v.kind] + ' · ' + (v.number ?? v.id) : t.new}</h2>
        {v && <Quote p={context} selection={{ kind: 'voucher', id: v.id }} disabled={changed} />}
        {v && (
          <>
            <Mark t={t} v={v} />
            <span className="text-xs text-muted-foreground">
              {t.revision} {v.revision}
            </span>
            <div className="ml-auto flex items-center gap-1">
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
      </header>
      {v?.reason && (
        <p className="flex items-start gap-2 rounded-md bg-amber-500/10 px-3 py-2 text-[13px] text-amber-800 dark:text-amber-200">
          <Icon icon={Undo02Icon} aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">
            {t.reason} · {v.reason}
          </span>
        </p>
      )}
      <div className="grid min-w-0 gap-3 @min-[620px]:grid-cols-[10rem_1fr_auto]">
        <div className="grid min-w-0 content-start gap-1.5">
          <Label className="text-xs text-muted-foreground" htmlFor={canEdit ? id + 'date' : undefined}>
            {t.date}
          </Label>
          {canEdit ? (
            <Input id={id + 'date'} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          ) : (
            <span className="font-medium tabular-nums">{date}</span>
          )}
        </div>
        <div className="grid min-w-0 content-start gap-1.5">
          <Label className="text-xs text-muted-foreground" htmlFor={canEdit ? id + 'summary' : undefined}>
            {t.memo}
          </Label>
          {canEdit ? (
            <Input
              id={id + 'summary'}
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
          <span className="text-xs text-muted-foreground">{t.source}</span>
          <Button
            variant="link"
            size="sm"
            className="h-auto w-fit justify-start px-0"
            disabled={!source && !evidence.trim()}
            onClick={() => setOriginal(true)}
          >
            <Icon icon={FileTextIcon} />
            {source?.id ?? (v && v.kind !== 'regular' ? t[v.kind] : t.manual)}
            <Icon icon={ArrowRight01Icon} />
          </Button>
        </div>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Label htmlFor={canEdit ? id + 'evidence' : undefined} className="text-xs text-muted-foreground">
          {t.evidence}
        </Label>
        {canEdit ? (
          <Input
            id={id + 'evidence'}
            className="min-w-0 flex-1 basis-60"
            placeholder={t.addNote}
            value={evidence}
            maxLength={500}
            onChange={(e) => setEvidence(e.target.value)}
          />
        ) : (
          <p className="min-w-0 text-[13px] [overflow-wrap:anywhere]">{evidence}</p>
        )}
      </div>
      {!!related.length && (
        <div className="flex flex-wrap items-center gap-2 border-y py-1.5">
          <span className="text-xs text-muted-foreground">{t.related}</span>
          {related.map((r) => (
            <Button key={r.id} variant="link" className="h-auto px-1" size="sm" onClick={() => leave(() => view(r.id))}>
              {t[r.kind]} · {r.number ?? r.id}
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
      <Entries context={context} canEdit={canFill} rows={rows} setRows={setRows} visit={(code) => go('ledger', code)} />
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        {[
          [t.author, v?.author ?? people.prepare],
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
          {error ? (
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
              {v?.kind === 'regular' && !v.source && (
                <Button variant="ghost" onClick={() => setDiscard(true)}>
                  {t.discard}
                </Button>
              )}
              <Button variant="outline" disabled={badAmount} onClick={() => save(false)}>
                <Icon icon={FloppyDiskIcon} />
                {t.save}
              </Button>
              <Button disabled={!!error} onClick={() => save(true)}>
                <Icon icon={SentIcon} />
                {t.submit}
              </Button>
            </>
          ) : (
            v && (
              <>
                {open &&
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
                {open &&
                  (v.status === 'pending' || v.status === 'approved') &&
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
                        {t.approve}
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
          detail={[v.id, v.summary, t.discardNote].filter(Boolean).join(' · ')}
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
