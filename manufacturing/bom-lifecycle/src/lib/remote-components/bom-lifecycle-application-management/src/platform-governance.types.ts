export interface LocalizedText {
  en_US: string
  zh_Hans?: string
}

export interface PlatformGovernanceAppSetup {
  appName: string
  pluginName: string
  displayName: LocalizedText
  scope: string
  assistantSuiteVersion: string
  coordinator: {
    key: string
    templateKey: string
    primaryAgentKey: string
    title: LocalizedText
  }
  roles: Array<{
    key: string
    templateKey: string
    primaryAgentKey: string
    title: LocalizedText
    kind: 'role' | 'standalone'
  }>
  pluginDependencies: Array<{
    name: string
    version?: string
    purpose: LocalizedText
    required: boolean
  }>
  systemIntegrations: Array<{
    key: string
    kind: string
    provider: string
    optional: boolean
    label: LocalizedText
    description: LocalizedText
  }>
  organizationSetup: Array<{
    key: string
    kind: 'approvers' | 'members'
    label: LocalizedText
    projectRoles?: string[]
    optional?: boolean
  }>
  modelBindingPolicy: {
    copilotModel: string | null
    primaryRequired: boolean
    summary: LocalizedText
  }
}

export interface PlatformGovernanceRoleMatrixItem {
  key: string
  title: LocalizedText
  description: LocalizedText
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
}

export interface PlatformGovernanceSopNode {
  key: string
  label: LocalizedText
  kind: 'work' | 'router' | 'human_gate' | 'terminal'
  stageKey: string
  executorSlot?: string
  executorRole?: string
  executorKind?: 'assistant' | 'service'
  outcomes?: string[]
  foldIntoApproval?: string
  disposition?: string
}

export interface PlatformGovernanceSopEdge {
  from: string
  to: string
  outcome?: string
}

export interface PlatformGovernanceSopItem {
  sopKey: string
  definitionKey: string
  version: string
  templateRef: string
  title: LocalizedText
  description: LocalizedText
  executionAuthority: 'platform'
  stages: Array<{ key: string; label: LocalizedText; order: number }>
  assistantSlots: Array<{ slot: string; roleKey: string; label: LocalizedText }>
  humanGates: string[]
  routers: Array<{ key: string; label: LocalizedText; outcomes: string[] }>
  nodes: PlatformGovernanceSopNode[]
  edges: PlatformGovernanceSopEdge[]
  entrypoints: Array<{ assistant: string; label: LocalizedText }>
}

export interface PlatformGovernanceProjectTypeItem {
  key: string
  title: LocalizedText
  bindingKind: 'entity' | 'project'
  providerKey?: string
  parameters: Array<{
    key: string
    type: string
    title: LocalizedText
    description: LocalizedText
    defaultValue: string | number | boolean
    constraints?: string
  }>
}

export interface PlatformGovernanceNotificationsSafety {
  outbox: {
    middlewareProvider: string
    toolName: string
    connectedAssistantCount: number
    totalAssistantCount: number
    connectedAssistants: Array<{ key: string; title: LocalizedText }>
    titleMaxLength: number
    messageMaxLength: number
    defaultChannel: 'in_app'
    externalChannelsEnabled: boolean
    policySummary: LocalizedText
  }
  toolPresentation: {
    whitelistCount: number
    samples: Array<{
      toolName: string
      title: LocalizedText
      exposedFields: string[]
      hiddenFields: string[]
      rawPreview: string
      publicPreview: string
    }>
  }
  permissions: {
    integrations: Array<{
      service: string
      operations: string[]
    }>
    runtimeCapabilities: Array<{
      id: string
      category: string
      operations: string[]
    }>
  }
}

export interface PlatformGovernancePayload {
  schemaVersion: 1
  appSetup: PlatformGovernanceAppSetup
  roles: PlatformGovernanceRoleMatrixItem[]
  sops: PlatformGovernanceSopItem[]
  projectTypes: PlatformGovernanceProjectTypeItem[]
  notificationsSafety: PlatformGovernanceNotificationsSafety
}

export function pickText(text: LocalizedText | undefined, locale: 'zh-Hans' | 'en-US'): string {
  if (!text) return ''
  return locale === 'zh-Hans' ? (text.zh_Hans ?? text.en_US) : text.en_US
}

export function parsePlatformGovernance(value: unknown): PlatformGovernancePayload | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (record['schemaVersion'] !== 1) return undefined
  if (!record['appSetup'] || typeof record['appSetup'] !== 'object') return undefined
  if (!Array.isArray(record['roles']) || !Array.isArray(record['sops']) || !Array.isArray(record['projectTypes'])) {
    return undefined
  }
  if (!record['notificationsSafety'] || typeof record['notificationsSafety'] !== 'object') return undefined
  return value as PlatformGovernancePayload
}
