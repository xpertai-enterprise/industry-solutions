import type { FlowLocalizedText, FlowRouteConditionKey } from '../flow-template.types'

/** Business presentation configuration; condition keys remain the routing protocol. */
export const FLOW_ROUTE_LABELS: Readonly<Record<FlowRouteConditionKey, FlowLocalizedText>> = {
  reuse_approved: { zh_Hans: '复用已批准', en_US: 'Reuse approved' },
  change_approved: { zh_Hans: '变更已批准', en_US: 'Change approved' },
  new_material_required: { zh_Hans: '需要新物料', en_US: 'New material required' },
  new_material_not_required: { zh_Hans: '无需新物料', en_US: 'No new material required' },
  standard_product: { zh_Hans: '标准产品', en_US: 'Standard product' },
  derivative_product: { zh_Hans: '衍生产品', en_US: 'Derivative product' },
  new_product_ipd: { zh_Hans: '新产品研发', en_US: 'New product development' }
}
