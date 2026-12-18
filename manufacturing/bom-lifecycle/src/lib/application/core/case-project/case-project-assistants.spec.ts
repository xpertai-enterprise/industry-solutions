jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { caseProjectAssistants } from './case-project-assistants'

it.each([
  ['contract_document_to_bom', 1, ['Agent_InquiryEngineer', 'Agent_BomEngineer']],
  ['full_lifecycle', 4, ['Agent_InquiryEngineer', 'Agent_BomEngineer', 'Agent_CommercialEngineer', 'Agent_FulfillmentCoordinator']],
  ['sales_inquiry', 1, ['Agent_SalesInquiryCoordinator', 'Agent_InquiryEngineer', 'Agent_BomEngineer']]
] as const)('uses only the business roles from the saved %s@%s workflow', (key, version, expected) => {
  const result = caseProjectAssistants(key, version, 'Agent_LifecycleOrchestrator')
  expect(result.requesterAgentKey).toBe('Agent_LifecycleOrchestrator')
  expect(result.externalAssistantExpectations?.map(role => role.agentKey)).toEqual(expected)
  expect(result.externalAssistantExpectations?.every(role => role.pluginName === '@xpert-ai/plugin-bom-lifecycle')).toBe(true)
})

it('does not infer a root orchestrator or sibling assistants from a standalone role', () => {
  expect(caseProjectAssistants('contract_document_to_bom', 1, 'Agent_InquiryEngineer')).toEqual({})
  expect(caseProjectAssistants('contract_document_to_bom', 1)).toEqual({})
})

it('does not substitute the latest workflow for an unknown saved revision', () => {
  expect(() => caseProjectAssistants('full_lifecycle', 999, 'Agent_LifecycleOrchestrator')).toThrow('未找到 Case 保存的流程版本')
})
