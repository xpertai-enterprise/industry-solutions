import { text, type StudioBomNode, type StudioEvidence } from '../contracts'
import type { EngineeringLine, EngineeringOperation, EngineeringPlan } from './engineering'
import type { PlanReviewRecord } from './plan-review-contracts'
import { isReusablePlan } from './effective-plan'

const titles: Record<EngineeringOperation['type'], string> = {
  update_root_attribute: '更新产品属性', update_component_attribute: '更新组件属性',
  add_component: '新增组件', replace_component: '替换组件', remove_component: '删除组件',
  update_quantity: '调整数量', move_component: '移动组件'
}
const display = (value: unknown) => value == null ? '' : typeof value === 'string' ? value : JSON.stringify(value)
export function projectPlanOperation(operation: EngineeringOperation) {
  return { id: operation.id, targetKey: operation.targetNodeKey, type: operation.type,
    ...(operation.featureKey ? { featureKey: operation.featureKey } : {}),
    ...(operation.parentNodeKey ? { parentKey: operation.parentNodeKey } : {}),
    ...(operation.materialNo !== undefined ? { materialNo: operation.materialNo } : {}),
    ...(operation.materialName !== undefined ? { materialName: operation.materialName } : {}),
    ...(operation.unit ? { unit: operation.unit } : {}),
    ...(operation.type === 'update_quantity' && typeof operation.newValue === 'number' ? { quantity: operation.newValue } : operation.quantity !== undefined ? { quantity: operation.quantity } : {}),
    title: text(titles[operation.type], operation.type.replace(/_/g, ' ')),
    before: display(operation.oldValue),
    after: operation.type === 'remove_component' ? '—' : display(operation.newValue ?? operation.materialNo ?? operation.materialName ?? operation.quantity),
    status: operation.status,
    ...(operation.evidence[0] ? { evidence: projectOperationEvidence(operation.evidence[0]) } : {}) }
}
function projectOperationEvidence(value: EngineeringOperation['evidence'][number]): StudioEvidence {
  return { sourceId: value.sourceId, sourceRevision: value.sourceRevision, page: value.page ?? 1, ...(value.location ? { location: value.location } : {}), ...(value.page ? { originalPage: value.page } : {}), excerpt: text(value.quote, value.quote), anchor: { blockId: value.chunkId, quote: text(value.quote, value.quote) } }
}
export function projectStudioLine(line: EngineeringLine): StudioBomNode {
  return { key: line.key, parentKey: line.parentKey, name: text(line.name, line.name), materialNo: line.materialNo, quantity: line.quantity, unit: line.unit, change: line.change }
}
export interface PlanStudioPatch {
  planId: string
  reusablePlanId?: string
  phase: 'plan_draft'
  blockers: string[]
  operations: ReturnType<typeof projectPlanOperation>[]
  proposedTree: StudioBomNode[]
  previewOmitted: string[]
  review?: PlanReviewRecord
  reviews?: PlanReviewRecord[]
}
export function projectPlanStudioPatch(input: { planId: string; plan: EngineeringPlan; lines: EngineeringLine[]; omitted: string[]; review?: PlanReviewRecord }): PlanStudioPatch {
  return {
    planId: input.planId, phase: 'plan_draft',
    ...(isReusablePlan(input.plan) ? { reusablePlanId: input.planId } : {}),
    blockers: input.plan.blockers, operations: input.plan.operations.map(projectPlanOperation),
    proposedTree: input.lines.map(projectStudioLine), previewOmitted: input.omitted, ...(input.review ? { review: input.review } : {})
  }
}
