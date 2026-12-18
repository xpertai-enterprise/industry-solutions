import { registryCategoryPurposeLabel, resolveRegistryCategoryPurpose } from './registry-category-purpose'

const text = {
  materialStandardization: '物料标准化',
  quotationSupport: '报价辅助资料',
  unknownPurpose: '未知用途'
}

describe('registry category purpose presentation', () => {
  it('defaults legacy categories to material standardization', () => {
    expect(resolveRegistryCategoryPurpose(undefined)).toBe('material_standardization')
    expect(registryCategoryPurposeLabel(undefined, text)).toBe('物料标准化')
  })

  it('distinguishes quotation support and rejects unknown display values', () => {
    expect(registryCategoryPurposeLabel('quotation_support', text)).toBe('报价辅助资料')
    expect(registryCategoryPurposeLabel('future_purpose', text)).toBe('未知用途')
  })
})
