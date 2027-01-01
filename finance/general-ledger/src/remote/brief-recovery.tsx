import { remoteFormat, remoteText } from './remote.locale'
import { useEffect, useRef, useState } from 'react'
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
  Label,
  Textarea
} from '@xpert-ai/shadcn-ui'
import type { BriefRecovery } from '../domain/month-close'
import type { BriefForm } from './bridge'
import { money } from '../domain/ledger'
import { Confirm, tr } from './shared'
import type { FinanceProps } from './view-types'

// randomUUID is unavailable in opaque, non-secure preview frames.
function requestId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  return Array.from(bytes, (v, i) => ([4, 6, 8, 10].includes(i) ? '-' : '') + v.toString(16).padStart(2, '0')).join('')
}

type Status = BriefRecovery | 'loading' | 'unavailable' | undefined

export function useBrief(p: FinanceProps, compact: boolean) {
  const { book, client, period } = p
  const enabled =
    !compact &&
    !!client &&
    !!book.monthCloseProjectId &&
    period.published &&
    !!period.monthCloseStatus?.completed?.includes('analyze') &&
    !!p.allows?.('briefRecovery')
  const [observed, set] = useState<{ book: typeof book; period: string; data: Status }>()
  const [version, update] = useState(0)
  useEffect(() => {
    if (!enabled || !client) return
    let current = true
    const show = (data: Status) => {
      if (current) set({ book, period: period.id, data })
    }
    show('loading')
    client.briefRecovery(book, period.id).then(show, () => show('unavailable'))
    return () => {
      current = false
    }
  }, [enabled, client, book, period.id, version])
  const status: Status = !enabled
    ? undefined
    : observed?.book === book && observed.period === period.id
      ? observed.data
      : 'loading'
  return { status, reload: () => update((x) => x + 1) }
}

export function BriefPanel({ p, status, reload }: { p: FinanceProps; status: Status; reload: () => void }) {
  const t = tr(p.locale)
  if (!status) return null
  if (typeof status === 'string')
    return (
      <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm" role="status">
        {status === 'loading'
          ? t(...remoteText.briefing.recovery.checkingTheBrief)
          : t(
              ...remoteText.briefing.recovery.briefUnavailableCheckThePipelineAndYourPermissions
            )}
        {status === 'unavailable' && (
          <Button variant="outline" size="sm" onClick={reload}>
            {t(...remoteText.briefing.recovery.readAgain)}
          </Button>
        )}
      </div>
    )
  const missing = status.state === 'missing'
  const done = status.state === 'delivered'
  const figures = [
    [t(...remoteText.briefing.recovery.netProfit), status.amounts.profit],
    [t(...remoteText.analysis.cashChange), status.amounts.cashChange],
    [t(...remoteText.briefing.recovery.cashLessProfit), status.amounts.cashProfitGap]
  ] as const
  return (
    <div className="mt-4 space-y-3 rounded-xl border border-border p-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <strong>
          {t(...remoteText.briefing.recovery.managementBrief)} ·{' '}
          {status.source === 'human' ? t(...remoteText.briefing.recovery.humanSubmission) : t(...remoteText.briefing.recovery.director)} ·{' '}
          {missing
            ? t(...remoteText.briefing.recovery.interrupted)
            : done
              ? t(...remoteText.briefing.recovery.verified)
              : t(...remoteText.briefing.recovery.awaitingVerification)}
        </strong>
        <span className="text-sm text-muted-foreground">
          {p.period.id} · V{status.reportVersion} · {remoteFormat.round(p.locale, status.generation)}
        </span>
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-semibold tabular-nums">{money(value)}</dd>
          </div>
        ))}
      </dl>
      {missing && (
        <div>
          {t(
            ...remoteText.briefing.recovery.theOriginalRunWasInterruptedNoAcceptedBriefWasFoundAManualSubmissionRecordsYourIdentityAndPreservesTheOriginalExecutionAndSignedReports
          )}
        </div>
      )}
      {status.summary && <div className="whitespace-pre-wrap break-words">{status.summary}</div>}
      {status.submittedAt && (
        <div className="text-sm text-muted-foreground">
          {t(...remoteText.briefing.recovery.submittedShanghaiTime)}{' '}
          {new Date(status.submittedAt).toLocaleString(p.locale, { timeZone: 'Asia/Shanghai', hour12: false })}
        </div>
      )}
      {!done && !missing && (
        <div role="status">
          {t(
            ...remoteText.briefing.recovery.openTheOriginalBriefNodeAndChooseRecoverCompletedResultTheInterruptedRunRemainsInHistory
          )}
        </div>
      )}
      <Collapsible className="text-sm">
        <CollapsibleTrigger asChild>
          <Button type="button" variant="ghost" className="h-auto p-0 font-medium">
          {t(...remoteText.briefing.recovery.reviewAnalysisAndSignedFigures)}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2 text-muted-foreground">{status.analysis}</CollapsibleContent>
      </Collapsible>
      {missing && p.allows?.('supplementBrief') ? (
        <SupplementForm p={p} info={status} reload={reload} />
      ) : (
        <Button size="sm" variant="outline" onClick={reload}>
          {t(...remoteText.briefing.recovery.refreshStatus)}
        </Button>
      )}
    </div>
  )
}

function SupplementForm({ p, info, reload }: { p: FinanceProps; info: BriefRecovery; reload: () => void }) {
  const t = tr(p.locale)
  const [open, toggle] = useState(false)
  const [pending, ask] = useState<BriefForm>()
  const [outcome, report] = useState<'saving' | 'saved' | 'unknown'>()
  const lock = useRef(false)
  const [error, warn] = useState('')
  const [values, setValues] = useState<BriefForm>({
    summary: '',
    risk: '',
    followUp: '',
    responsible: '',
    dueDate: '',
    decision: '',
    reason: ''
  })
  const fields: [keyof BriefForm, string, number, number][] = [
    ['summary', t(...remoteText.briefing.recovery.conclusion), 4, 450],
    ['risk', t(...remoteText.briefing.recovery.risk), 2, 200],
    ['followUp', t(...remoteText.briefing.recovery.followUp), 2, 145],
    ['responsible', t(...remoteText.briefing.recovery.responsibleRole), 2, 35],
    ['dueDate', t(...remoteText.briefing.recovery.dueDate), 0, 10],
    ['decision', t(...remoteText.briefing.recovery.decisionNeeded), 2, 200],
    ['reason', t(...remoteText.briefing.recovery.reasonForManualSubmission), 4, 200]
  ]
  async function submit(input: BriefForm) {
    if (lock.current || !p.client) return
    lock.current = true
    ask(undefined)
    report('saving')
    try {
      await p.client.supplementBrief(p.book, p.period.id, {
        ...input,
        basis: info.basis,
        expectedRevision: info.revision,
        requestId: requestId()
      })
      report('saved')
    } catch {
      report('unknown')
      return
    }
    reload()
    await p.refresh?.(true)
  }
  if (outcome)
    return (
      <div role="status" className="space-y-2">
        <div>
          {outcome === 'saving'
            ? t(...remoteText.briefing.recovery.saving)
            : outcome === 'saved'
              ? t(...remoteText.briefing.recovery.savedVerifyInTheOriginalPipeline)
              : t(
                  ...remoteText.briefing.recovery.resultUnconfirmedCheckForAnExistingBriefBeforeTryingAgain
                )}
        </div>
        {outcome !== 'saving' && (
          <Button type="button" variant="outline" onClick={reload}>
            {t(...remoteText.briefing.recovery.readAgain)}
          </Button>
        )}
      </div>
    )
  if (!open)
    return (
      <Button size="sm" onClick={() => toggle(true)}>
        {t(...remoteText.briefing.recovery.submitAHumanBrief)}
      </Button>
    )
  function review() {
    const value = (key: keyof BriefForm) => values[key].trim()
    for (const [key, label, min, max] of fields) {
      const text = value(key)
      if (!text || text.length < min || text.length > max) {
        warn(
          label + remoteFormat.fieldLength(p.locale, min, max)
        )
        return
      }
      if (
        key !== 'dueDate' &&
        key !== 'reason' &&
        /[0-9０-９¥￥$€]|(?:万元|亿元|人民币)|(?:https?:\/\/|[<>])/i.test(text)
      ) {
        warn(
          label +
            t(...remoteText.briefing.recovery.mustBeTextOnlyAmountsAndDatesAreFilledAutomatically)
        )
        return
      }
    }
    warn('')
    ask(Object.fromEntries(Object.keys(values).map((key) => [key, value(key as keyof BriefForm)])) as BriefForm)
  }
  const update = (key: keyof BriefForm, value: string) => setValues((current) => ({ ...current, [key]: value }))
  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-muted p-3 text-sm">{info.analysis}</div>
      <div className="text-sm text-muted-foreground">
        {t(
          ...remoteText.briefing.recovery.completeEachFieldIndependentlyFiguresComeFromTheSignedReportOmitNumbersAndLinksFromTheNarrative
        )}
      </div>
      {fields.map(([key, label, min, max]) => (
        <Label key={key} className="block space-y-1 text-sm font-medium">
          <span>{label}</span>
          {key === 'dueDate' || key === 'responsible' ? (
            <Input
              type={key === 'dueDate' ? 'date' : 'text'}
              name={key}
              required
              minLength={min}
              maxLength={max}
              value={values[key]}
              onChange={(event) => update(key, event.target.value)}
            />
          ) : (
            <Textarea
              name={key}
              rows={2}
              minLength={min}
              maxLength={max}
              required
              value={values[key]}
              onChange={(event) => update(key, event.target.value)}
            />
          )}
        </Label>
      ))}
      {error && (
        <div role="alert" className="text-destructive">
          {error}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={review}>
          {t(...remoteText.briefing.recovery.reviewSubmission)}
        </Button>
        <Button type="button" variant="outline" onClick={() => toggle(false)}>
          {t(...remoteText.app.cancel)}
        </Button>
      </div>
      {pending && (
        <Confirm
          locale={p.locale}
          heading={t(...remoteText.briefing.recovery.submitUnderYourOwnName)}
          approve={t(...remoteText.briefing.recovery.confirmSubmission)}
          close={() => ask(undefined)}
          action={() => void submit(pending)}
        >
          <span className="block">{p.book.company} · {p.book.name} · {p.period.id} · V{info.reportVersion}</span>
          <span className="block">{pending.summary}</span>
          <span className="block">{pending.responsible} · {pending.dueDate}</span>
          <span className="block">
            {t(
              ...remoteText.briefing.recovery.verificationInTheOriginalPipelineIsStillRequiredNoAssistantOrReportWillBeReissued
            )}
          </span>
        </Confirm>
      )}
    </div>
  )
}
