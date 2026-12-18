import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { FindOperator, In, Repository } from 'typeorm'
import {
  QuickQuotationConfigurationFact,
  QuickQuotationProject
} from './quick-quotation.entities'
import type {
  ConfigurationFactDto,
  ConfigurationFactReviewDecision,
  ConfigurationFactSourceType,
  ConfigurationFactStatus,
  QuickQuotationEvidenceReference,
  QuickQuotationFactValue,
  QuickQuotationScope,
  SuperBomFeatureDefinitionDto
} from './quick-quotation.types'

const SQL_NULL = null as unknown as undefined

export interface UpsertConfigurationFactInput {
  key: string
  value: QuickQuotationFactValue
  sourceType?: ConfigurationFactSourceType
  sourceReference?: string
  status?: ConfigurationFactStatus
  confidence?: number
  evidence?: QuickQuotationEvidenceReference
  expectedRevision?: number
}

export interface ReviewConfigurationFactInput {
  decision: ConfigurationFactReviewDecision
  value?: QuickQuotationFactValue
  expectedRevision?: number
}

@Injectable()
export class QuickQuotationFactService {
  constructor(
    @InjectRepository(QuickQuotationProject)
    private readonly projectRepository: Repository<QuickQuotationProject>,
    @InjectRepository(QuickQuotationConfigurationFact)
    private readonly factRepository: Repository<QuickQuotationConfigurationFact>
  ) {}

  async countFactsBySourceReference(
    scope: QuickQuotationScope,
    projectId: string,
    sourceReference: FindOperator<string>
  ): Promise<number> {
    return this.factRepository.count({
      where: {
        ...scopeWhere(scope),
        projectId,
        sourceReference,
        status: In(['candidate', 'confirmed', 'conflict'])
      }
    })
  }

  async rejectFactsBySourceReference(
    scope: QuickQuotationScope,
    projectId: string,
    sourceReference: FindOperator<string>
  ): Promise<number> {
    return this.factRepository.manager.transaction(async (manager) => {
      const projectRepository = manager.getRepository(QuickQuotationProject)
      const factRepository = manager.getRepository(QuickQuotationConfigurationFact)
      const project = await requireEditableProject(projectRepository, scope, projectId, true)
      const facts = await factRepository.find({
        where: {
          ...scopeWhere(scope),
          projectId,
          sourceReference,
          status: In(['candidate', 'confirmed', 'conflict'])
        },
        lock: { mode: 'pessimistic_write' }
      })
      if (!facts.length) return 0
      const now = new Date()
      const keys = new Set<string>()
      for (const fact of facts) {
        fact.status = 'rejected'
        fact.reviewedById = scope.userId
        fact.reviewedAt = now
        fact.revision += 1
        keys.add(fact.key)
      }
      await factRepository.save(facts)
      for (const key of keys) await reconcileFactConflicts(factRepository, scope, projectId, key)
      await invalidateProject(projectRepository, scope, project)
      return facts.length
    })
  }

  async upsertFact(
    scope: QuickQuotationScope,
    projectId: string,
    input: UpsertConfigurationFactInput
  ): Promise<ConfigurationFactDto> {
    const savedId = await this.factRepository.manager.transaction(async (manager) => {
      const projectRepository = manager.getRepository(QuickQuotationProject)
      const factRepository = manager.getRepository(QuickQuotationConfigurationFact)
      const project = await requireEditableProject(projectRepository, scope, projectId, true)
      const key = normalizeFactKey(input.key)
      const sourceType = input.sourceType ?? 'manual'
      const sourceReference = input.sourceReference?.trim() ?? ''
      const existing = await factRepository.findOne({
        where: { ...scopeWhere(scope), projectId, key, sourceType, sourceReference },
        lock: { mode: 'pessimistic_write' }
      })
      if (existing && input.expectedRevision !== undefined && input.expectedRevision !== existing.revision) {
        throw new Error(`Configuration fact revision conflict: expected ${input.expectedRevision}, current ${existing.revision}`)
      }
      const fact = existing ?? factRepository.create({
        ...scopeEntity(scope),
        projectId,
        key,
        sourceType,
        sourceReference,
        revision: 0
      })
      fact.value = input.value
      fact.status = input.status ?? (sourceType === 'manual' ? 'confirmed' : 'candidate')
      fact.confidence = normalizeConfidence(input.confidence)
      fact.evidence = input.evidence
      fact.revision += 1
      if (fact.status === 'confirmed') {
        fact.reviewedById = scope.userId
        fact.reviewedAt = new Date()
      } else {
        fact.reviewedById = undefined
        fact.reviewedAt = undefined
      }
      const saved = await factRepository.save(fact)
      await reconcileFactConflicts(factRepository, scope, projectId, key)
      await invalidateProject(projectRepository, scope, project)
      return requireId(saved.id, 'configuration fact')
    })
    const saved = await this.factRepository.findOne({ where: { ...scopeWhere(scope), id: savedId } })
    if (!saved) throw new Error('Saved configuration fact was not found')
    return toFactDto(saved)
  }

  async replaceManualConfiguration(
    scope: QuickQuotationScope,
    projectId: string,
    features: SuperBomFeatureDefinitionDto[],
    values: Record<string, QuickQuotationFactValue>,
    expectedRevision?: number
  ): Promise<ConfigurationFactDto[]> {
    await this.factRepository.manager.transaction(async (manager) => {
      const projectRepository = manager.getRepository(QuickQuotationProject)
      const factRepository = manager.getRepository(QuickQuotationConfigurationFact)
      const project = await requireEditableProject(projectRepository, scope, projectId, true)
      if (expectedRevision !== undefined && expectedRevision !== project.revision) {
        throw new Error(`Quick quotation project revision conflict: expected ${expectedRevision}, current ${project.revision}`)
      }
      const featureKeys = features.map((feature) => feature.key)
      const [existingManualFacts, inheritedFacts] = featureKeys.length
        ? await Promise.all([
          factRepository.find({
            where: { ...scopeWhere(scope), projectId, key: In(featureKeys), sourceType: 'manual', sourceReference: '' }
          }),
          factRepository.find({
            where: {
              ...scopeWhere(scope),
              projectId,
              key: In(featureKeys),
              sourceType: 'project_copy',
              status: In(['confirmed', 'conflict'])
            }
          })
        ])
        : [[], []]
      const now = new Date()
      const changedManualFacts = features.flatMap((feature) => {
        const value = values[feature.key]
        const existing = existingManualFacts.find((fact) => fact.key === feature.key)
        if (!isConfiguredFactValue(value)) {
          if (!existing || existing.status === 'rejected') return []
          existing.status = 'rejected'
          existing.reviewedById = scope.userId
          existing.reviewedAt = now
          existing.revision += 1
          return [existing]
        }
        const fact = existing ?? factRepository.create({
          ...scopeEntity(scope),
          projectId,
          key: feature.key,
          sourceType: 'manual',
          sourceReference: '',
          revision: 0
        })
        fact.value = value
        fact.status = 'confirmed'
        fact.confidence = undefined
        fact.evidence = undefined
        fact.reviewedById = scope.userId
        fact.reviewedAt = now
        fact.revision += 1
        return [fact]
      })
      for (const fact of inheritedFacts) {
        fact.status = 'rejected'
        fact.reviewedById = scope.userId
        fact.reviewedAt = now
        fact.revision += 1
      }
      const changedFacts = [...changedManualFacts, ...inheritedFacts]
      if (changedFacts.length) await factRepository.save(changedFacts)
      for (const featureKey of featureKeys) {
        await reconcileFactConflicts(factRepository, scope, projectId, featureKey)
      }
      await invalidateProject(projectRepository, scope, project)
    })
    const facts = await this.factRepository.find({
      where: { ...scopeWhere(scope), projectId },
      order: { key: 'ASC', createdAt: 'ASC' }
    })
    return facts.map(toFactDto)
  }

  async reviewFact(
    scope: QuickQuotationScope,
    projectId: string,
    factId: string,
    input: ReviewConfigurationFactInput
  ): Promise<ConfigurationFactDto[]> {
    await this.factRepository.manager.transaction(async (manager) => {
      const projectRepository = manager.getRepository(QuickQuotationProject)
      const factRepository = manager.getRepository(QuickQuotationConfigurationFact)
      const project = await requireEditableProject(projectRepository, scope, projectId, true)
      const selected = await factRepository.findOne({
        where: { ...scopeWhere(scope), id: factId, projectId },
        lock: { mode: 'pessimistic_write' }
      })
      if (!selected) throw new Error('Configuration fact was not found')
      if (selected.status === 'rejected') throw new Error('Rejected configuration facts cannot be reviewed again')
      if (input.expectedRevision !== undefined && input.expectedRevision !== selected.revision) {
        throw new Error(`Configuration fact revision conflict: expected ${input.expectedRevision}, current ${selected.revision}`)
      }
      const now = new Date()
      const facts = await factRepository.find({
        where: {
          ...scopeWhere(scope),
          projectId,
          key: selected.key,
          status: In(['candidate', 'confirmed', 'conflict'])
        }
      })
      if (input.decision === 'accept') {
        for (const fact of facts) {
          if (fact.id === selected.id) {
            fact.status = 'confirmed'
            fact.reviewedById = scope.userId
            fact.reviewedAt = now
          } else {
            fact.status = 'rejected'
          }
          fact.revision += 1
        }
        await factRepository.save(facts)
      } else if (input.decision === 'reject') {
        selected.status = 'rejected'
        selected.reviewedById = scope.userId
        selected.reviewedAt = now
        selected.revision += 1
        await factRepository.save(selected)
        await reconcileFactConflicts(factRepository, scope, projectId, selected.key)
      } else {
        if (!isConfiguredFactValue(input.value)) throw new Error('An override value is required')
        for (const fact of facts) {
          fact.status = 'rejected'
          fact.revision += 1
        }
        if (facts.length) await factRepository.save(facts)
        const existingManual = await factRepository.findOne({
          where: {
            ...scopeWhere(scope),
            projectId,
            key: selected.key,
            sourceType: 'manual',
            sourceReference: ''
          },
          lock: { mode: 'pessimistic_write' }
        })
        const manual = existingManual ?? factRepository.create({
          ...scopeEntity(scope),
          projectId,
          key: selected.key,
          sourceType: 'manual',
          sourceReference: '',
          revision: 0
        })
        manual.value = input.value
        manual.status = 'confirmed'
        manual.confidence = undefined
        manual.evidence = selected.evidence
        manual.reviewedById = scope.userId
        manual.reviewedAt = now
        manual.revision += 1
        await factRepository.save(manual)
      }
      await invalidateProject(projectRepository, scope, project)
    })
    const facts = await this.factRepository.find({
      where: { ...scopeWhere(scope), projectId },
      order: { key: 'ASC', createdAt: 'ASC' }
    })
    return facts.map(toFactDto)
  }

  async acceptFacts(
    scope: QuickQuotationScope,
    projectId: string,
    factIds: string[]
  ): Promise<ConfigurationFactDto[]> {
    const selectedIds = [...new Set(factIds.map((id) => id.trim()).filter(Boolean))]
    if (!selectedIds.length) throw new Error('At least one configuration fact is required')
    await this.factRepository.manager.transaction(async (manager) => {
      const projectRepository = manager.getRepository(QuickQuotationProject)
      const factRepository = manager.getRepository(QuickQuotationConfigurationFact)
      const project = await requireEditableProject(projectRepository, scope, projectId, true)
      const selected = await factRepository.find({
        where: { ...scopeWhere(scope), projectId, id: In(selectedIds) },
        lock: { mode: 'pessimistic_write' }
      })
      if (selected.length !== selectedIds.length) throw new Error('One or more configuration facts were not found')
      if (selected.some((fact) => fact.status !== 'candidate')) {
        throw new Error('Only non-conflicting candidate facts can be accepted in a batch')
      }
      const selectedByKey = new Map<string, QuickQuotationConfigurationFact>()
      for (const fact of selected) {
        if (selectedByKey.has(fact.key)) throw new Error(`Batch review contains more than one candidate for '${fact.key}'`)
        selectedByKey.set(fact.key, fact)
      }
      const active = await factRepository.find({
        where: {
          ...scopeWhere(scope),
          projectId,
          key: In([...selectedByKey.keys()]),
          status: In(['candidate', 'confirmed', 'conflict'])
        },
        lock: { mode: 'pessimistic_write' }
      })
      const now = new Date()
      for (const fact of active) {
        const accepted = selectedByKey.get(fact.key)
        fact.status = accepted?.id === fact.id ? 'confirmed' : 'rejected'
        fact.reviewedById = scope.userId
        fact.reviewedAt = now
        fact.revision += 1
      }
      if (active.length) await factRepository.save(active)
      await invalidateProject(projectRepository, scope, project)
    })
    const facts = await this.factRepository.find({
      where: { ...scopeWhere(scope), projectId },
      order: { key: 'ASC', createdAt: 'ASC' }
    })
    return facts.map(toFactDto)
  }

  async invalidateProject(scope: QuickQuotationScope, projectId: string): Promise<void> {
    await this.projectRepository.manager.transaction(async (manager) => {
      const repository = manager.getRepository(QuickQuotationProject)
      const project = await requireEditableProject(repository, scope, projectId, true)
      await invalidateProject(repository, scope, project)
    })
  }
}

async function requireEditableProject(
  repository: Repository<QuickQuotationProject>,
  scope: QuickQuotationScope,
  projectId: string,
  lock: boolean
): Promise<QuickQuotationProject> {
  const project = await repository.findOne({
    where: { ...scopeWhere(scope), id: projectId },
    ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {})
  })
  if (!project) throw new Error('Quick quotation project was not found')
  if (project.status === 'closed') throw new Error('Closed quick quotation projects cannot be edited')
  return project
}

async function invalidateProject(
  repository: Repository<QuickQuotationProject>,
  scope: QuickQuotationScope,
  project: QuickQuotationProject
): Promise<void> {
  await repository.update(
    { ...scopeWhere(scope), id: requireId(project.id, 'quick quotation project'), revision: project.revision },
    {
      status: 'configuring',
      currentPbomMatchRunId: SQL_NULL,
      currentPbomMatchId: SQL_NULL,
      selectedPbomRootId: SQL_NULL,
      selectedPbomCandidateKey: SQL_NULL,
      currentTechnicalRevisionId: SQL_NULL,
      currentCostingRevisionId: SQL_NULL,
      currentQuotationRevisionId: SQL_NULL,
      revision: project.revision + 1
    }
  )
}

async function reconcileFactConflicts(
  repository: Repository<QuickQuotationConfigurationFact>,
  scope: QuickQuotationScope,
  projectId: string,
  key: string
): Promise<void> {
  const facts = await repository.find({
    where: { ...scopeWhere(scope), projectId, key, status: In(['candidate', 'confirmed', 'conflict']) }
  })
  const values = new Set(facts.map((fact) => stableFactValue(fact.value)))
  if (values.size <= 1) {
    const resolved = facts.filter((fact) => fact.status === 'conflict')
    for (const fact of resolved) {
      fact.status = fact.reviewedAt ? 'confirmed' : 'candidate'
    }
    if (resolved.length) await repository.save(resolved)
    return
  }
  await repository.update(
    { ...scopeWhere(scope), projectId, key, status: In(['confirmed', 'conflict']) },
    { status: 'conflict' }
  )
}

function scopeWhere(scope: QuickQuotationScope): { tenantId?: string; organizationId?: string } {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId }
}

function scopeEntity(scope: QuickQuotationScope): {
  tenantId?: string
  organizationId?: string
  createdById?: string
} {
  return { ...scopeWhere(scope), createdById: scope.userId }
}

function normalizeFactKey(value: string): string {
  const key = value.trim().toLocaleLowerCase().replace(/[^a-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '')
  if (!key) throw new Error('Configuration fact key is required')
  return key
}

function normalizeConfidence(value: number | undefined): number | undefined {
  if (value === undefined) return undefined
  if (!Number.isFinite(value)) throw new Error('Configuration fact confidence must be a number')
  return Math.max(0, Math.min(1, value))
}

function stableFactValue(value: QuickQuotationFactValue): string {
  return JSON.stringify(Array.isArray(value) ? [...value].sort() : value)
}

function isConfiguredFactValue(value: QuickQuotationFactValue | undefined): value is QuickQuotationFactValue {
  if (value === undefined || value === null) return false
  if (typeof value === 'string') return value.trim().length > 0
  if (Array.isArray(value)) return value.length > 0
  return true
}

function requireId(value: string | undefined, label: string): string {
  if (!value) throw new Error(`${label} id is missing`)
  return value
}

function toFactDto(item: QuickQuotationConfigurationFact): ConfigurationFactDto {
  return {
    id: requireId(item.id, 'configuration fact'),
    projectId: item.projectId,
    key: item.key,
    value: item.value,
    sourceType: item.sourceType,
    status: item.status,
    confidence: item.confidence,
    evidence: item.evidence,
    sourceReference: item.sourceReference || undefined,
    revision: item.revision,
    reviewedById: item.reviewedById,
    reviewedAt: item.reviewedAt?.toISOString(),
    createdAt: item.createdAt?.toISOString(),
    updatedAt: item.updatedAt?.toISOString()
  }
}
