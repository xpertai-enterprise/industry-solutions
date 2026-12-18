/** Chinese presentation names; stable codes remain the import and persistence contract. */
export const semanticCategoryLabels: Record<string, string> = {
  identity: '标识与型号', electrical_performance: '电气性能', environment_protection: '环境与防护',
  mechanical_interface: '机械与接口', accessories_instrumentation: '附件与监测', surface_process: '表面与工艺',
  source_specification: '来源规格描述', quality: '质量与标准', material: '材料', geometry: '尺寸与安装',
  performance: '性能', process: '工艺与表面处理', electrical: '电气参数'
}
export function semanticCategoryLabel(code: string): string { return semanticCategoryLabels[code] ?? code }
export function requirementCategoryLabel(code: string, name?: string): string {
  const base = code.startsWith('description_') ? code.slice('description_'.length) : code
  if (name && name !== code && name !== base) return name
  const label = semanticCategoryLabels[base]
  return label ? `${label}${code.startsWith('description_') ? '（描述提取）' : ''}` : name || code
}
export const ownerKindLabels: Record<string, string> = {
  root: '整机', object_class: '对象类别', component_role: '组件角色', structure_node: '配置节点', material: '具体物料', node_instance: '使用实例'
}
export const objectClassLabels: Record<string, string> = {
  source_object: '来源对象（待工程分类）', fastener: '紧固件', bearing_component: '轴承及附件', housing_component: '壳体部件',
  electromagnetic_component: '电磁部件', seal: '密封件', marking: '标识件', insulation_component: '绝缘件', electrical_component: '电气部件', raw_material: '原材料'
}
export const componentRoleLabels: Record<string, string> = { drive_end: '驱动端', non_drive_end: '非驱动端' }
const fieldLabels: Record<string, Record<string, string>> = {
  categoryKey: semanticCategoryLabels, ownerKind: ownerKindLabels, classCandidate: objectClassLabels, roleCandidate: componentRoleLabels,
  valueType: { string: '文本', number: '数值', boolean: '是/否', enum: '单选', multi_enum: '多选' },
  purposes: { configuration_input: '配置输入', selection_constraint: '选型约束', derived_output: '派生输出', substitution: '替代判断', inspection: '检验要求', display: '展示' },
  optionValidation: { block: '阻止不合法取值', warn: '提示不合法取值' },
  sourceType: { knowledge_document: '知识文档', human: '人工依据', source_file: '来源文件' },
  nodeType: { assembly: '装配件', material: '物料', operation: '工序' },
  action: { include: '包含', exclude: '排除', replace: '替换', derive: '派生' }
}
export function superBomFieldLabel(field: string, code: string): string { return fieldLabels[field]?.[code] ?? code }
