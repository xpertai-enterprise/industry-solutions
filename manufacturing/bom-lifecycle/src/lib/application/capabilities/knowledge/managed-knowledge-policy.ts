import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'
import {
  BOM_CASE_COORDINATION_MIDDLEWARE_NAME,
  BOM_COMMERCIAL_MIDDLEWARE_NAME,
  BOM_FULFILLMENT_MIDDLEWARE_NAME,
  BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME,
  BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME,
  BOM_SUPER_BOM_MIDDLEWARE_NAME,
  BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_MATERIAL_PRICE_MIDDLEWARE_NAME,
  BOM_COMPONENT_SUBSTITUTION_POLICY_MIDDLEWARE_NAME
} from '../../../constants'
import { DOCUMENT_INTAKE_MIDDLEWARE, DOCUMENT_ENGINEERING_MIDDLEWARE } from '../../../document-bom/runtime/capability-contracts'

export const FOUR_LAYER_NAMESPACE = 'bom_lifecycle_four_layer'
export const managedKnowledgeLayerMarker = /\[xpert-managed:bom_lifecycle_four_layer;workspace:[^;\]\r\n]+;key:(?:source|requirement|domain|experience)\]/

// Each listed provider installs the raw-tool guard even when its business tools are unavailable.
const guardedProviders = new Set([
  DOCUMENT_INTAKE_MIDDLEWARE, DOCUMENT_ENGINEERING_MIDDLEWARE,
  BOM_CASE_COORDINATION_MIDDLEWARE_NAME, BOM_COMMERCIAL_MIDDLEWARE_NAME,
  BOM_FULFILLMENT_MIDDLEWARE_NAME, BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME,
  BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME, BOM_SUPER_BOM_MIDDLEWARE_NAME,
  BOM_PBOM_LIBRARY_MIDDLEWARE_NAME, BOM_MATERIAL_PRICE_MIDDLEWARE_NAME,
  BOM_COMPONENT_SUBSTITUTION_POLICY_MIDDLEWARE_NAME
])

export function hasManagedKnowledgeGuard(providers: readonly string[] | undefined) {
  return providers?.some(provider => guardedProviders.has(provider)) === true
}

/** Only server-resolved host state is proof; view parameters and enabled features are not. */
export function knowledgeGuardProvidersFromView(context: XpertResolvedViewHostContext): string[] {
  const agent = context.hostState?.['agent']
  if (!agent || typeof agent !== 'object' || !('middlewareProviders' in agent)) return []
  const providers = agent.middlewareProviders
  return Array.isArray(providers) ? providers.filter((provider): provider is string => typeof provider === 'string') : []
}
