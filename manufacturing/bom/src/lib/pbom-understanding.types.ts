import type {
  QuickQuoteFeatureMatchPolicy,
  QuickQuoteFeatureConfirmationPolicy,
  QuickQuoteFeatureSourceKind,
  QuickQuotationFactValue,
  SuperBomFeatureValueType,
  SuperBomNodeType,
  SuperBomRuleAction,
  SuperBomRuleActionPayload,
  SuperBomRuleCondition
} from './quick-quotation/quick-quotation.types'

export interface PbomUnderstandingTargetOption {
  familyId: string
  familyCode: string
  familyName: string
  versionId: string
  version: string
  label: string
}

export interface PbomUnderstandingFeatureContract {
  key: string
  name: string
  description?: string
  valueType: SuperBomFeatureValueType
  required: boolean
  matchPolicy: QuickQuoteFeatureMatchPolicy
  options: Array<{
    code: string
    label: string
    value: QuickQuotationFactValue
  }>
}

export interface PbomUnderstandingRoleContract {
  roleKey: string
  parentRoleKey?: string
  nodeType: SuperBomNodeType
  description: string
  required: boolean
  cardinality: 'single' | 'repeatable'
}

export interface PbomUnderstandingFeatureBindingContract {
  featureKey: string
  sourceKind: QuickQuoteFeatureSourceKind
  sourceCategoryCode?: string
  sourceAttributeCode: string
  priority: number
  confirmationPolicy: QuickQuoteFeatureConfirmationPolicy
}

export interface PbomUnderstandingRuleContract {
  code: string
  name: string
  priority: number
  targetRoleKey: string
  action: SuperBomRuleAction
  condition: SuperBomRuleCondition
  payload?: SuperBomRuleActionPayload
  explanation?: string
}

export interface PbomUnderstandingContractSnapshot {
  target: PbomUnderstandingTargetOption
  features: PbomUnderstandingFeatureContract[]
  featureBindings: PbomUnderstandingFeatureBindingContract[]
  roles: PbomUnderstandingRoleContract[]
  rules: PbomUnderstandingRuleContract[]
  createdAt: string
}

export interface PbomUnderstandingValidation {
  complete: boolean
  requiredFeatureCount: number
  matchedFeatureCount: number
  requiredRoleCount: number
  matchedRoleCount: number
  missingFeatureKeys: string[]
  missingRoleKeys: string[]
  invalidFeatureKeys: string[]
  invalidRoleKeys: string[]
  ambiguousRoleKeys: string[]
  missingSourceItemIds: string[]
  checkedAt: string
}
