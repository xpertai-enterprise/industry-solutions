import { Injectable, Optional } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, type Repository } from 'typeorm'
import type { AgentMiddlewareAssistantTaskResult } from '@xpert-ai/plugin-sdk'
import type { LifecycleScope } from '../../../domain/types'
import {
  SuperBomDrawingTrialExecutionEntity,
  type SuperBomDrawingTrialResultStatus,
  type SuperBomDrawingTrialTaskStatus
} from '../../../infrastructure/entities'
import { scopedColumns, scopedWhere } from '../../core/scope'

@Injectable()
export class SuperBomDrawingTrialExecutionService {
  constructor(@Optional() @InjectDataSource() private readonly dataSource?: DataSource) {}

  async recordQueued(input: {
    trialId: string
    versionId: string
    featureKey: string
    sourceFileKey: string
    sourceFileName: string
    xpertId: string
    scope: LifecycleScope
  }) {
    if (!this.dataSource) return undefined
    const repository = this.repository()
    const entity = repository.create({
      ...scopedColumns(input.scope),
      trialId: input.trialId,
      versionId: input.versionId,
      featureKey: input.featureKey,
      sourceFileKey: input.sourceFileKey,
      sourceFileName: input.sourceFileName,
      xpertId: input.xpertId,
      status: 'queued'
    })
    return executionView(await repository.save(entity))
  }

  async updateTask(input: {
    trialId: string
    scope: LifecycleScope
    task: AgentMiddlewareAssistantTaskResult
    resultStatus?: SuperBomDrawingTrialResultStatus
    message?: string
    errorMessage?: string | null
  }) {
    return this.update(input.scope, input.trialId, {
      status: input.task.status,
      taskId: input.task.taskId,
      executionId: input.task.executionId,
      conversationId: input.task.conversationId,
      threadId: input.task.threadId,
      resultStatus: input.resultStatus,
      message: input.message,
      errorMessage: input.errorMessage ?? input.task.errorMessage
    })
  }

  async update(inputScope: LifecycleScope, trialId: string, patch: {
    status?: SuperBomDrawingTrialTaskStatus
    taskId?: string
    executionId?: string
    conversationId?: string
    threadId?: string
    resultStatus?: SuperBomDrawingTrialResultStatus
    message?: string
    errorMessage?: string | null
  }) {
    if (!this.dataSource) return undefined
    const repository = this.repository()
    const entity = await repository.findOne({
      where: scopedWhere<SuperBomDrawingTrialExecutionEntity>(inputScope, { trialId })
    })
    if (!entity) return undefined

    const terminal = isTerminal(entity.status)
    if (patch.status && (!terminal || isTerminal(patch.status))) entity.status = patch.status
    entity.taskId = patch.taskId ?? entity.taskId
    entity.executionId = patch.executionId ?? entity.executionId
    entity.conversationId = patch.conversationId ?? entity.conversationId
    entity.threadId = patch.threadId ?? entity.threadId
    entity.resultStatus = patch.resultStatus ?? entity.resultStatus
    entity.message = patch.message ?? entity.message
    if (patch.errorMessage !== undefined) entity.errorMessage = patch.errorMessage ?? undefined
    if (isTerminal(entity.status)) entity.completedAt ??= new Date()
    return executionView(await repository.save(entity))
  }

  async find(scope: LifecycleScope, trialId: string) {
    if (!this.dataSource) return undefined
    const entity = await this.repository().findOne({
      where: scopedWhere<SuperBomDrawingTrialExecutionEntity>(scope, { trialId })
    })
    return entity ? executionView(entity) : undefined
  }

  async list(input: {
    versionId: string
    featureKey: string
    scope: LifecycleScope
    limit?: number
  }) {
    if (!this.dataSource) return []
    const take = Math.min(50, Math.max(1, input.limit ?? 12))
    const entities = await this.repository().find({
      where: scopedWhere<SuperBomDrawingTrialExecutionEntity>(input.scope, {
        versionId: input.versionId,
        featureKey: input.featureKey
      }),
      order: { createdAt: 'DESC', id: 'DESC' },
      take
    })
    return entities.reverse().map(executionView)
  }

  private repository(): Repository<SuperBomDrawingTrialExecutionEntity> {
    return this.dataSource!.getRepository(SuperBomDrawingTrialExecutionEntity)
  }
}

export type SuperBomDrawingTrialExecutionView = ReturnType<typeof executionView>

function executionView(entity: SuperBomDrawingTrialExecutionEntity) {
  return {
    id: entity.id,
    trialId: entity.trialId,
    versionId: entity.versionId,
    featureKey: entity.featureKey,
    sourceFileName: entity.sourceFileName,
    taskId: entity.taskId ?? null,
    executionId: entity.executionId ?? null,
    conversationId: entity.conversationId ?? null,
    threadId: entity.threadId ?? null,
    status: entity.status,
    resultStatus: entity.resultStatus ?? null,
    message: entity.message ?? null,
    errorMessage: entity.errorMessage ?? null,
    startedAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
    completedAt: entity.completedAt?.toISOString() ?? null
  }
}

function isTerminal(status: SuperBomDrawingTrialTaskStatus) {
  return status === 'succeeded' || status === 'failed' || status === 'interrupted'
}
