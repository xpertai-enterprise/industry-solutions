import { describe, expect, it } from 'vitest'
import { createBook } from '../simulation/fixtures.js'
import { execute } from '../simulation/actions.js'
import type { CloseWork } from './month-close.js'
import type { Book, Command, Draft } from './types.js'
import {
  claimFollowUp,
  dueFollowUp,
  followUpCandidates,
  followUpFacts,
  followUpVerified,
  reconcileFollowUp,
  type FollowUpInput
} from './follow-up.js'

const hour = 3600000
const now = Date.parse('2026-12-20T09:00:00+08:00')
const draft: Draft = {
  summary: '销售',
  date: '2026-12-10',
  evidence: '销售验收及银行凭据',
  entries: [
    { code: '1002', debit: 300000, credit: 0, flow: 'sales' },
    { code: '1122', debit: 200000, credit: 0, aux: '星河商贸' },
    { code: '5001', debit: 0, credit: 500000 }
  ]
}

const month = '2026-12'
function change(book: Book, command: Command, name: string) {
  const result = execute(book, month, command, 'zh-CN', name)
  if (!result.ok) throw Error(result.message)
  return result.book
}

function submitted() {
  const b = createBook('test', '模拟企业', '主账', false)
  b.periods = [{ id: month, status: 'open', vouchers: [], sources: [], published: false }]
  const expires = '2027-01-31'
  b.team = {
    members: [
      { role: 'review', code: 'B', expires },
      { role: 'review', code: 'C', expires },
      { role: 'review', code: 'D', expires: '2026-12-19' },
      { role: 'post', code: 'E', expires },
      { role: 'viewer', code: 'F', expires }
    ]
  }
  const saved = change(b, { type: 'opening', entries: [], activate: false }, 'A')
  const active = change(saved, { type: 'opening', entries: [], activate: true }, 'B')
  return change(active, { type: 'save', draft, submit: true }, 'A')
}

function advance(b: Book, type: 'approve' | 'post' | 'reject' | 'submit') {
  const actor = { approve: 'B', post: 'E', reject: 'B', submit: 'A' }
  return change(
    b,
    { type, ids: [b.periods[0].vouchers[0].id], reason: type === 'reject' ? '请核实回单日期' : undefined },
    actor[type]
  )
}
function input(book: Book, extra: Partial<FollowUpInput> = {}): FollowUpInput {
  const p = book.periods[0]
  return { book, period: p, ownerCode: 'A', voucherId: p.vouchers[0].id, now, ...extra }
}

describe('普通凭证整改', () => {
  it('从同一笔 5000 元凭证读出待复核、待记账、待复验、已复验，签署不触发开轮', () => {
    const b = submitted()
    const before = structuredClone(b)
    const first = reconcileFollowUp(undefined, input(b))
    expect(first).toMatchObject({ stage: 'review', role: 'reviewer', candidates: ['B', 'C'], ready: false })
    expect(first.claimedBy).toBeUndefined()
    expect(reconcileFollowUp(first, input(b, { now: now + 1 }))).toEqual(first)
    expect(b).toEqual(before)
    const a = advance(b, 'approve')
    const second = reconcileFollowUp(claimFollowUp(first, 'B'), input(a, { ready: true, verified: true, now: now + 2 }))
    expect(second).toMatchObject({ stage: 'post', since: now + 2, candidates: ['A', 'E'], ready: false })
    expect(second.claimedBy).toBeUndefined()
    const p = advance(a, 'post')
    const third = reconcileFollowUp(second, input(p, { now: now + 3 }))
    expect(third).toMatchObject({ stage: 'verify', role: 'reviewer', ready: false, candidates: [] })
    expect(dueFollowUp(third, now + 72 * hour)).toBeUndefined()
    expect(claimFollowUp(third, 'A')).toBeUndefined()
    const ready = reconcileFollowUp(third, input(p, { ready: true, now: now + 4 }))
    expect(ready).toMatchObject({ stage: 'verify', role: 'director', ready: true, since: now + 4 })
    const done = reconcileFollowUp(ready, input(p, { verified: true, ready: true, now: now + 5 }))
    expect(done).toMatchObject({ stage: 'done', ready: false })
    expect(dueFollowUp(done, now + 72 * hour)).toBeUndefined()
  })

  it('退回和修改限原制单人补正，重送清除上次认领、时钟和升级记录', () => {
    const b = submitted()
    const first = reconcileFollowUp(undefined, input(b))
    const claimed = claimFollowUp(first, 'B')!
    const returned = advance(b, 'reject')
    const second = reconcileFollowUp(claimed, input(returned, { now: now + 1 }))
    expect(second).toMatchObject({ stage: 'correct', role: 'accountant', claimedBy: 'A', candidates: ['A'] })
    expect(claimFollowUp(second, 'B')).toBeUndefined()
    const v = returned.periods[0].vouchers[0]
    const draftBook = change(
      returned,
      { type: 'save', draft: { ...draft, evidence: '已核实回单' }, id: v.id, revision: v.revision },
      'A'
    )
    const editing = reconcileFollowUp(second, input(draftBook, { now: now + 2 }))
    expect(editing).toMatchObject({ stage: 'correct', since: now + 1, claimedBy: 'A' })
    const next = advance(draftBook, 'submit')
    const final = reconcileFollowUp(editing, input(next, { now: now + 3 }))
    expect(final).toMatchObject({ stage: 'review', role: 'reviewer', since: now + 3 })
    expect(final.claimedBy).toBeUndefined()
    // The same end state must be derived if the intermediate reject and edit events were never received.
    expect(reconcileFollowUp({ ...claimed, remindedAt: now, escalatedAt: now }, input(next, { now: now + 3 }))).toEqual(
      final
    )
  })

  it('未审签不预警审批不符，审批或记账后签名异常转人工核对', () => {
    const b = submitted(),
      a = advance(b, 'approve'),
      p = advance(a, 'post')
    const id = b.periods[0].vouchers[0].id
    expect(followUpFacts(b, b.periods[0], id, true)).toBe('review')
    for (const book of [a, p]) {
      const period = book.periods[0]
      period.vouchers[0].entries[0].memo = '内容已变更'
      expect(followUpFacts(book, period, id, true)).toBe('blocked')
      const check = reconcileFollowUp(undefined, input(book, { verified: true, ready: true }))
      expect(check).toMatchObject({ stage: 'blocked', ready: false, role: 'director', candidates: [] })
    }
  })

  it('凭证消失、重号、未正式编号、失去来源或经办人不销项', () => {
    const b = advance(advance(submitted(), 'approve'), 'post')
    const p = b.periods[0]
    const v = p.vouchers[0]
    expect(followUpFacts(b, p, 'unknown', true)).toBe('blocked')
    const facts = () => followUpFacts(b, p, v.id, true)
    p.vouchers.push({ ...v, id: 'another', postingSeq: 2 })
    expect(facts()).toBe('blocked')
    p.vouchers.pop()
    expect(facts()).toBe('done')
    for (const override of [{ number: undefined }, { postedBy: '' }, { postingSeq: 0 }, { cashOriginId: 'unknown' }]) {
      p.vouchers[0] = { ...v, ...override }
      expect(facts()).toBe('blocked')
    }
  })

  it('两张同额凭证独立跟进，另一张未审时不提示整期复验', () => {
    const b = change(submitted(), { type: 'save', draft, submit: true }, 'A')
    const p = advance(advance(b, 'approve'), 'post')
    const [done, pending] = p.periods[0].vouchers
    expect(done.id).not.toBe(pending.id)
    expect(reconcileFollowUp(undefined, input(p))).toMatchObject({ stage: 'verify', ready: false })
    expect(reconcileFollowUp(undefined, input(p, { voucherId: pending.id }))).toMatchObject({ stage: 'review' })
  })

  it('不把冲回、重制和损益结转混入普通凭证跟进', () => {
    const b = submitted()
    const p = b.periods[0]
    for (const kind of ['reversal', 'replacement', 'closing'] as const) {
      p.vouchers[0].kind = kind
      expect(followUpFacts(b, p, p.vouchers[0].id)).toBe('blocked')
      expect(followUpCandidates(b, 'A', p.vouchers[0], 'review', now)).toEqual([])
    }
  })
})

describe('认领范围与催办', () => {
  it('制单人、过期复核人和错误岗位不能认领，保留多个候选时的首次有效认领', () => {
    const b = submitted()
    const first = reconcileFollowUp(undefined, input(b))
    for (const code of ['A', 'D', 'E', 'F', 'unknown']) expect(claimFollowUp(first, code)).toBeUndefined()
    const claimed = claimFollowUp(first, 'B')!
    expect(claimFollowUp(claimed, 'C')).toBeUndefined()
    expect(claimFollowUp(claimed, 'B')).toEqual(claimed)
    expect(reconcileFollowUp(claimed, input(b, { now: now + hour }))).toEqual(claimed)
    b.team!.members = b.team!.members.filter((g) => g.code !== 'B')
    const reassigned = reconcileFollowUp(claimed, input(b, { now: now + 2 * hour }))
    expect(reassigned).toMatchObject({ claimedBy: 'C', candidates: ['C'], since: now })
    expect(claimFollowUp(reassigned, 'B')).toBeUndefined()
  })

  it('白名单只能缩小候选范围，上海零点失效，无人可办即交负责人', () => {
    const b = submitted()
    const restricted = reconcileFollowUp(undefined, input(b, { allowed: ['F', 'C', 'A'] }))
    expect(restricted.claimedBy).toBe('C')
    const unassigned = reconcileFollowUp(restricted, input(b, { allowed: [] }))
    expect(unassigned).toMatchObject({ stage: 'review', role: 'director', candidates: [] })
    expect(unassigned.claimedBy).toBeUndefined()
    expect(dueFollowUp(unassigned, now)).toBe('escalate')
    b.team!.members.find((g) => g.code === 'C')!.expires = '2026-12-20'
    const midnight = Date.parse('2026-12-21T00:00:00+08:00')
    const candidates = (time: number) => followUpCandidates(b, 'A', b.periods[0].vouchers[0], 'review', time, ['C'])
    expect(candidates(midnight - 1)).toEqual(['C'])
    expect(candidates(midnight)).toEqual([])
  })

  it('24 小时与 48 小时各一次，认领及重复核查不重置计时', () => {
    const b = submitted(),
      task = reconcileFollowUp(undefined, input(b))
    const oneDay = now + 24 * hour,
      twoDays = now + 48 * hour
    expect(dueFollowUp(task, oneDay - 1)).toBeUndefined()
    expect(dueFollowUp(task, oneDay)).toBe('remind')
    const claimed = claimFollowUp({ ...task, remindedAt: oneDay }, 'C')!
    const next = reconcileFollowUp(claimed, input(b, { now: oneDay + 1 }))
    expect(next).toEqual(claimed)
    expect(dueFollowUp(next, oneDay + 1)).toBeUndefined()
    expect(dueFollowUp(next, twoDays)).toBe('escalate')
    expect(dueFollowUp(task, twoDays)).toBe('escalate')
    const escalated = reconcileFollowUp({ ...next, escalatedAt: twoDays }, input(b, { now: twoDays + 1 }))
    expect(dueFollowUp(escalated, twoDays + 1)).toBeUndefined()
  })

  it('上海 18:00 至次日 09:00 静默，暂停停止派发，取消清空候选', () => {
    const b = submitted(),
      task = reconcileFollowUp(undefined, input(b))
    expect(dueFollowUp(task, now + 33 * hour - 1)).toBe('remind')
    expect(dueFollowUp(task, now + 33 * hour)).toBeUndefined()
    expect(dueFollowUp(task, now + 48 * hour - 1)).toBeUndefined()
    const paused = reconcileFollowUp(task, input(b, { now: now + 48 * hour, paused: true }))
    expect(dueFollowUp(paused, now + 48 * hour)).toBeUndefined()
    expect(claimFollowUp(paused, 'B')).toBeUndefined()
    const resumed = reconcileFollowUp(paused, input(b, { now: now + 49 * hour }))
    expect(resumed.since).toBe(now)
    expect(dueFollowUp(resumed, now + 49 * hour)).toBe('escalate')
    const cancelled = reconcileFollowUp(task, input(b, { cancelled: true }))
    expect(cancelled).toMatchObject({ stage: 'cancelled', candidates: [] })
    expect(dueFollowUp(cancelled, now + 49 * hour)).toBeUndefined()
  })
})

function work(node: string, generation: number): CloseWork {
  const base = {
    node,
    generation,
    roundId: 'round-' + generation,
    inputDigest: 'input-' + generation,
    target: 'target-' + generation
  }
  const operationId = node + '-' + generation
  return {
    ...base,
    instanceId: 'instance',
    runId: 'run',
    operationId,
    nodeInstanceId: 'node-' + operationId,
    subjectDigest: 'business-' + generation,
    inputs: node === 'check_journals' ? ['prepare_accounts-' + generation] : [],
    portDigest: 'port',
    executor: {
      executionId: 'execution-' + operationId,
      xpertId: node,
      appointmentId: 'appointment-' + node,
      actor: 'A',
      conversationId: 'chat'
    },
    accepted: {
      ...base,
      period: month,
      revision: generation,
      summary: '查账',
      sources: node === 'check_journals' ? ['preparation', 'period_checks'] : ['period_checks'],
      blockers: generation === 1 ? ['posted'] : [],
      amounts: {}
    }
  }
}

describe('复验必须有更新过的业务输入和当前轮次独立签收的两份证据', () => {
  function check() {
    const b = advance(advance(submitted(), 'approve'), 'post')
    const p = b.periods[0]
    const old = work('check_journals', 1),
      list = work('prepare_accounts', 2),
      review = work('check_journals', 2)
    p.monthClose = { corrections: [], work: [old, list, review] }
    const verified = () => followUpVerified(p, 'instance', 'round-1', 'round-2', 'business-2', 'input-2')
    return { p, b, old, list, review, verified }
  }

  it('有完整的新轮次复查才能关闭原凭证，旧证据、异实例及旧快照无效', () => {
    const { b, p, verified } = check()
    expect(verified()).toBe(true)
    expect(reconcileFollowUp(undefined, input(b, { verified: verified() })).stage).toBe('done')
    expect(followUpVerified(p, 'instance', 'round-2', 'round-2', 'business-2')).toBe(false)
    expect(followUpVerified(p, 'another', 'round-1', 'round-2', 'business-2')).toBe(false)
    expect(followUpVerified(p, 'instance', 'round-1', 'round-2', 'business-1')).toBe(false)
    expect(followUpVerified(p, 'instance', 'round-1', 'round-2', 'business-2', 'input-1')).toBe(false)
    p.monthClose!.work.push(work('prepare_accounts', 3))
    expect(verified()).toBe(false)
  })

  it('不能重用旧输入、不同轮次的上游、未签收的复核或失效的独立执行', () => {
    const { list, review, old, verified } = check()
    old.subjectDigest = 'business-2'
    expect(verified()).toBe(false)
    old.subjectDigest = 'business-1'
    review.inputs = [old.operationId]
    expect(verified()).toBe(false)
    review.inputs = [list.operationId]
    review.executor!.xpertId = list.executor!.xpertId
    expect(verified()).toBe(false)
    review.executor!.xpertId = 'check_journals'
    expect(verified()).toBe(true)
    review.accepted = undefined
    expect(verified()).toBe(false)
  })
})
