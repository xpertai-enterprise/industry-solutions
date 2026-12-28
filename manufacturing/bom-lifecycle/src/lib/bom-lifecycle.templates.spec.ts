jest.mock('./assistant/execution-output-policy', () => {
  const actual = jest.requireActual('./assistant/execution-output-policy')
  return {
    ...actual,
    withExecutionOutputPolicy: jest.fn(actual.withExecutionOutputPolicy)
  }
})

import { EXECUTION_OUTPUT_MIDDLEWARE, DEFAULT_AGENT_OUTPUT_INSTRUCTIONS, withExecutionOutputPolicy } from './assistant/execution-output-policy'
import { DOCUMENT_BOM_INTAKE_FEATURE, DOCUMENT_BOM_ENGINEERING_FEATURE, DOCUMENT_INTAKE_MIDDLEWARE, DOCUMENT_ENGINEERING_MIDDLEWARE } from './document-bom/runtime/capability-contracts'
import { DOCUMENT_EVIDENCE_AGENT, DOCUMENT_EVIDENCE_MIDDLEWARE } from './document-bom/runtime/evidence-groups'
import { parse } from 'yaml'

jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { BOM_LIFECYCLE_AGENT_KEYS } from './assistant/assistant-role.constants'
import { FLOW_NODE_EXECUTION_PARAMETERS } from './assistant/dsl/flow-node-execution-contract'
import {
  bomLifecycleTemplateProvider,
  bomLifecycleTemplates,
  buildBomLifecycleTemplates,
  BOM_BASE_DATA_ADMINISTRATOR_TEMPLATE_KEY,
  BOM_LIFECYCLE_TEMPLATE_CACHE_MAX_ENTRIES,
  BOM_LIFECYCLE_TEMPLATE_KEYS,
  BOM_LIFECYCLE_TEMPLATE_MANIFEST_VERSION
} from './bom-lifecycle.templates'
import {
  BOM_CASE_COORDINATION_MIDDLEWARE_NAME,
  BOM_CASE_OPERATIONS_FEATURE,
  BOM_CASE_OPERATIONS_MIDDLEWARE_NAME,
  BOM_CASE_DOCUMENTS_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
  BOM_COMPONENT_SUBSTITUTION_POLICY_READ_FEATURE,
  BOM_COMMERCIAL_FEATURE,
  BOM_COMMERCIAL_MIDDLEWARE_NAME,
  BOM_ENGINEERING_FEATURE,
  BOM_ENGINEERING_MIDDLEWARE_NAME,
  BOM_FULFILLMENT_FEATURE,
  BOM_FULFILLMENT_MIDDLEWARE_NAME,
  BOM_LIFECYCLE_FEATURE,
  BOM_LIFECYCLE_PLUGIN_NAME,
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME,
  BOM_MASTER_DATA_FEATURES,
  BOM_MASTER_DATA_MIDDLEWARE_NAMES,
  BOM_PBOM_CONFIGURATION_FEATURE,
  BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME,
  BOM_OPERATIONS_ANALYTICS_FEATURE,
  BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME,
  BOM_REQUIREMENT_BASELINE_FEATURE,
  BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME,
  BOM_SALES_INQUIRY_FEATURE,
  BOM_SALES_INQUIRY_MIDDLEWARE_NAME,
  BOM_TECHNICAL_NOTICE_INTERPRETATION_MIDDLEWARE_NAME
} from './constants'

type ParsedDsl = {
  team: any
  nodes: Array<{ type: string; key: string; entity: any }>
  connections: Array<{ type: string; from: string; to: string; required?: boolean }>
}

function templateDsl(key: string) {
  const template = bomLifecycleTemplates.find((item) => item.key === key)
  if (!template) throw new Error(`Missing template ${key}`)
  return { template, dsl: parse(template.dslContent ?? '') as ParsedDsl }
}

function directProviders(dsl: ParsedDsl, agentKey: string) {
  const targets = new Set(dsl.connections.filter((connection) => connection.type === 'workflow' && connection.from === agentKey).map((connection) => connection.to))
  return dsl.nodes.filter((node) => targets.has(node.key)).map((node) => node.entity.provider).filter(provider => provider !== EXECUTION_OUTPUT_MIDDLEWARE)
}

describe('BOM lifecycle assistant templates', () => {
  it('publishes nine unique, independently parseable Assistant templates', () => {
    const packageJson = require('../../package.json') as { version: string }
    expect(BOM_LIFECYCLE_TEMPLATE_MANIFEST_VERSION).toBe(packageJson.version)
    expect(BOM_LIFECYCLE_TEMPLATE_CACHE_MAX_ENTRIES).toBe(16)
    expect(bomLifecycleTemplates).toHaveLength(9)
    expect(new Set(BOM_LIFECYCLE_TEMPLATE_KEYS).size).toBe(9)
    expect(bomLifecycleTemplates.filter((template) => template.default).map((template) => template.key)).toEqual(['bom-lifecycle-orchestrator'])
    for (const template of bomLifecycleTemplates) {
      expect(template.manifest).toEqual({ schemaVersion: 2, version: packageJson.version })
      expect(() => parse(template.dslContent ?? '')).not.toThrow()
    }
  })

  it('exposes a catalog template provider with memoized scenario resolution and bounded cache eviction', () => {
    const packageJson = require('../../package.json') as { version: string }
    expect(bomLifecycleTemplateProvider.kind).toBe('catalog')

    const mockedWithPolicy = withExecutionOutputPolicy as jest.MockedFunction<typeof withExecutionOutputPolicy>
    mockedWithPolicy.mockClear()

    const ctx = { config: { applicationScenario: '缓存测试场景A' } } as never
    const firstList = bomLifecycleTemplateProvider.listTemplates(ctx) as ReturnType<typeof buildBomLifecycleTemplates>
    expect(mockedWithPolicy).toHaveBeenCalledTimes(9)

    // Repeated listTemplates and resolveTemplate reuse the memoized entry.
    const secondList = bomLifecycleTemplateProvider.listTemplates(ctx) as ReturnType<typeof buildBomLifecycleTemplates>
    expect(mockedWithPolicy).toHaveBeenCalledTimes(9)
    for (const key of BOM_LIFECYCLE_TEMPLATE_KEYS) {
      const resolved = bomLifecycleTemplateProvider.resolveTemplate(ctx, `  ${key}  `) as ReturnType<typeof buildBomLifecycleTemplates>[number]
      expect(resolved.key).toBe(key)
      expect(resolved.manifest).toEqual({ schemaVersion: 2, version: packageJson.version })
      if (!key.includes('operations')) {
        expect(resolved.dslContent).toContain('缓存测试场景A')
      }
    }
    expect(mockedWithPolicy).toHaveBeenCalledTimes(9)

    // Mutating returned array or shallow template object must not affect subsequent calls.
    firstList[0].title = 'MUTATED'
    firstList.pop()
    expect(secondList).toHaveLength(9)
    expect((bomLifecycleTemplateProvider.resolveTemplate(ctx, BOM_LIFECYCLE_TEMPLATE_KEYS[0]) as { title?: unknown }).title).not.toBe('MUTATED')

    // Unknown keys fail fast.
    expect(() => bomLifecycleTemplateProvider.resolveTemplate(ctx, 'non-existent-template')).toThrow(
      "Unknown BOM lifecycle assistant template 'non-existent-template'"
    )

    // Fill beyond BOM_LIFECYCLE_TEMPLATE_CACHE_MAX_ENTRIES (16) and confirm oldest scenario was evicted.
    mockedWithPolicy.mockClear()
    for (let i = 1; i <= BOM_LIFECYCLE_TEMPLATE_CACHE_MAX_ENTRIES + 1; i++) {
      bomLifecycleTemplateProvider.listTemplates({ config: { applicationScenario: `缓存场景-${i}` } } as never)
    }
    expect(mockedWithPolicy).toHaveBeenCalledTimes((BOM_LIFECYCLE_TEMPLATE_CACHE_MAX_ENTRIES + 1) * 9)

    // Re-reading scenario 1 must miss the cache (evicted because size is capped at 16).
    mockedWithPolicy.mockClear()
    bomLifecycleTemplateProvider.listTemplates({ config: { applicationScenario: '缓存场景-1' } } as never)
    expect(mockedWithPolicy).toHaveBeenCalledTimes(9)
  })

  it('projects one Assistant identity and opener-question contract into catalog, DSL and Studio features', () => {
    for (const template of bomLifecycleTemplates) {
      const dsl = parse(template.dslContent ?? '') as ParsedDsl
      const prompts = template.startPrompts ?? []
      const primaryAgent = dsl.nodes.find((node) => node.type === 'agent' && node.key === dsl.team.agent.key)

      expect(dsl.team.name).toBe(template.key)
      expect(dsl.team.title).toBe(template.title)
      expect(dsl.team.description).toBe(template.description)
      expect(dsl.team.avatar).toEqual(template.avatar)
      expect(dsl.team.features?.opener).toEqual({
        enabled: true,
        message: '',
        questions: prompts
      })
      expect(prompts.length).toBeGreaterThan(0)
      expect(prompts.length).toBeLessThanOrEqual(10)
      expect(new Set(prompts).size).toBe(prompts.length)
      expect(primaryAgent).toBeDefined()
      expect(template.targetApps).toEqual(['xpert', 'data-xpert'])
      expect(template.targetAppMeta?.xpert).toMatchObject({
        types: ['assistant-template', 'business-assistant'],
        capabilities: template.targetAppMeta?.['data-xpert']?.capabilities,
        requiredPlugins: template.targetAppMeta?.['data-xpert']?.requiredPlugins,
      })
      expect(dsl.team.copilotModel).toBeNull()
      const role = template.targetAppMeta?.['data-xpert']?.defaultConfig?.['role']
      expect(dsl.team.options.suggestedAppRoles).toEqual([
        { pluginName: BOM_LIFECYCLE_PLUGIN_NAME, appName: 'bom-lifecycle', roleKey: role },
      ])
      expect(directProviders(dsl, dsl.team.agent.key)).toContain('agent-outbox')
      expect(primaryAgent?.entity.prompt).toContain('send_notification')
    }
  })

  it.each([
    ['bom-lifecycle-case-operations-manager', BOM_LIFECYCLE_AGENT_KEYS.caseOperationsManager, BOM_CASE_OPERATIONS_FEATURE, BOM_CASE_OPERATIONS_MIDDLEWARE_NAME, 'case_operations_manager', '3'],
    ['bom-lifecycle-operations-executive-analyst', BOM_LIFECYCLE_AGENT_KEYS.operationsExecutiveAnalyst, BOM_OPERATIONS_ANALYTICS_FEATURE, BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME, 'operations_executive_analyst', '4']
  ])('keeps %s isolated to its exact operations capability', (key, agentKey, feature, provider, role, version) => {
    const { template, dsl } = templateDsl(key)
    const target = template.targetAppMeta?.['data-xpert']
    expect(target?.capabilities).toEqual([feature])
    expect(target?.defaultConfig).toMatchObject({ role })
    expect(dsl.team.version).toBe(version)
    expect(dsl.nodes.filter((node) => node.type === 'agent').map((node) => node.key)).toEqual([agentKey])
    expect(directProviders(dsl, agentKey)).toEqual([provider, 'agent-outbox'])
    expect(directProviders(dsl, agentKey)).not.toEqual(expect.arrayContaining([
      BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME, BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME,
      BOM_ENGINEERING_MIDDLEWARE_NAME, BOM_COMMERCIAL_MIDDLEWARE_NAME, BOM_FULFILLMENT_MIDDLEWARE_NAME
    ]))
  })

  it('gives the operations analyst an explicit conversational metric contract', () => {
    const { template, dsl } = templateDsl('bom-lifecycle-operations-executive-analyst')
    const prompt = dsl.nodes.find((node) => node.key === BOM_LIFECYCLE_AGENT_KEYS.operationsExecutiveAnalyst)?.entity.prompt
    expect(prompt).toContain('operations_query_common_metrics')
    expect(prompt).toContain('operations_metric_drilldown')
    expect(prompt).toContain('最近30天')
    expect(prompt).toContain('不生成模拟指标')
    expect(template.startPrompts).toHaveLength(5)
  })

  it.each([
    {
      key: 'bom-lifecycle-bom-engineer', agentKey: BOM_LIFECYCLE_AGENT_KEYS.bom, role: 'bom_engineer',
      version: '45', features: [DOCUMENT_BOM_ENGINEERING_FEATURE, BOM_REQUIREMENT_BASELINE_FEATURE, BOM_PBOM_CONFIGURATION_FEATURE, BOM_ENGINEERING_FEATURE, BOM_SALES_INQUIRY_FEATURE, BOM_COMPONENT_SUBSTITUTION_POLICY_READ_FEATURE],
      providers: [DOCUMENT_ENGINEERING_MIDDLEWARE, BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME, BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME, BOM_ENGINEERING_MIDDLEWARE_NAME, BOM_SALES_INQUIRY_MIDDLEWARE_NAME],
      requiredPlugins: [BOM_LIFECYCLE_PLUGIN_NAME, '@xpert-ai/plugin-loop-guard']
    },
    {
      key: 'bom-lifecycle-commercial-engineer', agentKey: BOM_LIFECYCLE_AGENT_KEYS.commercial, role: 'commercial_engineer',
      version: '10', features: [BOM_COMMERCIAL_FEATURE], providers: [BOM_COMMERCIAL_MIDDLEWARE_NAME],
      requiredPlugins: [BOM_LIFECYCLE_PLUGIN_NAME]
    },
    {
      key: 'bom-lifecycle-fulfillment-coordinator', agentKey: BOM_LIFECYCLE_AGENT_KEYS.fulfillment, role: 'fulfillment_coordinator',
      version: '11', features: [BOM_FULFILLMENT_FEATURE], providers: [BOM_FULFILLMENT_MIDDLEWARE_NAME],
      requiredPlugins: [BOM_LIFECYCLE_PLUGIN_NAME]
    }
  ])('keeps $key directly connected only to common Case and role middleware', ({ key, agentKey, role, version, features, providers, requiredPlugins }) => {
    const { template, dsl } = templateDsl(key)
    const target = template.targetAppMeta?.['data-xpert']
    const expectedFeatures = [
      BOM_LIFECYCLE_FEATURE,
      BOM_LIFECYCLE_WORKBENCH_FEATURE,
      BOM_CASE_DOCUMENTS_FEATURE,
      BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
      ...features
    ]

    expect(target?.requiredPlugins).toEqual(requiredPlugins)
    expect(target?.capabilities).toEqual(expectedFeatures)
    expect(target?.defaultConfig).toMatchObject({ assistantKind: 'business-assistant', managedBy: 'data-xpert', role })
    expect(dsl.team.options.dataXpert.requiredCapabilities).toEqual(expectedFeatures)
    expect(dsl.team.version).toBe(version)
    expect(dsl.team.avatar).toEqual(template.avatar)
    const roleAgent = dsl.nodes.find((node) => node.key === agentKey)
    expect(roleAgent?.entity.avatar).toEqual(template.avatar)
    expect(roleAgent?.entity.parameters).toEqual(FLOW_NODE_EXECUTION_PARAMETERS)
    expect(roleAgent?.entity.prompt).toContain('<optional_flow_node_execution_contract>')
    expect(directProviders(dsl, agentKey)).toEqual([
      ...providers.filter((provider) => provider === DOCUMENT_ENGINEERING_MIDDLEWARE),
      BOM_CASE_COORDINATION_MIDDLEWARE_NAME,
      BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
      ...providers.filter((provider) => provider !== DOCUMENT_ENGINEERING_MIDDLEWARE),
      'agent-outbox',
      ...(role === 'bom_engineer' ? ['knowledgebase-tools', 'bom_lifecycle_conflict_investigation_middleware'] : [])
    ])
    expect(directProviders(dsl, agentKey)).not.toContain('bom_lifecycle.middleware')
  })

  it('keeps the standalone Inquiry Assistant limited to source intake without an Evidence Specialist', () => {
    const { template, dsl } = templateDsl('bom-lifecycle-inquiry-engineer')
    const target = template.targetAppMeta?.['data-xpert']
    const inquiry = dsl.nodes.find((node) => node.key === BOM_LIFECYCLE_AGENT_KEYS.inquiry)
    const evidence = dsl.nodes.find((node) => node.key === BOM_LIFECYCLE_AGENT_KEYS.requirementEvidence)

    expect(target?.capabilities).toEqual([
      BOM_LIFECYCLE_FEATURE,
      BOM_LIFECYCLE_WORKBENCH_FEATURE,
      BOM_CASE_DOCUMENTS_FEATURE,
      BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
      DOCUMENT_BOM_INTAKE_FEATURE,
      BOM_REQUIREMENT_BASELINE_FEATURE,
      BOM_SALES_INQUIRY_FEATURE
    ])
    expect(target?.requiredPlugins).toEqual([BOM_LIFECYCLE_PLUGIN_NAME])
    expect(dsl.team.version).toBe('28')
    expect(inquiry?.entity.options).toMatchObject({ fileUnderstanding: { enabled: false } })
    expect(inquiry?.entity.prompt).not.toContain('CASE_MANIFEST')
    expect(inquiry?.entity.prompt).toContain('{{#documentBomExecution}}')
    expect(dsl.team.avatar).toEqual(template.avatar)
    expect(inquiry?.entity.avatar).toEqual(template.avatar)
    expect(inquiry?.entity.parameters).toEqual(FLOW_NODE_EXECUTION_PARAMETERS)
    expect(directProviders(dsl, BOM_LIFECYCLE_AGENT_KEYS.inquiry)).toEqual([
      DOCUMENT_INTAKE_MIDDLEWARE,
      BOM_CASE_COORDINATION_MIDDLEWARE_NAME,
      BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
      BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME,
      BOM_SALES_INQUIRY_MIDDLEWARE_NAME,
      'agent-outbox'
    ])
    expect(evidence).toBeUndefined()
    expect(inquiry?.entity.prompt).not.toContain('Agent_RequirementEvidenceSpecialist')
    expect(dsl.connections).not.toContainEqual(expect.objectContaining({
      type: 'agent', from: BOM_LIFECYCLE_AGENT_KEYS.inquiry, to: BOM_LIFECYCLE_AGENT_KEYS.requirementEvidence
    }))
  })

  it('keeps the Requirement Evidence Specialist only inside the BOM Engineering Assistant', () => {
    const { dsl } = templateDsl('bom-lifecycle-bom-engineer')
    const evidence = dsl.nodes.find((node) => node.key === BOM_LIFECYCLE_AGENT_KEYS.requirementEvidence)
    const primaryNoticeMiddleware = dsl.nodes.find((node) => node.key === 'Middleware_TechnicalNoticeInterpretation')

    expect(evidence?.type).toBe('agent')
    expect(dsl.connections).toContainEqual(expect.objectContaining({
      type: 'agent',
      from: BOM_LIFECYCLE_AGENT_KEYS.bom,
      to: BOM_LIFECYCLE_AGENT_KEYS.requirementEvidence
    }))
    expect(directProviders(dsl, BOM_LIFECYCLE_AGENT_KEYS.requirementEvidence)).toEqual([
      BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME,
      BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
      'LoopGuardMiddleware',
      'knowledgebase-tools'
    ])
    expect(primaryNoticeMiddleware).toBeUndefined()
    expect(dsl.nodes.some(node => node.entity.provider === BOM_TECHNICAL_NOTICE_INTERPRETATION_MIDDLEWARE_NAME)).toBe(false)
  })

  it('shares one governed image viewer between the BOM leader and both evidence specialists', () => {
    const { dsl } = templateDsl('bom-lifecycle-bom-engineer')
    const imageNodes = dsl.nodes.filter((node) => node.entity.provider === 'knowledgebase-tools')

    expect(imageNodes).toHaveLength(1)
    const [imageNode] = imageNodes
    expect(imageNode.entity).toMatchObject({
      required: true,
      options: { tools: ['knowledge_document_view_images'] }
    })
    const imageConnections = dsl.connections.filter((connection) => connection.to === imageNode.key)
    const agentKeys = [BOM_LIFECYCLE_AGENT_KEYS.bom, BOM_LIFECYCLE_AGENT_KEYS.requirementEvidence, DOCUMENT_EVIDENCE_AGENT]
    expect(imageConnections).toHaveLength(agentKeys.length)
    expect(imageConnections.map((connection) => connection.from).sort()).toEqual([...agentKeys].sort())
    for (const agentKey of agentKeys) {
      expect(directProviders(dsl, agentKey).filter((provider) => provider === 'knowledgebase-tools')).toHaveLength(1)
    }
    expect(directProviders(dsl, DOCUMENT_EVIDENCE_AGENT)).toEqual([
      DOCUMENT_EVIDENCE_MIDDLEWARE, 'knowledgebase-tools', 'LoopGuardMiddleware'
    ])

    const nodeKeys = new Set(dsl.nodes.map((node) => node.key))
    expect(nodeKeys.size).toBe(dsl.nodes.length)
    expect(new Set(dsl.connections.map((connection) => `${connection.type}/${connection.from}/${connection.to}`)).size).toBe(dsl.connections.length)
    for (const connection of dsl.connections) {
      expect(nodeKeys.has(connection.from)).toBe(true)
      expect(nodeKeys.has(connection.to)).toBe(true)
    }
    for (const key of Object.keys(dsl.team.options.workflow)) {
      expect(nodeKeys.has(key)).toBe(true)
    }
  })

  it('keeps the standalone Sales Inquiry Assistant limited to sales intake and parameters', () => {
    const { template, dsl } = templateDsl('bom-lifecycle-sales-inquiry-coordinator')
    const target = template.targetAppMeta?.['data-xpert']
    const agent = dsl.nodes.find((node) => node.key === BOM_LIFECYCLE_AGENT_KEYS.salesInquiry)
    expect(target?.capabilities).toEqual([
      BOM_LIFECYCLE_FEATURE,
      BOM_LIFECYCLE_WORKBENCH_FEATURE,
      BOM_CASE_DOCUMENTS_FEATURE,
      BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
      BOM_SALES_INQUIRY_FEATURE
    ])
    expect(dsl.team.version).toBe('7')
    expect(agent?.entity.avatar).toEqual(template.avatar)
    expect(agent?.entity.parameters).toEqual(FLOW_NODE_EXECUTION_PARAMETERS)
    expect(directProviders(dsl, BOM_LIFECYCLE_AGENT_KEYS.salesInquiry)).toEqual([
      BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
      BOM_SALES_INQUIRY_MIDDLEWARE_NAME,
      'agent-outbox'
    ])
  })

  it('builds the Orchestrator without embedded business Agents or business write Middleware', () => {
    const { template, dsl } = templateDsl('bom-lifecycle-orchestrator')
    const target = template.targetAppMeta?.['data-xpert']
    const agents = dsl.nodes.filter((node) => node.type === 'agent')
    const parent = agents.find((node) => node.key === BOM_LIFECYCLE_AGENT_KEYS.orchestrator)
    const roleAgents = [
      BOM_LIFECYCLE_AGENT_KEYS.salesInquiry,
      BOM_LIFECYCLE_AGENT_KEYS.inquiry,
      BOM_LIFECYCLE_AGENT_KEYS.bom,
      BOM_LIFECYCLE_AGENT_KEYS.commercial,
      BOM_LIFECYCLE_AGENT_KEYS.fulfillment
    ]

    expect(dsl.team.version).toBe('51')
    expect(dsl.team.avatar).toEqual(template.avatar)
    expect(dsl.team.agent.key).toBe(BOM_LIFECYCLE_AGENT_KEYS.orchestrator)
    expect(agents.map((node) => node.key)).toEqual([BOM_LIFECYCLE_AGENT_KEYS.orchestrator])
    expect(target?.capabilities).toEqual(expect.arrayContaining([
      BOM_CASE_DOCUMENTS_FEATURE,
      BOM_SALES_INQUIRY_FEATURE,
      BOM_REQUIREMENT_BASELINE_FEATURE,
      BOM_PBOM_CONFIGURATION_FEATURE,
      BOM_ENGINEERING_FEATURE,
      BOM_COMMERCIAL_FEATURE
    ]))
    expect(target?.capabilities).not.toContain(BOM_FULFILLMENT_FEATURE)
    expect(dsl.team.options.dataXpert.requiredCapabilities).not.toContain(BOM_FULFILLMENT_FEATURE)
    expect(target?.requiredPlugins).toEqual([BOM_LIFECYCLE_PLUGIN_NAME, '@xpert-ai/plugin-loop-guard'])
    expect(template.dependencies?.plugins).toEqual(target?.requiredPlugins)
    expect(parent?.entity.prompt).toContain('不直接执行 PBOM、技术 BOM、报价、合同或报产写操作')
    expect(parent?.entity.avatar).toEqual(template.avatar)
    expect(parent?.entity.prompt).toContain('Router 和终点由确定性流程系统处理')
    expect(parent?.entity.prompt).toContain('external Xpert')
    expect(parent?.entity.prompt).toContain('required=true')
    expect(parent?.entity.prompt).toContain('不得只输出委派参数')
    expect(parent?.entity.prompt).toContain('flowExecution')
    expect(directProviders(dsl, BOM_LIFECYCLE_AGENT_KEYS.orchestrator)).toEqual([
      BOM_CASE_COORDINATION_MIDDLEWARE_NAME,
      BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
      BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME,
      'LoopGuardMiddleware',
      'agent-outbox'
    ])
    expect(directProviders(dsl, BOM_LIFECYCLE_AGENT_KEYS.orchestrator)).not.toEqual(expect.arrayContaining([
      BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME,
      BOM_ENGINEERING_MIDDLEWARE_NAME,
      BOM_COMMERCIAL_MIDDLEWARE_NAME,
      BOM_FULFILLMENT_MIDDLEWARE_NAME,
      BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME
    ]))

    for (const agentKey of [...roleAgents, BOM_LIFECYCLE_AGENT_KEYS.requirementEvidence]) {
      expect(agents.find((node) => node.key === agentKey)).toBeUndefined()
      expect(dsl.connections).not.toContainEqual(expect.objectContaining({ type: 'agent', to: agentKey }))
      expect(directProviders(dsl, agentKey)).toEqual([])
    }
  })

  it('keeps the base-data Assistant for domain maintenance without feature proposal preparation', () => {
    const { template, dsl } = templateDsl(BOM_BASE_DATA_ADMINISTRATOR_TEMPLATE_KEY)
    const target = template.targetAppMeta?.['data-xpert']
    const agent = dsl.nodes.find((node) => node.type === 'agent')

    expect(template.default).toBe(false)
    expect(target?.requiredPlugins).toEqual([BOM_LIFECYCLE_PLUGIN_NAME])
    expect(target?.capabilities).toEqual(BOM_MASTER_DATA_FEATURES)
    expect(dsl.team.options.dataXpert.requiredCapabilities).toEqual(BOM_MASTER_DATA_FEATURES)
    expect(dsl.team.version).toBe('16')
    expect(dsl.team.avatar).toEqual(template.avatar)
    expect(agent?.entity.avatar).toEqual(template.avatar)
    expect(directProviders(dsl, agent?.key ?? '')).toEqual([...BOM_MASTER_DATA_MIDDLEWARE_NAMES, 'agent-outbox'])
    expect(dsl.nodes.some(node => node.entity.provider === 'bom_lifecycle_feature_evolution_draft_middleware')).toBe(false)
    expect(agent?.entity.prompt).toContain('expectedRevision')
    expect(agent?.entity.prompt).toContain('明确确认')
  })

  it('builds every scenario-aware Assistant from one application scenario value', () => {
    const templates = buildBomLifecycleTemplates('人形机器人电驱')
    const scenarioAwareKeys = [
      'bom-lifecycle-sales-inquiry-coordinator',
      'bom-lifecycle-inquiry-engineer',
      'bom-lifecycle-bom-engineer',
      'bom-lifecycle-commercial-engineer',
      'bom-lifecycle-fulfillment-coordinator',
      'bom-lifecycle-orchestrator',
      BOM_BASE_DATA_ADMINISTRATOR_TEMPLATE_KEY
    ]

    for (const key of scenarioAwareKeys) {
      const template = templates.find((item) => item.key === key)
      expect(template?.dslContent).toContain('人形机器人电驱')
      expect(template?.dslContent).not.toContain('汽车零部件')
    }

    const baseData = templates.find((item) => item.key === BOM_BASE_DATA_ADMINISTRATOR_TEMPLATE_KEY)
    expect(baseData?.startPrompts).toContain('请为新的人形机器人电驱产品族建立超级 BOM 草稿。')
  })
})

 it('injects the shared configurable policy into every primary and delegated agent', () => {
  for (const instructions of [DEFAULT_AGENT_OUTPUT_INSTRUCTIONS, '仅输出简短执行回执和失败项。']) {
    const templates = buildBomLifecycleTemplates(undefined, instructions)
    expect(templates).toHaveLength(BOM_LIFECYCLE_TEMPLATE_KEYS.length)
    for (const template of templates) {
      const dsl = parse(template.dslContent!) as ParsedDsl
      const policy = dsl.nodes.find(n => n.entity.provider === EXECUTION_OUTPUT_MIDDLEWARE)!
      expect(policy).toBeDefined()
      for (const agent of dsl.nodes.filter(n => n.type === 'agent')) {
        expect(agent.entity.prompt).toContain(instructions)
        expect(agent.entity.prompt.match(/<bom-execution-output-policy>/g)).toHaveLength(1)
        expect(dsl.connections.filter(c => c.from === agent.key && c.to === policy.key)).toHaveLength(1)
      }
    }
  }
})
