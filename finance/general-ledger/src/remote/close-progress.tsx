import { useState } from 'react'
import { Button } from '@xpert-ai/shadcn-ui'
import { BriefPanel, useBrief } from './brief-recovery'
import { Confirm, tr } from './shared'
import { canContinueClose } from './follow-ups'
import type { FinanceProps } from './view-types'
import { isSoloBook } from '../domain/types.js'

export function CloseProgress({ p, compact = false }: { p: FinanceProps; compact?: boolean }) {
  const { book, period, client, allows } = p
  const [confirm, ask] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, show] = useState('')
  const t = tr(p.locale)
  const solo = isSoloBook(book)
  const state = period.monthCloseStatus
  const project = book.monthCloseProjectId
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
  async function run() {
    if (!client || busy) return
    ask(false)
    setBusy(true)
    try {
      await client.monthClose(project ? 'startMonthClose' : 'bindCloseProject', book, period.id)
      show(
        project
          ? t('已定位流程。请在项目流水线查看当前节点与真人待办。', 'Check the project for the active step.')
          : solo
            ? t('请在项目内核对全能助手及真人确认候选。', 'Confirm the all-in-one assistant and human approvals in the project.')
            : t('请在项目内核对四岗及真人候选。', 'Confirm the four appointments and human candidates in the project.')
      )
      await p.refresh?.()
    } catch (e) {
      show(e instanceof Error ? e.message : t('请刷新核实处理结果。', 'Refresh to verify.'))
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
                    if (!(await client?.openPipeline(project)))
                      show(t('请从项目内打开流水线。', 'Open the pipeline from Projects.'))
                  }}
                >
                  {t('查看流水线', 'View pipeline')}
                </Button>
              )}
              {!done &&
                !recovery.status &&
                allows?.(project ? 'startMonthClose' : 'bindCloseProject') &&
                (project || !book.team?.as) && (
                  <Button size="sm" disabled={busy || waiting} onClick={() => ask(true)}>
                    {label}
                  </Button>
                )}
            </>
          )}
        </div>
      </div>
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
        <Confirm heading={label} approve={label} locale={p.locale} close={() => ask(false)} action={run}>
          {book.company} · {book.name} · {period.id}
        </Confirm>
      )}
    </section>
  )
}
