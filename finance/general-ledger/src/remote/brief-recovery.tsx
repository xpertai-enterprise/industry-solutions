import { useEffect, useRef, useState } from 'react'
import { Button } from '@xpert-ai/shadcn-ui'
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
          ? t('正在核对经营简报…', 'Checking the brief…')
          : t(
              '简报尚未确认。请查看流水线进度或核对办理权限。',
              'Brief unavailable. Check the pipeline and your permissions.'
            )}
        {status === 'unavailable' && (
          <Button variant="outline" size="sm" onClick={reload}>
            {t('重新读取', 'Read again')}
          </Button>
        )}
      </div>
    )
  const missing = status.state === 'missing'
  const done = status.state === 'delivered'
  const figures = [
    [t('净利润', 'Net profit'), status.amounts.profit],
    [t('现金净变动', 'Cash change'), status.amounts.cashChange],
    [t('现金与利润差额', 'Cash less profit'), status.amounts.cashProfitGap]
  ] as const
  return (
    <div className="mt-4 space-y-3 rounded-xl border border-border p-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <strong>
          {t('经营简报', 'Management brief')} ·{' '}
          {status.source === 'human' ? t('真人补交', 'Human submission') : t('沈知衡', 'Director')} ·{' '}
          {missing
            ? t('执行中断', 'Interrupted')
            : done
              ? t('已核验', 'Verified')
              : t('待核验', 'Awaiting verification')}
        </strong>
        <span className="text-sm text-muted-foreground">
          {p.period.id} · V{status.reportVersion} · {t('第 ' + status.generation + ' 轮', 'Round ' + status.generation)}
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
            '原执行已中断，未找到正式简报。补交会记录你的身份，保留原执行记录和已签发三表。',
            'The original run was interrupted. No accepted brief was found. A manual submission records your identity and preserves the original execution and signed reports.'
          )}
        </div>
      )}
      {status.summary && <div className="whitespace-pre-wrap break-words">{status.summary}</div>}
      {status.submittedAt && (
        <div className="text-sm text-muted-foreground">
          {t('登记时间（北京时间）', 'Submitted (Shanghai time)')}{' '}
          {new Date(status.submittedAt).toLocaleString(p.locale, { timeZone: 'Asia/Shanghai', hour12: false })}
        </div>
      )}
      {!done && !missing && (
        <div role="status">
          {t(
            '请打开原流水线「提交经营简报与跟进建议」节点，选择「核验已有结果并继续」。原助手执行仍保留中断记录。',
            'Open the original brief node and choose Recover completed result. The interrupted run remains in history.'
          )}
        </div>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer font-medium">
          {t('查看程澄的分析及签发依据', 'Review analysis and signed figures')}
        </summary>
        <div className="mt-2 text-muted-foreground">{status.analysis}</div>
      </details>
      {missing && p.allows?.('supplementBrief') ? (
        <SupplementForm p={p} info={status} reload={reload} />
      ) : (
        <Button size="sm" variant="outline" onClick={reload}>
          {t('刷新交付状态', 'Refresh status')}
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
  const fields: [keyof BriefForm, string, number, number][] = [
    ['summary', t('经营结论', 'Conclusion'), 4, 450],
    ['risk', t('经营风险', 'Risk'), 2, 200],
    ['followUp', t('跟进事项', 'Follow-up'), 2, 145],
    ['responsible', t('负责岗位', 'Responsible role'), 2, 35],
    ['dueDate', t('跟进期限', 'Due date'), 0, 10],
    ['decision', t('待决策事项', 'Decision needed'), 2, 200],
    ['reason', t('补交原因', 'Reason for manual submission'), 4, 200]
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
            ? t('正在登记…', 'Saving…')
            : outcome === 'saved'
              ? t('补交已登记，请在原流水线核验。', 'Saved. Verify in the original pipeline.')
              : t(
                  '登记结果未确认。请先重新读取，核对是否已有简报，勿重复提交。',
                  'Result unconfirmed. Check for an existing brief before trying again.'
                )}
        </div>
        {outcome !== 'saving' && (
          <Button type="button" variant="outline" onClick={reload}>
            {t('重新读取', 'Read again')}
          </Button>
        )}
      </div>
    )
  if (!open)
    return (
      <Button size="sm" onClick={() => toggle(true)}>
        {t('补交经营简报', 'Submit a human brief')}
      </Button>
    )
  // Sandbox frames permit script actions but do not grant native form submission.
  function review(form: HTMLFormElement | null) {
    if (!form || !form.reportValidity()) return
    const data = new FormData(form)
    const value = (key: keyof BriefForm) => String(data.get(key) ?? '').trim()
    for (const [key, label, min, max] of fields) {
      const text = value(key)
      if (!text || text.length < min || text.length > max) {
        warn(
          label + t('请填写 ' + min + ' 至 ' + max + ' 个字符。', ' requires ' + min + ' to ' + max + ' characters.')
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
            t('请用文字描述，金额和日期由系统填入。', ' must be text only. Amounts and dates are filled automatically.')
        )
        return
      }
    }
    warn('')
    ask({
      summary: value('summary'),
      risk: value('risk'),
      followUp: value('followUp'),
      responsible: value('responsible'),
      dueDate: value('dueDate'),
      decision: value('decision'),
      reason: value('reason')
    })
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        review(e.currentTarget)
      }}
    >
      <div className="rounded-lg bg-muted p-3 text-sm">{info.analysis}</div>
      <div className="text-sm text-muted-foreground">
        {t(
          '请独立填写以下各项。系统从签发报表提取金额，正文请勿填写数字或链接。',
          'Complete each field independently. Figures come from the signed report. Omit numbers and links from the narrative.'
        )}
      </div>
      {fields.map(([key, label, min, max]) => (
        <label key={key} className="block space-y-1 text-sm font-medium">
          <span>{label}</span>
          {key === 'dueDate' || key === 'responsible' ? (
            <input
              type={key === 'dueDate' ? 'date' : 'text'}
              name={key}
              required
              minLength={min}
              maxLength={max}
              className="block w-full rounded-md border bg-background px-3 py-2"
            />
          ) : (
            <textarea
              name={key}
              rows={2}
              minLength={min}
              maxLength={max}
              required
              className="block w-full rounded-md border bg-background px-3 py-2"
            />
          )}
        </label>
      ))}
      {error && (
        <div role="alert" className="text-destructive">
          {error}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={(e) => review(e.currentTarget.form)}>
          {t('核对并补交', 'Review submission')}
        </Button>
        <Button type="button" variant="outline" onClick={() => toggle(false)}>
          {t('取消', 'Cancel')}
        </Button>
      </div>
      {pending && (
        <Confirm
          locale={p.locale}
          heading={t('以本人身份补交经营简报？', 'Submit under your own name?')}
          approve={t('确认补交', 'Confirm submission')}
          close={() => ask(undefined)}
          action={() => void submit(pending)}
        >
          {p.book.company} · {p.book.name} · {p.period.id} · V{info.reportVersion}
          <br />
          {pending.summary}
          <br />
          {pending.responsible} · {pending.dueDate}
          <br />
          {t(
            '登记后仍需在原流水线核验。不会重新派发助手或签发三表。',
            'Verification in the original pipeline is still required. No Assistant or report will be reissued.'
          )}
        </Confirm>
      )}
    </form>
  )
}
