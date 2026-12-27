import { useEffect, useState } from 'react'
import { Button, Input } from '@xpert-ai/shadcn-ui'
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
  const targetProjectId = candidateProjectId.trim() || undefined
  const canBindTargetProject = isProjectId(targetProjectId) && targetProjectId !== project
  useEffect(() => {
    setCandidateProjectId('')
  }, [book.id, book.revision])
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
        [t('账务归集', 'Preparation'), closed || complete('prepare_accounts')],
        [t('自查', 'Self-check'), closed || complete('check_journals')],
        [t('结转并记账', 'Transfer and post'), closed || transfer?.status === 'posted' || complete('apply_closing')],
        [t('关账并签发', 'Close and sign'), !!period.published],
        [t('经营简报', 'Brief'), done]
      ]
    : [
        [t('账务归集', 'Preparation'), closed || complete('prepare_accounts')],
        [t('独立复核', 'Review'), closed || complete('check_journals')],
        [t('损益结转', 'Transfer'), closed || transfer?.status === 'posted' || complete('final_check')],
        [t('关账签发', 'Sign-off'), !!period.published],
        [t('经营简报', 'Brief'), done]
      ]
  const skipTransfer = !transfer && closed && p.data?.closing?.remaining === 0
  const gates: [string, boolean | null][] = solo
    ? [
        [t('确认结转并记账', 'Confirm transfer and post'), skipTransfer ? null : transfer?.status === 'posted'],
        [t('确认关账并签发', 'Confirm close and sign'), !!period.published]
      ]
    : [
        [t('生成结转凭证', 'Transfer'), skipTransfer ? null : !!transfer],
        [t('审核', 'Approval'), skipTransfer ? null : transfer?.status === 'approved' || transfer?.status === 'posted'],
        [t('记账', 'Posting'), skipTransfer ? null : transfer?.status === 'posted'],
        [t('结账', 'Close'), closed],
        [t('签发三表', 'Sign statements'), !!period.published]
      ]
  const label = !project
    ? t('启用月结项目', 'Enable project')
    : state
      ? t('定位或续办月结', 'Resume close')
      : t('启动本月结账', 'Start close')
  const bindLabel = t('新建/绑定月结项目', 'Create or bind close project')
  const reconfigureLabel = t('重新配置当前项目', 'Reconfigure current project')
  const bindExistingLabel = t('绑定已有项目', 'Bind existing project')
  const createProjectLabel = t('前往项目界面新建月结项目', 'Create a close project in Projects')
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
          ? t('当前月结项目已重新配置。请刷新后继续。', 'The current close project was reconfigured. Refresh to continue.')
          : projectAction === 'bind'
            ? t('已有月结项目已绑定。请刷新后继续。', 'The existing close project was bound. Refresh to continue.')
            : project
              ? t('已定位流程。请在项目流水线查看当前节点与真人待办。', 'Check the project for the active step.')
              : t('请先新建或绑定月结项目。', 'Create or bind a close project first.')
      )
      setProjectAction(null)
      await p.refresh?.()
    } catch (e) {
      const code = e instanceof Error ? e.message : ''
      show(
        code === 'FINANCE_MONTH_CLOSE_PROJECT_UNAVAILABLE'
          ? t(
              '当前月结项目不可访问。请先在项目界面新建月结项目，再回到账簿绑定。',
              'The current close project is unavailable. Create a project in Projects, then bind it here.'
            )
          : code === 'FINANCE_MONTH_CLOSE_PROJECT_RECONFIGURE_REQUIRED'
            ? t(
                '当前项目缺少财务应用配置。请打开项目配置流水线后，再重新配置当前项目。',
                'The current project has no Finance application configuration. Configure its pipeline, then reconfigure it here.'
              )
            : e instanceof Error
              ? e.message
              : t('请刷新核实处理结果。', 'Refresh to verify.')
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="fn-card fi-close">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>
          {t('本月结账', 'Monthly close')}
          <span>{period.id}</span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {compact ? (
            <Button size="sm" onClick={() => p.go('close')}>
              {t('进入结账', 'Open close')}
            </Button>
          ) : (
            <>
              {project && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    if (!(await client?.openPipeline(project))) {
                      show(t('请从项目内打开流水线。', 'Open the pipeline from Projects.'))
                    }
                  }}
                >
                  {t('查看流水线', 'View pipeline')}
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
                    disabled={busy || waiting}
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
      {!compact && !done && !recovery.status && showProjectActions && allows?.('bindCloseProject') && (
        <div id={projectActionsId} className="mt-3 flex flex-wrap items-center gap-2">
          {project && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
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
                      '当前宿主暂不支持直接打开项目创建页，请从项目列表新建。',
                      'This host cannot open project creation directly. Create it from Projects.'
                    )
                  )
              } finally {
                setBusy(false)
              }
            }}
          >
            {createProjectLabel}
          </Button>
          <Input
            value={candidateProjectId}
            onChange={(event) => setCandidateProjectId(event.target.value)}
            placeholder={t('可选：输入已有月结项目 ID 进行绑定', 'Optional: enter an existing close project ID to bind')}
            aria-label={t('月结项目 ID', 'Close project ID')}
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
          <b>{t('真人确认', 'Human decisions')}</b>
          {gates.map(([text, ok]) => (
            <span key={text}>
              {ok === null ? '— ' : ok ? '✓ ' : '○ '}
              {text}
              {ok === null && t('（不适用）', ' (N/A)')}
            </span>
          ))}
        </div>
      )}
      <p role="status">
        {message ||
          (waiting &&
            t(
              '整改尚未完成，全部阻塞项解除后再续办月结。',
              'Resolve outstanding follow-ups before resuming this close.'
            )) ||
          (!recovery.status && state?.summary) ||
          (state
            ? t(
                '按账簿已核实成果显示。当前节点、暂停及退回以项目流水线为准。',
                'Based on ledger facts. Check the project for the live node, pauses or returns.'
              )
            : t(
                '由账簿所有者启用项目，确认岗位和经办人后按月发起。',
                'The owner enables the project and verifies assignees before starting.'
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
