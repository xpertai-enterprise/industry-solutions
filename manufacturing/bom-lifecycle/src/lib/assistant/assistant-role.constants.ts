export const BOM_LIFECYCLE_AGENT_KEYS = {
  orchestrator: 'Agent_LifecycleOrchestrator',
  salesInquiry: 'Agent_SalesInquiryCoordinator',
  inquiry: 'Agent_InquiryEngineer',
  requirementEvidence: 'Agent_RequirementEvidenceSpecialist',
  bom: 'Agent_BomEngineer',
  commercial: 'Agent_CommercialEngineer',
  fulfillment: 'Agent_FulfillmentCoordinator',
  baseDataAdministrator: 'Agent_BaseDataAdministrator',
  caseOperationsManager: 'Agent_CaseOperationsManager',
  operationsExecutiveAnalyst: 'Agent_OperationsExecutiveAnalyst'
} as const

export const BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS = {
  orchestrator: 'bom-lifecycle-orchestrator',
  salesInquiry: 'bom-lifecycle-sales-inquiry-coordinator',
  inquiry: 'bom-lifecycle-inquiry-engineer',
  bom: 'bom-lifecycle-bom-engineer',
  commercial: 'bom-lifecycle-commercial-engineer',
  fulfillment: 'bom-lifecycle-fulfillment-coordinator',
  baseDataAdministrator: 'bom-lifecycle-base-data-administrator',
  caseOperationsManager: 'bom-lifecycle-case-operations-manager',
  operationsExecutiveAnalyst: 'bom-lifecycle-operations-executive-analyst'
} as const

export type BomLifecycleAgentKey = typeof BOM_LIFECYCLE_AGENT_KEYS[keyof typeof BOM_LIFECYCLE_AGENT_KEYS]
export type BomLifecycleAssistantTemplateKey = typeof BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS[keyof typeof BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS]
