import {
  filterAndSortItems,
  type PbomTableItem
} from './remote-components/pbom-library/src/pbom-table'

const ITEMS: PbomTableItem[] = [
  {
    id: 'child-2',
    structureLevel: 2,
    itemNumber: 'MAT-200',
    name: 'Bearing',
    chineseDescription: '轴承',
    quantity: '2',
    unit: 'PC',
    version: 'B',
    material: 'Steel',
    sizeOrDimension: '20 mm'
  },
  {
    id: 'root-1',
    structureLevel: 0,
    itemNumber: 'MAT-100',
    name: 'Motor assembly',
    chineseDescription: '电机总成',
    quantity: '1',
    unit: 'PC',
    version: 'A',
    material: '',
    sizeOrDimension: ''
  }
]

describe('PBOM table model', () => {
  it('filters material numbers and description fields case-insensitively', () => {
    expect(filterAndSortItems(ITEMS, 'mat-200', { key: 'itemNumber', direction: 'asc' }).map((item) => item.id))
      .toEqual(['child-2'])
    expect(filterAndSortItems(ITEMS, '电机', { key: 'itemNumber', direction: 'asc' }).map((item) => item.id))
      .toEqual(['root-1'])
  })

  it('sorts columns in both directions without mutating the source rows', () => {
    expect(filterAndSortItems(ITEMS, '', { key: 'structureLevel', direction: 'asc' }).map((item) => item.id))
      .toEqual(['root-1', 'child-2'])
    expect(filterAndSortItems(ITEMS, '', { key: 'itemNumber', direction: 'desc' }).map((item) => item.id))
      .toEqual(['child-2', 'root-1'])
    expect(ITEMS.map((item) => item.id)).toEqual(['child-2', 'root-1'])
  })
})
