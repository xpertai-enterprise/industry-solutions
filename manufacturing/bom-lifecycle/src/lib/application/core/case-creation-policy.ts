export function canCreateAnyCaseForAgent(agentKey: string | undefined) {
  return agentKey === 'Agent_LifecycleOrchestrator'
    || agentKey === 'Agent_InquiryEngineer'
    || agentKey === 'Agent_SalesInquiryCoordinator'
}

export function canCreateCaseTypeForAgent(agentKey: string | undefined, caseType: 'sales_inquiry' | 'bom') {
  if (agentKey === 'Agent_LifecycleOrchestrator') return true
  if (caseType === 'sales_inquiry') return agentKey === 'Agent_SalesInquiryCoordinator'
  return agentKey === 'Agent_InquiryEngineer'
}
