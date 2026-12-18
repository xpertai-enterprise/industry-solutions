jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { DocumentCenterCreationService, createDocumentCenterCaseSchema } from './document-center-creation.service'
import { canCreateCaseTypeForAgent } from './case-creation-policy'

describe('Document Center scenario creation', () => {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1' }
  const input = createDocumentCenterCaseSchema.parse({ caseNo: 'AUTO-CASE-001', title: '示例汽车电机场景', customerCode: 'CUST-001', caseType: 'bom', flowTemplateKey: 'full_lifecycle', idempotencyKey: 'create-auto-001' })
  it('reuses the lifecycle domain creation and rejects unpublished product families', async () => {
    const inquiry = { createCase: jest.fn(async () => ({ caseId: 'case-1' })) }
    const masterData = { listPublishedOptions: jest.fn(async () => [{ familyCode: 'AUTO-MOTOR' }]) }
    const service = new DocumentCenterCreationService(inquiry as never, masterData as never, { listOptions: () => [{ caseType: 'bom' }, { caseType: 'sales_inquiry' }] } as never)
    await expect(service.create({ ...input, productFamily: 'MISSING' }, scope)).rejects.toMatchObject({ code: 'published_product_family_required' })
    expect(inquiry.createCase).not.toHaveBeenCalled()
    await service.create({ ...input, productFamily: 'AUTO-MOTOR' }, scope)
    expect(inquiry.createCase).toHaveBeenCalledWith({ ...input, productFamily: 'AUTO-MOTOR', scope })
    expect((await service.options(scope)).flowTemplates).toEqual([{ caseType: 'bom' }])
  })
  it('keeps existing creator role boundaries', () => {
    expect(canCreateCaseTypeForAgent('Agent_LifecycleOrchestrator', 'bom')).toBe(true)
    expect(canCreateCaseTypeForAgent('Agent_InquiryEngineer', 'bom')).toBe(true)
    expect(canCreateCaseTypeForAgent('Agent_SalesInquiryCoordinator', 'bom')).toBe(false)
    expect(canCreateCaseTypeForAgent('Agent_KnowledgeAdministrator', 'bom')).toBe(false)
    expect(canCreateCaseTypeForAgent(undefined, 'bom')).toBe(false)
  })
})
