import { createHash } from 'node:crypto'
import { ConflictException, ForbiddenException, Inject, Injectable, Optional } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import type { DataSource, Repository } from 'typeorm'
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
import { lifecycleScopeKey } from '../application/core/scope'
import type { LifecycleScope } from '../domain/types'
import {
  BOM_SOP_EVIDENCE_REF,
  BOM_SOP_POLICIES,
  BOM_SOP_SUBJECT_REF,
  BOM_SOP_WORK_NODES,
  type BomSopPolicyMeta,
  type BomSopWorkNodeMeta
} from './definition'
import { BomSopReceiptEntity } from './sop-receipt.entity'

const HASH_RE = /^[a-f0-9]{64}$/
const SUBMIT_SOP_WORK_TOOL_NAME = 'bom_lifecycle_submit_sop_work'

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
  projectId: z.string().min(1).max(160),
  roundId: z.string().min(1).max(160),
  generation: z.number().int().positive(),
  operationId: z.string().min(1).max(160),
  inputDigest: z.string().regex(HASH_RE),
  outcome: z.string().min(1).max(80).optional(),
  summary: z.string().min(1).max(1000)
}).strict()

export type BomSopWorkOutput = z.infer<typeof bomSopWorkOutputSchema>

export interface SubmitAssistantWorkInput {
  scope: LifecycleScope
  operationId: string
  summary: string
  outcome?: string
  projectId?: string
  executionId?: string
}

export interface SubmitAssistantWorkResult {
  ref: ProjectPipelineEvidenceRef
  output: BomSopWorkOutput
  replayed: boolean
}

interface StoredSopReceipt {
  id?: string
  tenantId: string
  organizationId: string | null
  scopeKey: string
  projectId: string
  operationId: string
  sopKey: string
  operationRef: string
  nodeKey: string
  kind: 'assistant' | 'service'
  status: 'pending' | 'accepted'
  roundId: string
  generation: number
  inputDigest: string
  subjectObjectKey: string | null
  executorXpertId: string | null
  executorExecutionId: string | null
  allowedOutcomes: string[] | null
  evidenceRef: ProjectPipelineEvidenceRef | null
  output: BomSopWorkOutput | null
  createdById?: string
  xpertId?: string
  conversationId?: string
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

function contextScopeKey(context: ProjectPipelineContext): string {
  return lifecycleScopeKey({
    tenantId: context.actor.tenantId,
    organizationId: context.actor.organizationId ?? undefined
  })
}

function mapKey(scopeKey: string, projectId: string, operationId: string): string {
  return `${scopeKey}:${projectId}:${operationId}`
}

function entityToRecord(entity: BomSopReceiptEntity): StoredSopReceipt {
  return {
    id: entity.id,
    tenantId: entity.tenantId ?? '',
    organizationId: entity.organizationId ?? null,
    scopeKey: entity.scopeKey,
    projectId: entity.projectId,
    operationId: entity.operationId,
    sopKey: entity.sopKey,
    operationRef: entity.operationRef,
    nodeKey: entity.nodeKey,
    kind: entity.kind,
    status: entity.status,
    roundId: entity.roundId,
    generation: entity.generation,
    inputDigest: entity.inputDigest,
    subjectObjectKey: entity.subjectObjectKey ?? null,
    executorXpertId: entity.executorXpertId ?? null,
    executorExecutionId: entity.executorExecutionId ?? null,
    allowedOutcomes: entity.allowedOutcomes ?? null,
    evidenceRef: entity.evidenceRef ?? null,
    output: entity.output ?? null,
    createdById: entity.createdById,
    xpertId: entity.xpertId,
    conversationId: entity.conversationId
  }
}

function buildReceiptPayload(
  record: {
    sopKey: string
    nodeKey: string
    projectId: string
    roundId: string
    generation: number
    operationId: string
    inputDigest: string
    subjectObjectKey: string | null
    resultSchemaRef: string
  },
  payload: { summary: string; outcome?: string }
): { ref: ProjectPipelineEvidenceRef; output: BomSopWorkOutput } {
  const normalizedInputDigest = HASH_RE.test(record.inputDigest)
    ? record.inputDigest
    : sopDigest(record.inputDigest)
  const output = bomSopWorkOutputSchema.parse({
    sopKey: record.sopKey,
    nodeKey: record.nodeKey,
    projectId: record.projectId,
    roundId: record.roundId,
    generation: record.generation,
    operationId: record.operationId,
    inputDigest: normalizedInputDigest,
    ...(payload.outcome ? { outcome: payload.outcome } : {}),
    summary: payload.summary
  })
  const digest = sopDigest(output)
  const ref: ProjectPipelineEvidenceRef = {
    objectKey: record.subjectObjectKey ?? `${record.projectId}/${record.nodeKey}`,
    version: record.operationId,
    schemaRef: record.resultSchemaRef,
    resolverRef: BOM_SOP_EVIDENCE_REF,
    digest,
    producerOperationId: record.operationId
  }
  return { ref, output }
}

const workByOperationRef = new Map<string, BomSopWorkNodeMeta>(
  BOM_SOP_WORK_NODES.map((meta) => [meta.operationRef, meta])
)

const policyByRef = new Map<string, BomSopPolicyMeta>(
  BOM_SOP_POLICIES.map((meta) => [meta.policyRef, meta])
)

@Injectable()
export class BomSopPipelineService {
  // In-memory fallback used only in isolated unit tests without a TypeORM DataSource.
  private readonly fallbackReceipts = new Map<string, StoredSopReceipt>()

  constructor(
    @Optional() @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly capabilities?: RuntimeCapabilityRegistry,
    @Optional() @InjectDataSource()
    private readonly dataSource?: DataSource
  ) {}

  private receiptRepo(): Repository<BomSopReceiptEntity> | undefined {
    return this.dataSource?.getRepository(BomSopReceiptEntity)
  }

  private async findReceiptByProjectAndOp(
    scopeKey: string,
    projectId: string,
    operationId: string
  ): Promise<StoredSopReceipt | null> {
    const repo = this.receiptRepo()
    if (repo) {
      const entity = await repo.findOne({ where: { scopeKey, projectId, operationId } })
      return entity ? entityToRecord(entity) : null
    }
    return this.fallbackReceipts.get(mapKey(scopeKey, projectId, operationId)) ?? null
  }

  private async findReceiptByScopeAndOp(
    scopeKey: string,
    operationId: string
  ): Promise<StoredSopReceipt | null> {
    const repo = this.receiptRepo()
    if (repo) {
      if (typeof repo.find === 'function') {
        const rows = await repo.find({ where: { scopeKey, operationId }, take: 2 })
        if (rows.length > 1) {
          throw new ConflictException('BOM_SOP_OPERATION_AMBIGUOUS')
        }
        return rows[0] ? entityToRecord(rows[0]) : null
      }
      const entity = await repo.findOne({ where: { scopeKey, operationId } })
      return entity ? entityToRecord(entity) : null
    }
    const matches: StoredSopReceipt[] = []
    for (const record of this.fallbackReceipts.values()) {
      if (record.scopeKey === scopeKey && record.operationId === operationId) {
        matches.push(record)
      }
    }
    if (matches.length > 1) {
      throw new ConflictException('BOM_SOP_OPERATION_AMBIGUOUS')
    }
    return matches[0] ?? null
  }

  private async saveReceipt(record: StoredSopReceipt): Promise<StoredSopReceipt> {
    const repo = this.receiptRepo()
    if (repo) {
      const toEntity = (id?: string) =>
        repo.create({
          ...(id ? { id } : {}),
          tenantId: record.tenantId,
          organizationId: record.organizationId ?? undefined,
          scopeKey: record.scopeKey,
          createdById: record.createdById,
          xpertId: record.xpertId,
          conversationId: record.conversationId,
          projectId: record.projectId,
          operationId: record.operationId,
          sopKey: record.sopKey,
          operationRef: record.operationRef,
          nodeKey: record.nodeKey,
          kind: record.kind,
          status: record.status,
          roundId: record.roundId,
          generation: record.generation,
          inputDigest: record.inputDigest,
          subjectObjectKey: record.subjectObjectKey,
          executorXpertId: record.executorXpertId,
          executorExecutionId: record.executorExecutionId,
          allowedOutcomes: record.allowedOutcomes,
          evidenceRef: record.evidenceRef,
          output: record.output
        })
      try {
        const saved = await repo.save(toEntity(record.id))
        return entityToRecord(saved)
      } catch (error) {
        const errCode = (error as { code?: string })?.code
        const errMsg = error instanceof Error ? error.message : String(error)
        const isUniqueRace =
          !record.id &&
          (errCode === '23505' || errMsg.includes('bom_sop_pipeline_receipt_identity') || errMsg.includes('duplicate key'))
        if (!isUniqueRace) throw error
        const concurrent = await repo.findOne({
          where: { scopeKey: record.scopeKey, projectId: record.projectId, operationId: record.operationId }
        })
        if (!concurrent) throw error
        if (
          concurrent.sopKey !== record.sopKey ||
          concurrent.nodeKey !== record.nodeKey ||
          concurrent.kind !== record.kind ||
          concurrent.roundId !== record.roundId ||
          concurrent.generation !== record.generation ||
          concurrent.inputDigest !== record.inputDigest ||
          (concurrent.tenantId ?? '') !== record.tenantId ||
          (concurrent.organizationId ?? null) !== record.organizationId
        ) {
          throw new ConflictException('BOM_SOP_RECEIPT_CONFLICT')
        }
        if (concurrent.status === 'accepted' || record.status === 'pending') {
          return entityToRecord(concurrent)
        }
        const merged = await repo.save(toEntity(concurrent.id))
        return entityToRecord(merged)
      }
    }
    const stored: StoredSopReceipt = { ...record }
    this.fallbackReceipts.set(mapKey(record.scopeKey, record.projectId, record.operationId), stored)
    return stored
  }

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
    const stored = await this.findReceiptByProjectAndOp(
      contextScopeKey(context),
      context.projectId,
      ref.producerOperationId
    )
    if (
      !stored ||
      stored.status !== 'accepted' ||
      !stored.evidenceRef ||
      !stored.output ||
      stored.evidenceRef.objectKey !== ref.objectKey ||
      stored.evidenceRef.version !== ref.version ||
      stored.evidenceRef.schemaRef !== ref.schemaRef ||
      stored.evidenceRef.digest !== ref.digest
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

    const scopeKey = contextScopeKey(context)
    const allowedOutcomes = meta.downstreamRouterOutcomes ? [...meta.downstreamRouterOutcomes] : undefined
    const existing = await this.findReceiptByProjectAndOp(scopeKey, context.projectId, context.work.operationId)
    if (existing) {
      this.assertReceiptMatchesWork(existing, context, meta, true)
      if (existing.status !== 'accepted') {
        await this.saveReceipt({
          ...existing,
          subjectObjectKey: context.subjects[0]?.objectKey ?? existing.subjectObjectKey,
          executorXpertId: context.executor.xpertId,
          executorExecutionId: context.executor.executionId,
          allowedOutcomes: allowedOutcomes ?? null
        })
      }
    } else {
      await this.saveReceipt({
        tenantId: context.actor.tenantId,
        organizationId: context.actor.organizationId ?? null,
        scopeKey,
        projectId: context.projectId,
        operationId: context.work.operationId,
        sopKey: meta.sopKey,
        operationRef: meta.operationRef,
        nodeKey: meta.nodeKey,
        kind: 'assistant',
        status: 'pending',
        roundId: context.work.roundId,
        generation: context.work.generation,
        inputDigest: context.work.inputDigest,
        subjectObjectKey: context.subjects[0]?.objectKey ?? null,
        executorXpertId: context.executor.xpertId,
        executorExecutionId: context.executor.executionId,
        allowedOutcomes: allowedOutcomes ?? null,
        evidenceRef: null,
        output: null,
        createdById: context.actor.userId,
        xpertId: context.executor.xpertId,
        conversationId: context.executor.conversationId
      })
    }

    const outcomeInstruction = allowedOutcomes
      ? `，并从 [${allowedOutcomes.join(' | ')}] 中选择一个 outcome`
      : ''
    return {
      prompt: `${meta.sopKey} · ${meta.label.zh_Hans}。请仅依据当前项目受控资料与上游节点输出完成核验，并调用 ${SUBMIT_SOP_WORK_TOOL_NAME} 提交紧凑结构化回执（operationId="${context.work.operationId}"，附简洁 summary${outcomeInstruction}）；禁止绕过人工审批门禁或虚构外部系统写入。`,
      context: {
        sopKey: meta.sopKey,
        nodeKey: meta.nodeKey,
        stageKey: meta.stageKey,
        operationId: context.work.operationId,
        requiredTool: SUBMIT_SOP_WORK_TOOL_NAME,
        ...(allowedOutcomes ? { allowedOutcomes } : {})
      }
    }
  }

  async submitAssistantWork(input: SubmitAssistantWorkInput): Promise<SubmitAssistantWorkResult> {
    if (!input.scope?.tenantId) {
      throw new ForbiddenException('BOM_SOP_ACTOR_SCOPE_REQUIRED')
    }
    const scopeKey = lifecycleScopeKey(input.scope)
    const operationId = input.operationId.trim()
    const summary = input.summary.trim()
    const outcome = input.outcome?.trim() || undefined
    if (!operationId || !summary) {
      throw new ConflictException('BOM_SOP_RECEIPT_FIELDS_REQUIRED')
    }

    const existing = input.projectId
      ? await this.findReceiptByProjectAndOp(scopeKey, input.projectId, operationId)
      : await this.findReceiptByScopeAndOp(scopeKey, operationId)
    if (!existing) {
      throw new ConflictException('BOM_SOP_OPERATION_NOT_PREPARED')
    }
    if (existing.kind !== 'assistant') {
      throw new ConflictException('BOM_SOP_OPERATION_NOT_ASSISTANT')
    }
    if (input.projectId && existing.projectId !== input.projectId) {
      throw new ForbiddenException('BOM_SOP_PROJECT_MISMATCH')
    }
    if (
      (existing.executorXpertId && input.scope.xpertId && existing.executorXpertId !== input.scope.xpertId) ||
      (existing.executorExecutionId && input.executionId && existing.executorExecutionId !== input.executionId) ||
      (existing.conversationId && input.scope.conversationId && existing.conversationId !== input.scope.conversationId)
    ) {
      throw new ForbiddenException('BOM_SOP_EXECUTOR_MISMATCH')
    }
    if (existing.allowedOutcomes?.length) {
      if (!outcome || !existing.allowedOutcomes.includes(outcome)) {
        throw new ConflictException(`BOM_SOP_ROUTING_OUTCOME_REQUIRED:${existing.allowedOutcomes.join('|')}`)
      }
    }
    if (existing.status === 'accepted' && existing.output && existing.evidenceRef) {
      if (existing.output.summary === summary && (existing.output.outcome ?? undefined) === outcome) {
        return { ref: existing.evidenceRef, output: existing.output, replayed: true }
      }
      throw new ConflictException('BOM_SOP_RECEIPT_ALREADY_ACCEPTED')
    }

    const meta = workByOperationRef.get(existing.operationRef)
    if (!meta || meta.kind !== 'assistant') {
      throw new ConflictException(`BOM_SOP_UNKNOWN_ASSISTANT_OPERATION:${existing.operationRef}`)
    }
    const { ref, output } = buildReceiptPayload(
      {
        sopKey: existing.sopKey,
        nodeKey: existing.nodeKey,
        projectId: existing.projectId,
        roundId: existing.roundId,
        generation: existing.generation,
        operationId: existing.operationId,
        inputDigest: existing.inputDigest,
        subjectObjectKey: existing.subjectObjectKey,
        resultSchemaRef: meta.resultSchemaRef
      },
      { summary, outcome }
    )
    await this.saveReceipt({
      ...existing,
      status: 'accepted',
      evidenceRef: ref,
      output,
      createdById: input.scope.userId ?? existing.createdById,
      xpertId: input.scope.xpertId ?? existing.xpertId,
      conversationId: input.scope.conversationId ?? existing.conversationId
    })
    return { ref, output, replayed: false }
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
    const existing = await this.findReceiptByProjectAndOp(
      contextScopeKey(context),
      context.projectId,
      context.work.operationId
    )
    if (!existing || existing.status !== 'accepted' || !existing.evidenceRef) return null
    this.assertReceiptMatchesWork(existing, context, meta, true)
    return { result: existing.evidenceRef }
  }

  async reconcileAssistantWork(
    context: ProjectPipelineAssistantContext,
    operationRef: string
  ): Promise<Record<string, ProjectPipelineEvidenceRef> | null> {
    for (const subject of context.subjects) {
      if (!(await this.checkCurrentSubject(context, subject))) {
        throw new ConflictException('BOM_SOP_SUBJECT_SUPERSEDED')
      }
    }
    return this.collectAssistantWork(context, operationRef)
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
    const existing = await this.findReceiptByProjectAndOp(
      contextScopeKey(context),
      context.projectId,
      context.work.operationId
    )
    if (existing && existing.status === 'accepted' && existing.evidenceRef) {
      this.assertReceiptMatchesWork(existing, context, meta)
      return {
        status: 'succeeded',
        receiptKey: context.work.operationId,
        outputs: { result: existing.evidenceRef }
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

    const stored = await this.storeAcceptedReceipt(context, meta, {
      outcome,
      summary: `${meta.label.zh_Hans}（受控回执，不触发外部 ERP/MES 写入）`
    })
    return {
      status: 'succeeded',
      receiptKey: context.work.operationId,
      outputs: { result: stored.evidenceRef! }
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
    const existing = await this.findReceiptByProjectAndOp(contextScopeKey(context), context.projectId, lookupId)
    if (!existing || existing.status !== 'accepted' || !existing.evidenceRef) {
      return { status: 'unknown', receiptKey: lookupId }
    }
    this.assertReceiptMatchesWork(existing, context, meta)
    return {
      status: 'succeeded',
      receiptKey: lookupId,
      outputs: { result: existing.evidenceRef }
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

    let outcome: string | undefined
    const scopeKey = contextScopeKey(context)
    for (const input of Object.values(context.inputs)) {
      if (input.kind !== 'evidence' || input.value.resolverRef !== BOM_SOP_EVIDENCE_REF || !input.value.producerOperationId) {
        continue
      }
      const stored = await this.findReceiptByProjectAndOp(scopeKey, context.projectId, input.value.producerOperationId)
      if (!stored || stored.status !== 'accepted' || !stored.evidenceRef || !stored.output) {
        continue
      }
      if (
        stored.evidenceRef.objectKey !== input.value.objectKey ||
        stored.evidenceRef.version !== input.value.version ||
        stored.evidenceRef.schemaRef !== input.value.schemaRef ||
        stored.evidenceRef.digest !== input.value.digest
      ) {
        throw new ForbiddenException('BOM_SOP_EVIDENCE_INVALID')
      }
      if (stored.output.outcome && meta.outcomes.includes(stored.output.outcome)) {
        outcome = stored.output.outcome
        break
      }
    }

    if (!outcome) {
      const routeHint = this.readRouteHint(context.context)
      outcome = routeHint && meta.outcomes.includes(routeHint) ? routeHint : undefined
    }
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

  private async storeAcceptedReceipt(
    context: ProjectPipelineOperationContext,
    meta: BomSopWorkNodeMeta,
    payload: { summary: string; outcome?: string }
  ): Promise<StoredSopReceipt> {
    const scopeKey = contextScopeKey(context)
    const existing = await this.findReceiptByProjectAndOp(scopeKey, context.projectId, context.work.operationId)
    const subjectObjectKey = context.subjects[0]?.objectKey ?? existing?.subjectObjectKey ?? null
    const { ref, output } = buildReceiptPayload(
      {
        sopKey: meta.sopKey,
        nodeKey: meta.nodeKey,
        projectId: context.projectId,
        roundId: context.work.roundId,
        generation: context.work.generation,
        operationId: context.work.operationId,
        inputDigest: context.work.inputDigest,
        subjectObjectKey,
        resultSchemaRef: meta.resultSchemaRef
      },
      payload
    )
    const executor = (context as Partial<ProjectPipelineAssistantContext>).executor
    return this.saveReceipt({
      ...(existing?.id ? { id: existing.id } : {}),
      tenantId: context.actor.tenantId,
      organizationId: context.actor.organizationId ?? null,
      scopeKey,
      projectId: context.projectId,
      operationId: context.work.operationId,
      sopKey: meta.sopKey,
      operationRef: meta.operationRef,
      nodeKey: meta.nodeKey,
      kind: meta.kind,
      status: 'accepted',
      roundId: context.work.roundId,
      generation: context.work.generation,
      inputDigest: context.work.inputDigest,
      subjectObjectKey,
      executorXpertId: executor?.xpertId ?? existing?.executorXpertId ?? null,
      executorExecutionId: executor?.executionId ?? existing?.executorExecutionId ?? null,
      allowedOutcomes: meta.downstreamRouterOutcomes ? [...meta.downstreamRouterOutcomes] : existing?.allowedOutcomes ?? null,
      evidenceRef: ref,
      output,
      createdById: context.actor.userId,
      xpertId: executor?.xpertId ?? existing?.xpertId,
      conversationId: executor?.conversationId ?? existing?.conversationId
    })
  }

  private assertReceiptMatchesWork(
    existing: StoredSopReceipt,
    context: ProjectPipelineOperationContext,
    meta: BomSopWorkNodeMeta,
    checkExecutor = false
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
    if (checkExecutor) {
      const executor = (context as Partial<ProjectPipelineAssistantContext>).executor
      if (
        (existing.executorXpertId && executor?.xpertId && existing.executorXpertId !== executor.xpertId) ||
        (existing.executorExecutionId && executor?.executionId && existing.executorExecutionId !== executor.executionId)
      ) {
        throw new ConflictException('BOM_SOP_RECEIPT_CONFLICT')
      }
    }
  }

  private readRouteHint(rawContext: ProjectPipelineJsonValue): string | undefined {
    if (!rawContext || typeof rawContext !== 'object' || Array.isArray(rawContext)) return undefined
    const value = (rawContext as Record<string, unknown>)['routeHint']
    return typeof value === 'string' && value.trim() ? value.trim() : undefined
  }
}
