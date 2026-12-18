import { buildSalesInquiryBomHandoffSnapshot } from './sales-inquiry-handoff-snapshot'

describe('buildSalesInquiryBomHandoffSnapshot', () => {
  it('freezes the reviewed inquiry scope, evidence, deviations, PBOM and approved agreement', () => {
    const snapshot = buildSalesInquiryBomHandoffSnapshot({
      caseEntity: {
        id: 'case-1',
        caseNo: 'INQ-001',
        revision: 12,
        customerCode: 'CUSTOMER-01',
        productFamily: 'MOTOR_01'
      },
      inquiry: {
        revision: 8,
        parameterCatalogVersion: 'motor-sales-inquiry-v1',
        applicationScenario: 'Industrial drive retrofit',
        quantity: 12,
        requestedDeliveryDate: '2026-12-31',
        notes: 'Representative values apply to one model only.'
      },
      classification: {
        revision: 2,
        productRoute: 'derivative',
        driveType: 'asynchronous',
        confidence: 0.94,
        reason: 'Existing series with reviewed deviations.',
        factsHash: 'facts-hash'
      },
      parameters: [{
        parameterKey: 'rated_power_kw',
        rawValue: '30 kW',
        normalizedValue: 30,
        unit: 'kW',
        source: 'agent',
        confirmed: true,
        evidence: [{ sourceType: 'technical_agreement', evidenceText: 'Rated power: 30 kW' }]
      }],
      deviations: [{
        deviationKey: 'MULTI-MODEL-SCOPE',
        title: 'Representative value scope',
        severity: 'high',
        disposition: 'Model every line independently.',
        status: 'resolved',
        reviewedAt: '2026-08-28T00:00:00.000Z'
      }],
      candidate: {
        pbomRootId: 'pbom-1',
        pbomItemNumber: 'PBOM-001',
        pbomName: 'Reference motor PBOM',
        pbomVersion: 'v3',
        pbomContentHash: 'pbom-hash',
        score: 0.4,
        matchedCount: 1,
        mismatchCount: 1,
        missingCount: 3,
        differences: [{ kind: 'mismatch', parameterKey: 'pole_count' }],
        selectionJustification: 'Reference only.'
      },
      agreement: {
        id: 'agreement-1',
        revision: 2,
        status: 'approved',
        content: { quantity: 12 },
        renderedText: 'Approved technical agreement',
        contentHash: 'agreement-hash',
        approvedAt: '2026-08-28T01:00:00.000Z'
      },
      sources: [{
        sourceType: 'technical_agreement',
        name: 'technical-agreement.docx',
        fileId: 'file-1',
        contentHash: 'source-hash',
        status: 'recognized',
        chunkCount: 9,
        knowledgebaseId: 'kb-1',
        knowledgeDocumentId: 'doc-1'
      }]
    })

    expect(snapshot).toMatchObject({
      sourceCaseRevision: 12,
      inquiryRevision: 8,
      requestedDeliveryDate: '2026-12-31',
      notes: 'Representative values apply to one model only.',
      parameters: [{ source: 'agent', confirmed: true, evidence: [{ evidenceText: 'Rated power: 30 kW' }] }],
      deviations: [{ key: 'MULTI-MODEL-SCOPE', status: 'resolved', disposition: 'Model every line independently.' }],
      referencePbom: { itemNumber: 'PBOM-001', differences: [{ kind: 'mismatch' }] },
      agreement: { status: 'approved', renderedText: 'Approved technical agreement' },
      sources: [{ fileId: 'file-1', knowledgeDocumentId: 'doc-1' }]
    })
  })
})
