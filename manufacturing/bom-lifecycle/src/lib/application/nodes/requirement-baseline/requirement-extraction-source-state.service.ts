import { Injectable } from '@nestjs/common'
import type { EntityManager } from 'typeorm'
import { DomainRuleViolation } from '../../../domain/errors'
import type { LifecycleScope } from '../../../domain/types'
import {
  LifecycleSourceDocumentEntity,
  RequirementExtractionRunEntity,
  RequirementExtractionSourceEntity
} from '../../../infrastructure/entities'
import { scopedColumns, scopedWhere } from '../../core/scope'

@Injectable()
export class RequirementExtractionSourceStateService {
  async begin(
    manager: EntityManager,
    run: RequirementExtractionRunEntity,
    source: LifecycleSourceDocumentEntity,
    changeSummary: string,
    scope: LifecycleScope
  ) {
    const existing = await this.find(manager, run.id, source.id, scope)
    if (existing) return existing

    const repository = manager.getRepository(RequirementExtractionSourceEntity)
    const entity = repository.create({
      ...scopedColumns(scope),
      runId: run.id,
      caseId: run.caseId,
      baselineId: run.baselineId,
      sourceDocumentId: source.id,
      sourceName: source.name,
      status: 'collecting',
      observationCount: 0,
      retrievalAttemptCount: 0,
      successfulRetrievalCount: 0,
      searchedRequirementKeys: [],
      gapSearchAttemptCount: 0,
      gapSearchRequirementKeys: [],
      changeSummary
    })
    try {
      await repository.insert(entity)
    } catch (error) {
      if (!uniqueConstraintViolation(error)) throw error
    }
    return this.require(manager, run.id, source.id, scope)
  }

  find(manager: EntityManager, runId: string, sourceDocumentId: string, scope: LifecycleScope) {
    return manager.getRepository(RequirementExtractionSourceEntity).findOne({
      where: scopedWhere<RequirementExtractionSourceEntity>(scope, { runId, sourceDocumentId })
    })
  }

  list(manager: EntityManager, runId: string, scope: LifecycleScope) {
    return manager.getRepository(RequirementExtractionSourceEntity).find({
      where: scopedWhere<RequirementExtractionSourceEntity>(scope, { runId }),
      order: { createdAt: 'ASC', id: 'ASC' }
    })
  }

  async require(manager: EntityManager, runId: string, sourceDocumentId: string, scope: LifecycleScope) {
    const state = await this.find(manager, runId, sourceDocumentId, scope)
    if (!state) throw new DomainRuleViolation('source_not_started', 'Search the exact governed source before saving observations')
    return state
  }

  async requireSearchable(manager: EntityManager, runId: string, sourceDocumentId: string, scope: LifecycleScope) {
    const state = await this.require(manager, runId, sourceDocumentId, scope)
    if (state.status !== 'collecting' && state.status !== 'completed') {
      throw new DomainRuleViolation('source_not_searchable', 'A failed source cannot be searched in this extraction run')
    }
    return state
  }

  async updateObservationCount(
    manager: EntityManager,
    runId: string,
    sourceDocumentId: string,
    observationCount: number,
    changeSummary: string,
    scope: LifecycleScope
  ) {
    const repository = manager.getRepository(RequirementExtractionSourceEntity)
    const state = await repository.findOne({
      where: scopedWhere<RequirementExtractionSourceEntity>(scope, { runId, sourceDocumentId }),
      lock: { mode: 'pessimistic_write' }
    })
    if (!state) throw new DomainRuleViolation('source_not_started', 'Search the exact governed source before saving observations for this source')
    if (state.status !== 'collecting' && state.status !== 'completed') {
      throw new DomainRuleViolation('source_not_collecting', 'The source is not accepting observations')
    }
    state.observationCount = observationCount
    state.changeSummary = changeSummary
    return repository.save(state)
  }

  async recordObservationWrite(
    manager: EntityManager,
    input: {
      runId: string
      sourceDocumentId: string
      observationCount: number
      finalizeSource: boolean
      changeSummary: string
      scope: LifecycleScope
    }
  ) {
    let state = await this.updateObservationCount(
      manager,
      input.runId,
      input.sourceDocumentId,
      input.observationCount,
      input.changeSummary,
      input.scope
    )
    if (input.finalizeSource) {
      state = await this.complete(manager, input)
    }
    return state
  }

  async recordRetrieval(
    manager: EntityManager,
    input: {
      runId: string
      sourceDocumentId: string
      requirementKeys: string[]
      successful: boolean
      gapPass: boolean
      changeSummary: string
      scope: LifecycleScope
    }
  ) {
    const repository = manager.getRepository(RequirementExtractionSourceEntity)
    const state = await repository.findOne({
      where: scopedWhere<RequirementExtractionSourceEntity>(input.scope, {
        runId: input.runId,
        sourceDocumentId: input.sourceDocumentId
      }),
      lock: { mode: 'pessimistic_write' }
    })
    if (!state) throw new DomainRuleViolation('source_not_started', 'Exact-source retrieval did not initialize source extraction')
    state.retrievalAttemptCount += 1
    state.successfulRetrievalCount += input.successful ? 1 : 0
    state.searchedRequirementKeys = input.successful
      ? mergeKeys(state.searchedRequirementKeys, input.requirementKeys)
      : state.searchedRequirementKeys
    if (input.gapPass) {
      state.gapSearchAttemptCount += 1
      state.gapSearchRequirementKeys = input.successful
        ? mergeKeys(state.gapSearchRequirementKeys, input.requirementKeys)
        : state.gapSearchRequirementKeys
    }
    state.changeSummary = input.changeSummary
    state.lastRetrievalAt = new Date()
    return repository.save(state)
  }

  async complete(
    manager: EntityManager,
    input: {
      runId: string
      sourceDocumentId: string
      observationCount: number
      changeSummary: string
      scope: LifecycleScope
    }
  ) {
    const repository = manager.getRepository(RequirementExtractionSourceEntity)
    const state = await this.require(manager, input.runId, input.sourceDocumentId, input.scope)
    if (state.status === 'completed' || state.status === 'failed') return state

    const completedAt = new Date()
    const result = await repository.update(
      scopedWhere<RequirementExtractionSourceEntity>(input.scope, {
        id: state.id,
        status: 'collecting'
      }),
      {
        status: 'completed',
        observationCount: input.observationCount,
        changeSummary: input.changeSummary,
        completedAt
      }
    )
    if (!result.affected) return this.require(manager, input.runId, input.sourceDocumentId, input.scope)
    return {
      ...state,
      status: 'completed' as const,
      observationCount: input.observationCount,
      changeSummary: input.changeSummary,
      completedAt
    }
  }

  async fail(
    manager: EntityManager,
    input: {
      runId: string
      sourceDocumentId: string
      errorCode: string
      message: string
      changeSummary: string
      scope: LifecycleScope
    }
  ) {
    const repository = manager.getRepository(RequirementExtractionSourceEntity)
    const state = await this.require(manager, input.runId, input.sourceDocumentId, input.scope)
    if (state.status === 'completed' || state.status === 'failed') return state

    const completedAt = new Date()
    const result = await repository.update(
      scopedWhere<RequirementExtractionSourceEntity>(input.scope, {
        id: state.id,
        status: 'collecting'
      }),
      {
        status: 'failed',
        errorCode: input.errorCode,
        errorMessage: input.message.slice(0, 2000),
        changeSummary: input.changeSummary,
        completedAt
      }
    )
    if (!result.affected) return this.require(manager, input.runId, input.sourceDocumentId, input.scope)
    return {
      ...state,
      status: 'failed' as const,
      errorCode: input.errorCode,
      errorMessage: input.message.slice(0, 2000),
      changeSummary: input.changeSummary,
      completedAt
    }
  }
}

function mergeKeys(current: string[], incoming: string[]) {
  return [...new Set([...current, ...incoming].map((key) => key.trim()).filter(Boolean))].sort()
}

function uniqueConstraintViolation(error: unknown) {
  if (!error || typeof error !== 'object' || Array.isArray(error)) return false
  const value = error as { code?: unknown; errno?: unknown; driverError?: unknown }
  if (value.code === '23505' || value.code === 'SQLITE_CONSTRAINT' || value.errno === 1062) return true
  if (!value.driverError || typeof value.driverError !== 'object' || Array.isArray(value.driverError)) return false
  const driverError = value.driverError as { code?: unknown; errno?: unknown }
  return driverError.code === '23505' || driverError.code === 'SQLITE_CONSTRAINT' || driverError.errno === 1062
}
