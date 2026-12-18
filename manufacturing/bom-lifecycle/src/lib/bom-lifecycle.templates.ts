import { withExecutionOutputPolicy, DEFAULT_AGENT_OUTPUT_INSTRUCTIONS } from './assistant/execution-output-policy'
import type { XpertTemplateContribution, XpertTemplateProvider } from '@xpert-ai/plugin-sdk'
import { BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS } from './assistant/assistant-role.constants'
import { resolveBomLifecycleApplicationScenario } from './assistant/application-scenario'
import {
  buildBaseDataAdministratorTemplate,
  buildBomEngineerTemplate,
  BOM_BASE_DATA_ADMINISTRATOR_TEMPLATE_KEY,
  buildCommercialEngineerTemplate,
  buildFulfillmentCoordinatorTemplate,
  buildInquiryEngineerTemplate,
  buildOrchestratorTemplate,
  buildSalesInquiryCoordinatorTemplate,
  buildCaseOperationsManagerTemplate,
  buildOperationsExecutiveAnalystTemplate
} from './assistant/templates'

export { BOM_BASE_DATA_ADMINISTRATOR_TEMPLATE_KEY }

export const BOM_LIFECYCLE_TEMPLATE_KEYS = [
  BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.salesInquiry,
  BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.inquiry,
  BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.bom,
  BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.commercial,
  BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.fulfillment,
  BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.orchestrator,
  BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.baseDataAdministrator,
  BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.caseOperationsManager,
  BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.operationsExecutiveAnalyst
] as const

export function buildBomLifecycleTemplates(applicationScenario?: string, agentOutputInstructions = DEFAULT_AGENT_OUTPUT_INSTRUCTIONS): XpertTemplateContribution[] {
  const scenario = resolveBomLifecycleApplicationScenario(applicationScenario)
  return [
    buildSalesInquiryCoordinatorTemplate(scenario),
    buildInquiryEngineerTemplate(scenario),
    buildBomEngineerTemplate(scenario),
    buildCommercialEngineerTemplate(scenario),
    buildFulfillmentCoordinatorTemplate(scenario),
    buildOrchestratorTemplate(scenario),
    buildBaseDataAdministratorTemplate(scenario),
    buildCaseOperationsManagerTemplate(scenario),
    buildOperationsExecutiveAnalystTemplate(scenario)
  ].map(template => withExecutionOutputPolicy(template, agentOutputInstructions))
}

export const bomLifecycleTemplates = buildBomLifecycleTemplates()

export const bomLifecycleTemplateProvider: XpertTemplateProvider = {
  listTemplates(ctx) {
    const applicationScenario = (ctx.config as { applicationScenario?: string } | undefined)?.applicationScenario
    const instructions = (ctx.config as { agentOutputInstructions?: string } | undefined)?.agentOutputInstructions
    return buildBomLifecycleTemplates(applicationScenario, instructions)
  }
}
