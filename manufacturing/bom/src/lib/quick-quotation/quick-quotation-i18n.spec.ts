import { quickQuotationErrorDetail } from './quick-quotation-i18n'

describe('quickQuotationErrorDetail', () => {
  it('localizes a missing Standard PBOM structure role with its role key', () => {
    expect(quickQuotationErrorDetail(new Error(
      "Technical BOM projection failed: Standard PBOM does not map required structure role 'MOTOR_ROOT'"
    ))).toEqual({
      en_US: "Technical BOM projection failed: Standard PBOM does not map required structure role 'MOTOR_ROOT'",
      zh_Hans: '技术 BOM 生成失败：标准 PBOM 未映射必需结构角色“MOTOR_ROOT”，请维护该 PBOM 产品画像中的角色关联。'
    })
  })

  it('localizes an ambiguous Standard PBOM structure role with its role key', () => {
    expect(quickQuotationErrorDetail(new Error(
      "Technical BOM projection failed: Structure role 'BEARING_FRONT' maps to multiple Standard PBOM rows but is not repeatable"
    ))).toEqual({
      en_US: "Technical BOM projection failed: Structure role 'BEARING_FRONT' maps to multiple Standard PBOM rows but is not repeatable",
      zh_Hans: '技术 BOM 生成失败：结构角色“BEARING_FRONT”映射到多个标准 PBOM 行，但该角色不是可重复角色，请调整角色关联。'
    })
  })
})
