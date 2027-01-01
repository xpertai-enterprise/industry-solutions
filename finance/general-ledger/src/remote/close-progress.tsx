import { remoteText } from './remote.locale'
import { useEffect, useState } from 'react'
import { Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/shadcn-ui'
import { BriefPanel, useBrief } from './brief-recovery'
import { Confirm, tr } from './shared'
import { canContinueClose } from './follow-ups'
import type { FinanceProps } from './view-types'
import { isSoloBook } from '../domain/types.js'

const isProjectId = (value?: string): value is string =>
  !!value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)

export function CloseProgress({ p, compact = false }: { p: FinanceProps; compact?: boolean }) {
  const { book, period, client, allows } = p
  const [confirm, ask] = useState(false)
  const [showProjectActions, setShowProjectActions] = useState(false)
  const [projectAction, setProjectAction] = useState<'reconfigure' | 'bind' | null>(null)
  const [candidateProjectId, setCandidateProjectId] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, show] = useState('')
  const t = tr(p.locale)
  const solo = isSoloBook(book)
  const state = period.monthCloseStatus
  const project = book.monthCloseProjectId
  const currentProject = client?.currentProject ?? null
  const closeProjects = client?.closeProjects ?? []
  const boundProject = project ? closeProjects.find((candidate) => candidate.id === project) : undefined
  const currentProjectOption = currentProject
    ? closeProjects.find((candidate) => candidate.id === currentProject.id)
    : undefined
  const diagnosticsAvailable = client?.closeProjectAccess !== undefined
  const bindingState = !diagnosticsAvailable
    ? 'unchecked'
    : !project
    ? 'unbound'
    : client?.closeProjectAccess === false
      ? 'unknown'
    : !boundProject
      ? 'unavailable'
      : !boundProject.canManage
        ? 'not-manageable'
        : !boundProject.assistantBound
          ? 'assistant-unbound'
          : boundProject.applicationReady === false
            ? 'application-unready'
            : currentProject?.id === project
              ? 'current'
              : 'other'
  const canBindCurrentProject = !!(
    currentProject &&
    currentProject.id !== project &&
    currentProjectOption?.assistantBound &&
    currentProjectOption.canManage &&
    currentProjectOption.applicationReady
  )
  const projectCandidates = closeProjects.filter(
    (candidate) => candidate.canManage && candidate.assistantBound && candidate.applicationReady
  )
  const bindingBlocked =
    diagnosticsAvailable &&
    ['unavailable', 'assistant-unbound', 'not-manageable', 'application-unready', 'unknown'].includes(bindingState)
  const currentProjectBindingState = !diagnosticsAvailable
    ? 'unchecked'
    : client?.closeProjectAccess === false
      ? 'unknown'
      : !currentProject
        ? 'none'
        : !currentProjectOption
          ? 'unavailable'
          : !currentProjectOption.canManage
            ? 'not-manageable'
            : !currentProjectOption.assistantBound
              ? 'assistant-unbound'
              : currentProjectOption.applicationReady === false
                ? 'application-unready'
                : 'ready'
  const targetProjectId = candidateProjectId.trim() || undefined
  const canBindTargetProject = isProjectId(targetProjectId) && targetProjectId !== project
  useEffect(() => {
    setCandidateProjectId('')
  }, [book.id, book.revision, currentProject?.id])
  const transfer = p.data?.closing?.transfer
  const waiting = !!project && !!state && !canContinueClose(p)
  const closed = period.status === 'closed'
  const recovery = useBrief(p, compact)
  const done = recovery.status
    ? typeof recovery.status === 'object' && recovery.status.state === 'delivered'
    : !!state?.delivered
  const complete = (key: string) => !!state?.completed?.includes(key)
  const stages: [string, boolean][] = solo
    ? [
        [t(...remoteText.close.progress.preparation), closed || complete('prepare_accounts')],
        [t(...remoteText.close.progress.selfCheck), closed || complete('check_journals')],
        [t(...remoteText.close.progress.transferAndPost), closed || transfer?.status === 'posted' || complete('apply_closing')],
        [t(...remoteText.close.progress.closeAndSign), !!period.published],
        [t(...remoteText.close.progress.brief), done]
      ]
    : [
        [t(...remoteText.close.progress.preparation), closed || complete('prepare_accounts')],
        [t(...remoteText.close.progress.review), closed || complete('check_journals')],
        [t(...remoteText.close.progress.profitTransfer), closed || transfer?.status === 'posted' || complete('final_check')],
        [t(...remoteText.close.progress.signOff), !!period.published],
        [t(...remoteText.close.progress.brief), done]
      ]
  const skipTransfer = !transfer && closed && p.data?.closing?.remaining === 0
  const gates: [string, boolean | null][] = solo
    ? [
        [t(...remoteText.close.progress.confirmTransferAndPost), skipTransfer ? null : transfer?.status === 'posted'],
        [t(...remoteText.close.progress.confirmCloseAndSign), !!period.published]
      ]
    : [
        [t(...remoteText.close.progress.createTransferVoucher), skipTransfer ? null : !!transfer],
        [t(...remoteText.close.progress.approval), skipTransfer ? null : transfer?.status === 'approved' || transfer?.status === 'posted'],
        [t(...remoteText.close.progress.posting), skipTransfer ? null : transfer?.status === 'posted'],
        [t(...remoteText.close.progress.close), closed],
        [t(...remoteText.close.progress.signStatements), !!period.published]
      ]
  const label = !project
    ? t(...remoteText.close.progress.enableProject)
    : state
      ? t(...remoteText.close.progress.resumeClose)
      : t(...remoteText.close.progress.startClose)
  const bindLabel = t(...remoteText.close.progress.createOrBindCloseProject)
  const reconfigureLabel = t(...remoteText.close.progress.reconfigureCurrentProject)
  const bindExistingLabel = t(...remoteText.close.progress.bindExistingProject)
  const bindCurrentLabel = t(...remoteText.close.progress.bindCurrentProject)
  const openBoundLabel = t(...remoteText.close.progress.openBoundProject)
  const selectProjectLabel = t(...remoteText.close.progress.chooseABindableFinanceProject)
  const createProjectLabel = t(...remoteText.close.progress.createACloseProjectInProjects)
  const projectActionsId = `finance-close-project-actions-${book.id}-${period.id}`
  async function run() {
    if (!client || busy) return
    ask(false)
    setBusy(true)
    try {
      const binding = projectAction === 'bind' || projectAction === 'reconfigure'
      await client.monthClose(
        binding ? 'bindCloseProject' : 'startMonthClose',
        book,
        period.id,
        projectAction === 'bind' ? targetProjectId : undefined
      )
      show(
        projectAction === 'reconfigure'
          ? t(...remoteText.close.progress.theCurrentCloseProjectWasReconfiguredRefreshToContinue)
          : projectAction === 'bind'
            ? t(...remoteText.close.progress.theExistingCloseProjectWasBoundRefreshToContinue)
            : project
              ? t(...remoteText.close.progress.checkTheProjectForTheActiveStep)
              : t(...remoteText.close.progress.createOrBindACloseProjectFirst)
      )
      setProjectAction(null)
      await p.refresh?.()
    } catch (e) {
      const code = e instanceof Error ? e.message : ''
      show(
        code === 'FINANCE_MONTH_CLOSE_PROJECT_UNAVAILABLE'
          ? t(
              ...remoteText.close.progress.theCurrentCloseProjectIsUnavailableCreateAProjectInProjectsThenBindItHere
            )
          : code === 'FINANCE_MONTH_CLOSE_PROJECT_RECONFIGURE_REQUIRED'
            ? t(
                ...remoteText.close.progress.theCurrentProjectHasNoFinanceApplicationConfigurationConfigureItsPipelineThenReconfigureItHere
              )
            : e instanceof Error
              ? e.message
              : t(...remoteText.close.progress.refreshToVerify)
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="fn-card fi-close">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>
          {t(...remoteText.close.progress.monthlyClose)}
          <span>{period.id}</span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {compact ? (
            <Button size="sm" onClick={() => p.go('close')}>
              {t(...remoteText.close.progress.openClose)}
            </Button>
          ) : (
            <>
              {project && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || (diagnosticsAvailable && bindingState === 'unavailable')}
                  onClick={async () => {
                    if (!(await client?.openPipeline(project))) {
                      show(t(...remoteText.close.progress.openThePipelineFromProjects))
                    }
                  }}
                >
                  {t(...remoteText.close.progress.viewPipeline)}
                </Button>
              )}
              {!done && !recovery.status && allows?.('bindCloseProject') && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  aria-expanded={showProjectActions}
                  aria-controls={projectActionsId}
                  onClick={() => setShowProjectActions((visible) => !visible)}
                >
                  {bindLabel}
                </Button>
              )}
              {!done &&
                !recovery.status &&
                allows?.(project ? 'startMonthClose' : 'bindCloseProject') &&
                project &&
                !canBindTargetProject && (
                  <Button
                    size="sm"
                    disabled={busy || waiting || bindingBlocked}
                    onClick={() => {
                      setProjectAction(null)
                      ask(true)
                    }}
                  >
                    {label}
                  </Button>
                )}
            </>
          )}
        </div>
      </div>
      {!compact && client && client.closeProjectAccess !== undefined && allows?.('bindCloseProject') && (
        <div className="mt-3 rounded-md border bg-muted/30 px-3 py-3 text-sm" role="status">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <b>{t(...remoteText.close.progress.closeProjectBinding)}</b>
            {bindingState === 'current' && (
              <span className="text-emerald-700 dark:text-emerald-300">
                {t(...remoteText.close.progress.boundToTheCurrentlyOpenProject)}
              </span>
            )}
            {bindingState === 'other' && (
              <span className="text-amber-700 dark:text-amber-300">
                {t(...remoteText.close.progress.theBookIsBoundToAnotherProject)}
              </span>
            )}
            {bindingState === 'unavailable' && (
              <span className="text-destructive">
                {t(...remoteText.close.progress.theBoundProjectIsUnavailableOrNoLongerExists)}
              </span>
            )}
            {bindingState === 'unknown' && (
              <span className="text-amber-700 dark:text-amber-300">
                {t(...remoteText.close.progress.projectAccessCouldNotBeCheckedRefreshAndTryAgain)}
              </span>
            )}
            {bindingState === 'assistant-unbound' && (
              <span className="text-amber-700 dark:text-amber-300">
                {t(...remoteText.close.progress.theBoundProjectIsNotConnectedToThisFinanceAssistant)}
              </span>
            )}
            {bindingState === 'application-unready' && (
              <span className="text-amber-700 dark:text-amber-300">
                {t(...remoteText.close.progress.theFinanceApplicationIsNotReadyForTheBoundProject)}
              </span>
            )}
            {bindingState === 'not-manageable' && (
              <span className="text-amber-700 dark:text-amber-300">
                {t(...remoteText.close.progress.youCannotManageTheBoundProject)}
              </span>
            )}
            {bindingState === 'unbound' && (
              <span className="text-muted-foreground">
                {t(...remoteText.close.progress.thisBookHasNoCloseProjectBound)}
              </span>
            )}
          </div>
          <div className="mt-1 grid gap-1 text-xs text-muted-foreground">
            {project && (
              <span>
                {t(...remoteText.close.progress.bookBinding)}：{boundProject?.name ?? t(...remoteText.close.progress.unavailable)} ·{' '}
                <code>{project}</code>
              </span>
            )}
            {currentProject ? (
              <span>
                {t(...remoteText.close.progress.currentlyOpen)}：{currentProject.name} · <code>{currentProject.id}</code> ·{' '}
                {currentProjectBindingState === 'ready' ? (
                  <b className="text-emerald-700 dark:text-emerald-300">
                    {t(...remoteText.close.progress.readyToBind)}
                  </b>
                ) : currentProjectBindingState === 'unknown' ? (
                  <b className="text-amber-700 dark:text-amber-300">
                    {t(...remoteText.close.progress.bindingReadinessUnknown)}
                  </b>
                ) : currentProjectBindingState === 'not-manageable' ? (
                  <b className="text-amber-700 dark:text-amber-300">
                    {t(...remoteText.close.progress.noManageAccess)}
                  </b>
                ) : currentProjectBindingState === 'assistant-unbound' ? (
                  <b className="text-amber-700 dark:text-amber-300">
                    {t(...remoteText.close.progress.assistantIsNotConnected)}
                  </b>
                ) : currentProjectBindingState === 'application-unready' ? (
                  <b className="text-amber-700 dark:text-amber-300">
                    {t(...remoteText.close.progress.financeApplicationIsNotReady)}
                  </b>
                ) : currentProjectBindingState === 'unavailable' ? (
                  <b className="text-destructive">
                    {t(...remoteText.close.progress.notAnAccessibleFinanceProject)}
                  </b>
                ) : null}
              </span>
            ) : (
              <span>{t(...remoteText.close.progress.noProjectContextIsCurrentlyOpen)}</span>
            )}
          </div>
          {project && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={busy || (diagnosticsAvailable && bindingState === 'unavailable')}
                onClick={async () => {
                  if (!(await client.openProject(project)))
                    show(t(...remoteText.close.progress.unableToOpenTheBoundProjectOpenItFromProjects))
                }}
              >
                {openBoundLabel}
              </Button>
            </div>
          )}
        </div>
      )}
      {!compact && !done && !recovery.status && showProjectActions && allows?.('bindCloseProject') && (
        <div id={projectActionsId} className="mt-3 flex flex-wrap items-center gap-2">
          {currentProject && currentProject.id !== project && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !canBindCurrentProject}
              title={
                !canBindCurrentProject
                  ? t(
                      ...remoteText.close.progress.theCurrentProjectMustBeAReadyFinanceProjectConnectedToThisAssistantAndYouNeedManageAccess
                    )
                  : undefined
              }
              onClick={() => {
                setCandidateProjectId(currentProject.id)
                setProjectAction('bind')
                ask(true)
              }}
            >
              {bindCurrentLabel}
            </Button>
          )}
          {project && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || bindingBlocked}
              onClick={() => {
                setProjectAction('reconfigure')
                ask(true)
              }}
            >
              {reconfigureLabel}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                if (!(await client?.openProjectCreate(book)))
                  show(
                    t(
                      ...remoteText.close.progress.thisHostCannotOpenProjectCreationDirectlyCreateItFromProjects
                    )
                  )
              } finally {
                setBusy(false)
              }
            }}
          >
            {createProjectLabel}
          </Button>
          {projectCandidates.length > 0 && (
            <Select
              value={candidateProjectId}
              onValueChange={setCandidateProjectId}
            >
              <SelectTrigger aria-label={selectProjectLabel} className="min-w-64">
                <SelectValue placeholder={selectProjectLabel} />
              </SelectTrigger>
              <SelectContent>
                {projectCandidates.map((candidate) => (
                  <SelectItem key={candidate.id} value={candidate.id}>
                    {candidate.name} · {candidate.id.slice(0, 8)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Input
            value={candidateProjectId}
            onChange={(event) => setCandidateProjectId(event.target.value)}
            placeholder={t(...remoteText.close.progress.optionalEnterAnExistingCloseProjectIdToBind)}
            aria-label={t(...remoteText.close.progress.closeProjectId)}
            className="min-w-72 flex-1"
          />
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !canBindTargetProject}
            onClick={() => {
              setProjectAction('bind')
              ask(true)
            }}
          >
            {bindExistingLabel}
          </Button>
        </div>
      )}
      <ol>
        {stages.map(([text, ok], i) => (
          <li key={text} data-done={ok}>
            <i>{ok ? '✓' : i + 1}</i>
            {text}
          </li>
        ))}
      </ol>
      {!compact && (
        <div className="fi-gates">
          <b>{t(...remoteText.close.progress.humanDecisions)}</b>
          {gates.map(([text, ok]) => (
            <span key={text}>
              {ok === null ? '— ' : ok ? '✓ ' : '○ '}
              {text}
              {ok === null && t(...remoteText.close.progress.nA)}
            </span>
          ))}
        </div>
      )}
      <p role="status">
        {message ||
          (waiting &&
            t(
              ...remoteText.close.progress.resolveOutstandingFollowUpsBeforeResumingThisClose
            )) ||
          (!recovery.status && state?.summary) ||
          (state
            ? t(
                ...remoteText.close.progress.basedOnLedgerFactsCheckTheProjectForTheLiveNodePausesOrReturns
              )
            : t(
                ...remoteText.close.progress.theOwnerEnablesTheProjectAndVerifiesAssigneesBeforeStarting
              ))}
      </p>
      {recovery.status && <BriefPanel key={book.id + ':' + period.id + ':' + book.revision} p={p} {...recovery} />}
      {confirm && (
        <Confirm
          heading={projectAction === 'reconfigure' ? reconfigureLabel : projectAction === 'bind' ? bindExistingLabel : label}
          approve={projectAction === 'reconfigure' ? reconfigureLabel : projectAction === 'bind' ? bindExistingLabel : label}
          locale={p.locale}
          close={() => ask(false)}
          action={run}
        >
          {book.company} · {book.name} · {period.id}
        </Confirm>
      )}
    </section>
  )
}
