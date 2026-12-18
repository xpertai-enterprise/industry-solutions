import type { XpertProjectTypeRef } from '@xpert-ai/contracts'
import { BOM_LIFECYCLE_PLUGIN_NAME } from './constants'

export const BOM_CASE_PROJECT_TYPE: XpertProjectTypeRef = {
  applicationKey: `${BOM_LIFECYCLE_PLUGIN_NAME}:bom-lifecycle`,
  projectTypeKey: 'case'
}
export const BOM_CASE_PROJECT_PROVIDER = 'bom_lifecycle_case_project'
