import { memberCode } from './platform/collaboration.js'
import { activeSelection, selectionForTurn } from './turn-selection.js'
import { FinanceCardActions } from './platform/card-handler.js'
import { ledgerQuote, type QuoteResult } from './quote.js'
import { FinanceEvidence } from './platform/evidence.js'
import type { ReadingContext } from './platform/evidence.js'
import { activityEntities } from './platform/activity.entity.js'
import { FinanceEvents } from './platform/events.js'
import { TypeOrmModule } from '@nestjs/typeorm'
import { Inject, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import type {
  TAgentMiddlewareMeta,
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
  RequestContext,
  type AgentMiddleware,
  type IAgentMiddlewareStrategy,
  type IXpertViewExtensionProvider,
  ViewExtensionProvider,
  XpertServerPlugin
} from '@xpert-ai/plugin-sdk'
import { readFile } from 'node:fs/promises'
import { roles, type FinanceRole } from './roles.js'
import { memberRecord } from './platform/member-record.js'
import { bindings, roleKeys } from './capabilities.js'
import { calculators } from './calculators.js'
import type { PlatformSession } from './session.js'
import { FinanceLedgerEntity, FinanceStore, type FinanceScope, type FinanceResult } from './platform/index.js'
import { ledgerReference, ledgerTool, ledgerToolName } from './ledger-tools.js'
import { ENTRY, FEATURE, ICON, PROVIDER, VIEW, workbenchManifests } from './workbench.js'

type Access = Pick<FinanceStore, 'list' | 'act'>
type Identity = Pick<XpertResolvedViewHostContext, 'tenantId' | 'organizationId' | 'userId'>
function scopeOf(context: Identity): FinanceScope {
  const { tenantId, organizationId, userId } = context
  if (!tenantId || !organizationId || !userId) throw new ForbiddenException()
  return { tenantId, organizationId, userId }
}

/** Calculations and scoped queries are read-only. Only the View exposes exercise commands. */
abstract class FinanceCalculation implements IAgentMiddlewareStrategy<Record<string, never>> {
  readonly meta: TAgentMiddlewareMeta
  constructor(
    private readonly role: FinanceRole,
    private readonly store: Pick<FinanceStore, 'list'>,
    private readonly evidence?: FinanceEvidence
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
      features: [binding.feature],
      configSchema: { type: 'object', properties: {}, required: [] }
    }
  }

  getToolNames() {
    return [bindings[this.role].tool, ledgerToolName(this.role)]
  }
  createMiddleware(_options: Record<string, never>, context: ReadingContext): AgentMiddleware {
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
    const query = ledgerTool(
      this.role,
      () => this.store.list(authorize()),
      this.evidence ? { store: this.evidence, context, authorize } : undefined
    )
    return {
      name: this.meta.name,
      tools: [calculators[this.role](), query],
      wrapToolCall(request, handler) {
        if (request.toolCall.name !== query.name) return handler(request)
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
    @Inject(FinanceEvidence) evidence?: FinanceEvidence
  ) {
    super('director', store, evidence)
  }
}

@Injectable()
@AgentMiddlewareStrategy(bindings.accountant.provider)
export class FinanceLedgerMiddleware extends FinanceCalculation {
  constructor(
    @Inject(FinanceStore) store: Pick<FinanceStore, 'list'>,
    @Inject(FinanceEvidence) evidence?: FinanceEvidence
  ) {
    super('accountant', store, evidence)
  }
}

@Injectable()
@AgentMiddlewareStrategy(bindings.reviewer.provider)
export class FinanceReviewMiddleware extends FinanceCalculation {
  constructor(
    @Inject(FinanceStore) store: Pick<FinanceStore, 'list'>,
    @Inject(FinanceEvidence) evidence?: FinanceEvidence
  ) {
    super('reviewer', store, evidence)
  }
}

@Injectable()
@AgentMiddlewareStrategy(bindings.analyst.provider)
export class FinanceMarginMiddleware extends FinanceCalculation {
  constructor(
    @Inject(FinanceStore) store: Pick<FinanceStore, 'list'>,
    @Inject(FinanceEvidence) evidence?: FinanceEvidence
  ) {
    super('analyst', store, evidence)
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
    @Inject(FinanceEvidence) private readonly evidence?: FinanceEvidence
  ) {}
  supports(context: XpertResolvedViewHostContext) {
    return context.hostType === 'agent'
  }

  getViewManifests(context: XpertResolvedViewHostContext, slot: string) {
    const feature = this.feature(context)
    if (!feature) return []
    const manifests = workbenchManifests(context.hostType, slot)
    if (feature !== FEATURE) {
      for (const m of manifests) {
        m.activation = { requiredFeatures: [feature] }
        m.actions = []
        m.clientCommands = []
        m.workbench = { fixed: true, menu: { enabled: false } }
      }
    }
    return manifests
  }

  async getViewData(
    context: XpertResolvedViewHostContext,
    viewKey: string,
    query: XpertViewQuery = {}
  ): Promise<XpertViewDataResult<PlatformSession>> {
    this.assertView(context, viewKey)
    const owner = scopeOf(context)
    const books = await this.store.list(owner, this.feature(context) === FEATURE)
    const selection =
      query.selectionId && this.evidence
        ? await this.evidence.locate(owner, context.runtimeScope?.projectId ?? '', query.selectionId, books)
        : undefined
    if (this.feature(context) !== FEATURE) {
      return {
        item: {
          mode: 'platform',
          persistence: 'database',
          version: 1,
          books: [],
          member: memberRecord(books, selection)
        }
      }
    }
    const bookRefs = Object.fromEntries(books.map((b) => [b.id, ledgerReference(b.entityId, b.id)]))
    return {
      item: {
        mode: 'platform',
        persistence: 'database',
        version: 1,
        books,
        bookRefs,
        selection,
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
      | FinanceResult
      | QuoteResult
      | Awaited<ReturnType<FinanceEvents['subscriptions']>>
      | { sourceBindingRef: string; enabled: boolean }
    >
  > {
    this.assertView(context, viewKey)
    if (this.feature(context) !== FEATURE) throw new ForbiddenException()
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
    if (actionKey === 'quote') {
      const reference = ledgerQuote(await this.store.list(scopeOf(context)), request.input)
      return { success: true, data: { reference }, refresh: false }
    }
    if (actionKey !== 'createBook' && actionKey !== 'runCommand') throw new NotFoundException()
    const data = await this.store.act(scopeOf(context), actionKey, request.input)
    const receipt = data.ok ? { ...data, bookRef: ledgerReference(data.book.entityId, data.book.id) } : data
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

  private feature(context: XpertResolvedViewHostContext) {
    return roleKeys.map((k) => bindings[k].feature).find((f) => context.capabilities?.features?.includes(f))
  }

  private assertView(context: XpertResolvedViewHostContext, viewKey: string) {
    if (!this.supports(context) || viewKey !== VIEW || !this.feature(context)) {
      throw new NotFoundException()
    }
  }
}

@XpertServerPlugin({
  imports: [TypeOrmModule.forFeature([FinanceLedgerEntity, ...activityEntities])],
  entities: [FinanceLedgerEntity, ...activityEntities],
  providers: [
    FinanceStore,
    FinanceEvidence,
    FinanceCardActions,
    FinanceEvents,
    ...financeMiddlewares,
    FinanceViewProvider
  ]
})
export class FinanceModule {}
