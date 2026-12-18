import { bookLabel } from '../ledger-tools.js'
import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import {
  AgentEventSourceStrategy,
  PluginEventJournal,
  agentEventDigest,
  type PluginAgentEventSource,
  type AgentEventContext,
  type AgentEventPublisher,
  type AgentEventDelivery,
  type AgentEventFollowUp,
  type EventDecision,
  type PluginAgentEvent
} from '@xpert-ai/plugin-sdk'
import type { EntityManager, Repository } from 'typeorm'
import { In, IsNull } from 'typeorm'
import { z } from 'zod'
import { financeEvents, postingEvents, postingBalance } from '../../domain/events.js'
import { exposures } from '../../domain/receivables.js'
import type { Book } from '../../domain/types.js'
import { FinanceLedgerEntity } from './finance-ledger.entity.js'
import { DomainFact, Intent, JournalFact, Subscription, journalPrefix, type Policy } from './activity.entity.js'
import type { FinanceScope } from './schemas.js'

const journal = new PluginEventJournal(journalPrefix)
const owner = ({ tenantId, organizationId, userId }: FinanceScope) => ({ tenantId, organizationId, userId })
const refOf = (s: Subscription) => ({ tenantId: s.tenantId, organizationId: s.organizationId, ref: s.id })
const scopeOf = (c: AgentEventContext) => ({
  ...owner(c),
  id: c.sourceBindingRef,
  assistant: c.xpertId,
  project: c.projectId ?? '',
  workspace: c.workspaceId
})
const active = (c: AgentEventContext) => ({
  ...scopeOf(c),
  binding: c.bindingId,
  generation: c.bindingRevision,
  enabled: true
})
const digest = (values: string[]) => agentEventDigest(values)
export const subscriptionSchema = z
  .object({
    bookId: z.string().uuid(),
    types: z.array(z.enum(financeEvents)).min(1).max(2),
    mode: z.enum(['inbox', 'digest', 'immediate', 'group']).default('inbox'),
    quietStart: z.number().int().min(0).max(23).default(22),
    quietEnd: z.number().int().min(0).max(23).default(8),
    windowMinutes: z.number().int().min(1).max(1440).default(30),
    dailyLimit: z.number().int().min(1).max(24).default(2)
  })
  .strict()

export function schedule(time: number, policy: Policy) {
  const instant = time + (policy.mode === 'digest' ? policy.windowMinutes * 60000 : 0)
  if (policy.mode === 'inbox') return time
  const { quietStart: a, quietEnd: b } = policy
  const local = new Date(instant + 8 * 3600000)
  const h = local.getUTCHours()
  if (a < b ? h >= a && h < b : a > b && (h >= a || h < b)) {
    local.setUTCHours(b + (h >= b ? 24 : 0), 0, 0, 0)
    return local.getTime() - 8 * 3600000
  }
  return instant
}

export async function captureChanges(
  tx: EntityManager,
  scope: FinanceScope,
  before: Book,
  after: Book,
  command: string
) {
  const events = postingEvents(before, after)
  if (!events.length) return
  const occurredAt = new Date().toISOString()
  const key = { ...owner(scope), bookId: after.id }
  const facts = events.map((payload, ordinal) => ({
    ...key,
    command,
    ordinal,
    occurredAt,
    payload,
    id: digest([scope.tenantId, scope.organizationId, scope.userId, after.id, command, String(ordinal)])
  }))
  await tx.insert(DomainFact, facts)
  const subscriptions = await tx.find(Subscription, {
    where: { ...key, enabled: true },
    order: { id: 'ASC' },
    lock: { mode: 'pessimistic_read' }
  })
  for (const sub of subscriptions) {
    const route = await journal.route(tx, refOf(sub))
    if (!route?.enabled || route.binding !== sub.binding || route.revision !== sub.generation)
      throw new Error('finance_capture_route_inconsistent')
    for (const fact of facts) {
      const item = fact.payload
      if (!sub.policy.types.includes(item.type)) continue
      const subject = item.change
        ? { kind: 'customer', key: digest([after.id, item.change.customer]) }
        : { kind: 'period', key: digest([after.id, item.period]) }
      await journal.capture(
        tx,
        route,
        { sourceEventId: fact.id, subject, type: item.type, schemaVersion: 1, occurredAt },
        item,
        fact.id,
        String(after.revision)
      )
      if (sub.policy.mode === 'inbox') continue
      const group = { subscription: sub.id, generation: sub.generation, subject: subject.key }
      const prior = await tx.findOneBy(Intent, { ...group, state: 'waiting' })
      if (prior) await tx.update(Intent, { ...group, state: 'waiting' }, { state: 'superseded', reason: 'merged' })
      const due = prior?.due ?? new Date(schedule(Date.parse(occurredAt), sub.policy)).toISOString()
      await tx.insert(Intent, {
        ...group,
        id: digest([sub.id, fact.id]),
        revision: after.revision,
        due,
        day: '',
        state: 'waiting',
        reason: 'scheduled'
      })
    }
  }
}

@Injectable()
@AgentEventSourceStrategy('finance')
export class FinanceEvents implements PluginAgentEventSource {
  readonly key = 'finance'
  readonly protocolVersion = 1
  readonly eventTypes = financeEvents.map((type) => ({ type, schemaVersion: 1 }))
  constructor(@InjectRepository(Subscription) private readonly routes: Repository<Subscription>) {}
  async subscriptions(scope: FinanceScope, assistant: string, project: string, raw: unknown) {
    const { bookId } = z.object({ bookId: z.string().uuid() }).strict().parse(raw)
    if (
      !assistant ||
      !(await this.routes.manager.existsBy(FinanceLedgerEntity, { ...owner(scope), bookId, memberIndex: IsNull() }))
    )
      throw new Error('invalid_subscription_scope')
    const rows = await this.routes.find({
      where: { ...owner(scope), bookId, assistant, project },
      order: { enabled: 'DESC', generation: 'DESC' }
    })
    return {
      subscriptions: rows.map(({ id, policy, enabled, generation }) => ({
        sourceBindingRef: id,
        mode: policy.mode,
        types: policy.types,
        dailyLimit: policy.dailyLimit,
        enabled,
        generation,
        quietStart: policy.quietStart,
        quietEnd: policy.quietEnd,
        windowMinutes: policy.windowMinutes
      }))
    }
  }
  async register(
    scope: FinanceScope,
    target: { assistant: string; workspace: string; project: string; conversationId?: string },
    input: unknown
  ) {
    const { bookId, ...policy } = subscriptionSchema.parse(input)
    const { conversationId, ...address } = target
    if (
      !target.assistant ||
      !target.workspace ||
      (!conversationId && policy.mode !== 'inbox' && policy.mode !== 'group') ||
      !(await this.routes.manager.existsBy(FinanceLedgerEntity, { ...owner(scope), bookId, memberIndex: IsNull() }))
    )
      throw new Error('invalid_subscription_scope')
    const id = randomUUID()
    await this.routes.insert({
      ...owner(scope),
      ...address,
      id,
      bookId,
      binding: '',
      generation: 0,
      enabled: false,
      policy: {
        ...policy,
        conversationId: policy.mode === 'inbox' || policy.mode === 'group' ? undefined : conversationId
      }
    })
    return { sourceBindingRef: id, enabled: false }
  }
  async configure(c: AgentEventContext, enabled: boolean) {
    await this.routes.manager.transaction(async (tx) => {
      const sub = await tx.findOne(Subscription, { where: scopeOf(c), lock: { mode: 'pessimistic_write' } })
      if (
        !sub ||
        !(await tx.existsBy(FinanceLedgerEntity, { ...owner(c), bookId: sub.bookId })) ||
        sub.generation > c.bindingRevision ||
        (sub.binding && sub.binding !== c.bindingId) ||
        (sub.generation === c.bindingRevision && sub.enabled !== enabled)
      )
        throw new Error('invalid_finance_binding')
      c.signal.throwIfAborted()
      await journal.configure(tx, c, enabled)
      if (sub.generation !== c.bindingRevision || !enabled)
        await tx.update(
          Intent,
          { subscription: sub.id, state: 'waiting' },
          { state: 'cancelled', reason: 'binding_changed' }
        )
      await tx.update(Subscription, sub.id, { binding: c.bindingId, generation: c.bindingRevision, enabled })
    })
  }
  async drain(c: AgentEventContext, publisher: AgentEventPublisher, limit: number) {
    const sub = await this.routes.findOneBy(active(c))
    const db = this.routes.manager
    if (!sub || !(await db.existsBy(FinanceLedgerEntity, { ...owner(c), bookId: sub.bookId }))) return { more: false }
    if (sub.policy.mode === 'inbox') return journal.drain(db, c, publisher, limit)
    // Defer intake instead of exhausting Inbox retries while waiting for the agreed window.
    for (let i = 0; i < limit; i++) {
      const first = await db.findOne(JournalFact, {
        where: { binding: c.bindingId, receipt: IsNull(), error: IsNull() },
        order: { seq: 'ASC' }
      })
      if (!first) return { more: false }
      const pending = await db.findOneBy(Intent, {
        id: digest([sub.id, first.source]),
        generation: c.bindingRevision,
        state: 'waiting'
      })
      if (pending && Date.parse(pending.due) > Date.now()) return { more: false }
      if (!(await journal.drain(db, c, publisher, 1)).more) return { more: false }
    }
    return { more: true }
  }
  async describe(c: AgentEventContext, e: PluginAgentEvent) {
    const sub = await this.routes.findOneBy(active(c))
    if (!sub || c.bindingRevision !== e.bindingRevision || c.signal.aborted) return null
    const scope = { ...owner(c), bookId: sub.bookId }
    const fact = await this.routes.manager.findOneBy(DomainFact, { ...scope, id: e.sourceEventId })
    if (
      !fact ||
      agentEventDigest(fact.payload) !== e.fact.sha256 ||
      !sub.policy.types.includes(fact.payload.type) ||
      !(await this.routes.manager.existsBy(FinanceLedgerEntity, scope))
    )
      return null
    if (sub.policy.mode === 'group') {
      const ledger = await this.routes.manager.findOneBy(FinanceLedgerEntity, scope)
      const voucher = ledger?.book.periods
        .find((p) => p.id === fact.payload.period)
        ?.vouchers.find((v) => v.id === fact.payload.voucher && v.status === 'posted')
      if (!ledger || !voucher?.number || voucher.postingSeq !== fact.payload.postingSeq) return null
      const balance = postingBalance(ledger.book, fact.payload.period, voucher)
      return {
        title:
          '账簿引用 ' +
          bookLabel(ledger.book).ref +
          ' · ' +
          fact.payload.period +
          ' · 凭证 ' +
          voucher.number +
          ' · 过账序号 ' +
          fact.payload.postingSeq,
        fields: [
          {
            label: { zh_Hans: '业务类型', en_US: 'Activity' },
            value: fact.payload.change ? '客户应收变动' : '凭证已过账'
          },
          { label: { zh_Hans: '业务摘要', en_US: 'Summary' }, value: voucher.summary.slice(0, 96) },
          ...(balance
            ? [
                {
                  label: { zh_Hans: '本凭证单一客户应收（过账当时）', en_US: 'Posted customer balance' },
                  value:
                    (balance.delta < 0 ? '余额减少' : balance.delta > 0 ? '余额增加' : '余额不变') +
                    (balance.after === 0
                      ? '，该客户账面余额为零'
                      : balance.after > 0
                        ? '，该客户仍有借方余额'
                        : '，该客户有贷方余额') +
                    '。不证明逐单核销或到期情况。'
                }
              ]
            : []),
          { label: { zh_Hans: '账簿版本', en_US: 'Revision' }, value: String(fact.payload.revision) }
        ]
      }
    }
    return {
      title: fact.payload.change ? '客户应收变动' : '凭证已过账',
      fields: [
        { label: { zh_Hans: '会计期间', en_US: 'Period' }, value: fact.payload.period },
        { label: { zh_Hans: '账簿版本', en_US: 'Ledger revision' }, value: String(fact.payload.revision) }
      ]
    }
  }
  async handle(c: AgentEventContext, d: AgentEventDelivery, follow?: AgentEventFollowUp): Promise<EventDecision> {
    const db = this.routes.manager
    const id = digest([c.sourceBindingRef, d.event.sourceEventId])
    const success: EventDecision = {
      status: 'handled',
      operationKey: id,
      resultRef: { kind: 'finance.event', key: d.event.sourceEventId }
    }
    const blocked: EventDecision = { status: 'blocked', reasonCode: 'finance_scope_changed' }
    // A lease is committed before leaving the DB. Only a definitely accepted wake completes the journal.
    const planned = await db.transaction(async (tx) => {
      const sub = await tx.findOne(Subscription, { where: active(c), lock: { mode: 'pessimistic_write' } })
      if (!sub || !sub.policy.types.some((t) => t === d.event.type)) return { decision: blocked }
      const key = { ...owner(c), bookId: sub.bookId }
      const fact = await tx.findOneBy(DomainFact, { ...key, id: d.event.sourceEventId })
      const ledger = await tx.findOneBy(FinanceLedgerEntity, key)
      if (
        !ledger ||
        !fact ||
        agentEventDigest(fact.payload) !== d.event.fact.sha256 ||
        ledger.revision < fact.payload.revision
      )
        return { decision: blocked }
      const decide = (decision: EventDecision) => journal.decide(tx, c, d, async () => decision)
      if (sub.policy.mode === 'inbox') return { decision: await decide(success) }
      const intent = await tx.findOneBy(Intent, { id, subscription: sub.id, generation: sub.generation })
      if (!intent) return { decision: blocked }
      if (intent.state === 'accepted') return { decision: await decide(success) }
      if (intent.state === 'superseded' || intent.state === 'settled')
        return { decision: await decide({ status: 'ignored', reasonCode: intent.state }) }
      if (intent.state !== 'waiting' || (sub.policy.mode !== 'group' && (!follow || !sub.policy.conversationId)))
        return { decision: { status: 'blocked', reasonCode: 'wake_review_required' } satisfies EventDecision }
      const p = ledger.book.periods.filter((x) => x.status !== 'future').at(-1)
      const customer = fact.payload.change?.customer
      if (customer && (!p || !exposures(ledger.book, p).some((row) => row.customer === customer))) {
        await tx.update(Intent, id, { state: 'settled', reason: 'no_open_balance' })
        return { decision: await decide({ status: 'ignored', reasonCode: 'settled' }) }
      }
      const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
      const count = await tx.countBy(Intent, {
        subscription: sub.id,
        day,
        state: In(['accepted', 'sending', 'review'])
      })
      if (
        count >= sub.policy.dailyLimit ||
        Date.parse(intent.due) > Date.now() ||
        schedule(Date.now(), { ...sub.policy, mode: 'immediate' }) > Date.now()
      ) {
        await tx.update(Intent, id, { state: 'review', reason: 'budget_or_quiet' })
        return { decision: await decide({ status: 'blocked', reasonCode: 'budget_or_quiet' }) }
      }
      if (sub.policy.mode === 'group') {
        const decision = await decide(success)
        await tx.update(Intent, id, { state: 'accepted', reason: 'group_requested', day })
        return { decision }
      }
      // Validate digest, receipt, route and fence under the SDK's own locks. Roll back its provisional
      // decision with a savepoint so a pending external effect can never appear as a completed receipt.
      const validated = new Error('validated')
      try {
        const prior = await tx.transaction(async (inner) =>
          journal.decide(inner, c, d, async () => {
            throw validated
          })
        )
        return { decision: prior }
      } catch (error) {
        if (error !== validated) throw error
      }
      await tx.update(Intent, id, { state: 'sending', reason: 'requested', day })
      const period = ledger.book.periods.find((p) => p.id === fact.payload.period)
      const voucher = period?.vouchers.find((v) => v.id === fact.payload.voucher)
      const detail = fact.payload.change ? '应收余额变动，评估是否仍有未清款项' : '新凭证过账，判断对经营或资金的影响'
      const purpose = fact.payload.period + '，' + (voucher?.number ?? '已入账凭证') + '，' + detail
      return { conversationId: sub.policy.conversationId, purpose }
    })
    if (planned.decision) return planned.decision
    if (!follow || !planned.conversationId || !(await this.routes.existsBy(active(c)))) return blocked
    c.signal.throwIfAborted()
    try {
      await follow.wake({
        conversationId: planned.conversationId,
        prompt:
          '已授权的账务跟进。' +
          planned.purpose +
          '。请独立完成本次核查，并按重要性决定是否向负责人简报。事件所属账簿及凭证可从个人账簿列表的 trigger 核实。没有相符证据时说明缺口，勿推断逾期、签署或对外联系。'
      })
    } catch (error) {
      await db.update(Intent, { id, state: 'sending' }, { state: 'review', reason: 'wake_outcome_unknown' })
      throw error
    }
    return db.transaction(async (tx) => {
      await tx.update(Intent, { id, state: 'sending' }, { state: 'accepted', reason: 'admitted' })
      return journal.decide(tx, c, d, async () => success)
    })
  }
}
