import type { DataSource } from 'typeorm'
import type { AgentMiddlewareAssistantTaskApi, RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { LifecycleAgentExecutionEntity, LifecycleCaseEntity } from '../../../../infrastructure/entities'
import { CaseAgentDispatchService } from '../case-agent-dispatch.service'
import type { CaseProjectService } from '../case-project.service'

/** Lightweight store for caller unit tests; concurrency and rollback require the PostgreSQL suite. */
export function caseDispatchFixture(api: Pick<AgentMiddlewareAssistantTaskApi, 'startTask'>, observer?: object) {
  const rows = new Map<string, LifecycleAgentExecutionEntity>()
  const observed = (observer as { getRepository?: () => { create?: (value: unknown) => unknown; save?: (value: unknown) => Promise<unknown> } })?.getRepository?.()
  const repository = {
    create(value: Partial<LifecycleAgentExecutionEntity>) { observed?.create?.(value); return value },
    async save(value: LifecycleAgentExecutionEntity) {
      value.id ??= `intent-${rows.size + 1}`
      rows.set(value.id, value)
      await observed?.save?.(value)
      return value
    },
    async findOne({ where }: { where: Partial<LifecycleAgentExecutionEntity> }) {
      return [...rows.values()].find(row => where.id ? row.id === where.id : row.caseId === where.caseId && row.requestId === where.requestId)
    },
    async findOneOrFail(input: { where: Partial<LifecycleAgentExecutionEntity> }) {
      const row = await this.findOne(input)
      if (!row) throw new Error('Missing fixture execution')
      return row
    }
  }
  const manager = { queryRunner: { isTransactionActive: true }, create: (_entity: unknown, value: unknown) => value,
    save: async (_entity: unknown, value: unknown) => value,
    getRepository: (entity: unknown) => entity === LifecycleCaseEntity
    ? { findOne: async () => ({ revision: 7, workspaceProjectId: 'case-project', projectProvisioningStatus: 'ready' }),
        findOneByOrFail: async () => ({ workspaceProjectId: 'case-project' }) }
    : repository }
  const dataSource = { transaction: (callback: (value: typeof manager) => Promise<unknown>) => callback(manager) }
  return new CaseAgentDispatchService(dataSource as unknown as DataSource, {
    executionProject: async () => 'case-project', synchronizePipeline: async () => ({ projectId: 'case-project' })
  } as unknown as CaseProjectService, { require: () => api } as unknown as RuntimeCapabilityRegistry)
}
