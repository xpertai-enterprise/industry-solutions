import { objectArray, stringValue, type JsonObject, type JsonValue } from '../../bom-lifecycle-flow/src/bridge'
import { componentRoleLabels, objectClassLabels, ownerKindLabels, requirementCategoryLabel, superBomFieldLabel } from '../../../domain/super-bom-labels'

export function ownerReferenceLabel(item: JsonObject, model: JsonObject): string {
  const kind = stringValue(item['ownerKind']), ref = stringValue(item['ownerRef'])
  if (kind === 'root' && ref === 'root') return '整机'
  const section = kind === 'object_class' ? 'objectClasses' : kind === 'component_role' ? 'componentRoles' : kind === 'structure_node' ? 'nodes' : ''
  const target = objectArray(model[section]).find(row => (row['key'] || row['nodeKey']) === ref)
  const name = stringValue(target?.['name']) || stringValue(target?.['description'])
  if (kind === 'object_class' && (!name || name === ref || ref === 'source_object' && name === '来源对象')) return objectClassLabels[ref] || name || ref
  if (kind === 'component_role' && (!name || name === ref)) return componentRoleLabels[ref] || name || ref
  return name || ref
}
export function ownerLabel(item: JsonObject, model: JsonObject): string {
  const kind = stringValue(item['ownerKind']), ref = ownerReferenceLabel(item, model)
  return kind === 'root' && item['ownerRef'] === 'root' ? '整机' : `${ownerKindLabels[kind] || kind}：${ref}`
}
export function modelFieldLabel(section: string, field: string, item: JsonObject, model: JsonObject): string {
  if (section === 'requirementCategories' && field === 'name') return requirementCategoryLabel(stringValue(item['code']), stringValue(item['name']))
  if (field === 'requirementCategoryCode') {
    const code = stringValue(item[field]), category = objectArray(model['requirementCategories']).find(row => row['code'] === code)
    return requirementCategoryLabel(code, stringValue(category?.['name']))
  }
  if (field === 'ownerRef') return ownerReferenceLabel(item, model)
  return displayValue(field, item[field])
}
function displayValue(field: string, value: JsonValue | undefined): string {
  return value === undefined || value === null ? '—' : Array.isArray(value) ? value.map(v => displayValue(field, v)).join('、') : typeof value === 'object' ? JSON.stringify(value) : superBomFieldLabel(field, String(value))
}
