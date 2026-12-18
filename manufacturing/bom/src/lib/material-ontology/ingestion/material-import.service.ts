import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import type {
  MaterialFieldMappingProposal,
  MaterialScope,
  MaterialSourceAdapter,
  MaterialSourceKind,
  MaterialSourceReadRequest
} from '../contracts'
import type { SourceMaterialEnvelope } from '../contracts'
import {
  MaterialAuditEvent,
  MaterialFieldMappingProposalEntity,
  MaterialIdentityDecision,
  MaterialImportBatch,
  MaterialOutboxEvent,
  MaterialSourceSystem,
  SourceMaterialRecord
} from '../entities'
import { CanonicalMaterialService, requireId, scopeEntity, scopeWhere } from '../master/canonical-material.service'
import { MaterialCatalogService } from '../catalog/material-catalog.service'
import { MaterialMappingService } from './material-mapping.service'
import { ExcelMaterialSourceAdapter } from './adapters/excel-source.adapter'
import { SapODataMaterialSourceAdapter } from './adapters/sap-odata-source.adapter'
import {
  ErpResourceMaterialSourceAdapter,
  PlmMaterialSourceAdapter
} from './adapters/uose-resource-source.adapter'

@Injectable()
export class MaterialImportService {
  constructor(
    @InjectRepository(MaterialSourceSystem)
    private readonly sourceSystemRepository: Repository<MaterialSourceSystem>,
    @InjectRepository(MaterialImportBatch)
    private readonly batchRepository: Repository<MaterialImportBatch>,
    @InjectRepository(SourceMaterialRecord)
    private readonly sourceRecordRepository: Repository<SourceMaterialRecord>,
    @InjectRepository(MaterialFieldMappingProposalEntity)
    private readonly proposalRepository: Repository<MaterialFieldMappingProposalEntity>,
    @InjectRepository(MaterialAuditEvent)
    private readonly auditRepository: Repository<MaterialAuditEvent>,
    @InjectRepository(MaterialIdentityDecision)
    private readonly identityDecisionRepository: Repository<MaterialIdentityDecision>,
    @InjectRepository(MaterialOutboxEvent)
    private readonly outboxRepository: Repository<MaterialOutboxEvent>,
    private readonly excelAdapter: ExcelMaterialSourceAdapter,
    private readonly sapAdapter: SapODataMaterialSourceAdapter,
    private readonly erpAdapter: ErpResourceMaterialSourceAdapter,
    private readonly plmAdapter: PlmMaterialSourceAdapter,
    private readonly mappingService: MaterialMappingService,
    private readonly catalogService: MaterialCatalogService,
    private readonly canonicalMaterialService: CanonicalMaterialService
  ) {}

  async registerSourceSystem(
    scope: MaterialScope,
    input: {
      code: string
      name: string
      kind: MaterialSourceSystem['kind']
      resourceId?: string
      connectorName?: string
      settings?: Record<string, string | number | boolean>
    }
  ) {
    const code = requiredText(input.code, 'source system code').toLocaleUpperCase()
    const existing = await this.sourceSystemRepository.findOne({ where: { ...scopeWhere(scope), code } })
    const source = existing ?? this.sourceSystemRepository.create({ ...scopeEntity(scope), code })
    source.name = requiredText(input.name, 'source system name')
    source.kind = input.kind
    source.resourceId = input.resourceId?.trim() || undefined
    source.connectorName = input.connectorName?.trim() || undefined
    source.settings = sanitizeSettings(input.settings ?? {})
    source.status = 'active'
    source.revision = (existing?.revision ?? 0) + 1
    return this.sourceSystemRepository.save(source)
  }

  async createBatch(scope: MaterialScope, input: {
    sourceSystemId: string
    file?: MaterialSourceReadRequest['file']
    cursor?: string
  }) {
    const source = await this.requireSourceSystem(scope, input.sourceSystemId)
    if (source.kind === 'excel' && !input.file) throw new Error('Excel import requires a portable Workspace file reference')
    if (input.file && input.file.source !== 'platform.workspace.files') throw new Error('Material import only accepts Workspace portable file references')
    const sourceKind = sourceKindFromSystem(source.kind)
    const context = await this.catalogService.getPublishedContext(scope)
    return this.batchRepository.save(this.batchRepository.create({
      ...scopeEntity(scope),
      sourceSystemId: requireId(source.id, 'material source system'),
      sourceKind,
      status: 'queued',
      portableFileReference: input.file,
      cursor: input.cursor,
      ontologyVersion: context.release.version,
      counts: {},
      warnings: []
    }))
  }

  async processBatch(scope: MaterialScope, batchId: string) {
    const batch = await this.requireBatch(scope, batchId)
    const source = await this.requireSourceSystem(scope, batch.sourceSystemId)
    const adapter = this.adapterFor(batch.sourceKind)
    batch.status = 'staging'
    await this.batchRepository.save(batch)
    const request: MaterialSourceReadRequest = {
      sourceSystemId: batch.sourceSystemId,
      sourceKind: batch.sourceKind,
      file: batch.portableFileReference,
      cursor: batch.cursor,
      options: {
        ...source.settings,
        ...(source.resourceId ? { resourceId: source.resourceId } : {})
      }
    }
    let received = 0
    let staged = 0
    let skipped = 0
    try {
      for await (const envelope of adapter.read(request)) {
        received += 1
        const contentHash = createHash('sha256').update(stableStringify(envelope.values)).digest('hex')
        const existing = await this.sourceRecordRepository.findOne({
          where: {
            ...scopeWhere(scope),
            sourceSystemId: batch.sourceSystemId,
            sourceObject: envelope.sourceObject,
            externalKey: envelope.externalKey,
            contentHash
          }
        })
        if (existing) {
          skipped += 1
          continue
        }
        const record = await this.sourceRecordRepository.save(this.sourceRecordRepository.create({
          ...scopeEntity(scope),
          sourceSystemId: batch.sourceSystemId,
          importBatchId: requireId(batch.id, 'material import batch'),
          sourceObject: envelope.sourceObject,
          externalKey: envelope.externalKey,
          contentHash,
          sourceRevision: envelope.sourceRevision,
          rawRecord: envelope.values,
          mappingStatus: 'staged',
          revision: 1
        }))
        await this.mappingService.propose(scope, batch.sourceSystemId, batch.sourceKind, record, envelope)
        batch.cursor = envelope.cursor ?? batch.cursor
        staged += 1
      }
      batch.status = 'review_required'
      batch.counts = { received, staged, rejected: skipped }
      batch.completedAt = new Date()
      await this.batchRepository.save(batch)
      await this.audit(scope, requireId(batch.id, 'material import batch'), 'import_staged', { received, staged, skipped })
      return batch
    } catch (error) {
      batch.status = 'failed'
      batch.errorMessage = safeError(error)
      batch.counts = { received, staged, rejected: skipped }
      batch.completedAt = new Date()
      await this.batchRepository.save(batch)
      throw error
    }
  }

  /** Stages already-extracted, portable source envelopes without bypassing ontology mapping or governance. */
  async stageEnvelopes(
    scope: MaterialScope,
    input: {
      sourceSystemId: string
      sourceKind: 'drawing_snapshot'
      envelopes: SourceMaterialEnvelope[]
      sourceReference?: string
    }
  ) {
    const source = await this.requireSourceSystem(scope, input.sourceSystemId)
    if (source.kind !== input.sourceKind) throw new Error('Source system kind does not match staged material envelopes')
    const context = await this.catalogService.getPublishedContext(scope)
    const batch = await this.batchRepository.save(this.batchRepository.create({
      ...scopeEntity(scope),
      sourceSystemId: input.sourceSystemId,
      sourceKind: input.sourceKind,
      status: 'staging',
      cursor: input.sourceReference,
      ontologyVersion: context.release.version,
      counts: {},
      warnings: []
    }))
    let staged = 0
    let skipped = 0
    for (const envelope of input.envelopes) {
      const contentHash = createHash('sha256').update(stableStringify(envelope.values)).digest('hex')
      const existing = await this.sourceRecordRepository.findOne({
        where: {
          ...scopeWhere(scope),
          sourceSystemId: input.sourceSystemId,
          sourceObject: envelope.sourceObject,
          externalKey: envelope.externalKey,
          contentHash
        }
      })
      if (existing) {
        skipped += 1
        continue
      }
      const record = await this.sourceRecordRepository.save(this.sourceRecordRepository.create({
        ...scopeEntity(scope),
        sourceSystemId: input.sourceSystemId,
        importBatchId: requireId(batch.id, 'material import batch'),
        sourceObject: envelope.sourceObject,
        externalKey: envelope.externalKey,
        contentHash,
        sourceRevision: envelope.sourceRevision,
        rawRecord: envelope.values,
        mappingStatus: 'staged',
        revision: 1
      }))
      await this.mappingService.propose(scope, input.sourceSystemId, input.sourceKind, record, envelope)
      staged += 1
    }
    batch.status = 'review_required'
    batch.counts = { received: input.envelopes.length, staged, rejected: skipped }
    batch.completedAt = new Date()
    await this.batchRepository.save(batch)
    await this.audit(scope, requireId(batch.id, 'material import batch'), 'drawing_snapshot_staged', {
      received: input.envelopes.length,
      staged,
      skipped,
      sourceReference: input.sourceReference ?? null
    })
    return this.getBatch(scope, requireId(batch.id, 'material import batch'))
  }

  async approveSourceRecord(
    scope: MaterialScope,
    sourceRecordId: string,
    input: { baseRevision: number; canonicalMaterialId?: string; allowMaterialNoCollision?: boolean }
  ) {
    const record = await this.sourceRecordRepository.findOne({ where: { ...scopeWhere(scope), id: sourceRecordId } })
    if (!record) throw new Error('Source material record was not found')
    if (record.revision !== input.baseRevision) throw new Error('Source material record revision is stale')
    const proposals = await this.proposalRepository.find({ where: { ...scopeWhere(scope), sourceRecordId } })
    const unresolved = proposals.filter((item) => item.status === 'review_required' && item.targetKind !== 'ignore')
    if (unresolved.length) throw new Error(`Source mappings still require review: ${unresolved.map((item) => item.sourceField).join(', ')}`)
    const isIdentityMerge = Boolean(input.canonicalMaterialId)
    let canonicalMaterialId = input.canonicalMaterialId
    let canonicalRevision: number
    if (canonicalMaterialId) {
      const profile = record.normalizedDraft
        ? await this.canonicalMaterialService.enrichFromApprovedSource(scope, canonicalMaterialId, record.normalizedDraft)
        : await this.canonicalMaterialService.getProfile(scope, canonicalMaterialId)
      canonicalRevision = profile.material.canonicalRevision ?? 1
    } else {
      if (!record.normalizedDraft) throw new Error('Source material record has no normalized draft')
      const exactCandidate = record.normalizedDraft.materialNo
        ? await this.canonicalMaterialService.resolveExact(scope, { materialNo: record.normalizedDraft.materialNo })
        : null
      if (exactCandidate && !input.allowMaterialNoCollision) {
        throw new Error(`Exact material number already exists as Canonical Material ${exactCandidate.id}; select it or explicitly create a distinct same-number material`)
      }
      const profile = await this.canonicalMaterialService.publishDraft(scope, record.normalizedDraft)
      canonicalMaterialId = requireId(profile.material.id, 'canonical material')
      canonicalRevision = profile.material.canonicalRevision ?? 1
    }
    record.materialMasterId = canonicalMaterialId
    record.mappedMaterialRevision = canonicalRevision
    record.mappingStatus = 'mapped'
    record.approvedById = scope.userId
    record.approvedAt = new Date()
    record.revision += 1
    await this.sourceRecordRepository.save(record)
    const identityDecision = await this.identityDecisionRepository.save(this.identityDecisionRepository.create({
      ...scopeEntity(scope),
      sourceRecordId,
      canonicalMaterialId,
      decisionType: isIdentityMerge ? 'merge_identity' : 'create_canonical',
      status: 'approved',
      confidence: record.mappingConfidence,
      sourceRecordRevision: record.revision,
      canonicalRevision,
      rationale: isIdentityMerge
        ? 'Approved source record represents the selected Canonical Material.'
        : 'Approved source record created a new Canonical Material.',
      decidedById: scope.userId,
      decidedAt: new Date(),
      revision: 1
    }))
    await Promise.all([
      this.audit(scope, sourceRecordId, 'source_mapping_approved', {
        canonicalMaterialId,
        identityDecisionId: identityDecision.id
      }, input.baseRevision, record.revision),
      this.outboxRepository.save(this.outboxRepository.create({
        ...scopeEntity(scope),
        topic: 'source_mapping_approved',
        aggregateId: sourceRecordId,
        aggregateRevision: record.revision,
        payload: { canonicalMaterialId, identityDecisionId: identityDecision.id },
        status: 'pending',
        attempts: 0,
        availableAt: new Date()
      }))
    ])
    await this.publishCompletedBatch(scope, record.importBatchId)
    return record
  }

  async resolveFieldMappings(
    scope: MaterialScope,
    sourceRecordId: string,
    baseRevision: number,
    decisions: Array<{ sourceField: string; accept: boolean }>
  ) {
    const record = await this.sourceRecordRepository.findOne({ where: { ...scopeWhere(scope), id: sourceRecordId } })
    if (!record) throw new Error('Source material record was not found')
    if (record.revision !== baseRevision) throw new Error('Source material record revision is stale')
    const proposals = await this.proposalRepository.find({ where: { ...scopeWhere(scope), sourceRecordId } })
    const byField = new Map(proposals.map((item) => [item.sourceField, item]))
    for (const decision of decisions) {
      const proposal = byField.get(decision.sourceField)
      if (!proposal) throw new Error(`Mapping proposal was not found: ${decision.sourceField}`)
      proposal.status = decision.accept ? 'approved' : 'rejected'
      proposal.revision += 1
      await this.proposalRepository.save(proposal)
    }
    const catalog = await this.catalogService.getPublishedContext(scope)
    const envelope = {
      sourceObject: record.sourceObject,
      externalKey: record.externalKey,
      sourceRevision: record.sourceRevision,
      values: portableRawRecord(record.rawRecord)
    }
    record.normalizedDraft = this.mappingService.buildDraft(envelope, proposals, catalog.attributes, record.sourceSystemId)
    record.revision += 1
    record.mappingStatus = proposals.every((item) => item.status !== 'review_required') ? 'staged' : 'review_required'
    await this.sourceRecordRepository.save(record)
    return record
  }

  async getBatch(scope: MaterialScope, batchId: string) {
    const batch = await this.requireBatch(scope, batchId)
    const records = await this.sourceRecordRepository.find({
      where: { ...scopeWhere(scope), importBatchId: batchId },
      order: { createdAt: 'ASC' },
      take: 500
    })
    return { batch, records }
  }

  private adapterFor(kind: MaterialSourceKind): MaterialSourceAdapter {
    if (kind === 'excel') return this.excelAdapter
    if (kind === 'sap_odata') return this.sapAdapter
    if (kind === 'uose_resource') return this.erpAdapter
    if (kind === 'plm') return this.plmAdapter
    throw new Error('Drawing snapshots must be staged through stageEnvelopes')
  }

  private async requireSourceSystem(scope: MaterialScope, id: string) {
    const source = await this.sourceSystemRepository.findOne({ where: { ...scopeWhere(scope), id, status: 'active' } })
    if (!source) throw new Error('Material source system was not found or is inactive')
    return source
  }

  private async requireBatch(scope: MaterialScope, id: string) {
    const batch = await this.batchRepository.findOne({ where: { ...scopeWhere(scope), id } })
    if (!batch) throw new Error('Material import batch was not found')
    return batch
  }

  private async publishCompletedBatch(scope: MaterialScope, importBatchId: string) {
    const records = await this.sourceRecordRepository.find({
      where: { ...scopeWhere(scope), importBatchId },
      take: 10_000
    })
    if (!records.length || records.some((item) => item.mappingStatus !== 'mapped')) return
    const batch = await this.requireBatch(scope, importBatchId)
    batch.status = 'published'
    batch.counts = {
      ...batch.counts,
      mapped: records.length,
      published: records.length
    }
    batch.completedAt = new Date()
    await this.batchRepository.save(batch)
  }

  private async audit(
    scope: MaterialScope,
    aggregateId: string,
    eventType: string,
    payload: Record<string, unknown>,
    baseRevision?: number,
    resultingRevision?: number
  ) {
    await this.auditRepository.save(this.auditRepository.create({
      ...scopeEntity(scope),
      aggregateType: 'import_batch',
      aggregateId,
      eventType,
      baseRevision,
      resultingRevision,
      payload
    }))
  }
}

function sourceKindFromSystem(kind: MaterialSourceSystem['kind']): MaterialSourceKind {
  if (kind === 'erp_resource') return 'uose_resource'
  return kind
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(object[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function sanitizeSettings(settings: Record<string, string | number | boolean>) {
  return Object.fromEntries(Object.entries(settings).filter(([key]) => !/(password|secret|token|credential|authorization)/i.test(key)))
}

function portableRawRecord(value: Record<string, unknown>) {
  const result: Record<string, string | number | boolean | null | Array<string | number | boolean | null>> = {}
  for (const [key, item] of Object.entries(value)) {
    if (item === null || typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') result[key] = item
    else if (Array.isArray(item)) result[key] = item.filter((entry): entry is string | number | boolean | null => entry === null || typeof entry === 'string' || typeof entry === 'number' || typeof entry === 'boolean')
  }
  return result
}

function requiredText(value: string, label: string) {
  const result = value.trim()
  if (!result) throw new Error(`${label} is required`)
  return result
}

function safeError(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 2000) : 'Material import failed'
}
