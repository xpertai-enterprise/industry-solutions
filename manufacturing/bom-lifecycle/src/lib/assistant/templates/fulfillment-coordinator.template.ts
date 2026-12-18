import { buildFulfillmentCoordinatorRole } from '../roles'
import { createStandaloneRoleTemplate } from './role-template.factory'

export function buildFulfillmentCoordinatorTemplate(applicationScenario?: string) {
  return createStandaloneRoleTemplate(buildFulfillmentCoordinatorRole(applicationScenario), 40)
}

export const fulfillmentCoordinatorTemplate = buildFulfillmentCoordinatorTemplate()
