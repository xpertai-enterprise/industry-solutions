import { resolveI18nText, type PluginTargetAppMetadata } from '@xpert-ai/contracts'
import { DOCUMENT_BOM_INTAKE_FEATURE, DOCUMENT_BOM_ENGINEERING_FEATURE } from './document-bom/runtime/capability-contracts'
import { DOCUMENT_BOM_BLUEPRINTS, DOCUMENT_BOM_STUDIO_PROVIDER } from './document-bom/blueprints'
import { BOM_NODE_WORKBENCH_PROVIDER } from './view/bom-node-workbench.constants'
import { bomLifecycleTemplates } from './bom-lifecycle.templates'
import {
  BOM_MATERIAL_CATALOG_FEATURE,
  BOM_MATERIAL_CATALOG_MIDDLEWARE_NAME,
  BOM_MATERIAL_CATALOG_VIEW_PROVIDER_KEY,
  BOM_MATERIAL_CATALOG_VIEW_KEY,
  BOM_LIFECYCLE_FEATURE,
  BOM_LIFECYCLE_FLOW_VIEW_KEY,
  BOM_LIFECYCLE_FLOW_VIEW_PROVIDER_KEY,
  BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY,
  BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_PROVIDER_KEY,
  BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY,
  BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_PROVIDER_KEY,
  BOM_CASE_COORDINATION_MIDDLEWARE_NAME,
  BOM_PBOM_CONFIGURATION_FEATURE,
  BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME,
  BOM_ENGINEERING_FEATURE,
  BOM_ENGINEERING_MIDDLEWARE_NAME,
  BOM_COMMERCIAL_FEATURE,
  BOM_COMMERCIAL_MIDDLEWARE_NAME,
  BOM_FULFILLMENT_FEATURE,
  BOM_FULFILLMENT_MIDDLEWARE_NAME,
  BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
  BOM_CASE_DOCUMENTS_FEATURE,
  BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
  BOM_LIFECYCLE_WORKBENCH_FEATURE,
  BOM_KNOWLEDGE_GOVERNANCE_FEATURE,
  BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME,
  BOM_ONTOLOGY_SYNC_FEATURE,
  BOM_ONTOLOGY_SYNC_MIDDLEWARE_NAME,
  BOM_SUPER_BOM_FEATURE,
  BOM_SUPER_BOM_MIDDLEWARE_NAME,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_REQUIREMENT_BASELINE_FEATURE,
  BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME,
  BOM_SALES_INQUIRY_FEATURE,
  BOM_SALES_INQUIRY_MIDDLEWARE_NAME,
  BOM_CASE_OPERATIONS_FEATURE,
  BOM_CASE_OPERATIONS_MIDDLEWARE_NAME,
  BOM_CASE_OPERATIONS_VIEW_KEY,
  BOM_CASE_OPERATIONS_VIEW_PROVIDER_KEY,
  BOM_OPERATIONS_ANALYTICS_FEATURE,
  BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME,
  BOM_OPERATIONS_DASHBOARD_VIEW_KEY,
  BOM_OPERATIONS_DASHBOARD_VIEW_PROVIDER_KEY,
  BOM_MATERIAL_PRICE_FEATURE,
  BOM_MATERIAL_PRICE_MIDDLEWARE_NAME,
  BOM_ONTOLOGY_SYNC_VIEW_KEY,
  BOM_ONTOLOGY_SYNC_VIEW_PROVIDER_KEY,
  BOM_SUPER_BOM_VIEW_KEY,
  BOM_SUPER_BOM_VIEW_PROVIDER_KEY,
  BOM_PBOM_LIBRARY_VIEW_KEY,
  BOM_PBOM_LIBRARY_VIEW_PROVIDER_KEY,
  BOM_MATERIAL_PRICE_VIEW_KEY,
  BOM_MATERIAL_PRICE_VIEW_PROVIDER_KEY,
  BOM_COMPONENT_SUBSTITUTION_POLICY_READ_FEATURE,
  BOM_COMPONENT_SUBSTITUTION_POLICY_MANAGE_FEATURE,
  BOM_COMPONENT_SUBSTITUTION_POLICY_MIDDLEWARE_NAME,
  BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_KEY,
  BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_PROVIDER_KEY,
  BOM_QUOTATION_VIEW_KEY,
  BOM_QUOTATION_VIEW_PROVIDER_KEY,
  BOM_CONTRACT_VIEW_KEY,
  BOM_PRODUCTION_VIEW_KEY,
  BOM_CONTRACT_VIEW_PROVIDER_KEY
} from './constants'

const assistantTemplateMarketplaceContents = bomLifecycleTemplates.map((template) => {
  const name = template.name ?? template.key
  const title = template.title ?? name
  return {
    type: 'assistant-template' as const,
    name: template.key,
    displayName: {
      en_US: name,
      zh_Hans: resolveI18nText(title, 'zh-Hans') ?? name
    },
    description: {
      en_US: `Initialize ${name} with its predefined Agent graph, middleware, views, and starter prompts.`,
      zh_Hans: resolveI18nText(template.description ?? title, 'zh-Hans') ?? name
    }
  }
})

export const bomLifecycleDataXpertMetadata = {
  types: ['workbench-view', 'assistant-tool', 'business-app'],
  capabilities: [
    BOM_MATERIAL_CATALOG_FEATURE,
    BOM_LIFECYCLE_FEATURE,
    BOM_LIFECYCLE_WORKBENCH_FEATURE,
    DOCUMENT_BOM_INTAKE_FEATURE,
    DOCUMENT_BOM_ENGINEERING_FEATURE,
    BOM_PBOM_CONFIGURATION_FEATURE,
    BOM_ENGINEERING_FEATURE,
    BOM_COMMERCIAL_FEATURE,
    BOM_FULFILLMENT_FEATURE,
    BOM_CASE_KNOWLEDGE_RETRIEVAL_FEATURE,
    BOM_CASE_DOCUMENTS_FEATURE,
    BOM_REQUIREMENT_BASELINE_FEATURE,
    BOM_SALES_INQUIRY_FEATURE,
    BOM_CASE_OPERATIONS_FEATURE,
    BOM_OPERATIONS_ANALYTICS_FEATURE,
    BOM_KNOWLEDGE_GOVERNANCE_FEATURE,
    BOM_ONTOLOGY_SYNC_FEATURE,
    BOM_SUPER_BOM_FEATURE,
    BOM_PBOM_LIBRARY_FEATURE,
    BOM_MATERIAL_PRICE_FEATURE,
    BOM_COMPONENT_SUBSTITUTION_POLICY_READ_FEATURE,
    BOM_COMPONENT_SUBSTITUTION_POLICY_MANAGE_FEATURE
  ],
  marketplace: {
    category: 'business-operations',
    contents: [
      { type: 'view', name: BOM_MATERIAL_CATALOG_VIEW_KEY, displayName: 'Material Catalog', description: 'Versioned authoritative materials, import validation and governed publication.' },
      ...DOCUMENT_BOM_BLUEPRINTS.filter((blueprint) => blueprint.kind !== 'sales_order').map((blueprint) => ({ type: 'view' as const, name: blueprint.viewKey, displayName: blueprint.title.en_US, description: 'Upload documents, extract per-product features, match BOMs, review changes and lock governed results.' })),
      {
        type: 'view', name: BOM_LIFECYCLE_FLOW_VIEW_KEY, displayName: 'BOM Lifecycle Flow',
        description: 'Role-based swimlane view for the governed BOM lifecycle.'
      },
      {
        type: 'view', name: BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_KEY, displayName: 'Document Center',
        description: 'Store, browse, retrieve and use customer-shared and Case-specific documents with the BOM assistant.'
      },
      {
        type: 'view', name: BOM_CONTRACT_VIEW_KEY, displayName: 'Contract Package Workbench',
        description: 'Prepare, export and confirm governed contract packages.'
      },
      {
        type: 'view', name: BOM_PRODUCTION_VIEW_KEY, displayName: 'Production Release Workbench',
        description: 'Prepare production releases and register trusted ERP or MES receipts.'
      },
      {
        type: 'view', name: BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_KEY, displayName: 'Application Management',
        description: 'Application administration for knowledge governance, document scopes and organization rule baselines.'
      },
      {
        type: 'view', name: BOM_ONTOLOGY_SYNC_VIEW_KEY, displayName: 'BOM Ontology Sync',
        description: 'Version and publish the BOM ontology definition to Data-Xpert.'
      },
      {
        type: 'view', name: BOM_SUPER_BOM_VIEW_KEY, displayName: 'Super BOM Library',
        description: 'Govern Super BOM families, versions, Features, bindings, nodes and rules.'
      },
      {
        type: 'view', name: BOM_PBOM_LIBRARY_VIEW_KEY, displayName: 'Standard PBOM Library',
        description: 'Import or synchronize immutable standard PBOM revisions used by Case matching.'
      },
      {
        type: 'view', name: BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_KEY, displayName: 'Component Substitution Policies',
        description: 'Govern immutable published rules used to resolve replacement materials.'
      },
      {
        type: 'view', name: BOM_MATERIAL_PRICE_VIEW_KEY, displayName: 'Material Price Lists',
        description: 'Govern imported, simulated and future externally synchronized material prices.'
      },
      {
        type: 'view', name: BOM_QUOTATION_VIEW_KEY, displayName: 'Quotation Workbench',
        description: 'Create governed costing and customer quotation revisions and export Excel quotations.'
      },
      {
        type: 'view', name: BOM_CASE_OPERATIONS_VIEW_KEY, displayName: 'Case Operations',
        description: 'Organization-scoped Case table, SLA, queues, alerts and operational audit.'
      },
      {
        type: 'view', name: BOM_OPERATIONS_DASHBOARD_VIEW_KEY, displayName: 'Operations Dashboard',
        description: 'Read-only balanced operations dashboard with governed Case drilldowns.'
      },
      {
        type: 'tool', name: BOM_CASE_COORDINATION_MIDDLEWARE_NAME, displayName: 'Case Coordination Tools',
        description: 'Create and inspect Cases, governed knowledge scope, master-data bindings and Case feature snapshots.'
      },
      {
        type: 'tool', name: BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME, displayName: 'PBOM Configuration Tools',
        description: 'Match governed PBOM revisions and review configuration projections.'
      },
      {
        type: 'tool', name: BOM_ENGINEERING_MIDDLEWARE_NAME, displayName: 'Technical BOM Engineering Tools',
        description: 'Create, validate and lock Technical BOM revisions and new-material requests.'
      },
      {
        type: 'tool', name: BOM_COMMERCIAL_MIDDLEWARE_NAME, displayName: 'Costing and Quotation Tools',
        description: 'Create governed costing and customer quotation revisions.'
      },
      {
        type: 'tool', name: BOM_FULFILLMENT_MIDDLEWARE_NAME, displayName: 'Contract and Fulfillment Tools',
        description: 'Prepare contract and production artifacts.'
      },
      {
        type: 'tool', name: BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME, displayName: 'Orchestrator Business Views',
        description: 'Expose commercial and fulfillment workbenches to the Orchestrator without root-Agent tools.'
      },
      {
        type: 'tool', name: BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME, displayName: 'Case Knowledge Retrieval Tools',
        description: 'Read-only, Case-scoped knowledge retrieval over governed Source documents.'
      },
      {
        type: 'tool', name: BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME, displayName: 'Requirement Baseline & Evidence Review Tools',
        description: 'Least-privilege coordinator and deep-retrieval tools for governed requirement extraction, evidence review and baseline locking.'
      },
      {
        type: 'tool', name: BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME, displayName: 'Knowledge Governance Tools',
        description: 'Maintain four managed knowledge layers, Case folders and governed document placement.'
      },
      {
        type: 'tool', name: BOM_ONTOLOGY_SYNC_MIDDLEWARE_NAME, displayName: 'BOM Ontology Sync Tools',
        description: 'Inspect and explicitly synchronize the governed BOM ontology to Data-Xpert.'
      },
      {
        type: 'tool', name: BOM_SUPER_BOM_MIDDLEWARE_NAME, displayName: 'Super BOM Tools',
        description: 'Evidence-driven JSON item tools and a bounded YAML draft adapter for Super BOM maintenance.'
      },
      {
        type: 'tool', name: BOM_PBOM_LIBRARY_MIDDLEWARE_NAME, displayName: 'PBOM Library Tools',
        description: 'Inspect, synchronize and govern immutable standard PBOM revisions.'
      },
      {
        type: 'tool', name: BOM_MATERIAL_PRICE_MIDDLEWARE_NAME, displayName: 'Material Price Tools',
        description: 'Inspect governed material prices and maintain explicitly labeled simulated tables.'
      },
      {
        type: 'tool', name: BOM_COMPONENT_SUBSTITUTION_POLICY_MIDDLEWARE_NAME, displayName: 'Component Substitution Policy Tools',
        description: 'Govern draft, preflight, immutable publication and retirement of component substitution policies.'
      },
      {
        type: 'tool', name: BOM_SALES_INQUIRY_MIDDLEWARE_NAME, displayName: 'Sales Technical Inquiry Tools',
        description: 'Capture inquiry parameters, classify products, compare PBOM references, approve agreements, and create governed handoffs.'
      },
      {
        type: 'tool', name: BOM_CASE_OPERATIONS_MIDDLEWARE_NAME, displayName: 'Case Operations Management Tools',
        description: 'Manage Case operational state, SLA, Assistant queues, alerts and audit without mutating domain artifacts.'
      },
      {
        type: 'tool', name: BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME, displayName: 'Operations Analytics Tools',
        description: 'Read-only organization-scoped operations metrics, explanations and drilldowns.'
      },
      ...assistantTemplateMarketplaceContents
    ]
  },
  runtime: {
    middlewareProviders: [
      BOM_MATERIAL_CATALOG_MIDDLEWARE_NAME,
      BOM_CASE_COORDINATION_MIDDLEWARE_NAME,
      BOM_PBOM_CONFIGURATION_MIDDLEWARE_NAME,
      BOM_ENGINEERING_MIDDLEWARE_NAME,
      BOM_COMMERCIAL_MIDDLEWARE_NAME,
      BOM_FULFILLMENT_MIDDLEWARE_NAME,
      BOM_ORCHESTRATOR_VIEW_CAPABILITIES_MIDDLEWARE_NAME,
      BOM_CASE_KNOWLEDGE_RETRIEVAL_MIDDLEWARE_NAME,
      BOM_REQUIREMENT_BASELINE_MIDDLEWARE_NAME,
      BOM_KNOWLEDGE_GOVERNANCE_MIDDLEWARE_NAME,
      BOM_ONTOLOGY_SYNC_MIDDLEWARE_NAME,
      BOM_SUPER_BOM_MIDDLEWARE_NAME,
      BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
      BOM_MATERIAL_PRICE_MIDDLEWARE_NAME,
      BOM_COMPONENT_SUBSTITUTION_POLICY_MIDDLEWARE_NAME,
      BOM_SALES_INQUIRY_MIDDLEWARE_NAME,
      BOM_CASE_OPERATIONS_MIDDLEWARE_NAME,
      BOM_OPERATIONS_ANALYTICS_MIDDLEWARE_NAME
    ],
    viewProviders: [
      BOM_MATERIAL_CATALOG_VIEW_PROVIDER_KEY,
      BOM_LIFECYCLE_FLOW_VIEW_PROVIDER_KEY,
      BOM_NODE_WORKBENCH_PROVIDER,
      BOM_LIFECYCLE_DOCUMENT_CENTER_VIEW_PROVIDER_KEY,
      DOCUMENT_BOM_STUDIO_PROVIDER,
      BOM_LIFECYCLE_APPLICATION_MANAGEMENT_VIEW_PROVIDER_KEY,
      BOM_ONTOLOGY_SYNC_VIEW_PROVIDER_KEY,
      BOM_SUPER_BOM_VIEW_PROVIDER_KEY,
      BOM_PBOM_LIBRARY_VIEW_PROVIDER_KEY,
      BOM_MATERIAL_PRICE_VIEW_PROVIDER_KEY,
      BOM_COMPONENT_SUBSTITUTION_POLICY_VIEW_PROVIDER_KEY,
      BOM_QUOTATION_VIEW_PROVIDER_KEY,
      BOM_CONTRACT_VIEW_PROVIDER_KEY,
      BOM_CASE_OPERATIONS_VIEW_PROVIDER_KEY,
      BOM_OPERATIONS_DASHBOARD_VIEW_PROVIDER_KEY
    ]
  }
} satisfies PluginTargetAppMetadata
