import { MonthCloseContribution } from './configuration.js'
import { CloseProject } from './project.js'
import { MonthCloseService } from './service.js'
import { CloseDecisions } from './decisions.js'
import { adapters } from './adapters.js'
export { MonthCloseService, monthCloseToolName } from './service.js'
export { monthCloseTool } from './tools.js'

export const monthCloseProviders: import('@nestjs/common').Provider[] = [
  MonthCloseContribution,
  CloseProject,
  MonthCloseService,
  CloseDecisions,
  ...adapters
]
