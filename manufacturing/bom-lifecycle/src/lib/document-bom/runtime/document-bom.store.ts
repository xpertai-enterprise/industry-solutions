import { stageFeatureDispatch } from '../evolution/feature-dispatch-outbox'
import { stageReferenceMatch } from './reference-match-outbox'
import { appendCasePipelineRefresh } from '../../integration/project-pipeline/bom-pipeline-refresh'
import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { createHash } from 'node:crypto'
import { DataSource, type EntityManager } from 'typeorm'
import { z } from 'zod/v3'
import { DomainRuleViolation } from '../../domain/errors'
import type { JsonObject, LifecycleScope } from '../../domain/types'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity } from '../../infrastructure/entities'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import { DOCUMENT_BLUEPRINT_VERSIONS } from '../blueprints'
import { documentJsonSchema, type DocumentActor, type DocumentArtifactKind, type DocumentMutation, type DocumentMutationReceipt } from './contracts'
import { DocumentBomArtifactEntity, DocumentBomCaseEntity, DocumentBomOperationEntity, LifecycleCaseProductEntity, ProductIntakeTaskEntity } from './document-bom.entities'
import { isDocumentCaseComplete } from './case-progress'

import { DOCUMENT_BOM_INTAKE_FEATURE, DOCUMENT_BOM_ENGINEERING_FEATURE, DOCUMENT_STAGE_ACTIONS } from './capability-contracts'
export { DOCUMENT_BOM_INTAKE_FEATURE, DOCUMENT_BOM_ENGINEERING_FEATURE } from './capability-contracts'
export const DOCUMENT_HUMAN_ACTIONS = new Set(['request_feature_revision', 'submit_rule_feedback', 'resolve_requirement_gap', 'generate_bom_draft', 'edit_component_change', 'adopt_reference', 'review_plan_difference', 'accept_unknown_references', 'review_feature', 'review_conflict_experience', 'promote_requirement_gap', 'retry_feature_draft', 'dismiss_requirement_gap', 'publish_feature_change', 'reject_feature_change', 'adopt_feature_model', 'confirm_products', 'reset_products', 'confirm_features', 'approve_change_plan', 'confirm_reuse', 'lock_bom', 'reopen_product', 'remove_change_intent'])
DOCUMENT_HUMAN_ACTIONS.add('review_product_scope')
DOCUMENT_HUMAN_ACTIONS.add('correct_product_row')
DOCUMENT_HUMAN_ACTIONS.add('retry_source')
DOCUMENT_HUMAN_ACTIONS.add('delete_source')
const intakeActions = new Set(['create_case', 'upload_source', 'retry_source', 'delete_source', 'snapshot_source', 'upsert_product', 'correct_product_row', 'confirm_products', 'reset_products', 'review_product_scope'])
export function assertDocumentAuthority(actor: DocumentActor, action: string) {
  if (!actor.scope.tenantId || !actor.scope.organizationId || !actor.scope.userId) throw new DomainRuleViolation('document_scope_required', 'Authenticated tenant, organization and user are required')
  const intake = intakeActions.has(action)
  const feature = intake ? DOCUMENT_BOM_INTAKE_FEATURE : DOCUMENT_BOM_ENGINEERING_FEATURE
  const role = intake ? 'Agent_InquiryEngineer' : 'Agent_BomEngineer'
  const orchestratorView = actor.agentKey === 'Agent_LifecycleOrchestrator' && actor.surface === 'view'
  if (!actor.features.includes(feature) || (!orchestratorView && actor.agentKey !== role)) throw new DomainRuleViolation('document_action_forbidden', 'This Assistant does not own the requested document capability')
  if (DOCUMENT_HUMAN_ACTIONS.has(action) && actor.surface !== 'view') throw new DomainRuleViolation('human_decision_required', 'This action requires an authenticated human View decision')
}

export function assertDocumentExecution(actor: DocumentActor, action: string, input: DocumentMutation) {
  if (actor.surface !== 'agent') return
  const execution = actor.execution
  if (!execution || execution.caseId !== input.caseId || (execution.nodeKey !== 'document-products' && execution.productLineId !== input.productLineId)) {
    throw new DomainRuleViolation('document_execution_scope_mismatch', 'Run this action through the Studio node for the exact Case and product')
  }
  if (!(DOCUMENT_STAGE_ACTIONS[execution.nodeKey] ?? []).some((key) => key === action)) {
    throw new DomainRuleViolation('document_execution_action_forbidden', 'This action is not allowed in the current execution node')
  }
}

export interface DocumentTransaction {
  manager: EntityManager; caseEntity: LifecycleCaseEntity; documentCase: DocumentBomCaseEntity;
  product?: LifecycleCaseProductEntity; actor: DocumentActor
}

@Injectable()
export class DocumentBomStore {
  constructor(@InjectDataSource() readonly dataSource: DataSource) {}

  async requireCase(manager: EntityManager, caseId: string, scope: LifecycleScope, lock = false) {
    const entity = await manager.getRepository(LifecycleCaseEntity).findOne({ where: scopedWhere<LifecycleCaseEntity>(scope, { id: caseId }), ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) })
    if (!entity || !DOCUMENT_BLUEPRINT_VERSIONS.some((item) => item.templateKey === entity.flowTemplateKey && item.version === entity.flowTemplateVersion)) throw new DomainRuleViolation('document_case_not_found', 'Document BOM Case was not found')
    const documentCase = await manager.getRepository(DocumentBomCaseEntity).findOne({ where: scopedWhere<DocumentBomCaseEntity>(scope, { caseId }) })
    if (!documentCase) throw new DomainRuleViolation('document_case_not_initialized', 'Create this Case through Document BOM Studio')
    return { caseEntity: entity, documentCase }
  }

  async mutate<T extends DocumentMutation>(actor: DocumentActor, action: string, input: T, work: (tx: DocumentTransaction) => Promise<{ artifactId?: string; status?: string; changed?: boolean; planPatch?: DocumentMutationReceipt['planPatch']; featureBatch?: DocumentMutationReceipt['featureBatch']; componentSearch?: DocumentMutationReceipt['componentSearch'] }>): Promise<DocumentMutationReceipt> {
    assertDocumentAuthority(actor, action)
    assertDocumentExecution(actor, action, input)
    const managedAgentWrite = actor.surface === 'agent' && Boolean(actor.execution) && Boolean(actor.agentRequestHash)
    const inputHash = managedAgentWrite ? actor.agentRequestHash! : documentHash({ action, input })
    return this.dataSource.transaction(async (manager) => {
      const { caseEntity, documentCase } = await this.requireCase(manager, input.caseId, actor.scope, true)
      if (actor.surface === 'agent' && actor.execution?.nodeKey === 'document-products') {
        const task = await manager.getRepository(ProductIntakeTaskEntity).findOneBy(scopedWhere<ProductIntakeTaskEntity>(actor.scope, { caseId: input.caseId }))
        if (task && (task.status !== 'running' || task.state.executionOperationId !== actor.execution.operationId)) throw new DomainRuleViolation('product_intake_inactive', 'This product identification execution is no longer active')
      }
      const product = input.productLineId ? await manager.getRepository(LifecycleCaseProductEntity).findOne({ where: scopedWhere<LifecycleCaseProductEntity>(actor.scope, { id: input.productLineId, caseId: input.caseId }) }) : undefined
      if (input.productLineId && !product) throw new DomainRuleViolation('product_line_not_found', 'The product does not belong to this Case')
      const operationRepository = manager.getRepository(DocumentBomOperationEntity)
      // Agent operation IDs are execution-namespaced. Keep their identity stable when
      // an upsert goes from a new line to an existing product on a retry.
      const identity = { caseId: input.caseId, productScope: managedAgentWrite ? 'agent' : input.productLineId ?? 'case', operationId: input.operationId }
      const previous = await operationRepository.findOne({ where: scopedWhere<DocumentBomOperationEntity>(actor.scope, identity) })
      if (previous) {
        if (previous.inputHash !== inputHash || previous.action !== action) throw new DomainRuleViolation('operation_id_conflict', 'This operation id was already used for different input')
        return previous.receipt
      }
      if (actor.surface === 'agent') await assertActiveDocumentExecution(manager, actor)
      const revision = product?.revision ?? documentCase.revision
      if (!(['upsert_product', 'correct_product_row'].includes(action) && input.expectedRowRevision !== undefined) && revision !== input.expectedRevision)
        throw new DomainRuleViolation('document_revision_conflict', `Refresh before editing. Current revision is ${revision}`)
      if (product && ['locked', 'reused'].includes(product.phase) && action !== 'reopen_product') throw new DomainRuleViolation('product_result_immutable', 'Reopen the product explicitly before revising a completed result')
      const tx: DocumentTransaction = { manager, caseEntity, documentCase, product: product ?? undefined, actor }
      const result = await work(tx)
      await stageFeatureDispatch(tx, action, input, result.artifactId)
      if (action === 'confirm_features' && result.artifactId && tx.product)
        await stageReferenceMatch(tx, result.artifactId, documentHash({ confirmedFeatures: result.artifactId, productLineId: tx.product.id }))
      if (result.changed === false) {
        const receipt: DocumentMutationReceipt = { caseId: input.caseId, ...(tx.product ? { productLineId: tx.product.id } : {}), revision: tx.product?.revision ?? documentCase.revision, caseRevision: caseEntity.revision, status: result.status ?? 'unchanged', blockers: tx.product?.blockers ?? [], ...(result.artifactId ? { artifactId: result.artifactId } : {}), ...(result.planPatch ? { planPatch: result.planPatch } : {}), ...(result.featureBatch ? { featureBatch: result.featureBatch } : {}), ...(result.componentSearch ? { componentSearch: result.componentSearch } : {}) }
        await operationRepository.save(operationRepository.create({ ...scopedColumns(actor.scope), ...identity, productLineId: tx.product?.id, action, inputHash, actorAgentKey: actor.agentKey, surface: actor.surface, receipt }))
        await appendCasePipelineRefresh(manager, actor.scope, caseEntity)
        return receipt
      }
      if (tx.product) {
        tx.product.revision += 1
        await manager.getRepository(LifecycleCaseProductEntity).save(tx.product)
      }
      documentCase.revision += 1
      const products = await manager.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(actor.scope, { caseId: input.caseId }) })
      const complete = isDocumentCaseComplete(documentCase, products)
      documentCase.completedAt = complete ? documentCase.completedAt ?? new Date() : null
      caseEntity.revision += 1
      caseEntity.stage = complete ? 'closed' : products.some((item) => item.artifacts.match) ? 'bom_engineering' : 'evidence_processing'
      // Retain aggregate persistence semantics; Studio surfaces derive workflow progress from the products.
      caseEntity.status = complete ? 'locked' : 'reviewing'
      await manager.getRepository(DocumentBomCaseEntity).save(documentCase)
      await manager.getRepository(LifecycleCaseEntity).save(caseEntity)
      const receipt: DocumentMutationReceipt = { caseId: input.caseId, ...(tx.product ? { productLineId: tx.product.id } : {}), revision: tx.product?.revision ?? documentCase.revision, caseRevision: caseEntity.revision, status: result.status ?? tx.product?.phase ?? (complete ? 'completed' : 'active'), blockers: tx.product?.blockers ?? [], ...(result.artifactId ? { artifactId: result.artifactId } : {}), ...(result.planPatch ? { planPatch: result.planPatch } : {}), ...(result.featureBatch ? { featureBatch: result.featureBatch } : {}), ...(result.componentSearch ? { componentSearch: result.componentSearch } : {}) }
      await operationRepository.save(operationRepository.create({ ...scopedColumns(actor.scope), ...identity, productLineId: tx.product?.id, action, inputHash, actorAgentKey: actor.agentKey, surface: actor.surface, receipt }))
      await appendCasePipelineRefresh(manager, actor.scope, caseEntity)
      return receipt
    })
  }

  async artifact(tx: DocumentTransaction, kind: DocumentArtifactKind, payload: JsonObject) {
    const product = requireDocumentProduct(tx)
    const repository = tx.manager.getRepository(DocumentBomArtifactEntity)
    const count = await repository.count({ where: scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { caseId: product.caseId, productLineId: product.id, kind }) })
    return repository.save(repository.create({ ...scopedColumns(tx.actor.scope), caseId: product.caseId, productLineId: product.id, kind, revision: count + 1, payload, contentHash: documentHash(payload), inputArtifacts: { ...product.artifacts } }))
  }

  async requireArtifact(tx: DocumentTransaction, kind: DocumentArtifactKind, id?: string) {
    const product = requireDocumentProduct(tx)
    if (!id) throw new DomainRuleViolation('product_artifact_required', `${kind} must be prepared first`)
    const entity = await tx.manager.getRepository(DocumentBomArtifactEntity).findOne({ where: scopedWhere<DocumentBomArtifactEntity>(tx.actor.scope, { id, caseId: product.caseId, productLineId: product.id, kind }) })
    if (!entity) throw new DomainRuleViolation('product_artifact_not_found', 'The requested artifact does not belong to this product')
    return entity
  }
}

export async function assertActiveDocumentExecution(manager: EntityManager, actor: DocumentActor) {
  const scope = actor.execution
  if (!scope) throw new DomainRuleViolation('document_execution_scope_mismatch', 'A persisted document task is required')
  const execution = await manager.getRepository(LifecycleAgentExecutionEntity).findOne({
    where: scopedWhere<LifecycleAgentExecutionEntity>(actor.scope, { caseId: scope.caseId, operationId: scope.operationId }),
    lock: { mode: 'pessimistic_read' }
  })
  const pendingReceipt = execution?.status === 'unknown' && execution.errorMessage === 'dispatch_receipt_pending' &&
    !!actor.hostExecutionId && actor.hostExecutionId === execution.executionId
  if (!execution || execution.nodeKey !== scope.nodeKey || (execution.productLineId ?? undefined) !== scope.productLineId ||
    execution.agentKey !== actor.agentKey || (!['queued', 'running'].includes(execution.status) && !pendingReceipt) ||
    (actor.hostExecutionId && execution.executionId && actor.hostExecutionId !== execution.executionId)) {
    throw new DomainRuleViolation('document_execution_inactive', 'This document task is no longer authorized to write')
  }
}

export function requireDocumentProduct(tx: DocumentTransaction) {
  if (!tx.product) throw new DomainRuleViolation('product_line_required', 'An explicit productLineId is required')
  return tx.product
}
export function documentHash(value: object) { return createHash('sha256').update(stableDocumentJson(value)).digest('hex') }
function stableDocumentJson(value: object): string {
  const parsed = documentJsonSchema.parse(JSON.parse(JSON.stringify(value)))
  const stable = (item: import('../../domain/types').JsonValue): string => Array.isArray(item) ? `[${item.map(stable).join(',')}]` : item !== null && typeof item === 'object' ? `{${Object.keys(item).sort().map((key) => `${JSON.stringify(key)}:${stable(item[key])}`).join(',')}}` : JSON.stringify(item)
  return stable(parsed)
}
export const documentPayload = (value: object): JsonObject => z.record(documentJsonSchema).parse(JSON.parse(JSON.stringify(value)))
