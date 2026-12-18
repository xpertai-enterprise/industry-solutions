import { DOCUMENT_FLOW_TEMPLATES } from '../../../document-bom/flow-catalog'
import { FULL_LIFECYCLE_V3 } from './full-lifecycle.v3'
import { FULL_LIFECYCLE_V4 } from './full-lifecycle.v4'
import { TECHNICAL_NOTICE_BOM_CHANGE_V3 } from './technical-notice-bom-change.v3'
import { TECHNICAL_NOTICE_BOM_CHANGE_V4 } from './technical-notice-bom-change.v4'
import { TECHNICAL_NOTICE_BOM_CHANGE_V5 } from './technical-notice-bom-change.v5'
import { SALES_INQUIRY_V1 } from './sales-inquiry.v1'

export { FULL_LIFECYCLE_V3 } from './full-lifecycle.v3'
export { FULL_LIFECYCLE_V4 } from './full-lifecycle.v4'
export { TECHNICAL_NOTICE_BOM_CHANGE_V3 } from './technical-notice-bom-change.v3'
export { TECHNICAL_NOTICE_BOM_CHANGE_V4 } from './technical-notice-bom-change.v4'
export { TECHNICAL_NOTICE_BOM_CHANGE_V5 } from './technical-notice-bom-change.v5'
export { SALES_INQUIRY_V1 } from './sales-inquiry.v1'

export const FLOW_TEMPLATES = [
  ...DOCUMENT_FLOW_TEMPLATES,
  FULL_LIFECYCLE_V3,
  FULL_LIFECYCLE_V4,
  TECHNICAL_NOTICE_BOM_CHANGE_V3,
  TECHNICAL_NOTICE_BOM_CHANGE_V4,
  TECHNICAL_NOTICE_BOM_CHANGE_V5,
  SALES_INQUIRY_V1
] as const

/** Archived definitions still resolve saved Cases by template key and version. */
export const RETIRED_NOTICE_TEMPLATE_KEY = 'technical_notice_bom_change'
export const CREATABLE_FLOW_TEMPLATES = FLOW_TEMPLATES.filter(template => template.templateKey !== RETIRED_NOTICE_TEMPLATE_KEY)
