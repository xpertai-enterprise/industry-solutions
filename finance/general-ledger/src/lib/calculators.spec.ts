import { describe, expect, it } from 'vitest'
import { calculators } from './calculators.js'

describe('cash collection sensitivity', () => {
  const input = { available: '55900', inflows: '2750' }

  it('isolates the effect of a half collection when no payment or reserve plan is known', async () => {
    expect(JSON.parse(await calculators.director().invoke(input))).toMatchObject({
      writes: false,
      source: 'supplied_figures',
      basis: 'collection_sensitivity',
      assumedCollection: '2750.00',
      cashWithoutCollections: '55900.00',
      cashWithCollections: '58650.00',
      committed: null,
      reserve: null,
      closingCash: null,
      closingCashWithoutCollections: null,
      headroomAfterReserve: null,
      headroomWithoutCollections: null,
      limit: expect.stringContaining('无法判断安全余量')
    })
  })

  it('shows known payments separately and does not infer a minimum reserve', async () => {
    const result = await calculators.director().invoke({ ...input, committed: '1200.01' })
    expect(JSON.parse(result)).toMatchObject({
      cashWithCollections: '58650.00',
      closingCash: '57449.99',
      closingCashWithoutCollections: '54699.99',
      reserve: null,
      headroomAfterReserve: null,
      headroomWithoutCollections: null
    })
  })

  it('does not treat an unspecified spending plan as zero even with a reserve target', async () => {
    const result = await calculators.director().invoke({ ...input, reserve: '47000' })
    expect(JSON.parse(result)).toMatchObject({
      committed: null,
      reserve: '47000.00',
      closingCash: null,
      headroomAfterReserve: null,
      headroomWithoutCollections: null
    })
  })

  it('retains the full forecast for explicitly supplied assumptions including zero', async () => {
    const result = await calculators.director().invoke({ ...input, committed: '0', reserve: '56000' })
    expect(JSON.parse(result)).toMatchObject({
      basis: 'forecast_only',
      closingCash: '58650.00',
      headroomAfterReserve: '2650.00',
      headroomWithoutCollections: '-100.00'
    })
  })
})
