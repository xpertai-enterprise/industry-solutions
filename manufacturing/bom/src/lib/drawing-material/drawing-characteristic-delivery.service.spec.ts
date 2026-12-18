import type { Repository } from 'typeorm'
import {
  DrawingAttributeObservation,
  DrawingAttributeDefinition,
  DrawingAttributeProposal,
  DrawingDeliveryRecord,
  DrawingExtractionRun,
  DrawingMaterialCategory,
  DrawingMaterialCharacteristic,
  DrawingOutputMappingProfile,
  DrawingRecognitionBatch,
  DrawingRecognitionBatchItem,
  DrawingReviewIssue,
  DrawingSourceDocument
} from './drawing-material.entities'
import { DrawingCharacteristicDeliveryService } from './drawing-characteristic-delivery.service'
import { DrawingNormalizationService } from './drawing-normalization.service'
import type { DrawingRegistryService } from './drawing-registry.service'

jest.mock('./drawing-registry.service', () => ({ DrawingRegistryService: class DrawingRegistryService {} }))

interface StoredEntity {
  id?: string
  createdAt?: Date
  updatedAt?: Date
  [key: string]: object | string | number | boolean | Date | null | undefined
}

interface FindOperatorShape {
  _type?: string
  _value?: object | string | number | boolean | Array<object | string | number | boolean | null> | null
}

class MemoryRepository<T extends StoredEntity> {
  manager?: MemoryManager

  constructor(readonly rows: T[] = []) {}

  create(value: Partial<T>): T {
    return { ...value } as T
  }

  async save(value: T | T[]): Promise<T | T[]> {
    const values = Array.isArray(value) ? value : [value]
    values.forEach((item) => {
      item.id ??= `id-${this.rows.length + 1}`
      item.createdAt ??= new Date('2026-07-15T00:00:00.000Z')
      item.updatedAt = new Date('2026-07-15T00:00:00.000Z')
      const index = this.rows.findIndex((row) => row.id === item.id)
      if (index >= 0) this.rows[index] = item
      else this.rows.push(item)
    })
    return value
  }

  async find(options: { where?: Partial<T> } = {}): Promise<T[]> {
    return this.rows.filter((row) => matches(row, options.where))
  }

  async findOne(options: { where: Partial<T> }): Promise<T | null> {
    return this.rows.find((row) => matches(row, options.where)) ?? null
  }
}

class MemoryManager {
  constructor(private readonly repositories: Map<Function, MemoryRepository<StoredEntity>>) {}

  getRepository<T extends StoredEntity>(entity: new () => T): MemoryRepository<T> {
    const repository = this.repositories.get(entity)
    if (!repository) throw new Error(`Missing memory repository for ${entity.name}`)
    return repository as MemoryRepository<T>
  }

  async transaction<T>(callback: (manager: MemoryManager) => Promise<T>): Promise<T> {
    return callback(this)
  }
}

function matches<T extends StoredEntity>(row: T, where?: Partial<T>): boolean {
  if (!where) return true
  return Object.entries(where).every(([key, expected]) => {
    if (isFindOperator(expected)) {
      if (expected._type === 'in' && Array.isArray(expected._value)) return expected._value.includes(row[key] ?? null)
      if (expected._type === 'isNull') return row[key] === null || row[key] === undefined
    }
    return row[key] === expected
  })
}

function isFindOperator(value: object | string | number | boolean | Date | null | undefined): value is FindOperatorShape {
  return Boolean(value) && typeof value === 'object' && '_type' in value
}

function asRepository<T extends StoredEntity>(repository: MemoryRepository<T>): Repository<T> {
  return repository as Repository<T>
}

describe('DrawingCharacteristicDeliveryService batch characteristic review', () => {
  it('approves pending-review and validated characteristics in one batch action', async () => {
    const fixture = createFixture({
      characteristics: [
        {
          id: 'characteristic-review', tenantId: 'tenant-1', organizationId: 'org-1',
          documentId: 'document-1', runId: 'run-1', status: 'needs_review'
        },
        {
          id: 'characteristic-validated', tenantId: 'tenant-1', organizationId: 'org-1',
          documentId: 'document-1', runId: 'run-1', status: 'validated'
        }
      ] as DrawingMaterialCharacteristic[],
      runs: [{
        id: 'run-1', tenantId: 'tenant-1', organizationId: 'org-1', documentId: 'document-1',
        sequence: 1, current: true, status: 'needs_review', issueCount: 0
      }] as DrawingExtractionRun[],
      documents: [{
        id: 'document-1', tenantId: 'tenant-1', organizationId: 'org-1', fileName: 'drawing.pdf',
        sha256: 'sha', format: 'pdf', fileRef: { filePath: 'drawing.pdf' }, latestRunId: 'run-1',
        status: 'needs_review', similarityIndexStatus: 'not_indexed'
      }] as DrawingSourceDocument[]
    })

    const result = await fixture.service.bulkConfirm(fixture.scope, [
      'characteristic-review',
      'characteristic-validated'
    ])

    expect(result.confirmedCount).toBe(2)
    expect(fixture.characteristics.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'characteristic-review', status: 'confirmed', reviewedById: 'user-1' }),
      expect.objectContaining({ id: 'characteristic-validated', status: 'confirmed', reviewedById: 'user-1' })
    ]))
    expect(fixture.runs.rows[0]).toMatchObject({ id: 'run-1', status: 'validated', issueCount: 0 })
    expect(fixture.documents.rows[0]).toMatchObject({ id: 'document-1', status: 'validated' })
  })

  it('requires a value and audit comment before resolving a missing required attribute', async () => {
    const fixture = createMissingRequiredFixture()

    await expect(fixture.service.resolveIssue(fixture.scope, 'issue-1', 'resolved'))
      .rejects.toThrow('A resolution comment is required')
    await expect(fixture.service.resolveIssue(fixture.scope, 'issue-1', 'resolved', 'Checked title block'))
      .rejects.toThrow('A value is required')

    expect(fixture.issues.rows[0]).toMatchObject({ id: 'issue-1', status: 'open' })
    expect(fixture.characteristics.rows).toHaveLength(1)
  })

  it('creates a normalized human characteristic when resolving a missing required attribute', async () => {
    const fixture = createMissingRequiredFixture()

    const issue = await fixture.service.resolveIssue(
      fixture.scope,
      'issue-1',
      'resolved',
      'Confirmed against drawing title block',
      { displayValue: 'A' }
    )

    expect(issue).toMatchObject({
      id: 'issue-1',
      status: 'resolved',
      resolutionComment: 'Confirmed against drawing title block',
      characteristicId: expect.any(String)
    })
    expect(fixture.characteristics.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({
        attributeCode: 'drawing_revision',
        normalizedValue: { kind: 'string', value: 'A' },
        displayValue: 'A',
        status: 'confirmed',
        origin: 'human',
        confidence: 1
      })
    ]))
    expect(fixture.runs.rows[0]).toMatchObject({ status: 'validated', issueCount: 0 })
    expect(fixture.documents.rows[0]).toMatchObject({ status: 'validated' })
  })
})

function createMissingRequiredFixture() {
  return createFixture({
    characteristics: [{
      id: 'characteristic-1', tenantId: 'tenant-1', organizationId: 'org-1',
      documentId: 'document-1', runId: 'run-1', attributeCode: 'material_no',
      status: 'validated'
    }] as DrawingMaterialCharacteristic[],
    issues: [{
      id: 'issue-1', tenantId: 'tenant-1', organizationId: 'org-1',
      documentId: 'document-1', runId: 'run-1', type: 'missing_required', severity: 'error',
      status: 'open', attributeCode: 'drawing_revision', observationIds: [], message: 'Revision is missing'
    }] as DrawingReviewIssue[],
    runs: [{
      id: 'run-1', tenantId: 'tenant-1', organizationId: 'org-1', documentId: 'document-1',
      sequence: 1, current: true, status: 'needs_review', issueCount: 1,
      categoryCode: 'motor_assembly_bom', registryVersion: '1.0.0'
    }] as DrawingExtractionRun[],
    documents: [{
      id: 'document-1', tenantId: 'tenant-1', organizationId: 'org-1', fileName: 'motor.pdf',
      sha256: 'sha', format: 'pdf', fileRef: { filePath: 'motor.pdf' }, latestRunId: 'run-1',
      materialNo: 'STest0000018', status: 'needs_review', similarityIndexStatus: 'not_indexed'
    }] as DrawingSourceDocument[],
    definitions: [{
      code: 'drawing_revision', categoryCode: 'motor_assembly_bom', version: '1.0.0',
      label: '图纸版本', valueType: 'string', cardinality: 'single', required: true, aliases: [], active: true
    }] as DrawingAttributeDefinition[]
  })
}

function createFixture(input: {
  characteristics?: DrawingMaterialCharacteristic[]
  issues?: DrawingReviewIssue[]
  runs?: DrawingExtractionRun[]
  documents?: DrawingSourceDocument[]
  definitions?: DrawingAttributeDefinition[]
} = {}) {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }
  const batches = new MemoryRepository<DrawingRecognitionBatch>([
    {
      id: 'batch-1', ...scope, name: 'Material library R1', batchRevision: 1, revision: 3,
      status: 'sealed', snapshotId: 'snapshot-1',
      sealedAt: new Date('2026-07-15T00:00:00.000Z')
    }
  ] as DrawingRecognitionBatch[])
  const deliveries = new MemoryRepository<DrawingDeliveryRecord>()
  const characteristics = new MemoryRepository<DrawingMaterialCharacteristic>(input.characteristics ?? [])
  const issues = new MemoryRepository<DrawingReviewIssue>(input.issues ?? [])
  const runs = new MemoryRepository<DrawingExtractionRun>(input.runs ?? [])
  const documents = new MemoryRepository<DrawingSourceDocument>(input.documents ?? [])
  const repositories = new Map<Function, MemoryRepository<StoredEntity>>([
    [DrawingRecognitionBatch, batches],
    [DrawingDeliveryRecord, deliveries]
  ] as Array<[Function, MemoryRepository<StoredEntity>]>)
  const manager = new MemoryManager(repositories)
  repositories.forEach((repository) => { repository.manager = manager })
  const registryService = {
    listDefinitions: jest.fn().mockResolvedValue(input.definitions ?? [])
  } as unknown as DrawingRegistryService
  const service = new DrawingCharacteristicDeliveryService(
    asRepository(characteristics),
    asRepository(issues),
    asRepository(new MemoryRepository<DrawingAttributeObservation>()),
    asRepository(deliveries),
    asRepository(documents),
    asRepository(runs),
    asRepository(batches),
    asRepository(new MemoryRepository<DrawingRecognitionBatchItem>()),
    asRepository(new MemoryRepository<DrawingAttributeProposal>()),
    asRepository(new MemoryRepository<DrawingMaterialCategory>()),
    asRepository(new MemoryRepository<DrawingOutputMappingProfile>()),
    registryService,
    new DrawingNormalizationService()
  )
  return { scope, service, deliveries, characteristics, issues, runs, documents }
}
