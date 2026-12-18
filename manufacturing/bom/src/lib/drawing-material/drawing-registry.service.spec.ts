jest.mock('@xpert-ai/plugin-sdk', () => ({
  PLUGIN_CONFIG_RESOLVER_TOKEN: 'PLUGIN_CONFIG_RESOLVER',
  RequestContext: { currentToken: jest.fn() }
}))

import { DRAWING_CATEGORY_SEEDS } from './drawing-registry.seeds'
import { DrawingRegistryService } from './drawing-registry.service'

describe('DrawingRegistryService seed initialization', () => {
  it('fills missing built-in attributes without duplicating existing rows', async () => {
    const present = new Map(
      DRAWING_CATEGORY_SEEDS.map((seed) => [
        seed.code,
        new Map(
          (seed.code === 'shock_absorbing_ring'
            ? [{ code: 'material_no' }]
            : seed.attributes.map((item) => ({ ...item })))
            .map((item) => [
              item.code,
              { ...item, categoryCode: seed.code, version: seed.version }
            ])
        )
      ])
    )
    const savedCodes: string[][] = []
    const categoryRepository = {
      findOne: jest.fn(async ({ where }: { where: { code: string } }) => ({
        id: `category-${where.code}`,
        code: where.code,
        name: where.code,
        status: 'active',
        activeVersion: '1.0.0',
        classificationHints: []
      })),
      find: jest.fn(async () => []),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const definitionRepository = {
      find: jest.fn(async ({ where }: { where: { categoryCode: string } }) =>
        [...(present.get(where.categoryCode)?.values() ?? [])]
      ),
      create: jest.fn((value) => value),
      save: jest.fn(async (values: Array<{ categoryCode: string; code: string }>) => {
        savedCodes.push(values.map((item) => item.code))
        for (const value of values) present.get(value.categoryCode)?.set(value.code, value)
        return values
      })
    }
    const versionRepository = {
      findOne: jest.fn(async () => ({ id: 'version-1', version: '1.0.0', status: 'active', revision: 1 })),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const mappingRepository = {
      findOne: jest.fn(async () => ({ status: 'active', active: true, registryVersion: '1.0.0', revision: 1 })),
      create: jest.fn((value) => value),
      save: jest.fn(async (value) => value)
    }
    const emptyRepository = {}
    const service = new DrawingRegistryService(
      {} as never,
      categoryRepository as never,
      versionRepository as never,
      definitionRepository as never,
      mappingRepository as never,
      emptyRepository as never,
      emptyRepository as never,
      emptyRepository as never
    )
    const scope = { tenantId: 'tenant-1', organizationId: 'org-1', userId: 'user-1' }

    await service.ensureSeeded(scope)
    await service.ensureSeeded(scope)

    expect(savedCodes).toEqual([DRAWING_CATEGORY_SEEDS[0].attributes.map((item) => item.code)])
    expect(present.get('shock_absorbing_ring')?.size).toBe(DRAWING_CATEGORY_SEEDS[0].attributes.length)
    expect(present.get('shock_absorbing_ring')?.get('material_no')).toEqual(
      expect.objectContaining({ preciseLocation: expect.any(String), imageLookupMethod: expect.any(String) })
    )
  })
})
