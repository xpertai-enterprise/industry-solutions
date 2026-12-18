import { BomMaterialMasterGovernanceService } from './bom-material-master-governance.service'
import {
  BomMaterialMaster,
  BomMaterialMasterMergeEvent,
  BomMaterialMasterMergeMapping
} from './entities'
import type { BomDocumentScope } from './types'

class MemoryRepository<T extends { id?: string }> {
  public items: T[]
  private sequence = 1

  constructor(
    private readonly prefix: string,
    items: T[] = []
  ) {
    this.items = items
    this.sequence = items.length + 1
  }

  create(input: Partial<T>) {
    return { ...input } as T
  }

  async save(input: T | T[]) {
    if (Array.isArray(input)) {
      return Promise.all(input.map((item) => this.saveOne(item)))
    }
    return this.saveOne(input)
  }

  async findOne(options: { where?: Partial<T>; order?: Partial<T> } = {}) {
    return this.items.find((item) => matchesWhere(item, options.where)) ?? null
  }

  async find(options: { where?: Partial<T>; order?: Partial<T>; take?: number } = {}) {
    const items = this.items.filter((item) => matchesWhere(item, options.where))
    return typeof options.take === 'number' ? items.slice(0, options.take) : items
  }

  private async saveOne(input: T) {
    const item = {
      ...input,
      id: input.id ?? `${this.prefix}-${this.sequence++}`
    } as T
    const index = this.items.findIndex((existing) => existing.id === item.id)
    if (index >= 0) {
      this.items[index] = item
    } else {
      this.items.push(item)
    }
    return item
  }
}

interface FindOperatorLike {
  _type?: unknown
  _value?: unknown
}

function isFindOperatorLike(value: unknown): value is FindOperatorLike {
  return typeof value === 'object' && value !== null && '_type' in value && '_value' in value
}

function matchesWhere<T extends { id?: string }>(item: T, where: Partial<T> | undefined) {
  if (!where) {
    return true
  }
  return Object.entries(where).every(([key, value]) => {
    const itemValue = item[key as keyof T]
    if (isFindOperatorLike(value) && value._type === 'in' && Array.isArray(value._value)) {
      return value._value.includes(itemValue)
    }
    return itemValue === value
  })
}

describe('BomMaterialMasterGovernanceService', () => {
  const scope: BomDocumentScope = {
    tenantId: 'tenant-1',
    organizationId: 'org-1',
    assistantId: 'assistant-1',
    userId: 'user-1'
  }

  function createService(seed: {
    materials?: BomMaterialMaster[]
    mappings?: BomMaterialMasterMergeMapping[]
    events?: BomMaterialMasterMergeEvent[]
  } = {}) {
    const materialRepository = new MemoryRepository<BomMaterialMaster>('material', seed.materials ?? [])
    const mappingRepository = new MemoryRepository<BomMaterialMasterMergeMapping>('mapping', seed.mappings ?? [])
    const eventRepository = new MemoryRepository<BomMaterialMasterMergeEvent>('event', seed.events ?? [])
    const service = new BomMaterialMasterGovernanceService(
      materialRepository as unknown as ConstructorParameters<typeof BomMaterialMasterGovernanceService>[0],
      mappingRepository as unknown as ConstructorParameters<typeof BomMaterialMasterGovernanceService>[1],
      eventRepository as unknown as ConstructorParameters<typeof BomMaterialMasterGovernanceService>[2]
    )
    return {
      service,
      materialRepository,
      mappingRepository,
      eventRepository
    }
  }

  it('marks one material master as standard and creates self plus merged mappings', async () => {
    const { service, materialRepository, mappingRepository, eventRepository } = createService({
      materials: [
        {
          id: 'material-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          materialNo: '100001',
          materialName: 'M8x20镀锌螺栓',
          status: 'active'
        },
        {
          id: 'material-2',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          materialNo: '100532',
          materialName: 'M8螺栓',
          status: 'active'
        }
      ]
    })

    const group = await service.confirmMerge(scope, {
      standardMaterialMasterId: 'material-1',
      mergeMaterialMasterIds: ['material-2'],
      profilePatch: {
        category: 'bolt',
        characteristics: [
          {
            key: 'size',
            value: 'M8x20'
          }
        ]
      },
      reviewComment: 'same material'
    })

    expect(group.standardMaterial.isStandard).toBe(true)
    expect(group.standardMaterial.category).toBe('bolt')
    expect(group.standardMaterial.characteristics?.[0]?.key).toBe('size')
    expect(group.mappings.map((item) => item.relationType).sort()).toEqual(['merged', 'self'])
    expect(mappingRepository.items).toHaveLength(2)
    expect(eventRepository.items[0]?.eventType).toBe('confirm_merge')
    expect(materialRepository.items.find((item) => item.id === 'material-1')?.standardizedById).toBe('user-1')
  })

  it('rejects merging a material that already belongs to another active standard', async () => {
    const { service } = createService({
      materials: [
        {
          id: 'standard-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          materialNo: '100001',
          status: 'active',
          isStandard: true
        },
        {
          id: 'standard-2',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          materialNo: '200001',
          status: 'active'
        },
        {
          id: 'material-merged',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          materialNo: '100532',
          status: 'active'
        }
      ],
      mappings: [
        {
          id: 'mapping-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          standardMaterialMasterId: 'standard-1',
          materialMasterId: 'material-merged',
          materialNo: '100532',
          relationType: 'merged',
          status: 'active'
        }
      ]
    })

    await expect(
      service.confirmMerge(scope, {
        standardMaterialMasterId: 'standard-2',
        mergeMaterialMasterIds: ['material-merged']
      })
    ).rejects.toThrow(/already merged/)
  })

  it('resolves a merged material number to its standard material', async () => {
    const { service } = createService({
      materials: [
        {
          id: 'standard-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          materialNo: '100001',
          status: 'active',
          isStandard: true
        },
        {
          id: 'material-merged',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          materialNo: '100532',
          status: 'active'
        }
      ],
      mappings: [
        {
          id: 'mapping-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          standardMaterialMasterId: 'standard-1',
          materialMasterId: 'material-merged',
          materialNo: '100532',
          relationType: 'merged',
          status: 'active'
        }
      ]
    })

    const result = await service.resolveStandardMaterial(scope, {
      materialNo: '100532'
    })

    expect(result.standardMaterial?.id).toBe('standard-1')
    expect(result.resolution.method).toBe('material_master_merge_mapping')
    expect(result.resolution.mappingId).toBe('mapping-1')
  })

  it('removes a merged mapping and records an audit event', async () => {
    const { service, mappingRepository, eventRepository } = createService({
      materials: [
        {
          id: 'standard-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          materialNo: '100001',
          status: 'active',
          isStandard: true
        },
        {
          id: 'material-merged',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          materialNo: '100532',
          status: 'active'
        }
      ],
      mappings: [
        {
          id: 'mapping-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1',
          standardMaterialMasterId: 'standard-1',
          materialMasterId: 'material-merged',
          materialNo: '100532',
          relationType: 'merged',
          status: 'active'
        }
      ]
    })

    const mapping = await service.unmerge(scope, {
      mappingId: 'mapping-1',
      reviewComment: 'wrong merge'
    })

    expect(mapping.status).toBe('removed')
    expect(mapping.removedById).toBe('user-1')
    expect(mappingRepository.items[0]?.status).toBe('removed')
    expect(eventRepository.items[0]?.eventType).toBe('unmerge')
  })
})
