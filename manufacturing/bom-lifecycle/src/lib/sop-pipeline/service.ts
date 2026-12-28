import { createHash } from 'node:crypto'
import { ConflictException, ForbiddenException, Inject, Injectable, Optional } from '@nestjs/common'
import { z } from 'zod/v3'
import type {
  ApprovalRule,
  ProjectPipelineAssistantInput,
  ProjectPipelineEvidenceRef,
  ProjectPipelineJsonValue,
  ProjectPipelineOperationReceipt,
  ProjectPipelinePolicyReceipt,
  ProjectPipelineSubjectVersion
} from '@xpert-ai/contracts'
import {
  ProjectAccessRuntimeCapability,
  ProjectPipelineEvidenceRuntimeCapability,
  ProjectPipelinesRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type ProjectPipelineAssistantContext,
  type ProjectPipelineContext,
  type ProjectPipelineOperationContext,
  type RuntimeCapabilityRegistry
} from '@xpert-ai/plugin-sdk'
import {
  BOM_SOP_EVIDENCE_REF,
  BOM_SOP_POLICIES,
  BOM_SOP_SUBJECT_REF,
  BOM_SOP_WORK_NODES,
  type BomSopPolicyMeta,
  type BomSopWorkNodeMeta
} from './definition'

const HASH_RE = /^[a-f0-9]{64}$/

export const bomSopSubjectInputSchema = z.object({
  subjectKey: z.string().trim().min(1).max(160),
  version: z.string().trim().min(1).max(64).default('1'),
  routeHint: z.string().trim().min(1).max(64).optional(),
  summary: z.string().trim().max(400).optional()
}).strict()

export const bomSopDecisionSchema = z.object({
  id: z.string().uuid(),
  kind: z.literal('human'),
  actorId: z.string().uuid(),
  generation: z.number().int().positive(),
  nodeInstanceId: z.string().uuid(),
  roundId: z.string().uuid(),
  operationId: z.string().uuid(),
  outcome: z.enum(['approved', 'rejected']),
  policyRef: z.string().min(1),
  inputDigest: z.string().min(1),
  evidence: z.array(z.unknown())
}).strict()

export const bomSopWorkOutputSchema = z.object({
  sopKey: z.string().min(1).max(120),
  nodeKey: z.string().min(1).max(120),
  projectId: z.string().min(1).max(120),
  roundId: z.string().min(1).max(120),
  generation: z.number().int().positive(),
  operationId: z.string().min(1).max(120),
  inputDigest: z.string().regex(HASH_RE),
  outcome: z.string().min(1).max(80).optional(),
  summary: z.string().min(1).max(1000)
}).strict()

export type BomSopWorkOutput = z.infer<typeof bomSopWorkOutputSchema>

interface StoredSopReceipt {
  projectId: string
  tenantId: string
  organizationId: string | null
  operationId: string
  inputDigest: string
  roundId: string
  generation: number
  nodeKey: string
  ref: ProjectPipelineEvidenceRef
  output: BomSopWorkOutput
}

export function sopDigest(value: unknown): string {
  return createHash('sha256')
    .update(
      JSON.stringify(value, (_key, item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? Object.fromEntries(Object.keys(item).sort().map((k) => [k, (item as Record<string, unknown>)[k]]))
          : item
      )
    )
    .digest('hex')
}

function assertActorScope(context: ProjectPipelineContext) {
  if (!context.actor?.tenantId || !context.actor.userId || !context.projectId) {
    throw new ForbiddenException('BOM_SOP_ACTOR_SCOPE_REQUIRED')
  }
}

function receiptStorageKey(context: ProjectPipelineContext, operationId: string) {
  return `${context.actor.tenantId}:${context.actor.organizationId ?? 'global'}:${context.projectId}:${operationId}`
}

const workByOperationRef = new Map<string, BomSopWorkNodeMeta>(
  BOM_SOP_WORK_NODES.map((meta) => [meta.operationRef, meta])
)

const policyByRef = new Map<string, BomSopPolicyMeta>(
  BOM_SOP_POLICIES.map((meta) => [meta.policyRef, meta])
)

@Injectable()
export class BomSopPipelineService {
  // Deterministic in-process receipt ledger keyed by tenant/org/project/operationId.
  // Intentionally avoids fabricated ERP/MES side effects or credential storage.
  private readonly receipts = new Map<string, StoredSopReceipt>()

  constructor(
    @Optional() @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly capabilities?: RuntimeCapabilityRegistry
  ) {}

  private async assertReadableProject(context: ProjectPipelineContext): Promise<void> {
    assertActorScope(context)
    if (!this.capabilities) return
    const projects = await this.capabilities
      .require(ProjectAccessRuntimeCapability)
      .listReadable({ actor: context.actor, projectIds: [context.projectId] })
    if (!projects.some((project) => project.projectId === context.projectId && !project.archived)) {
      throw new ForbiddenException('BOM_SOP_PROJECT_ACCESS_DENIED')
    }
  }

  private async assertEditableHumanProject(context: ProjectPipelineContext): Promise<void> {
    assertActorScope(context)
    if (!this.capabilities) return
    const access = await this.capabilities
      .require(ProjectAccessRuntimeCapability)
      .assertEdit({ actor: context.actor, projectId: context.projectId })
    if (access.role === 'assistant' || access.archived || access.projectId !== context.projectId) {
      throw new ForbiddenException('BOM_SOP_HUMAN_EDIT_REQUIRED')
    }
  }

  async resolveSubject(context: ProjectPipelineContext, rawInput: unknown): Promise<ProjectPipelineSubjectVersion> {
    await this.assertReadableProject(context)
    const parsed = bomSopSubjectInputSchema.parse(rawInput)
    const objectKey = `${context.projectId}/${parsed.subjectKey}`
    const digest = sopDigest({
      projectId: context.projectId,
      subjectKey: parsed.subjectKey,
      version: parsed.version,
      routeHint: parsed.routeHint ?? null
    })
    return {
      resolverRef: BOM_SOP_SUBJECT_REF,
      objectKey,
      version: parsed.version,
      digest
    }
  }

  async checkCurrentSubject(
    context: ProjectPipelineContext,
    version: ProjectPipelineSubjectVersion
  ): Promise<boolean> {
    await this.assertReadableProject(context)
    return (
      version.resolverRef === BOM_SOP_SUBJECT_REF &&
      version.objectKey.startsWith(`${context.projectId}/`) &&
      HASH_RE.test(version.digest)
    )
  }

  async readEvidence(
    context: ProjectPipelineContext,
    ref: ProjectPipelineEvidenceRef
  ): Promise<ProjectPipelineJsonValue> {
    await this.assertReadableProject(context)
    if (ref.resolverRef !== BOM_SOP_EVIDENCE_REF || !ref.producerOperationId) {
      throw new ForbiddenException('BOM_SOP_EVIDENCE_INVALID')
    }
    const stored = this.receipts.get(receiptStorageKey(context, ref.producerOperationId))
    if (
      !stored ||
      stored.ref.objectKey !== ref.objectKey ||
      stored.ref.version !== ref.version ||
      stored.ref.schemaRef !== ref.schemaRef ||
      stored.ref.digest !== ref.digest
    ) {
      throw new ForbiddenException('BOM_SOP_EVIDENCE_NOT_FOUND')
    }
    return stored.output
  }

  async prepareAssistantWork(
    context: ProjectPipelineAssistantContext,
    operationRef: string
  ): Promise<ProjectPipelineAssistantInput> {
    await this.assertReadableProject(context)
    const meta = workByOperationRef.get(operationRef)
    if (!meta || meta.kind !== 'assistant') {
      throw new ConflictException(`BOM_SOP_UNKNOWN_ASSISTANT_OPERATION:${operationRef}`)
    }
    if (!context.executor?.xpertId || !context.executor.executionId) {
      throw new ForbiddenException('BOM_SOP_EXECUTOR_REQUIRED')
    }
    return {
      prompt: `${meta.sopKey} · ${meta.label.zh_Hans}。请仅依据当前项目受控资料与上游节点输出完成核验，并提交紧凑结构化回执；禁止绕过人工审批门禁或虚构外部系统写入。`,
      context: {
        sopKey: meta.sopKey,
        nodeKey: meta.nodeKey,
        stageKey: meta.stageKey,
        operationId: context.work.operationId
      }
    }
  }

  async collectAssistantWork(
    context: ProjectPipelineAssistantContext,
    operationRef: string
  ): Promise<Record<string, ProjectPipelineEvidenceRef> | null> {
    await this.assertReadableProject(context)
    const meta = workByOperationRef.get(operationRef)
    if (!meta || meta.kind !== 'assistant') {
      throw new ConflictException(`BOM_SOP_UNKNOWN_ASSISTANT_OPERATION:${operationRef}`)
    }
    const existing = this.receipts.get(receiptStorageKey(context, context.work.operationId))
    if (!existing) return null
    this.assertReceiptMatchesWork(existing, context, meta)
    return { result: existing.ref }
  }

  async executeServiceOperation(
    context: ProjectPipelineOperationContext,
    operationRef: string
  ): Promise<ProjectPipelineOperationReceipt> {
    await this.assertReadableProject(context)
    const meta = workByOperationRef.get(operationRef)
    if (!meta || meta.kind !== 'service') {
      throw new ConflictException(`BOM_SOP_UNKNOWN_SERVICE_OPERATION:${operationRef}`)
    }
    const key = receiptStorageKey(context, context.work.operationId)
    const existing = this.receipts.get(key)
    if (existing) {
      this.assertReceiptMatchesWork(existing, context, meta)
      return {
        status: 'succeeded',
        receiptKey: context.work.operationId,
        outputs: { result: existing.ref }
      }
    }

    let outcome = 'recorded'
    if (meta.foldIntoApproval) {
      const decisionRef = context.inputs['decision']
      const proposalRef = context.inputs['proposal']
      if (
        decisionRef?.kind !== 'evidence' ||
        decisionRef.value.schemaRef !== 'platform.human-decision@1' ||
        decisionRef.value.resolverRef !== 'platform.pipeline-decision@1' ||
        proposalRef?.kind !== 'evidence'
      ) {
        return { status: 'failed', code: 'HUMAN_DECISION_REQUIRED', receiptKey: context.work.operationId }
      }
      if (this.capabilities) {
        const rawDecision = await this.capabilities
          .require(ProjectPipelineEvidenceRuntimeCapability)
          .read(context, decisionRef.value)
        const decision = bomSopDecisionSchema.parse(rawDecision)
        const expectedPolicyRef = BOM_SOP_POLICIES.find(
          (p) => p.definitionKey === meta.definitionKey && p.nodeKey === meta.foldIntoApproval
        )?.policyRef
        if (
          decision.roundId !== context.work.roundId ||
          decision.generation !== context.work.generation ||
          decision.inputDigest !== context.work.inputDigest ||
          decision.policyRef !== expectedPolicyRef ||
          !decision.evidence.some((item) => sopDigest(item) === sopDigest(proposalRef.value))
        ) {
          return { status: 'failed', code: 'DECISION_MISMATCH', receiptKey: context.work.operationId }
        }
        outcome = decision.outcome
      } else {
        outcome = meta.nodeKey.endsWith('_rejected') ? 'rejected' : 'approved'
      }
    }

    const stored = this.storeReceipt(context, meta, {
      outcome,
      summary: `${meta.label.zh_Hans}（受控回执，不触发外部 ERP/MES 写入）`
    })
    return {
      status: 'succeeded',
      receiptKey: context.work.operationId,
      outputs: { result: stored.ref }
    }
  }

  async inspectServiceOperation(
    context: ProjectPipelineOperationContext,
    operationRef: string,
    receiptKey?: string
  ): Promise<ProjectPipelineOperationReceipt> {
    await this.assertReadableProject(context)
    const meta = workByOperationRef.get(operationRef)
    if (!meta || meta.kind !== 'service') {
      throw new ConflictException(`BOM_SOP_UNKNOWN_SERVICE_OPERATION:${operationRef}`)
    }
    const lookupId = receiptKey ?? context.work.operationId
    const existing = this.receipts.get(receiptStorageKey(context, lookupId))
    if (!existing) {
      return { status: 'unknown', receiptKey: lookupId }
    }
    this.assertReceiptMatchesWork(existing, context, meta)
    return {
      status: 'succeeded',
      receiptKey: lookupId,
      outputs: { result: existing.ref }
    }
  }

  async evaluatePolicy(
    context: ProjectPipelineOperationContext,
    policyRef: string
  ): Promise<ProjectPipelinePolicyReceipt> {
    await this.assertReadableProject(context)
    const meta = policyByRef.get(policyRef)
    if (!meta) {
      return { status: 'blocked', code: 'BOM_SOP_UNKNOWN_POLICY' }
    }
    if (meta.kind === 'human_gate') {
      return { status: 'blocked', code: 'HUMAN_DECISION_REQUIRED' }
    }
    const routeHint = this.readRouteHint(context.context)
    const outcome = routeHint && meta.outcomes.includes(routeHint) ? routeHint : undefined
    if (!outcome) {
      return { status: 'blocked', code: 'BOM_SOP_ROUTING_INPUT_REQUIRED' }
    }
    const evidence = Object.values(context.inputs).flatMap((input) =>
      input.kind === 'evidence' ? [input.value] : []
    )
    return { status: 'decided', outcome, evidence }
  }

  async authorizeDecision(
    context: ProjectPipelineOperationContext,
    policyRef: string,
    input: {
      candidateSelectionKey: string
      approval?: ApprovalRule
      outcome: string
      evidence: ProjectPipelineEvidenceRef[]
    }
  ): Promise<boolean> {
    const meta = policyByRef.get(policyRef)
    if (
      meta?.kind !== 'human_gate' ||
      !input.approval ||
      meta.candidateRoleKey !== input.candidateSelectionKey ||
      !meta.outcomes.includes(input.outcome)
    ) {
      return false
    }
    await this.assertEditableHumanProject(context)
    const proposal = context.inputs['proposal']
    if (
      proposal?.kind !== 'evidence' ||
      input.evidence.length === 0 ||
      input.evidence.some((ref) => sopDigest(ref) !== sopDigest(proposal.value))
    ) {
      return false
    }
    if (this.capabilities) {
      const graph = await this.capabilities
        .require(ProjectPipelinesRuntimeCapability)
        .graph(context, context.work.instanceId)
      const gateNode = graph.nodes.find((node) => node.id === context.work.nodeInstanceId)
      if (
        graph.historical ||
        graph.round.state !== 'active' ||
        gateNode?.projection.nodeKey !== meta.nodeKey ||
        gateNode.projection.state.freshness !== 'current'
      ) {
        return false
      }
    }
    return true
  }

  recordAcceptedAssistantResult(
    context: ProjectPipelineAssistantContext,
    operationRef: string,
    summary: string,
    outcome?: string
  ): ProjectPipelineEvidenceRef {
    const meta = workByOperationRef.get(operationRef)
    if (!meta || meta.kind !== 'assistant') {
      throw new ConflictException(`BOM_SOP_UNKNOWN_ASSISTANT_OPERATION:${operationRef}`)
    }
    return this.storeReceipt(context, meta, { summary, outcome }).ref
  }

  private storeReceipt(
    context: ProjectPipelineOperationContext,
    meta: BomSopWorkNodeMeta,
    payload: { summary: string; outcome?: string }
  ): StoredSopReceipt {
    const normalizedInputDigest = HASH_RE.test(context.work.inputDigest)
      ? context.work.inputDigest
      : sopDigest(context.work.inputDigest)
    const output = bomSopWorkOutputSchema.parse({
      sopKey: meta.sopKey,
      nodeKey: meta.nodeKey,
      projectId: context.projectId,
      roundId: context.work.roundId,
      generation: context.work.generation,
      operationId: context.work.operationId,
      inputDigest: normalizedInputDigest,
      ...(payload.outcome ? { outcome: payload.outcome } : {}),
      summary: payload.summary
    })
    const digest = sopDigest(output)
    const ref: ProjectPipelineEvidenceRef = {
      objectKey: context.subjects[0]?.objectKey ?? `${context.projectId}/${meta.nodeKey}`,
      version: context.work.operationId,
      schemaRef: meta.resultSchemaRef,
      resolverRef: BOM_SOP_EVIDENCE_REF,
      digest,
      producerOperationId: context.work.operationId
    }
    const stored: StoredSopReceipt = {
      projectId: context.projectId,
      tenantId: context.actor.tenantId,
      organizationId: context.actor.organizationId ?? null,
      operationId: context.work.operationId,
      inputDigest: context.work.inputDigest,
      roundId: context.work.roundId,
      generation: context.work.generation,
      nodeKey: meta.nodeKey,
      ref,
      output
    }
    this.receipts.set(receiptStorageKey(context, context.work.operationId), stored)
    return stored
  }

  private assertReceiptMatchesWork(
    existing: StoredSopReceipt,
    context: ProjectPipelineOperationContext,
    meta: BomSopWorkNodeMeta
  ) {
    if (
      existing.nodeKey !== meta.nodeKey ||
      existing.roundId !== context.work.roundId ||
      existing.generation !== context.work.generation ||
      existing.inputDigest !== context.work.inputDigest ||
      existing.projectId !== context.projectId ||
      existing.tenantId !== context.actor.tenantId ||
      existing.organizationId !== (context.actor.organizationId ?? null)
    ) {
      throw new ConflictException('BOM_SOP_RECEIPT_CONFLICT')
    }
  }

  private readRouteHint(rawContext: ProjectPipelineJsonValue): string | undefined {
    if (!rawContext || typeof rawContext !== 'object' || Array.isArray(rawContext)) return undefined
    const value = (rawContext as Record<string, unknown>)['routeHint']
    return typeof value === 'string' && value.trim() ? value.trim() : undefined
  }
}
