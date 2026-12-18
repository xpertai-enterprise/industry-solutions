import type { ProjectPipelineDefinition } from '@xpert-ai/contracts'

export const documentPipelineStages: ProjectPipelineDefinition['stages'] = [
  { key: 'intake', label: '资料与产品', icon: 'folder-open', order: 0 },
  { key: 'requirements', label: '特征与参考', icon: 'scan-search', order: 1 },
  { key: 'decision', label: '变更决策', icon: 'git-pull-request', order: 2 },
  { key: 'engineering', label: 'BOM 与物料', icon: 'boxes', order: 3 },
  { key: 'delivery', label: '校验交付', icon: 'shield-check', order: 4 }
]

interface Step {
  key: string
  label: string
  kind: 'assistant' | 'human_gate' | 'work' | 'router' | 'terminal'
}

/** Steps within one Studio activity are sequential. Edges between activities come from the versioned business blueprint. */
export const documentPipelineActivities = new Map<string, { stage: string; steps: Step[] }>([
  ['document-intake', { stage: 'intake', steps: [{ key: 'document-intake', label: '准备来源资料', kind: 'work' }] }],
  ['document-products', { stage: 'intake', steps: [
    { key: 'document-products', label: '识别产品明细', kind: 'assistant' },
    { key: 'confirm-product-list', label: '确认产品清单', kind: 'human_gate' }
  ] }],
  ['product-features', { stage: 'requirements', steps: [
    { key: 'select-product-model', label: '选定特征模型', kind: 'human_gate' },
    { key: 'product-features', label: '提取成品特征', kind: 'assistant' },
    { key: 'confirm-product-features', label: '确认成品特征', kind: 'human_gate' }
  ] }],
  ['product-pbom-match', { stage: 'requirements', steps: [
    { key: 'product-pbom-match', label: '生成 PBOM 候选', kind: 'assistant' },
    { key: 'adopt-product-reference', label: '采用参考 PBOM', kind: 'human_gate' }
  ] }],
  ['product-change-review', { stage: 'decision', steps: [
    { key: 'product-change-review', label: '编制变更方案', kind: 'assistant' },
    { key: 'approve-product-plan', label: '批准变更或确认复用', kind: 'human_gate' }
  ] }],
  ['product-change-router', { stage: 'decision', steps: [{ key: 'product-change-router', label: '变更或复用', kind: 'router' }] }],
  ['product-bom-draft', { stage: 'engineering', steps: [{ key: 'product-bom-draft', label: '生成技术 BOM', kind: 'work' }] }],
  ['product-material-router', { stage: 'engineering', steps: [{ key: 'product-material-router', label: '新物料判断', kind: 'router' }] }],
  ['product-material-resolution', { stage: 'engineering', steps: [{ key: 'product-material-resolution', label: '处理新物料', kind: 'assistant' }] }],
  ['product-bom-lock', { stage: 'delivery', steps: [
    { key: 'product-bom-lock', label: '校验技术 BOM', kind: 'assistant' },
    { key: 'lock-product-bom', label: '锁定技术 BOM', kind: 'human_gate' }
  ] }],
  ['product-complete', { stage: 'delivery', steps: [{ key: 'product-complete', label: '产品完成', kind: 'terminal' }] }],
  ['case-complete', { stage: 'delivery', steps: [{ key: 'case-complete', label: 'Case 完成', kind: 'terminal' }] }]
])

export function documentStudioActivity(stepKey: string) {
  for (const [activity, { steps }] of documentPipelineActivities) {
    if (steps.some(step => step.key === stepKey)) return activity
  }
  return undefined
}
