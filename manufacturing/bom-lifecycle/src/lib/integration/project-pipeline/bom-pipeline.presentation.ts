import type { ProjectPipelineProjectionNode } from '@xpert-ai/contracts'
import type { FlowCaseProjection, FlowNodeProjection } from '../../application/flow/flow-case-projection.service'
import { FLOW_ROUTE_LABELS } from '../../domain/flow/catalog/flow-route-labels'

const blockers: Readonly<Record<string, string>> = {
  source_requirement_coverage_missing: '来源资料仍有未覆盖的要求，请在成品特征工作台补齐来源核对。',
  component_baseline_unknown: '部件基线尚未明确，请在变更审核工作台确认。',
  technical_notice_source_required: '请补充技术通知来源资料。',
  configuration_projection_has_conflicts: '配置差异仍有冲突，请在配置差异工作台处理。',
  technical_notice_interpretation_has_blockers: '技术通知解读仍有阻断项，请先完成复核。',
  bom_change_plan_has_conflicts: 'BOM 变更方案仍有冲突，请处理后重新检查。',
  router_facts_unknown: '路由依据尚不完整，请补齐上游业务资料。',
  inquiry_intake_incomplete: '询价资料尚未完整登记。',
  inquiry_deviations_unresolved: '询价技术偏差尚未处理完成。',
  technical_bom_validation_failed: '技术 BOM 校验未通过，请处理校验问题。'
}

/** BOM labels stay in the plugin. The host renders facts and rechecks actions separately. */
export function bomNodePresentation(node: FlowNodeProjection, flow: FlowCaseProjection): NonNullable<ProjectPipelineProjectionNode['presentation']> {
  const lane = flow.lanes.find(lane => lane.laneKey === node.laneKey)
  const profile = flow.executionProfiles.find(profile => profile.executionProfileKey === node.executionProfileKey)
  return {
    description: node.description.zh_Hans,
    blockers: [...new Set(node.blockingReasons.map(reason => blockers[reason] ?? blockers[reason.split(':')[0]] ?? (/[\u3400-\u9fff]/.test(reason) ? reason : '业务校验尚未通过，请打开节点工作台查看并处理检查项。')))].slice(0, 100),
    nextActionable: node.kind === 'task' && node.executable && ['ready', 'active'].includes(node.status),
    roleDetails: [
      { label: '负责角色', value: lane?.title.zh_Hans ?? node.accountableRoleKey },
      ...(profile ? [{ label: '执行配置', value: profile.title.zh_Hans }] : [])
    ],
    technicalDetails: [
      ...(node.blockingReasons.length ? [{ label: '业务检查标识', value: node.blockingReasons.join(' · ').slice(0, 4000) }] : []),
      { label: '角色标识', value: node.accountableRoleKey },
      { label: '执行配置标识', value: node.executionProfileKey },
      ...(node.assistantTemplateKey ? [{ label: '助手模板', value: node.assistantTemplateKey }] : []),
      ...(profile ? [{ label: '所需能力', value: profile.featureKeys.join(' · ') }] : [])
    ],
    ...(node.routeDecision ? { decision: {
      outcome: node.routeDecision.conditionKey,
      label: FLOW_ROUTE_LABELS[node.routeDecision.conditionKey].zh_Hans,
      reason: node.routeDecision.reason, decidedAt: node.routeDecision.decidedAt, version: node.routeDecision.factsHash
    } } : {})
  }
}
