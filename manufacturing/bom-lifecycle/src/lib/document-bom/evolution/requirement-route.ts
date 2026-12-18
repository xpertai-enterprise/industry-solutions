import type { FeatureGapInput } from './contracts'

/** One typed routing table shared by persistence and Studio; no title inference. */
export function requirementRoute(category: FeatureGapInput['category']) {
  switch (category) {
    case 'new_feature': case 'enum_extension': case 'feature_definition_update': case 'feature_assignment_update': case 'enum_option_retire':
      return { channel: 'model' as const, targetId: 'bom.super_bom_features', label: '超级 BOM 特征模型' }
    case 'alias': return { channel: 'feedback' as const, targetId: 'bom.feature_binding', label: '特征绑定' }
    case 'normalization': return { channel: 'feedback' as const, targetId: 'bom.normalization_policy', label: '数值标准化' }
    case 'business_info': return { channel: 'business' as const, label: '业务条款复核' }
    case 'structure_change': return { channel: 'engineering' as const, label: '工程变更审核' }
    case 'source_conflict': return { channel: 'conflict' as const, label: '冲突复核' }
    case 'clarification': return { channel: 'clarification' as const, label: '专项调查' }
  }
}
