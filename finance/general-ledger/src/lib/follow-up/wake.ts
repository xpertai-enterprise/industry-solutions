import { Inject, Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, type Repository } from 'typeorm'
import {
  MANAGED_QUEUE_SERVICE_TOKEN,
  type ManagedQueueService,
  ProjectAccessRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type RuntimeCapabilityRegistry
} from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import type { FinanceScope } from '../platform/schemas.js'
import { memberCode } from '../platform/collaboration.js'
import type { FinanceLedgerEntity } from '../platform/finance-ledger.entity.js'
import type { Command } from '../../domain/types.js'
import { FollowUpEntity } from './entity.js'
import { digest, targetSchema, type Target } from '../month-close/facts.js'

export const FOLLOW_UP_SCOPE = Symbol('Finance installation scope')
export const job = { pluginName: '@xpert-ai/plugin-finance', queueName: 'finance.follow-ups', jobName: 'recheck' }
export const jobPayload = targetSchema.extend({ round: z.string().uuid(), probe: z.number().int().nonnegative() })
export const address = (r: FollowUpEntity) => ({ bookId: r.bookId, entityId: r.entityId, periodId: r.periodId })
export const initiator = (r: FollowUpEntity) => ({
  tenantId: r.tenantId,
  organizationId: r.organizationId,
  userId: r.userId
})
export const org = (actor: FinanceScope) => ({ tenantId: actor.tenantId, organizationId: actor.organizationId })

@Injectable()
export class FollowUpWake {
  private log = new Logger('FinanceFollowUp')
  constructor(
    @Inject(MANAGED_QUEUE_SERVICE_TOKEN) private queue: ManagedQueueService,
    @InjectRepository(FollowUpEntity) private rows: Repository<FollowUpEntity>,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private runtime: RuntimeCapabilityRegistry,
    @Inject(FOLLOW_UP_SCOPE) private installation: string | null = null
  ) {}

  async schedule(actor: FinanceScope, target: Target, round: string, delayMs: number, probe = 0) {
    const payload = jobPayload.parse({ ...target, round, probe })
    // Coalesce refreshes for the same subject, including restarts and duplicate posting events.
    const bucket = Math.floor((Date.now() + delayMs) / Math.max(1000, delayMs))
    await this.queue.enqueue({
      ...job,
      ...actor,
      scopeKey: this.installation,
      payload,
      delayMs,
      jobId: 'finance-follow-' + digest([actor, payload, delayMs, bucket]),
      attempts: 6,
      backoffMs: { type: 'exponential', delay: 3000 },
      removeOnComplete: true,
      removeOnFail: { age: 86400, count: 100 }
    })
  }
  async reviewed(actor: FinanceScope, target: Target, round: string) {
    await this.schedule(actor, target, round, 3000, 1)
  }
  async writable(actor: FinanceScope, ledger: FinanceLedgerEntity, periodId: string, cmd: Command) {
    const projectId = ledger.book.monthCloseProjectId
    if (!projectId || !ledger.book.periods.find((p) => p.id === periodId)?.monthClose) return true
    if (
      cmd.type !== 'reject' &&
      cmd.type !== 'post' &&
      cmd.type !== 'approve' &&
      cmd.type !== 'submit' &&
      cmd.type !== 'save' &&
      cmd.type !== 'discard'
    )
      return true
    const ids = 'ids' in cmd ? cmd.ids : cmd.id ? [cmd.id] : []
    if (!ids.length) return true
    const items = await this.rows.findBy({
      ...org(actor),
      projectId,
      bookId: ledger.bookId,
      entityId: ledger.entityId,
      periodId,
      voucherId: In(ids)
    })
    if (!items.length) return true
    const access = await this.runtime
      .require(ProjectAccessRuntimeCapability)
      .listReadable({ actor, projectIds: [projectId] })
    if (!access.some((p) => p.projectId === projectId && !p.archived)) return false
    const caller = memberCode(actor)
    return items.every(({ state, maker, voucherId }) => {
      if (state.stage === 'cancelled') return true
      const v = ledger.book.periods.find((p) => p.id === periodId)?.vouchers.find((x) => x.id === voucherId)
      if (!v || state.paused || state.voucherRevision !== v.revision || v.author !== maker) return false
      if (cmd.type === 'discard') return false
      if (cmd.type === 'submit' || cmd.type === 'save') return state.stage === 'correct' && caller === maker
      return (
        state.stage === (cmd.type === 'post' ? 'post' : 'review') &&
        state.claimedBy === caller &&
        state.candidates.includes(caller)
      )
    })
  }
  async changed(ledger: FinanceLedgerEntity, periodId: string | undefined, actor: FinanceScope) {
    if (!ledger.book.monthCloseProjectId) return
    try {
      const records = await this.rows.findBy({
        tenantId: ledger.tenantId,
        organizationId: ledger.organizationId,
        bookId: ledger.bookId,
        projectId: ledger.book.monthCloseProjectId,
        ...(periodId ? { periodId } : {})
      })
      const scheduled = new Set<string>()
      for (const ticket of records) {
        // Only the authorizing manager may speed up their own job. Another user's change is
        // observed by the already scheduled job under the manager's original delegation.
        if (
          ticket.userId !== actor.userId ||
          ticket.tenantId !== actor.tenantId ||
          ticket.organizationId !== actor.organizationId
        )
          continue
        if (scheduled.has(ticket.periodId) || ticket.state.stage === 'cancelled' || ticket.state.stage === 'done')
          continue
        scheduled.add(ticket.periodId)
        await this.schedule(actor, address(ticket), ticket.sourceRoundId, 250)
      }
    } catch {
      // The journal is already committed. The recurring scoped job will re-read it.
      this.log.warn('Follow-up refresh delayed; the ledger command has already committed.')
    }
  }
}
