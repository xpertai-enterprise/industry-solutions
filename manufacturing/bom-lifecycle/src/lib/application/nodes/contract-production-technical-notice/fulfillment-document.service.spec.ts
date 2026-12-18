import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { FulfillmentDocumentService, type FulfillmentWorkbench } from './fulfillment-document.service'

describe('FulfillmentDocumentService', () => {
  const service = new FulfillmentDocumentService()
  const data = sampleWorkbench()

  it.each([
    ['contract', '汽车产品买卖合同'],
    ['production', '报产单']
  ] as const)('exports a valid %s DOCX', async (kind, expectedText) => {
    const result = await service.export(kind, data)
    expect(result.mimeType).toContain('wordprocessingml.document')
    expect(result.fileName).toContain(expectedText)
    expect(result.buffer.subarray(0, 2).toString()).toBe('PK')
    expect(result.buffer.length).toBeGreaterThan(10_000)
    const qaDirectory = process.env['FULFILLMENT_DOC_QA_DIR']
    if (qaDirectory) {
      await mkdir(qaDirectory, { recursive: true })
      await writeFile(join(qaDirectory, `${kind}.docx`), result.buffer)
    }
  })
})

export function sampleWorkbench(): FulfillmentWorkbench {
  return {
    case: { id: 'case-1', caseNo: 'CASE-001', title: '示例汽车驱动电机项目', customerCode: 'CUST-001', productFamily: 'AUTO_MOTOR_01', stage: 'notice_execution', status: 'draft', revision: 12, versionBundle: { requirementBaselineRevision: 3, technicalBomRevision: 1 } },
    quotation: { id: 'quote-1', revision: 1, status: 'locked', quotationNo: 'CASE-001-QT-R1', customerName: '示例汽车客户', currency: 'CNY', subtotalAmount: '227240.00', taxRate: 0.13, taxAmount: '29541.20', totalAmount: '256781.20', validUntil: '2026-09-30T00:00:00.000Z', lines: [
      { id: 'ql-1', position: 1, itemCode: 'AUTO-MOTOR-315', description: '汽车驱动电机总成', specification: '315kW · 800V · 永磁同步 · 液冷', quantity: 1, unit: 'SET', unitPrice: '211700.00', lineAmount: '211700.00', remark: '按合同技术附件执行' },
      { id: 'ql-2', position: 2, itemCode: 'AUTO-AUX-MOTOR-004', description: '汽车辅助电机总成', specification: '4kW · 400V · 永磁同步 · 液冷', quantity: 2, unit: 'SET', unitPrice: '7770.00', lineAmount: '15540.00', remark: null }
    ] },
    technicalBom: { id: 'bom-1', revision: 1, status: 'locked', changeSummary: '依据配置差异确认生成', lines: [
      { id: 'bl-1', lineKey: 'ROOT', parentLineKey: null, level: 0, componentRole: 'motor', materialNo: 'AUTO-MOTOR-315', materialName: '315kW 汽车驱动电机总成', materialReferenceStatus: 'formal', quantity: 1, unit: 'SET', featureSnapshot: { rated_power: 315 } }
    ] },
    requirements: [
      { id: 'req-1', requirementKey: 'rated_power', category: 'electrical_performance', normalizedValue: 315, unit: 'kW', riskLevel: 'high', confidence: 0.98, evidence: [{ sourceType: 'contract', evidenceText: 'Rated output 315kW' }] },
      { id: 'req-2', requirementKey: 'protection_grade', category: 'environmental', normalizedValue: 'IP55', unit: null, riskLevel: 'medium', confidence: 0.95, evidence: [{ sourceType: 'technical_agreement', evidenceText: 'Ingress protection IP55' }] }
    ],
    contract: { id: 'contract-1', quotationId: 'quote-1', revision: 1, status: 'signed', snapshot: { sellerName: '示例汽车零部件供应商', buyerName: '示例汽车客户', contractNo: 'CASE-001/CONTRACT-001', buyerContractNo: 'CUSTOMER-CONTRACT-001', signingPlace: '示例地点', signingDate: '2026-08-13', endUser: '示例整车用户', paymentTerms: '预付 30%，发货前支付余款。', deliveryTerms: '合同生效后 60 天交货。', qualityTerms: '按技术协议及适用国家、行业标准执行。', acceptanceTerms: '到货后按合同及技术附件验收。', warrantyTerms: '质量保证期 18 个月。', disputeTerms: '协商不成，提交出卖人所在地人民法院。', sellerAddress: '示例供应商地址', sellerRepresentative: '授权代表', sellerTaxNo: 'TAX-SELLER-001', buyerAddress: '示例客户地址', buyerRepresentative: '授权代表', buyerTaxNo: 'TAX-BUYER-001' }, externalContractId: 'CASE-001/CONTRACT-001', signedAt: '2026-08-13T02:00:00.000Z', createdAt: '2026-08-13T01:00:00.000Z', updatedAt: '2026-08-13T02:00:00.000Z' },
    production: { id: 'production-1', contractId: 'contract-1', technicalBomId: 'bom-1', status: 'accepted', snapshot: { productionNo: 'CASE-001-PR-01', customerName: '示例汽车客户', projectLocation: '示例汽车项目地点', requiredDeliveryDate: '2026-10-15', preparedBy: '合同履约工程师', reviewedBy: 'BOM 工程师', approvedBy: '生产负责人', generalConditions: ['按已签合同、锁定需求基线和技术 BOM 组织生产。'], specialConditions: ['驱动电机采用 800V 液冷方案。'], attachments: ['产品合格证', '出厂试验报告', '总成外形图'] }, externalProductionId: 'ERP-PR-001', createdAt: '2026-08-13T03:00:00.000Z', updatedAt: '2026-08-13T04:00:00.000Z' },
    notice: { id: 'notice-1', technicalBomId: 'bom-1', revision: 1, status: 'draft', reason: '客户确认增加防凝露加热器并更新旋转方向要求。', changes: [
      { changeType: '新增', target: 'SYS-THERMAL/MOD-HEATER', before: '无防凝露加热器', after: '新增 2 只 PT100 135°C 防凝露加热器', impact: '物料、热管理、检验', evidence: '合同技术附件第 3 页' },
      { changeType: '更新', target: 'direction_of_rotation', before: 'CW', after: 'CW/CCW', impact: '图纸、装配、检验', evidence: '客户书面确认' }
    ], lockedAt: null, createdAt: '2026-08-13T05:00:00.000Z', updatedAt: '2026-08-13T05:00:00.000Z' },
    gates: { canPrepareContract: false, canConfirmContractSigned: false, canPrepareProduction: false, canConfirmProductionAccepted: false, canCreateTechnicalNotice: false, canCompleteTechnicalNotice: true },
    integration: { contract: { mode: 'manual', system: 'contract-signing-adapter', configured: false }, production: { mode: 'placeholder', system: 'erp-mes-production-adapter', configured: false }, notice: { mode: 'manual', system: 'technical-notice-dispatch-adapter', configured: false } }
  }
}
