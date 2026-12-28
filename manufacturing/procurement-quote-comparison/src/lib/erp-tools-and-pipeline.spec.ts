import { describe, expect, it } from 'vitest'
import {
  checkProjectPipelineConfiguration,
  projectPipelineContributionSchema,
  projectPipelineEvidenceRefSchema,
  type ProjectPipelineOperationContext
} from '@xpert-ai/contracts'
import { describeXpertToolProvider } from '@xpert-ai/plugin-sdk'
import plugin from '../index.js'
import { PROCUREMENT_PIPELINE_TEMPLATE_REF, ProcurementPipelineApprovalPolicy, ProcurementPipelineContribution, configuration, descriptors, procurementScope } from './procurement-pipeline.js'
import { ProcurementErpTools } from './erp-tools.js'

describe('Procurement ERP native tools and Project Pipeline', () => {
  it('normalizes a Project Pipeline context to the domain null workspace', () => {
    expect(
      procurementScope({
        projectId: 'project-001',
        actor: { tenantId: 'tenant-001', organizationId: 'organization-001', userId: 'user-001' }
      })
    ).toEqual({
      tenantId: 'tenant-001',
      organizationId: 'organization-001',
      workspaceId: null,
      projectId: 'project-001',
      userId: 'user-001'
    })
  })

  it('registers two safe read-only tools', () => {
    const descriptor = describeXpertToolProvider(new ProcurementErpTools(undefined as never))

    expect(descriptor.options).toMatchObject({
      provider: 'procurement_erp_tools',
      componentKey: 'procurement-erp-tools'
    })
    expect(descriptor.tools.map(({ options }) => options.name)).toEqual([
      'procurement_erp_read_projection',
      'procurement_erp_prepare_finance_handoff'
    ])
    for (const { options } of descriptor.tools) {
      expect(options.middleware).toBe(false)
      expect(options.mcp).toMatchObject({
        behavior: { risk: 'read', sideEffect: 'none', idempotency: 'safe' },
        requiredContext: ['tenant', 'organization', 'principal', 'execution'],
        visibility: ['model', 'app']
      })
    }
  })

  it('declares a platform-managed pipeline with a read-only review operation', () => {
    const contribution = projectPipelineContributionSchema.parse(new ProcurementPipelineContribution())
    expect(configuration().template.projectTypes).toEqual([
      {
        applicationKey: '@xpert-ai/plugin-procurement-quote-comparison:procurement-quote-comparison',
        projectTypeKey: 'quote-comparison'
      }
    ])
    const result = checkProjectPipelineConfiguration(configuration(), [
      ...contribution.descriptors,
      { kind: 'schema', ref: 'platform.human-decision@1' },
      { kind: 'schema', ref: 'platform.policy-decision@1' },
      { kind: 'completion', ref: 'platform.output-validated@1' }
    ])

    expect(result).toMatchObject({ valid: true, issues: [] })
    expect(contribution.forms).toEqual([
      expect.objectContaining({
        templateRef: PROCUREMENT_PIPELINE_TEMPLATE_REF,
        assistantSlots: [],
        parameters: []
      })
    ])
    expect(configuration().template.executionAuthority).toBe('platform')
    expect(configuration().binding.templateRef).toBe(PROCUREMENT_PIPELINE_TEMPLATE_REF)
    expect(descriptors.find((item) => item.kind === 'operation')).toMatchObject({
      effects: 'read_only',
      idempotency: 'keyed_receipt',
      retry: 'after_confirmed_failure'
    })
  })

  it('publishes the Project Pipeline app to Xpert and preserves the data-xpert target', () => {
    expect(plugin.meta.targetApps).toEqual(['xpert', 'data-xpert'])
    const xpertContents = plugin.meta.targetAppMeta?.xpert?.marketplace?.contents ?? []
    const application = xpertContents.find((item) => item.type === 'app' && item.name === 'procurement-quote-comparison')

    expect(application).toMatchObject({
      type: 'app',
      projectTypes: [{ key: 'quote-comparison', binding: { kind: 'project' } }],
      projectPipelines: {
        scenarios: [{ sopKey: 'procurement.quote_to_ledger@1' }],
        entrypoints: [{ projectTypeKey: 'quote-comparison' }]
      }
    })
    expect(plugin.meta.targetAppMeta?.['data-xpert']?.marketplace?.contents).toContain(application)
  })

  it('requires proposal evidence before allowing a human decision', async () => {
    const evidence = projectPipelineEvidenceRefSchema.parse({
      resolverRef: 'procurement.comparison_evidence@1',
      objectKey: 'case-001~3~ledger-001~4',
      version: 'review-001',
      digest: 'a'.repeat(64),
      schemaRef: 'procurement.comparison_projection@1',
      producerOperationId: '00000000-0000-4000-8000-000000000001'
    })
    const policy = new ProcurementPipelineApprovalPolicy()
    const context = {
      inputs: { proposal: { kind: 'evidence', value: evidence } }
    } as unknown as ProjectPipelineOperationContext

    await expect(
      policy.authorizeDecision(context, {
        candidateSelectionKey: 'procurement-buyer',
        outcome: 'approve',
        evidence: []
      })
    ).resolves.toBe(false)
    await expect(
      policy.authorizeDecision(context, {
        candidateSelectionKey: 'procurement-buyer',
        outcome: 'approve',
        evidence: [evidence]
      })
    ).resolves.toBe(false)
    await expect(
      policy.authorizeDecision(context, {
        approval: { projectRoles: ['owner'] },
        candidateSelectionKey: 'procurement-buyer',
        outcome: 'approve',
        evidence: [evidence]
      })
    ).resolves.toBe(true)
  })
})
