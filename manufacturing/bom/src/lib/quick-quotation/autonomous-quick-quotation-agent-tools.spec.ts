import { Workbook } from 'exceljs'
import { z } from 'zod/v3'
import {
  ArtifactsRuntimeCapability,
  KnowledgebaseRuntimeCapability,
  WorkspaceFilesRuntimeCapability,
  type IAgentMiddlewareContext
} from '@xpert-ai/plugin-sdk'
import { BOM_AUTONOMOUS_QUICK_QUOTATION_TOOL_NAMES } from '../constants'
import {
  createAutonomousQuickQuotationAgentTools,
  type AutonomousQuickQuotationAgentToolServices
} from './autonomous-quick-quotation-agent-tools'

const projectId = 'project-1'
const sourceId = 'source-1'
const factId = 'fact-1'
const technicalRevisionId = 'technical-1'
const costingRevisionId = 'costing-1'
const quotationId = 'quotation-1'

describe('Quick Quotation backend Agent tools', () => {
  it('registers the complete exact ordered tool capability contract', () => {
    const { tools } = setup()

    expect(tools.map((tool) => tool.name)).toEqual([...BOM_AUTONOMOUS_QUICK_QUOTATION_TOOL_NAMES])
    expect(new Set(tools.map((tool) => tool.name)).size).toBe(BOM_AUTONOMOUS_QUICK_QUOTATION_TOOL_NAMES.length)
  })

  it('keeps every Agent input flat and bounded to at most five top-level fields', () => {
    const { tools } = setup()

    for (const tool of tools) {
      const shape = objectShape(tool.schema as z.ZodTypeAny)
      expect(Object.keys(shape).length).toBeLessThanOrEqual(5)
      for (const field of Object.values(shape)) {
        expect(containsObjectSchema(field)).toBe(false)
      }
    }
  })

  it('returns flat catalog choices and compact PBOM/source continuation context', async () => {
    const { tools } = setup()
    const byName = toolMap(tools)
    const catalog = JSON.parse(String(await byName.get('bom_auto_quick_quotation_list_catalog')?.invoke({})))
    const matched = JSON.parse(String(await byName.get('bom_auto_quick_quotation_match_pbom_candidates')?.invoke({
      projectId
    })))
    const synced = JSON.parse(String(await byName.get('bom_auto_quick_quotation_sync_sources')?.invoke({
      projectId
    })))

    expect(catalog.options[0]).toEqual({
      familyId: 'family-1', familyCode: 'MOTOR', familyName: 'Motor',
      versionId: 'version-1', version: '1.0.0'
    })
    expect(matched.match.candidates[0]).toEqual(expect.objectContaining({
      rank: 1,
      candidateKey: 'candidate-1',
      rootId: 'root-1',
      eligible: true,
      detailAvailable: true
    }))
    expect(JSON.stringify(matched)).not.toContain('featureDifferences')
    expect(catalog).not.toHaveProperty('message')
    expect(matched).not.toHaveProperty('message')
    expect(synced).toEqual(expect.objectContaining({
      projectId,
      sourceCounts: { ready: 1, processing: 0, failed: 0 },
      failedSources: [],
      candidateFacts: []
    }))
    expect(synced).not.toHaveProperty('sources')
    expect(synced).not.toHaveProperty('importedFacts')
    expect(synced).not.toHaveProperty('message')
  })

  it('reads a Workspace attachment and persists it through the governed source intake service', async () => {
    const { tools, services, workspaceFiles } = setup()
    const upload = toolMap(tools).get('bom_auto_quick_quotation_upload_source')
    if (!upload) throw new Error('Upload tool is missing')

    const raw = await upload.invoke({
      projectId,
      sourceDocumentType: 'technical_agreement',
      filePath: '/workspace/files/inbox/customer-agreement.pdf'
    })
    const result = JSON.parse(String(raw))

    expect(workspaceFiles.readRuntimeBuffer).toHaveBeenCalledWith('/workspace/files/inbox/customer-agreement.pdf')
    expect(services.sourceUploadService.uploadAutonomous).toHaveBeenCalledWith(
      workspaceFiles,
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        userId: 'user-1',
        xpertId: 'xpert-1',
        conversationId: 'conversation-1'
      }),
      projectId,
      'technical_agreement',
      expect.objectContaining({
        originalname: 'customer-agreement.pdf',
        mimetype: 'application/pdf',
        buffer: expect.any(Buffer)
      })
    )
    expect(result).toMatchObject({
      code: 'quick_quotation_source_uploaded',
      projectId,
      sourceId,
      status: 'ready'
    })
  })

  it('rejects inline data URLs instead of accepting file bytes through an Agent tool call', async () => {
    const { tools, services } = setup()
    const upload = toolMap(tools).get('bom_auto_quick_quotation_upload_source')
    if (!upload) throw new Error('Upload tool is missing')

    await expect(upload.invoke({
      projectId,
      sourceDocumentType: 'image',
      filePath: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'
    })).rejects.toThrow(/never base64 or a data URL/)
    expect(services.sourceUploadService.uploadAutonomous).not.toHaveBeenCalled()
  })

  it('wires the autonomous governed sequence through locks and returns a governed Excel download', async () => {
    const { tools, services, workspaceFiles, artifacts } = setup()
    const byName = toolMap(tools)

    await byName.get('bom_auto_quick_quotation_create_project')?.invoke({
      name: '客户电机快速报价',
      customerName: '客户 A',
      familyId: 'family-1',
      superBomVersionId: 'version-1',
      quantity: 2
    })
    await byName.get('bom_auto_quick_quotation_accept_facts')?.invoke({
      projectId,
      factIds: [factId]
    })
    await byName.get('bom_auto_quick_quotation_match_pbom_candidates')?.invoke({
      projectId
    })
    await byName.get('bom_auto_quick_quotation_select_pbom_candidate')?.invoke({
      projectId,
      candidateKey: 'candidate-1'
    })
    await byName.get('bom_auto_quick_quotation_generate_technical_bom')?.invoke({ projectId })
    await byName.get('bom_auto_quick_quotation_validate_technical_bom')?.invoke({ technicalRevisionId })
    await byName.get('bom_auto_quick_quotation_lock_technical_bom')?.invoke({ technicalRevisionId })
    const previewRaw = await byName.get('bom_auto_quick_quotation_preview_costing')?.invoke({ projectId })
    await byName.get('bom_auto_quick_quotation_create_costing')?.invoke({ projectId })
    await byName.get('bom_auto_quick_quotation_lock_costing')?.invoke({ costingRevisionId })
    await byName.get('bom_auto_quick_quotation_publish_semantic_snapshot')?.invoke({ projectId })
    const qualityRaw = await byName.get('bom_auto_quick_quotation_check_semantic_quality')?.invoke({ projectId })
    await byName.get('bom_auto_quick_quotation_create_quotation')?.invoke({ projectId })
    await byName.get('bom_auto_quick_quotation_lock_quotation')?.invoke({ quotationId })
    const exportTool = byName.get('bom_auto_quick_quotation_export_excel')
    if (!exportTool) throw new Error('Export tool is missing')
    const exported = await exportTool.invoke({
      id: 'export-call-1',
      name: exportTool.name,
      type: 'tool_call',
      args: { projectId, locale: 'zh-Hans' }
    })

    expect(JSON.parse(String(previewRaw))).toMatchObject({
      code: 'quick_quotation_costing_previewed',
      summary: { unpricedLineCount: 0 }
    })
    expect(services.projectService.createProject).toHaveBeenCalled()
    expect(services.projectService.acceptConfigurationFacts).toHaveBeenCalledWith(expect.any(Object), projectId, [factId])
    expect(services.projectService.matchPbomCandidates).toHaveBeenCalledWith(
      expect.any(Object),
      projectId,
      { knowledgebase: { name: 'knowledgebase-runtime' } }
    )
    expect(services.projectService.selectPbomCandidate).toHaveBeenCalled()
    expect(services.projectService.generateTechnicalBom).toHaveBeenCalled()
    expect(services.projectService.validateTechnicalBom).toHaveBeenCalled()
    expect(services.projectService.lockTechnicalBom).toHaveBeenCalled()
    expect(services.costingService.previewCostingRevision).toHaveBeenCalled()
    expect(services.costingService.createCostingRevision).toHaveBeenCalled()
    expect(services.costingService.lockCostingRevision).toHaveBeenCalled()
    expect(services.ontologyService.publish).toHaveBeenCalledWith(expect.any(Object), projectId)
    expect(services.ontologyQueryService.evaluateQuotationQualityGate).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        project: expect.objectContaining({ id: projectId }),
        costing: expect.objectContaining({ id: costingRevisionId })
      })
    )
    expect(JSON.parse(String(qualityRaw))).toMatchObject({
      code: 'quick_quotation_semantic_quality_passed',
      projectId,
      passed: true
    })
    expect(services.costingService.createQuotationRevision).toHaveBeenCalled()
    expect(services.costingService.lockQuotationRevision).toHaveBeenCalled()
    expect(services.costingService.requireLockedQuotationExportChain).toHaveBeenCalledWith(
      expect.any(Object),
      projectId
    )
    expect(services.excelService.exportProjectWorkbook).toHaveBeenCalledWith(
      expect.any(Object), projectId, 'zh-Hans'
    )
    expect(workspaceFiles.writeRuntimeBuffer).toHaveBeenCalledWith(expect.objectContaining({
      originalName: 'QQ-001-快速报价.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      folder: `files/quick-quotation/${projectId}/exports`,
      buffer: expect.any(Buffer)
    }))
    expect(artifacts.createArtifact).toHaveBeenCalledWith(expect.objectContaining({
      source: expect.objectContaining({
        resourceType: 'quick_quotation_excel',
        resourceId: projectId,
        checksum: quotationId
      }),
      kind: 'file'
    }))
    expect(artifacts.ensureArtifactVersion).toHaveBeenCalledWith(expect.objectContaining({
      artifactId: 'artifact-1',
      sourceVersionId: quotationId,
      workspaceFileRef: expect.objectContaining({
        source: 'platform.workspace.files',
        filePath: `files/quick-quotation/${projectId}/exports/QQ-001-快速报价.xlsx`
      }),
      fileName: 'QQ-001-快速报价.xlsx',
      mimeType: 'application/octet-stream',
      metadata: expect.objectContaining({
        originalMimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      }),
      sha256: expect.stringMatching(/^[a-f0-9]{64}$/)
    }))
    expect(artifacts.ensureArtifactShare).toHaveBeenCalledWith(expect.objectContaining({
      artifactId: 'artifact-1',
      artifactVersionId: 'artifact-version-1',
      versionMode: 'version',
      access: { mode: 'owner_only' },
      presentation: { disposition: 'attachment', allowDownload: true }
    }))
    expect(JSON.parse(String(exported.content))).toMatchObject({
      code: 'quick_quotation_excel_exported',
      projectId,
      download: {
        url: 'https://files.example/artifacts/share/quick-quotation-1',
        fileName: 'QQ-001-快速报价.xlsx'
      },
      file: {
        source: 'platform.workspace.files',
        filePath: `files/quick-quotation/${projectId}/exports/QQ-001-快速报价.xlsx`
      }
    })
    expect(exported).toMatchObject({
      artifact: {
        files: [expect.objectContaining({
          fileName: 'QQ-001-快速报价.xlsx',
          extension: 'xlsx',
          filePath: `files/quick-quotation/${projectId}/exports/QQ-001-快速报价.xlsx`,
          fileUrl: 'https://files.example/artifacts/share/quick-quotation-1',
          artifactId: 'artifact-1',
          artifactVersionId: 'artifact-version-1',
          fileRef: expect.objectContaining({
            source: 'platform.workspace.files',
            filePath: `files/quick-quotation/${projectId}/exports/QQ-001-快速报价.xlsx`
          })
        })]
      }
    })
  })
})

function setup() {
  const project = projectFixture()
  const technicalDraft = technicalFixture('draft')
  const technicalValidated = technicalFixture('validated')
  const technicalLocked = technicalFixture('locked')
  const costing = costingFixture('validated')
  const costingLocked = costingFixture('locked')
  const quotation = quotationFixture('priced')
  const quotationLocked = quotationFixture('locked')
  const workbookBuffer = createWorkbookBuffer()

  const services = {
    superBomService: {
      listLibrary: jest.fn(async () => [{
        id: 'family-1', code: 'MOTOR', name: 'Motor', status: 'active', activeVersionId: 'version-1',
        versions: [{ id: 'version-1', version: '1.0.0', status: 'published', featureCount: 1, bindingCount: 1, nodeCount: 1, ruleCount: 0 }]
      }])
    },
    projectService: {
      createProject: jest.fn(async () => project),
      getProject: jest.fn(async () => project),
      linkAutonomousDrawing: jest.fn(async () => ({ source: project.sources[0], importedFacts: project.facts })),
      upsertFact: jest.fn(async () => project.facts[0]),
      reviewConfigurationFact: jest.fn(async () => project.facts),
      acceptConfigurationFacts: jest.fn(async () => project.facts),
      matchPbomCandidates: jest.fn(async () => ({ ...project, status: 'pbom_review', pbomMatch: project.pbomMatch })),
      selectPbomCandidate: jest.fn(async () => ({
        ...project,
        currentPbomMatchId: 'match-run-1',
        selectedPbomCandidateKey: 'candidate-1',
        selectedPbomRootId: 'root-1'
      })),
      generateTechnicalBom: jest.fn(async () => technicalDraft),
      validateTechnicalBom: jest.fn(async () => technicalValidated),
      lockTechnicalBom: jest.fn(async () => technicalLocked)
    },
    costingService: {
      requireLockedQuotationExportChain: jest.fn(async () => ({
        project,
        costing: costingLocked,
        quotation: quotationLocked
      })),
      previewCostingRevision: jest.fn(async () => costing),
      createCostingRevision: jest.fn(async () => costing),
      lockCostingRevision: jest.fn(async () => costingLocked),
      createQuotationRevision: jest.fn(async () => quotation),
      lockQuotationRevision: jest.fn(async () => quotationLocked),
      getCostingRevision: jest.fn(async () => costingLocked),
      getQuotationRevision: jest.fn(async () => quotationLocked)
    },
    excelService: {
      exportProjectWorkbook: jest.fn(async () => ({
        fileName: 'QQ-001-快速报价.xlsx',
        buffer: await workbookBuffer
      }))
    },
    sourceUploadService: {
      uploadAutonomous: jest.fn(async () => ({
        source: project.sources[0],
        importedFacts: project.facts,
        warnings: []
      }))
    },
    ontologyQueryService: {
      isConfigured: jest.fn(() => true),
      queryEntities: jest.fn(async () => ({
        resourceId: 'bom-quotation-qq-001',
        snapshotId: 'snapshot-1',
        graphVersion: 'graph-1',
        items: [],
        resolution: { status: 'not_found', scoreGap: null }
      })),
      getEntityNeighborhood: jest.fn(),
      findSimilarQuotationProjects: jest.fn(async () => []),
      evaluateQuotationQualityGate: jest.fn(async () => ({
        passed: true,
        resourceId: 'bom-quotation-qq-001',
        snapshotId: 'snapshot-1',
        graphVersion: 'graph-1',
        checks: [
          {
            code: 'project_current',
            status: 'passed',
            message: '项目语义快照与当前修订一致。'
          }
        ]
      }))
    },
    ontologyService: {
      publish: jest.fn(async () => ({
        resourceId: 'bom-quotation-qq-001',
        snapshotId: 'snapshot-1',
        graphVersion: 'graph-1',
        sourceVersion: 'project-r1.tbom-r1.cost-r1.quote-none',
        warnings: []
      }))
    }
  } as unknown as jest.Mocked<AutonomousQuickQuotationAgentToolServices>

  const workspaceFiles = {
    readRuntimeBuffer: jest.fn(async () => ({
      buffer: Buffer.from('customer technical agreement'),
      name: 'customer-agreement.pdf',
      mimeType: 'application/pdf',
      reference: {
        source: 'platform.workspace.files',
        filePath: 'files/inbox/customer-agreement.pdf',
        workspacePath: '/workspace/files/inbox/customer-agreement.pdf',
        originalName: 'customer-agreement.pdf',
        mimeType: 'application/pdf'
      }
    })),
    writeRuntimeBuffer: jest.fn(async (input: { originalName: string; folder: string; buffer: Buffer }) => ({
      name: input.originalName,
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      url: 'workspace://quotation-excel',
      reference: {
        source: 'platform.workspace.files',
        filePath: `${input.folder}/${input.originalName}`,
        workspacePath: `/workspace/${input.folder}/${input.originalName}`,
        originalName: input.originalName,
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        size: input.buffer.length
      }
    }))
  }
  const artifacts = {
    createArtifact: jest.fn(async () => ({
      id: 'artifact-1',
      pluginName: '@xpert-ai/plugin-bom',
      resourceType: 'quick_quotation_excel',
      resourceId: projectId,
      kind: 'file',
      status: 'active'
    })),
    ensureArtifactVersion: jest.fn(async () => ({
      version: {
        id: 'artifact-version-1',
        artifactId: 'artifact-1',
        versionNumber: 1,
        status: 'active',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      },
      outcome: 'created'
    })),
    ensureArtifactShare: jest.fn(async () => ({
      link: {
        id: 'artifact-link-1',
        artifactId: 'artifact-1',
        artifactVersionId: 'artifact-version-1',
        versionMode: 'version',
        slug: 'quick-quotation-1',
        publicUrl: 'https://files.example/artifacts/share/quick-quotation-1',
        accessMode: 'owner_only',
        status: 'active',
        disposition: 'attachment',
        allowDownload: true
      },
      outcome: 'created'
    }))
  }
  const capabilities = {
    require: jest.fn((capability) => {
      if (capability === WorkspaceFilesRuntimeCapability) return workspaceFiles
      if (capability === ArtifactsRuntimeCapability) return artifacts
      throw new Error('Unexpected required capability')
    }),
    get: jest.fn((capability) => capability === KnowledgebaseRuntimeCapability
      ? { name: 'knowledgebase-runtime' }
      : undefined)
  }
  const context = {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    userId: 'user-1',
    workspaceId: 'workspace-1',
    xpertId: 'xpert-1',
    conversationId: 'conversation-1',
    runtime: { capabilities }
  } as unknown as IAgentMiddlewareContext
  const tools = createAutonomousQuickQuotationAgentTools(
    services,
    { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' },
    context
  )
  return { tools, services, workspaceFiles, artifacts }
}

function projectFixture() {
  return {
    id: projectId,
    projectNo: 'QQ-001',
    name: '客户电机快速报价',
    customerName: '客户 A',
    familyId: 'family-1',
    superBomVersionId: 'version-1',
    status: 'closed',
    quantity: 2,
    revision: 1,
    currentTechnicalRevisionId: technicalRevisionId,
    currentCostingRevisionId: costingRevisionId,
    currentQuotationRevisionId: quotationId,
    technicalBom: technicalFixture('locked'),
    sources: [{
      id: sourceId,
      projectId,
      type: 'technical_agreement',
      name: 'customer-agreement.pdf',
      status: 'ready'
    }],
    features: [{
      id: 'feature-1',
      versionId: 'version-1',
      key: 'model',
      name: '型号',
      valueType: 'string',
      required: true,
      matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 1, missingPolicy: 'block' },
      options: [],
      position: 1,
      active: true
    }],
    featureBindings: [],
    facts: [{
      id: factId,
      projectId,
      key: 'model',
      value: 'YBX5',
      sourceType: 'technical_agreement',
      sourceReference: `technical_agreement:${sourceId}:model`,
      status: 'confirmed',
      confidence: 0.98,
      evidence: { documentId: sourceId, evidenceText: '型号 YBX5' },
      revision: 1
    }],
    pbomMatch: {
      runId: 'match-run-1',
      matchId: 'match-1',
      status: 'pending',
      warnings: [],
      candidates: [{
        candidateKey: 'candidate-1', localRootId: 'root-1', itemNumber: 'MOTOR-001', name: 'Motor PBOM',
        score: 1, confidence: 1, rank: 1, decision: 'eligible', differenceCount: 0,
        eligible: true, detailAvailable: true, disqualificationReasons: [], featureDifferences: [],
        roleCoverage: { required: 1, matched: 1, missingRoleKeys: [] }
      }]
    }
  } as never
}

function technicalFixture(status: 'draft' | 'validated' | 'locked') {
  return {
    id: technicalRevisionId,
    projectId,
    revisionNo: 1,
    status,
    sourceSuperBomVersionId: 'version-1',
    structureSnapshot: { superBomVersionId: 'version-1', nodes: [], derivedFacts: [] },
    factSnapshot: [],
    validationIssues: [],
    lineCount: 1,
    lines: []
  } as never
}

function costingFixture(status: 'validated' | 'locked') {
  return {
    id: costingRevisionId,
    projectId,
    technicalBomRevisionId: technicalRevisionId,
    revisionNo: 1,
    status,
    assumptions: { currency: 'CNY' },
    summary: {
      materialCost: 100, scrapCost: 0, manufacturingCost: 0, salesCost: 0,
      subtotal: 100, taxAmount: 13, total: 113, grossMarginAmount: 0,
      grossMarginRate: 0, unpricedLineCount: 0
    },
    lines: []
  } as never
}

function quotationFixture(status: 'priced' | 'locked') {
  return {
    id: quotationId,
    projectId,
    costingRevisionId,
    quotationNo: 'QT-001',
    revisionNo: 1,
    status,
    currency: 'CNY',
    amount: 100,
    taxAmount: 13,
    total: 113,
    grossMarginRate: 0,
    validUntil: '2026-08-21T00:00:00.000Z',
    lockedAt: status === 'locked' ? '2026-07-22T00:00:00.000Z' : undefined
  } as never
}

async function createWorkbookBuffer() {
  const workbook = new Workbook()
  const sheet = workbook.addWorksheet('快速报价单')
  sheet.addRow(['报价单号', 'QT-001'])
  return Buffer.from(await workbook.xlsx.writeBuffer())
}

function toolMap(tools: ReturnType<typeof createAutonomousQuickQuotationAgentTools>) {
  return new Map(tools.map((tool) => [tool.name, tool]))
}

function objectShape(schema: z.ZodTypeAny): z.ZodRawShape {
  const unwrapped = unwrapSchema(schema)
  if (!(unwrapped instanceof z.ZodObject)) throw new Error('Expected a top-level Zod object schema')
  return unwrapped.shape
}

function containsObjectSchema(schema: z.ZodTypeAny): boolean {
  const unwrapped = unwrapSchema(schema)
  if (unwrapped instanceof z.ZodObject) return true
  if (unwrapped instanceof z.ZodUnion) {
    return unwrapped._def.options.some((option: z.ZodTypeAny) => containsObjectSchema(option))
  }
  if (unwrapped instanceof z.ZodArray) return containsObjectSchema(unwrapped.element)
  return false
}

function unwrapSchema(schema: z.ZodTypeAny): z.ZodTypeAny {
  if (schema instanceof z.ZodEffects) return unwrapSchema(schema.innerType())
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) return unwrapSchema(schema.unwrap())
  if (schema instanceof z.ZodDefault) return unwrapSchema(schema.removeDefault())
  return schema
}
