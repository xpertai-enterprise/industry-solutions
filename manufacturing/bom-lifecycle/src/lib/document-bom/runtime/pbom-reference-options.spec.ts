jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { pbomReferenceOptions } from './pbom-reference-options'

it('lists scoped active PBOM source versions and does not expose R revisions as versions', async () => {
  const find = jest.fn(async () => [
    { itemNumber: 'AUTO-001', name: '驱动总成', productFamily: 'AUTO', version: '2.0', revision: 3 },
    { itemNumber: 'AUTO-001', name: '驱动总成', productFamily: 'AUTO', version: '2.0', revision: 2 },
    { itemNumber: 'AUTO-001', name: '驱动总成', productFamily: 'AUTO', version: '1.0', revision: 1 }
  ])
  const scope = { tenantId: 'tenant-auto', organizationId: 'org-auto' }
  const result = await pbomReferenceOptions({ getRepository: () => ({ find }) } as never, scope, { itemNumber: 'AUTO-001', familyId: 'family-auto' })
  expect(find).toHaveBeenCalledWith(expect.objectContaining({ where: { ...scope, status: 'active', itemNumber: 'AUTO-001', superBomFamilyId: 'family-auto' } }))
  expect(result).toEqual([{ value: 'AUTO-001', label: 'AUTO-001 · 驱动总成', description: 'AUTO', versions: ['2.0', '1.0'] }])
})

it('applies the same tenant and organization to both number and name search', async () => {
  const find = jest.fn(async () => [])
  await pbomReferenceOptions({ getRepository: () => ({ find }) } as never, { tenantId: 'tenant-auto', organizationId: 'org-auto' }, { search: 'drive' })
  expect(find.mock.calls[0]?.[0]).toMatchObject({ where: [
    { tenantId: 'tenant-auto', organizationId: 'org-auto', status: 'active' },
    { tenantId: 'tenant-auto', organizationId: 'org-auto', status: 'active' }
  ] })
})
