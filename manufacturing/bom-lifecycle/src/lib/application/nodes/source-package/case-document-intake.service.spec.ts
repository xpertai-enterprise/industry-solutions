jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { CaseDocumentIntakeService } from './case-document-intake.service'

describe('CaseDocumentIntakeService upload source gate', () => {
  it('rejects a disallowed technical-notice source before creating a KnowledgeDocument', async () => {
    const caseKnowledgeScope = { uploadSourceDocument: jest.fn() }
    const queryService = {
      getCaseSummary: jest.fn(async () => ({
        id: '11111111-1111-4111-8111-111111111111',
        revision: 2,
        flowTemplateKey: 'technical_notice_bom_change'
      }))
    }
    const inquiryService = { registerSource: jest.fn() }
    const service = new CaseDocumentIntakeService(
      caseKnowledgeScope as never,
      queryService as never,
      inquiryService as never
    )

    await expect(service.uploadAndRegister({
      caseId: '11111111-1111-4111-8111-111111111111',
      expectedRevision: 2,
      targetScope: 'case_specific',
      sourceType: 'drawing',
      processor: 'default',
      changeSummary: 'Upload neutral automotive drawing evidence',
      idempotencyKey: 'upload-source-gate-001',
      file: {
        originalname: 'AUTO-MOTOR-001-drawing.pdf',
        mimetype: 'application/pdf',
        size: 7,
        buffer: Buffer.from('drawing')
      },
      scope: { tenantId: 'tenant-1', organizationId: 'org-1' }
    })).rejects.toMatchObject({ code: 'technical_notice_source_required' })

    expect(caseKnowledgeScope.uploadSourceDocument).not.toHaveBeenCalled()
    expect(inquiryService.registerSource).not.toHaveBeenCalled()
  })
})
