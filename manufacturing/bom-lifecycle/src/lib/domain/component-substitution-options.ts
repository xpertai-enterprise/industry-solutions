import { compareNumericVersions } from './super-bom-version'

export interface PolicyOption { value: string; label: string }
export interface PolicyMaterialOption extends PolicyOption { name: string }
export interface PolicyFamilyOptions {
  versions: PolicyOption[]; materialClasses: PolicyOption[]; componentRoles: PolicyOption[]; nodeTypes: PolicyOption[]
}
export interface PolicySelection {
  superBomVersionFrom?: string; superBomVersionTo?: string; materialClass?: string; componentRole?: string; nodeType?: string
}

export function policySelectionError(input: PolicySelection, options: PolicyFamilyOptions): string | undefined {
  for (const [key, list, label] of [
    ['superBomVersionFrom', options.versions, '起始版本'], ['superBomVersionTo', options.versions, '结束版本'],
    ['materialClass', options.materialClasses, '物料分类'], ['componentRole', options.componentRoles, '组件角色'], ['nodeType', options.nodeTypes, '节点类型']
  ] as const) {
    if (input[key] && !list.some(option => option.value === input[key])) return `${label}不属于当前产品族的有效定义，请重新选择`
  }
  if (input.superBomVersionFrom && input.superBomVersionTo) {
    const comparison = input.superBomVersionFrom === input.superBomVersionTo ? 0 : compareNumericVersions(input.superBomVersionFrom, input.superBomVersionTo)
    if (comparison === undefined) return '这两个历史版本无法比较，请选择相同版本或数字版本范围'
    if (comparison > 0) return '起始版本不能大于结束版本'
  }
  return undefined
}
