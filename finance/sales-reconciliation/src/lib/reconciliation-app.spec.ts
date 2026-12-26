jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}` }))
import { salesReconciliationAppConfig as app } from './reconciliation-app'
import { salesReconciliationTemplates } from './reconciliation.templates'
import { salesReconciliationAppRoles } from './reconciliation-roles'
import { SALES_RECONCILIATION_VIEW_KEY } from './constants'

describe('Sales Reconciliation app initialization contract', () => {
  it('links exactly one same-plugin Assistant template available in Xpert', () => {
    const matching = salesReconciliationTemplates.filter(template => template.key === app.assistantTemplateKey)
    expect(matching).toHaveLength(1)
    expect(matching[0].targetApps).toContain('xpert')
    expect(matching[0].targetAppMeta?.['xpert']?.requiredPlugins).toEqual(['@xpert-ai/plugin-sales-reconciliation'])
  })

  it('provisions only a dedicated organization workspace and an Assistant for workbook workflows', () => {
    expect(app.scope).toBe('organization')
    expect(app.workspace).toMatchObject({ mode: 'dedicated', sharing: 'private' })
    expect(app.knowledgebases).toEqual([])
    expect(app.modelRequirements).toEqual({ primary: true, embedding: false, vision: false })
    expect(app.entry).toEqual({ type: 'assistant-chat' })
    expect(app).not.toHaveProperty('workspaceId')
    expect(app).not.toHaveProperty('tenantId')
    expect(app).not.toHaveProperty('organizationId')
  })

  it('provides localized details for the host no-screenshot fallback and setup flow', () => {
    const { presentation: p } = app
    const copy = [app.workspace.name, app.workspace.description, p.tagline, p.longDescription, p.dataScope,
      p.initializationSummary, ...p.initializationSteps, ...p.useCases,
      ...p.features.flatMap(feature => [feature.title, feature.description])]
    for (const value of copy) {
      expect(value.en_US.trim().length).toBeGreaterThan(0)
      expect(value.zh_Hans.trim().length).toBeGreaterThan(0)
    }
    expect(new Set(p.features.map(feature => feature.key)).size).toBe(p.features.length)
  })

  it('declares one managed operator role with call-shaped tool grants', () => {
    expect(salesReconciliationAppRoles).toHaveLength(1)
    expect(salesReconciliationAppRoles[0]).toMatchObject({
      key: 'operator',
      requiredFeatures: ['sales_reconciliation_workbench', 'sales_reconciliation_automation']
    })
    expect(salesReconciliationAppRoles[0].access.tools.every((tool) => tool.operations.length === 1 && tool.operations[0] === 'call')).toBe(true)
    expect(salesReconciliationAppRoles[0].access.views[0].pages[0].pageKey).toBe(SALES_RECONCILIATION_VIEW_KEY)
  })
})
