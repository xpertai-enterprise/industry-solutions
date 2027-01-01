import { insightToolName } from './insight-model.js'
import { roleRuntime } from '../testing/role-runtime.js'
import { jobRoles } from './job-roles.js'
import { monthCloseToolName } from './month-close/index.js'
function appointment(role: string) {
  const definition = jobRoles.find((d) => d.key === role)!
  return {
    pluginName: PLUGIN,
    appName: 'finance',
    roleKey: role,
    appointmentId: 'appointment',
    access: definition.access
  }
}
function viewGrant(role: string) {
  const { appName, roleKey, access } = appointment(role)
  const view = access.views.find((v) => v.viewKey === PROVIDER + '__' + VIEW)
  if (!view) throw new Error('Missing test view')
  return { appName, roleKey, landingPage: access.landing?.pageKey, pages: view.pages }
}
import 'reflect-metadata'
import { UserType } from '@xpert-ai/contracts'
import { MonthCloseService } from './month-close/service.js'
import { readFileSync } from 'node:fs'
import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { z } from 'zod'
import plugin from '../index.js'
import { bindings, roleKeys, roleTitle } from './capabilities.js'
import { calculators } from './calculators.js'
import { financeMiddlewares, FinanceSoloMiddleware, FinanceViewProvider, mayPrepareVoucher } from './provider.js'
import { roles } from './roles.js'
import { portraits } from './portraits.js'
import { ledgerToolName } from './ledger-tools.js'
import { vi } from 'vitest'
import { RequestContext } from '@xpert-ai/plugin-sdk'
import { demoBook } from '../simulation/actions.js'
import { financeTemplates } from './template.js'
import { ENTRY, FEATURE, PLUGIN, PROVIDER, SLOT, VIEW } from './workbench.js'

const context: XpertResolvedViewHostContext = {
  tenantId: 'example',
  organizationId: 'demo-org',
  userId: 'simulator',
  hostType: 'agent',
  hostId: 'demo',
  slots: [{ key: SLOT, mode: 'tabs' }],
  appAccess: viewGrant('director'),
  capabilities: { features: [FEATURE, bindings.director.feature] }
}
const store = {
  inspect: vi.fn(async () => ({ inspection: null })),
  list: vi.fn(async () => [demoBook('zh-CN')]),
  act: vi.fn(async () => ({ ok: false as const, code: 'invalid_request', message: 'Invalid' }))
}
const provider = new FinanceViewProvider(store)
const graphSchema = z.object({
  team: z.object({
    type: z.literal('agent'),
    version: z.string(),
    name: z.string(),
    title: z.string(),
    avatar: z.object({}).passthrough(),
    description: z.string(),
    agent: z.object({ key: z.string() }),
    options: z.object({ workbench: z.object({ defaultViewKey: z.string(), initialLayout: z.string() }).optional() }),
    features: z.object({
      opener: z.object({ enabled: z.literal(true), questions: z.array(z.string()) }),
      attachment: z.object({ enabled: z.literal(false) })
    })
  }),
  nodes: z.array(
    z.object({
      type: z.enum(['agent', 'workflow']),
      key: z.string(),
      entity: z
        .object({
          key: z.string(),
          name: z.string().optional(),
          title: z.string(),
          prompt: z.string().optional(),
          leaderKey: z.string().nullish(),
          type: z.string().optional(),
          provider: z.string().optional(),
          tools: z.record(z.boolean()).optional()
        })
        .passthrough()
    })
  ),
  connections: z.array(z.object({ type: z.string(), from: z.string(), to: z.string(), required: z.literal(true) }))
})

describe('Xpert Finance contribution', () => {
  it('installs one group lead and one independent Assistant for each of the other three roles', () => {
    const suite = JSON.parse(readFileSync(new URL('../../finance-suite.json', import.meta.url), 'utf8'))
    expect(suite.roles).toHaveLength(roleKeys.length)
    expect(suite.orchestrator.externalRoleKeys).toEqual([])
    expect(suite.orchestrator.name).toBe('finance-assistant')
    expect(suite.orchestrator.templateKey).toBe('finance-director')
    expect(suite.orchestrator.primaryAgentKey).toBe(bindings.director.agent)
    for (const role of roleKeys.slice(1)) {
      const person = suite.roles.find((item: { key: string }) => item.key === role)
      expect(person).toBeDefined()
      expect(person.name).toBe('finance-role-' + role)
      expect(person.templateKey).toBe('finance-' + role)
      expect(person.title).toBe(roleTitle(role))
      expect(person.primaryAgentKey).toBe(bindings[role].agent)
      const template = financeTemplates.find((item) => item.key === person.templateKey)!
      const graph = JSON.parse(template.dslContent!)
      const agent = graph.nodes.find((n: { type: string }) => n.type === 'agent')
      expect(agent.entity.collaboratorNames).toEqual([])
      expect(agent.entity.prompt).toContain('群聊')
      expect(agent.entity.prompt).toContain('私聊')
    }
  })

  it('uses a distinct offline portrait for the same role on the catalog, team and primary node', () => {
    expect(new Set(Object.values(portraits)).size).toBe(roleKeys.length)
    for (const role of roleKeys) {
      const template = financeTemplates.find((item) => item.key === 'finance-' + role)!
      const data = parse(template.dslContent!)
      const url = portraits[role]
      expect(url.startsWith('data:image/webp;base64,')).toBe(true)
      const bytes = Buffer.from(url.split(',')[1], 'base64')
      expect(bytes.subarray(8, 12).toString()).toBe('WEBP')
      expect(bytes.subarray(12, 16).toString()).toBe('VP8X')
      expect(bytes[20] & 0x10).toBe(0x10) // WebP alpha channel
      expect(bytes.readUIntLE(24, 3) + 1).toBe(256)
      expect(bytes.readUIntLE(27, 3) + 1).toBe(256)
      expect(bytes.length).toBeLessThan(16384)
      const agent = data.nodes.find((node: { key: string }) => node.key === bindings[role].agent)
      for (const item of [template, data.team, agent.entity]) {
        expect(item.avatar?.url === url).toBe(true)
        expect(item.avatar?.emoji).toBeUndefined()
        expect(item.avatar?.background).toBeUndefined()
      }
    }
  })

  it('publishes the four legacy assistants and the all-in-one assistant', async () => {
    const catalog = plugin.templates
    expect(catalog).toEqual(financeTemplates)
    expect(financeTemplates).toHaveLength(5)
    const instances = financeMiddlewares.map((Strategy) => new Strategy(store))
    for (const [index, role] of roleKeys.entries()) {
      const template = financeTemplates[index]
      const { team, nodes, connections } = graphSchema.parse(parse(template.dslContent!))
      const { agent, provider, tool, feature } = bindings[role]
      expect(template.key).toBe('finance-' + role)
      expect(template.dependencies).toEqual({ plugins: [PLUGIN] })
      expect(team.version).toBe(role === 'accountant' ? '12' : '10')
      expect(team.name).toBe(template.key)
      expect(team.title).toContain(roles[role].name)
      expect(team.features.opener.questions).toEqual(template.startPrompts)
      expect(team.agent.key).toBe(agent)
      expect(team.options.workbench).toEqual({ defaultViewKey: PROVIDER + '__' + VIEW, initialLayout: 'two-columns' })
      expect(nodes).toHaveLength(6)
      expect(nodes.filter((n) => n.type === 'agent')).toHaveLength(1)
      const participant = nodes.find((n) => n.key === agent)!
      expect(participant.entity.prompt).toContain(roles[role].voice)
      expect(participant.entity).toMatchObject({
        leaderKey: null,
        parameters: null,
        promptTemplates: null,
        options: { fileUnderstanding: { enabled: false }, attachment: { enabled: false } }
      })
      expect(connections).toHaveLength(5)
      expect(connections.every((c) => c.type === 'workflow' && c.from === agent)).toBe(true)
      expect(nodes.find((n) => n.entity.provider === 'WidgetsMiddleware')).toBeUndefined()
      const inputMiddleware = nodes.find((n) => n.entity.provider === 'RequestUserInputMiddleware')
      expect(inputMiddleware?.entity.tools).toEqual({ request_user_input: true })
      expect(nodes.find((n) => n.entity.provider === 'BlockingWidgetMiddleware')).toBeDefined()
      expect(JSON.stringify(nodes)).not.toContain('widget_interaction')
      expect(JSON.stringify(participant.entity.prompt)).toContain('同一调用内')
      expect(participant.entity.prompt).toContain('book.ref')
      expect(participant.entity.prompt).toContain('followUp.book')
      expect(participant.entity.prompt).toContain('followUp.period')
      expect(participant.entity.prompt).toContain('顶层 period')
      expect(JSON.stringify(nodes)).not.toContain('finance_ledger_picker')
      expect(participant.entity.prompt).toContain('finance_select_ledger')
      expect(appointment(role).access.tools).toContainEqual(
        expect.objectContaining({ provider, toolName: 'finance_select_ledger', operations: ['call'] })
      )
      const capability = nodes.find((n) => n.entity.provider === provider)
      expect(capability?.entity.tools).toEqual({
        [tool]: true,
        finance_select_ledger: true,
        ...(role === 'accountant' ? { finance_prepare_voucher: true } : {}),
        [ledgerToolName(role)]: true,
        [insightToolName(role)]: true,
        [monthCloseToolName(role)]: true
      })
      expect(connections.map((c) => c.to)).toEqual(nodes.slice(1).map((n) => n.key))
      const strategy = instances.find((m) => m.meta.name === provider)
      expect(strategy?.meta.features).toEqual([FEATURE, feature, 'project.tasks'])
      expect(strategy?.getToolNames()).toEqual([
        tool,
        ledgerToolName(role),
        'finance_select_ledger',
        monthCloseToolName(role),
        ...(role === 'director' ? [monthCloseToolName('solo')] : []),
        insightToolName(role),
        ...(role === 'accountant' ? ['finance_prepare_voucher'] : [])
      ])
      expect(
        (
          await strategy?.createMiddleware({}, { ...context, runtime: roleRuntime(async () => appointment(role)) })
        )?.tools?.map((value) => value.name)
      ).toEqual([tool, ledgerToolName(role)])
    }
    const solo = financeTemplates.find((item) => item.key === 'finance-solo')!
    const soloGraph = graphSchema.parse(parse(solo.dslContent!))
    expect(soloGraph.team.agent.key).toBe(bindings.solo.agent)
    expect(soloGraph.nodes).toHaveLength(6)
    expect(soloGraph.nodes.filter((node) => node.type === 'agent')).toHaveLength(1)
    expect(soloGraph.nodes.map((node) => node.entity.provider)).toEqual(
      expect.arrayContaining([bindings.solo.provider])
    )
    expect(soloGraph.nodes.map((node) => node.entity.provider)).not.toEqual(
      expect.arrayContaining([
        bindings.director.provider,
        bindings.accountant.provider,
        bindings.reviewer.provider,
        bindings.analyst.provider
      ])
    )
    expect(soloGraph.nodes.find((node) => node.entity.provider === bindings.solo.provider)?.entity.tools).toEqual(
      expect.objectContaining({
        finance_cash_headroom: true,
        finance_account_movement: true,
        finance_review_journal: true,
        finance_margin_bridge: true,
        finance_solo_month_close: true
      })
    )
    expect(soloGraph.connections).toHaveLength(5)
  })

  it('exposes all finance tools from one Assistant-owned Solo middleware', async () => {
    const [director, accountant, reviewer, analyst] = financeMiddlewares.map((Strategy) => new Strategy(store))
    const solo = new FinanceSoloMiddleware(director, accountant, reviewer, analyst)
    const middleware = await solo.createMiddleware(
      {},
      {
        ...context,
        runtime: roleRuntime(async () => appointment('solo')),
        workspaceId: 'workspace',
        node: {} as never,
        tools: new Map()
      }
    )
    expect(solo.meta.name).toBe(bindings.solo.provider)
    expect(middleware.name).toBe(bindings.solo.provider)
    expect(middleware.tools?.map((tool) => tool.name)).toEqual([
      'finance_cash_headroom',
      'finance_director_ledger',
      'finance_account_movement',
      'finance_accountant_ledger',
      'finance_review_journal',
      'finance_reviewer_ledger',
      'finance_margin_bridge',
      'finance_analyst_ledger'
    ])
  })

  it('shares the ledger picker identity across Solo delegates', async () => {
    const picker = {
      bindTurn: vi.fn(() => ({ selection: vi.fn(async () => undefined), issue: vi.fn() }))
    }
    const [director, accountant, reviewer, analyst] = [
      new financeMiddlewares[0](store, undefined, undefined, picker as never),
      new financeMiddlewares[1](store, undefined, undefined, picker as never),
      new financeMiddlewares[2](store, undefined, undefined, picker as never),
      new financeMiddlewares[3](store, undefined, undefined, picker as never)
    ]
    const solo = new FinanceSoloMiddleware(director, accountant, reviewer, analyst)
    await solo.createMiddleware(
      {},
      {
        ...context,
        threadId: 'thread',
        executionId: 'execution',
        runtime: roleRuntime(async () => appointment('solo')),
        workspaceId: 'workspace',
        node: {} as never,
        tools: new Map()
      }
    )
    expect(picker.bindTurn).toHaveBeenCalledTimes(4)
    expect(picker.bindTurn.mock.calls.map(([, , role]) => role)).toEqual(['solo', 'solo', 'solo', 'solo'])
  })

  it('keeps collaborative picker identities isolated by role', async () => {
    const picker = {
      bindTurn: vi.fn(() => ({ selection: vi.fn(async () => undefined), issue: vi.fn() }))
    }
    const director = new financeMiddlewares[0](store, undefined, undefined, picker as never)
    await director.createMiddleware(
      {},
      {
        ...context,
        threadId: 'thread',
        executionId: 'execution',
        runtime: roleRuntime(async () => appointment('director')),
        workspaceId: 'workspace',
        node: {} as never,
        tools: new Map()
      }
    )
    expect(picker.bindTurn).toHaveBeenCalledTimes(1)
    expect(picker.bindTurn.mock.calls[0]?.[2]).toBe('director')
  })

  it('withholds tools when runtime role capability or the matching appointment is absent', async () => {
    const strategy = new financeMiddlewares[0](store)
    for (const runtime of [
      roleRuntime(),
      roleRuntime(async () => null),
      roleRuntime(async () => appointment('analyst'))
    ]) {
      expect((await strategy.createMiddleware({}, { ...context, runtime })).tools).toEqual([])
    }
  })

  it('rechecks the invocation identity when reading from a compiled middleware', async () => {
    const role = new financeMiddlewares[0](store)
    const query = (
      await role.createMiddleware({}, { ...context, runtime: roleRuntime(async () => appointment('director')) })
    ).tools?.[1]
    if (!query) throw Error('Missing query')
    try {
      vi.spyOn(RequestContext, 'currentTenantId').mockReturnValue(context.tenantId)
      vi.spyOn(RequestContext, 'getOrganizationId').mockReturnValue(context.organizationId!)
      const identity = vi.spyOn(RequestContext, 'currentUserId').mockReturnValue(context.userId)
      store.list.mockClear()
      await query.invoke({ op: 'books' })
      expect(store.list).toHaveBeenCalledTimes(1)
      identity.mockReturnValue('another')
      await query.invoke({ op: 'books' })
      expect(store.list).toHaveBeenCalledTimes(1)
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('keeps brief read and human submission separate, bound to the director page and live principal', async () => {
    const read = vi.fn(async () => ({ state: 'missing' }))
    const submit = vi.fn(async () => ({ registered: true }))
    const close = Object.assign(Object.create(MonthCloseService.prototype), {
      briefRecovery: read,
      supplementBrief: submit
    })
    const view = new FinanceViewProvider(store, undefined, undefined, close)
    const request = { parameters: { pageKey: 'close' }, input: { periodId: '2026-12' } }
    const run = (ctx: XpertResolvedViewHostContext = context) =>
      view.executeViewAction(ctx, VIEW, 'supplementBrief', request)
    try {
      const tenant = vi.spyOn(RequestContext, 'currentTenantId').mockReturnValue(context.tenantId)
      const org = vi.spyOn(RequestContext, 'getOrganizationId').mockReturnValue(context.organizationId!)
      const user = vi.spyOn(RequestContext, 'currentUserId').mockReturnValue(context.userId)
      vi.spyOn(RequestContext, 'currentUser')
      const person = vi.mocked(RequestContext.currentUser, { partial: true })
      person.mockReturnValue({ type: UserType.USER })
      const readonly = viewGrant('director')
      readonly.pages = readonly.pages.map((p) => ({
        ...p,
        actions: p.actions.filter((a) => a.actionKey !== 'supplementBrief')
      }))
      const reader = { ...context, appAccess: readonly }
      await expect(view.executeViewAction(reader, VIEW, 'briefRecovery', request)).resolves.toMatchObject({
        success: true,
        data: { state: 'missing' }
      })
      await expect(run(reader)).rejects.toThrow()
      await expect(
        view.executeViewAction(context, VIEW, 'supplementBrief', { ...request, parameters: { pageKey: 'overview' } })
      ).rejects.toThrow()
      await expect(
        run({
          ...context,
          appAccess: viewGrant('reviewer'),
          capabilities: { features: [FEATURE, bindings.reviewer.feature] }
        })
      ).rejects.toThrow()
      user.mockReturnValueOnce('different')
      await expect(run()).rejects.toThrow()
      org.mockReturnValueOnce('other')
      await expect(run()).rejects.toThrow()
      tenant.mockReturnValueOnce('other')
      await expect(run()).rejects.toThrow()
      const apiUser = { type: UserType.USER, principalType: 'api_key' }
      person.mockReturnValue(apiUser)
      await expect(run()).rejects.toThrow()
      expect(submit).not.toHaveBeenCalled()
      person.mockReturnValue({ type: UserType.USER })
      await expect(run()).resolves.toMatchObject({ success: true, data: { registered: true } })
      expect(read).toHaveBeenCalledTimes(1)
      expect(submit).toHaveBeenCalledTimes(1)
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('uses real appointments, scopes each page and blocks forged commands', async () => {
    await expect(provider.getViewData({ ...context, appAccess: undefined }, VIEW)).rejects.toThrow()
    await expect(
      provider.getViewData({ ...context, appAccess: { ...viewGrant('director'), appName: 'other' } }, VIEW)
    ).rejects.toThrow()
    for (const role of roleKeys) {
      const viewer = {
        ...context,
        appAccess: viewGrant(role),
        capabilities: { features: [FEATURE, bindings[role].feature] }
      }
      const item = (await provider.getViewData(viewer, VIEW)).item!
      expect(item.pageKey).toBe(appointment(role).access.landing?.pageKey)
      expect(provider.getViewManifests(viewer, SLOT)).toHaveLength(1)
      expect(item.books[0].periods).toHaveLength(2)
      if (role === 'analyst' || role === 'director') {
        expect(item.books[0].periods.flatMap((p) => p.vouchers)).toEqual([])
        expect(item.books[0].accounts).toEqual([])
      }
      await expect(provider.getViewData(viewer, VIEW, { parameters: { pageKey: 'bogus' } })).rejects.toThrow()
      await expect(
        provider.executeViewAction(viewer, VIEW, 'runCommand', {
          parameters: { pageKey: item.pageKey! },
          input: { command: { type: 'publish' } }
        })
      ).rejects.toThrow()
    }
    const personal = demoBook('zh-CN')
    personal.workflowMode = 'solo'
    store.list.mockResolvedValueOnce([personal])
    const solo = {
      ...context,
      appAccess: viewGrant('solo'),
      capabilities: { features: jobRoles.find((definition) => definition.key === 'solo')!.requiredFeatures }
    }
    const soloItem = (await provider.getViewData(solo, VIEW)).item!
    expect(soloItem.assistantRole).toBe('solo')
    expect(soloItem.books).toHaveLength(1)
    expect(soloItem.books[0].team).toBeUndefined()
    expect(soloItem.pageKeys).toContain('review')
    expect(soloItem.pageKeys).toContain('audit')
  })

  it('returns current Project and safe binding diagnostics for the close View', async () => {
    const currentProjectId = 'bdb4b4e2-9df8-4e91-9690-cf50045e31e4'
    const otherProjectId = 'd2dd4c14-3d7f-48e9-8d8a-1d6eb4cf66c1'
    const close = Object.assign(Object.create(MonthCloseService.prototype), {
      readableProjectOptions: vi.fn(async () => [
        {
          id: currentProjectId,
          name: '当前 Finance 项目',
          role: 'owner',
          canManage: true,
          assistantBound: true,
          applicationReady: true
        },
        {
          id: otherProjectId,
          name: '另一个 Finance 项目',
          role: 'manager',
          canManage: true,
          assistantBound: true,
          applicationReady: true
        }
      ])
    })
    const view = new FinanceViewProvider(store, undefined, undefined, close)
    const item = (await view.getViewData(
      {
        ...context,
        runtimeScope: {
          projectId: currentProjectId,
          conversationId: null,
          dataScopeKey: 'project:' + currentProjectId,
          project: { id: currentProjectId, name: '当前 Finance 项目', status: 'active' },
          projectAccess: null,
          workspaceFiles: { catalog: 'projects', scopeId: currentProjectId, projectId: currentProjectId }
        }
      },
      VIEW
    )).item!
    expect(item.currentProject).toEqual({
      id: currentProjectId,
      name: '当前 Finance 项目',
      status: 'active'
    })
    expect(item.closeProjects).toEqual([
      {
        id: currentProjectId,
        name: '当前 Finance 项目',
        role: 'owner',
        canManage: true,
        assistantBound: true,
        applicationReady: true
      },
      {
        id: otherProjectId,
        name: '另一个 Finance 项目',
        role: 'manager',
        canManage: true,
        assistantBound: true,
        applicationReady: true
      }
    ])
    expect(item.closeProjectAccess).toBe(true)
    expect(close.readableProjectOptions).toHaveBeenCalledWith(
      { tenantId: context.tenantId, organizationId: context.organizationId, userId: context.userId },
      context.hostId
    )
  })

  it('exposes an authenticated personal ledger and the declared action surface', async () => {
    expect(plugin.meta).toMatchObject({ name: PLUGIN, level: 'tenant', artifactNamespace: PROVIDER })
    const manifests = provider.getViewManifests(context, SLOT)
    expect(manifests).toHaveLength(1)
    // The host filters raw declarations. A declaration alone cannot authorize a command.
    await expect(
      provider.executeViewAction(context, VIEW, 'quote', {
        parameters: { pageKey: 'overview' },
        input: {}
      })
    ).rejects.toThrow('FINANCE_ACTION_DENIED')
    expect(manifests[0]).toMatchObject({
      key: VIEW,
      source: { provider: PROVIDER },
      workbench: { fixed: true },
      activation: { requiredFeatures: [FEATURE] },
      view: { type: 'remote_component', component: { isolation: 'iframe', entry: ENTRY } }
    })
    expect(manifests[0].actions?.map((a) => a.key)).toEqual([
      'readInsights',
      'insightDecision',
      'bindCloseProject',
      'reconcileFollowUps',
      'briefRecovery',
      'supplementBrief',
      'claimFollowUp',
      'startMonthClose',
      'inspectBook',
      'listSubscriptions',
      'prepareSubscription',
      'quote',
      'createBook',
      'runCommand'
    ])
    expect(manifests[0].clientCommands?.map((c) => c.key)).toEqual([
      'assistant.chat.send_message',
      'assistant.composer.insert',
      'workbench.navigation.open',
      'project.create.open',
      'event-subscription.open',
      'assistant.composer.append_references'
    ])
    expect(provider.getViewManifests({ ...context, hostType: 'project' }, SLOT)).toEqual([])
    expect(await provider.getViewData(context, VIEW)).toMatchObject({
      item: { mode: 'platform', persistence: 'database', books: [{ company: '宁松设计有限公司' }] }
    })
    expect(store.list).toHaveBeenCalledWith(
      {
        tenantId: context.tenantId,
        userId: context.userId,
        organizationId: context.organizationId
      },
      true
    )
    await expect(provider.getViewData({ ...context, capabilities: {} }, VIEW)).rejects.toThrow()
    await expect(provider.getViewData({ ...context, organizationId: null }, VIEW)).rejects.toThrow()
    await expect(provider.getViewData(context, 'unrelated')).rejects.toThrow()
    await expect(provider.executeViewAction(context, VIEW, 'delete', {})).rejects.toThrow()
    expect(store.act).not.toHaveBeenCalled()
    await expect(provider.executeViewAction(context, VIEW, 'runCommand', { input: { foo: true } })).rejects.toThrow()
    expect(store.act).not.toHaveBeenCalled()
    await expect(
      provider.getRemoteComponentEntry(context, VIEW, {
        isolation: 'iframe',
        entry: '../preview.html'
      })
    ).rejects.toThrow()
  })
})

describe('read-only financial calculations from explicitly supplied figures', () => {
  it('distinguishes expected inflows from a collection delay', async () => {
    const result = await calculators.director().invoke({
      available: '300000',
      inflows: '120000',
      committed: '260000',
      reserve: '100000'
    })
    expect(JSON.parse(result)).toMatchObject({
      source: 'supplied_figures',
      writes: false,
      basis: 'forecast_only',
      headroomAfterReserve: '60000.00',
      headroomWithoutCollections: '-60000.00'
    })
  })

  it('preserves cent precision, reversal and exact zero', async () => {
    const tool = calculators.accountant()
    const reversal = await tool.invoke({ openingSide: 'credit', opening: '0.3', debits: '0.40', credits: '0.09' })
    expect(JSON.parse(reversal)).toMatchObject({ closingSide: 'debit', closingAmount: '0.01' })
    const zero = await tool.invoke({ openingSide: 'debit', opening: '0.1', debits: '0.2', credits: '0.30' })
    expect(JSON.parse(zero)).toMatchObject({ closingSide: 'zero', closingAmount: '0.00' })
  })

  it('flags imbalances, zero entries and same-account offsets independently', async () => {
    const result = await calculators.reviewer().invoke({
      lines: [
        { account: '1002', side: 'debit', amount: '9800' },
        { account: '1122', side: 'credit', amount: '10000' },
        { account: '1002', side: 'credit', amount: '0' }
      ]
    })
    expect(JSON.parse(result)).toMatchObject({
      balanced: false,
      debitMinusCredit: '-200.00',
      zeroLines: [3],
      sameAccountBothSidesForReview: [{ debit: [1], credit: [3] }]
    })
  })

  it('calculates the margin bridge and treats zero revenue as an undefined rate', async () => {
    const tool = calculators.analyst()
    const input = { priorRevenue: '800000', priorCost: '480000', currentRevenue: '960000', currentCost: '640000' }
    expect(JSON.parse(await tool.invoke(input))).toMatchObject({
      grossProfitChange: '0.00',
      revenueContribution: '160000.00',
      costContribution: '-160000.00',
      changePercentagePoints: '-6.67'
    })
    expect(JSON.parse(await tool.invoke({ ...input, priorRevenue: '0' }))).toMatchObject({
      priorMarginPercent: null,
      changePercentagePoints: null
    })
  })

  it('rejects sub-cent amounts and undeclared authority or scope inputs', async () => {
    const tool = calculators.director()
    const input = { available: '300', inflows: '50', committed: '240', reserve: '50' }
    await expect(tool.invoke({ ...input, available: '0.001' })).rejects.toThrow()
    const unexpected = { ...input, projectId: 'unexpected', approve: true }
    await expect(tool.invoke(unexpected)).rejects.toThrow()
  })
})

it('checks the provider-only projection, appointment and tool grant independently from the View', () => {
  const accountant = appointment('accountant')
  const live = { ...accountant, access: { tools: accountant.access.tools, views: [] } }
  expect(mayPrepareVoucher(live, accountant.appointmentId)).toBe(true)
  expect(mayPrepareVoucher(live, 'replaced')).toBe(false)
  expect(
    mayPrepareVoucher(
      {
        ...live,
        access: { views: [], tools: live.access.tools.filter((t) => t.toolName !== 'finance_accountant_ledger') }
      },
      accountant.appointmentId
    )
  ).toBe(false)
  expect(mayPrepareVoucher({ ...live, roleKey: 'reviewer' }, accountant.appointmentId)).toBe(false)
  expect(mayPrepareVoucher({ ...live, access: { ...live.access, tools: [] } }, accountant.appointmentId)).toBe(false)
  expect(mayPrepareVoucher(null, accountant.appointmentId)).toBe(false)
  const journal = accountant.access.views[0].pages.find((page) => page.pageKey === 'journal')
  expect(journal?.actions.find((action) => action.actionKey === 'runCommand')?.operations).toContain('save')
})
