import { createDocumentBomPreview } from '../../document-bom/preview'
import { text } from '../../document-bom/contracts'
import { studioI18n } from './i18n'
import { bomValidationReasons } from './validation-reasons'

const i18n = studioI18n('zh-CN')
function fixture() {
  const product = createDocumentBomPreview('contract').products[0]
  product.features = [{ key: 'voltage', name: text('额定电压', 'Rated voltage'), value: '400', unit: 'V', confidence: 1, status: 'confirmed' }]
  product.bom = [{ key: 'change:component:bearing-1', parentKey: null, name: text('驱动端轴承', 'Drive-end bearing'), materialNo: '', quantity: 1, unit: 'EA', change: 'added' }]
  product.blockers = [text('stale_issue', 'stale_issue')]
  const check = { key: 'structure', label: text('结构、物料与版本校验', 'Structure, materials and revision validation'), passed: false, issues: ['reference_feature_unknown:voltage', 'bom_unit_unresolved:change:component:bearing-1', 'bom_cycle:change:component:bearing-1'] }
  return { product, check }
}

it('shows actual validation issues with feature and node names, including node keys containing colons', () => {
  const { product, check } = fixture()
  expect(bomValidationReasons(check, product, i18n)).toEqual([
    { key: check.issues[0], message: '额定电压：参考 BOM 未登记原值，变更依据待核实。' },
    { key: check.issues[1], message: '驱动端轴承：单位尚未确定。' },
    { key: check.issues[2], message: '驱动端轴承：技术 BOM 存在循环父子关系。' },
  ])
  expect(bomValidationReasons(check, product, studioI18n('en-US'))[1].message).toBe('Drive-end bearing: The unit has not been confirmed.')
})

it('retains distinct unresolved targets and unknown diagnostics without repeating identical issues', () => {
  const { product, check } = fixture()
  check.issues = ['component_unit_unresolved:bearing-1', 'component_unit_unresolved:bearing-2', 'component_unit_unresolved:bearing-1', 'new_validation_rule:node-1']
  expect(bomValidationReasons(check, product, i18n).map(row => row.message)).toEqual(['bearing-1：单位尚未确定。', 'bearing-2：单位尚未确定。', '其他校验问题：new_validation_rule:node-1'])
})

it('supports legacy checks while preserving explicit empty and passed results', () => {
  const { product, check } = fixture()
  const { issues: _issues, ...legacy } = check
  product.blockers = [text('bom_root_count_invalid', 'bom_root_count_invalid')]
  expect(bomValidationReasons(legacy, product, i18n)[0].message).toBe('技术 BOM 必须有且仅有一个成品根节点。')
  expect(bomValidationReasons({ ...check, issues: [] }, product, i18n)).toEqual([])
  expect(bomValidationReasons({ ...check, passed: true }, product, i18n)).toEqual([])
})
