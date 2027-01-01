import { withExecutionOutputPolicy, DEFAULT_AGENT_OUTPUT_INSTRUCTIONS } from './assistant/execution-output-policy'
import type { XpertTemplateCatalogProvider, XpertTemplateContribution } from '@xpert-ai/plugin-sdk'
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

const packageJson = require('../../package.json') as { version: string }

export const BOM_LIFECYCLE_TEMPLATE_MANIFEST_VERSION = packageJson.version
export const BOM_LIFECYCLE_TEMPLATE_CACHE_MAX_ENTRIES = 16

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

type CachedTemplateEntry = {
  readonly list: readonly XpertTemplateContribution[]
  readonly byKey: ReadonlyMap<string, XpertTemplateContribution>
}

const templateCache = new Map<string, CachedTemplateEntry>()

function getCachedTemplateEntry(
  applicationScenario?: string,
  agentOutputInstructions = DEFAULT_AGENT_OUTPUT_INSTRUCTIONS
): CachedTemplateEntry {
  const scenario = resolveBomLifecycleApplicationScenario(applicationScenario)
  const normalizedInstructions = agentOutputInstructions?.trim() || DEFAULT_AGENT_OUTPUT_INSTRUCTIONS
  const cacheKey = JSON.stringify([scenario, normalizedInstructions])
  const cached = templateCache.get(cacheKey)
  if (cached) return cached

  const manifest = Object.freeze({
    schemaVersion: 2 as const,
    version: BOM_LIFECYCLE_TEMPLATE_MANIFEST_VERSION
  })
  const list = Object.freeze([
    buildSalesInquiryCoordinatorTemplate(scenario),
    buildInquiryEngineerTemplate(scenario),
    buildBomEngineerTemplate(scenario),
    buildCommercialEngineerTemplate(scenario),
    buildFulfillmentCoordinatorTemplate(scenario),
    buildOrchestratorTemplate(scenario),
    buildBaseDataAdministratorTemplate(scenario),
    buildCaseOperationsManagerTemplate(scenario),
    buildOperationsExecutiveAnalystTemplate(scenario)
  ].map((template) => Object.freeze({
    ...withExecutionOutputPolicy(template, normalizedInstructions),
    manifest
  })))
  const byKey = new Map<string, XpertTemplateContribution>(list.map((template) => [template.key, template]))
  const entry: CachedTemplateEntry = { list, byKey }

  if (templateCache.size >= BOM_LIFECYCLE_TEMPLATE_CACHE_MAX_ENTRIES) {
    const oldestKey = templateCache.keys().next().value
    if (oldestKey !== undefined) templateCache.delete(oldestKey)
  }
  templateCache.set(cacheKey, entry)
  return entry
}

export function buildBomLifecycleTemplates(
  applicationScenario?: string,
  agentOutputInstructions = DEFAULT_AGENT_OUTPUT_INSTRUCTIONS
): XpertTemplateContribution[] {
  return getCachedTemplateEntry(applicationScenario, agentOutputInstructions).list.map((template) => ({ ...template }))
}

export const bomLifecycleTemplates = buildBomLifecycleTemplates()

export const bomLifecycleTemplateProvider: XpertTemplateCatalogProvider = {
  kind: 'catalog',
  listTemplates(ctx) {
    const config = ctx?.config as { applicationScenario?: string; agentOutputInstructions?: string } | undefined
    return buildBomLifecycleTemplates(config?.applicationScenario, config?.agentOutputInstructions)
  },
  resolveTemplate(ctx, key) {
    const config = ctx?.config as { applicationScenario?: string; agentOutputInstructions?: string } | undefined
    const entry = getCachedTemplateEntry(config?.applicationScenario, config?.agentOutputInstructions)
    const found = entry.byKey.get(key?.trim() ?? '')
    if (!found) {
      throw new Error(`Unknown BOM lifecycle assistant template '${key}'`)
    }
    return { ...found }
  }
}
