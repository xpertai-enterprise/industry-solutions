import { monthCloseProviders, monthCloseToolName, MonthCloseService, monthCloseTool } from './month-close/index.js'
import { viewAccess, projectBook, enforceAction } from './job-access.js'
import type { IAgentMiddlewareContext } from '@xpert-ai/plugin-sdk'
import { memberCode } from './platform/collaboration.js'
import { VoucherPreview, VoucherPreviews, VoucherPreviewActions } from './platform/voucher-preview.js'
import { prepareVoucherName, selectLedgerName } from './ledger-interaction.js'
import { selectLedgerTool } from './select-ledger-tool.js'
import { withLedgerHistory } from './ledger-history.js'
import { activeSelection, selectionForTurn } from './turn-selection.js'
import { LedgerChoice, LedgerPicker, LedgerPickerActions } from './platform/ledger-picker.js'
import { FinanceCardActions } from './platform/card-handler.js'
import { FinanceEvidence } from './platform/evidence.js'
import type { ReadingContext } from './platform/evidence.js'
import { activityEntities } from './platform/activity.entity.js'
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
import { bindings } from './capabilities.js'
import { calculators } from './calculators.js'
import type { PlatformSession } from './session.js'
import { FinanceLedgerEntity, FinanceStore, type FinanceScope, type FinanceResult } from './platform/index.js'
import { ledgerReference, ledgerTool, ledgerToolName } from './ledger-tools.js'
import { ENTRY, FEATURE, ICON, PROVIDER, VIEW, workbenchManifests } from './workbench.js'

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
  return !!(
    live?.appointmentId === appointmentId &&
    live.roleKey === 'accountant' &&
    live.access.tools.some(
      (t) =>
        t.provider === bindings.accountant.provider &&
        t.toolName === ledgerToolName('accountant') &&
        t.operations.includes('books')
    ) &&
    live.access.tools.some(
      (t) =>
        t.provider === bindings.accountant.provider &&
        t.toolName === prepareVoucherName &&
        t.operations.includes('call')
    )
  )
}

/** Calculations and queries are read-only. The accountant can also request a human-confirmed draft. */
abstract class FinanceCalculation implements IAgentMiddlewareStrategy<Record<string, never>> {
  readonly meta: TAgentMiddlewareMeta
  constructor(
    private readonly role: FinanceRole,
    private readonly store: Pick<FinanceStore, 'list'>,
    private readonly evidence?: FinanceEvidence,
    protected readonly close?: MonthCloseService,
    private readonly picker?: LedgerPicker,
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
      ...(this.role === 'accountant' ? [prepareVoucherName] : [])
    ]
  }
  async createMiddleware(
    _options: Record<string, never>,
    context: ReadingContext & Partial<Pick<IAgentMiddlewareContext, 'threadId' | 'runtime' | 'callerType'>>
  ): Promise<AgentMiddleware> {
    const roles = context.runtime?.capabilities?.get(AppRoleRuntimeCapability)
    const current = await roles?.resolve('finance')
    if (!roles || !current || current.roleKey !== this.role) return { name: this.meta.name, tools: [] }

    // The host admits the requested operation. Opening a picker from another
    // operation also requires permission to enumerate books in the same term.
    const canSelect = async () => {
      const live = await roles.resolve('finance')
      return (
        live?.appointmentId === current.appointmentId &&
        live.roleKey === this.role &&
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
    const readBooks = () => this.store.list(authorize())
    const picker =
      this.picker && context.runtime && context.threadId && context.executionId
        ? this.picker.bindTurn({ ...context, runtime: context.runtime }, current.appointmentId, this.role)
        : undefined
    const query = ledgerTool(
      this.role,
      readBooks,
      this.evidence ? { store: this.evidence, context, authorize } : undefined,
      canSelect,
      picker
    )
    const role = this.role
    const privateChat =
      context.conversationId && !context.eventReceiptId && (!context.callerType || context.callerType === 'xpert')
    return {
      name: this.meta.name,
      tools: [
        calculators[this.role](),
        query,
        ...(picker && privateChat ? [selectLedgerTool(role, readBooks, canSelect, picker)] : []),
        ...(this.previews && picker && privateChat && role === 'accountant' && context.runtime
          ? [
              this.previews.tool({ ...context, runtime: context.runtime }, current.appointmentId, picker, async () => {
                authorize()
                const live = await roles.resolve('finance')
                return mayPrepareVoucher(live, current.appointmentId)
              })
            ]
          : []),
        ...(this.close
          ? [
              monthCloseTool(this.role, this.close, context, async () => ({
                ...authorize(),
                appointmentId: current.appointmentId
              }))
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
          request.toolCall.name !== query.name &&
          request.toolCall.name !== selectLedgerName &&
          request.toolCall.name !== prepareVoucherName
        )
          return handler(request)
        return activeSelection.run(selectionForTurn(request.state.messages), () => handler(request))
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
    @Inject(LedgerPicker) picker?: LedgerPicker
  ) {
    super('director', store, evidence, close, picker)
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
    @Inject(VoucherPreviews) previews?: VoucherPreviews
  ) {
    super('accountant', store, evidence, close, picker, previews)
  }
}

@Injectable()
@AgentMiddlewareStrategy(bindings.reviewer.provider)
export class FinanceReviewMiddleware extends FinanceCalculation {
  constructor(
    @Inject(FinanceStore) store: Pick<FinanceStore, 'list'>,
    @Inject(FinanceEvidence) evidence?: FinanceEvidence,
    @Inject(MonthCloseService) close?: MonthCloseService,
    @Inject(LedgerPicker) picker?: LedgerPicker
  ) {
    super('reviewer', store, evidence, close, picker)
  }
}

@Injectable()
@AgentMiddlewareStrategy(bindings.analyst.provider)
export class FinanceMarginMiddleware extends FinanceCalculation {
  constructor(
    @Inject(FinanceStore) store: Pick<FinanceStore, 'list'>,
    @Inject(FinanceEvidence) evidence?: FinanceEvidence,
    @Inject(MonthCloseService) close?: MonthCloseService,
    @Inject(LedgerPicker) picker?: LedgerPicker
  ) {
    super('analyst', store, evidence, close, picker)
  }
}

export const financeMiddlewares = [
  FinanceTreasuryMiddleware,
  FinanceLedgerMiddleware,
  FinanceReviewMiddleware,
  FinanceMarginMiddleware
]

@ViewExtensionProvider(PROVIDER)
export class FinanceViewProvider implements IXpertViewExtensionProvider {
  constructor(
    @Inject(FinanceStore) private readonly store: Access,
    @Inject(FinanceEvents) private readonly events?: FinanceEvents,
    @Inject(FinanceEvidence) private readonly evidence?: FinanceEvidence,
    @Inject(MonthCloseService) private readonly close?: MonthCloseService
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
    const books = await this.store.list(owner, true)
    const principal = {
      ...owner,
      assistant: context.hostId,
      role: access.role,
      project: context.runtimeScope?.projectId ?? ''
    }
    // A card conveys a locator only. Restrict it to this app role's authorized journal projection.
    const requested = query.selectionId
    const located =
      requested && access.role === 'accountant' && page.pageKey === 'journal'
        ? await this.evidence?.locate(owner, principal.project, requested, books, access.role)
        : undefined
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
        books: books.map((book) => projectBook(book, access.role, page.pageKey)),
        bookRefs,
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
      | Awaited<ReturnType<FinanceStore['inspect']>>
      | FinanceResult
      | { projectId: string; instanceId?: string; roundId?: string }
      | Awaited<ReturnType<FinanceEvents['subscriptions']>>
      | { sourceBindingRef: string; enabled: boolean }
    >
  > {
    const access = this.assertView(context, viewKey)
    const page = enforceAction(access.pages, actionKey, request)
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
      const data = await this.events.register(scopeOf(context), target, request.input)
      return { success: true, data, refresh: false }
    }
    if (actionKey !== 'createBook' && actionKey !== 'runCommand') throw new NotFoundException()
    const data = await this.store.act(scopeOf(context), actionKey, request.input)
    const receipt = data.ok
      ? {
          ...data,
          book: projectBook(data.book, access.role, page),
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
  imports: [TypeOrmModule.forFeature([FinanceLedgerEntity, LedgerChoice, VoucherPreview, ...activityEntities])],
  entities: [FinanceLedgerEntity, LedgerChoice, VoucherPreview, ...activityEntities],
  providers: [
    FinanceStore,
    FinanceEvidence,
    FinanceCardActions,
    LedgerPicker,
    LedgerPickerActions,
    VoucherPreviews,
    VoucherPreviewActions,
    FinanceEvents,
    ...monthCloseProviders,
    ...financeMiddlewares,
    FinanceViewProvider
  ]
})
export class FinanceModule {}
