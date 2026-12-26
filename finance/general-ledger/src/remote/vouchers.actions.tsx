import { useId, useState } from 'react'
import { Icon, Button, Checkbox, Label, Textarea, cn } from '@xpert-ai/shadcn-ui'
import { ArrowDown01Icon } from '@hugeicons/core-free-icons'
import type { FinanceProps } from './view-types'
import type { Source, Voucher } from '../domain/types'
import { money, validate } from '../domain/ledger'
import { people } from '../simulation/actions.js'
import { voucherText } from './vouchers.locale'
import { voucherLabel } from './vouchers.model'
import { ActionDialog, ConfirmAction, Preview, fingerprint, total } from './vouchers.ui'

export type Decision = 'submit' | 'approve' | 'post' | 'reject' | 'correct'
export type Request = { action: Decision; rows: Voucher[] }

export function SourcePicker({
  context,
  sources,
  close
}: {
  context: FinanceProps
  sources: Source[]
  close: () => void
}) {
  const { locale, run, period, book } = context
  const t = voucherText[locale]
  const [selection, setSelection] = useState(() => sources.map((s) => s.id))
  const [open, expand] = useState('')
  const chosen = sources.filter((s) => selection.includes(s.id))
  const all = chosen.length === sources.length
  const split = chosen.some(
    (s) =>
      s.corrects &&
      ((!period.vouchers.some((v) => v.source === s.corrects) && !selection.includes(s.corrects)) ||
        sources.some((other) => other.corrects === s.corrects && !selection.includes(other.id)))
  )
  return (
    <ActionDialog
      wide
      title={t.generate + ' · ' + period.id}
      detail={t.batchSource}
      cancel={t.cancel}
      close={close}
      action={t.generateNow + ' (' + chosen.length + ')'}
      disabled={!chosen.length || split}
      submit={async () => {
        if (await run({ type: 'generate', sources: chosen.map((s) => s.id) })) close()
      }}
    >
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <Checkbox
          aria-label={t.selectAll}
          checked={all ? true : chosen.length ? 'indeterminate' : false}
          onCheckedChange={() => setSelection(all ? [] : sources.map((s) => s.id))}
        />
        <span>
          {t.selected} {chosen.length} / {sources.length}
        </span>
        <span className="ml-auto font-medium tabular-nums">
          {book.company} · {money(chosen.reduce((n, s) => n + total(s.entries), 0))}
        </span>
      </div>
      {split && (
        <p role="alert" className="text-[13px] text-destructive">
          {t.pair}
        </p>
      )}
      <div className="max-h-[53dvh] min-w-0 divide-y overflow-auto border-y">
        {sources.map((s) => (
          <div key={s.id} className="flex min-w-0 items-start gap-2 py-2.5">
            <Checkbox
              aria-label={s.id + ' ' + s.summary}
              className="mt-0.5"
              checked={selection.includes(s.id)}
              onCheckedChange={(value) =>
                setSelection(value ? [...selection, s.id] : selection.filter((id) => id !== s.id))
              }
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[13px] font-medium">
                <span className="[overflow-wrap:anywhere]">{s.summary}</span>
                <span className="ml-auto tabular-nums">{money(total(s.entries))}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-xs leading-5 text-muted-foreground">
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {[s.date, s.id, s.evidence, s.corrects && t[s.kind] + ' · ' + s.corrects].filter(Boolean).join(' · ')}
                </span>
                <Button
                  variant="link"
                  size="xs"
                  className="px-0"
                  aria-expanded={open === s.id}
                  onClick={() => expand(open === s.id ? '' : s.id)}
                >
                  {t.preview}
                  <Icon icon={ArrowDown01Icon} className={cn(open === s.id && 'rotate-180')} />
                </Button>
              </div>
              {open === s.id && (
                <div className="mt-1 rounded-md bg-muted/50 px-2 py-1.5">
                  <Preview context={context} entries={s.entries} />
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </ActionDialog>
  )
}

export function Decide({
  context,
  request,
  close,
  completed
}: {
  context: FinanceProps
  request: Request
  close: () => void
  completed: (action: Decision) => void
}) {
  const { period, book, run, locale } = context
  const { action, rows } = request
  const t = voucherText[locale]
  const [reason, setReason] = useState('')
  const id = useId()
  const submit = async () => {
    if (blocked) return
    const ok =
      action === 'correct'
        ? await run({ type: 'correct', id: rows[0].id, reason: reason.trim() })
        : await run({ type: action, ids: rows.map((v) => v.id), reason: reason.trim() || undefined })
    if (ok) completed(action)
  }
  const selfCheck = context.assistantRole === 'solo' && (action === 'approve' || action === 'reject')
  const labels = {
    submit: [t.submit, t.submitHint],
    approve: [selfCheck ? '自查确认' : t.approve, selfCheck ? '逐项核对后由本人确认，系统会记录单人自查。' : t.approveHint],
    post: [t.post, t.postHint],
    reject: [selfCheck ? '自查退回' : t.processReject, selfCheck ? '记录自查发现的问题并退回修改。' : t.explain],
    correct: [t.doCorrect, t.correctNote]
  } as const
  const [button, help] = labels[action]
  const needsNote = action === 'reject' || action === 'correct'
  const changes = rows.map((v) => {
    const live = period.vouchers.find((x) => x.id === v.id)
    const error =
      live?.revision !== v.revision || live.status !== v.status
        ? t.changed
        : needsNote
          ? ''
          : validate(book, period, live, locale)
    const source = period.sources.find((s) => s.id === v.source)
    const differs = source && (fingerprint(source.entries) !== fingerprint(v.entries) || source.evidence !== v.evidence)
    return { v, error, compare: differs ? source : undefined }
  })
  const split =
    action === 'post' &&
    rows.some(
      (v) =>
        v.corrects &&
        period.vouchers.some(
          (other) =>
            (other.id === v.corrects || other.corrects === v.corrects) &&
            other.status !== 'posted' &&
            !rows.some((r) => r.id === other.id)
        )
    )
  const blocked = split || changes.some((r) => r.error) || !rows.length || (needsNote && !reason.trim())
  const actor =book.team?(locale==='zh-CN'?'当前授权成员':'Signed-in member'):
    selfCheck ? (locale === 'zh-CN' ? '当前用户 · 单人自查' : 'Signed-in user · solo self-check') :
    action === 'post' ? people.post : action === 'approve' || action === 'reject' ? people.review : people.prepare
  const description = [book.company, book.name, period.id, actor, help].join(' · ')
  const fields = (
    <>
      <div className="min-w-0 max-h-[45dvh] divide-y overflow-auto border-y text-[13px]">
        {changes.map(({ v, error, compare }) => (
          <div key={v.id} className="space-y-1.5 py-2.5">
            <div className="flex flex-wrap items-center gap-x-2">
              <span className="font-semibold">{voucherLabel(v, period.id, t)}</span>
              <span className="text-xs text-muted-foreground">
                {t.revision} {v.revision} · {v.date} · {v.author}
              </span>
              <span className="ml-auto font-medium tabular-nums">{money(total(v.entries))}</span>
            </div>
            <p className="[overflow-wrap:anywhere]">{v.summary}</p>
            <p className="text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">{v.evidence}</p>
            <Preview context={context} entries={v.entries} />
            {compare && (
              <div className="rounded-md bg-amber-500/10 p-2 text-xs leading-5">
                <p className="font-semibold">{t.changed}</p>
                <p>{compare.evidence}</p>
                <Preview context={context} entries={compare.entries} />
              </div>
            )}
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] font-semibold tabular-nums">
        <span>
          {t.total} · {rows.length} {t.count}
        </span>
        {(['debit', 'credit'] as const).map((side) => (
          <span key={side}>
            {t[side]} {money(rows.reduce((n, v) => n + total(v.entries, side), 0))}
          </span>
        ))}
      </div>
      {split && (
        <p role="alert" className="text-[13px] text-destructive">
          {t.correctionTogether}
        </p>
      )}
    </>
  )
  const props = {
    title: action === 'correct' ? t.correct : t[action],
    detail: description,
    cancel: t.cancel,
    action: button,
    submit,
    close,
    disabled: blocked
  }
  return needsNote ? (
    <ActionDialog {...props}>
      {fields}
      <Label htmlFor={id}>
        {action === 'reject' ? t.reason : t.correction} · {t.required}
      </Label>
      <Textarea
        id={id}
        required
        rows={3}
        maxLength={500}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder={action === 'reject' ? t.explain : t.correctHint}
      />
    </ActionDialog>
  ) : (
    <ConfirmAction {...props}>{fields}</ConfirmAction>
  )
}
