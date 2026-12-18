jest.mock('./bridge', () => ({
  stringValue: (value: unknown) => typeof value === 'string' ? value : '',
  numberValue: (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : 0
}))

import {
  BOM_LIFECYCLE_ASSISTANT_CONTEXT_KEY,
  buildBomLifecycleAssistantContext,
  clearBomLifecycleAssistantContext
} from './assistant-context'

describe('BOM lifecycle Assistant View context', () => {
  it('publishes the selected Case as minimal structured and environment context', () => {
    expect(buildBomLifecycleAssistantContext(
      '11111111-1111-4111-8111-111111111111',
      { caseNo: 'CASE-001', title: 'Fallback title', revision: 3 },
      {
        id: '11111111-1111-4111-8111-111111111111',
        caseNo: 'CASE-001',
        title: 'Motor inquiry',
        customerCode: 'CUST-01',
        productFamily: 'MOTOR_01',
        stage: 'requirement_review',
        status: 'active',
        revision: 8,
        blockers: ['not-forwarded']
      },
      { selectedNodeId: 'requirement-baseline', activeWorkspaceId: 'requirement-baseline' }
    )).toEqual({
      key: BOM_LIFECYCLE_ASSISTANT_CONTEXT_KEY,
      env: {
        bomLifecycleCaseId: '11111111-1111-4111-8111-111111111111',
        bomLifecycleCaseNo: 'CASE-001'
      },
      context: {
        currentCase: {
          caseId: '11111111-1111-4111-8111-111111111111',
          caseNo: 'CASE-001',
          title: 'Motor inquiry',
          customerCode: 'CUST-01',
          productFamily: 'MOTOR_01',
          stage: 'requirement_review',
          status: 'active',
          revision: 8
        },
        currentView: {
          viewKey: 'bom_lifecycle_flow',
          selectedNodeId: 'requirement-baseline',
          activeWorkspaceId: 'requirement-baseline'
        }
      }
    })
  })

  it('does not reuse an overview that belongs to the previously selected Case', () => {
    const payload = buildBomLifecycleAssistantContext(
      '22222222-2222-4222-8222-222222222222',
      { caseNo: 'CASE-002', title: 'Selected Case' },
      { id: '11111111-1111-4111-8111-111111111111', caseNo: 'CASE-001', revision: 9 }
    )

    expect(payload['context']).toMatchObject({
      currentCase: {
        caseId: '22222222-2222-4222-8222-222222222222',
        caseNo: 'CASE-002',
        title: 'Selected Case'
      }
    })
  })

  it('builds an explicit clear command for View teardown', () => {
    expect(clearBomLifecycleAssistantContext()).toEqual({
      key: BOM_LIFECYCLE_ASSISTANT_CONTEXT_KEY,
      clear: true
    })
  })

  it('allows another lifecycle View to identify itself while reusing the Case context contract', () => {
    expect(buildBomLifecycleAssistantContext(
      '11111111-1111-4111-8111-111111111111',
      { caseNo: 'CASE-001' },
      undefined,
      { viewKey: 'bom_lifecycle_document_center', activeWorkspaceId: 'document-center' }
    )).toMatchObject({
      context: {
        currentCase: { caseId: '11111111-1111-4111-8111-111111111111' },
        currentView: { viewKey: 'bom_lifecycle_document_center', activeWorkspaceId: 'document-center' }
      }
    })
  })
})
