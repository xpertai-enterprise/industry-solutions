import { financeApp } from './lib/finance-app.js'
import { createRequire } from 'node:module'
import type { XpertPlugin } from '@xpert-ai/plugin-sdk'
import { z } from 'zod'
import { allRoleKeys, bindings, roleKeys, roleTitle } from './lib/capabilities.js'
import { roles } from './lib/roles.js'
import { FOLLOW_UP_SCOPE } from './lib/follow-up/wake.js'
import { FinanceModule } from './lib/provider.js'
import { financeTemplates, templateCapabilities } from './lib/template.js'
import { DESCRIPTION, ICON, PLUGIN, PROVIDER, TITLE, VIEW } from './lib/workbench.js'

export * from './lib/erp-adapter.js'
export * from './lib/erp-registry.js'
export * from './lib/erp-tools.js'
export * from './lib/erp-controlled-post.js'
export * from './lib/sop-handoff-provider.js'

const pkg = z
  .object({ name: z.literal(PLUGIN), version: z.string().min(1) })
  .parse(createRequire(import.meta.url)('../package.json'))
const schema = z.object({}).strict()

const plugin: XpertPlugin<z.infer<typeof schema>> = {
  meta: {
    ...pkg,
    displayName: TITLE,
    description: DESCRIPTION,
    level: 'tenant',
    artifactNamespace: PROVIDER,
    author: 'XpertAI',
    category: 'middleware',
    icon: ICON,
    targetApps: ['xpert'],
    targetAppMeta: {
      xpert: {
        types: ['business-app', 'workbench-view', 'assistant-template', 'assistant-tool'],
        capabilities: templateCapabilities,
        marketplace: {
          category: 'finance',
          contents: [
            financeApp,
            { type: 'view', name: VIEW, displayName: TITLE, description: DESCRIPTION },
            ...financeTemplates.map((template) => ({
              type: 'assistant-template' as const,
              name: template.key,
              displayName: template.title,
              description: template.description
            })),
            ...allRoleKeys.map((role) => ({
              type: 'middleware',
              name: bindings[role].provider,
              displayName: roleTitle(role),
              description: roles[role].responsibility
            }))
          ]
        },
        runtime: {
          middlewareProviders: allRoleKeys.map((role) => bindings[role].provider),
          viewProviders: [PROVIDER]
        }
      }
    }
  },
  config: { schema },
  templates: financeTemplates,
  register(ctx) {
    return { module: FinanceModule, providers: [{ provide: FOLLOW_UP_SCOPE, useValue: ctx?.scopeKey ?? null }] }
  }
}

export default plugin
