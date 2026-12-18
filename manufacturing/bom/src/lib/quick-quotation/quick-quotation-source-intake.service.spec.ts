import * as XLSX from 'xlsx'
import {
  QuickQuoteFeatureDefinition,
  QuickQuoteFeatureSourceBinding,
  QuickQuotationSourceDocument
} from './quick-quotation.entities'
import {
  extractDocumentAttributeObservations,
  extractExcelAttributeObservations,
  QuickQuotationSourceIntakeService,
  resolveBoundSourceCandidates
} from './quick-quotation-source-intake.service'

describe('QuickQuotationSourceIntakeService adapters', () => {
  it('extracts arbitrary key/value and tabular Excel attributes with cell evidence', () => {
    const workbook = XLSX.utils.book_new()
    const sheet = XLSX.utils.aoa_to_sheet([
      ['custom_dimension', 42]
    ])
    XLSX.utils.book_append_sheet(workbook, sheet, 'Configuration')
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['custom_grade', 'description'],
      ['G7', 'sample']
    ]), 'Table')

    const observations = extractExcelAttributeObservations(XLSX.write(workbook, {
      type: 'buffer',
      bookType: 'xlsx'
    }) as Buffer)

    expect(observations).toEqual(expect.arrayContaining([
      expect.objectContaining({
        attributeCode: 'custom_dimension',
        value: 42,
        sourceCategoryCode: 'Configuration',
        locator: 'Configuration!B1'
      }),
      expect.objectContaining({
        attributeCode: 'custom_grade',
        value: 'G7',
        locator: 'Table!A2'
      })
    ]))
  })

  it('extracts generic text attributes without business-name parsing branches', () => {
    expect(extractDocumentAttributeObservations([
      '# agreement',
      'arbitrary_feature: A-19',
      'custom_count = 3',
      'free paragraph without an attribute delimiter'
    ].join('\n'))).toEqual([
      expect.objectContaining({ attributeCode: 'arbitrary_feature', value: 'A-19', locator: 'line:2' }),
      expect.objectContaining({ attributeCode: 'custom_count', value: 3, locator: 'line:3' })
    ])
  })

  it('maps extracted attributes only through versioned bindings and honors confirmation policy', () => {
    const features = [
      Object.assign(new QuickQuoteFeatureDefinition(), {
        key: 'arbitrary_numeric_feature',
        valueType: 'number' as const,
        active: true
      }),
      Object.assign(new QuickQuoteFeatureDefinition(), {
        key: 'arbitrary_text_feature',
        valueType: 'string' as const,
        active: true
      })
    ]
    const bindings = [
      Object.assign(new QuickQuoteFeatureSourceBinding(), {
        featureKey: 'arbitrary_numeric_feature',
        sourceKind: 'excel_attribute' as const,
        sourceCategoryCode: 'Configuration',
        sourceAttributeCode: 'external.numeric',
        priority: 10,
        confirmationPolicy: 'trusted_source' as const,
        active: true
      }),
      Object.assign(new QuickQuoteFeatureSourceBinding(), {
        featureKey: 'arbitrary_text_feature',
        sourceKind: 'excel_attribute' as const,
        sourceCategoryCode: '',
        sourceAttributeCode: 'external.text',
        priority: 20,
        confirmationPolicy: 'manual' as const,
        active: true
      })
    ]

    expect(resolveBoundSourceCandidates([
      {
        attributeCode: 'EXTERNAL.NUMERIC',
        sourceCategoryCode: 'configuration',
        value: '12.5',
        locator: 'Configuration!B2',
        evidenceText: 'external.numeric: 12.5'
      },
      {
        attributeCode: 'external.text',
        value: 'custom-value',
        locator: 'Configuration!B3',
        evidenceText: 'external.text: custom-value',
        confidence: 0.72,
        page: 1,
        box: { x: 0.1, y: 0.2, width: 0.3, height: 0.1 }
      }
    ], bindings, features)).toEqual([
      expect.objectContaining({
        featureKey: 'arbitrary_numeric_feature',
        value: 12.5,
        status: 'confirmed'
      }),
      expect.objectContaining({
        featureKey: 'arbitrary_text_feature',
        value: 'custom-value',
        status: 'candidate',
        confidence: 0.72,
        page: 1,
        box: { x: 0.1, y: 0.2, width: 0.3, height: 0.1 }
      })
    ])
  })

  it('stops image extraction and rejects any partial source candidates', async () => {
    const source = Object.assign(new QuickQuotationSourceDocument(), {
      id: 'source-1',
      projectId: 'project-1',
      type: 'image' as const,
      name: 'case.jpg',
      status: 'processing' as const
    })
    const sourceRepository = {
      findOne: jest.fn(async () => source),
      save: jest.fn(async (item) => item)
    }
    const factService = { rejectFactsBySourceReference: jest.fn(async () => 1) }
    const service = createSourceIntakeService(sourceRepository, factService)

    const result = await service.stopSourceExtraction({}, 'source-1')

    expect(result).toEqual(expect.objectContaining({ status: 'failed', errorCode: 'user_stopped' }))
    expect(factService.rejectFactsBySourceReference).toHaveBeenCalledWith(
      {},
      'project-1',
      expect.anything()
    )
  })

  it('restarts a failed image source after clearing stale candidates and errors', async () => {
    const source = Object.assign(new QuickQuotationSourceDocument(), {
      id: 'source-1',
      projectId: 'project-1',
      type: 'image' as const,
      name: 'case.jpg',
      status: 'failed' as const,
      errorCode: 'assistant_task_failed',
      errorMessage: 'failed',
      file: { source: 'platform.workspace.files', filePath: 'files/case.jpg' },
      understoodFileId: 'understood-1',
      fileAssetId: 'asset-1'
    })
    const sourceRepository = {
      findOne: jest.fn(async () => source),
      save: jest.fn(async (item) => item)
    }
    const factService = { rejectFactsBySourceReference: jest.fn(async () => 2) }
    const service = createSourceIntakeService(sourceRepository, factService)

    const executionId = '26b244fc-9b02-49eb-a4c7-7c98ce9c595e'
    const result = await service.restartSourceExtraction({}, 'source-1', undefined, executionId)

    expect(result).toEqual(expect.objectContaining({
      status: 'processing',
      extractionExecutionId: executionId,
      errorCode: null,
      errorMessage: null
    }))
    expect(factService.rejectFactsBySourceReference).toHaveBeenCalled()
  })

  it('records terminal extraction failure for a non-image source that has no managed continuation', async () => {
    const source = Object.assign(new QuickQuotationSourceDocument(), {
      id: 'source-1',
      projectId: 'project-1',
      type: 'technical_agreement' as const,
      name: 'agreement.pdf',
      status: 'processing' as const
    })
    const sourceRepository = {
      findOne: jest.fn(async () => source),
      save: jest.fn(async (item) => item)
    }
    const service = createSourceIntakeService(sourceRepository, {})

    await expect(service.reportSourceExtractionFailure(
      {},
      'source-1',
      'document_understanding_unavailable',
      'No evidence-backed content was extracted.'
    )).rejects.toThrow(/image/i)
    expect(sourceRepository.save).not.toHaveBeenCalled()

    const result = await service.reportAutonomousSourceExtractionFailure(
      {},
      'source-1',
      'document_understanding_unavailable',
      'No evidence-backed content was extracted.'
    )

    expect(result).toEqual(expect.objectContaining({
      status: 'failed',
      errorCode: 'document_understanding_unavailable'
    }))
    expect(sourceRepository.save).toHaveBeenCalled()
  })

  it('rejects finalize calls from an older extraction attempt', async () => {
    const source = Object.assign(new QuickQuotationSourceDocument(), {
      id: 'source-1',
      projectId: 'project-1',
      type: 'image' as const,
      name: 'case.jpg',
      status: 'processing' as const,
      extractionExecutionId: '26b244fc-9b02-49eb-a4c7-7c98ce9c595e'
    })
    const sourceRepository = { findOne: jest.fn(async () => source) }
    const service = createSourceIntakeService(sourceRepository, {})

    await expect(service.finalizeSourceExtraction(
      {},
      'source-1',
      '61ebc10b-df3f-40d1-9239-aac65febf933'
    )).rejects.toThrow('attempt is stale')
  })
})

function createSourceIntakeService(sourceRepository: object, factService: object) {
  return new QuickQuotationSourceIntakeService(
    {} as never,
    sourceRepository as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    factService as never
  )
}
