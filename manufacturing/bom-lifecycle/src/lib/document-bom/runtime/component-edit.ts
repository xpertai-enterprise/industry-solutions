import { DomainRuleViolation } from '../../domain/errors'
import { assessComponentCandidate, type ComponentChangeRecord, type ComponentEdit } from './component-change-contracts'
import { componentAttributes, componentRequirementBinding } from './component-requirements'
import type { EngineeringMatch } from './engineering'
import { evaluateSelectionCandidate } from './component-selection.service'

/** Human draft edits never rewrite the frozen reference or confirmed product requirements. */
export function editComponentRecord(record: ComponentChangeRecord, edit: ComponentEdit, match: EngineeringMatch, userId: string): ComponentChangeRecord {
  const next = { ...record, humanEdit: { userId, at: new Date().toISOString(), reason: edit.reason } }
  if (edit.command.mode !== 'edit') return { ...next, withdrawn: edit.command.mode === 'withdraw' }
  const command = edit.command
  const target = match.lines.find(n => n.key === command.targetNodeKey && n.status === 'active')
  if (!target) throw new DomainRuleViolation('component_target_missing', '请选择当前参考 BOM 中的实际节点')
  if (command.type !== 'add_component' && !target.parentKey) throw new DomainRuleViolation('component_root_replace_forbidden', '整机根节点只能作为新增的父装配，不能替换或删除')
  if (command.type === 'replace_component' && match.lines.some(n => n.parentKey === target.key)) throw new DomainRuleViolation('component_assembly_recipe_required', '替换装配需要完整候选子树，请选择具体子组件')
  const original = ['update_quantity', 'remove_component', 'reuse_component'].includes(command.type)
  if (original && command.unit !== target.unit) throw new DomainRuleViolation('component_unit_mismatch', '保留原物料时必须沿用原节点单位')
  let candidate = original ? assessComponentCandidate({ id: `reference:${target.key}`, materialNo: target.materialNo, name: target.name, unit: target.unit, source: 'reference', attributes: target.attributes }, []) : record.candidate
  // A free-text name is an uncoded proposal, never a different name attached to an old material code.
  if (!original && (command.materialName !== (record.candidate?.name ?? record.materialName) || (candidate && command.unit !== candidate.unit))) candidate = undefined
  if (candidate && !original) {
    const changed = new Set(record.featureKeys.map(k => componentRequirementBinding(k).key))
    const inherited = command.type === 'replace_component' ? Object.entries(componentAttributes(target.attributes)).filter(([key]) => !changed.has(key) && !key.endsWith('_unit')).map(([key, value]) => ({ key, value })) : []
    candidate = assessComponentCandidate(candidate, [...inherited, ...record.featureKeys.filter(k => componentRequirementBinding(k).key !== k).map(key => ({ key, value: record.requirements[key] }))])
  }
  if (record.schemaVersion === 2 && candidate) candidate = evaluateSelectionCandidate(candidate, record.constraints ?? [], command.targetNodeKey !== record.targetNodeKey ? ['component_instance_mapping_changed'] : [])
  let quantity = command.quantity
  if (['remove_component', 'reuse_component'].includes(command.type)) quantity = target.quantity
  if (record.quantityFeatureKey && !['remove_component', 'reuse_component'].includes(command.type)) {
    let parent = command.type === 'add_component' ? target : match.lines.find(n => n.key === target.parentKey)
    let multiplier = 1
    const visited = new Set<string>()
    while (parent?.parentKey) {
      if (visited.has(parent.key)) throw new DomainRuleViolation('component_parent_cycle', '参考结构存在循环')
      visited.add(parent.key); multiplier *= parent.quantity
      parent = match.lines.find(n => n.key === parent!.parentKey)
    }
    if (record.investigations?.some(t => t.quantityFeatureKey === record.quantityFeatureKey && t.quantitySemantics === 'per_parent')) multiplier = 1
    if (record.requirements[record.quantityFeatureKey] !== quantity * multiplier) throw new DomainRuleViolation('component_quantity_mismatch', `单套展开总数量须等于已确认要求 ${record.requirements[record.quantityFeatureKey]}，请检查用量与父装配`)
  }
  return { ...next, targetNodeKey: command.targetNodeKey, unit: command.unit, id: record.id, type: command.type, withdrawn: false,
    ...(record.schemaVersion === 2 ? { structureDecision: { type: command.type, status: command.targetNodeKey === record.targetNodeKey && command.type === record.type ? record.structureDecision?.status ?? 'needs_verification' : 'needs_verification', reasons: command.targetNodeKey === record.targetNodeKey && command.type === record.type ? record.structureDecision?.reasons ?? [] : ['component_structure_changed'] },
      materialDecision: record.materialDecision ? { ...record.materialDecision, status: candidate?.status === 'compatible' ? 'existing_material_available' : 'needs_verification', reasons: [...record.materialDecision.reasons, ...(!candidate ? ['human_material_edit_requires_evaluation'] : [])] } : undefined } : {}),
    materialName: original ? target.name : command.materialName, quantity, candidate,
    candidateId: candidate?.id, baseline: command.type === 'add_component' ? 'unknown' : 'verified_present',
    rationale: edit.reason,
    // Retain source and engineering checks. Changing a label is not engineering verification.
    unresolved: record.unresolved
  } as ComponentChangeRecord
}
