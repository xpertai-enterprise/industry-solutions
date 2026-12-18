import { BomMaterialItemService } from './bom-material-item.service'
import { BomMaterialItem } from './entities'

type ServiceConstructor = ConstructorParameters<typeof BomMaterialItemService>

function materialRepositoryDouble(repository: object): ServiceConstructor[0] {
  return repository as ServiceConstructor[0]
}

function understandingServiceDouble(service: object): ServiceConstructor[2] {
  return service as ServiceConstructor[2]
}

describe('BomMaterialItemService', () => {
  it('creates parent links from flat BOM rows by structure level', async () => {
    let nextId = 1
    const txRepository = {
      create: jest.fn((input: Partial<BomMaterialItem>) => ({ ...input })),
      save: jest.fn(async (input: Partial<BomMaterialItem>) => ({
        ...input,
        id: input.id ?? `item-${nextId++}`
      }))
    }
    const manager = {
      getRepository: jest.fn(() => txRepository)
    }
    const repository = {
      manager: {
        transaction: jest.fn(async (callback: (manager: typeof manager) => unknown) => callback(manager))
      }
    }
    const service = new BomMaterialItemService(repository as any)

    const items = await service.createTreeFromRows(
      [
        { structureLevel: 0, itemNumber: 'ROOT' },
        { structureLevel: 1, itemNumber: 'CHILD' },
        { structureLevel: 2, itemNumber: 'GRANDCHILD' }
      ],
      {
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workOrderId: 'work-order-1'
      }
    )

    expect(items).toHaveLength(3)
    expect(items[0]).toEqual(expect.objectContaining({ id: 'item-1', rootId: 'item-1', parentId: undefined }))
    expect(items[1]).toEqual(expect.objectContaining({ parentId: 'item-1', rootId: 'item-1' }))
    expect(items[2]).toEqual(expect.objectContaining({ parentId: 'item-2', rootId: 'item-1' }))
    expect(txRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1',
        workOrderId: 'work-order-1'
      })
    )
  })

  it('builds a tree table response from stored BOM items', async () => {
    const repository = {
      find: jest.fn(async () => [
        { id: 'root', rootId: 'root', parentId: null, itemNumber: 'ROOT' },
        { id: 'child-1', rootId: 'root', parentId: 'root', itemNumber: 'CHILD-1' },
        { id: 'child-2', rootId: 'root', parentId: 'root', itemNumber: 'CHILD-2' }
      ])
    }
    const service = new BomMaterialItemService(repository as any)

    const tree = await service.findTree({ tenantId: 'tenant-1' }, { rootId: 'root' })

    expect(repository.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-1',
          rootId: 'root'
        })
      })
    )
    expect(tree).toHaveLength(1)
    expect(tree[0].children).toEqual([
      expect.objectContaining({ id: 'child-1' }),
      expect.objectContaining({ id: 'child-2' })
    ])
  })

  it('updates the imported BOM product profile without mirroring profile data to the root item', async () => {
    const root: BomMaterialItem = {
      id: 'root-1',
      rootId: 'root-1',
      parentId: null,
      structureLevel: 0,
      itemNumber: 'LWE_26G30029_019',
      name: 'YBX5-315M-8'
    }
    const repository = {
      findOne: jest.fn(async () => root),
      find: jest.fn(async () => [root]),
      update: jest.fn(async () => ({ affected: 1 }))
    }
    const productProfileRepository = {
      findOne: jest.fn(async () => null),
      create: jest.fn((input: Record<string, unknown>) => ({ ...input })),
      save: jest.fn(async (input: Record<string, unknown>) => ({
        ...input,
        id: 'product-profile-1'
      }))
    }
    const service = new BomMaterialItemService(
      repository as unknown as ConstructorParameters<typeof BomMaterialItemService>[0],
      productProfileRepository as unknown as ConstructorParameters<typeof BomMaterialItemService>[1]
    )

    const result = await service.updateImportedBomProfile(
      { tenantId: 'tenant-1', organizationId: 'org-1', assistantId: 'assistant-1' },
      {
        rootId: 'root-1',
        productProfile: {
          fields: {
            model: 'YBX5',
            frameSize: '315M',
            poles: '8'
          },
          protocolFeatures: ['SKF'],
          basicAttributes: [
            {
              key: 'model',
              label: '型号',
              value: 'YBX5'
            }
          ],
          componentFacts: [
            {
              componentSystem: 'bearing',
              key: 'bearingBrand',
              value: 'SKF',
              evidenceText: 'SKF轴承'
            }
          ],
          evidence: ['YBX5-315M-8_75kW_380.0V_B3_顶右_SKF轴承']
        }
      }
    )

    expect(repository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'root-1',
        tenantId: 'tenant-1',
        organizationId: 'org-1'
      }),
      expect.objectContaining({
        aiProfile: expect.objectContaining({
          status: 'completed',
          fields: undefined,
          protocolFeatures: undefined
        })
      })
    )
    expect(productProfileRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        rootId: 'root-1',
        itemNumber: 'LWE_26G30029_019',
        status: 'pending',
        profileSource: 'imported_bom',
        fields: expect.objectContaining({
          model: 'YBX5',
          frameSize: '315M',
          poles: '8'
        }),
        protocolFeatures: ['SKF'],
        basicAttributes: expect.arrayContaining([
          expect.objectContaining({
            key: 'model',
            label: '型号',
            value: 'YBX5'
          })
        ]),
        componentFacts: expect.arrayContaining([
          expect.objectContaining({
            componentSystem: 'bearing',
            key: 'bearingBrand',
            value: 'SKF'
          })
        ])
      })
    )
    expect(result.name).toBe('YBX5-315M-8')
    expect(result.aiProfile?.fields).toBeUndefined()
    expect(result.productProfile?.id).toBe('product-profile-1')
  })

  it('upserts one staged basic attribute without losing existing profile content', async () => {
    const root: BomMaterialItem = {
      id: 'root-1',
      rootId: 'root-1',
      parentId: null,
      structureLevel: 0,
      itemNumber: 'LWE_26G30029_019',
      name: 'YBX5-315M-8'
    }
    const existingProfile = {
      id: 'product-profile-1',
      rootId: 'root-1',
      profileSource: 'imported_bom',
      summary: '既有画像概要',
      fields: { model: 'YBX5' },
      basicAttributes: [
        { key: 'rated_voltage', label: '额定电压', value: '380', evidenceText: '旧证据' },
        { key: 'pole_count', label: '极数', value: '8' }
      ]
    }
    const repository = {
      findOne: jest.fn(async () => root),
      find: jest.fn(async () => [root]),
      update: jest.fn(async () => ({ affected: 1 }))
    }
    const productProfileRepository = {
      findOne: jest.fn(async () => existingProfile),
      create: jest.fn((input: Record<string, unknown>) => ({ ...input })),
      save: jest.fn(async (input: Record<string, unknown>) => ({ ...input, id: 'product-profile-1' }))
    }
    const service = new BomMaterialItemService(
      repository as unknown as ConstructorParameters<typeof BomMaterialItemService>[0],
      productProfileRepository as unknown as ConstructorParameters<typeof BomMaterialItemService>[1]
    )

    await service.upsertImportedBomProfileBasicAttribute(
      { tenantId: 'tenant-1', organizationId: 'org-1' },
      {
        rootId: 'root-1',
        attribute: {
          key: 'rated_voltage',
          label: '额定电压',
          value: '660',
          normalizedValue: '660',
          evidenceText: '根物料名称包含 660V'
        }
      }
    )

    const saved = productProfileRepository.save.mock.calls[productProfileRepository.save.mock.calls.length - 1]?.[0] as Record<
      string,
      unknown
    >
    expect(saved).toEqual(
      expect.objectContaining({
        summary: '既有画像概要',
        fields: expect.objectContaining({ model: 'YBX5' }),
        basicAttributes: [
          expect.objectContaining({ key: 'rated_voltage', value: '660', normalizedValue: '660' }),
          expect.objectContaining({ key: 'pole_count', value: '8' })
        ]
      })
    )
    expect(repository.update).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ aiProfile: expect.objectContaining({ status: 'dispatched' }) })
    )
  })

  it('replaces a staged component row by sourceItemId and finalizes the merged profile', async () => {
    const root: BomMaterialItem = {
      id: 'root-1',
      rootId: 'root-1',
      parentId: null,
      structureLevel: 0,
      itemNumber: 'ROOT-1'
    }
    let existingProfile: Record<string, unknown> = {
      id: 'product-profile-1',
      rootId: 'root-1',
      profileSource: 'imported_bom',
      summary: '画像概要',
      componentRows: [
        { sourceItemId: 'row-1', roleKey: 'old_role', roleCardinality: 'single' },
        { sourceItemId: 'row-2', roleKey: 'terminal_box', roleCardinality: 'single' }
      ]
    }
    const repository = {
      findOne: jest.fn(async () => root),
      find: jest.fn(async () => [root]),
      update: jest.fn(async () => ({ affected: 1 }))
    }
    const productProfileRepository = {
      findOne: jest.fn(async () => existingProfile),
      create: jest.fn((input: Record<string, unknown>) => ({ ...input })),
      save: jest.fn(async (input: Record<string, unknown>) => {
        existingProfile = { ...input, id: 'product-profile-1' }
        return existingProfile
      })
    }
    const service = new BomMaterialItemService(
      repository as unknown as ConstructorParameters<typeof BomMaterialItemService>[0],
      productProfileRepository as unknown as ConstructorParameters<typeof BomMaterialItemService>[1]
    )

    await service.upsertImportedBomProfileComponentRow(
      { tenantId: 'tenant-1' },
      {
        rootId: 'root-1',
        row: { sourceItemId: 'row-1', roleKey: 'stator_assembly', roleCardinality: 'single' }
      }
    )
    await service.updateImportedBomProfile(
      { tenantId: 'tenant-1' },
      { rootId: 'root-1', productProfile: {}, writeMode: 'merge', finalize: true }
    )

    expect(existingProfile).toEqual(
      expect.objectContaining({
        summary: '画像概要',
        componentRows: [
          expect.objectContaining({ sourceItemId: 'row-1', roleKey: 'stator_assembly' }),
          expect.objectContaining({ sourceItemId: 'row-2', roleKey: 'terminal_box' })
        ]
      })
    )
    expect(repository.update).toHaveBeenLastCalledWith(
      expect.any(Object),
      expect.objectContaining({ aiProfile: expect.objectContaining({ status: 'completed' }) })
    )
  })

  it('stores a manual BOM product profile as plain text without requiring a BOM root', async () => {
    const repository = {}
    const productProfileRepository = {
      findOne: jest.fn(async () => null),
      create: jest.fn((input: Record<string, unknown>) => ({ ...input })),
      save: jest.fn(async (input: Record<string, unknown>) => ({
        ...input,
        id: 'manual-profile-1'
      }))
    }
    const service = new BomMaterialItemService(
      repository as unknown as ConstructorParameters<typeof BomMaterialItemService>[0],
      productProfileRepository as unknown as ConstructorParameters<typeof BomMaterialItemService>[1]
    )

    const result = await service.upsertManualProductProfile(
      { tenantId: 'tenant-1', organizationId: 'org-1', assistantId: 'assistant-1' },
      {
        profileKey: 'manual:YBX4-355M2-10:132kW',
        title: 'YBX4-355M2-10WTHF2 132kW',
        itemNumber: 'NJXX26-018',
        productCode: 'YBX4',
        version: 'v1',
        basicProfileText: '型号 YBX4；机座 355M2；10极；132kW；WF2。',
        sourceNote: '人工维护'
      }
    )

    expect(productProfileRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          profileKey: 'manual:YBX4-355M2-10:132kW',
          profileSource: 'manual',
          tenantId: 'tenant-1',
          organizationId: 'org-1'
        })
      })
    )
    expect(productProfileRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        rootId: undefined,
        profileSource: 'manual',
        status: 'active',
        basicProfileText: '型号 YBX4；机座 355M2；10极；132kW；WF2。',
        evidence: ['人工维护']
      })
    )
    expect(result.id).toBe('manual-profile-1')
  })

  it('stores structured manual basic attributes against a Standard PBOM root', async () => {
    const repository = {}
    const productProfileRepository = {
      findOne: jest.fn(async () => null),
      create: jest.fn((input: Record<string, unknown>) => ({ ...input })),
      save: jest.fn(async (input: Record<string, unknown>) => ({
        ...input,
        id: 'manual-profile-structured-1'
      }))
    }
    const service = new BomMaterialItemService(
      repository as unknown as ConstructorParameters<typeof BomMaterialItemService>[0],
      productProfileRepository as unknown as ConstructorParameters<typeof BomMaterialItemService>[1]
    )

    const result = await service.upsertManualProductProfile(
      { tenantId: 'tenant-1', organizationId: 'org-1', assistantId: 'assistant-1' },
      {
        rootId: 'root-1',
        profileKey: 'pbom-root:root-1',
        title: 'ROOT 产品画像',
        itemNumber: 'ROOT',
        version: 'A',
        basicAttributes: [
          {
            key: ' platform ',
            label: ' 平台 ',
            value: ' S51 ',
            normalizedValue: ' S51 ',
            source: 'manual',
            status: 'confirmed'
          }
        ],
        summary: '根节点基础属性',
        sourceNote: '在标准 PBOM 库中人工维护'
      }
    )

    expect(productProfileRepository.save).toHaveBeenCalledWith(expect.objectContaining({
      rootId: 'root-1',
      profileSource: 'manual',
      status: 'active',
      basicAttributes: [expect.objectContaining({
        key: 'platform',
        label: '平台',
        value: 'S51',
        normalizedValue: 'S51',
        status: 'confirmed'
      })],
      evidence: ['在标准 PBOM 库中人工维护']
    }))
    expect(result.id).toBe('manual-profile-structured-1')
  })

  it('returns active manual BOM product profiles as Assistant context', async () => {
    const repository = {}
    const productProfileRepository = {
      find: jest.fn(async () => [
        {
          id: 'manual-profile-1',
          profileKey: 'manual:YBX4-355M2-10:132kW',
          title: 'YBX4-355M2-10WTHF2 132kW',
          profileSource: 'manual',
          status: 'active',
          itemNumber: 'NJXX26-018',
          productCode: 'YBX4',
          version: 'v1',
          basicProfileText: '型号 YBX4；机座 355M2；10极；132kW；WF2。'
        }
      ])
    }
    const service = new BomMaterialItemService(
      repository as unknown as ConstructorParameters<typeof BomMaterialItemService>[0],
      productProfileRepository as unknown as ConstructorParameters<typeof BomMaterialItemService>[1]
    )

    const result = await service.getProductProfileContext(
      { tenantId: 'tenant-1', organizationId: 'org-1', assistantId: 'assistant-1' },
      {
        query: 'YBX4 132kW',
        limit: 5
      }
    )

    expect(productProfileRepository.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          profileSource: 'manual',
          tenantId: 'tenant-1',
          organizationId: 'org-1'
        })
      })
    )
    expect(result.profiles).toHaveLength(1)
    expect(result.profiles[0].basicProfileText).toContain('YBX4')
    expect(result.contextText).toContain('profileSource: manual')
    expect(result.contextText).toContain('132kW')
  })

  it('updates one BOM product profile text field by primary key', async () => {
    const repository = {}
    const productProfileRepository = {
      findOne: jest.fn(async () => ({
        id: 'manual-profile-1',
        profileKey: 'manual:YBX4',
        profileSource: 'manual',
        status: 'active',
        profileVersion: 2,
        basicProfileText: '型号 YBX4；132kW。',
        tableProfileText: '层级 | 组件',
        evidence: ['人工维护']
      })),
      create: jest.fn(<T>(entity: T) => entity),
      save: jest.fn(async <T>(entity: T) => entity)
    }
    const service = new BomMaterialItemService(
      repository as unknown as ConstructorParameters<typeof BomMaterialItemService>[0],
      productProfileRepository as unknown as ConstructorParameters<typeof BomMaterialItemService>[1]
    )

    const result = await service.updateProductProfileTextField(
      { tenantId: 'tenant-1', organizationId: 'org-1', assistantId: 'assistant-1' },
      {
        profileId: 'manual-profile-1',
        field: 'relationProfileText',
        value: '根节点包含轴承、接线盒、风扇等组件。',
        sourceNote: '分段维护'
      }
    )

    expect(productProfileRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'manual-profile-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1'
        })
      })
    )
    expect(productProfileRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        relationProfileText: '根节点包含轴承、接线盒、风扇等组件。',
        profileVersion: 3,
        evidence: ['人工维护', '分段维护']
      })
    )
    expect(result.relationProfileText).toBe('根节点包含轴承、接线盒、风扇等组件。')
  })

  it('deletes a manual BOM product profile within scope', async () => {
    const repository = {}
    const productProfileRepository = {
      findOne: jest.fn(async () => ({
        id: 'manual-profile-1',
        profileSource: 'manual'
      })),
      delete: jest.fn(async () => ({ affected: 1 }))
    }
    const service = new BomMaterialItemService(
      repository as unknown as ConstructorParameters<typeof BomMaterialItemService>[0],
      productProfileRepository as unknown as ConstructorParameters<typeof BomMaterialItemService>[1]
    )

    const result = await service.deleteManualProductProfile(
      { tenantId: 'tenant-1', organizationId: 'org-1', assistantId: 'assistant-1' },
      'manual-profile-1'
    )

    expect(productProfileRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'manual-profile-1',
          tenantId: 'tenant-1',
          organizationId: 'org-1'
        })
      })
    )
    expect(productProfileRepository.delete).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'manual-profile-1',
        profileSource: 'manual',
        tenantId: 'tenant-1',
        organizationId: 'org-1'
      })
    )
    expect(result.affected).toBe(1)
  })

  it('rejects deleting imported BOM product profiles from the manual profile list', async () => {
    const repository = {}
    const productProfileRepository = {
      findOne: jest.fn(async () => ({
        id: 'imported-profile-1',
        profileSource: 'imported_bom'
      })),
      delete: jest.fn()
    }
    const service = new BomMaterialItemService(
      repository as unknown as ConstructorParameters<typeof BomMaterialItemService>[0],
      productProfileRepository as unknown as ConstructorParameters<typeof BomMaterialItemService>[1]
    )

    await expect(
      service.deleteManualProductProfile({ tenantId: 'tenant-1' }, 'imported-profile-1')
    ).rejects.toThrow('Only manual BOM product profiles can be deleted from the profile list')
    expect(productProfileRepository.delete).not.toHaveBeenCalled()
  })

  it('rejects imported BOM AI profile updates for child nodes', async () => {
    const repository = {
      findOne: jest.fn(async () => ({
        id: 'child-1',
        rootId: 'root-1',
        parentId: 'root-1',
        structureLevel: 1,
        itemNumber: 'CHILD'
      })),
      find: jest.fn(),
      update: jest.fn()
    }
    const service = new BomMaterialItemService(
      repository as unknown as ConstructorParameters<typeof BomMaterialItemService>[0]
    )

    await expect(
      service.updateImportedBomProfile(
        { tenantId: 'tenant-1' },
        {
          rootId: 'child-1',
          productProfile: {
            fields: {
              model: 'YBX5'
            }
          }
        }
      )
    ).rejects.toThrow('Only imported BOM root items can be profiled')
    expect(repository.update).not.toHaveBeenCalled()
  })

  it('reuses the scoped profile-understanding service entry for Super BOM version binding', async () => {
    const root = Object.assign(new BomMaterialItem(), {
      id: 'root-1',
      rootId: 'root-1',
      parentId: null,
      structureLevel: 0,
      itemNumber: 'MOTOR-001'
    })
    const child = Object.assign(new BomMaterialItem(), {
      id: 'child-1',
      rootId: 'root-1',
      parentId: 'root-1',
      structureLevel: 1,
      itemNumber: 'PART-001'
    })
    const repository = {
      findOne: jest.fn(async () => root),
      find: jest.fn(async () => [root, child])
    }
    const understanding = {
      contract: { target: { versionId: 'version-1' } },
      validation: { complete: false }
    }
    const pbomUnderstandingService = {
      bindPublishedTarget: jest.fn(async () => understanding)
    }
    const service = new BomMaterialItemService(
      materialRepositoryDouble(repository),
      undefined,
      understandingServiceDouble(pbomUnderstandingService)
    )
    const scope = { tenantId: 'tenant-1', organizationId: 'org-1', assistantId: 'assistant-1' }

    const result = await service.bindProfileUnderstandingTarget(scope, {
      rootId: 'root-1',
      superBomVersionId: 'version-1',
      allowRebind: true
    })

    expect(pbomUnderstandingService.bindPublishedTarget).toHaveBeenCalledWith(
      scope,
      root,
      [root, child],
      'version-1',
      { allowRebind: true }
    )
    expect(result).toEqual({ root, items: [root, child], rootId: 'root-1', understanding })
  })

  it('rejects missing or empty imported BOM AI profile updates', async () => {
    const repository = {
      findOne: jest.fn(async () => null),
      find: jest.fn(),
      update: jest.fn()
    }
    const service = new BomMaterialItemService(
      repository as unknown as ConstructorParameters<typeof BomMaterialItemService>[0]
    )

    await expect(
      service.updateImportedBomProfile(
        { tenantId: 'tenant-1' },
        {
          rootId: 'root-1',
          productProfile: {}
        }
      )
    ).rejects.toThrow('Imported BOM product profile is required')

    await expect(
      service.updateImportedBomProfile(
        { tenantId: 'tenant-1' },
        {
          rootId: 'missing-root',
          productProfile: {
            fields: {
              model: 'YBX5'
            }
          }
        }
      )
    ).rejects.toThrow("BOM material root 'missing-root' was not found")
  })

  it('deletes synced BomProductProfile when deleting an imported BOM tree', async () => {
    const repository = {
      findOne: jest.fn(async () => ({
        id: 'root-1',
        rootId: 'root-1',
        parentId: null,
        structureLevel: 0
      })),
      find: jest.fn(async () => [
        { id: 'root-1', parentId: null },
        { id: 'child-1', parentId: 'root-1' }
      ]),
      delete: jest.fn(async () => ({ affected: 2 }))
    }
    const productProfileRepository = {
      delete: jest.fn(async () => ({ affected: 1 }))
    }
    const service = new BomMaterialItemService(
      repository as unknown as ConstructorParameters<typeof BomMaterialItemService>[0],
      productProfileRepository as unknown as ConstructorParameters<typeof BomMaterialItemService>[1]
    )

    const result = await service.delete('root-1', {
      tenantId: 'tenant-1',
      organizationId: 'org-1',
      assistantId: 'assistant-1'
    })

    expect(productProfileRepository.delete).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant-1',
        organizationId: 'org-1'
      })
    )
    expect(repository.delete).toHaveBeenCalled()
    expect(result.affected).toBe(2)
  })
})
