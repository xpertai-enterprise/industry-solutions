import { remoteText } from './remote.locale'
import { useRef, useState } from 'react'
import {
  Icon,
  AlertDialog,
  AlertDialogCancel,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  Button
} from '@xpert-ai/shadcn-ui'
import {
  Add01Icon,
  ArrowRightIcon,
  BankIcon,
  BookOpenCheckIcon,
  Loading03Icon,
  ShieldCheckIcon
} from '@hugeicons/core-free-icons'
import type { Locale } from '../domain/types.js'
import type { PlatformClient } from './bridge'
import { tr } from './shared'

type Failure = { message: string; code: string; check?: Parameters<PlatformClient['inspect']>[0] }

/** One outstanding mutation per mounted account. Never replay an unconfirmed write. */
export function usePlatformWrite(locale: Locale, platform?: PlatformClient) {
  const t = tr(locale)
  const active = useRef(false)
  const blocked = useRef<Failure>()
  const [busy, setBusy] = useState(false)
  const [status, report] = useState('')
  const [failure, show] = useState<Failure>()
  const write = async (request: Parameters<PlatformClient['write']>[0]) => {
    if (!platform || active.current) return
    if (blocked.current) {
      show(blocked.current)
      return
    }
    report('')
    active.current = true
    setBusy(true)
    try {
      const receipt = await platform.write(request)
      if (receipt.ok) return receipt
      if (['unknown', 'stale_version', 'missing'].includes(receipt.code)) blocked.current = receipt
      show(receipt)
    } catch {
      blocked.current = {
        code: 'unknown',
        message: t(...remoteText.platform.writeResultUnconfirmedReloadAndCheckTheBook)
      }
      show(blocked.current)
    } finally {
      active.current = false
      setBusy(false)
    }
    return undefined
  }
  const feedback = busy ? (
    <AlertDialog open>
      <AlertDialogContent className="sm:max-w-sm" onEscapeKeyDown={(e) => e.preventDefault()}>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <Icon icon={Loading03Icon} className="size-4 animate-spin" />
            {t(...remoteText.platform.savingToXpert)}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t(...remoteText.platform.waitingForConfirmationPleaseKeepThisViewOpen)}
          </AlertDialogDescription>
        </AlertDialogHeader>
      </AlertDialogContent>
    </AlertDialog>
  ) : failure ? (
    <AlertDialog open onOpenChange={(v) => !v && show(undefined)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {blocked.current
              ? t(...remoteText.platform.checkTheStoredBook)
              : t(...remoteText.platform.changesWereNotSaved)}
          </AlertDialogTitle>
          <AlertDialogDescription className="break-words">{failure.message}</AlertDialogDescription>
        </AlertDialogHeader>
        {blocked.current && (
          <p className="text-sm leading-6">
            {t(
              ...remoteText.platform.copyAnyUnsavedInputFirstReloadingDiscardsEditsWithoutResubmitting
            )}
          </p>
        )}
        <AlertDialogFooter>
          {status && (
            <p className="text-sm" role="status">
              {status}
            </p>
          )}
          {failure.check && platform && (
            <Button
              variant="outline"
              onClick={async () => {
                if (!failure.check) return
                const d = await platform.inspect(failure.check)
                if (!d) {
                  report(t(...remoteText.platform.cannotReadCurrentBookCheckAccess))
                  return
                }
                report(
                  [
                    'v' + failure.check.revision + ' → v' + d.revision,
                    d.saved
                      ? t(...remoteText.platform.saved) +
                        ' v' +
                        d.saved.revision +
                        ' ' +
                        d.saved.command +
                        ' ' +
                        d.saved.numbers.join(', ')
                      : t(...remoteText.platform.noConfirmedReceiptDoNotReplay),
                    ...d.changes.map((c) => c.period + ' ' + c.action)
                  ].join(' · ')
                )
              }}
            >
              {t(...remoteText.platform.checkReceiptAndChanges)}
            </Button>
          )}
          <AlertDialogCancel>{t(...remoteText.platform.goBack)}</AlertDialogCancel>
          {blocked.current && (
            <AlertDialogAction onClick={platform?.reload}>{t(...remoteText.platform.reloadBooks)}</AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  ) : null
  return { write, feedback }
}

export function FirstBook({ locale, add, preset }: { locale: Locale; add: () => void; preset: () => void }) {
  const t = tr(locale)
  return (
    <main className="h-full w-full overflow-auto bg-muted/40">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center gap-6 px-5 py-8 sm:gap-8 sm:px-9">
        <div className="flex items-center gap-2 text-lg font-medium">
          <Icon icon={BankIcon} className="size-7 rounded-md bg-primary p-1 text-primary-foreground" /> Xpert Finance
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            {t(...remoteText.platform.createYourFirstPracticeBook)}
          </h1>
          <p className="text-sm leading-6 text-muted-foreground">
            {t(
              ...remoteText.platform.xpertSavesBooksForYourUserSoYouCanReturnLaterYouSimulatePreparationReviewAndApprovalUseFictionalDataOnly
            )}
          </p>
        </div>
        <section className="space-y-5 rounded-xl border bg-card p-5 shadow-sm sm:p-7">
          <div className="flex flex-wrap items-center gap-2">
            <Icon icon={BookOpenCheckIcon} className="size-5 text-primary" />
            <h2 className="text-base font-semibold">{t(...remoteText.platform.ningsongDesign)}</h2>
            <span className="fn-state">{t(...remoteText.platform.sampleBook)}</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              [
                '2026-10',
                t(...remoteText.platform.closedWithIssuedStatements),
                t(...remoteText.platform.traceTheOpeningAndFiveTransactionsIntoStatements)
              ],
              [
                '2026-11',
                t(...remoteText.platform.postedAndReadyToClose),
                t(
                  ...remoteText.platform.exploreCollectionsCorrectionsAndClosingAcrossTenEvents
                )
              ]
            ].map(([month, title, info]) => (
              <div key={month} className="rounded-lg bg-muted/60 p-4 text-sm leading-6">
                <div className="text-xs tabular-nums text-muted-foreground">{month}</div>
                <h3 className="mt-1 font-medium">{title}</h3>
                <p className="mt-1 text-[13px] text-muted-foreground">{info}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={preset}>
              {t(...remoteText.platform.createSampleBook)}
              <Icon icon={ArrowRightIcon} />
            </Button>
            <Button variant="outline" onClick={add}>
              <Icon icon={Add01Icon} />
              {t(...remoteText.app.newBook)}
            </Button>
          </div>
        </section>
        <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
          <Icon icon={ShieldCheckIcon} className="size-4 shrink-0 text-primary" />
          {t(
            ...remoteText.platform.practiceBooksAreRetainedANewCustomBookCanIncludeTwoPeriodsOfSampleEvidenceForAFullExercise
          )}
        </p>
      </div>
    </main>
  )
}
