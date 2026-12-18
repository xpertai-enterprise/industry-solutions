jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import type { EntityManager } from 'typeorm'
import type {
  LifecycleSourceDocumentEntity,
  RequirementExtractionRunEntity,
  RequirementExtractionSourceEntity
} from '../../../infrastructure/entities'
import { RequirementExtractionSourceStateService } from './requirement-extraction-source-state.service'

describe('RequirementExtractionSourceStateService', () => {
  const scope = { tenantId: 'tenant-1', organizationId: 'org-1' }
  const run = {
    id: '11111111-1111-4111-8111-111111111111',
    caseId: '22222222-2222-4222-8222-222222222222',
    baselineId: '33333333-3333-4333-8333-333333333333'
  } as RequirementExtractionRunEntity

  it('persists concurrent source starts as independent rows and replays duplicate starts', async () => {
    const repository = inMemorySourceRepository()
    const manager = { getRepository: () => repository } as EntityManager
    const service = new RequirementExtractionSourceStateService()
    const sourceA = lifecycleSource('44444444-4444-4444-8444-444444444444', '汽车驱动电机询价表')
    const sourceB = lifecycleSource('55555555-5555-4555-8555-555555555555', '汽车驱动电机技术协议')

    const [stateA, stateB] = await Promise.all([
      service.begin(manager, run, sourceA, '开始提取汽车驱动电机询价表', scope),
      service.begin(manager, run, sourceB, '开始提取汽车驱动电机技术协议', scope)
    ])
    const replay = await service.begin(manager, run, sourceA, '重复开始同一来源', scope)

    expect(repository.rows).toHaveLength(2)
    expect(stateA.sourceDocumentId).toBe(sourceA.id)
    expect(stateB.sourceDocumentId).toBe(sourceB.id)
    expect(replay.id).toBe(stateA.id)
    expect(replay.changeSummary).toBe('开始提取汽车驱动电机询价表')
  })

  it('keeps source finalization idempotent', async () => {
    const repository = inMemorySourceRepository()
    const manager = { getRepository: () => repository } as EntityManager
    const service = new RequirementExtractionSourceStateService()
    const source = lifecycleSource('44444444-4444-4444-8444-444444444444', '汽车驱动电机询价表')
    await service.begin(manager, run, source, '开始提取汽车驱动电机询价表', scope)

    const first = await service.complete(manager, {
      runId: run.id,
      sourceDocumentId: source.id,
      observationCount: 8,
      changeSummary: '完成汽车驱动电机询价表提取',
      scope
    })
    const replay = await service.complete(manager, {
      runId: run.id,
      sourceDocumentId: source.id,
      observationCount: 99,
      changeSummary: '重复完成汽车驱动电机询价表提取',
      scope
    })

    expect(first.status).toBe('completed')
    expect(replay.status).toBe('completed')
    expect(replay.observationCount).toBe(8)
    expect(repository.rows).toHaveLength(1)
  })

  it('keeps observations itemized and completes the source on the final write', async () => {
    const repository = inMemorySourceRepository()
    const manager = { getRepository: () => repository } as EntityManager
    const service = new RequirementExtractionSourceStateService()
    const source = lifecycleSource('44444444-4444-4444-8444-444444444444', '汽车驱动电机技术协议')
    await service.begin(manager, run, source, '检索技术协议中的额定参数', scope)

    const collecting = await service.recordObservationWrite(manager, {
      runId: run.id,
      sourceDocumentId: source.id,
      observationCount: 1,
      finalizeSource: false,
      changeSummary: '保存额定电压观察项',
      scope
    })
    const completed = await service.recordObservationWrite(manager, {
      runId: run.id,
      sourceDocumentId: source.id,
      observationCount: 2,
      finalizeSource: true,
      changeSummary: '保存额定功率观察项并完成技术协议提取',
      scope
    })
    const replay = await service.recordObservationWrite(manager, {
      runId: run.id,
      sourceDocumentId: source.id,
      observationCount: 2,
      finalizeSource: true,
      changeSummary: '重试保存额定功率观察项并完成技术协议提取',
      scope
    })

    expect(collecting.status).toBe('collecting')
    expect(collecting.observationCount).toBe(1)
    expect(completed.status).toBe('completed')
    expect(completed.observationCount).toBe(2)
    expect(replay.status).toBe('completed')
    expect(replay.observationCount).toBe(2)
    expect(repository.rows).toHaveLength(1)
  })
})

function lifecycleSource(id: string, name: string) {
  return { id, name, status: 'recognized' } as LifecycleSourceDocumentEntity
}

function inMemorySourceRepository() {
  const rows: RequirementExtractionSourceEntity[] = []
  return {
    rows,
    create: (value: RequirementExtractionSourceEntity) => ({
      ...value,
      id: value.id ?? `state-${rows.length + 1}`,
      createdAt: value.createdAt ?? new Date('2026-01-01T00:00:00Z'),
      updatedAt: value.updatedAt ?? new Date('2026-01-01T00:00:00Z')
    }),
    insert: async (value: RequirementExtractionSourceEntity) => {
      const duplicate = rows.some((row) => row.scopeKey === value.scopeKey
        && row.runId === value.runId
        && row.sourceDocumentId === value.sourceDocumentId)
      if (duplicate) throw Object.assign(new Error('duplicate'), { code: '23505' })
      rows.push({ ...value })
      return { identifiers: [{ id: value.id }], generatedMaps: [], raw: [] }
    },
    findOne: async (options: { where: Partial<RequirementExtractionSourceEntity> }) => rows.find((row) =>
      matches(row, options.where)) ?? null,
    find: async (options: { where: Partial<RequirementExtractionSourceEntity> }) => rows.filter((row) =>
      matches(row, options.where)),
    save: async (value: RequirementExtractionSourceEntity) => {
      const index = rows.findIndex((row) => row.id === value.id)
      if (index >= 0) rows[index] = { ...value }
      else rows.push({ ...value })
      return value
    },
    update: async (
      criteria: Partial<RequirementExtractionSourceEntity>,
      patch: Partial<RequirementExtractionSourceEntity>
    ) => {
      const row = rows.find((candidate) => matches(candidate, criteria))
      if (!row) return { affected: 0, generatedMaps: [], raw: [] }
      Object.assign(row, patch)
      return { affected: 1, generatedMaps: [], raw: [] }
    }
  }
}

function matches(row: RequirementExtractionSourceEntity, where: Partial<RequirementExtractionSourceEntity>) {
  return Object.entries(where).every(([key, value]) => value === undefined
    || row[key as keyof RequirementExtractionSourceEntity] === value)
}
