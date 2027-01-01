import { LIFECYCLE_FLOW_ICON } from './lib/ui/module-icons'
import type { XpertPlugin } from '@xpert-ai/plugin-sdk'
import {
  bomLifecycleConfigFormSchema,
  bomLifecycleConfigSchema,
  type BomLifecyclePluginConfigInput
} from './lib/bom-lifecycle.config'
import { BomLifecycleModule } from './lib/bom-lifecycle.module'
import { bomLifecycleTemplateProvider } from './lib/bom-lifecycle.templates'
import { DEFAULT_BOM_LIFECYCLE_APPLICATION_SCENARIO } from './lib/assistant/application-scenario'
import { BOM_LIFECYCLE_FEATURE, BOM_LIFECYCLE_PLUGIN_NAME } from './lib/constants'
import { bomLifecycleDataXpertMetadata } from './lib/bom-lifecycle.data-xpert'
import { BOM_LIFECYCLE_PLUGIN_CONTEXT } from './lib/tokens'
import { bomLifecycleApp } from './lib/bom-lifecycle.app'
import { bomLifecyclePermissions } from './lib/permissions'

// src/index.ts and dist/index.js both resolve the package manifest one directory up.
const packageJson = require('../package.json') as {
  version: XpertPlugin['meta']['version']
  xpert: { plugin: Pick<XpertPlugin['meta'], 'level' | 'artifactNamespace'> }
}

const configSchema = bomLifecycleConfigSchema

const plugin: XpertPlugin<BomLifecyclePluginConfigInput> = {
  meta: {
    name: BOM_LIFECYCLE_PLUGIN_NAME,
    version: packageJson.version,
    artifactNamespace: packageJson.xpert.plugin.artifactNamespace,
    level: packageJson.xpert.plugin.level,
    dependencies: [{ pluginName: '@xpert-ai/plugin-loop-guard' }],
    targetApps: ['xpert', 'data-xpert'],
    targetAppMeta: {
      xpert: {
        types: ['business-app', 'workbench-view', 'assistant-template', 'assistant-tool'],
        capabilities: bomLifecycleDataXpertMetadata.capabilities,
        runtime: bomLifecycleDataXpertMetadata.runtime,
        marketplace: {
          category: 'business-operations',
          contents: [bomLifecycleApp]
        }
      },
      'data-xpert': bomLifecycleDataXpertMetadata
    },
    category: 'middleware',
    icon: LIFECYCLE_FLOW_ICON,
    displayName: { en_US: 'BOM Lifecycle Domain', zh_Hans: 'BOM 全生命周期领域模块' },
    description: {
      en_US: 'Independent DDD module for inquiry, requirement baseline, Technical BOM, material, pricing, contract and production.',
      zh_Hans: '独立实现技术征询、需求基线、技术BOM、新物料、报价、合同与报产的领域驱动模块。'
    },
    keywords: ['bom', 'ddd', 'lifecycle', 'manufacturing', 'agent-tools'],
    author: 'XpertAI Team'
  },
  permissions: bomLifecyclePermissions,
  config: {
    schema: configSchema,
    formSchema: bomLifecycleConfigFormSchema,
    defaults: {
      applicationScenario: DEFAULT_BOM_LIFECYCLE_APPLICATION_SCENARIO,
      ontologySystemEnabled: false,
      dataXpertTimeoutMs: 15000,
      pbomSyncTimeoutMs: 30000,
      materialMasterTimeoutMs: 30000,
      quotationSystemTimeoutMs: 30000
    }
  },
  templates: bomLifecycleTemplateProvider,
  register(ctx) {
    ctx.logger.log('register independent bom-lifecycle domain plugin')
    return {
      module: BomLifecycleModule,
      global: true,
      providers: [{ provide: BOM_LIFECYCLE_PLUGIN_CONTEXT, useValue: ctx }]
    }
  }
}

export default plugin

export * from './lib/bom-lifecycle.module'
export * from './lib/bom-lifecycle.templates'
export * from './lib/bom-lifecycle.config'
export * from './lib/bom-lifecycle.app'
export * from './lib/bom-lifecycle.data-xpert'
export * from './lib/permissions'
export * from './lib/app-roles'
export * from './lib/project-type'
export * from './lib/sop-pipeline'
export * from './lib/platform-governance'
export { BOM_PUBLIC_TOOL_PRESENTATION_CATALOG, type BomPublicToolPresentationSummary } from './lib/agent/core/tool-display-metadata'
export { assertLiveAppRole, withAppRoleGuard } from './lib/agent/core/app-role-guard'
export { AGENT_TOOL_DISPLAY_FIELD_SYMBOL, markDisplayFields } from './lib/agent/core/define-agent-tool'
export * from './lib/assistant/application-scenario'
export * from './lib/constants'
export * from './lib/domain/errors'
export * from './lib/domain/lifecycle-case.aggregate'
export * from './lib/domain/policies'
export * from './lib/domain/ports'
export * from './lib/domain/quotation.aggregate'
export * from './lib/domain/requirement-baseline.aggregate'
export * from './lib/domain/technical-bom.aggregate'
export * from './lib/domain/types'
export * from './lib/application/core/commands'
export * from './lib/application/nodes/quotation/commercial-lifecycle.service'
export * from './lib/application/nodes/quotation/material-price.service'
export * from './lib/application/nodes/quotation/quotation-excel.service'
export * from './lib/application/nodes/technical-bom/engineering-lifecycle.service'
export * from './lib/application/nodes/contract-production-technical-notice/fulfillment-lifecycle.service'
export * from './lib/application/nodes/requirement-baseline/inquiry-lifecycle.service'
export * from './lib/application/core/lifecycle-query.service'
export * from './lib/application/nodes/requirement-baseline/requirement-extraction.service'
export * from './lib/application/capabilities/master-data/bom-ontology-sync.service'
export * from './lib/application/capabilities/master-data/super-bom.service'
export * from './lib/application/capabilities/master-data/pbom-library.service'
export * from './lib/application/nodes/pbom-selection/pbom-selection.service'
export * from './lib/application/nodes/pbom-selection/pbom-recall.service'
export * from './lib/domain/pbom-matching'
export * from './lib/domain/pbom-recall'
export * from './lib/domain/requirement-extraction'
export * from './lib/evolution'
export * from './lib/operations/domain/operations.types'
export * from './lib/operations/domain/work-calendar'
export * from './lib/operations/infrastructure/operations.entities'
