import { DOCUMENT_INTAKE_MIDDLEWARE, DOCUMENT_ENGINEERING_MIDDLEWARE } from '../../document-bom/runtime/capability-contracts'
import { DOCUMENT_BOM_INTAKE_FEATURE, DOCUMENT_BOM_ENGINEERING_FEATURE } from '../../document-bom/runtime/capability-contracts'
import {
  BOM_CASE_COORDINATION_MIDDLEWARE_NAME,
  BOM_CASE_DOCUMENTS_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
  BOM_COMMERCIAL_FEATURE,
  BOM_COMMERCIAL_MIDDLEWARE_NAME,
  BOM_COMPONENT_SUBSTITUTION_POLICY_READ_FEATURE,
  BOM_ENGINEERING_FEATURE,
  BOM_ENGINEERING_MIDDLEWARE_NAME,
  BOM_FULFILLMENT_FEATURE,
  BOM_FULFILLMENT_MIDDLEWARE_NAME,
  BOM_LIFECYCLE_FEATURE,
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_PBOM_CONFIGURATION_FEATURE,
  BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME,
  BOM_REQUIREMENT_BASELINE_FEATURE,
  BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME,
  BOM_SALES_INQUIRY_FEATURE,
  BOM_SALES_INQUIRY_MIDDLEWARE_NAME
} from '../../constants'
import type { MiddlewareNodeSpec } from '../dsl/dsl.helpers'
import type { BomLifecycleBusinessRole } from './role-definition.types'

const COMMON_FEATURES = [
  BOM_LIFECYCLE_FEATURE,
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_CASE_DOCUMENTS_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE
] as const

const caseCoordination = (mode: 'inquiry' | 'shared' | 'source_intake' | 'bom_engineering', key = 'Middleware_CaseCoordination'): MiddlewareNodeSpec => ({
  key, title: 'Case 协调工具', provider: BOM_CASE_COORDINATION_MIDDLEWARE_NAME, options: { mode }
})

const caseKnowledge = (key = 'Middleware_CaseKnowledgeRetrieval'): MiddlewareNodeSpec => ({
  key, title: 'Case 资料知识检索', provider: BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME
})

export interface RoleExecutionConfig {
  role: BomLifecycleBusinessRole
  features: readonly string[]
  middlewares: readonly MiddlewareNodeSpec[]
}

export const ROLE_EXECUTION_CONFIGS: Record<BomLifecycleBusinessRole, RoleExecutionConfig> = {
  sales_inquiry_coordinator: {
    role: 'sales_inquiry_coordinator',
    features: [...COMMON_FEATURES, BOM_SALES_INQUIRY_FEATURE],
    middlewares: [
      caseKnowledge(),
      { key: 'Middleware_SalesInquiry', title: '销售征询受理与参数', provider: BOM_SALES_INQUIRY_MIDDLEWARE_NAME, options: { mode: 'sales' } }
    ]
  },
  inquiry_engineer: {
    role: 'inquiry_engineer',
    features: [...COMMON_FEATURES, DOCUMENT_BOM_INTAKE_FEATURE, BOM_REQUIREMENT_BASELINE_FEATURE, BOM_SALES_INQUIRY_FEATURE],
    middlewares: [
      { key: 'Middleware_DocumentIntake', title: '文档产品识别', provider: DOCUMENT_INTAKE_MIDDLEWARE },
      caseCoordination('source_intake'),
      caseKnowledge(),
      { key: 'Middleware_SourceIntake', title: '资料入口登记与同步', provider: BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME, options: { mode: 'source_intake' } },
      { key: 'Middleware_SalesInquiryTechnical', title: '征询分类、复核与协议', provider: BOM_SALES_INQUIRY_MIDDLEWARE_NAME, options: { mode: 'technical' } }
    ]
  },
  bom_engineer: {
    role: 'bom_engineer',
    features: [...COMMON_FEATURES, DOCUMENT_BOM_ENGINEERING_FEATURE, BOM_REQUIREMENT_BASELINE_FEATURE, BOM_PBOM_CONFIGURATION_FEATURE, BOM_ENGINEERING_FEATURE, BOM_SALES_INQUIRY_FEATURE, BOM_COMPONENT_SUBSTITUTION_POLICY_READ_FEATURE],
    middlewares: [
      { key: 'Middleware_DocumentEngineering', title: '文档 BOM 产品工程', provider: DOCUMENT_ENGINEERING_MIDDLEWARE },
      caseCoordination('bom_engineering'),
      caseKnowledge(),
      { key: 'Middleware_RequirementBaselineCoordinator', title: '需求基线与证据协调', provider: BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME, options: { mode: 'coordinator' } },
      // The primary BOM Agent must own the complete governed contract. The
      // Evidence Specialist may call the worker subset, but its structured
      // result can require the leader to persist or diagnose the same item.
      // Exposing only the coordinator subset made those advertised tool calls
      // route to graph nodes that existed solely inside the child Agent.
      { key: 'Middleware_PbomConfiguration', title: 'PBOM 匹配与配置', provider: BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME },
      { key: 'Middleware_Engineering', title: '技术 BOM 工程', provider: BOM_ENGINEERING_MIDDLEWARE_NAME },
      { key: 'Middleware_SalesInquiryBom', title: '征询 PBOM 比选与 BOM 移交', provider: BOM_SALES_INQUIRY_MIDDLEWARE_NAME, options: { mode: 'bom' } }
    ]
  },
  commercial_engineer: {
    role: 'commercial_engineer',
    features: [...COMMON_FEATURES, BOM_COMMERCIAL_FEATURE],
    middlewares: [
      caseCoordination('shared'),
      caseKnowledge(),
      { key: 'Middleware_Commercial', title: '成本与报价', provider: BOM_COMMERCIAL_MIDDLEWARE_NAME }
    ]
  },
  fulfillment_coordinator: {
    role: 'fulfillment_coordinator',
    features: [...COMMON_FEATURES, BOM_FULFILLMENT_FEATURE],
    middlewares: [
      caseCoordination('shared'),
      caseKnowledge(),
      { key: 'Middleware_Fulfillment', title: '合同与履约', provider: BOM_FULFILLMENT_MIDDLEWARE_NAME }
    ]
  }
}

// Delegation does not grant the root Assistant every role's workbench access.
export const ORCHESTRATOR_FEATURES = [
  ...COMMON_FEATURES,
  DOCUMENT_BOM_INTAKE_FEATURE,
  DOCUMENT_BOM_ENGINEERING_FEATURE,
  BOM_SALES_INQUIRY_FEATURE,
  BOM_REQUIREMENT_BASELINE_FEATURE,
  BOM_PBOM_CONFIGURATION_FEATURE,
  BOM_ENGINEERING_FEATURE,
  BOM_COMPONENT_SUBSTITUTION_POLICY_READ_FEATURE,
  BOM_COMMERCIAL_FEATURE
]

export function roleExecutionConfig(role: BomLifecycleBusinessRole) {
  return ROLE_EXECUTION_CONFIGS[role]
}
