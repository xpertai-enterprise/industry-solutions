import { QuickQuotationDrawingLinkService } from './quick-quotation-drawing-link.service'

const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }

describe('QuickQuotationDrawingLinkService', () => {
  it('preserves legacy latest-run readiness and fact import semantics', async () => {
    const { service, sourceRepository, sourceIntakeService } = setup({
      status: 'processing',
      latestRunId: 'run-1'
    })

    const result = await service.linkDrawing(scope, 'project-1', 'drawing-1', 'legacy')

    expect(result.source.status).toBe('ready')
    expect(sourceRepository.create).toHaveBeenCalledWith(expect.objectContaining({ status: 'ready' }))
    expect(sourceIntakeService.importDrawingFacts).toHaveBeenCalled()
  })

  it('keeps an autonomous drawing processing until its extraction status is terminal', async () => {
    const { service, sourceRepository, sourceIntakeService } = setup({
      status: 'processing',
      latestRunId: 'run-1'
    })

    const result = await service.linkDrawing(scope, 'project-1', 'drawing-1', 'autonomous')

    expect(result.source.status).toBe('processing')
    expect(sourceRepository.create).toHaveBeenCalledWith(expect.objectContaining({ status: 'processing' }))
    expect(sourceIntakeService.importDrawingFacts).not.toHaveBeenCalled()
  })

  it('maps a terminal autonomous drawing failure into a failed quotation source', async () => {
    const { service } = setup({ status: 'failed', latestRunId: 'run-1' })

    const result = await service.linkDrawing(scope, 'project-1', 'drawing-1', 'autonomous')

    expect(result.source).toEqual(expect.objectContaining({
      status: 'failed',
      errorCode: 'drawing_failed'
    }))
  })
})

function setup(drawing: { status: string; latestRunId?: string }) {
  const projectRepository = {
    findOne: jest.fn(async () => ({ id: 'project-1', status: 'configuring', superBomVersionId: 'version-1' }))
  }
  const sourceRepository = {
    findOne: jest.fn(async () => null),
    create: jest.fn((input) => input),
    save: jest.fn(async (input) => ({ id: 'source-1', ...input }))
  }
  const drawingDocumentRepository = {
    findOne: jest.fn(async () => ({
      id: 'drawing-1',
      fileName: 'motor.pdf',
      fileRef: { source: 'platform.workspace.files', filePath: 'files/motor.pdf' },
      ...drawing
    }))
  }
  const sourceIntakeService = { importDrawingFacts: jest.fn(async () => []) }
  const factService = { invalidateProject: jest.fn(async () => undefined) }
  const service = new QuickQuotationDrawingLinkService(
    projectRepository as never,
    sourceRepository as never,
    drawingDocumentRepository as never,
    sourceIntakeService as never,
    factService as never
  )
  return { service, sourceRepository, sourceIntakeService }
}
