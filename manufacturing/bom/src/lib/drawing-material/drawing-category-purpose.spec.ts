import {
  DEFAULT_DRAWING_MATERIAL_CATEGORY_PURPOSE,
  parseDrawingMaterialCategoryPurpose
} from './drawing-category-purpose'

describe('drawing material category purpose', () => {
  it('uses material standardization as the compatibility default', () => {
    expect(DEFAULT_DRAWING_MATERIAL_CATEGORY_PURPOSE).toBe('material_standardization')
    expect(parseDrawingMaterialCategoryPurpose(undefined)).toBe('material_standardization')
  })

  it('accepts supported purposes and rejects unknown values', () => {
    expect(parseDrawingMaterialCategoryPurpose('quotation_support')).toBe('quotation_support')
    expect(() => parseDrawingMaterialCategoryPurpose('other')).toThrow(
      "Drawing material category purpose 'other' is invalid"
    )
  })
})
