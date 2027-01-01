import { resolvePageQuote, type QuoteResult } from './quote.js'
import { FinanceInsights } from './platform/insights.js'
import { insightToolName } from './insight-model.js'
import { monthCloseProviders, monthCloseToolName, MonthCloseService, monthCloseTool } from './month-close/index.js'
import { viewAccess, projectBook, enforceAction } from './job-access.js'
import { SecretTokenBindingType, UserType } from '@xpert-ai/contracts'
import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import { memberCode } from './platform/collaboration.js'
import { VoucherPreview, VoucherPreviews, VoucherPreviewActions } from './platform/voucher-preview.js'
import { prepareVoucherName, selectLedgerName } from './ledger-interaction.js'
import { selectLedgerTool } from './select-ledger-tool.js'
import { withLedgerHistory } from './ledger-history.js'
import { activeSelection, selectionForTurn, hasPrivateQuestion, privateLedgerTurn } from './turn-selection.js'
import { LedgerChoice, LedgerPicker, LedgerPickerActions } from './platform/ledger-picker.js'
import { FinanceCardActions } from './platform/card-handler.js'
import { FinanceEvidence } from './platform/evidence.js'
import type { ReadingContext } from './platform/evidence.js'
import { activityEntities } from './platform/activity.entity.js'
import { FollowUpEntity } from './follow-up/entity.js'
import { FollowUpProjection, FollowUpWorker } from './follow-up/provider.js'
import { FollowUpWake } from './follow-up/wake.js'
import { FollowUps } from './follow-up/service.js'
import { FollowUpAssistant } from './follow-up/assistant.js'
import { FinanceEvents } from './platform/events.js'
import { TypeOrmModule } from '@nestjs/typeorm'
import { Inject, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import type {
  TAgentMiddlewareMeta,
  XpertResolvedAppRole,
  XpertRemoteComponentEntry,
  XpertRemoteComponentViewSchema,
  XpertResolvedViewHostContext,
  XpertViewActionResult,
  XpertViewActionRequest,
  XpertViewQuery,
  XpertViewDataResult
} from '@xpert-ai/contracts'
import {
  AgentMiddlewareStrategy,
  AppRoleRuntimeCapability,
  RequestContext,
  type AgentMiddleware,
  type IAgentMiddlewareStrategy,
  type IXpertViewExtensionProvider,
  ViewExtensionProvider,
  XpertServerPlugin
} from '@xpert-ai/plugin-sdk'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { roles, type FinanceRole } from './roles.js'
import { bindings, roleKeys } from './capabilities.js'
import { calculators } from './calculators.js'
import type { CloseProjectOption, CurrentProject, PlatformSession } from './session.js'
import { FinanceLedgerEntity, FinanceStore, type FinanceScope, type FinanceResult } from './platform/index.js'
import { ledgerReference, ledgerTool, ledgerToolName } from './ledger-tools.js'
import { ENTRY, FEATURE, ICON, PROVIDER, VIEW, workbenchManifests } from './workbench.js'
import { isSoloBook } from '../domain/types.js'
import { FinanceErpTools } from './erp-tools.js'
import { FinanceErpRegistry } from './erp-registry.js'
import { FinanceSopHandoffProvider } from './sop-handoff-provider.js'

type Access = Pick<FinanceStore, 'list' | 'act' | 'inspect'>
type Identity = Pick<XpertResolvedViewHostContext, 'tenantId' | 'organizationId' | 'userId'>
function scopeOf(context: Identity): FinanceScope {
  const { tenantId, organizationId, userId } = context
  if (!tenantId || !organizationId || !userId) throw new ForbiddenException()
  return { tenantId, organizationId, userId }
}

// AppRoleRuntimeCapability projects this provider's tools only. View grants belong to the View host.
// FinanceStore checks the authenticated human's current duty again at the point of writing.
export function mayPrepareVoucher(live: XpertResolvedAppRole | null, appointmentId: string) {
  const provider = live?.roleKey === 'solo' ? bindings.solo.provider : bindings.accountant.provider
  return !!(
    live?.appointmentId === appointmentId &&
    (live.roleKey === 'accountant' || live.roleKey === 'solo') &&
    live.access.tools.some(
      (t) =>
        t.provider === provider &&
        t.toolName === ledgerToolName('accountant') &&
        t.operations.includes('books')
    ) &&
    live.access.tools.some(
      (t) =>
        t.provider === provider &&
        t.toolName === prepareVoucherName &&
        t.operations.includes('call')
    )
  )
}

/** Calculations and queries are read-only. The accountant can also request a human-confirmed draft. */
type FinanceWorkRole = Exclude<FinanceRole, 'solo'>
const roleMatches = (actual: string, expected: FinanceWorkRole) => actual === expected || actual === 'solo'

abstract class FinanceCalculation implements IAgentMiddlewareStrategy<Record<string, never>> {
  readonly meta: TAgentMiddlewareMeta
  constructor(
    private readonly role: FinanceWorkRole,
    private readonly store: Pick<FinanceStore, 'list'>,
    private readonly evidence?: FinanceEvidence,
    protected readonly close?: MonthCloseService,
    private readonly picker?: LedgerPicker,
    private readonly insights?: FinanceInsights,
    private readonly previews?: VoucherPreviews
  ) {
    const binding = bindings[role]
    this.meta = {
      name: binding.provider,
      label: { zh_Hans: roles[role].title, en_US: binding.label },
      description: {
        zh_Hans: roles[role].responsibility,
        en_US: binding.label + ' and scoped read-only ledger queries.'
      },
      icon: ICON,
      features: [FEATURE, binding.feature, 'project.tasks'],
      configSchema: { type: 'object', properties: {}, required: [] }
    }
  }

  getToolNames() {
    return [
      bindings[this.role].tool,
      ledgerToolName(this.role),
      selectLedgerName,
      monthCloseToolName(this.role),
      // Solo uses the director middleware as its close executor while keeping
      // a separate tool identity for the single-user month-close flow.
      ...(this.role === 'director' ? [monthCloseToolName('solo')] : []),
      insightToolName(this.role),
      ...(this.role === 'accountant' ? [prepareVoucherName] : [])
    ]
  }
  async createMiddleware(
    _options: Record<string, never>,
    context: ReadingContext & Partial<Pick<IAgentMiddlewareContext, 'threadId' | 'runtime' | 'callerType' | 'tools'>>
  ): Promise<AgentMiddleware> {
    const roles = context.runtime?.capabilities?.get(AppRoleRuntimeCapability)
    const current = await roles?.resolve('finance')
    if (!roles || !current || !roleMatches(current.roleKey, this.role))
      return { name: this.meta.name, tools: [] }

    // The host admits the requested operation. Opening a picker from another
    // operation also requires permission to enumerate books in the same term.
    const canSelect = async () => {
      const live = await roles.resolve('finance')
      return (
        live?.appointmentId === current.appointmentId &&
        roleMatches(live.roleKey, this.role) &&
        live.access.tools.some((t) => t.toolName === selectLedgerName && t.operations.includes('call')) &&
        live.access.tools.some((t) => t.toolName === ledgerToolName(this.role) && t.operations.includes('books'))
      )
    }
    const authorize = () => {
      const scope = scopeOf(context)
      // Recheck the live invocation to prevent sharing another user's compiled scope.
      if (
        RequestContext.currentTenantId() !== scope.tenantId ||
        RequestContext.currentUserId() !== scope.userId ||
        RequestContext.getOrganizationId() !== scope.organizationId
      )
        throw new ForbiddenException()
      return scope
    }
    const { role, close } = this
    const soloMode = current.roleKey === 'solo'
    const effectiveRole: FinanceRole = soloMode ? 'solo' : role
    const ownsCloseTool = !soloMode || role === 'director'
    const providerFor = (roleKey: string) => (roleKey === 'solo' ? bindings.solo.provider : this.meta.name)
    const currentProvider = providerFor(current.roleKey)
    const operations = (name: string) =>
      current.access.tools.find((t) => t.provider === currentProvider && t.toolName === name)?.operations ?? []
    const monthOps = operations(monthCloseToolName(effectiveRole))
    const allowTask = monthOps.includes('read') && monthOps.includes('submit')
    const invocation = { ...scopeOf(context), appointmentId: current.appointmentId }
    const liveIdentity = async (name: string, op: string) => {
      const live = await roles.resolve('finance')
      if (
        !live ||
        !roleMatches(live.roleKey, role) ||
        live.appointmentId !== current.appointmentId ||
        !live.access.tools.some(
          (t) => t.provider === providerFor(live.roleKey) && t.toolName === name && t.operations.includes(op)
        )
      )
        throw new ForbiddenException('WRONG_FINANCE_EXECUTOR')
      return { ...authorize(), appointmentId: live.appointmentId }
    }
    const monthIdentity = (op: string) => liveIdentity(monthCloseToolName(effectiveRole), op)
    if (close && (await close.isFollowUp(context))) {
      return {
        name: this.meta.name,
        tools:
          allowTask && ownsCloseTool
            ? [monthCloseTool(effectiveRole, close, context, monthIdentity, 'followUp')]
            : []
      }
    }
    const managed = !!(close && context.projectId && (await close.isManaged(context, effectiveRole, invocation)))
    // Group delivery injects this tool before building plugin middleware. Its
    // presence can only narrow the scope. Check the turn again at invocation.
    const privateChat = !!(
      context.conversationId &&
      !context.tools?.has('send_group_message') &&
      !context.eventReceiptId &&
      (!context.callerType || context.callerType === 'xpert') &&
      !managed
    )
    const startAllowed = !!(
      close &&
      privateChat &&
      (effectiveRole === 'director' || effectiveRole === 'solo') &&
      monthOps.includes('start') &&
      context.projectId &&
      (await close.canStart(context, invocation))
    )
    const queryOps = operations(ledgerToolName(role))
    const statusIdentity = () => liveIdentity(ledgerToolName(role), 'close_status')
    const canReadStatus =
      privateChat && role === 'director' && !!context.executionId && queryOps.includes('close_status')
    const readBooks = async () => {
      const actor = authorize()
      if (!context.eventReceiptId) {
        const books = await this.store.list(actor)
        return current.roleKey === 'solo' ? books.filter(isSoloBook) : books
      }
      const trigger = await this.evidence?.trigger(actor, context, this.role)
      if (!trigger) return []
      return (await this.store.list(actor)).filter(
        (b) => b.id === trigger.bookId && (current.roleKey !== 'solo' || isSoloBook(b))
      )
    }
    // Solo delegates share one appointment and one ledger scope. Binding the
    // picker to the delegate's legacy role would make the card belong to (for
    // example) the analyst while the next accountant query cannot consume it.
    // Keep the collaborative roles isolated, but use the Solo role as the
    // shared picker identity when the host resolved the all-in-one assistant.
    const pickerRole: FinanceRole = current.roleKey === 'solo' ? 'solo' : this.role
    const picker =
      this.picker && !context.eventReceiptId && context.runtime && context.threadId && context.executionId
        ? this.picker.bindTurn({ ...context, runtime: context.runtime }, current.appointmentId, pickerRole)
        : undefined
    const applicable = queryOps.filter((op) => op !== 'close_status' || (canReadStatus && close))
    const query = applicable.length
      ? ledgerTool(
          this.role,
          readBooks,
          this.evidence ? { store: this.evidence, context, authorize } : undefined,
          canSelect,
          picker,
          {
            operations: applicable,
            closeStatus:
              canReadStatus && close
                ? async (target) => {
                    if (!privateLedgerTurn.getStore())
                      return {
                        ok: false,
                        executed: false,
                        code: 'PRIVATE_TURN_REQUIRED',
                        message: '月结管理进度仅供本人在授权私聊中查询。'
                      }
                    return close.status(context, await statusIdentity(), target, statusIdentity)
                  }
                : undefined
          }
        )
      : undefined
    return {
      name: this.meta.name,
      tools: [
        ...(operations(bindings[role].tool).includes('call') ? [calculators[this.role]()] : []),
        ...(query ? [query] : []),
        ...(picker &&
        privateChat &&
        (!soloMode || role === 'director') &&
        operations(selectLedgerName).includes('call') &&
        applicable.includes('books')
          ? [selectLedgerTool(role, readBooks, canSelect, picker)]
          : []),
        ...(this.previews &&
        operations(prepareVoucherName).includes('call') &&
        picker &&
        privateChat &&
        role === 'accountant' &&
        context.runtime
          ? [
              this.previews.tool({ ...context, runtime: context.runtime }, current.appointmentId, picker, async () => {
                authorize()
                const live = await roles.resolve('finance')
                return mayPrepareVoucher(live, current.appointmentId)
              })
            ]
          : []),
        ...(this.insights && operations(insightToolName(role)).includes('call')
          ? [
              this.insights.tool(role, context, async () => {
                const live = await roles.resolve('finance')
                if (
                  live?.appointmentId !== current.appointmentId ||
                  !roleMatches(live?.roleKey ?? '', role) ||
                  !live.access.tools.some((t) => t.toolName === insightToolName(role) && t.operations.includes('call'))
                )
                  throw new ForbiddenException()
                return { scope: authorize(), appointment: current.appointmentId }
              })
            ]
          : []),
        ...(close && managed && allowTask && ownsCloseTool
          ? [monthCloseTool(effectiveRole, close, context, monthIdentity, 'task')]
          : []),
        ...(close && startAllowed
          ? [
              monthCloseTool(
                effectiveRole,
                close,
                context,
                async (op) => {
                  if (!privateLedgerTurn.getStore()) throw new ForbiddenException('PRIVATE_TURN_REQUIRED')
                  return monthIdentity(op)
                },
                'start'
              )
            ]
          : [])
      ],
      wrapModelCall(request, handler) {
        if (!privateChat) return handler(request)
        const messages = withLedgerHistory(request.messages, role)
        return handler(messages ? { ...request, messages } : request)
      },
      wrapToolCall(request, handler) {
        if (
          request.toolCall.name !== query?.name &&
          request.toolCall.name !== selectLedgerName &&
          request.toolCall.name !== prepareVoucherName &&
          !(startAllowed && request.toolCall.name === monthCloseToolName(effectiveRole))
        )
          return handler(request)
        return privateLedgerTurn.run(privateChat && hasPrivateQuestion(request.state.messages), () =>
          activeSelection.run(selectionForTurn(request.state.messages), () => handler(request))
        )
      }
    }
  }
}

@Injectable()
@AgentMiddlewareStrategy(bindings.director.provider)
export class FinanceTreasuryMiddleware extends FinanceCalculation {
  constructor(
    @Inject(FinanceStore) store: Pick<FinanceStore, 'list'>,
    @Inject(FinanceEvidence) evidence?: FinanceEvidence,
    @Inject(MonthCloseService) close?: MonthCloseService,
    @Inject(LedgerPicker) picker?: LedgerPicker,
    @Inject(FinanceInsights) insights?: FinanceInsights
  ) {
    super('director', store, evidence, close, picker, insights)
  }
}

@Injectable()
@AgentMiddlewareStrategy(bindings.accountant.provider)
export class FinanceLedgerMiddleware extends FinanceCalculation {
  constructor(
    @Inject(FinanceStore) store: Pick<FinanceStore, 'list'>,
    @Inject(FinanceEvidence) evidence?: FinanceEvidence,
    @Inject(MonthCloseService) close?: MonthCloseService,
    @Inject(LedgerPicker) picker?: LedgerPicker,
    @Inject(FinanceInsights) insights?: FinanceInsights,
    @Inject(VoucherPreviews) previews?: VoucherPreviews
  ) {
    super('accountant', store, evidence, close, picker, insights, previews)
  }
}

@Injectable()
@AgentMiddlewareStrategy(bindings.reviewer.provider)
export class FinanceReviewMiddleware extends FinanceCalculation {
  constructor(
    @Inject(FinanceStore) store: Pick<FinanceStore, 'list'>,
    @Inject(FinanceEvidence) evidence?: FinanceEvidence,
    @Inject(MonthCloseService) close?: MonthCloseService,
    @Inject(LedgerPicker) picker?: LedgerPicker,
    @Inject(FinanceInsights) insights?: FinanceInsights
  ) {
    super('reviewer', store, evidence, close, picker, insights)
  }
}

@Injectable()
@AgentMiddlewareStrategy(bindings.analyst.provider)
export class FinanceMarginMiddleware extends FinanceCalculation {
  constructor(
    @Inject(FinanceStore) store: Pick<FinanceStore, 'list'>,
    @Inject(FinanceEvidence) evidence?: FinanceEvidence,
    @Inject(MonthCloseService) close?: MonthCloseService,
    @Inject(LedgerPicker) picker?: LedgerPicker,
    @Inject(FinanceInsights) insights?: FinanceInsights
  ) {
    super('analyst', store, evidence, close, picker, insights)
  }
}

/**
 * Solo exposes the four finance capabilities through one Assistant-owned
 * middleware. The underlying strategies remain the source of the existing
 * business tools and authorization checks, while this composite keeps the
 * runtime provider and the application role bound to the Solo Assistant.
 */
@Injectable()
@AgentMiddlewareStrategy(bindings.solo.provider)
export class FinanceSoloMiddleware implements IAgentMiddlewareStrategy<Record<string, never>> {
  readonly meta: TAgentMiddlewareMeta = {
    name: bindings.solo.provider,
    label: { zh_Hans: roles.solo.title, en_US: bindings.solo.label },
    description: {
      zh_Hans: roles.solo.responsibility,
      en_US: bindings.solo.label + ' with ledger, voucher, close and reporting tools.'
    },
    icon: ICON,
    features: [FEATURE, 'project.tasks', ...roleKeys.map((role) => bindings[role].feature), bindings.solo.feature],
    configSchema: { type: 'object', properties: {}, required: [] }
  }

  private readonly delegates: readonly FinanceCalculation[]

  constructor(
    director: FinanceTreasuryMiddleware,
    accountant: FinanceLedgerMiddleware,
    reviewer: FinanceReviewMiddleware,
    analyst: FinanceMarginMiddleware
  ) {
    this.delegates = [director, accountant, reviewer, analyst]
  }

  getToolNames() {
    return [...new Set(this.delegates.flatMap((delegate) => delegate.getToolNames()))]
  }

  async createMiddleware(options: Record<string, never>, context: IAgentMiddlewareContext): Promise<AgentMiddleware> {
    const delegates = await Promise.all(this.delegates.map((delegate) => delegate.createMiddleware(options, context)))
    const owners = new Map<string, AgentMiddleware>()
    const tools = [] as NonNullable<AgentMiddleware['tools']>
    for (const delegate of delegates) {
      for (const tool of delegate.tools ?? []) {
        if (owners.has(tool.name)) continue
        owners.set(tool.name, delegate)
        tools.push(tool)
      }
    }

    return {
      name: this.meta.name,
      tools,
      wrapModelCall: async (request, handler) => {
        let invoke = handler
        for (const delegate of delegates) {
          if (!delegate.wrapModelCall) continue
          const next = invoke
          const wrap = delegate.wrapModelCall
          invoke = (nextRequest) => wrap(nextRequest, next)
        }
        return invoke(request)
      },
      wrapToolCall: (request, handler) => {
        const owner = owners.get(request.toolCall.name)
        return owner?.wrapToolCall ? owner.wrapToolCall(request, handler) : handler(request)
      }
    }
  }
}

export const financeMiddlewares = [
  FinanceTreasuryMiddleware,
  FinanceLedgerMiddleware,
  FinanceReviewMiddleware,
  FinanceMarginMiddleware
]

export const financeToolMiddlewares = [...financeMiddlewares, FinanceSoloMiddleware]

@ViewExtensionProvider(PROVIDER)
export class FinanceViewProvider implements IXpertViewExtensionProvider {
  constructor(
    @Inject(FinanceStore) private readonly store: Access,
    @Inject(FinanceEvents) private readonly events?: FinanceEvents,
    @Inject(FinanceEvidence) private readonly evidence?: FinanceEvidence,
    @Inject(MonthCloseService) private readonly close?: MonthCloseService,
    @Inject(FinanceInsights) private readonly insights?: FinanceInsights,
    @Inject(FollowUps) private readonly followups?: FollowUps
  ) {}
  supports(context: XpertResolvedViewHostContext) {
    return context.hostType === 'agent'
  }

  getViewManifests(context: XpertResolvedViewHostContext, slot: string) {
    // Discovery precedes selection of a concrete View. Xpert filters the
    // declared manifests against each View's effective appointment.
    return workbenchManifests(context.hostType, slot)
  }

  async getViewData(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    query: XpertViewQuery = {}
  ): Promise<XpertViewDataResult<PlatformSession>> {
    const access = this.assertView(context, viewKey)
    const owner = scopeOf(context)
    const page = access.pages.find((p) => p.pageKey === (query.parameters?.pageKey ?? access.home))
    if (!page) throw new ForbiddenException()
    const books = (await this.store.list(owner, true)).filter((book) => access.role !== 'solo' || isSoloBook(book))
    const principal = {
      ...owner,
      assistant: context.hostId,
      role: access.role,
      project: context.runtimeScope?.projectId ?? ''
    }
    let closeProjects: CloseProjectOption[] = []
    let closeProjectAccess: boolean | undefined
    if (this.close && (access.role === 'director' || access.role === 'solo')) {
      try {
        closeProjects = await this.close.readableProjectOptions(owner, context.hostId)
        closeProjectAccess = true
      } catch {
        // Binding diagnostics must not make the accounting View unavailable if
        // the host cannot enumerate Project access for this request.
        closeProjects = []
        closeProjectAccess = false
      }
    }
    const currentProjectId = context.runtimeScope?.projectId ?? null
    const currentProjectOption = currentProjectId
      ? closeProjects.find((project) => project.id === currentProjectId)
      : undefined
    const currentProject: CurrentProject | null =
      (access.role === 'director' || access.role === 'solo') && currentProjectId
      ? {
          id: currentProjectId,
          name: context.runtimeScope?.project?.name?.trim() || currentProjectOption?.name || currentProjectId,
          status: context.runtimeScope?.project?.status ?? null
        }
      : null
    // A card conveys a locator only. Restrict it to this app role's authorized journal projection.
    const requested = query.selectionId
    const located =
      requested && access.role === 'accountant' && page.pageKey === 'journal'
        ? await this.evidence?.locate(owner, principal.project, requested, books, access.role)
        : undefined
    const insights = await this.insights?.list(
      principal,
      books.filter((b) => b.team?.as !== 'viewer').map((b) => b.id)
    )
    const followUps = await this.followups?.cards(owner, books, access.role, page.pageKey, principal.project)
    const bookRefs = Object.fromEntries(books.map((b) => [b.id, ledgerReference(b.entityId, b.id)]))
    return {
      item: {
        mode: 'platform',
        persistence: 'database',
        version: 1,
        assistantRole: access.role,
        ...(requested ? { selection: located?.kind === 'voucher' && located.focus ? located : null } : {}),
        pageKey: page.pageKey,
        homePage: access.home,
        pageKeys: access.pages.map((p) => p.pageKey),
        books: books.map((book) => ({
          ...projectBook(book, access.role, page.pageKey, page),
          ...(followUps?.has(book.id) ? { followUps: followUps.get(book.id) } : {}),
          insights: insights?.get(book.id) ?? []
        })),
        bookRefs,
        currentProject,
        closeProjects,
        closeProjectAccess,
        collaborationCode: memberCode(owner)
      }
    }
  }
  async executeViewAction(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    actionKey: string,
    request: XpertViewActionRequest
  ): Promise<
    XpertViewActionResult<
      | Awaited<ReturnType<MonthCloseService['briefRecovery']>>
      | Awaited<ReturnType<MonthCloseService['supplementBrief']>>
      | Awaited<ReturnType<FinanceStore['inspect']>>
      | FinanceResult
      | QuoteResult
      | { ok: boolean; count: number }
      | { updated: boolean }
      | Awaited<ReturnType<FinanceInsights['read']>>
      | { projectId: string; instanceId?: string; roundId?: string }
      | Awaited<ReturnType<FinanceEvents['subscriptions']>>
      | { sourceBindingRef: string; enabled: boolean }
    >
  > {
    const access = this.assertView(context, viewKey)
    const page = enforceAction(access.pages, actionKey, request)
    if (actionKey === 'briefRecovery' || actionKey === 'supplementBrief') {
      const actor = scopeOf(context)
      const principal = RequestContext.currentApiPrincipal()
      if (
        !this.close ||
        access.role !== 'director' ||
        page !== 'close' ||
        RequestContext.currentUser()?.type !== UserType.USER ||
        RequestContext.currentUserId() !== actor.userId ||
        RequestContext.currentTenantId() !== actor.tenantId ||
        RequestContext.getOrganizationId() !== actor.organizationId ||
        (principal &&
          (principal.principalType !== 'client_secret' ||
            principal.clientSecretBindingType !== SecretTokenBindingType.USER_XPERT ||
            principal.resourceScope?.kind !== 'assistant' ||
            principal.resourceScope.xpertId !== context.hostId))
      ) throw new ForbiddenException('FINANCE_INTERACTIVE_DIRECTOR_REQUIRED')
      const project = context.runtimeScope?.projectId ?? undefined
      const data = actionKey === 'briefRecovery'
        ? await this.close.briefRecovery(actor, context.hostId, request.input, project)
        : await this.close.supplementBrief(actor, context.hostId, request.input, project)
      return { success: true, refresh: false, data }
    }
    if (this.followups && (actionKey === 'claimFollowUp' || actionKey === 'reconcileFollowUps')) {
      const actor = scopeOf(context)
      const data =
        actionKey === 'claimFollowUp'
          ? await this.followups.claim(actor, request.input)
          : await this.followups.reconcile(actor, context.hostId, request.input)
      return { success: true, refresh: false, data }
    }
    if (actionKey === 'quote') {
      const owner = scopeOf(context)
      const data = await resolvePageQuote(access.role, page, request.input, async () =>
        (await this.store.list(owner)).filter((book) => access.role !== 'solo' || isSoloBook(book))
      )
      return { success: true, refresh: false, data }
    }
    if (this.insights && (actionKey === 'insightDecision' || actionKey === 'readInsights')) {
      const actor = {
        ...scopeOf(context),
        assistant: context.hostId,
        role: access.role,
        project: context.runtimeScope?.projectId ?? ''
      }
      return {
        success: true,
        refresh: false,
        data:
          actionKey === 'insightDecision'
            ? await this.insights.decide(actor, request.input)
            : await this.insights.read(actor, request.input)
      }
    }
    if (actionKey === 'bindCloseProject' && this.close)
      return {
        success: true,
        refresh: false,
        data: await this.close.bind(scopeOf(context), context.hostId, request.input)
      }
    if (actionKey === 'startMonthClose' && this.close)
      return {
        success: true,
        refresh: false,
        data: await this.close.start(scopeOf(context), context.hostId, request.input)
      }
    if (actionKey === 'inspectBook') {
      const data = await this.store.inspect(scopeOf(context), request.input)
      if (data.inspection) {
        data.inspection.allowExport = false
        data.inspection.changes = []
      }
      return { success: true, data, refresh: false }
    }
    if (actionKey === 'listSubscriptions' && this.events) {
      const data = await this.events.subscriptions(
        scopeOf(context),
        context.hostId,
        context.runtimeScope?.projectId ?? '',
        request.input
      )
      return { success: true, data, refresh: false }
    }
    if (actionKey === 'prepareSubscription' && this.events) {
      const target = {
        assistant: context.hostId,
        workspace: context.workspaceId ?? '',
        project: context.runtimeScope?.projectId ?? '',
        conversationId: context.runtimeScope?.conversationId ?? undefined
      }
      const data = await this.events.register(scopeOf(context), target, request.input, access.role)
      return { success: true, data, refresh: false }
    }
    if (actionKey !== 'createBook' && actionKey !== 'runCommand') throw new NotFoundException()
    if (access.role === 'solo') {
      if (actionKey === 'createBook' && (request.input as { shared?: boolean }).shared)
        throw new ForbiddenException('FINANCE_SOLO_BOOK_REQUIRED')
      if (actionKey === 'runCommand') {
        const input = request.input as { bookId?: string; entityId?: string }
        const owner = scopeOf(context)
        const target = (await this.store.list(owner)).find(
          (book) => book.id === input.bookId && book.entityId === input.entityId && isSoloBook(book)
        )
        if (!target) throw new ForbiddenException('FINANCE_SOLO_BOOK_REQUIRED')
      }
    }
    const data = await this.store.act(scopeOf(context), actionKey, request.input)
    const receipt = data.ok
      ? {
          ...data,
          book: projectBook(
            data.book,
            access.role,
            page,
            access.pages.find((p) => p.pageKey === page)
          ),
          bookRef: ledgerReference(data.book.entityId, data.book.id)
        }
      : data
    return { success: true, data: receipt, refresh: false }
  }

  async getRemoteComponentEntry(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    component: XpertRemoteComponentViewSchema['component']
  ): Promise<XpertRemoteComponentEntry> {
    this.assertView(context, viewKey)
    if (component.isolation !== 'iframe' || component.entry !== ENTRY) throw new NotFoundException()
    // Pack the SDK-rendered document with React 18. The host can run a different React version.
    const html = await readFile(new URL('../remote-components/finance/frame.html', import.meta.url), 'utf8')
    return { html, contentType: 'text/html; charset=utf-8' }
  }

  private assertView(context: XpertResolvedViewHostContext, viewKey: string) {
    const access = viewAccess(context)
    if (!access || !this.supports(context) || viewKey !== VIEW) throw new NotFoundException()
    return access
  }
}

@XpertServerPlugin({
  imports: [
    TypeOrmModule.forFeature([FinanceLedgerEntity, LedgerChoice, VoucherPreview, FollowUpEntity, ...activityEntities])
  ],
  entities: [FinanceLedgerEntity, LedgerChoice, VoucherPreview, FollowUpEntity, ...activityEntities],
  providers: [
    FinanceStore,
    FinanceInsights,
    FinanceEvidence,
    FinanceCardActions,
    LedgerPicker,
    LedgerPickerActions,
    VoucherPreviews,
    VoucherPreviewActions,
    FinanceEvents,
    FollowUps,
    FollowUpAssistant,
    FollowUpProjection,
    FollowUpWake,
    FollowUpWorker,
    ...monthCloseProviders,
    FinanceErpRegistry,
    ...financeToolMiddlewares,
    FinanceErpTools,
    FinanceSopHandoffProvider,
    FinanceViewProvider
  ]
})
export class FinanceModule {}
