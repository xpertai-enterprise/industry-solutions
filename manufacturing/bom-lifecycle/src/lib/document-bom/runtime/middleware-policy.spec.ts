jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { DataSource } from 'typeorm'
import { LifecycleAgentExecutionEntity } from '../../infrastructure/entities'
import { documentMiddlewarePolicy } from './middleware-policy'
import { extractionWorkflow, productFeaturesWorkflow, sourceScanWorkflow, assertExtractionWorkflowLoaded } from '../../assistant/prompt-workflows/document-extraction'
import { HumanMessage } from '@langchain/core/messages'
const context = { tenantId: 'tenant', organizationId: 'org', userId: 'user', conversationId: 'conversation', agentKey: 'Agent_InquiryEngineer' }
it('uses persisted conversation/node configuration scoped to tenant and organization before creating tools', async () => {
  const dataSource = new DataSource({ type: 'postgres', driver: {} })
  const record = Object.assign(new LifecycleAgentExecutionEntity(), { status: 'running', agentKey: context.agentKey, nodeKey: 'document-products', caseId: 'case', operationId: 'operation' })
  const findOne = jest.spyOn(dataSource.getRepository(LifecycleAgentExecutionEntity), 'findOne').mockResolvedValue(record)
  const result = await documentMiddlewarePolicy(dataSource, context)
  expect(findOne).toHaveBeenCalledWith({ where: expect.objectContaining({ tenantId: 'tenant', organizationId: 'org', conversationId: 'conversation' }) })
  expect(result?.allowedAgentToolNames).toEqual(['bom_lifecycle_document_context', 'bom_lifecycle_document_read_source', 'bom_lifecycle_document_check_products', 'bom_lifecycle_document_save_product_rows', 'bom_lifecycle_upsert_case_products', 'bom_lifecycle_upsert_case_product'])
  expect((await documentMiddlewarePolicy(dataSource, { ...context, agentKey: 'Agent_RequirementEvidenceSpecialist' }))?.allowedAgentToolNames).toEqual([])
  findOne.mockResolvedValue(null)
  expect(await documentMiddlewarePolicy(dataSource, context)).toBeNull()
})

it.each(['contract', 'sales_order'])('resolves persisted feature workflow names when %s execution reaches middleware', async kind => {
  const dataSource = new DataSource({ type: 'postgres', driver: {} })
  const engineeringContext = { ...context, agentKey: 'Agent_BomEngineer' }
  const findOne = jest.spyOn(dataSource.getRepository(LifecycleAgentExecutionEntity), 'findOne')
  for (const selection of [undefined, productFeaturesWorkflow.name, sourceScanWorkflow.name]) {
    const dispatched = extractionWorkflow(kind, 'product-features', selection)!
    findOne.mockResolvedValue(Object.assign(new LifecycleAgentExecutionEntity(), {
      agentKey: engineeringContext.agentKey, nodeKey: 'product-features', caseId: 'case',
      status: 'running', operationId: 'operation', executionProfileKey: dispatched.name
    }))
    const policy = await documentMiddlewarePolicy(dataSource, engineeringContext)
    expect(policy?.workflowName).toBe(dispatched.name)
    if (selection === sourceScanWorkflow.name) {
      expect(policy?.allowedAgentToolNames).toEqual(expect.arrayContaining(['bom_lifecycle_document_requirement_scan', 'bom_lifecycle_document_review_source_chunk', 'bom_lifecycle_document_finish_extraction']))
      expect(policy?.allowedAgentToolNames.filter(name => /put_feature|apply_evidence|apply_conflict/.test(name))).toEqual([])
    } else expect(policy?.allowedAgentToolNames).toContain('bom_lifecycle_document_put_features')
    const loaded = extractionWorkflow(kind, policy!.nodeKey, policy!.workflowName)!
    expect(loaded).toBe(dispatched)
    expect(() => assertExtractionWorkflowLoaded([new HumanMessage(dispatched.definition.template)], loaded)).not.toThrow()
  }
})

it.each(['succeeded', 'failed', 'interrupted', 'unknown'])('does not restore write tools for a %s execution', async status => {
  const dataSource = new DataSource({ type: 'postgres', driver: {} })
  jest.spyOn(dataSource.getRepository(LifecycleAgentExecutionEntity), 'findOne').mockResolvedValue(Object.assign(new LifecycleAgentExecutionEntity(), {
    status, agentKey: context.agentKey, nodeKey: 'document-products', caseId: 'case', operationId: 'operation'
  }))
  expect((await documentMiddlewarePolicy(dataSource, context))?.allowedAgentToolNames).toEqual([])
})

it('allows only the exact dispatched execution while its receipt is pending', async () => {
  const dataSource = new DataSource({ type: 'postgres', driver: {} })
  const record = Object.assign(new LifecycleAgentExecutionEntity(), {
    status: 'unknown', errorMessage: 'dispatch_receipt_pending', executionId: 'execution-1',
    agentKey: context.agentKey, nodeKey: 'document-products', caseId: 'case', operationId: 'operation'
  })
  jest.spyOn(dataSource.getRepository(LifecycleAgentExecutionEntity), 'findOne').mockResolvedValue(record)
  expect((await documentMiddlewarePolicy(dataSource, { ...context, executionId: 'execution-1' }))?.allowedAgentToolNames).toContain('bom_lifecycle_document_save_product_rows')
  expect((await documentMiddlewarePolicy(dataSource, { ...context, executionId: 'other' }))?.allowedAgentToolNames).toEqual([])
  expect((await documentMiddlewarePolicy(dataSource, context))?.allowedAgentToolNames).toEqual([])
  record.errorMessage = 'Cancellation could not be confirmed'
  expect((await documentMiddlewarePolicy(dataSource, { ...context, executionId: 'execution-1' }))?.allowedAgentToolNames).toEqual([])
})
