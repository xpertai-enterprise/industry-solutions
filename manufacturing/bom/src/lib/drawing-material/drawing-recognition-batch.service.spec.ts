import type { Repository } from 'typeorm'
import {
  DrawingAttributeDefinition,
  DrawingAttributeObservation,
  DrawingBatchMaterialCharacteristic,
  DrawingBatchMaterialEditEvent,
  DrawingBatchSnapshot,
  DrawingExtractionRun,
  DrawingMaterialCharacteristic,
  DrawingRecognitionBatch,
  DrawingRecognitionBatchItem,
  DrawingReviewIssue,
  DrawingSourceDocument
} from './drawing-material.entities'
import { DrawingNormalizationService } from './drawing-normalization.service'
import {
  DrawingBatchEditConflictError,
  DrawingRecognitionBatchService
} from './drawing-recognition-batch.service'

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
      item.createdAt ??= new Date('2026-07-13T00:00:00.000Z')
      item.updatedAt = new Date()
      const index = this.rows.findIndex((row) => row.id === item.id)
      if (index >= 0) this.rows[index] = item
      else this.rows.push(item)
    })
    return value
  }

  async find(options: { where?: Partial<T>; order?: Partial<Record<keyof T, 'ASC' | 'DESC'>> } = {}): Promise<T[]> {
    return this.rows.filter((row) => matches(row, options.where))
  }

  async findOne(options: { where: Partial<T> }): Promise<T | null> {
    return this.rows.find((row) => matches(row, options.where)) ?? null
  }

  async remove(values: T[]): Promise<T[]> {
    values.forEach((value) => {
      const index = this.rows.findIndex((row) => row.id === value.id)
      if (index >= 0) this.rows.splice(index, 1)
    })
    return values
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

describe('DrawingRecognitionBatchService', () => {
  it('keeps repeated component instances as separate subjects even for legacy single definitions', async () => {
    const fixture = createFixture()
    fixture.definitions.rows.push({
      id: 'definition-sleeve-diameter', ...fixture.scope,
      categoryCode: 'ring', version: '1.0.0', code: 'sleeve.diameter', label: 'Sleeve diameter',
      valueType: 'dimension', cardinality: 'single', componentType: 'sleeve', defaultUnit: 'mm',
      allowedUnits: ['mm'], required: false, active: true, aliases: [], enumValues: [], rules: [], origin: 'builtin'
    } as DrawingAttributeDefinition)
    fixture.sourceCharacteristics.rows.push(
      {
        id: 'source-sleeve-1', ...fixture.scope, documentId: 'document-1', runId: 'run-1', materialNo: 'M-100',
        categoryCode: 'ring', registryVersion: '1.0.0', attributeCode: 'sleeve.diameter', componentPath: 'sleeve[1]',
        normalizedValue: { kind: 'dimension', value: 3.2, unit: 'mm' }, displayValue: '3.2 mm', unit: 'mm',
        status: 'confirmed', confidence: 0.9, origin: 'direct', sourceObservationIds: []
      } as DrawingMaterialCharacteristic,
      {
        id: 'source-sleeve-2', ...fixture.scope, documentId: 'document-1', runId: 'run-1', materialNo: 'M-100',
        categoryCode: 'ring', registryVersion: '1.0.0', attributeCode: 'sleeve.diameter', componentPath: 'sleeve[2]',
        normalizedValue: { kind: 'dimension', value: 6, unit: 'mm' }, displayValue: '6 mm', unit: 'mm',
        status: 'confirmed', confidence: 0.9, origin: 'direct', sourceObservationIds: []
      } as DrawingMaterialCharacteristic
    )
    const batch = await fixture.service.createBatch(fixture.scope, { name: 'Structured batch' })
    await fixture.service.addDocuments(fixture.scope, batch.id!, ['document-1'])

    const matrix = await fixture.service.getMatrix(fixture.scope, batch.id!, {
      categoryCode: 'ring', registryVersion: '1.0.0'
    })

    expect(matrix.rows[0]).toMatchObject({ conflictCount: 0 })
    expect(matrix.rows[0].cells).toMatchObject({
      'sleeve[1]::sleeve.diameter': { subjectKey: 'sleeve[1]', displayValue: '3.2 mm', status: 'candidate' },
      'sleeve[2]::sleeve.diameter': { subjectKey: 'sleeve[2]', displayValue: '6 mm', status: 'candidate' }
    })
    expect(matrix.rows[0].subjects).toEqual(expect.arrayContaining([
      expect.objectContaining({ subjectKey: 'root', subjectType: 'material' }),
      expect.objectContaining({ subjectKey: 'sleeve[1]', subjectType: 'component', componentType: 'sleeve' }),
      expect.objectContaining({ subjectKey: 'sleeve[2]', subjectType: 'component', componentType: 'sleeve' })
    ]))
  })

  it('merges the same material into one row and exposes conflicting source candidates', async () => {
    const fixture = createFixture()
    const batch = await fixture.service.createBatch(fixture.scope, { name: 'Quote batch' })
    await fixture.service.addDocuments(fixture.scope, batch.id!, ['document-1', 'document-2'])

    const matrix = await fixture.service.getMatrix(fixture.scope, batch.id!, {
      categoryCode: 'ring',
      registryVersion: '1.0.0'
    })

    expect(matrix.rows).toHaveLength(1)
    expect(matrix.rows[0]).toMatchObject({ materialNo: 'M-100', status: 'conflict', conflictCount: 1 })
    expect(matrix.rows[0].sourceDocuments).toHaveLength(2)
    expect(matrix.rows[0].cells.hardness).toMatchObject({ status: 'conflict' })
    expect(matrix.rows[0].cells.hardness.candidates).toHaveLength(2)
    expect(matrix.columns.filter((column) => column.attributeCode === 'hardness')).toHaveLength(1)
    expect(matrix.columns.find((column) => column.attributeCode === 'hardness')).toMatchObject({
      allowedUnits: ['HRA', 'HRB'],
      enumValues: [],
      required: true
    })
    expect(matrix.columns.find((column) => column.attributeCode === 'coating')).toMatchObject({
      enumValues: [{ code: 'black', labels: ['Black', '黑色'] }]
    })
    expect(matrix.summary).toEqual({
      processingCount: 0,
      conflictCount: 1,
      missingRequiredCount: 1,
      unconfirmedCount: 1,
      openIssueCount: 0,
      canSeal: false
    })
  })

  it('normalizes a manual aggregate correction without overwriting source characteristics', async () => {
    const fixture = createFixture()
    const batch = await fixture.service.createBatch(fixture.scope, { name: 'Editable batch' })
    await fixture.service.addDocuments(fixture.scope, batch.id!, ['document-1', 'document-2'])
    const before = await fixture.service.getMatrix(fixture.scope, batch.id!, {
      categoryCode: 'ring',
      registryVersion: '1.0.0'
    })
    const cell = before.rows[0].cells.hardness

    const result = await fixture.service.saveEdits(fixture.scope, batch.id!, before.batch.revision, [
      {
        kind: 'characteristic',
        materialKey: 'material:M-100',
        categoryCode: 'ring',
        registryVersion: '1.0.0',
        attributeCode: 'hardness',
        displayValue: '42.5',
        expectedRevision: cell.revision
      }
    ])

    expect(result.savedCount).toBe(1)
    expect(fixture.sourceCharacteristics.rows.map((item) => item.displayValue)).toEqual(['40', '50'])
    expect(fixture.aggregates.rows[0]).toMatchObject({
      displayValue: '42.5',
      normalizedValue: { kind: 'number', value: 42.5 },
      origin: 'human',
      status: 'validated'
    })
    expect(fixture.editEvents.rows).toHaveLength(1)
  })

  it('keeps a resolved aggregate validated when source characteristics are only reviewed', async () => {
    const fixture = createFixture()
    const batch = await fixture.service.createBatch(fixture.scope, { name: 'Review-stable batch' })
    await fixture.service.addDocuments(fixture.scope, batch.id!, ['document-1', 'document-2'])
    const before = await fixture.service.getMatrix(fixture.scope, batch.id!, {
      categoryCode: 'ring',
      registryVersion: '1.0.0'
    })
    const cell = before.rows[0].cells.hardness

    await fixture.service.saveEdits(fixture.scope, batch.id!, before.batch.revision, [{
      kind: 'characteristic',
      materialKey: 'material:M-100',
      categoryCode: 'ring',
      registryVersion: '1.0.0',
      attributeCode: 'hardness',
      displayValue: '42.5',
      expectedRevision: cell.revision
    }])

    fixture.sourceCharacteristics.rows.forEach((source) => {
      source.status = 'confirmed'
      source.updatedAt = new Date('2026-07-14T00:00:00.000Z')
    })
    const afterReview = await fixture.service.getMatrix(fixture.scope, batch.id!, {
      categoryCode: 'ring',
      registryVersion: '1.0.0'
    })

    expect(afterReview.rows[0]).toMatchObject({ status: 'review', conflictCount: 0 })
    expect(afterReview.rows[0].cells.hardness).toMatchObject({
      displayValue: '42.5',
      status: 'validated'
    })
  })

  it('returns structured batch and cell revision conflicts for workbook retries', async () => {
    const fixture = createFixture()
    const batch = await fixture.service.createBatch(fixture.scope, { name: 'Concurrent batch' })
    await fixture.service.addDocuments(fixture.scope, batch.id!, ['document-1', 'document-2'])
    const matrix = await fixture.service.getMatrix(fixture.scope, batch.id!, {
      categoryCode: 'ring',
      registryVersion: '1.0.0'
    })
    const cell = matrix.rows[0].cells.hardness
    const change = {
      kind: 'characteristic' as const,
      materialKey: 'material:M-100',
      categoryCode: 'ring',
      registryVersion: '1.0.0',
      attributeCode: 'hardness',
      displayValue: '42.5',
      expectedRevision: cell.revision
    }

    await expect(fixture.service.saveEdits(fixture.scope, batch.id!, matrix.batch.revision - 1, [change]))
      .rejects.toMatchObject<DrawingBatchEditConflictError>({
        errorCode: 'batch_revision_conflict',
        currentBatchRevision: matrix.batch.revision,
        conflicts: [{ materialKey: 'material:M-100', cellKey: 'hardness', currentRevision: cell.revision }]
      })
    await expect(fixture.service.saveEdits(fixture.scope, batch.id!, matrix.batch.revision, [
      { ...change, expectedRevision: (cell.revision ?? 0) - 1 }
    ])).rejects.toMatchObject<DrawingBatchEditConflictError>({
      errorCode: 'cell_revision_conflict',
      currentBatchRevision: matrix.batch.revision,
      conflicts: [{ materialKey: 'material:M-100', cellKey: 'hardness', currentRevision: cell.revision }]
    })
  })
})

function createFixture() {
  const now = new Date('2026-07-13T00:00:00.000Z')
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }
  const batches = new MemoryRepository<DrawingRecognitionBatch>()
  const items = new MemoryRepository<DrawingRecognitionBatchItem>()
  const aggregates = new MemoryRepository<DrawingBatchMaterialCharacteristic>()
  const editEvents = new MemoryRepository<DrawingBatchMaterialEditEvent>()
  const snapshots = new MemoryRepository<DrawingBatchSnapshot>()
  const documents = new MemoryRepository<DrawingSourceDocument>([
    { id: 'document-1', ...scope, fileName: 'A.pdf', sha256: 'a', format: 'pdf', fileRef: {}, materialNo: 'M-100', latestRunId: 'run-1', status: 'validated' },
    { id: 'document-2', ...scope, fileName: 'B.pdf', sha256: 'b', format: 'pdf', fileRef: {}, materialNo: 'M-100', latestRunId: 'run-2', status: 'validated' }
  ] as DrawingSourceDocument[])
  const runs = new MemoryRepository<DrawingExtractionRun>([
    { id: 'run-1', ...scope, documentId: 'document-1', sequence: 1, current: true, status: 'validated', categoryCode: 'ring', registryVersion: '1.0.0', observationCount: 1, characteristicCount: 1, issueCount: 0 },
    { id: 'run-2', ...scope, documentId: 'document-2', sequence: 1, current: true, status: 'validated', categoryCode: 'ring', registryVersion: '1.0.0', observationCount: 1, characteristicCount: 1, issueCount: 0 }
  ] as DrawingExtractionRun[])
  const sourceCharacteristics = new MemoryRepository<DrawingMaterialCharacteristic>([
    { id: 'source-1', ...scope, documentId: 'document-1', runId: 'run-1', materialNo: 'M-100', categoryCode: 'ring', registryVersion: '1.0.0', attributeCode: 'hardness', componentPath: 'body.left', normalizedValue: { kind: 'number', value: 40 }, displayValue: '40', status: 'candidate', confidence: 0.8, origin: 'direct', sourceObservationIds: [], createdAt: now, updatedAt: now },
    { id: 'source-2', ...scope, documentId: 'document-2', runId: 'run-2', materialNo: 'M-100', categoryCode: 'ring', registryVersion: '1.0.0', attributeCode: 'hardness', componentPath: 'body.right', normalizedValue: { kind: 'number', value: 50 }, displayValue: '50', status: 'candidate', confidence: 0.9, origin: 'direct', sourceObservationIds: [], createdAt: now, updatedAt: now }
  ] as DrawingMaterialCharacteristic[])
  const observations = new MemoryRepository<DrawingAttributeObservation>()
  const definitions = new MemoryRepository<DrawingAttributeDefinition>([
    { id: 'definition-1', ...scope, categoryCode: 'ring', version: '1.0.0', code: 'hardness', label: 'Hardness', valueType: 'number', cardinality: 'single', defaultUnit: 'HRA', allowedUnits: ['HRA', 'HRB'], required: true, active: true, aliases: [], enumValues: [], rules: [], origin: 'builtin' },
    { id: 'definition-2', ...scope, categoryCode: 'ring', version: '1.0.0', code: 'coating', label: 'Coating', valueType: 'enum', cardinality: 'single', allowedUnits: [], required: false, active: true, aliases: [], enumValues: [{ code: 'black', labels: ['Black', '黑色'] }], rules: [], origin: 'builtin' }
  ] as DrawingAttributeDefinition[])
  const issues = new MemoryRepository<DrawingReviewIssue>()
  const repositories = new Map<Function, MemoryRepository<StoredEntity>>([
    [DrawingRecognitionBatch, batches], [DrawingRecognitionBatchItem, items],
    [DrawingBatchMaterialCharacteristic, aggregates], [DrawingBatchMaterialEditEvent, editEvents],
    [DrawingBatchSnapshot, snapshots], [DrawingSourceDocument, documents], [DrawingExtractionRun, runs],
    [DrawingMaterialCharacteristic, sourceCharacteristics], [DrawingAttributeObservation, observations],
    [DrawingAttributeDefinition, definitions], [DrawingReviewIssue, issues]
  ] as Array<[Function, MemoryRepository<StoredEntity>]>)
  const manager = new MemoryManager(repositories)
  repositories.forEach((repository) => { repository.manager = manager })
  const service = new DrawingRecognitionBatchService(
    asRepository(batches), asRepository(items), asRepository(aggregates), asRepository(editEvents),
    asRepository(snapshots), asRepository(documents), asRepository(runs), asRepository(sourceCharacteristics),
    asRepository(observations), asRepository(definitions), asRepository(issues), new DrawingNormalizationService()
  )
  return { scope, service, sourceCharacteristics, definitions, aggregates, editEvents }
}
