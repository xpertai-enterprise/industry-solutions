import { buildCommercialEngineerRole } from '../roles'
import { createStandaloneRoleTemplate } from './role-template.factory'

export function buildCommercialEngineerTemplate(applicationScenario?: string) {
  return createStandaloneRoleTemplate(buildCommercialEngineerRole(applicationScenario), 30)
}

export const commercialEngineerTemplate = buildCommercialEngineerTemplate()
