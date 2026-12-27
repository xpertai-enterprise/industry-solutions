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
import { isSoloBook } from '../../domain/types.js'
import {
  configuration,
  nodeSpec,
  projectType,
  soloAssistantSlot,
  slots,
  soloConfiguration,
  soloSlots,
  soloTemplateRef,
  subjectRef,
  templateForBook,
  templateRef,
  slotsForBook
} from './configuration.js'
import {
  check,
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
const bindInput = keySchema.extend({
  expectedRevision: z.number().int().nonnegative(),
  /** An explicitly selected, already configured project replaces a stale ledger link. */
  projectId: uuid.optional()
})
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
function selection(saved: ProjectPipelineSavedConfiguration, slot: string, solo = false) {
  const { binding, template } = saved.configuration
  const expectedSlots = solo ? soloSlots : slots
  const expectedTemplate = solo ? soloConfiguration : configuration
  const expectedTemplateRef = solo ? soloTemplateRef : templateRef
  const executor = binding.executorBindings?.[slot]
  if (
    binding.templateRef !== expectedTemplateRef ||
    digest(template) !== digest(expectedTemplate.template) ||
    executor?.kind !== 'assistant' ||
    !executor.selectionKey ||
    !executor.appointmentId ||
    executor.roleKey !== expectedSlots[slot]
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

  async bind(actor: FinanceScope, xpertId: string, raw: unknown, hostProjectId?: string) {
    const target = bindInput.parse(raw)
    let row = await this.store.closeRow(actor, target)
    // Solo books may be created under an existing accounting entity, so they do
    // not carry `newCompany`. Shared ledgers keep the original restriction that
    // only the primary new-company book can own the month-close project.
    if (roleIn(row, actor) !== 'owner' || (row.book.workflowMode !== 'solo' && !row.newCompany)) throw forbidden()
    const assistant = uuid.parse(xpertId)
    const hadExistingProject = !!row.book.monthCloseProjectId
    const selectedProjectId = target.projectId
    if (selectedProjectId && row.revision !== target.expectedRevision) throw new ConflictException('STALE_BOOK')
    if (selectedProjectId && selectedProjectId !== row.book.monthCloseProjectId) {
      const candidate = { actor, projectId: selectedProjectId }
      const prior = (await this.projects.listReadable({ actor, projectIds: [selectedProjectId] }))[0]
      validateAccess(candidate, prior)
      const access = validateAccess(candidate, await this.projects.assertManage({ ...candidate, includeApplicationBindings: true }))
      if (!access.applicationBindings || !prior.assistantIds?.includes(assistant)) throw forbidden()
      // Refuse an unconfigured or collaborative pipeline here. The user can fix
      // the project in its setup UI before trying the bind again.
      if (isSoloBook(row.book)) await this.ensureSoloBinding(candidate, assistant)
      else await this.binding(candidate, false)
      await this.store.saveClose(row, (b) => {
        b.monthCloseProjectId = selectedProjectId
      })
      return { projectId: selectedProjectId }
    }
    // The ledger page's explicit "create or bind" action is also the upgrade
    // path for a Solo close project whose saved definition is immutable. Keep
    // the old project and its audit trail intact, then create a new project
    // with the current Solo template and move only the ledger's active link.
    // The host project id is supplied by the View runtime and is checked by
    // the platform provisioning boundary before a replacement is created.
    if (isSoloBook(row.book) && !selectedProjectId && hostProjectId === row.book.monthCloseProjectId && hadExistingProject) {
      if (row.revision !== target.expectedRevision) throw new ConflictException('STALE_BOOK')
      const replacement = randomUUID()
      await this.store.saveClose(row, (b) => {
        b.monthCloseProjectId = replacement
      })
      row = await this.store.closeRow(actor, target)
      const c = { actor, projectId: replacement }
      const result = await this.runtime.require(ProjectProvisioningRuntimeCapability).ensure({
        projectId: replacement,
        replaceHostProjectId: hostProjectId,
        xpertId: assistant,
        projectType,
        status: 'active',
        name: (row.book.company + ' · ' + row.book.name + ' · 月结').slice(0, 120)
      })
      if (result.projectId !== replacement || !result.xpertIds.includes(assistant)) throw forbidden()
      const access = validateAccess(c, await this.projects.assertManage({ ...c, includeApplicationBindings: true }))
      if (!access.applicationBindings) throw invalid()
      await this.ensureSoloBinding(c, assistant)
      return { projectId: replacement }
    }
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
    let projectId = uuid.parse(row.book.monthCloseProjectId)
    let c = { actor, projectId }
    let prior: ProjectHumanAccess | undefined = (await this.projects.listReadable({ actor, projectIds: [projectId] }))[0]
    if (!prior && hadExistingProject && !target.projectId) {
      if (row.revision !== target.expectedRevision) throw new ConflictException('STALE_BOOK')
      const replacement = randomUUID()
      await this.store.saveClose(row, (b) => {
        b.monthCloseProjectId = replacement
      })
      row = await this.store.closeRow(actor, target)
      projectId = replacement
      c = { actor, projectId }
      prior = undefined
    }
    if (prior) {
      validateAccess(c, prior)
      const access = validateAccess(c, await this.projects.assertManage({ ...c, includeApplicationBindings: true }))
      // A project created before the Finance application installation was
      // resolved can still be readable and retain the Assistant member, but
      // it cannot expose Finance pipeline appointments. Treat that project as
      // an orphan and provision a fresh one instead of trying to configure
      // against an incomplete application boundary.
      if (!access.applicationBindings) {
        if (!isSoloBook(row.book) || row.revision !== target.expectedRevision) throw forbidden()
        const replacement = randomUUID()
        await this.store.saveClose(row, (b) => {
          b.monthCloseProjectId = replacement
        })
        row = await this.store.closeRow(actor, target)
        projectId = replacement
        c = { actor, projectId }
        const result = await this.runtime.require(ProjectProvisioningRuntimeCapability).ensure({
          projectId,
          ...(hostProjectId && hostProjectId !== projectId ? { replaceHostProjectId: hostProjectId } : {}),
          xpertId: assistant,
          projectType,
          status: 'active',
          name: (row.book.company + ' · ' + row.book.name + ' · 月结').slice(0, 120)
        })
        if (result.projectId !== projectId || !result.xpertIds.includes(assistant)) throw forbidden()
        const replacementAccess = validateAccess(
          c,
          await this.projects.assertManage({ ...c, includeApplicationBindings: true })
        )
        if (!replacementAccess.applicationBindings) throw invalid()
        if (isSoloBook(row.book)) await this.ensureSoloBinding(c, assistant)
        return { projectId }
      }
      if (!prior.assistantIds?.includes(assistant)) throw forbidden()
      if (isSoloBook(row.book)) await this.ensureSoloBinding(c, assistant)
      return { projectId }
    }
    const result = await this.runtime.require(ProjectProvisioningRuntimeCapability).ensure({
      projectId,
      ...(hostProjectId && hostProjectId !== projectId ? { replaceHostProjectId: hostProjectId } : {}),
      xpertId: assistant,
      projectType,
      status: 'active',
      name: (row.book.company + ' · ' + row.book.name + ' · 月结').slice(0, 120)
    })
    if (result.projectId !== projectId || !result.xpertIds.includes(assistant)) throw forbidden()
    const access = validateAccess(c, await this.projects.assertManage({ ...c, includeApplicationBindings: true }))
    if (!access.applicationBindings) throw invalid()
    if (isSoloBook(row.book)) await this.ensureSoloBinding(c, assistant)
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

  /** Resolve an existing binding from the authorized ledger, never from a model-supplied project. */
  async directorLedger(
    actor: FinanceScope,
    key: Pick<Target, 'bookId' | 'entityId'>,
    chosen: { xpertId: string; appointmentId: string },
    explicitProject?: string,
    forStart = false
  ) {
    const row = await this.store.closeRow(actor, key)
    permits(row, actor)
    const projectId = row.book.monthCloseProjectId
    if (explicitProject && projectId !== explicitProject) throw forbidden()
    if (!projectId) return row
    const c = { actor, projectId }
    const access = validateAccess(c, await this.projects.assertManage({ ...c, includeApplicationBindings: forStart }))
    if (!access.canManage || access.role === 'assistant' || (forStart && !access.applicationBindings)) throw forbidden()
    const solo = isSoloBook(row.book)
    const saved = await this.binding(c, solo)
    const director = selection(saved, solo ? soloAssistantSlot : 'director_slot', solo)
    if (director.xpertId !== chosen.xpertId || director.appointmentId !== chosen.appointmentId) throw forbidden()
    const expectedSlots = slotsForBook(row.book)
    const participants = forStart
      ? Object.keys(expectedSlots).map((slot) => selection(saved, slot, solo))
      : [director]
    // A personal book has one all-in-one Assistant slot. Collaborative books
    // still require four distinct appointments so the independent duties remain separated.
    if (!isSoloBook(row.book) && new Set(participants.map((p) => p.xpertId)).size !== participants.length)
      throw invalid()
    for (const member of participants)
      validateAccess(c, await this.projects.assertAssistant({ ...c, assistantId: member.xpertId }))
    return row
  }

  private async binding(c: ProjectPipelineContext, solo = false) {
    const expectedTemplateRef = solo ? soloTemplateRef : templateRef
    let after: string | undefined
    do {
      const page = await this.catalog.bindings(c, { after, limit: 100, protocol: 3 })
      const saved = page.items.find((x) => x.configuration.binding.templateRef === expectedTemplateRef)
      if (saved) return saved
      after = page.next ?? undefined
    } while (after)
    throw invalid()
  }

  /** Configure the Finance-declared Solo template after provisioning a project. */
  private async ensureSoloBinding(c: ProjectPipelineContext, assistantId: string) {
    let after: string | undefined
    do {
      const page = await this.catalog.bindings(c, { after, limit: 100, protocol: 3 })
      for (const item of page.items) {
        if (
          item.configuration.binding.templateRef !== soloTemplateRef ||
          digest(item.configuration.template) !== digest(soloConfiguration.template)
        )
          continue
        try {
          const configured = Object.keys(soloSlots).every((slot) => {
            const selected = selection(item, slot, true)
            return selected.xpertId === assistantId
          })
          if (configured) return
        } catch {
          // The template may exist with stale or incomplete executor bindings.
          // Reconfigure it below instead of allowing a later start to fail with
          // CHECK_FINANCE_MONTH_CLOSE_CONFIGURATION.
        }
      }
      after = page.next ?? undefined
    } while (after)
    const catalog = await this.catalog.list(c, { protocol: 3 })
    const item = catalog.items.find(
      (candidate) =>
        candidate.contributionKey === 'finance' &&
        candidate.configuration.binding.templateRef === soloTemplateRef &&
        !!candidate.form
    )
    const appointment = item?.assistants.find((candidate) => candidate.id === assistantId && candidate.roleKey === 'solo')
    if (!item || !item.form || !appointment) throw invalid()
    const appointmentIds = Object.fromEntries(Object.keys(soloSlots).map((slot) => [slot, appointment.appointmentId]))
    const parameters = Object.fromEntries(
      item.form.parameters.map((field) => [field.key, item.configuration.binding.parameters?.[field.key] ?? null])
    )
    await this.catalog.configure(c, {
      requestId: randomUUID(),
      contributionKey: item.contributionKey,
      templateRef: soloTemplateRef,
      appointmentIds,
      parameters
    })
    await this.binding(c, true)
  }

  async followUpSelection(c: ProjectPipelineContext, role: 'reviewer' | 'director' | 'accountant') {
    const book = await this.projectBook(scope(c), c.projectId)
    const solo = isSoloBook(book)
    return selection(
      await this.binding(c, solo),
      solo
        ? soloAssistantSlot
        : role === 'reviewer'
          ? 'check_slot'
          : role === 'director'
            ? 'director_slot'
            : 'accounting_slot',
      solo
    )
  }

  async followUpScope(actor: FinanceScope, target: Target) {
    const row = await this.store.closeRow(actor, target)
    permits(row, actor)
    const c = { actor, projectId: uuid.parse(row.book.monthCloseProjectId) }
    validateAccess(c, await this.projects.assertManage(c))
    const p = period(row.book, target.periodId)
    if (!p.monthClose) throw invalid()
    const graph = await this.graph(c, objectKey(target))
    if (!graph || graph.historical) throw invalid()
    return { c, row, p, graph }
  }

  private async checkBeforeRecheck(c: ProjectPipelineContext, row: FinanceLedgerEntity, target: Target) {
    const p = period(row.book, target.periodId)
    if (!p.monthClose?.work.some((w) => w.node === 'check_journals' && w.accepted)) return
    const previous = await this.graph(c, objectKey(target))
    if (previous?.round.state !== 'awaiting_new_subject') return
    if (previous.attentions.some((a) => a.kind === 'unknown' && a.state === 'open'))
      throw new ConflictException('INSPECT_PREVIOUS_RECEIPT_FIRST')
    if (
      previous.nodes.some((n) => n.projection.nodeKey === 'ready' && n.projection.state.applicability === 'selected') &&
      check(row.book, p).errors.length
    )
      throw new ConflictException('RECTIFICATION_REQUIRED')
  }
  async graph(c: ProjectPipelineContext, key: string) {
    const book = await this.projectBook(scope(c), c.projectId)
    let after: string | undefined
    const sourceKey = JSON.stringify([templateForBook(book).key, subjectRef, key])
    let instanceId: string | undefined
    do {
      const page = await this.pipelines.list(c, { after, limit: 100 })
      for (const item of page.items) {
        if (item.authority !== 'platform' || item.sourceKey !== sourceKey) continue
        if (instanceId) throw invalid()
        instanceId = item.id
      }
      after = page.next ?? undefined
    } while (after)
    if (!instanceId) return
    const graph = await this.pipelines.graph(c, instanceId)
    if (graph.instance.id !== instanceId) throw invalid()
    return graph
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
    const solo = isSoloBook(row.book)
    const saved = await this.binding(c, solo)
    const director = selection(saved, solo ? soloAssistantSlot : 'director_slot', solo)
    if (director.xpertId !== xpertId || (appointmentId && director.appointmentId !== appointmentId)) throw forbidden()
    const expectedSlots = slotsForBook(row.book)
    const participants = Object.keys(expectedSlots).map((slot) => selection(saved, slot, solo))
    if (!isSoloBook(row.book) && new Set(participants.map((p) => p.xpertId)).size !== 4) throw invalid()
    for (const member of participants)
      validateAccess(c, await this.projects.assertAssistant({ ...c, assistantId: member.xpertId }))
    const p = period(row.book, target.periodId)
    closeState(row.book, p)
    const previous = await this.graph(c, objectKey(target))
    // A signed-period supplement belongs only to its existing run. Neither registration
    // nor platform verification permits a fresh dispatch of the Assistant.
    const registered = p.monthClose?.work.find((w) => w.node === 'brief' && w.manualBrief)
    if (registered) {
      if (
        !previous ||
        previous.instance.id !== registered.instanceId ||
        previous.runId !== registered.runId ||
        previous.roundId !== registered.roundId
      )
        throw new ConflictException('BRIEF_RECOVERY_CONFLICT')
      return { projectId, instanceId: previous.instance.id, roundId: previous.roundId }
    }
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
        await this.checkBeforeRecheck(c, row, target)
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
    const solo = isSoloBook(row.book)
    const saved = await this.catalog.binding(c, target.bindingId, { protocol: 3 })
    const expectedSlots = slotsForBook(row.book)
    for (const slot of Object.keys(expectedSlots)) selection(saved, slot, solo)
    if (!solo && new Set(Object.keys(expectedSlots).map((slot) => selection(saved, slot).xpertId)).size !== 4)
      throw invalid()
    if (!p.monthClose || monthCloseStatus(p).delivered || p.monthClose.work.some((w) => w.manualBrief))
      throw new BadRequestException('USE_FINANCE_MONTH_CLOSE_START')
    closeState(row.book, p)
    await this.checkBeforeRecheck(c, row, target)
    return subject(row.book, p)
  }
  async current(c: ProjectPipelineContext, v: ProjectPipelineSubjectVersion) {
    const { row, p } = await this.visible(c, parseKey(v.objectKey))
    return !!p.monthClose && digest(v) === digest(subject(row.book, p))
  }
  async entry(c: ProjectPipelineContext, key: string, host?: string, node?: { executorXpertId?: string }) {
    const target = parseKey(key)
    const { row, p } = await this.visible(c, target)
    const solo = isSoloBook(row.book)
    const role = roleIn(row, scope(c))
    const preferred = role === 'review' || role === 'post' ? 'reviewer' : role === 'prepare' ? 'accountant' : 'director'
    const latest = p.monthClose?.work
      .slice()
      .reverse()
      .find((w) => {
        const slot = nodeSpec(w.node, solo).executorSlot
        return !!w.executor && !!slot && (solo ? slot === soloAssistantSlot : slots[slot] === preferred)
      })
    // Human gates have no Assistant executor. Prefer a trusted host or this period's actual
    // execution, so reviewers need no permission to read the Project's full configuration.
    const xpertId =
      node?.executorXpertId ??
      host ??
      latest?.executor?.xpertId ??
      selection(
        await this.binding(c, solo),
        solo ? soloAssistantSlot : 'director_slot',
        solo
      ).xpertId
    validateAccess(c, await this.projects.assertAssistant({ ...c, assistantId: xpertId }))
    return { xpertId, viewKey: 'finance__finance-workbench', parameters: { ...target } }
  }
  async selected(c: ProjectPipelineOperationContext, slot: string) {
    const input = launchInput.parse(c.context)
    const saved = await this.catalog.binding(c, input.bindingId, { protocol: 3 })
    const row = await this.store.closeRow(scope(c), input)
    return selection(saved, slot, isSoloBook(row.book))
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
    const subjectVersion = (c as Partial<ProjectPipelineOperationContext>).subjects?.[0]
    const expectedTemplate = subjectVersion
      ? templateForBook((await this.visible(c, parseKey(subjectVersion.objectKey))).row.book)
      : configuration.template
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
      digest(graph.definition) !== digest(expectedTemplate) ||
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
