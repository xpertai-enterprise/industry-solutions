import { buildInquiryEngineerRole } from '../roles'
import { createStandaloneRoleTemplate } from './role-template.factory'

export function buildInquiryEngineerTemplate(applicationScenario?: string) {
  return createStandaloneRoleTemplate(buildInquiryEngineerRole(applicationScenario), 10)
}

export const inquiryEngineerTemplate = buildInquiryEngineerTemplate()
