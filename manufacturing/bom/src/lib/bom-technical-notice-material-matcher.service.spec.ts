import { BomMaterialMasterGovernanceService } from './bom-material-master-governance.service'
import { BomTechnicalNoticeMaterialMatcherService } from './bom-technical-notice-material-matcher.service'
import {
  BomMaterialMaster,
  BomMaterialMasterMergeEvent,
  BomMaterialMasterMergeMapping
} from './entities'
import type { BomDocumentScope } from './types'

class MemoryRepository<T extends { id?: string }> {
  public items: T[]

  constructor(items: T[] = []) {
    this.items = items
  }

  create(input: Partial<T>) {
    return { ...input } as T
  }

  async save(input: T) {
    const index = this.items.findIndex((item) => item.id === input.id)
    if (index >= 0) {
      this.items[index] = input
    } else {
      this.items.push(input)
    }
    return input
  }

  async findOne(options: { where?: Partial<T>; order?: Partial<T> } = {}) {
    return this.items.find((item) => matchesWhere(item, options.where)) ?? null
  }

  async find(options: { where?: Partial<T>; order?: Partial<T>; take?: number } = {}) {
    const items = this.items.filter((item) => matchesWhere(item, options.where))
    return typeof options.take === 'number' ? items.slice(0, options.take) : items
  }
}

function matchesWhere<T extends { id?: string }>(item: T, where: Partial<T> | undefined) {
  if (!where) {
    return true
  }
  return Object.entries(where).every(([key, value]) => item[key as keyof T] === value)
}

describe('BomTechnicalNoticeMaterialMatcherService', () => {
  const scope: BomDocumentScope = {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    assistantId: 'assistant-1',
    userId: 'user-1'
  }

  it('directly recommends the standard material when a merged material number is matched', async () => {
    const materialRepository = new MemoryRepository<BomMaterialMaster>([
      {
        id: 'standard-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        materialNo: '100001',
        materialName: 'M8x20镀锌螺栓',
        status: 'active',
        isStandard: true
      },
      {
        id: 'merged-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        materialNo: '100532',
        materialName: 'M8螺栓',
        status: 'active'
      }
    ])
    const mappingRepository = new MemoryRepository<BomMaterialMasterMergeMapping>([
      {
        id: 'mapping-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        standardMaterialMasterId: 'standard-1',
        materialMasterId: 'merged-1',
        materialNo: '100532',
        relationType: 'merged',
        status: 'active'
      }
    ])
    const eventRepository = new MemoryRepository<BomMaterialMasterMergeEvent>()
    const governanceService = new BomMaterialMasterGovernanceService(
      materialRepository as unknown as ConstructorParameters<typeof BomMaterialMasterGovernanceService>[0],
      mappingRepository as unknown as ConstructorParameters<typeof BomMaterialMasterGovernanceService>[1],
      eventRepository as unknown as ConstructorParameters<typeof BomMaterialMasterGovernanceService>[2]
    )
    const matcher = new BomTechnicalNoticeMaterialMatcherService(
      materialRepository as unknown as ConstructorParameters<typeof BomTechnicalNoticeMaterialMatcherService>[0],
      undefined,
      undefined,
      governanceService
    )
    const runtime = await matcher.buildRuntime(scope, {
      noticeId: 'notice-1',
      topK: 5,
      retrievalProvider: 'internal'
    })

    const result = await matcher.matchLine(
      {
        id: 'line-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        noticeId: 'notice-1',
        lineNo: '1',
        operationType: 'replace',
        targetMaterialNo: '100532',
        targetMaterialName: 'M8螺栓'
      },
      runtime
    )

    expect(result.matchStatus).toBe('matched')
    expect(result.matchedMaterialMasterId).toBe('standard-1')
    expect(result.matchCandidates[0]?.materialNo).toBe('100001')
    expect(result.matchCandidates[0]?.sourceMaterialNo).toBe('100532')
    expect(result.matchCandidates[0]?.standardResolutionMethod).toBe('material_master_merge_mapping')
    expect(result.matchTrace?.standardMaterialResolution?.standardMaterialMasterId).toBe('standard-1')
  })
})
