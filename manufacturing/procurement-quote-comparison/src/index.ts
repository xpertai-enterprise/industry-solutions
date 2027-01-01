import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import type { XpertPlugin } from '@xpert-ai/plugin-sdk'
import { ProcurementQuoteComparisonPlugin } from './lib/procurement-quote-comparison.plugin.js'
import {
  PROCUREMENT_ICON,
  PROCUREMENT_QUOTE_COMPARISON_FEATURE,
  PROCUREMENT_QUOTE_COMPARISON_MIDDLEWARE_NAME,
  PROCUREMENT_QUOTE_COMPARISON_PROVIDER_KEY,
  PROCUREMENT_QUOTE_COMPARISON_TEMPLATE_PROVIDER_KEY,
  PROCUREMENT_QUOTE_COMPARISON_VIEW_KEY
} from './lib/constants.js'
import { procurementQuoteComparisonTemplates } from './lib/procurement-quote-comparison.templates.js'
import { PROCUREMENT_PIPELINE_SOP_KEY, PROCUREMENT_PIPELINE_TEMPLATE_REF } from './lib/procurement-pipeline.js'
export * from './lib/purchase-supplier-award.js'
export * from './lib/purchase-order.js'
export * from './lib/purchase-handoff.js'
export * from './lib/purchase-receipt-handoff.js'
export * from './lib/purchase-invoice-handoff.js'

const moduleDir = dirname(fileURLToPath(import.meta.url))

const packageJson = JSON.parse(readFileSync(join(moduleDir, '../package.json'), 'utf8')) as {
  name: string
  version: string
  xpert: { plugin: { level: 'system'; artifactNamespace: string } }
}

const ConfigSchema = z.object({})

const procurementApplication = {
  type: 'app' as const,
  name: 'procurement-quote-comparison',
  displayName: 'Procurement Quote Comparison',
  description:
    'Create procurement comparison cases, parse requirement and supplier quote documents, and review AI comparison recommendations.',
  icon: {
    type: 'svg' as const,
    value: PROCUREMENT_ICON,
    color: '#0f766e'
  },
  operations: [
    {
      name: 'create-procurement-cases',
      displayName: 'Create procurement cases',
      description: 'Create procurement cases from requirement documents and uploaded quote files.',
      access: 'write' as const
    },
    {
      name: 'parse-procurement-documents',
      displayName: 'Parse procurement documents',
      description: 'Use assistant tools to save structured requirement and supplier quote results.',
      access: 'write' as const
    },
    {
      name: 'review-procurement-recommendations',
      displayName: 'Review procurement recommendations',
      description: 'Review item matches, risks, and AI-generated supplier recommendations.',
      access: 'read' as const
    }
  ],
  projectTypes: [
    {
      key: 'quote-comparison',
      title: { zh_Hans: '采购比价项目', en_US: 'Procurement quote comparison' },
      icon: { type: 'svg' as const, value: PROCUREMENT_ICON, color: '#0f766e' },
      binding: { kind: 'project' as const }
    }
  ],
  projectPipelines: {
    scenarios: [
      {
        sopKey: PROCUREMENT_PIPELINE_SOP_KEY,
        title: { zh_Hans: '采购比价到财务预览', en_US: 'Procurement quote comparison to Finance preview' },
        targets: [
          {
            contributionKey: 'procurement',
            templateRef: PROCUREMENT_PIPELINE_TEMPLATE_REF
          }
        ]
      }
    ],
    entrypoints: [
      {
        assistant: { primary: true as const },
        projectTypeKey: 'quote-comparison',
        sopKeys: [PROCUREMENT_PIPELINE_SOP_KEY]
      }
    ]
  },
  // The host needs an explicit App initialization contract before it can
  // expose this contribution in the organization catalog. The domain plugin
  // still owns the template and runtime providers, while Xpert owns the
  // workspace, model selection, and installation lifecycle.
  appConfig: {
    scope: 'organization' as const,
    assistantTemplateKey: 'procurement-quote-comparison-assistant',
    workspace: {
      mode: 'dedicated' as const,
      name: { zh_Hans: '采购比价工作区', en_US: 'Procurement Quote Comparison Workspace' },
      description: {
        zh_Hans: '用于采购需求、供应商报价、风险复核和财务交接的业务工作区。',
        en_US: 'Business workspace for procurement requirements, supplier quotes, risk review, and Finance handoff.'
      },
      sharing: 'organization' as const
    },
    modelRequirements: { primary: true }
  }
}

const plugin: XpertPlugin<z.infer<typeof ConfigSchema>> = {
  meta: {
    name: packageJson.name,
    version: packageJson.version,
    level: packageJson.xpert.plugin.level,
    artifactNamespace: packageJson.xpert.plugin.artifactNamespace,
    targetApps: ['xpert', 'data-xpert'],
    targetAppMeta: {
      xpert: {
        types: ['workbench-view', 'business-app'],
        capabilities: [PROCUREMENT_QUOTE_COMPARISON_FEATURE, 'procurement-quote-comparison-workbench'],
        marketplace: {
          contents: [procurementApplication]
        }
      },
      'data-xpert': {
        types: ['workbench-view', 'assistant-tool', 'business-app'],
        capabilities: [
          PROCUREMENT_QUOTE_COMPARISON_FEATURE,
          'procurement-quote-comparison-workbench',
          'procurement-document-parsing',
          'procurement-quote-comparison-assistant-template'
        ],
        marketplace: {
          contents: [
            procurementApplication,
            {
              type: 'view',
              name: PROCUREMENT_QUOTE_COMPARISON_VIEW_KEY,
              displayName: 'Procurement Quote Comparison Workbench',
              description: 'Workbench view for procurement cases, supplier quotes, risks, and recommendations.'
            },
            {
              type: 'tool',
              name: PROCUREMENT_QUOTE_COMPARISON_MIDDLEWARE_NAME,
              displayName: 'Procurement Quote Comparison Tools',
              description:
                'Assistant middleware tools for saving requirement parsing, supplier quotes, item matches, risks, and recommendations.'
            },
            {
              type: 'assistant-template',
              name: 'procurement-quote-comparison-assistant',
              displayName: 'Procurement Quote Comparison Assistant Template',
              description:
                'Prebuilt assistant workflow template for procurement requirement parsing, supplier quote comparison, risk review, and recommendation reporting.'
            }
          ]
        },
        runtime: {
          middlewareProviders: [PROCUREMENT_QUOTE_COMPARISON_MIDDLEWARE_NAME],
          viewProviders: [PROCUREMENT_QUOTE_COMPARISON_PROVIDER_KEY],
          templateProviders: [PROCUREMENT_QUOTE_COMPARISON_TEMPLATE_PROVIDER_KEY]
        }
      }
    },
    category: 'middleware',
    icon: {
      type: 'svg',
      value: PROCUREMENT_ICON,
      color: '#0f766e'
    },
    displayName: 'Procurement Quote Comparison',
    description:
      'Create procurement comparison cases, parse requirements and supplier quotes with an Xpert, and expose an Assistant Workbench view.',
    keywords: ['procurement', 'quote-comparison', 'middleware', 'view-extension', 'remote-component', 'assistant-template'],
    author: 'XpertAI Team'
  },
  config: {
    schema: ConfigSchema
  },
  templates: procurementQuoteComparisonTemplates,
  register(ctx) {
    ctx.logger.log('register procurement quote comparison plugin')
    return { module: ProcurementQuoteComparisonPlugin, global: true }
  },
  async onStart(ctx) {
    ctx.logger.log('procurement quote comparison plugin started')
  },
  async onStop(ctx) {
    ctx.logger.log('procurement quote comparison plugin stopped')
  }
}

export default plugin
export * from './lib/constants.js'
export * from './lib/types.js'
export * from './lib/entities/index.js'
export * from './lib/procurement-quote-comparison.plugin.js'
export * from './lib/procurement-quote-comparison.service.js'
export * from './lib/procurement-quote-comparison.middleware.js'
export * from './lib/procurement-quote-comparison-view.provider.js'
export * from './lib/procurement-quote-comparison.templates.js'
export * from './lib/erp-adapter.js'
export * from './lib/erp-projection.js'
export * from './lib/erp-tools.js'
export * from './lib/erp-registry.js'
export * from './lib/procurement-erp-runtime.service.js'
export * from './lib/procurement-pipeline.js'
export * from './lib/procurement-pipeline-launch.service.js'
export * from './lib/sop-handoff-provider.js'
export * from './lib/purchase-request.js'
export * from './lib/purchase-rfq.js'
export * from './lib/procurement-evidence-index.js'
export * from './lib/purchase-quote-comparison.js'
