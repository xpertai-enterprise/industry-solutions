jest.mock('./document-bom/runtime/middleware-policy', () => ({
  documentMiddlewarePolicy: jest.fn(async () => null),
  legacyNodeMiddlewareToolNames: jest.fn(async () => undefined),
}))
jest.mock('@xpert-ai/plugin-sdk', () => ({
  AgentMiddlewareStrategy: () => (target: unknown) => target,
  AppRoleRuntimeCapability: Object.freeze({ id: 'xpert.app-role' }),
  KnowledgebaseDocumentsRuntimeCapability: Object.freeze({ id: 'platform.knowledgebase.documents' }),
  KnowledgebaseRuntimeCapability: Object.freeze({ id: 'platform.knowledgebase' }),
  KnowledgeDocumentVisualAssetsRuntimeCapability: Object.freeze({ id: 'platform.knowledgebase.visual-assets' }),
  WorkspaceFilesRuntimeCapability: Object.freeze({ id: 'platform.workspace.files' }),
  PLUGIN_CONFIG_RESOLVER_TOKEN: 'PLUGIN_CONFIG_RESOLVER_TOKEN',
  RequestContext: { currentTenantId: () => 't1', getOrganizationId: () => 'o1' },
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
}))

import { toJsonSchema } from '@langchain/core/utils/json_schema'
import { parse } from 'yaml'
import type { XpertAppRoleDefinition } from '@xpert-ai/contracts'
import { BOM_LIFECYCLE_APP_ROLES, canonicalBomViewPageKey } from './app-roles'
import { bomLifecycleTemplates } from './bom-lifecycle.templates'
import { ComponentSubstitutionPolicyMiddleware } from './agent/agents/base-data-administrator/component-substitution-policy.middleware'
import { KnowledgeGovernanceMiddleware } from './agent/agents/base-data-administrator/knowledge-governance.middleware'
import { MaterialCatalogMiddleware } from './agent/agents/base-data-administrator/material-catalog.middleware'
import { MaterialPriceMiddleware } from './agent/agents/base-data-administrator/material-price.middleware'
import { OntologySyncMiddleware } from './agent/agents/base-data-administrator/ontology-sync.middleware'
import { PbomLibraryMiddleware } from './agent/agents/base-data-administrator/pbom-library.middleware'
import { SuperBomMiddleware } from './agent/agents/base-data-administrator/super-bom.middleware'
import { EngineeringLifecycleMiddleware } from './agent/agents/bom-engineer/engineering-lifecycle.middleware'
import { PbomConfigurationMiddleware } from './agent/agents/bom-engineer/pbom-configuration.middleware'
import { CommercialLifecycleMiddleware } from './agent/agents/commercial-engineer/commercial-lifecycle.middleware'
import { FulfillmentLifecycleMiddleware } from './agent/agents/fulfillment-coordinator/fulfillment-lifecycle.middleware'
import { OrchestratorViewCapabilitiesMiddleware } from './agent/agents/lifecycle-orchestrator/orchestrator-view-capabilities.middleware'
import { RequirementBaselineMiddleware } from './agent/agents/requirement-evidence-specialist/requirement-baseline.middleware'
import { CaseCoordinationMiddleware } from './agent/core/case-coordination.middleware'
import { CaseKnowledgeRetrievalMiddleware } from './agent/core/case-knowledge-retrieval.middleware'
import { ExecutionOutputMiddleware } from './agent/core/execution-output.middleware'
import { ConflictInvestigationMiddleware } from './document-bom/conflicts/conflict-investigation.middleware'
import { FeatureEvolutionDraftMiddleware } from './document-bom/evolution/feature-draft.middleware'
import { DocumentEvidenceMiddleware } from './document-bom/runtime/document-evidence.middleware'
import { DocumentEngineeringMiddleware, DocumentIntakeMiddleware } from './document-bom/runtime/document.middleware'
import { CaseOperationsMiddleware } from './operations/agent/case-operations.middleware'
import { OperationsAnalyticsMiddleware } from './operations/agent/operations-analytics.middleware'
import { SalesInquiryMiddleware } from './sales-inquiry/agent/sales-inquiry.middleware'
import {
  BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY,
  BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_PROVIDER_KEY,
  BOM_LIFECYCLE_PLUGIN_NAME,
  BOM_QUOTATION_VIEW_KEY,
  BOM_QUOTATION_VIEW_PROVIDER_KEY,
  BOM_SUPER_BOM_VIEW_KEY,
  BOM_SUPER_BOM_VIEW_PROVIDER_KEY,
} from './constants'
import { BOM_NODE_WORKBENCH_KEY, BOM_NODE_WORKBENCH_PROVIDER } from './view/bom-node-workbench.constants'

type StrategyLike = {
  meta: { name: string; features?: string[] }
  getToolNames: (options?: any) => readonly string[]
  createMiddleware: (options?: any, context?: any) => any
}

const strategies: StrategyLike[] = [
  new ComponentSubstitutionPolicyMiddleware({} as never),
  new KnowledgeGovernanceMiddleware({} as never, {} as never),
  new MaterialCatalogMiddleware({} as never),
  new MaterialPriceMiddleware({} as never),
  new OntologySyncMiddleware({} as never),
  new PbomLibraryMiddleware({} as never, {} as never, {} as never),
  new SuperBomMiddleware({} as never, {} as never, {} as never),
  new EngineeringLifecycleMiddleware({} as never, {} as never, {} as never),
  new PbomConfigurationMiddleware({} as never, {} as never, {} as never, {} as never),
  new CommercialLifecycleMiddleware({} as never, {} as never),
  new FulfillmentLifecycleMiddleware({} as never),
  new OrchestratorViewCapabilitiesMiddleware(),
  new RequirementBaselineMiddleware({} as never, {} as never, {} as never, {} as never, {} as never, {} as never),
  new CaseCoordinationMiddleware({} as never, {} as never, {} as never, {} as never, {} as never, {} as never),
  new CaseKnowledgeRetrievalMiddleware({} as never),
  new ExecutionOutputMiddleware(),
  new ConflictInvestigationMiddleware({} as never, {} as never, {} as never, {} as never),
  new FeatureEvolutionDraftMiddleware({} as never),
  new DocumentEvidenceMiddleware({} as never, {} as never),
  new DocumentIntakeMiddleware({} as never),
  new DocumentEngineeringMiddleware({} as never),
  new CaseOperationsMiddleware({} as never, {} as never),
  new OperationsAnalyticsMiddleware({} as never, {} as never),
  new SalesInquiryMiddleware({} as never, {} as never),
]

const strategyMap = new Map(strategies.map((s) => [s.meta.name, s]))

type ParsedDsl = {
  team: { agent: { key: string }; options?: { suggestedAppRoles?: Array<{ pluginName: string; appName: string; roleKey: string }> } }
  nodes: Array<{ type: string; key: string; entity: { provider?: string; options?: Record<string, unknown>; enabled?: boolean; tools?: Record<string, unknown> } }>
  connections: Array<{ type: string; from: string; to: string }>
}

function evaluateEligibleRoles(dsl: ParsedDsl, roles: readonly XpertAppRoleDefinition[]): XpertAppRoleDefinition[] {
  const primaryAgentKey = dsl.team.agent.key
  const targetKeys = new Set(
    dsl.connections.filter((c) => c.type === 'workflow' && c.from === primaryAgentKey).map((c) => c.to),
  )
  const features = new Set<string>()
  const tools = new Map<string, Set<string>>()
  const providers = new Set<string>()
  for (const node of dsl.nodes) {
    if (!targetKeys.has(node.key) || node.type !== 'workflow') continue
    const provider = node.entity.provider
    if (!provider) continue
    const strategy = strategyMap.get(provider)
    if (!strategy) continue
    if (providers.has(provider)) return []
    providers.add(provider)
    for (const feature of strategy.meta.features ?? []) features.add(feature)
    const names = strategy.getToolNames(node.entity.options ?? {})
    tools.set(provider, new Set(names))
  }
  return roles.filter(
    (role) =>
      role.requiredFeatures.every((feature) => features.has(feature)) &&
      role.access.tools.every((tool) => tools.get(tool.provider)?.has(tool.toolName)),
  )
}

describe('BOM_LIFECYCLE_APP_ROLES', () => {
  it('defines all 9 unique roles with valid public viewKeys, pages, actions and landing', () => {
    expect(BOM_LIFECYCLE_APP_ROLES).toHaveLength(9)
    const keys = BOM_LIFECYCLE_APP_ROLES.map((r) => r.key)
    expect(new Set(keys).size).toBe(9)
    expect(keys).toEqual([
      'orchestrator',
      'sales_inquiry_coordinator',
      'inquiry_engineer',
      'bom_engineer',
      'commercial_engineer',
      'fulfillment_coordinator',
      'base_data_administrator',
      'case_operations_manager',
      'operations_executive_analyst',
    ])

    for (const role of BOM_LIFECYCLE_APP_ROLES) {
      expect(role.access.views.length).toBeGreaterThan(0)
      for (const view of role.access.views) {
        expect(view.viewKey).toMatch(/^[^_].*__[^_].*$/)
        expect(view.pages).toHaveLength(1)
        const expectedPageKey = canonicalBomViewPageKey(view.viewKey)
        expect(view.pages[0].pageKey).toBe(expectedPageKey)
        for (const page of view.pages) {
          expect(page.pageKey.trim().length).toBeGreaterThan(0)
          expect(page.projection.trim().length).toBeGreaterThan(0)
          expect(page.actions.length).toBeGreaterThan(0)
        }
      }
      expect(role.access.landing).toBeDefined()
      expect(role.access.landing!.pageKey).toBe(canonicalBomViewPageKey(role.access.landing!.viewKey))
      const landingView = role.access.views.find((v) => v.viewKey === role.access.landing!.viewKey)
      expect(landingView?.pages.some((p) => p.pageKey === role.access.landing!.pageKey)).toBe(true)
    }

    const admin = BOM_LIFECYCLE_APP_ROLES.find((r) => r.key === 'base_data_administrator')!
    const expectedAppMgmtView = `${BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_PROVIDER_KEY}__${BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY}`
    expect(admin.access.views.some((v) => v.viewKey === expectedAppMgmtView)).toBe(true)
  })

  it('passes host agentViewGrants and checkPage checks across all 9 roles and all granted views including non-landing views', () => {
    const checkHostPage = (
      access: { landingPage?: string; pages: readonly { pageKey: string; actions: readonly { actionKey: string; operations: readonly string[] }[] }[] },
      pageKey: unknown,
      actionKey?: string,
    ) => {
      const target = pageKey === undefined && !actionKey ? access.landingPage : pageKey
      const page = access.pages.find((item) => item.pageKey === target)
      if (!page || (actionKey && !page.actions.some((grant) => grant.actionKey === actionKey && grant.operations.length))) {
        throw new Error('APP_PAGE_FORBIDDEN')
      }
    }

    for (const role of BOM_LIFECYCLE_APP_ROLES) {
      for (const view of role.access.views) {
        const landing = role.access.landing
        const landingPage =
          landing?.viewKey === view.viewKey && view.pages.some((p) => p.pageKey === landing.pageKey)
            ? landing.pageKey
            : undefined
        const appAccess = { landingPage, pages: view.pages }
        const sentPageKey = canonicalBomViewPageKey(view.viewKey)

        // getViewData succeeds with the canonical pageKey on landing and non-landing views alike.
        expect(() => checkHostPage(appAccess, sentPageKey)).not.toThrow()

        // Every declared action succeeds on executeAction / executeFileAction with the canonical pageKey.
        for (const action of view.pages[0].actions) {
          expect(() => checkHostPage(appAccess, sentPageKey, action.actionKey)).not.toThrow()
        }
      }
    }

    // Confirm non-landing views explicitly lack landingPage under host agentViewGrants semantics.
    const orchestrator = BOM_LIFECYCLE_APP_ROLES.find((r) => r.key === 'orchestrator')!
    const nodeWorkbench = orchestrator.access.views.find(
      (v) => v.viewKey === `${BOM_NODE_WORKBENCH_PROVIDER}__${BOM_NODE_WORKBENCH_KEY}`,
    )!
    expect(orchestrator.access.landing!.viewKey).not.toBe(nodeWorkbench.viewKey)
    expect(() => checkHostPage({ landingPage: undefined, pages: nodeWorkbench.pages }, undefined)).toThrow('APP_PAGE_FORBIDDEN')
    expect(() =>
      checkHostPage({ landingPage: undefined, pages: nodeWorkbench.pages }, canonicalBomViewPageKey(nodeWorkbench.viewKey)),
    ).not.toThrow()

    const admin = BOM_LIFECYCLE_APP_ROLES.find((r) => r.key === 'base_data_administrator')!
    const superBom = admin.access.views.find(
      (v) => v.viewKey === `${BOM_SUPER_BOM_VIEW_PROVIDER_KEY}__${BOM_SUPER_BOM_VIEW_KEY}`,
    )!
    expect(admin.access.landing!.viewKey).not.toBe(superBom.viewKey)
    expect(() => checkHostPage({ landingPage: undefined, pages: superBom.pages }, undefined)).toThrow('APP_PAGE_FORBIDDEN')
    expect(() =>
      checkHostPage({ landingPage: undefined, pages: superBom.pages }, canonicalBomViewPageKey(superBom.viewKey)),
    ).not.toThrow()
  })

  it('keeps orchestrator Agent tools strictly read-only while granting full human workbench view actions and read-only PBOM reference view', () => {
    const orchestrator = BOM_LIFECYCLE_APP_ROLES.find((r) => r.key === 'orchestrator')!
    const writePattern = /(create|upsert|update|delete|publish|retire|lock|bind|reassign|ensure|validate_case_knowledge_scope|move|submit|resolve|cancel|prepare|approve|handoff|select|run_pbom|review_configuration|initialize|synchronize|rebuild|set_status)/i
    for (const tool of orchestrator.access.tools) {
      expect(tool.toolName).not.toMatch(writePattern)
    }

    const actionsOf = (roleKey: string, suffix: string) =>
      BOM_LIFECYCLE_APP_ROLES.find((r) => r.key === roleKey)!
        .access.views.find((v) => v.viewKey.endsWith(`__${suffix}`))!
        .pages[0].actions.map((a) => a.actionKey)

    expect(actionsOf('orchestrator', 'bom_lifecycle_flow')).toEqual(expect.arrayContaining(['create_case', 'open_case_project', 'bind_master_data_context', 'run_pbom_match']))
    expect(actionsOf('orchestrator', 'bom_lifecycle_document_center')).toEqual(expect.arrayContaining(['create_case', 'open_case_project', 'prepare_and_start_extraction']))
    expect(actionsOf('orchestrator', 'bom_lifecycle_contract_bom_studio')).toEqual(expect.arrayContaining(['create_case', 'open_case_project', 'upload_source', 'bind_context', 'confirm_features', 'approve_change_plan', 'lock_bom']))
    expect(actionsOf('orchestrator', 'bom_lifecycle_quotation_workbench')).toEqual(expect.arrayContaining(['refresh', 'create_costing_revision', 'lock_quotation_revision']))
    expect(actionsOf('orchestrator', 'bom_lifecycle_pbom_library')).toEqual(['refresh'])

    expect(actionsOf('inquiry_engineer', 'bom_lifecycle_contract_bom_studio')).toEqual(expect.arrayContaining(['create_case', 'upload_source', 'confirm_products']))
    const bomStudioActions = actionsOf('bom_engineer', 'bom_lifecycle_contract_bom_studio')
    expect(bomStudioActions).toEqual(expect.arrayContaining(['bind_context', 'confirm_features', 'approve_change_plan', 'lock_bom']))
    expect(bomStudioActions).not.toContain('create_case')
  })

  it('matches all 9 assistant templates under host eligibleAppRoles rules', () => {
    expect(strategies).toHaveLength(24)
    expect(bomLifecycleTemplates).toHaveLength(9)

    for (const template of bomLifecycleTemplates) {
      const dsl = parse(template.dslContent ?? '') as ParsedDsl
      const expectedRoleKey = template.targetAppMeta?.['data-xpert']?.defaultConfig?.['role'] as string
      expect(expectedRoleKey).toBeTruthy()
      const eligible = evaluateEligibleRoles(dsl, BOM_LIFECYCLE_APP_ROLES)
      expect(eligible.map((r) => r.key)).toContain(expectedRoleKey)

      const role = BOM_LIFECYCLE_APP_ROLES.find((r) => r.key === expectedRoleKey)!
      const suggested = dsl.team.options?.suggestedAppRoles
      expect(suggested).toEqual([
        { pluginName: BOM_LIFECYCLE_PLUGIN_NAME, appName: 'bom-lifecycle', roleKey: expectedRoleKey },
      ])

      // Verify exact tool set alignment (no missing or ungranted tools on primary agent).
      const primaryAgentKey = dsl.team.agent.key
      const targetKeys = new Set(
        dsl.connections.filter((c) => c.type === 'workflow' && c.from === primaryAgentKey).map((c) => c.to),
      )
      const primaryTools = new Set<string>()
      for (const node of dsl.nodes) {
        if (!targetKeys.has(node.key) || node.type !== 'workflow' || !node.entity.provider) continue
        const strategy = strategyMap.get(node.entity.provider)
        if (!strategy) continue
        for (const name of strategy.getToolNames(node.entity.options ?? {})) {
          primaryTools.add(`${node.entity.provider}::${name}`)
        }
      }
      const roleTools = new Set(role.access.tools.map((t) => `${t.provider}::${t.toolName}`))
      expect([...roleTools].sort()).toEqual([...primaryTools].sort())
    }
  })

  it('produces clean object JSON schemas with no top-level combinators for all instantiable plugin tools', async () => {
    const mockContext = {
      tenantId: 't1',
      organizationId: 'o1',
      userId: 'u1',
      workspaceId: 'w1',
      xpertId: 'x1',
      agentKey: 'Agent_CaseOperationsManager',
      knowledgebaseIds: [],
      node: { options: {} },
      tools: new Map(),
      runtime: { capabilities: { get: () => undefined } },
    }
    const checkStrategies: Array<{ strategy: StrategyLike; options?: any; ctx?: any }> = [
      { strategy: new ComponentSubstitutionPolicyMiddleware({} as never) },
      { strategy: new KnowledgeGovernanceMiddleware({} as never, {} as never) },
      { strategy: new MaterialCatalogMiddleware({} as never) },
      { strategy: new MaterialPriceMiddleware({} as never) },
      {
        strategy: new OntologySyncMiddleware(
          {} as never,
          { resolve: () => ({ ontologySystemEnabled: true }) } as never,
        ),
      },
      { strategy: new PbomLibraryMiddleware({} as never, {} as never, {} as never) },
      { strategy: new SuperBomMiddleware({} as never, {} as never, {} as never) },
      { strategy: new EngineeringLifecycleMiddleware({} as never, {} as never, {} as never) },
      { strategy: new PbomConfigurationMiddleware({} as never, {} as never, {} as never, {} as never) },
      { strategy: new CommercialLifecycleMiddleware({} as never, {} as never) },
      { strategy: new FulfillmentLifecycleMiddleware({} as never) },
      { strategy: new RequirementBaselineMiddleware({} as never, {} as never, {} as never, {} as never, {} as never, {} as never) },
      { strategy: new CaseCoordinationMiddleware({} as never, {} as never, {} as never, {} as never, {} as never, {} as never) },
      { strategy: new CaseKnowledgeRetrievalMiddleware({} as never) },
      { strategy: new CaseOperationsMiddleware({} as never, {} as never) },
      {
        strategy: new OperationsAnalyticsMiddleware({} as never, {} as never),
        ctx: { ...mockContext, agentKey: 'Agent_OperationsExecutiveAnalyst' },
      },
      { strategy: new SalesInquiryMiddleware({} as never, {} as never), options: { mode: 'full' } },
      { strategy: new FeatureEvolutionDraftMiddleware({} as never) },
    ]
    for (const { strategy, options, ctx } of checkStrategies) {
      const mw = await strategy.createMiddleware(options, ctx ?? mockContext)
      const tools = mw?.tools ?? []
      expect(tools.length).toBeGreaterThan(0)
      expect(tools.map((t: { name: string }) => t.name).sort()).toEqual([...strategy.getToolNames(options)].sort())
      for (const tool of tools) {
        const schema = toJsonSchema(tool.schema) as Record<string, unknown>
        expect(schema['type']).toBe('object')
        expect(schema['anyOf']).toBeUndefined()
        expect(schema['oneOf']).toBeUndefined()
        expect(schema['allOf']).toBeUndefined()
        expect(schema['$ref']).toBeUndefined()
      }
    }
  })
})
