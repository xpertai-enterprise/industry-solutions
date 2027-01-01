import { BOM_PUBLIC_TOOL_PRESENTATION_CATALOG } from './agent/core/tool-display-metadata'
import { BOM_LIFECYCLE_APP_ROLES } from './app-roles'
import { bomLifecycleApp } from './bom-lifecycle.app'
import { BOM_LIFECYCLE_PLUGIN_NAME } from './constants'
import { bomLifecyclePermissions } from './permissions'
import { BOM_PROJECT_TYPES } from './project-type'
import { BOM_SOP_SERVICE_ROLE, BOM_SOP_SERVICE_SLOT, BOM_SOP_SPECS } from './sop-pipeline/definition'
import { BOM_LIFECYCLE_PROJECT_PIPELINES } from './sop-pipeline/directory'

interface GovernanceLocalizedText {
  en_US: string
  zh_Hans?: string
}

export interface PlatformGovernancePayload {
  schemaVersion: 1
  appSetup: {
    appName: string
    pluginName: string
    displayName: GovernanceLocalizedText
    scope: string
    assistantSuiteVersion: string
    coordinator: {
      key: string
      templateKey: string
      primaryAgentKey: string
      title: GovernanceLocalizedText
    }
    roles: Array<{
      key: string
      templateKey: string
      primaryAgentKey: string
      title: GovernanceLocalizedText
      kind: 'role' | 'standalone'
    }>
    pluginDependencies: Array<{
      name: string
      version?: string
      purpose: GovernanceLocalizedText
      required: boolean
    }>
    systemIntegrations: Array<{
      key: string
      kind: string
      provider: string
      optional: boolean
      label: GovernanceLocalizedText
      description: GovernanceLocalizedText
    }>
    organizationSetup: Array<{
      key: string
      kind: 'approvers' | 'members'
      label: GovernanceLocalizedText
      projectRoles?: string[]
      optional?: boolean
    }>
    modelBindingPolicy: {
      copilotModel: string | null
      primaryRequired: boolean
      summary: GovernanceLocalizedText
    }
  }
  roles: Array<{
    key: string
    title: GovernanceLocalizedText
    description: GovernanceLocalizedText
    kind: 'coordinator' | 'business_role' | 'standalone'
    readOnly?: boolean
    requiredFeatures: string[]
    managedTools: Array<{
      provider: string
      tools: string[]
    }>
    views: Array<{
      viewKey: string
      pages: Array<{
        pageKey: string
        projection?: string
        actions: string[]
        filePurposes?: string[]
      }>
    }>
    landing: {
      viewKey: string
      pageKey: string
    }
  }>
  sops: Array<{
    sopKey: string
    definitionKey: string
    version: string
    templateRef: string
    title: GovernanceLocalizedText
    description: GovernanceLocalizedText
    executionAuthority: 'platform'
    stages: Array<{ key: string; label: GovernanceLocalizedText; order: number }>
    assistantSlots: Array<{ slot: string; roleKey: string; label: GovernanceLocalizedText }>
    humanGates: string[]
    routers: Array<{ key: string; label: GovernanceLocalizedText; outcomes: string[] }>
    nodes: Array<{
      key: string
      label: GovernanceLocalizedText
      kind: 'work' | 'router' | 'human_gate' | 'terminal'
      stageKey: string
      executorSlot?: string
      executorRole?: string
      executorKind?: 'assistant' | 'service'
      outcomes?: string[]
      foldIntoApproval?: string
      disposition?: string
    }>
    edges: Array<{ from: string; to: string; outcome?: string }>
    entrypoints: Array<{ assistant: string; label: GovernanceLocalizedText }>
  }>
  projectTypes: Array<{
    key: string
    title: GovernanceLocalizedText
    bindingKind: 'entity' | 'project'
    providerKey?: string
    parameters: Array<{
      key: string
      type: string
      title: GovernanceLocalizedText
      description: GovernanceLocalizedText
      defaultValue: string | number | boolean
      constraints?: string
    }>
  }>
  notificationsSafety: {
    outbox: {
      middlewareProvider: string
      toolName: string
      connectedAssistantCount: number
      totalAssistantCount: number
      connectedAssistants: Array<{ key: string; title: GovernanceLocalizedText }>
      titleMaxLength: number
      messageMaxLength: number
      defaultChannel: 'in_app'
      externalChannelsEnabled: boolean
      policySummary: GovernanceLocalizedText
    }
    toolPresentation: {
      whitelistCount: number
      samples: Array<{
        toolName: string
        title: GovernanceLocalizedText
        exposedFields: string[]
        hiddenFields: string[]
        rawPreview: string
        publicPreview: string
      }>
    }
    permissions: {
      integrations: Array<{ service: string; operations: string[] }>
      runtimeCapabilities: Array<{ id: string; category: string; operations: string[] }>
    }
  }
}

const ROLE_DESCRIPTIONS: Record<string, GovernanceLocalizedText> = {
  orchestrator: {
    zh_Hans: '读取流程投影、委派 5 个业务角色助手并汇总回执；严格只读隔离，不直接写入任何领域产物。',
    en_US: 'Reads workflow projections, delegates to five business roles, and stays strictly read-only.'
  },
  sales_inquiry_coordinator: {
    zh_Hans: '受理销售技术征询、采集客户上下文与参数，并提交必填项确认。',
    en_US: 'Intakes sales inquiries, captures customer parameters, and submits confirmations.'
  },
  inquiry_engineer: {
    zh_Hans: '负责资料登记、产品分类、技术偏差复核、技术协议草稿与需求基线准备。',
    en_US: 'Handles source intake, classification, deviation review, agreements, and baselines.'
  },
  bom_engineer: {
    zh_Hans: '执行特征与 PBOM 匹配、配置投影差异复核、新物料申请及技术 BOM 校验锁定。',
    en_US: 'Matches PBOMs, reviews configuration differences, requests materials, and locks technical BOMs.'
  },
  commercial_engineer: {
    zh_Hans: '基于锁定技术 BOM 与价格表编制成本核算修订与客户报价单。',
    en_US: 'Builds costing revisions and customer quotations from locked technical BOMs.'
  },
  fulfillment_coordinator: {
    zh_Hans: '准备合同包与报产移交单，严禁宣称未核实的外部签署或 ERP/MES 接收。',
    en_US: 'Prepares contract packages and production handoffs without claiming unverified external receipts.'
  },
  base_data_administrator: {
    zh_Hans: '独立维护四层知识库、超级 BOM、标准 PBOM、物料目录、价格表、替代规则与组织规则版本。',
    en_US: 'Governs knowledge layers, Super BOMs, PBOMs, catalogs, prices, substitution policies, and rules.'
  },
  case_operations_manager: {
    zh_Hans: '管理组织级 Case 队列、SLA 告警与运营审计，不修改工程领域产物。',
    en_US: 'Manages organization Case queues, SLAs, alerts, and operational audit without mutating domain artifacts.'
  },
  operations_executive_analyst: {
    zh_Hans: '只读查询运营指标、趋势对比与 Case 下钻分析。',
    en_US: 'Provides read-only operations metrics, comparisons, and Case drilldowns.'
  }
}

const STANDALONE_ROLE_KEYS = new Set(['base_data_administrator', 'case_operations_manager', 'operations_executive_analyst'])
const READ_ONLY_ROLE_KEYS = new Set(['orchestrator', 'operations_executive_analyst'])

const PLUGIN_DEPENDENCY_PURPOSES: Record<string, GovernanceLocalizedText> = {
  '@xpert-ai/plugin-loop-guard': {
    zh_Hans: '保护多轮工具调用与子助手委派，避免陷入无效循环。',
    en_US: 'Guards multi-turn tool calls and delegations against runaway loops.'
  }
}

function asLocalized(value: unknown, fallback: string): GovernanceLocalizedText {
  if (typeof value === 'string') return { en_US: value, zh_Hans: value }
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>
    const en = typeof rec['en_US'] === 'string' ? rec['en_US'] : fallback
    const zh = typeof rec['zh_Hans'] === 'string' ? rec['zh_Hans'] : en
    return { en_US: en, zh_Hans: zh }
  }
  return { en_US: fallback, zh_Hans: fallback }
}

function capabilityCategory(capabilityId: string): string {
  if (capabilityId.startsWith('platform.project.pipeline')) return 'Pipeline'
  if (capabilityId.startsWith('platform.project.')) return 'Project'
  if (capabilityId.startsWith('platform.assistant_task')) return 'Assistant'
  if (capabilityId.startsWith('platform.workspace.files')) return 'Files'
  if (capabilityId.startsWith('platform.knowledge')) return 'Knowledge'
  if (capabilityId.startsWith('platform.agent-evolution')) return 'Evolution'
  return 'Platform'
}

function sampleForTool(toolName: string, rawPreview: string, publicPreview: string, hiddenFields: string[]) {
  const entry = BOM_PUBLIC_TOOL_PRESENTATION_CATALOG.find((item) => item.toolName === toolName)
  return {
    toolName,
    title: entry ? { en_US: entry.title.en_US, zh_Hans: entry.title.zh_Hans } : { en_US: toolName, zh_Hans: toolName },
    exposedFields: entry ? [...new Set([...entry.allowedInputKeys, ...entry.allowedOutputKeys])] : [],
    hiddenFields,
    rawPreview,
    publicPreview
  }
}

/**
 * Builds the read-only `table: 'platform_governance'` snapshot for Application Management
 * strictly from live plugin, role, SOP, tool-display, and permission declarations.
 */
export function buildPlatformGovernancePayload(): PlatformGovernancePayload {
  const appConfig = bomLifecycleApp.appConfig
  const suite = appConfig.assistantSuite

  const coordinator = {
    key: 'orchestrator',
    templateKey: appConfig.assistantTemplateKey,
    primaryAgentKey: suite.coordinatorAgentKey,
    title: { en_US: 'BOM Lifecycle Coordinator', zh_Hans: 'BOM 全流程协同助手' }
  }

  const suiteRoles = [
    ...suite.roles.map((role) => ({
      key: role.key,
      templateKey: role.templateKey,
      primaryAgentKey: role.primaryAgentKey,
      title: asLocalized(role.title, role.key),
      kind: 'role' as const
    })),
    ...(suite.standaloneAssistants ?? []).map((assistant) => ({
      key: assistant.key,
      templateKey: assistant.templateKey,
      primaryAgentKey: assistant.primaryAgentKey,
      title: asLocalized(assistant.title, assistant.key),
      kind: 'standalone' as const
    }))
  ]

  const assistantTitleByKey = new Map<string, GovernanceLocalizedText>([
    ['primary', coordinator.title],
    [coordinator.key, coordinator.title],
    ...suiteRoles.map((role): [string, GovernanceLocalizedText] => [role.key, role.title])
  ])

  const roles: PlatformGovernancePayload['roles'] = BOM_LIFECYCLE_APP_ROLES.map((role) => {
    const groupedTools = new Map<string, string[]>()
    for (const grant of role.access.tools) {
      const list = groupedTools.get(grant.provider) ?? []
      list.push(grant.toolName)
      groupedTools.set(grant.provider, list)
    }

    const kind = role.key === 'orchestrator'
      ? 'coordinator'
      : STANDALONE_ROLE_KEYS.has(role.key)
        ? 'standalone'
        : 'business_role'

    return {
      key: role.key,
      title: asLocalized(role.title, role.key),
      description: ROLE_DESCRIPTIONS[role.key] ?? asLocalized(role.title, role.key),
      kind,
      ...(READ_ONLY_ROLE_KEYS.has(role.key) ? { readOnly: true } : {}),
      requiredFeatures: [...role.requiredFeatures],
      managedTools: [...groupedTools.entries()].map(([provider, tools]) => ({ provider, tools })),
      views: role.access.views.map((view) => ({
        viewKey: view.viewKey,
        pages: view.pages.map((page) => ({
          pageKey: page.pageKey,
          ...(page.projection ? { projection: page.projection } : {}),
          actions: page.actions.map((action) => action.actionKey),
          ...(page.filePurposes?.length ? { filePurposes: [...page.filePurposes] } : {})
        }))
      })),
      landing: role.access.landing
        ? {
            viewKey: role.access.landing.viewKey,
            pageKey: role.access.landing.pageKey
          }
        : {
            viewKey: role.access.views[0]?.viewKey ?? '',
            pageKey: role.access.views[0]?.pages[0]?.pageKey ?? ''
          }
    }
  })

  const sops: PlatformGovernancePayload['sops'] = BOM_SOP_SPECS.map((spec) => {
    const def = spec.definition
    const slotRoleMap = new Map<string, string>([
      ...spec.assistantSlots.map((slot): [string, string] => [slot.slot, slot.roleKey]),
      [BOM_SOP_SERVICE_SLOT, BOM_SOP_SERVICE_ROLE]
    ])

    const entrypoints = BOM_LIFECYCLE_PROJECT_PIPELINES.entrypoints
      .filter((entry) => entry.sopKeys.includes(spec.sopKey))
      .map((entry) => {
        const assistantKey = 'primary' in entry.assistant ? 'primary' : entry.assistant.memberKey
        return {
          assistant: assistantKey,
          label: assistantTitleByKey.get(assistantKey) ?? { en_US: assistantKey, zh_Hans: assistantKey }
        }
      })

    return {
      sopKey: spec.sopKey,
      definitionKey: spec.definitionKey,
      version: spec.version,
      templateRef: spec.templateRef,
      title: spec.title,
      description: spec.description,
      executionAuthority: 'platform',
      stages: def.stages.map((stage) => ({
        key: stage.key,
        label: asLocalized(stage.label, stage.key),
        order: stage.order
      })),
      assistantSlots: spec.assistantSlots.map((slot) => ({
        slot: slot.slot,
        roleKey: slot.roleKey,
        label: slot.label
      })),
      humanGates: [...spec.humanGates],
      routers: def.nodes
        .filter((node) => node.kind === 'router')
        .map((node) => ({
          key: node.key,
          label: asLocalized(node.label, node.key),
          outcomes: [...node.outcomes]
        })),
      nodes: def.nodes.flatMap((node): PlatformGovernancePayload['sops'][number]['nodes'] => {
        const base = {
          key: node.key,
          label: asLocalized(node.label, node.key),
          stageKey: node.stageKey
        }
        if (node.kind === 'work') {
          return [{
            ...base,
            kind: 'work',
            executorSlot: node.executorSlot,
            executorRole: slotRoleMap.get(node.executorSlot) ?? node.executorSlot,
            executorKind: node.executorSlot === BOM_SOP_SERVICE_SLOT ? 'service' : 'assistant',
            ...(node.presentation?.foldIntoApproval ? { foldIntoApproval: node.presentation.foldIntoApproval } : {})
          }]
        }
        if (node.kind === 'router') {
          return [{ ...base, kind: 'router', outcomes: [...node.outcomes] }]
        }
        if (node.kind === 'human_gate') {
          return [{ ...base, kind: 'human_gate', outcomes: [...node.outcomes] }]
        }
        if (node.kind === 'terminal') {
          return [{ ...base, kind: 'terminal', disposition: node.disposition }]
        }
        return []
      }),
      edges: def.edges.map((edge) => ({
        from: edge.from,
        to: edge.to,
        ...(edge.outcome ? { outcome: edge.outcome } : {})
      })),
      entrypoints
    }
  })

  const projectTypes: PlatformGovernancePayload['projectTypes'] = BOM_PROJECT_TYPES.map((projectType) => {
    const schemaProps = projectType.configuration?.schema?.properties ?? {}
    const parameters = Object.entries(schemaProps).map(([key, rawSchema]) => {
      const prop = rawSchema as Record<string, unknown>
      const enumValues = Array.isArray(prop['enum']) ? prop['enum'].map(String) : undefined
      const constraints = enumValues
        ? enumValues.join(' | ')
        : typeof prop['minimum'] === 'number' && typeof prop['maximum'] === 'number'
          ? `${prop['minimum']}..${prop['maximum']}`
          : prop['type'] === 'boolean'
            ? 'true | false'
            : undefined
      const defaultValue = prop['default']
      return {
        key,
        type: enumValues ? 'enum' : String(prop['type'] ?? 'string'),
        title: asLocalized(prop['title'], key),
        description: asLocalized(prop['description'], key),
        defaultValue: typeof defaultValue === 'string' || typeof defaultValue === 'number' || typeof defaultValue === 'boolean'
          ? defaultValue
          : '',
        ...(constraints ? { constraints } : {})
      }
    })
    return {
      key: projectType.key,
      title: asLocalized(projectType.title, projectType.key),
      bindingKind: projectType.binding.kind,
      ...(projectType.binding.kind === 'entity' ? { providerKey: projectType.binding.providerKey } : {}),
      parameters
    }
  })

  const integrations = bomLifecyclePermissions
    .filter((entry): entry is Extract<typeof entry, { type: 'integration' }> => entry.type === 'integration')
    .map((entry) => ({ service: entry.service, operations: [...(entry.operations ?? [])] }))

  const runtimeCapabilities = bomLifecyclePermissions
    .filter((entry): entry is Extract<typeof entry, { type: 'runtime' }> => entry.type === 'runtime')
    .map((entry) => ({
      id: entry.capability,
      category: capabilityCategory(entry.capability),
      operations: [...entry.operations]
    }))

  const connectedAssistants = [
    { key: coordinator.key, title: coordinator.title },
    ...suiteRoles.map((role) => ({ key: role.key, title: role.title }))
  ]

  return {
    schemaVersion: 1,
    appSetup: {
      appName: bomLifecycleApp.name,
      pluginName: BOM_LIFECYCLE_PLUGIN_NAME,
      displayName: asLocalized(bomLifecycleApp.displayName, bomLifecycleApp.name),
      scope: Array.isArray(appConfig.scope) ? appConfig.scope.join(', ') : appConfig.scope,
      assistantSuiteVersion: suite.version,
      coordinator,
      roles: suiteRoles,
      pluginDependencies: (appConfig.pluginDependencies ?? []).map((dep) => {
        const version = (dep as { pluginName: string; version?: string }).version
        return {
          name: dep.pluginName,
          ...(version ? { version } : {}),
          purpose: PLUGIN_DEPENDENCY_PURPOSES[dep.pluginName] ?? { en_US: dep.pluginName, zh_Hans: dep.pluginName },
          required: true
        }
      }),
      systemIntegrations: (appConfig.systemIntegrations ?? []).map((item) => ({
        key: item.key,
        kind: item.kind,
        provider: item.kind === 'integration'
          ? (Array.isArray(item.provider) ? item.provider.join(', ') : item.provider ?? item.key)
          : item.key,
        optional: Boolean(item.optional),
        label: asLocalized(item.label, item.key),
        description: asLocalized(item.description, item.key)
      })),
      organizationSetup: (appConfig.organizationSetup ?? []).flatMap((field): PlatformGovernancePayload['appSetup']['organizationSetup'] => {
        if (field.kind === 'approvers') {
          return [{
            key: field.key,
            kind: 'approvers',
            label: asLocalized(field.label, field.key),
            projectRoles: [...field.projectRoles]
          }]
        }
        if (field.kind === 'members') {
          return [{
            key: field.key,
            kind: 'members',
            label: asLocalized(field.label, field.key),
            optional: Boolean(field.optional)
          }]
        }
        return []
      }),
      modelBindingPolicy: {
        copilotModel: null,
        primaryRequired: Boolean(appConfig.modelRequirements?.primary),
        summary: {
          zh_Hans: '9 套助手模板均已移除写死模型（copilotModel: null），安装与执行时自动跟随组织主模型或由管理员在应用配置中选择。',
          en_US: 'All 9 templates clear hardcoded models (copilotModel: null) and resolve dynamically from organization primary model selection.'
        }
      }
    },
    roles,
    sops,
    projectTypes,
    notificationsSafety: {
      outbox: {
        middlewareProvider: 'agent-outbox',
        toolName: 'send_notification',
        connectedAssistantCount: connectedAssistants.length,
        totalAssistantCount: connectedAssistants.length,
        connectedAssistants,
        titleMaxLength: 60,
        messageMaxLength: 140,
        defaultChannel: 'in_app',
        externalChannelsEnabled: false,
        policySummary: {
          zh_Hans: '9 套助手均已连接平台内置站内通知中间件 agent-outbox。仅在用户明确要求提醒或异步里程碑/阻断需要关注时调用 send_notification，省略敏感明细。',
          en_US: 'All 9 assistants wire built-in agent-outbox. Only call send_notification for requested reminders or async milestones without sensitive details.'
        }
      },
      toolPresentation: {
        whitelistCount: BOM_PUBLIC_TOOL_PRESENTATION_CATALOG.length,
        samples: [
          sampleForTool(
            'bom_lifecycle_lock_technical_bom',
            '{\n  "caseId": "7d4ac2c7-6c8e-43a5-a8e3-2087fca76e21",\n  "technicalBomId": "tbom-091",\n  "expectedRevision": 7,\n  "changeSummary": "Lock 315kW traction motor TBOM rev 7",\n  "rawRows": [{ "partNo": "M-1001", "costCny": 18240.5, "supplierQuoteRef": "..." }],\n  "internalPromptHash": "sha256:e49a...",\n  "error": "ConflictException: stale revision\\n    at EngineeringLifecycleService.lock (/app/dist/...)"\n}',
            '{\n  "caseId": "7d4ac2c7-6c8e-43a5-a8e3-2087fca76e21",\n  "technicalBomId": "tbom-091",\n  "expectedRevision": 7,\n  "changeSummary": "Lock 315kW traction motor TBOM rev 7",\n  "error": "ConflictException: stale revision"\n}',
            ['rawRows[]', 'componentTree', 'internalPromptHash', 'stackTrace']
          ),
          sampleForTool(
            'bom_lifecycle_run_pbom_match',
            '{\n  "caseId": "7d4ac2c7-6c8e-43a5-a8e3-2087fca76e21",\n  "productLineId": "prod-1",\n  "status": "succeeded",\n  "hitCount": 4,\n  "featureVectors": [0.912, 0.884, "... (384 dims)"],\n  "rawDocumentChunks": ["<full OCR clause omitted>"],\n  "sqlTimingMs": 142\n}',
            '{\n  "caseId": "7d4ac2c7-6c8e-43a5-a8e3-2087fca76e21",\n  "productLineId": "prod-1",\n  "status": "succeeded",\n  "hitCount": 4\n}',
            ['featureVectors[]', 'rawDocumentChunks[]', 'sqlTimingMs']
          )
        ]
      },
      permissions: {
        integrations,
        runtimeCapabilities
      }
    }
  }
}
