import { ConflictException, ForbiddenException, Inject, Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, type Repository } from 'typeorm'
import {
  ProjectAccessRuntimeCapability,
  ProjectTasksRuntimeCapability,
  ProjectPipelinesRuntimeCapability
} from '@xpert-ai/plugin-sdk'
import type { ProjectPipelineGraph } from '@xpert-ai/contracts'
import { z } from 'zod/v3'
import { memberCode, roleIn } from '../platform/collaboration.js'
import type { FinanceScope } from '../platform/schemas.js'
import type { Book } from '../../domain/types.js'
import {
  dueFollowUp,
  claimFollowUp,
  followUpVerified,
  reconcileFollowUp,
  type FollowUpState
} from '../../domain/follow-up.js'
import type { FollowUpCard } from '../../domain/follow-up-view.js'
import type { FinanceRole } from '../roles.js'
import { CloseProject } from '../month-close/project.js'
import { check, subject, digest, targetSchema, type Target } from '../month-close/facts.js'
import { FollowUpEntity, scoped } from './entity.js'
import { FollowUpWake, org } from './wake.js'
import { FollowUpAssistant } from './assistant.js'
import { assistantText, assistantStatus } from './assistant-model.js'

type Snapshot = Awaited<ReturnType<CloseProject['followUpScope']>>
const claimSchema = targetSchema.extend({ id: z.string().uuid(), version: z.number().int().positive() })
const reconciliation = targetSchema.extend({ retry: claimSchema.pick({ id: true, version: true }).optional() })
const denied = () => new ForbiddenException('FINANCE_FOLLOW_UP_DENIED')
const stale = () => new ConflictException('FINANCE_FOLLOW_UP_REFRESH_REQUIRED')
const sameSource = (a: FollowUpState, b: FollowUpState) =>
  a.stage === b.stage && a.voucherRevision === b.voucherRevision && a.ready === b.ready
const selected = (graph: ProjectPipelineGraph, key: string) =>
  graph.nodes.find(
    (n) =>
      n.projection.nodeKey === key &&
      n.projection.state.applicability === 'selected' &&
      n.projection.state.lifecycle === 'completed'
  )
const live = (s: FollowUpState) => !s.paused && s.stage !== 'done' && s.stage !== 'cancelled'
const pending = (r: FollowUpEntity) => !r.run?.completedAt
const retryable = (t: FollowUpEntity) =>
  live(t.state) && t.run?.status === 'failed' && !!t.run.completedAt && t.run.observed === true && !t.run.submittedAt
const forReview = (g: ProjectPipelineGraph) =>
  g.round.state === 'awaiting_new_subject' &&
  g.runState === 'waiting' &&
  !!selected(g, 'rework') &&
  !!selected(g, 'ready')
const invalidReceipt = (g: ProjectPipelineGraph) => g.attentions.some((a) => a.kind === 'unknown' && a.state === 'open')
const missingActor = (s: FollowUpState) => ['review', 'correct', 'post'].includes(s.stage) && !s.candidates.length
const dayTime = (now: number) => {
  const h = new Date(now + 8 * 3600000).getUTCHours()
  return h >= 9 && h < 18
}

/** Read both the ledger and the committed routing decision. Never dispatch while evaluating a router. */
@Injectable()
export class FollowUps {
  private logger = new Logger('FinanceFollowUps')
  constructor(
    @InjectRepository(FollowUpEntity) private rows: Repository<FollowUpEntity>,
    @Inject(CloseProject) private project: CloseProject,
    @Inject(FollowUpWake) private wake: FollowUpWake,
    @Inject(FollowUpAssistant) private assistant: FollowUpAssistant
  ) {}

  private async refresh(actor: FinanceScope, projectId: string) {
    await this.project.runtime.require(ProjectTasksRuntimeCapability).refresh({ actor, projectId })
  }

  async reconcile(actor: FinanceScope, assistantId: string, raw: unknown) {
    const { retry, ...target } = reconciliation.parse(raw)
    const info = await this.project.followUpScope(actor, target)
    const chosen = await this.project.followUpSelection(info.c, 'director')
    if (chosen.xpertId !== assistantId) throw denied()
    if (!forReview(info.graph) || invalidReceipt(info.graph) || info.graph.dispatchEnabled === false) throw stale()
    const tickets = await this.sync(actor, target, info, Date.now())
    if (tickets.length) {
      if (retry) {
        const ticket = tickets.find((t) => t.id === retry.id && t.version === retry.version)
        if (!ticket || !ticket.run || !retryable(ticket)) throw stale()
        const result = await this.rows.update(scoped(ticket), {
          history: [...ticket.history, { at: new Date().toISOString(), stage: ticket.state.stage, event: 'retry' }],
          pastRuns: [...ticket.pastRuns, ticket.run],
          run: null,
          executionId: null,
          version: ticket.version + 1
        })
        if (result.affected !== 1) throw stale()
      }
      // View invocations carry a restricted caller context. Only a managed worker starts
      // a new Assistant execution after restoring its own caller and rechecking the route.
      await this.wake.schedule(actor, target, info.graph.roundId, 300)
      await this.refresh(actor, info.c.projectId)
    }
    if (retry && !tickets.length) throw stale()
    return { ok: true, count: tickets.length }
  }

  async claim(actor: FinanceScope, raw: unknown) {
    const { id, version, ...target } = claimSchema.parse(raw)
    const old = await this.rows.findOneBy({ ...org(actor), ...target, id })
    if (!old || !['review', 'post'].includes(old.state.stage)) throw denied()
    const c = { actor, projectId: old.projectId }
    const { row, p } = await this.project.visible(c, target)
    const role = roleIn(row, actor)
    if (role !== 'owner' && role !== (old.state.stage === 'post' ? 'post' : 'review')) throw denied()
    const graph = await this.project.runtime.require(ProjectPipelinesRuntimeCapability).graph(c, old.instanceId)
    if (!forReview(graph) || invalidReceipt(graph) || graph.dispatchEnabled === false || graph.historical) throw stale()
    const fresh = reconcileFollowUp(old.state, {
      book: row.book,
      period: p,
      voucherId: old.voucherId,
      ownerCode: memberCode(row),
      now: Date.now()
    })
    const who = memberCode(actor)
    if (old.state.paused || !sameSource(old.state, fresh) || !fresh.candidates.includes(who)) throw denied()
    if (old.state.claimedBy === who) return { ok: true, count: 1 }
    const claimed = claimFollowUp(fresh, who)
    if (!claimed || version !== old.version) throw stale()
    const result = await this.rows.update(scoped(old), {
      state: claimed,
      version: old.version + 1,
      history: [...old.history, { at: new Date().toISOString(), stage: claimed.stage, event: 'claimed' }]
    })
    if (result.affected !== 1) throw stale()
    // Claims commit independently. The manager's recurring job will refresh again on the next tick.
    try {
      await this.refresh(actor, c.projectId)
    } catch {
      this.logger.warn('Claim committed; projection refresh pending.')
    }
    return { ok: true, count: 1 }
  }

  /** Called by the managed queue. Late jobs consult current snapshots, never a payload-provided decision. */
  async tick(actor: FinanceScope, target: Target, round: string, probe: number) {
    const snapshot = await this.project.followUpScope(actor, target)
    const { graph, c } = snapshot
    if (round !== graph.roundId && probe > 0) return
    if (
      probe > 0 &&
      !selected(graph, 'ready') &&
      ['active', 'waiting', 'pending'].includes(graph.runState) &&
      probe < 30
    ) {
      await this.wake.schedule(actor, target, round, probe < 6 ? 5000 : 60000, probe + 1)
      return
    }
    const tickets = await this.sync(actor, target, snapshot, Date.now(), probe > 0)
    if (!tickets.length) return
    await this.follow(actor, target, graph, tickets)
    await this.refresh(actor, c.projectId)
  }

  private async follow(actor: FinanceScope, target: Target, graph: ProjectPipelineGraph, tickets: FollowUpEntity[]) {
    const stillOpen = tickets.some((t) => !['done', 'cancelled'].includes(t.state.stage))
    const toRun = tickets.filter(
      (t) => forReview(graph) && live(t.state) && (t.state.stage !== 'verify' || t.state.ready) && pending(t)
    )
    // Always arm recovery before making external calls. The job identity coalesces concurrent wakes.
    if (stillOpen) await this.wake.schedule(actor, target, graph.roundId, toRun.length ? 15000 : 60000)
    // Rotate through large backlogs even when an older execution is waiting for a receipt.
    const batch = 8,
      offset = (Math.floor(Date.now() / 15000) * batch) % Math.max(1, toRun.length)
    for (const ticket of [...toRun.slice(offset), ...toRun.slice(0, offset)].slice(0, batch)) {
      try {
        await this.assistant.dispatch(ticket)
      } catch (e) {
        const reason = e instanceof Error && /^[A-Z_]{2,68}$/.test(e.message) ? e.message : 'unresolved'
        this.logger.warn('Assistant follow-up pending verification ' + reason)
      }
    }
  }

  private async sync(actor: FinanceScope, target: Target, info: Snapshot, now: number, fromReview = false) {
    const { c, row, p, graph: g } = info
    const book = row.book
    const instanceId = g.instance.id
    const where = { ...org(actor), ...target, projectId: c.projectId, instanceId }
    const records = await this.rows.findBy(where)
    // A second manager's polling job cannot take the same task back from the original actor.
    // A new independent review can renew the delegation for a later round.
    if (
      records.some(
        (r) =>
          r.userId !== actor.userId && (!fromReview || r.sourceRoundId === g.roundId || r.run?.roundId === g.roundId)
      )
    )
      return []
    const byVoucher = new Map(records.map((t) => [t.voucherId, t]))
    const open = new Set(byVoucher.keys())
    const route = selected(g, 'ready')
    const review = selected(g, 'check_journals')
    const prep = selected(g, 'prepare_accounts')
    const basis = [review, prep].every(
      (n) =>
        n?.projection.state.runtime === 'succeeded' &&
        n.projection.evidence.some(
          (ref) =>
            route?.projection.evidence.some(
              (r) => r.digest === ref.digest && r.producerOperationId === ref.producerOperationId
            ) &&
            p.monthClose?.work.some(
              (w) =>
                w.instanceId === instanceId &&
                w.roundId === g.roundId &&
                w.operationId === ref.producerOperationId &&
                w.accepted &&
                digest(w.accepted) === ref.digest
            )
        )
    )
    const waiting = forReview(g)
    const cancelled = g.runState === 'cancelled' || g.round.state === 'cancelled'
    const paused =
      g.dispatchEnabled === false || ['paused', 'cancelling', 'failed'].includes(g.runState) || invalidReceipt(g)
    const currentSubject = subject(book, p)
    const { errors } = check(book, p)
    const ready = basis && waiting && !paused && errors.length === 0 && digest([currentSubject]) !== g.round.inputDigest
    const unresolved = p.vouchers.filter((v) => v.kind === 'regular' && !v.corrects && v.status !== 'posted')
    if (waiting && basis && !paused) for (const v of unresolved) open.add(v.id)
    if (!open.size) return []
    if (waiting && !basis) throw stale()
    const assignments = new Map<FollowUpCard['role'], string>()
    const result: FollowUpEntity[] = []
    for (const voucherId of open) {
      const old = byVoucher.get(voucherId)
      const voucher = p.vouchers.find((v) => v.id === voucherId)
      if (!old && !voucher) continue
      const verified =
        !!old &&
        basis &&
        !!route &&
        !paused &&
        followUpVerified(p, instanceId, old.sourceRoundId, g.roundId, currentSubject.digest, g.round.inputDigest)
      if (
        old &&
        old.state.stage === 'done' &&
        voucher?.status === 'posted' &&
        old.state.voucherRevision === voucher.revision
      ) {
        result.push(old)
        continue
      }
      if (old?.state.stage === 'cancelled') {
        result.push(old)
        continue
      }
      const next = reconcileFollowUp(old?.state, {
        book,
        period: p,
        voucherId,
        ownerCode: memberCode(row),
        now,
        paused,
        cancelled,
        ready,
        verified
      })
      if (old && voucher?.author !== old.maker && !cancelled) {
        next.stage = 'blocked'
        next.role = 'director'
        next.ready = false
        next.candidates = []
        delete next.claimedBy
      }
      // Never turn a timer into a second attempt while an earlier send is unresolved.
      const awaitingReceipt = !!old?.run && pending(old) && sameSource(old.state, next)
      const due = awaitingReceipt ? undefined : dueFollowUp(next, now)
      const requested =
        !awaitingReceipt &&
        old?.run?.escalationRequested &&
        sameSource(old.state, next) &&
        live(next) &&
        dayTime(now) &&
        !next.escalatedAt
      if (due === 'escalate' || requested) next.escalatedAt = now
      else if (due === 'remind') next.remindedAt = now
      const assistantRole = next.escalatedAt ? 'director' : next.role
      let assistantId = assignments.get(assistantRole)
      if (!assistantId) {
        assistantId = (await this.project.followUpSelection(c, assistantRole)).xpertId
        assignments.set(assistantRole, assistantId)
      }
      // Never use book revision: posting an unrelated entry or sending a reminder is not a new review.
      const runKey = digest([
        g.roundId,
        voucherId,
        next.voucherRevision,
        next.stage,
        next.ready,
        assistantRole,
        assistantId,
        next.escalatedAt ?? next.remindedAt ?? null,
        actor.userId
      ])
      if (old && old.runKey === runKey && digest(old.state) === digest(next)) {
        result.push(old)
        continue
      }
      const event = !old
        ? 'opened'
        : verified && next.stage === 'done'
          ? 'verified'
          : old.state.paused !== next.paused
            ? next.paused
              ? 'paused'
              : 'resumed'
            : !sameSource(old.state, next)
              ? 'changed'
              : next.escalatedAt !== old.state.escalatedAt
                ? 'escalated'
                : next.remindedAt !== old.state.remindedAt
                  ? 'reminded'
                  : 'reassigned'
      const history = [...(old?.history ?? []), { at: new Date(now).toISOString(), stage: next.stage, event }]
      const keep = old?.runKey === runKey
      const values = {
        ...where,
        userId: actor.userId,
        voucherId,
        maker: old?.maker ?? voucher?.author ?? '',
        round: old?.round ?? g.round.sequence,
        sourceRoundId: old?.sourceRoundId ?? g.roundId,
        version: (old?.version ?? 0) + 1,
        state: next,
        history,
        assistantRole,
        assistantId,
        runKey,
        run: keep ? old.run : null,
        executionId: keep ? old.executionId : null,
        pastRuns: old?.run && !keep ? [...old.pastRuns, old.run] : (old?.pastRuns ?? [])
      }
      if (old) {
        const changed = await this.rows.update(scoped(old), values)
        if (changed.affected !== 1) throw stale()
        result.push(this.rows.create({ ...values, id: old.id }))
      } else {
        const created = this.rows.create(values)
        try {
          await this.rows.insert(created)
          result.push(created)
        } catch (error) {
          const concurrent = await this.rows.findOneBy({ ...where, voucherId })
          if (!concurrent) throw error
          result.push(concurrent)
        }
      }
    }
    return result
  }

  async cards(actor: FinanceScope, books: Book[], role: FinanceRole, page: string, projectId: string) {
    const output = new Map<string, FollowUpCard[]>()
    if (role === 'analyst' || !['journal', 'review', 'overview', 'close'].includes(page)) return output
    // The public ledger projection deliberately hides project IDs from ordinary members.
    // Resolve the link from a fresh authorized ledger, never a browser-supplied project.
    const targets = books.filter((b) => b.team && b.team.as !== 'viewer')
    if (!targets.length) return output
    const records = await this.rows.find({
      where: { ...org(actor), bookId: In(targets.map((b) => b.id)), ...(projectId ? { projectId } : {}) },
      order: { periodId: 'DESC', id: 'ASC' }
    })
    if (!records.length) return output
    const access = await this.project.runtime.require(ProjectAccessRuntimeCapability).listReadable({
      actor,
      projectIds: [...new Set(records.map((t) => t.projectId))]
    })
    const snapshots = new Map<string, Awaited<ReturnType<typeof this.project.store.closeRow>>>()
    for (const t of records) {
      const project = access.find((a) => a.projectId === t.projectId && !a.archived)
      if (!project || !targets.some((b) => b.id === t.bookId && b.entityId === t.entityId)) continue
      let row = snapshots.get(t.bookId)
      if (!row) {
        try {
          row = await this.project.store.closeRow(actor, { bookId: t.bookId, entityId: t.entityId })
        } catch (e) {
          if (e instanceof ForbiddenException) continue
          throw e
        }
        snapshots.set(t.bookId, row)
      }
      if (row.book.monthCloseProjectId !== t.projectId || row.entityId !== t.entityId) continue
      const grant = roleIn(row, actor)
      if (!grant || grant === 'viewer') continue
      const eligible = role === 'director' && (grant === 'owner' || grant === 'sign') && project.canManage
      const card = cardFor(t, row.book, memberCode(actor), role, page, eligible)
      if (card?.canRetry && t.userId !== actor.userId) delete card.canRetry
      if (card) output.set(t.bookId, [...(output.get(t.bookId) ?? []), card])
    }
    return output
  }
}

export function cardFor(
  t: FollowUpEntity,
  b: Book,
  who: string,
  role: FinanceRole,
  page: string,
  manage: boolean
): FollowUpCard | undefined {
  const s = t.state
  const voucher = b.periods.find((p) => p.id === t.periodId)?.vouchers.find((v) => v.id === t.voucherId)
  const current = voucher && s.voucherRevision === voucher.revision
  const detail = (role === 'reviewer' && page === 'review') || (role === 'accountant' && page === 'journal')
  const eligible = s.candidates.includes(who)
  const self = who === t.maker && s.stage === 'review'
  const canClaim =
    !self &&
    role === 'reviewer' &&
    page === 'review' &&
    !!current &&
    live(s) &&
    eligible &&
    ['review', 'post'].includes(s.stage)
  const status = assistantStatus(t.run)
  const authorized = detail && !!voucher && current
  return {
    id: t.id,
    period: t.periodId,
    version: t.version,
    role: t.assistantRole,
    stage: s.stage,
    date: voucher?.date ?? t.periodId,
    since: new Date(s.since).toISOString(),
    round: t.round,
    claim: self
      ? 'self'
      : missingActor(s)
        ? 'unavailable'
        : !current
          ? 'none'
          : s.claimedBy
            ? who === s.claimedBy
              ? 'mine'
              : 'taken'
            : canClaim
              ? 'eligible'
              : 'none',
    ...(authorized
      ? { voucherId: t.voucherId, amount: voucher.entries.reduce((n, l) => n + l.debit, 0), summary: voucher.summary }
      : {}),
    notice: !live(s) ? 'quiet' : s.escalatedAt ? 'escalate' : s.remindedAt ? 'remind' : 'new',
    paused: s.paused,
    canResume: !!manage && s.ready && live(s),
    ...(manage && page === 'close' && retryable(t) ? { canRetry: true } : {}),
    assistant: status === 'unknown' || status === 'failed' ? 'unavailable' : status,
    advice: authorized || manage ? assistantText(t.run) : undefined,
    history: t.history
  }
}
