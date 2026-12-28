import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common'
import {
  ProjectPipelineContributor,
  ProjectPipelineRuntimeAdapterProvider as Adapter,
  type ProjectPipelineRuntimeAdapterRegistry,
  type ProjectPipelineContribution,
  type ProjectPipelineContext,
  type ProjectPipelineOperationContext
} from '@xpert-ai/plugin-sdk'
import {
  projectPipelineEvidenceRefSchema,
  projectPipelineConfigurationSchema,
  projectPipelineSubjectVersionSchema,
  type ProjectPipelineEvidenceRef,
  type ProjectPipelineExtensionDescriptor,
  type ProjectPipelineJsonValue,
  type ProjectPipelineOperationReceipt,
  type ProjectPipelinePolicyReceipt,
  type ProjectPipelineSubjectVersion
} from '@xpert-ai/contracts'
import { z } from 'zod/v3'
import {
  createErpPipelineExecutionReceipt,
  erpDigest,
  erpEntityRefSchema,
  erpPipelineExecutionReceiptSchema,
  erpScopeSchema,
  type ErpEntityRef,
  type ErpPipelineExecutionReceipt,
} from '@xpert-ai/erp-core'
import { PROCUREMENT_QUOTE_COMPARISON_VIEW_KEY } from './constants.js'
import {
  erpScopeFromProcurementContext,
  procurementErpProjectionSchema,
  readProcurementErpProjection,
  type ProcurementErpProjection
} from './erp-projection.js'
import { ProcurementQuoteComparisonService } from './procurement-quote-comparison.service.js'
import { ProcurementErpRuntimeService } from './procurement-erp-runtime.service.js'
import type { ProcurementScope } from './types.js'
import {
  ERP_XPERT_PIPELINE_REGISTRY_TOKEN,
  type ErpSopHandoffEnvelope
} from '@xpert-ai/erp-xpert-runtime'

// Xpert stores plugin project types under the namespaced application key that
// appears in the host project-type catalog. Keeping the same key here lets the
// platform match this contribution to the installed Procurement application.
export const PROCUREMENT_PIPELINE_APPLICATION_KEY =
  '@xpert-ai/plugin-procurement-quote-comparison:procurement-quote-comparison'
export const PROCUREMENT_PIPELINE_PROJECT_TYPE = {
  applicationKey: PROCUREMENT_PIPELINE_APPLICATION_KEY,
  projectTypeKey: 'quote-comparison'
} as const
export const PROCUREMENT_PIPELINE_TEMPLATE_REF = 'procurement.quote_to_ledger@1.0.0'
export const PROCUREMENT_PIPELINE_SOP_KEY = 'procurement.quote_to_ledger@1'
export const PROCUREMENT_PIPELINE_SUBJECT_REF = 'procurement.comparison_case@1'
export const PROCUREMENT_PIPELINE_SUBJECT_SCHEMA_REF = 'procurement.comparison_case_input@1'
export const PROCUREMENT_PIPELINE_PROJECTION_SCHEMA_REF = 'procurement.comparison_projection@1'
export const PROCUREMENT_PIPELINE_EVIDENCE_REF = 'procurement.comparison_evidence@1'
export const PROCUREMENT_PIPELINE_RECEIPT_SCHEMA_REF = 'erp.pipeline_receipt@1'
export const PROCUREMENT_PIPELINE_RECEIPT_EVIDENCE_REF = 'procurement.erp_pipeline_receipt@1'
export const PROCUREMENT_PIPELINE_REVIEW_OPERATION_REF = 'procurement.review_comparison@1'
export const PROCUREMENT_PIPELINE_FINANCE_HANDOFF_OPERATION_REF = 'procurement.finance_handoff@1'
export const PROCUREMENT_PIPELINE_APPROVAL_REF = 'procurement.supplier_selection@1'
export const PROCUREMENT_PIPELINE_FINANCE_HANDOFF_STEP = 'finance-handoff'
export const PROCUREMENT_PIPELINE_FINANCE_HANDOFF_SCHEMA_REF = 'erp.finance.posting-preview-input@1'
export const PROCUREMENT_PIPELINE_FINANCE_POSTING_PREVIEW_HANDOFF = 'finance.posting-preview@1'
export const PROCUREMENT_PIPELINE_PLATFORM_HANDOFF_OPERATION = 'platform.sop-handoff.operation@1'

const subjectInputSchema = z
  .object({
    caseId: z.string().trim().min(1).max(256),
    revision: z.number().int().nonnegative(),
    ledgerId: z.string().trim().min(1).max(256),
    ledgerRevision: z.number().int().nonnegative().optional()
  })
  .strict()

type SubjectInput = z.infer<typeof subjectInputSchema>

const financeHandoffParametersSchema = z
  .object({ periodId: z.string().trim().min(1).max(200) })
  .strict()

function decisionEvidence(c: ProjectPipelineOperationContext) {
  const input = c.inputs.approval
  if (!input || input.kind !== 'evidence') throw new ConflictException('PROCUREMENT_APPROVAL_EVIDENCE_REQUIRED')
  const evidence = projectPipelineEvidenceRefSchema.parse(input.value)
  if (evidence.schemaRef !== 'platform.human-decision@1')
    throw new ConflictException('PROCUREMENT_APPROVAL_EVIDENCE_INVALID')
  return evidence
}

function projectionEvidence(c: ProjectPipelineOperationContext) {
  const input = c.inputs.proposal
  if (!input || input.kind !== 'evidence') throw new ConflictException('PROCUREMENT_PROPOSAL_EVIDENCE_REQUIRED')
  return projectPipelineEvidenceRefSchema.parse(input.value)
}

function financeHandoffEnvelope(c: ProjectPipelineOperationContext, value: ProcurementErpProjection): ErpSopHandoffEnvelope {
  if (!value.recommendation) throw new ConflictException('PROCUREMENT_RECOMMENDATION_REQUIRED')
  const subject = parseSubjectKey(c.subjects[0]?.objectKey ?? '')
  if (subject.ledgerRevision === undefined) throw new ConflictException('PROCUREMENT_LEDGER_REVISION_REQUIRED')
  const { periodId } = financeHandoffParametersSchema.parse(c.parameters)
  const approval = decisionEvidence(c)
  const proposal = projectionEvidence(c)
  const now = new Date().toISOString()
  return {
    schemaVersion: 1,
    handoffId: c.work.operationId,
    correlationId: c.work.instanceId,
    causationId: c.work.operationId,
    idempotencyKey: c.idempotencyKey,
    scope: erpScope(c),
    templateRef: PROCUREMENT_PIPELINE_TEMPLATE_REF,
    stepKey: PROCUREMENT_PIPELINE_FINANCE_HANDOFF_STEP,
    source: {
      appKey: 'procurement',
      roleKey: 'procurement.buyer',
      reference: { type: 'comparison-case', id: value.case.id, revision: value.case.revision },
      revision: Number(value.case.revision)
    },
    target: {
      appKey: 'finance',
      roleKey: 'finance.accountant',
      capabilityRef: PROCUREMENT_PIPELINE_FINANCE_POSTING_PREVIEW_HANDOFF
    },
    input: {
      schemaRef: PROCUREMENT_PIPELINE_FINANCE_HANDOFF_SCHEMA_REF,
      references: [
        { type: 'ledger', id: subject.ledgerId, revision: subject.ledgerRevision },
        { type: 'accounting-period', id: `${subject.ledgerId}:${periodId}`, revision: subject.ledgerRevision }
      ],
      evidence: [
        { kind: 'approval', ref: approval.resolverRef, digest: approval.digest },
        { kind: 'comparison-projection', ref: proposal.resolverRef, digest: proposal.digest }
      ]
    },
    approval: {
      decisionId: approval.objectKey,
      decision: 'approved',
      actorRef: c.actor.userId,
      revision: approval.version,
      decidedAt: now,
      evidence: [{ kind: 'approval', ref: approval.resolverRef, digest: approval.digest }]
    },
    status: 'requested',
    createdAt: now,
    updatedAt: now
  }
}

function ledgerReference(c: ProjectPipelineContext, input: SubjectInput): ErpEntityRef {
  return erpEntityRefSchema.parse({
    plugin: 'finance',
    kind: 'ledger',
    id: input.ledgerId,
    ...(input.ledgerRevision === undefined ? {} : { revision: input.ledgerRevision }),
    scope: erpScope(c)
  })
}

function digest(value: unknown) {
  return erpDigest(value)
}

export function procurementScope(c: ProjectPipelineContext): ProcurementScope {
  if (!c.actor.organizationId) throw new ForbiddenException('ERP_ORGANIZATION_REQUIRED')
  return {
    tenantId: c.actor.tenantId,
    organizationId: c.actor.organizationId,
    // Project Pipeline contexts do not carry the legacy workspace field. The
    // Procurement domain uses an explicit null to represent that same scope,
    // so keep the value stable for its case-access guard.
    workspaceId: null,
    projectId: c.projectId,
    userId: c.actor.userId
  }
}

function erpScope(c: ProjectPipelineContext) {
  return erpScopeSchema.parse({
    tenantId: c.actor.tenantId,
    organizationId: c.actor.organizationId,
    projectId: c.projectId
  })
}

function subjectKey(input: SubjectInput) {
  return [input.caseId, String(input.revision), input.ledgerId, String(input.ledgerRevision ?? '')].join('~')
}

function parseSubjectKey(objectKey: string): SubjectInput {
  const [caseId, revision, ledgerId, ledgerRevision, ...extra] = objectKey.split('~')
  if (!caseId || !revision || !ledgerId || extra.length) throw new ConflictException('INVALID_PROCUREMENT_SUBJECT')
  return subjectInputSchema.parse({
    caseId,
    revision: Number(revision),
    ledgerId,
    ...(ledgerRevision !== '' ? { ledgerRevision: Number(ledgerRevision) } : {})
  })
}

async function projection(
  service: ProcurementQuoteComparisonService,
  c: ProjectPipelineContext,
  input: SubjectInput
) {
  const scope = procurementScope(c)
  const current = erpScope(c)
  const data = await readProcurementErpProjection(service, scope, current, input.caseId, input.revision)
  return procurementErpProjectionSchema.parse(data)
}

export function configuration() {
  return projectPipelineConfigurationSchema.parse({
    schemaVersion: 1,
    template: {
      key: 'procurement.quote_to_ledger',
      version: '1.0.0',
      title: { zh_Hans: '采购比价到财务预览', en_US: 'Procurement quote comparison to Finance preview' },
      executionAuthority: 'platform',
      projectTypes: [PROCUREMENT_PIPELINE_PROJECT_TYPE],
      subjectResolverRef: PROCUREMENT_PIPELINE_SUBJECT_REF,
      topology: { source: 'definition' },
      roles: [
        { key: 'procurement_buyer', allowedKinds: ['human'] },
        { key: 'system', allowedKinds: ['service'] }
      ],
      lanes: [
        { key: 'buyer', roleKey: 'procurement_buyer', label: { zh_Hans: '采购人', en_US: 'Procurement buyer' }, order: 0 },
        { key: 'system', roleKey: 'system', label: { zh_Hans: '受控只读投影', en_US: 'Controlled read-only projection' }, order: 10 }
      ],
      stages: [
        { key: 'comparison', label: { zh_Hans: '比价复核', en_US: 'Comparison review' }, icon: 'clipboard-check', order: 0 },
        { key: 'handoff', label: { zh_Hans: '财务交接', en_US: 'Finance handoff' }, icon: 'calculator', order: 10 }
      ],
      nodes: [
        {
          key: 'review-comparison',
          label: { zh_Hans: '读取比价投影', en_US: 'Read comparison projection' },
          kind: 'work',
          laneKey: 'system',
          stageKey: 'comparison',
          executorSlot: 'procurement_service',
          operationRef: PROCUREMENT_PIPELINE_REVIEW_OPERATION_REF,
          completionRef: 'platform.output-validated@1',
          inputBindings: { subject: { from: 'subject' } },
          outputPorts: {
            result: PROCUREMENT_PIPELINE_PROJECTION_SCHEMA_REF,
            receipt: PROCUREMENT_PIPELINE_RECEIPT_SCHEMA_REF
          }
        },
        {
          key: 'approve-supplier',
          label: { zh_Hans: '批准供应商选择', en_US: 'Approve supplier selection' },
          kind: 'human_gate',
          laneKey: 'buyer',
          stageKey: 'comparison',
          policyRef: PROCUREMENT_PIPELINE_APPROVAL_REF,
          candidateRoleKey: 'procurement_buyer',
          outcomes: ['approve', 'reject'],
          outcomeLabels: { approve: { zh_Hans: '批准并交接财务', en_US: 'Approve and hand off to Finance' }, reject: { zh_Hans: '退回补证', en_US: 'Return for more evidence' } },
          inputBindings: { proposal: { from: 'node_output', nodeKey: 'review-comparison', port: 'result' } },
          outputPorts: { decision: 'platform.human-decision@1' }
        },
        {
          key: PROCUREMENT_PIPELINE_FINANCE_HANDOFF_STEP,
          label: { zh_Hans: '交接 Finance 生成过账预览', en_US: 'Hand off to Finance for posting preview' },
          kind: 'work',
          laneKey: 'system',
          stageKey: 'handoff',
          executorSlot: 'procurement_service',
          operationRef: PROCUREMENT_PIPELINE_FINANCE_HANDOFF_OPERATION_REF,
          completionRef: 'platform.output-validated@1',
          inputBindings: {
            subject: { from: 'subject' },
            proposal: { from: 'node_output', nodeKey: 'review-comparison', port: 'result' },
            approval: { from: 'node_output', nodeKey: 'approve-supplier', port: 'decision' }
          },
          outputPorts: {},
        },
        {
          key: 'finance-handoff-completed',
          label: { zh_Hans: 'Finance 过账预览已回执', en_US: 'Finance posting preview receipt recorded' },
          kind: 'terminal',
          stageKey: 'handoff',
          outcome: 'finance_handoff_completed',
          disposition: 'complete'
        },
        {
          key: 'rejected',
          label: { zh_Hans: '采购决定已退回', en_US: 'Supplier selection returned' },
          kind: 'terminal',
          stageKey: 'handoff',
          outcome: 'rejected',
          disposition: 'await_new_subject'
        }
      ],
      edges: [
        { from: 'review-comparison', to: 'approve-supplier' },
        { from: 'approve-supplier', to: PROCUREMENT_PIPELINE_FINANCE_HANDOFF_STEP, outcome: 'approve' },
        { from: PROCUREMENT_PIPELINE_FINANCE_HANDOFF_STEP, to: 'finance-handoff-completed' },
        { from: 'approve-supplier', to: 'rejected', outcome: 'reject' }
      ],
      roundPolicy: {
        entryNodeKey: 'review-comparison',
        maxRounds: 10,
        onRework: 'await_new_subject_then_next_round',
        onLimit: 'attention',
        newVersionWhileActive: 'supersede_round',
        terminalOutcomes: ['finance_handoff_completed', 'rejected']
      },
      failurePolicy: { requiredNodeFailure: 'block_and_attention', unknownExecution: 'inspect_without_replay' }
    },
    binding: {
      templateRef: PROCUREMENT_PIPELINE_TEMPLATE_REF,
      roleBindings: {
        procurement_buyer: {
          kind: 'human',
          selectionKey: 'procurement-buyer',
          approval: { projectRoles: ['owner', 'manager', 'editor'] }
        }
      },
      executorBindings: {
        procurement_service: { kind: 'service', roleKey: 'system', selectionKey: 'procurement-quote-comparison-service' }
      },
      // Finance target identity is installed as project configuration. It is
      // never requested from the Procurement Workbench as a technical field.
      parameters: { periodId: '', ledgerId: '', ledgerRevision: 0 },
      limits: { maxConcurrentExecutions: 1, maxTechnicalAttemptsPerNode: 2 }
    }
  })
}

export const descriptors: ProjectPipelineExtensionDescriptor[] = [
  { kind: 'schema', ref: PROCUREMENT_PIPELINE_SUBJECT_SCHEMA_REF },
  { kind: 'schema', ref: PROCUREMENT_PIPELINE_PROJECTION_SCHEMA_REF },
  { kind: 'schema', ref: PROCUREMENT_PIPELINE_RECEIPT_SCHEMA_REF },
  { kind: 'subject', ref: PROCUREMENT_PIPELINE_SUBJECT_REF, outputSchemaRef: PROCUREMENT_PIPELINE_SUBJECT_SCHEMA_REF },
  {
    kind: 'operation',
    ref: PROCUREMENT_PIPELINE_REVIEW_OPERATION_REF,
    effects: 'read_only',
    idempotency: 'keyed_receipt',
    retry: 'after_confirmed_failure',
    requiredCapabilities: [],
    inputs: { subject: { schemaRef: PROCUREMENT_PIPELINE_SUBJECT_SCHEMA_REF, cardinality: 'one' } },
    outputs: {
      result: PROCUREMENT_PIPELINE_PROJECTION_SCHEMA_REF,
      receipt: PROCUREMENT_PIPELINE_RECEIPT_SCHEMA_REF
    }
  },
  {
    kind: 'operation',
    ref: PROCUREMENT_PIPELINE_FINANCE_HANDOFF_OPERATION_REF,
    effects: 'read_only',
    idempotency: 'keyed_receipt',
    retry: 'after_confirmed_failure',
    requiredCapabilities: [],
    inputs: {
      subject: { schemaRef: PROCUREMENT_PIPELINE_SUBJECT_SCHEMA_REF, cardinality: 'one' },
      proposal: { schemaRef: PROCUREMENT_PIPELINE_PROJECTION_SCHEMA_REF, cardinality: 'one' },
      approval: { schemaRef: 'platform.human-decision@1', cardinality: 'one' }
    },
    outputs: {}
  },
  { kind: 'policy', ref: PROCUREMENT_PIPELINE_APPROVAL_REF, outcomes: ['approve', 'reject'] }
]

@Injectable()
@ProjectPipelineContributor('procurement')
export class ProcurementPipelineContribution implements ProjectPipelineContribution {
  readonly key = 'procurement'
  readonly configurations = [configuration()]
  readonly descriptors = descriptors
  readonly forms = [
    {
      templateRef: PROCUREMENT_PIPELINE_TEMPLATE_REF,
      description: {
        zh_Hans: '读取已保存的采购比价投影，并在采购人批准后准备财务交接。',
        en_US: 'Read the saved procurement comparison projection and prepare the Finance handoff after buyer approval.'
      },
      // The first slice is executed by the plugin-owned service binding. The
      // Finance period is the only administrator-provided handoff parameter.
      assistantSlots: [],
      parameters: [
        {
          key: 'periodId',
          type: 'text' as const,
          label: { zh_Hans: 'Finance 会计期间', en_US: 'Finance accounting period' },
          description: {
            zh_Hans: '填写账簿中的期间标识，例如 2026-10。',
            en_US: 'Enter the period identifier from the Finance ledger, for example 2026-10.'
          },
          minLength: 0,
          maxLength: 200
        },
        {
          key: 'ledgerId',
          type: 'text' as const,
          label: { zh_Hans: 'Finance 账簿引用', en_US: 'Finance ledger reference' },
          description: {
            zh_Hans: '由项目管理员配置，工作台不会展示此技术字段。',
            en_US: 'Configured by the project administrator and hidden from the workbench.'
          },
          minLength: 0,
          maxLength: 256
        },
        {
          key: 'ledgerRevision',
          type: 'number' as const,
          integer: true,
          label: { zh_Hans: 'Finance 账簿版本', en_US: 'Finance ledger revision' },
          description: {
            zh_Hans: '与账簿引用一起由项目管理员配置。',
            en_US: 'Configured with the Finance ledger reference by the project administrator.'
          },
          min: 0,
          max: Number.MAX_SAFE_INTEGER
        }
      ]
    }
  ]
}

@Injectable()
@Adapter('schema', PROCUREMENT_PIPELINE_SUBJECT_SCHEMA_REF)
export class ProcurementPipelineSubjectSchema {
  readonly kind = 'schema'
  readonly ref = PROCUREMENT_PIPELINE_SUBJECT_SCHEMA_REF
  parse(value: unknown) {
    return subjectInputSchema.parse(value)
  }
}

@Injectable()
@Adapter('schema', PROCUREMENT_PIPELINE_PROJECTION_SCHEMA_REF)
export class ProcurementPipelineProjectionSchema {
  readonly kind = 'schema'
  readonly ref = PROCUREMENT_PIPELINE_PROJECTION_SCHEMA_REF
  parse(value: unknown) {
    return procurementErpProjectionSchema.parse(value)
  }
}

@Injectable()
@Adapter('schema', PROCUREMENT_PIPELINE_RECEIPT_SCHEMA_REF)
export class ProcurementPipelineReceiptSchema {
  readonly kind = 'schema'
  readonly ref = PROCUREMENT_PIPELINE_RECEIPT_SCHEMA_REF
  parse(value: unknown) {
    return erpPipelineExecutionReceiptSchema.parse(value)
  }
}

@Injectable()
@Adapter('subject', PROCUREMENT_PIPELINE_SUBJECT_REF)
export class ProcurementPipelineSubject {
  readonly kind = 'subject'
  readonly ref = PROCUREMENT_PIPELINE_SUBJECT_REF

  constructor(private readonly service: ProcurementQuoteComparisonService) {}

  async resolve(c: ProjectPipelineContext, input: ProjectPipelineJsonValue): Promise<ProjectPipelineSubjectVersion> {
    const parsed = subjectInputSchema.parse(input)
    const value = await projection(this.service, c, parsed)
    const ledger = ledgerReference(c, parsed)
    const key = subjectKey(parsed)
    const version = String(parsed.revision)
    return projectPipelineSubjectVersionSchema.parse({
      resolverRef: this.ref,
      objectKey: key,
      version,
      digest: digest({ key, version, case: value.case.id, ledger })
    })
  }

  async checkCurrent(c: ProjectPipelineContext, version: ProjectPipelineSubjectVersion) {
    const parsed = parseSubjectKey(version.objectKey)
    const current = await this.resolve(c, parsed)
    return current.digest === version.digest && current.version === version.version
  }

  async resolveEntry(c: ProjectPipelineContext, key: string, hostXpertId?: string) {
    if (!hostXpertId) throw new ForbiddenException('ASSISTANT_REQUIRED')
    const parsed = parseSubjectKey(key)
    await projection(this.service, c, parsed)
    return {
      xpertId: hostXpertId,
      viewKey: PROCUREMENT_QUOTE_COMPARISON_VIEW_KEY,
      selectionId: parsed.caseId,
      parameters: { caseId: parsed.caseId }
    }
  }
}

@Injectable()
@Adapter('evidence', PROCUREMENT_PIPELINE_EVIDENCE_REF)
export class ProcurementPipelineEvidence {
  readonly kind = 'evidence'
  readonly ref = PROCUREMENT_PIPELINE_EVIDENCE_REF

  constructor(private readonly service: ProcurementQuoteComparisonService) {}

  async read(c: ProjectPipelineContext, reference: ProjectPipelineEvidenceRef) {
    const parsed = parseSubjectKey(reference.objectKey)
    const value = await projection(this.service, c, parsed)
    const expected = digest(value)
    if (reference.digest !== expected) throw new ConflictException('PROCUREMENT_EVIDENCE_DIGEST_MISMATCH')
    return value
  }
}

@Injectable()
@Adapter('operation', PROCUREMENT_PIPELINE_REVIEW_OPERATION_REF)
export class ProcurementPipelineReviewOperation {
  readonly kind = 'operation'
  readonly ref = PROCUREMENT_PIPELINE_REVIEW_OPERATION_REF

  constructor(
    private readonly service: ProcurementQuoteComparisonService,
    private readonly erpRuntime: ProcurementErpRuntimeService
  ) {}

  async execute(c: ProjectPipelineOperationContext): Promise<ProjectPipelineOperationReceipt> {
    const subject = c.subjects[0]
    if (c.subjects.length !== 1 || !subject) throw new ConflictException('PROCUREMENT_SUBJECT_REQUIRED')
    const parsed = parseSubjectKey(subject.objectKey)
    const value = await projection(this.service, c, parsed)
    const receiptKey = c.work.operationId
    const output = {
      resolverRef: PROCUREMENT_PIPELINE_EVIDENCE_REF,
      objectKey: subject.objectKey,
      version: receiptKey,
      digest: digest(value),
      schemaRef: PROCUREMENT_PIPELINE_PROJECTION_SCHEMA_REF,
      producerOperationId: c.work.operationId
    }
    const observedAt = new Date().toISOString()
    const receipt = createErpPipelineExecutionReceipt({
      schemaVersion: 'erp.pipeline-receipt.v1',
      receiptId: `erp-receipt-${c.work.operationId}`,
      idempotencyKey: c.idempotencyKey,
      plugin: 'procurement',
      adapterRef: PROCUREMENT_PIPELINE_REVIEW_OPERATION_REF,
      operationRef: PROCUREMENT_PIPELINE_REVIEW_OPERATION_REF,
      scope: erpScope(c),
      subject: value.case,
      execution: {
        instanceId: c.work.instanceId,
        runId: c.work.runId,
        roundId: c.work.roundId,
        nodeInstanceId: c.work.nodeInstanceId,
        operationId: c.work.operationId,
        generation: c.work.generation,
        attempt: 1
      },
      status: 'succeeded',
      outcome: 'succeeded',
      outputs: { result: output },
      evidence: [],
      observedAt,
      completedAt: observedAt
    })
    const persisted = await this.erpRuntime.saveReceipt(procurementScope(c), receipt, parsed.caseId)
    const receiptOutput = {
      resolverRef: PROCUREMENT_PIPELINE_RECEIPT_EVIDENCE_REF,
      objectKey: c.idempotencyKey,
      version: String(c.work.generation),
      digest: persisted.digest,
      schemaRef: PROCUREMENT_PIPELINE_RECEIPT_SCHEMA_REF,
      producerOperationId: c.work.operationId
    }
    return {
      status: 'succeeded',
      receiptKey,
      outputs: {
        result: output,
        receipt: receiptOutput
      }
    }
  }

  async inspect(c: ProjectPipelineOperationContext): Promise<ProjectPipelineOperationReceipt> {
    try {
      const receipt = await this.erpRuntime.readReceipt(procurementScope(c), c.idempotencyKey)
      const receiptOutput = {
        resolverRef: PROCUREMENT_PIPELINE_RECEIPT_EVIDENCE_REF,
        objectKey: c.idempotencyKey,
        version: String(receipt.execution.generation),
        digest: await this.receiptDigest(c, receipt),
        schemaRef: PROCUREMENT_PIPELINE_RECEIPT_SCHEMA_REF,
        producerOperationId: c.work.operationId
      }
      return {
        status: receipt.status === 'succeeded' ? 'succeeded' : 'unknown',
        receiptKey: c.work.operationId,
        outputs: { ...receipt.outputs, receipt: receiptOutput }
      }
    } catch {
      return { status: 'unknown', receiptKey: c.work.operationId }
    }
  }

  private async receiptDigest(c: ProjectPipelineOperationContext, receipt: ErpPipelineExecutionReceipt) {
    const stored = await this.erpRuntime.readReceipt(procurementScope(c), receipt.idempotencyKey)
    return digest(stored)
  }
}

/** Constructs the cross-App envelope, then delegates execution to the host-owned SOP Handoff operation. */
@Injectable()
@Adapter('operation', PROCUREMENT_PIPELINE_FINANCE_HANDOFF_OPERATION_REF)
export class ProcurementPipelineFinanceHandoffOperation {
  readonly kind = 'operation'
  readonly ref = PROCUREMENT_PIPELINE_FINANCE_HANDOFF_OPERATION_REF

  constructor(
    private readonly service: ProcurementQuoteComparisonService,
    @Inject(ERP_XPERT_PIPELINE_REGISTRY_TOKEN)
    private readonly pipelineRegistry: ProjectPipelineRuntimeAdapterRegistry
  ) {}

  async execute(c: ProjectPipelineOperationContext): Promise<ProjectPipelineOperationReceipt> {
    const subject = c.subjects[0]
    if (c.subjects.length !== 1 || !subject) throw new ConflictException('PROCUREMENT_SUBJECT_REQUIRED')
    const parsed = parseSubjectKey(subject.objectKey)
    const value = await projection(this.service, c, parsed)
    const envelope = financeHandoffEnvelope(c, value)
    return this.platformHandoff(c, envelope, 'execute')
  }

  async inspect(c: ProjectPipelineOperationContext): Promise<ProjectPipelineOperationReceipt> {
    const subject = c.subjects[0]
    if (c.subjects.length !== 1 || !subject) throw new ConflictException('PROCUREMENT_SUBJECT_REQUIRED')
    const parsed = parseSubjectKey(subject.objectKey)
    const value = await projection(this.service, c, parsed)
    const envelope = financeHandoffEnvelope(c, value)
    return this.platformHandoff(c, envelope, 'inspect')
  }

  private platformHandoff(
    c: ProjectPipelineOperationContext,
    envelope: ErpSopHandoffEnvelope,
    action: 'execute' | 'inspect'
  ): Promise<ProjectPipelineOperationReceipt> {
    const operation = this.pipelineRegistry.resolve('operation', PROCUREMENT_PIPELINE_PLATFORM_HANDOFF_OPERATION, c.actor)
    const parameters = { ...c.parameters, handoff: envelope }
    return action === 'execute'
      ? operation.execute({ ...c, parameters })
      : operation.inspect({ ...c, parameters }, c.work.operationId)
  }
}

@Injectable()
@Adapter('evidence', PROCUREMENT_PIPELINE_RECEIPT_EVIDENCE_REF)
export class ProcurementPipelineReceiptEvidence {
  readonly kind = 'evidence'
  readonly ref = PROCUREMENT_PIPELINE_RECEIPT_EVIDENCE_REF

  constructor(private readonly erpRuntime: ProcurementErpRuntimeService) {}

  async read(c: ProjectPipelineContext, reference: ProjectPipelineEvidenceRef) {
    return this.erpRuntime.readReceipt(procurementScope(c), reference.objectKey, reference.digest)
  }
}

@Injectable()
@Adapter('policy', PROCUREMENT_PIPELINE_APPROVAL_REF)
export class ProcurementPipelineApprovalPolicy {
  readonly kind = 'policy'
  readonly ref = PROCUREMENT_PIPELINE_APPROVAL_REF

  async evaluate(): Promise<ProjectPipelinePolicyReceipt> {
    return { status: 'blocked', code: 'human_decision_required' }
  }

  decisionRecipientRoles() {
    return ['owner', 'manager', 'editor'] as const
  }

  async authorizeDecision(
    c: ProjectPipelineOperationContext,
    input: {
      approval?: { projectRoles: string[] }
      candidateSelectionKey: string
      outcome: string
      evidence: ProjectPipelineEvidenceRef[]
    }
  ) {
    if (!['approve', 'reject'].includes(input.outcome) || input.evidence.length === 0) return false
    if (!input.approval?.projectRoles?.length || !this.decisionRecipientRoles().some((role) => input.approval?.projectRoles.includes(role))) return false
    const proposal = c.inputs.proposal
    if (!proposal || proposal.kind !== 'evidence') return false
    return input.evidence.some((item) => item.digest === proposal.value.digest)
  }
}

export const procurementPipelineProviders = [
  ProcurementPipelineContribution,
  ProcurementPipelineSubjectSchema,
  ProcurementPipelineProjectionSchema,
  ProcurementPipelineReceiptSchema,
  ProcurementPipelineSubject,
  ProcurementPipelineEvidence,
  ProcurementPipelineReceiptEvidence,
  ProcurementPipelineReviewOperation,
  ProcurementPipelineFinanceHandoffOperation,
  ProcurementPipelineApprovalPolicy
]
