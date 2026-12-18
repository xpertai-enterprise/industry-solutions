import { buildSalesInquiryCoordinatorRole } from '../roles'
import { createStandaloneRoleTemplate } from './role-template.factory'

export function buildSalesInquiryCoordinatorTemplate(applicationScenario?: string) {
  return createStandaloneRoleTemplate(buildSalesInquiryCoordinatorRole(applicationScenario), 5)
}

export const salesInquiryCoordinatorTemplate = buildSalesInquiryCoordinatorTemplate()
