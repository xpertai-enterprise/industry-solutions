import type { Repository } from 'typeorm'
import { DrawingExtractionService } from './drawing-extraction.service'
import { buildHumanClassificationOverrideEvidence } from './drawing-classification-override'
import type {
  DrawingAttributeObservation,
  DrawingExtractionRun,
  DrawingMaterialCharacteristic,
  DrawingReviewIssue,
  DrawingSourceDocument
} from './drawing-material.entities'
import type { DrawingRegistryService } from './drawing-registry.service'

function repositoryDouble<TEntity extends object>(value: object): Repository<TEntity> {
  return value as Repository<TEntity>
}

function serviceDouble<TService>(value: object): TService {
  return value as TService
}

describe('DrawingExtractionService classification correction', () => {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'engineer-1' }

  it('creates an auditable replacement run locked to the selected active category', async () => {
    const document = {
      id: 'document-1',
      format: 'pdf',
      latestRunId: 'run-1',
      status: 'needs_review'
    } as DrawingSourceDocument
    const current = {
      id: 'run-1',
      documentId: 'document-1',
      sequence: 1,
      current: true,
      status: 'needs_review',
      categoryCode: 'shock_absorbing_ring'
    } as DrawingExtractionRun
    const documentRepository = {
      findOne: jest.fn(async () => document),
      save: jest.fn(async (value: DrawingSourceDocument) => value)
    }
    const runRepository = {
      findOne: jest.fn(async () => current),
      count: jest.fn(async () => 1),
      create: jest.fn((value: DrawingExtractionRun) => value),
      save: jest.fn(async (value: DrawingExtractionRun) => {
        if (!value.id) value.id = 'run-2'
        return value
      })
    }
    const characteristicRepository = { update: jest.fn(async () => ({ affected: 3 })) }
    const issueRepository = { update: jest.fn(async () => ({ affected: 2 })) }
    const registry = {
      getCategory: jest.fn(async () => ({
        code: 'lead_wire_assembly',
        status: 'active',
        activeVersion: '1.2.0',
        ontologyResourceId: 'ontology-1',
        ontologySnapshotId: 'snapshot-1',
        ontologyGraphVersion: 'graph-3'
      }))
    }
    const service = new DrawingExtractionService(
      serviceDouble({}),
      repositoryDouble<DrawingSourceDocument>(documentRepository),
      repositoryDouble<DrawingExtractionRun>(runRepository),
      repositoryDouble<DrawingAttributeObservation>({}),
      repositoryDouble<DrawingMaterialCharacteristic>(characteristicRepository),
      repositoryDouble<DrawingReviewIssue>(issueRepository),
      serviceDouble<DrawingRegistryService>(registry),
      serviceDouble({}),
      serviceDouble({})
    )

    const replacement = await service.correctClassification(
      'document-1',
      'lead_wire_assembly',
      '标题栏名称和物料结构均为引出线组件',
      scope
    )

    expect(current).toMatchObject({ current: false, status: 'superseded' })
    expect(characteristicRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1', runId: 'run-1' }),
      { status: 'superseded' }
    )
    expect(issueRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant-1', organizationId: 'org-1', runId: 'run-1', status: 'open' }),
      expect.objectContaining({
        status: 'rejected',
        resolvedById: 'engineer-1',
        resolutionComment: "Superseded by manual category correction to 'lead_wire_assembly'"
      })
    )
    expect(replacement).toMatchObject({
      id: 'run-2',
      current: true,
      status: 'queued',
      supersedesRunId: 'run-1',
      categoryCode: 'lead_wire_assembly',
      registryVersion: '1.2.0',
      classificationConfidence: 1,
      classificationCandidates: [{ categoryCode: 'lead_wire_assembly', confidence: 1 }]
    })
    expect(replacement.classificationEvidenceText).toContain('[human_classification_override]')
    expect(document).toMatchObject({ latestRunId: 'run-2', status: 'queued' })
  })

  it('keeps the human-selected category even when the model submits a conflicting category', async () => {
    const run = {
      id: 'run-2',
      documentId: 'document-1',
      current: true,
      status: 'classifying',
      categoryCode: 'lead_wire_assembly',
      classificationConfidence: 1,
      classificationEvidenceText: buildHumanClassificationOverrideEvidence('人工确认是引出线组件'),
      pageOrientations: {
        '1': {
          page: 1,
          recognitionRotation: 0,
          confidence: 1,
          source: 'layout_heuristic',
          coordinateSpace: 'recognition_page_normalized_0_1'
        }
      }
    } as DrawingExtractionRun
    const document = {
      id: 'document-1',
      format: 'image',
      latestRunId: 'run-2',
      status: 'classifying'
    } as DrawingSourceDocument
    const runRepository = {
      findOne: jest.fn(async () => run),
      save: jest.fn(async (value: DrawingExtractionRun) => value)
    }
    const documentRepository = {
      findOne: jest.fn(async () => document),
      save: jest.fn(async (value: DrawingSourceDocument) => value)
    }
    const registry = {
      getConfig: jest.fn(() => ({ classificationThreshold: 0.9, classificationMargin: 0.15 })),
      getCategory: jest.fn(async (_scope, categoryCode: string) => ({
        code: categoryCode,
        status: 'active',
        activeVersion: '1.2.0'
      })),
      getTargets: jest.fn(async () => ({ targets: [{ attributeCode: 'wire.total_length' }] }))
    }
    const service = new DrawingExtractionService(
      serviceDouble({}),
      repositoryDouble<DrawingSourceDocument>(documentRepository),
      repositoryDouble<DrawingExtractionRun>(runRepository),
      repositoryDouble<DrawingAttributeObservation>({}),
      repositoryDouble<DrawingMaterialCharacteristic>({}),
      repositoryDouble<DrawingReviewIssue>({}),
      serviceDouble<DrawingRegistryService>(registry),
      serviceDouble({}),
      serviceDouble({})
    )

    const result = await service.saveClassification({
      documentId: 'document-1',
      runId: 'run-2',
      materialNo: '551060342300',
      categoryCode: 'shock_absorbing_ring',
      confidence: 0.51,
      secondCandidateConfidence: 0.5,
      candidates: [
        { categoryCode: 'shock_absorbing_ring', confidence: 0.51 },
        { categoryCode: 'lead_wire_assembly', confidence: 0.5 }
      ],
      evidenceText: '标题栏：引出线组件',
      page: 1,
      box: { x: 0.1, y: 0.8, width: 0.2, height: 0.05 }
    }, scope)

    expect(registry.getCategory).toHaveBeenCalledWith(expect.anything(), 'lead_wire_assembly')
    expect(result.run).toMatchObject({
      categoryCode: 'lead_wire_assembly',
      classificationConfidence: 1,
      secondCandidateConfidence: 0,
      status: 'extracting'
    })
    expect(result.run.classificationEvidenceText).toContain('[model_classification_evidence] 标题栏：引出线组件')
  })
})
