import { ConflictException } from '@nestjs/common'
import type { Book, Period, Voucher } from '../../domain/types.js'
import { followUpFacts, type FollowUpState } from '../../domain/follow-up.js'
import { check, digest, submission, type Submission } from '../month-close/facts.js'
import type { FollowUpEntity } from './entity.js'

const manager = '账主或签发岗真人，并须具有本项目管理权'
function nextDuty(state: FollowUpState) {
  const step = {
    review: '有复核权限且不是制单人的复核岗真人认领，核对依据后签署或退回。具备相同权限的账主也必须与制单人分离。',
    correct: '有制证权限的原制单人核对退回记录、补正后重新送审，不能交他人代改。',
    post: '有记账权限的记账岗真人或账主认领并核实当前版签署后记账。尚未记账，不得续办。',
    verify: state.ready
      ? manager + '确认续办并由新轮次复验。'
      : '本单已记账，整期尚不具备续办条件，由' + manager + '核查其他阻塞。',
    blocked: manager + '核查异常，不能断定已处理。',
    done: '已经复验，无需操作。',
    cancelled: '已经取消，无需操作。'
  }[state.stage]
  if (['review', 'correct', 'post'].includes(state.stage) && !state.candidates.length)
    return '当前无可指派人选，由' + manager + '协调授权，不得代签。原办理要求为' + step
  return step
}

// Untrusted free text is never part of the prompt, even if it looks like an instruction.
function correctionHints(voucher: Voucher) {
  const text = voucher.reason?.trim()
  if (!text) return ['没有可核实的退回理由，不能推断具体缺项。']
  const terms: [RegExp, string][] = [
    [/金额|合计|平衡|差额/, '金额或平衡'],
    [/科目|借贷|方向|分录/, '科目或借贷方向'],
    [/客户|供应商|辅助|往来/, '辅助核算'],
    [/附件|原件|合同|发票|回单|依据|单据/, '依据或附件'],
    [/日期|期间|跨期/, '日期或期间']
  ]
  const hints = terms.filter(([pattern]) => pattern.test(text)).map(([, label]) => label)
  return hints.length ? hints : ['已登记退回理由，无法确定类别，请原制单人查阅退回记录。']
}

function comparisonFor(task: FollowUpEntity, voucher: Voucher) {
  const fingerprint = (value: unknown) => digest([task.id, value])
  return {
    revision: voucher.revision,
    lines: fingerprint(voucher.entries.map((e) => [e.code, e.flow])),
    amounts: fingerprint(voucher.entries.map((e) => [e.debit, e.credit])),
    auxiliary: fingerprint(voucher.entries.map((e) => e.aux)),
    evidence: fingerprint([voucher.evidence, voucher.attachmentCount])
  }
}
function changes(task: FollowUpEntity, current: ReturnType<typeof comparisonFor>) {
  const previous = [...task.pastRuns]
    .reverse()
    .find((r) => r.readBasis && r.comparison && r.comparison.revision < current.revision)?.comparison
  if (!previous) return { available: false, note: '无较早版本的可比记录，不能推断改动。' }
  return {
    available: true,
    previousRevision: previous.revision,
    linesChanged: current.lines !== previous.lines,
    amountsChanged: current.amounts !== previous.amounts,
    auxiliaryChanged: current.auxiliary !== previous.auxiliary,
    evidenceChanged: current.evidence !== previous.evidence,
    note: '按原行序比较科目与现金流分类、借贷金额和辅助项。依据仅比较登记文字与附件数量，不能证明原件内容。'
  }
}

const stages = {
  review: '待复核。首次送审未签署属于正常状态，不得据此认定审批异常。',
  correct: '待制单人补正或重新送审。',
  post: '已复核且签署匹配，仍需有权真人记账。',
  verify: '已有效记账，等待新一轮独立复验。',
  blocked: '当前业务状态需要人工查明，不能判为已处理。',
  cancelled: '已取消',
  done: '复验已完成'
}
const goals = {
  reviewer: '独立核对借贷及当前审签阶段，区分已登记的依据和仍需人工查看的材料，说明应由哪个岗位核实什么。',
  accountant: '对照退回与重送情况，明确原制单人需核实和补正的内容。缺少依据时指出缺项，不代为修改。',
  director: '判断是否需要协调人员或请求有权负责人续办月结。只有整期具备条件才可建议复验。'
}
export function followUpPrompt(row: FollowUpEntity) {
  return [
    row.periodId + ' 月结整改跟进。' + goals[row.assistantRole],
    '当前办理要求为' + nextDuty(row.state),
    '只按 read 的 facts.nextDuty 指明真人岗位，不得编造经理等头衔或具体人选。升级协调不改变凭证的实际办理岗位。差异只采信 facts.comparison，退回关键词仅供核对，无证据时明确无法核实。',
    '这是独立的跟进工作，原月结轮次的结论已留档。使用 finance_' +
      row.assistantRole +
      '_month_close 的 read 读取本任务事实，由 submit 提交意见。',
    'result.summary 写简明判断，result.followUp 写具体经办岗位和待核事项。result.sources 使用 read 的 facts.sources。只在需要负责人协调时填 result.decision 为 escalate。',
    '日期和金额由系统按凭证生成。正文不写数字、姓名、链接或内部标识。未见原件不能推断其不存在，不能把待签署说成审批不符。',
    '不代签、不记账、不改账、不启动下一轮，不向外发消息。只根据本次回执说明是否提交成功，执行结果未知时不重放。'
  ].join('\n')
}

/** Share only attributable structured checks. No raw voucher text, auxiliary names or operator IDs go to the model. */
export function followUpReading(task: FollowUpEntity, book: Book, period: Period) {
  const { state, assistantRole } = task
  const stage = followUpFacts(book, period, task.voucherId)
  const voucher = period.vouchers.find((v) => v.id === task.voucherId)
  const { errors } = check(book, period)
  if (stage !== state.stage || voucher?.revision !== state.voucherRevision || (state.ready && errors.length))
    throw new ConflictException('INVALID_OR_STALE_BASIS')
  const valid = stage !== 'blocked' && voucher
  const posting = stage === 'verify'
  const sources = ['voucher_status', 'period_checks', ...(!posting && errors.includes('posted') ? ['posted'] : [])]
  const detail = valid && assistantRole !== 'director'
  const debit = valid ? valid.entries.reduce((s, e) => s + e.debit, 0) : undefined
  const credit = valid ? valid.entries.reduce((s, e) => s + e.credit, 0) : undefined
  const comparison = detail ? comparisonFor(task, valid) : undefined
  const facts = {
    period: period.id,
    unit: 'CNY_fen',
    stage,
    status: stages[stage],
    nextDuty: nextDuty(state),
    comparison: comparison ? changes(task, comparison) : undefined,
    returnReasonHints: detail && stage === 'correct' ? correctionHints(valid) : undefined,
    candidateAvailable: state.candidates.length > 0,
    readyForNewRound: state.ready,
    escalated: !!state.escalatedAt,
    voucher: detail
      ? {
          date: valid.date,
          revision: valid.revision,
          status: valid.status,
          kind: valid.kind,
          basisRecorded: !!valid.evidence.trim(),
          returnReasonRecorded: !!valid.reason?.trim(),
          approved: stage === 'post' || posting,
          posted: posting,
          officialNumberAssigned: !!valid.number,
          balanced: debit === credit,
          lines: valid.entries.map((e) => ({
            account: e.code,
            debit: e.debit,
            credit: e.credit,
            auxiliaryRecorded: !!e.aux?.trim(),
            flow: e.flow
          }))
        }
      : undefined,
    amounts: detail ? { debit, credit } : undefined,
    blocking: sources.includes('posted') ? ['posted'] : [],
    sources,
    previousStages: task.history
      .filter((h) => h.stage !== stage)
      .slice(-3)
      .map((h) => h.stage)
  }
  const basis = digest([
    task.id,
    task.runKey,
    task.assistantId,
    task.sourceRoundId,
    voucher,
    stage,
    state.ready,
    errors
  ])
  return { facts, basis, comparison, goal: goals[assistantRole] }
}

export function followUpOpinion(reading: ReturnType<typeof followUpReading>, raw: Submission) {
  const { facts, basis } = reading
  const result = submission.parse(raw)
  if (
    !result.sources.includes('voucher_status') ||
    result.sources.some((s) => !facts.sources.includes(s)) ||
    result.blockers?.some((s) => !facts.blocking.includes(s) || !result.sources.includes(s)) ||
    (result.decision && result.decision !== 'escalate')
  )
    throw new ConflictException('INVALID_OR_STALE_BASIS')
  const amounts = new Map(Object.entries(facts.amounts ?? {}))
  if (Object.entries(result.amounts ?? {}).some(([k, v]) => amounts.get(k) !== v))
    throw new ConflictException('AMOUNT_MISMATCH')
  const advice = [...new Set([result.summary, result.risk, result.followUp].filter(Boolean))].join(' ')
  if (/[0-9０-９¥￥$€<>@]|万元|亿元|人民币|https?:\/\//i.test(advice))
    throw new ConflictException('USE_STRUCTURED_AMOUNTS_ONLY')
  if (/经理|总监|总裁|董事长|主管|CFO|CEO/i.test(advice)) throw new ConflictException('USE_AUTHORIZED_DUTY_ONLY')
  return {
    advice,
    sources: result.sources,
    submissionDigest: digest([basis, result]),
    escalationRequested: result.decision === 'escalate'
  }
}
