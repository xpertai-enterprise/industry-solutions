import { randomUUID } from 'node:crypto'
import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common'
import { z } from 'zod/v3'
import {
  ProjectAccessRuntimeCapability,
  ProjectPipelineCatalogRuntimeCapability,
  ProjectPipelineCommandsRuntimeCapability,
  ProjectPipelinesRuntimeCapability,
  ProjectProvisioningRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type ProjectPipelineContext,
  type ProjectPipelineOperationContext,
  type RuntimeCapabilityRegistry,
  type ProjectHumanAccess
} from '@xpert-ai/plugin-sdk'
import type {
  ProjectPipelineSubjectVersion,
  ProjectPipelineSavedConfiguration,
  ProjectPipelineWorkContext
} from '@xpert-ai/contracts'
import { FinanceStore, type FinanceScope, type FinanceLedgerEntity } from '../platform/index.js'
import { roleIn } from '../platform/collaboration.js'
import { scopeSchema } from '../platform/schemas.js'
import { monthCloseStatus } from '../../domain/month-close.js'
import { configuration, nodeSpec, projectType, slots, subjectRef, templateRef } from './configuration.js'
import {
  closeState,
  digest,
  keySchema,
  objectKey,
  parseKey,
  period,
  subject,
  targetSchema,
  type Target
} from './facts.js'

const uuid = z.string().uuid()
const bindInput = keySchema.extend({ expectedRevision: z.number().int().nonnegative() })
const startInput = targetSchema.extend({ triggerKey: uuid })
const launchInput = targetSchema.extend({ bindingId: uuid })
const forbidden = () => new ForbiddenException('FINANCE_PROJECT_ACCESS_REQUIRED')
const invalid = () => new ConflictException('CHECK_FINANCE_MONTH_CLOSE_CONFIGURATION')
export function scope(c: ProjectPipelineContext) {
  const { tenantId, organizationId, userId } = c.actor
  return scopeSchema.parse({ tenantId, organizationId, userId })
}
function permits(row: FinanceLedgerEntity, actor: FinanceScope) {
  const role = roleIn(row, actor)
  if (role !== 'owner' && role !== 'sign') throw forbidden()
}
function validateAccess(c: ProjectPipelineContext, access?: ProjectHumanAccess) {
  if (
    !access ||
    access.projectId !== c.projectId ||
    access.archived ||
    access.applicationKey !== projectType.applicationKey ||
    access.projectTypeKey !== projectType.projectTypeKey
  )
    throw forbidden()
  return access
}
function selection(saved: ProjectPipelineSavedConfiguration, slot: string) {
  const { binding, template } = saved.configuration
  const executor = binding.executorBindings?.[slot]
  if (
    binding.templateRef !== templateRef ||
    digest(template) !== digest(configuration.template) ||
    executor?.kind !== 'assistant' ||
    !executor.selectionKey ||
    !executor.appointmentId ||
    executor.roleKey !== slots[slot]
  )
    throw invalid()
  return { xpertId: executor.selectionKey, appointmentId: executor.appointmentId }
}

@Injectable()
export class CloseProject {
  constructor(
    @Inject(FinanceStore) readonly store: FinanceStore,
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) readonly runtime: RuntimeCapabilityRegistry
  ) {}
  private get projects() {
    return this.runtime.require(ProjectAccessRuntimeCapability)
  }
  private get pipelines() {
    return this.runtime.require(ProjectPipelinesRuntimeCapability)
  }
  private get catalog() {
    return this.runtime.require(ProjectPipelineCatalogRuntimeCapability)
  }

  async bind(actor: FinanceScope, xpertId: string, raw: unknown) {
    const target = bindInput.parse(raw)
    let row = await this.store.closeRow(actor, target)
    if (roleIn(row, actor) !== 'owner' || !row.newCompany) throw forbidden()
    const assistant = uuid.parse(xpertId)
    if (!row.book.monthCloseProjectId) {
      if (row.revision !== target.expectedRevision) throw new ConflictException('STALE_BOOK')
      const projectId = randomUUID()
      try {
        await this.store.saveClose(row, (b) => {
          b.monthCloseProjectId = projectId
        })
      } catch (error) {
        row = await this.store.closeRow(actor, target)
        if (!row.book.monthCloseProjectId) throw error
      }
      row = await this.store.closeRow(actor, target)
    }
    const projectId = uuid.parse(row.book.monthCloseProjectId)
    const c = { actor, projectId }
    const prior = (await this.projects.listReadable({ actor, projectIds: [projectId] }))[0]
    if (prior) {
      validateAccess(c, prior)
      const access = validateAccess(c, await this.projects.assertManage({ ...c, includeApplicationBindings: true }))
      if (!access.applicationBindings || !prior.assistantIds?.includes(assistant)) throw forbidden()
      return { projectId }
    }
    const result = await this.runtime.require(ProjectProvisioningRuntimeCapability).ensure({
      projectId,
      xpertId: assistant,
      projectType,
      status: 'active',
      name: (row.book.company + ' · ' + row.book.name + ' · 月结').slice(0, 120)
    })
    if (result.projectId !== projectId || !result.xpertIds.includes(assistant)) throw forbidden()
    const access = validateAccess(c, await this.projects.assertManage({ ...c, includeApplicationBindings: true }))
    if (!access.applicationBindings) throw invalid()
    return { projectId }
  }

  async projectBook(actor: FinanceScope, projectId: string) {
    const matches = (await this.store.list(actor, true)).filter((b) => b.monthCloseProjectId === projectId)
    if (matches.length !== 1) throw forbidden()
    return matches[0]
  }

  async visible(c: ProjectPipelineContext, key: Target) {
    const row = await this.store.closeRow(scope(c), key)
    if (row.book.monthCloseProjectId !== c.projectId) throw forbidden()
    validateAccess(c, (await this.projects.listReadable({ actor: c.actor, projectIds: [c.projectId] }))[0])
    return { row, p: period(row.book, key.periodId) }
  }

  private async binding(c: ProjectPipelineContext) {
    let after: string | undefined
    do {
      const page = await this.catalog.bindings(c, { after, limit: 100, protocol: 3 })
      const saved = page.items.find((x) => x.configuration.binding.templateRef === templateRef)
      if (saved) return saved
      after = page.next ?? undefined
    } while (after)
    throw invalid()
  }

  private async graph(c: ProjectPipelineContext, key: string) {
    let after: string | undefined
    const sourceKey = JSON.stringify([configuration.template.key, subjectRef, key])
    do {
      const page = await this.pipelines.list(c, { after, limit: 100 })
      const entry = page.items.find((i) => i.authority === 'platform' && i.sourceKey === sourceKey)
      if (entry) return this.pipelines.graph(c, entry.id)
      after = page.next ?? undefined
    } while (after)
    return
  }
  async start(actor: FinanceScope, xpertId: string, raw: unknown, appointmentId?: string) {
    const { triggerKey, ...target } = startInput.parse(raw)
    const row = await this.store.closeRow(actor, target)
    permits(row, actor)
    const projectId = uuid.parse(row.book.monthCloseProjectId)
    const c = { actor, projectId }
    // An earlier provisioning request may have failed after reserving the ID. Reconcile only
    // that same ID, and never recreate an inaccessible project's membership.
    if (
      roleIn(row, actor) === 'owner' &&
      !(await this.projects.listReadable({ actor, projectIds: [projectId] })).length
    )
      await this.bind(actor, xpertId, {
        entityId: target.entityId,
        bookId: target.bookId,
        expectedRevision: row.revision
      })
    const access = validateAccess(c, await this.projects.assertManage({ ...c, includeApplicationBindings: true }))
    if (!access.applicationBindings) throw invalid()
    const saved = await this.binding(c)
    const director = selection(saved, 'director_slot')
    if (director.xpertId !== xpertId || (appointmentId && director.appointmentId !== appointmentId)) throw forbidden()
    const participants = Object.keys(slots).map((slot) => selection(saved, slot))
    if (new Set(participants.map((p) => p.xpertId)).size !== 4) throw invalid()
    for (const member of participants)
      validateAccess(c, await this.projects.assertAssistant({ ...c, assistantId: member.xpertId }))
    const p = period(row.book, target.periodId)
    closeState(row.book, p)
    const previous = await this.graph(c, objectKey(target))
    const commands = this.runtime.require(ProjectPipelineCommandsRuntimeCapability)
    if (previous) {
      const { instance, roundId, runState, round } = previous
      const changed = round.inputDigest !== digest([subject(row.book, p)])
      if (
        round.state === 'awaiting_new_subject' ||
        (changed && round.state === 'active' && ['waiting', 'active'].includes(runState))
      ) {
        if (!changed) throw new ConflictException('RECTIFICATION_REQUIRED')
        if (previous.attentions.some((a) => a.kind === 'unknown' && a.state === 'open'))
          throw new ConflictException('INSPECT_PREVIOUS_RECEIPT_FIRST')
        const next = await commands.nextRound(c, {
          instanceId: instance.id,
          requestId: triggerKey,
          expectedRevision: instance.revision
        })
        return { projectId, instanceId: next.instanceId, roundId: next.roundId }
      }
      if (['pending', 'active', 'waiting', 'cancelling'].includes(runState) || monthCloseStatus(p).delivered)
        return { projectId, instanceId: instance.id, roundId }
    }
    if (monthCloseStatus(p).delivered) throw new ConflictException('ALREADY_DELIVERED')
    if (!p.monthClose)
      await this.store.saveClose(row, (b) => {
        period(b, p.id).monthClose = { work: [], corrections: [] }
      })
    const started = await commands.start(c, {
      bindingId: saved.id,
      context: { ...target, bindingId: saved.id },
      triggerKey,
      title: row.book.company + ' · ' + row.book.name + ' · ' + p.id + ' 月结'
    })
    return { projectId, instanceId: started.instanceId, roundId: started.roundId }
  }

  async resolve(c: ProjectPipelineContext, raw: unknown) {
    const target = launchInput.parse(raw)
    const { row, p } = await this.visible(c, target)
    permits(row, scope(c))
    // The catalog is management-only. A generic start cannot bypass the launch policy.
    const access = validateAccess(c, await this.projects.assertManage({ ...c, includeApplicationBindings: true }))
    if (!access.applicationBindings) throw invalid()
    const saved = await this.catalog.binding(c, target.bindingId, { protocol: 3 })
    if (new Set(Object.keys(slots).map((slot) => selection(saved, slot).xpertId)).size !== 4) throw invalid()
    if (!p.monthClose || monthCloseStatus(p).delivered) throw new BadRequestException('USE_FINANCE_MONTH_CLOSE_START')
    closeState(row.book, p)
    return subject(row.book, p)
  }
  async current(c: ProjectPipelineContext, v: ProjectPipelineSubjectVersion) {
    const { row, p } = await this.visible(c, parseKey(v.objectKey))
    return !!p.monthClose && digest(v) === digest(subject(row.book, p))
  }
  async entry(c: ProjectPipelineContext, key: string, host?: string, node?: { executorXpertId?: string }) {
    const target = parseKey(key)
    const { row, p } = await this.visible(c, target)
    const role = roleIn(row, scope(c))
    const preferred = role === 'review' || role === 'post' ? 'reviewer' : role === 'prepare' ? 'accountant' : 'director'
    const latest = p.monthClose?.work
      .slice()
      .reverse()
      .find((w) => w.executor && slots[nodeSpec(w.node).executorSlot] === preferred)
    // Human gates have no Assistant executor. Prefer a trusted host or this period's actual
    // execution, so reviewers need no permission to read the Project's full configuration.
    const xpertId =
      node?.executorXpertId ??
      host ??
      latest?.executor?.xpertId ??
      selection(await this.binding(c), 'director_slot').xpertId
    validateAccess(c, await this.projects.assertAssistant({ ...c, assistantId: xpertId }))
    return { xpertId, viewKey: 'finance__finance-workbench', parameters: { ...target } }
  }
  async selected(c: ProjectPipelineOperationContext, slot: string) {
    const input = launchInput.parse(c.context)
    const saved = await this.catalog.binding(c, input.bindingId, { protocol: 3 })
    return selection(saved, slot)
  }
  async pinned(c: ProjectPipelineOperationContext) {
    const [s] = c.subjects
    if (
      c.subjects.length !== 1 ||
      !s ||
      objectKey(launchInput.parse(c.context)) !== s.objectKey ||
      digest(c.subjects) !== c.work.inputDigest
    )
      throw new ConflictException('INVALID_MONTH_CLOSE_SCOPE')
    const { row, p } = await this.visible(c, parseKey(s.objectKey))
    if (!p.monthClose || digest(subject(row.book, p)) !== digest(s))
      throw new ConflictException('STALE_MONTH_CLOSE_SUBJECT')
    return { row, p, s }
  }
  async active(c: ProjectPipelineContext, work: ProjectPipelineWorkContext, node: string) {
    const graph = await this.pipelines.graph(c, work.instanceId)
    const item = graph.nodes.find((n) => n.id === work.nodeInstanceId)
    if (
      graph.projectId !== c.projectId ||
      graph.instance.id !== work.instanceId ||
      graph.runId !== work.runId ||
      graph.roundId !== work.roundId ||
      graph.round.inputDigest !== work.inputDigest ||
      graph.round.generation !== work.generation ||
      graph.historical ||
      graph.round.state !== 'active' ||
      !['active', 'waiting'].includes(graph.runState) ||
      digest(graph.definition) !== digest(configuration.template) ||
      !item ||
      item.projection.nodeKey !== node ||
      item.projection.state.freshness !== 'current' ||
      item.projection.state.applicability !== 'selected' ||
      (item.projection.kind === 'human_gate'
        ? item.projection.state.lifecycle !== 'pending' || item.projection.state.readiness !== 'ready'
        : item.projection.state.lifecycle !== 'active')
    )
      throw new ConflictException('INACTIVE_MONTH_CLOSE_WORK')
    return graph
  }
}
