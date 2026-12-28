import { describe, expect, it, vi } from 'vitest'
import {
  checkProjectPipelineConfiguration,
  projectPipelineContributionSchema,
  projectPipelineEvidenceRefSchema,
  type ProjectPipelineOperationContext
} from '@xpert-ai/contracts'
import { describeXpertToolProvider } from '@xpert-ai/plugin-sdk'
import plugin from '../index.js'
import {
  PROCUREMENT_PIPELINE_FINANCE_HANDOFF_OPERATION_REF,
  PROCUREMENT_PIPELINE_PLATFORM_HANDOFF_OPERATION,
  PROCUREMENT_PIPELINE_TEMPLATE_REF,
  ProcurementPipelineApprovalPolicy,
  ProcurementPipelineContribution,
  ProcurementPipelineFinanceHandoffOperation,
  configuration,
  descriptors,
  procurementScope
} from './procurement-pipeline.js'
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
        parameters: expect.arrayContaining([
          expect.objectContaining({ key: 'periodId', type: 'text' }),
          expect.objectContaining({ key: 'ledgerId', type: 'text' }),
          expect.objectContaining({ key: 'ledgerRevision', type: 'number' })
        ])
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

  it('builds a Finance handoff envelope and delegates to the platform operation', async () => {
    const operation = {
      execute: vi.fn().mockResolvedValue({ status: 'succeeded', receiptKey: 'receipt-1', outputs: {} }),
      inspect: vi.fn()
    }
    const registry = { resolve: vi.fn().mockReturnValue(operation) }
    const service = {
      getWorkbenchData: vi.fn().mockResolvedValue({
        item: {
          case: {
            id: 'case-001',
            tenantId: 'tenant-001',
            organizationId: 'organization-001',
            workspaceId: null,
            projectId: 'project-001',
            purchaseNo: 'PO-001',
            status: 'completed'
          },
          supplierQuotes: [],
          recommendation: {
            id: 'recommendation-001',
            tenantId: 'tenant-001',
            organizationId: 'organization-001',
            workspaceId: null,
            projectId: 'project-001'
          },
          documents: []
        }
      })
    }
    const handoff = new ProcurementPipelineFinanceHandoffOperation(service as never, registry as never)
    const proposal = projectPipelineEvidenceRefSchema.parse({
      resolverRef: 'procurement.comparison_evidence@1',
      objectKey: 'case-001~3~ledger-001~4',
      version: 'review-001',
      digest: 'a'.repeat(64),
      schemaRef: 'procurement.comparison_projection@1',
      producerOperationId: '00000000-0000-4000-8000-000000000001'
    })
    const approval = projectPipelineEvidenceRefSchema.parse({
      resolverRef: 'platform.pipeline-decision@1',
      objectKey: '00000000-0000-4000-8000-000000000002',
      version: '1',
      digest: 'b'.repeat(64),
      schemaRef: 'platform.human-decision@1',
      producerOperationId: '00000000-0000-4000-8000-000000000003'
    })
    const context = {
      projectId: 'project-001',
      actor: { tenantId: 'tenant-001', organizationId: 'organization-001', userId: '00000000-0000-4000-8000-000000000004' },
      work: {
        instanceId: '00000000-0000-4000-8000-000000000005',
        runId: '00000000-0000-4000-8000-000000000006',
        roundId: '00000000-0000-4000-8000-000000000007',
        nodeInstanceId: '00000000-0000-4000-8000-000000000008',
        operationId: '00000000-0000-4000-8000-000000000009',
        inputDigest: 'c'.repeat(64),
        generation: 1
      },
      idempotencyKey: '00000000-0000-4000-8000-000000000009',
      inputs: { proposal: { kind: 'evidence', value: proposal }, approval: { kind: 'evidence', value: approval } },
      context: {},
      parameters: { periodId: '2026-10' },
      subjects: [
        {
          resolverRef: 'procurement.comparison_case@1',
          objectKey: 'case-001~3~ledger-001~4',
          version: '3',
          digest: 'd'.repeat(64)
        }
      ]
    } as ProjectPipelineOperationContext

    await handoff.execute(context)

    expect(registry.resolve).toHaveBeenCalledWith('operation', PROCUREMENT_PIPELINE_PLATFORM_HANDOFF_OPERATION, context.actor)
    expect(operation.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        parameters: expect.objectContaining({ periodId: '2026-10', handoff: expect.any(Object) })
      })
    )
    const envelope = operation.execute.mock.calls[0][0].parameters.handoff
    expect(envelope).toMatchObject({
      templateRef: PROCUREMENT_PIPELINE_TEMPLATE_REF,
      stepKey: 'finance-handoff',
      source: { appKey: 'procurement', reference: { id: 'case-001' } },
      target: { appKey: 'finance', capabilityRef: 'finance.posting-preview@1' },
      input: {
        references: [
          { type: 'ledger', id: 'ledger-001', revision: 4 },
          { type: 'accounting-period', id: 'ledger-001:2026-10', revision: 4 }
        ]
      },
      approval: { decision: 'approved', decisionId: approval.objectKey }
    })
    expect(descriptors.find((item) => item.ref === PROCUREMENT_PIPELINE_FINANCE_HANDOFF_OPERATION_REF)).toMatchObject({
      kind: 'operation',
      effects: 'read_only'
    })
  })
})
