import { Injectable } from '@nestjs/common'
import {
  BOM_CASE_COORDINATION_MIDDLEWARE_NAME,
  BOM_CASE_DOCUMENTS_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
  BOM_COMMERCIAL_FEATURE,
  BOM_COMMERCIAL_MIDDLEWARE_NAME,
  BOM_CONTRACT_VIEW_KEY,
  BOM_ENGINEERING_FEATURE,
  BOM_ENGINEERING_MIDDLEWARE_NAME,
  BOM_FULFILLMENT_FEATURE,
  BOM_FULFILLMENT_MIDDLEWARE_NAME,
  BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY,
  BOM_LIFECYCLE_FLOW_VIEW_KEY,
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_PBOM_CONFIGURATION_FEATURE,
  BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME,
  BOM_PRODUCTION_VIEW_KEY,
  BOM_QUOTATION_VIEW_KEY,
  BOM_REQUIREMENT_BASELINE_FEATURE,
  BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME,
  BOM_SALES_INQUIRY_FEATURE,
  BOM_SALES_INQUIRY_MIDDLEWARE_NAME,
  BOM_TECHNICAL_NOTICE_INTERPRETATION_FEATURE,
} from '../../constants'
import {
  BOM_LIFECYCLE_AGENT_KEYS,
  BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS,
  type BomLifecycleAgentKey,
  type BomLifecycleAssistantTemplateKey
} from '../../assistant/assistant-role.constants'
import {
  bomEngineerRole,
  commercialEngineerRole,
  fulfillmentCoordinatorRole,
  inquiryEngineerRole,
  salesInquiryCoordinatorRole,
  type RoleTemplateDefinition
} from '../../assistant/roles'
import type { FlowExecutionProfileKey, FlowLocalizedText } from '../../domain/flow-template.registry'
import { FLOW_TEMPLATES } from '../../domain/flow/templates'

export type FlowExecutionMode = 'agent_assisted' | 'human' | 'system'
export type FlowExecutionFallbackPolicy = 'human' | 'blocked'

export interface FlowMiddlewareBinding {
  providerKey: string
  mode?: string
}

export interface FlowAssistantAvatar {
  emoji: RoleTemplateDefinition['emoji']
  background: string
}

export interface FlowExecutionProfileDefinition {
  executionProfileKey: FlowExecutionProfileKey
  title: FlowLocalizedText
  executionMode: FlowExecutionMode
  agentRoleKey?: string
  agentKey?: BomLifecycleAgentKey
  standaloneAssistantTemplateKey?: BomLifecycleAssistantTemplateKey
  standaloneAssistantTitle?: string
  assistantAvatar?: FlowAssistantAvatar
  middlewareBindings: readonly FlowMiddlewareBinding[]
  featureKeys: readonly string[]
  viewKeys: readonly string[]
  launchableFromAgentKeys: readonly BomLifecycleAgentKey[]
  fallbackPolicy: FlowExecutionFallbackPolicy
}

const COMMON_CASE_FEATURES = [
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_CASE_DOCUMENTS_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE
] as const

const COMMON_CASE_VIEWS = [BOM_LIFECYCLE_FLOW_VIEW_KEY, BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY] as const

const INQUIRY_LAUNCHERS = [BOM_LIFECYCLE_AGENT_KEYS.inquiry, BOM_LIFECYCLE_AGENT_KEYS.orchestrator] as const
const SALES_INQUIRY_LAUNCHERS = [BOM_LIFECYCLE_AGENT_KEYS.salesInquiry, BOM_LIFECYCLE_AGENT_KEYS.orchestrator] as const
const BOM_LAUNCHERS = [BOM_LIFECYCLE_AGENT_KEYS.bom, BOM_LIFECYCLE_AGENT_KEYS.orchestrator] as const
const COMMERCIAL_LAUNCHERS = [BOM_LIFECYCLE_AGENT_KEYS.commercial, BOM_LIFECYCLE_AGENT_KEYS.orchestrator] as const
const FULFILLMENT_LAUNCHERS = [BOM_LIFECYCLE_AGENT_KEYS.fulfillment, BOM_LIFECYCLE_AGENT_KEYS.orchestrator] as const

export const FLOW_EXECUTION_PROFILES: readonly FlowExecutionProfileDefinition[] = [
  {
    executionProfileKey: 'sales_inquiry_coordination',
    title: { en_US: 'Sales inquiry Agent', zh_Hans: '销售征询 Agent' },
    executionMode: 'agent_assisted',
    agentRoleKey: 'sales_inquiry_coordinator',
    agentKey: BOM_LIFECYCLE_AGENT_KEYS.salesInquiry,
    standaloneAssistantTemplateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.salesInquiry,
    standaloneAssistantTitle: salesInquiryCoordinatorRole.title,
    assistantAvatar: assistantAvatar(salesInquiryCoordinatorRole),
    middlewareBindings: [
      { providerKey: BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME },
      { providerKey: BOM_SALES_INQUIRY_MIDDLEWARE_NAME, mode: 'sales' }
    ],
    featureKeys: [...COMMON_CASE_FEATURES, BOM_SALES_INQUIRY_FEATURE],
    viewKeys: COMMON_CASE_VIEWS,
    launchableFromAgentKeys: SALES_INQUIRY_LAUNCHERS,
    fallbackPolicy: 'human'
  },
  {
    executionProfileKey: 'inquiry_engineering',
    title: { en_US: 'Inquiry engineering Agent', zh_Hans: '技术征询 Agent' },
    executionMode: 'agent_assisted',
    agentRoleKey: 'inquiry_engineer',
    agentKey: BOM_LIFECYCLE_AGENT_KEYS.inquiry,
    standaloneAssistantTemplateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.inquiry,
    standaloneAssistantTitle: inquiryEngineerRole.title,
    assistantAvatar: assistantAvatar(inquiryEngineerRole),
    middlewareBindings: [
      { providerKey: BOM_CASE_COORDINATION_MIDDLEWARE_NAME, mode: 'source_intake' },
      { providerKey: BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME },
      { providerKey: BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME, mode: 'source_intake' },
      { providerKey: BOM_SALES_INQUIRY_MIDDLEWARE_NAME, mode: 'technical' }
    ],
    featureKeys: [...COMMON_CASE_FEATURES, BOM_REQUIREMENT_BASELINE_FEATURE, BOM_SALES_INQUIRY_FEATURE],
    viewKeys: COMMON_CASE_VIEWS,
    launchableFromAgentKeys: INQUIRY_LAUNCHERS,
    fallbackPolicy: 'human'
  },
  {
    executionProfileKey: 'bom_engineering',
    title: { en_US: 'BOM engineering Agent', zh_Hans: 'BOM 工程 Agent' },
    executionMode: 'agent_assisted',
    agentRoleKey: 'bom_engineer',
    agentKey: BOM_LIFECYCLE_AGENT_KEYS.bom,
    standaloneAssistantTemplateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.bom,
    standaloneAssistantTitle: bomEngineerRole.title,
    assistantAvatar: assistantAvatar(bomEngineerRole),
    middlewareBindings: [
      { providerKey: BOM_CASE_COORDINATION_MIDDLEWARE_NAME, mode: 'bom_engineering' },
      { providerKey: BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME },
      { providerKey: BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME, mode: 'coordinator' },
      { providerKey: BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME },
      { providerKey: BOM_ENGINEERING_MIDDLEWARE_NAME },
      { providerKey: BOM_SALES_INQUIRY_MIDDLEWARE_NAME, mode: 'bom' }
    ],
    featureKeys: [...COMMON_CASE_FEATURES, BOM_REQUIREMENT_BASELINE_FEATURE, BOM_TECHNICAL_NOTICE_INTERPRETATION_FEATURE, BOM_PBOM_CONFIGURATION_FEATURE, BOM_ENGINEERING_FEATURE, BOM_SALES_INQUIRY_FEATURE],
    viewKeys: COMMON_CASE_VIEWS,
    launchableFromAgentKeys: BOM_LAUNCHERS,
    fallbackPolicy: 'human'
  },
  {
    executionProfileKey: 'commercial_engineering',
    title: { en_US: 'Commercial engineering Agent', zh_Hans: '商务报价 Agent' },
    executionMode: 'agent_assisted',
    agentRoleKey: 'commercial_engineer',
    agentKey: BOM_LIFECYCLE_AGENT_KEYS.commercial,
    standaloneAssistantTemplateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.commercial,
    standaloneAssistantTitle: commercialEngineerRole.title,
    assistantAvatar: assistantAvatar(commercialEngineerRole),
    middlewareBindings: [
      { providerKey: BOM_CASE_COORDINATION_MIDDLEWARE_NAME, mode: 'shared' },
      { providerKey: BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME },
      { providerKey: BOM_COMMERCIAL_MIDDLEWARE_NAME }
    ],
    featureKeys: [...COMMON_CASE_FEATURES, BOM_COMMERCIAL_FEATURE],
    viewKeys: [...COMMON_CASE_VIEWS, BOM_QUOTATION_VIEW_KEY],
    launchableFromAgentKeys: COMMERCIAL_LAUNCHERS,
    fallbackPolicy: 'human'
  },
  {
    executionProfileKey: 'fulfillment_coordination',
    title: { en_US: 'Fulfillment coordination Agent', zh_Hans: '合同履约 Agent' },
    executionMode: 'agent_assisted',
    agentRoleKey: 'fulfillment_coordinator',
    agentKey: BOM_LIFECYCLE_AGENT_KEYS.fulfillment,
    standaloneAssistantTemplateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.fulfillment,
    standaloneAssistantTitle: fulfillmentCoordinatorRole.title,
    assistantAvatar: assistantAvatar(fulfillmentCoordinatorRole),
    middlewareBindings: [
      { providerKey: BOM_CASE_COORDINATION_MIDDLEWARE_NAME, mode: 'shared' },
      { providerKey: BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME },
      { providerKey: BOM_FULFILLMENT_MIDDLEWARE_NAME }
    ],
    featureKeys: [...COMMON_CASE_FEATURES, BOM_FULFILLMENT_FEATURE],
    viewKeys: [...COMMON_CASE_VIEWS, BOM_CONTRACT_VIEW_KEY, BOM_PRODUCTION_VIEW_KEY],
    launchableFromAgentKeys: FULFILLMENT_LAUNCHERS,
    fallbackPolicy: 'human'
  },
  {
    executionProfileKey: 'flow_system',
    title: { en_US: 'Deterministic flow runtime', zh_Hans: '确定性流程系统' },
    executionMode: 'system',
    agentRoleKey: 'flow_system',
    middlewareBindings: [],
    featureKeys: [BOM_LIFECYCLE_WORKBENCH_FEATURE],
    viewKeys: [BOM_LIFECYCLE_FLOW_VIEW_KEY],
    launchableFromAgentKeys: [],
    fallbackPolicy: 'blocked'
  }
] as const

function assistantAvatar(definition: RoleTemplateDefinition): FlowAssistantAvatar {
  return {
    emoji: { ...definition.emoji },
    background: definition.background
  }
}

@Injectable()
export class FlowExecutionProfileRegistry {
  private readonly profiles = new Map(FLOW_EXECUTION_PROFILES.map((profile) => [profile.executionProfileKey, profile]))

  constructor() {
    for (const template of FLOW_TEMPLATES) {
      if (template.accessModel !== 'lane_owned') continue
      const businessAgentKeys = new Set<string>()
      for (const binding of template.laneBindings) {
        const profile = this.require(binding.executionProfileKey)
        if (binding.laneKey === 'flow-system') {
          if (profile.executionMode !== 'system' || profile.agentKey || profile.standaloneAssistantTemplateKey) {
            throw new Error(`Flow system lane '${binding.laneKey}' must use a system-only execution profile`)
          }
          continue
        }
        if (!profile.agentKey || !profile.standaloneAssistantTemplateKey || profile.executionMode !== 'agent_assisted') {
          throw new Error(`Business lane '${binding.laneKey}' must bind one Agent and standalone Assistant template`)
        }
        if (businessAgentKeys.has(profile.agentKey)) {
          throw new Error(`Agent '${profile.agentKey}' owns more than one business lane`)
        }
        businessAgentKeys.add(profile.agentKey)
      }
    }
  }

  list(): readonly FlowExecutionProfileDefinition[] {
    return FLOW_EXECUTION_PROFILES
  }

  require(key: FlowExecutionProfileKey): FlowExecutionProfileDefinition {
    const profile = this.profiles.get(key)
    if (!profile) throw new Error(`Unknown flow execution profile: ${key}`)
    return profile
  }

  canLaunch(key: FlowExecutionProfileKey, activeAgentKey?: string | null): boolean {
    if (!activeAgentKey) return false
    return this.require(key).launchableFromAgentKeys.includes(activeAgentKey as BomLifecycleAgentKey)
  }
}
