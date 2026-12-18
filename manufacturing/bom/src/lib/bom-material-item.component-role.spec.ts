import { normalizeProductProfileComponentRows } from './bom-material-item.service'

describe('PBOM product profile structure roles', () => {
  it('preserves and normalizes generic role mappings even when no legacy component fields exist', () => {
    expect(normalizeProductProfileComponentRows([
      {
        roleKey: 'Custom Role / A',
        roleCardinality: 'repeatable',
        sourceItemId: 'item-1',
        itemNumber: 'MAT-001',
        evidenceText: 'Mapped by enterprise role contract'
      }
    ])).toEqual([
      expect.objectContaining({
        roleKey: 'custom_role_a',
        roleCardinality: 'repeatable',
        sourceItemId: 'item-1',
        itemNumber: 'MAT-001'
      })
    ])
  })

  it('deduplicates repeated mappings by normalized role and PBOM row identity', () => {
    expect(normalizeProductProfileComponentRows([
      { roleKey: 'custom.role', sourceItemId: 'item-1' },
      { roleKey: 'CUSTOM.ROLE', sourceItemId: 'item-1' }
    ])).toHaveLength(1)
  })
})
