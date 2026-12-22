import { Workbook } from 'exceljs'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { QuickQuotationProjectDetailDto } from './quick-quotation.types'
import { QuickQuotationExcelService } from './quick-quotation-excel.service'
import type { QuickQuotationCostingService } from './quick-quotation-costing.service'
import type { QuickQuotationProjectService } from './quick-quotation-project.service'
import type { SuperBomService } from './super-bom.service'

describe('QuickQuotationExcelService', () => {
  // The public distribution excludes Office fixtures. Keep the full assertion when available.
  const workbookPath = join(__dirname, '../../../docs/quick-quotation/超级BOM导入示例.xlsx')
  const testWithWorkbook = existsSync(workbookPath) ? it : it.skip
  testWithWorkbook('imports the distributed namespace-prefixed Super BOM example workbook', async () => {
    const superBomService = {
      listFamilies: jest.fn().mockResolvedValue([]),
      createFamily: jest.fn().mockResolvedValue({ id: 'family-1', code: 'MOTOR-40W', name: '40W motor' }),
      createDraftVersion: jest.fn().mockResolvedValue({ version: { id: 'version-1' } }),
      replaceVersionModel: jest.fn().mockImplementation(async (_scope, _versionId, model) => ({ version: { id: 'version-1' }, ...model })),
      publishVersion: jest.fn()
    } as Pick<SuperBomService, 'listFamilies' | 'createFamily' | 'createDraftVersion' | 'replaceVersionModel' | 'publishVersion'>
    const service = new QuickQuotationExcelService(
      superBomService as SuperBomService,
      {} as QuickQuotationProjectService,
      {} as QuickQuotationCostingService
    )
    const buffer = readFileSync(workbookPath)

    const mojibakeName = Buffer.from('超级BOM导入示例.xlsx', 'utf8').toString('latin1')
    await service.importSuperBomWorkbook({}, { buffer, originalname: mojibakeName }, {
      familyCode: 'MOTOR-40W',
      familyName: '40W motor',
      version: '1.0.0',
      locale: 'zh-Hans'
    })

    expect(superBomService.createFamily).toHaveBeenCalledWith({}, expect.objectContaining({
      description: '导入自 超级BOM导入示例.xlsx'
    }))
    expect(superBomService.replaceVersionModel).toHaveBeenCalledWith(
      {},
      'version-1',
      expect.objectContaining({
        features: expect.arrayContaining([expect.objectContaining({ key: 'rated_voltage' })]),
        nodes: expect.arrayContaining([expect.objectContaining({ nodeKey: 'MOTOR_ROOT' })]),
        rules: expect.arrayContaining([expect.objectContaining({ code: 'R-CAP-ON' })])
      })
    )
  })

  it('imports generic feature match policies and source bindings', async () => {
    const superBomService = {
      listFamilies: jest.fn().mockResolvedValue([]),
      createFamily: jest.fn().mockResolvedValue({ id: 'family-1', code: 'GENERIC', name: 'Generic' }),
      createDraftVersion: jest.fn().mockResolvedValue({ version: { id: 'version-1' } }),
      replaceVersionModel: jest.fn().mockImplementation(async (_scope, _versionId, model) => ({ version: { id: 'version-1' }, ...model })),
      publishVersion: jest.fn()
    } as Pick<SuperBomService, 'listFamilies' | 'createFamily' | 'createDraftVersion' | 'replaceVersionModel' | 'publishVersion'>
    const service = new QuickQuotationExcelService(
      superBomService as SuperBomService,
      {} as QuickQuotationProjectService,
      {} as QuickQuotationCostingService
    )
    const workbook = new Workbook()
    const features = workbook.addWorksheet('Features')
    features.addRow(['key', 'name', 'valueType', 'required', 'matchMode', 'requiredForMatch', 'matchWeight', 'missingPolicy'])
    features.addRow(['custom_feature', 'Custom feature', 'string', false, 'exact', true, 2, 'block'])
    const bindings = workbook.addWorksheet('FeatureBindings')
    bindings.addRow(['featureKey', 'sourceKind', 'sourceCategoryCode', 'sourceAttributeCode', 'priority', 'confirmationPolicy', 'active'])
    bindings.addRow(['custom_feature', 'drawing_characteristic', 'custom_category', 'arbitrary.attribute', 10, 'manual', true])
    const nodes = workbook.addWorksheet('Nodes')
    nodes.addRow(['nodeKey', 'nodeType', 'description'])
    nodes.addRow(['ROOT', 'assembly', 'Root'])

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer())
    await service.importSuperBomWorkbook({}, { buffer, originalname: 'generic.xlsx' }, {
      familyCode: 'GENERIC',
      version: '1.0.0'
    })

    expect(superBomService.replaceVersionModel).toHaveBeenCalledWith({}, 'version-1', expect.objectContaining({
      features: [expect.objectContaining({
        key: 'custom_feature',
        matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 2, missingPolicy: 'block' }
      })],
      featureBindings: [expect.objectContaining({
        featureKey: 'custom_feature',
        sourceKind: 'drawing_characteristic',
        sourceCategoryCode: 'custom_category',
        sourceAttributeCode: 'arbitrary.attribute',
        confirmationPolicy: 'manual'
      })]
    }))
  })

  it('exports the selected Super BOM version as a round-trip import template and overwrites the target draft', async () => {
    const replaceVersionModel = jest.fn().mockImplementation(async (_scope, versionId, model) => ({ version: { id: versionId }, ...model }))
    const superBomService = {
      getVersionModel: jest.fn().mockResolvedValue({
        family: { id: 'family-1', code: 'motor', name: '电机', status: 'active' },
        version: { id: 'version-1', familyId: 'family-1', version: '1.1.0', status: 'draft', revision: 2 },
        features: [{
          id: 'feature-1', versionId: 'version-1', key: 'platform', name: '平台', description: '电机产品平台', valueType: 'enum', required: true,
          matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 1, missingPolicy: 'block' }, position: 10,
          options: [{ id: 'option-1', featureId: 'feature-1', code: 'S51', label: 'S51', value: 'S51', position: 0, active: true }]
        }],
        featureBindings: [{ id: 'binding-1', versionId: 'version-1', featureKey: 'platform', sourceKind: 'excel_attribute', sourceCategoryCode: 'customer', sourceAttributeCode: 'platform', priority: 10, confirmationPolicy: 'manual', active: true }],
        nodes: [{ id: 'node-1', versionId: 'version-1', nodeKey: 'MOTOR_ROOT', nodeType: 'assembly', description: '电机总成', quantity: 1, unit: 'PC', baseIncluded: true, position: 0, metadata: { role: 'root' } }],
        rules: [{ id: 'rule-1', versionId: 'version-1', code: 'R-PLATFORM', name: '平台规则', priority: 10, targetNodeKey: 'MOTOR_ROOT', action: 'include', condition: { factKey: 'platform', operator: 'eq', value: 'S51' }, active: true, explanation: '平台匹配' }]
      }),
      listFamilies: jest.fn(),
      createFamily: jest.fn(),
      createDraftVersion: jest.fn(),
      replaceVersionModel,
      publishVersion: jest.fn()
    } as unknown as SuperBomService
    const service = new QuickQuotationExcelService(
      superBomService,
      {} as QuickQuotationProjectService,
      {} as QuickQuotationCostingService
    )

    const exported = await service.exportSuperBomTemplate({}, 'version-1', 'zh-Hans')
    const workbook = new Workbook()
    await workbook.xlsx.load(exported.buffer as unknown as Parameters<typeof workbook.xlsx.load>[0])

    expect(exported.fileName).toBe('motor-1.1.0-超级BOM导入模板.xlsx')
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['导入说明', 'Features', 'FeatureBindings', 'Nodes', 'Rules'])
    expect(workbook.getWorksheet('Features')?.getCell('A2').value).toBe('platform')
    expect(workbook.getWorksheet('Features')?.getCell('K2').text).toContain('"code":"S51"')
    expect(workbook.getWorksheet('Nodes')?.getCell('J2').text).toBe('{"role":"root"}')
    expect(workbook.getWorksheet('Rules')?.getCell('I2').value).toBe('平台匹配')

    await service.importSuperBomWorkbook({}, { buffer: exported.buffer, originalname: exported.fileName }, {
      targetVersionId: 'version-1',
      expectedRevision: 2
    })

    expect(superBomService.createDraftVersion).not.toHaveBeenCalled()
    expect(replaceVersionModel).toHaveBeenCalledWith({}, 'version-1', expect.objectContaining({
      features: [expect.objectContaining({ key: 'platform', options: [expect.objectContaining({ code: 'S51', value: 'S51' })] })],
      nodes: [expect.objectContaining({ nodeKey: 'MOTOR_ROOT', metadata: { role: 'root' } })],
      rules: [expect.objectContaining({ code: 'R-PLATFORM', explanation: '平台匹配' })],
      expectedRevision: 2
    }))
  })

  it('exports the visible domain layers into a localized traceable workbook', async () => {
    const projectService = {
      getProject: jest.fn().mockResolvedValue(projectFixture())
    } as Pick<QuickQuotationProjectService, 'getProject'>
    const costingService = {
      getCostingRevision: jest.fn().mockResolvedValue({
        id: 'cost-1', projectId: 'project-1', technicalBomRevisionId: 'tbom-1', revisionNo: 1,
        status: 'locked', assumptions: { currency: 'CNY' },
        summary: {
          materialCost: 20, scrapCost: 5, manufacturingCost: 5, salesCost: 2, subtotal: 32,
          taxAmount: 4.16, total: 36.16, grossMarginAmount: 0, grossMarginRate: 0.2, unpricedLineCount: 0
        },
        lines: [{ id: 'cost-line-1', costingRevisionId: 'cost-1', technicalBomLineId: 'line-1', materialNo: 'MAT-001', description: 'Bearing', quantity: 2, unit: 'PC', unitPrice: 10, materialCost: 20, scrapCost: 5, totalCost: 25, pricingStatus: 'priced' }]
      }),
      getQuotationRevision: jest.fn().mockResolvedValue({
        id: 'quote-1', projectId: 'project-1', costingRevisionId: 'cost-1', quotationNo: 'Q-001', revisionNo: 1,
        status: 'locked', currency: 'CNY', amount: 32, taxAmount: 4.16, total: 36.16, grossMarginRate: 0.2,
        createdAt: '2026-07-20T00:00:00.000Z', validUntil: '2026-08-19T00:00:00.000Z'
      })
    } as Pick<QuickQuotationCostingService, 'getCostingRevision' | 'getQuotationRevision'>
    const service = new QuickQuotationExcelService(
      {} as SuperBomService,
      projectService as QuickQuotationProjectService,
      costingService as QuickQuotationCostingService
    )

    const exported = await service.exportProjectWorkbook({}, 'project-1', 'zh-Hans')
    const workbook = new Workbook()
    await workbook.xlsx.load(exported.buffer as unknown as Parameters<typeof workbook.xlsx.load>[0])

    expect(exported.fileName).toContain('快速报价')
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['快速报价单', '摘要', '配置事实', '技术 BOM', '组件特性快照', '成本核算'])
    const quotation = workbook.getWorksheet('快速报价单')
    expect(quotation?.getCell('A1').value).toBe('快速报价单')
    expect(quotation?.getCell('B2').value).toBe('QQ-001')
    expect(quotation?.getCell('F2').value).toBe('Q-001')
    expect(quotation?.getCell('H4').value).toBe('已锁定')
    expect(quotation?.getRow(6).values).toEqual(expect.arrayContaining(['序号', '物料号', '零件规格 / 技术 BOM', '价格来源']))
    expect(quotation?.getRow(7).values).toEqual(expect.arrayContaining([1, 'MAT-001', 'Bearing', 'PC', 2, 10, 20, 5, 25, '价格表匹配']))
    expect(quotation?.getCell('B7').numFmt).toBe('@')
    expect(quotation?.getCell('G7').numFmt).toBe('#,##0.000000')
    expect(quotation?.getCell('K7').font.color).toEqual({ argb: 'FF059669' })
    expect(quotation?.getCell('H9').value).toBe('材料成本')
    expect(quotation?.getCell('K16').value).toBe(36.16)
    expect(quotation?.getCell('A1').fill).toEqual(expect.objectContaining({ fgColor: { argb: 'FF27272A' } }))
    expect(quotation?.getCell('J4').numFmt).toBe('0.00%')
    expect(quotation?.views[0]).toEqual(expect.objectContaining({ state: 'frozen', xSplit: 2, ySplit: 6, topLeftCell: 'C7' }))
    expect(quotation?.pageSetup).toEqual(expect.objectContaining({ orientation: 'landscape', fitToWidth: 1, printArea: 'A1:K16' }))
    expect(workbook.getWorksheet('摘要')?.getCell('A1').value).toBe('快速报价')
    expect(workbook.getWorksheet('配置事实')?.getRow(2).values).toEqual(expect.arrayContaining(['environment', 'outdoor', 'manual', 'confirmed']))
    expect(workbook.getWorksheet('技术 BOM')?.getRow(2).values).toEqual(expect.arrayContaining(['MAT-001', 'Bearing', 'pbom']))
    expect(workbook.getWorksheet('组件特性快照')?.getRow(2).values).toEqual(expect.arrayContaining([
      'source-1 · drawing-1 · run-1', 'terminal[1]', 'terminal.color', '黑', 'validated', '端子 1 颜色为黑'
    ]))
    expect(workbook.getWorksheet('组件特性快照')?.getRow(3).values).toEqual(expect.arrayContaining([
      '补充技术参考', 'effective_terminal_positions', '1,2,3,4,5'
    ]))
    expect(workbook.getWorksheet('成本核算')?.getRow(2).values).toEqual(expect.arrayContaining(['MAT-001', 10, 25, 'priced']))
  })
})

function projectFixture(): QuickQuotationProjectDetailDto {
  return {
    id: 'project-1', projectNo: 'QQ-001', name: 'Outdoor motor', familyId: 'family-1', superBomVersionId: 'version-1', status: 'priced', quantity: 1, revision: 3,
    currentTechnicalRevisionId: 'tbom-1', currentCostingRevisionId: 'cost-1', currentQuotationRevisionId: 'quote-1',
    family: { id: 'family-1', code: 'MOTOR', name: 'Motor', status: 'active' },
    version: { id: 'version-1', familyId: 'family-1', version: '1.0.0', status: 'published', revision: 1 },
    features: [], featureBindings: [], sources: [],
    facts: [{ id: 'fact-1', projectId: 'project-1', key: 'environment', value: 'outdoor', sourceType: 'manual', status: 'confirmed', revision: 1 }],
    technicalBom: {
      id: 'tbom-1', projectId: 'project-1', revisionNo: 1, status: 'locked', sourceSuperBomVersionId: 'version-1', sourcePbomRootId: 'pbom-root-1', sourcePbomMatchRunId: 'match-run-1', sourcePbomMatchId: 'match-1', sourcePbomCandidateKey: 'candidate-1', structureSnapshot: { superBomVersionId: 'version-1', nodes: [], derivedFacts: [] }, factSnapshot: [{ key: 'environment', value: 'outdoor', sourceType: 'manual' }], componentContextSnapshot: {
        schemaVersion: 1,
        sources: [{ sourceDocumentId: 'source-1', drawingDocumentId: 'drawing-1', extractionRunId: 'run-1', categoryCode: 'motor_wiring_nameplate', registryVersion: '1.0.0' }],
        components: [{ sourceDocumentId: 'source-1', componentPath: 'terminal[1]', occurrenceIndex: 1, attributes: [{
          sourceDocumentId: 'source-1', characteristicId: 'characteristic-1', attributeCode: 'terminal.color', normalizedValue: { kind: 'enum', code: 'black', label: '黑' }, displayValue: '黑', status: 'validated', confidence: 0.96, origin: 'direct',
          evidence: [{ observationId: 'observation-1', page: 1, locator: { sourceType: 'image', page: 1, coordinateSpace: 'image_normalized_0_1', box: { x: 0.1, y: 0.2, width: 0.2, height: 0.1 } }, evidenceText: '端子 1 颜色为黑', confidence: 0.97 }]
        }] }],
        supplementalAttributes: [{ sourceDocumentId: 'source-1', characteristicId: 'characteristic-2', attributeCode: 'effective_terminal_positions', normalizedValue: { kind: 'string', value: '1,2,3,4,5' }, displayValue: '1,2,3,4,5', status: 'validated', confidence: 0.95, origin: 'derived', evidence: [] }],
        excludedCounts: { unvalidated: 0, rejected: 0 }
      }, validationIssues: [], lineCount: 1,
      lines: [{ id: 'line-1', revisionId: 'tbom-1', lineKey: 'pbom:item-1', nodeType: 'material', materialNo: 'MAT-001', description: 'Bearing', specification: '6201-2ZCM', quantity: 2, unit: 'PC', position: 1, level: 1, status: 'active', sourceType: 'pbom', sourceReferences: ['standard-pbom-root:pbom-root-1'], ruleTrace: [], revision: 1 }]
    }
  }
}
