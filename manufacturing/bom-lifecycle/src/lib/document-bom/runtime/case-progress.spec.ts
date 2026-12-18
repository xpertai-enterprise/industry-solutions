import { documentCaseProgress } from './case-progress'
import type { DocumentProductPhase } from './contracts'

const products = (...phases: DocumentProductPhase[]) => phases.map(phase => ({ phase }))

describe('Document Case workflow progress', () => {
  it('keeps an empty Case in draft and source processing distinct from human review', () => {
    expect(documentCaseProgress({ productsConfirmed: false }, [], 0)).toEqual({ status: 'draft', stage: 'sources', productCount: 0, completedProductCount: 0 })
    expect(documentCaseProgress({ productsConfirmed: false }, [], 1)).toMatchObject({ status: 'active', stage: 'products' })
    expect(documentCaseProgress({ productsConfirmed: false }, products('identified'), 1)).toMatchObject({ status: 'active', stage: 'product_confirmation' })
  })

  it.each([
    ['identified', 'features'], ['features_draft', 'features'], ['features_confirmed', 'matching'],
    ['matched', 'changes'], ['plan_draft', 'changes'], ['change_approved', 'bom'],
    ['bom_draft', 'validation'], ['validated', 'locking']
  ] as const)('reports the remaining stage for %s without calling the whole Case in review', (phase, stage) => {
    expect(documentCaseProgress({ productsConfirmed: true }, products(phase), 1)).toMatchObject({ status: 'active', stage })
  })

  it('uses the earliest unfinished product stage independently of product order', () => {
    const phases: DocumentProductPhase[] = ['features_confirmed', 'locked', 'identified', 'reused']
    for (const values of [phases, [...phases].reverse()]) {
      expect(documentCaseProgress({ productsConfirmed: true }, products(...values), 1)).toEqual({ status: 'active', stage: 'features', productCount: 4, completedProductCount: 2 })
    }
  })

  it('requires confirmation and at least one product before completing a Case', () => {
    expect(documentCaseProgress({ productsConfirmed: true }, [], 1).status).toBe('active')
    expect(documentCaseProgress({ productsConfirmed: false }, products('locked', 'reused'), 1).status).toBe('active')
    expect(documentCaseProgress({ productsConfirmed: true }, products('locked', 'reused'), 1)).toEqual({ status: 'completed', stage: 'completed', productCount: 2, completedProductCount: 2 })
  })

  it('returns to processing after a product is reopened', () => {
    expect(documentCaseProgress({ productsConfirmed: true }, products('locked', 'features_draft'), 1)).toEqual({ status: 'active', stage: 'features', productCount: 2, completedProductCount: 1 })
  })
})
