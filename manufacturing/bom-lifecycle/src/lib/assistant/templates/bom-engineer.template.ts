import { buildBomEngineerRole } from '../roles'
import { createStandaloneRoleTemplate } from './role-template.factory'

export function buildBomEngineerTemplate(applicationScenario?: string) {
  return createStandaloneRoleTemplate(buildBomEngineerRole(applicationScenario), 20)
}

export const bomEngineerTemplate = buildBomEngineerTemplate()
