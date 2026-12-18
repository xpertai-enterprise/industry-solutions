import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { MaterialImportService } from '../material-ontology/ingestion/material-import.service'
import { requireId } from '../material-ontology/master/canonical-material.service'
import {
  DrawingBatchSnapshot,
  DrawingRecognitionBatch,
  DrawingStandardizationCase
} from './drawing-material.entities'
import type { DrawingScope } from './drawing-material.types'
import { DrawingMaterialSourceAdapter } from './drawing-material-source.adapter'

const DRAWING_SOURCE_SYSTEM_CODE = 'DRAWING_EXTRACTION'

@Injectable()
export class DrawingStandardizationOrchestratorService {
  constructor(
    @InjectRepository(DrawingRecognitionBatch)
    private readonly batchRepository: Repository<DrawingRecognitionBatch>,
    @InjectRepository(DrawingBatchSnapshot)
    private readonly snapshotRepository: Repository<DrawingBatchSnapshot>,
    @InjectRepository(DrawingStandardizationCase)
    private readonly caseRepository: Repository<DrawingStandardizationCase>,
    private readonly sourceAdapter: DrawingMaterialSourceAdapter,
    private readonly materialImportService: MaterialImportService
  ) {}

  async submit(scope: DrawingScope, batchId: string) {
    const batch = await this.batchRepository.findOne({ where: { ...scopeWhere(scope), id: batchId } })
    if (!batch?.sealedAt || !batch.snapshotId) {
      throw new Error('Seal the material library batch before submitting material standardization')
    }
    const snapshot = await this.snapshotRepository.findOne({
      where: { ...scopeWhere(scope), id: batch.snapshotId, batchId }
    })
    if (!snapshot) throw new Error('The sealed material library snapshot was not found')
    if (!snapshot.payload.materials.length) throw new Error('The sealed material library snapshot has no materials')
    const existing = await this.caseRepository.findOne({
      where: { ...scopeWhere(scope), snapshotId: requireId(snapshot.id, 'drawing batch snapshot') }
    })
    if (existing && ['submitted', 'review_required', 'standardized'].includes(existing.status)) return existing

    const standardizationCase = existing ?? this.caseRepository.create({
      ...scopeEntity(scope),
      createdById: scope.userId,
      batchId,
      snapshotId: requireId(snapshot.id, 'drawing batch snapshot'),
      snapshotContentHash: snapshot.contentHash,
      sourceRecordIds: [],
      status: 'submitted',
      materialCount: snapshot.payload.materials.length,
      evidenceCount: snapshot.payload.materials.reduce(
        (total, material) => total + material.characteristics.reduce(
          (subtotal, characteristic) => subtotal + characteristic.sourceObservationIds.length + characteristic.sourceCharacteristicIds.length,
          0
        ),
        0
      ),
      revision: 1
    })
    Object.assign(standardizationCase, {
      status: 'submitted',
      errorCode: undefined,
      errorMessage: undefined,
      revision: existing ? existing.revision + 1 : 1
    } satisfies Partial<DrawingStandardizationCase>)
    await this.caseRepository.save(standardizationCase)

    try {
      const source = await this.materialImportService.registerSourceSystem(scope, {
        code: DRAWING_SOURCE_SYSTEM_CODE,
        name: '图纸提取标准化来源',
        kind: 'drawing_snapshot',
        settings: { evidenceMode: 'drawing_snapshot' }
      })
      const staged = await this.materialImportService.stageEnvelopes(scope, {
        sourceSystemId: requireId(source.id, 'drawing material source system'),
        sourceKind: 'drawing_snapshot',
        envelopes: this.sourceAdapter.toEnvelopes(snapshot.payload),
        sourceReference: requireId(snapshot.id, 'drawing batch snapshot')
      })
      standardizationCase.importBatchId = requireId(staged.batch.id, 'material import batch')
      standardizationCase.sourceRecordIds = staged.records.flatMap((record) => record.id ? [record.id] : [])
      standardizationCase.status = 'review_required'
      standardizationCase.revision += 1
      return this.caseRepository.save(standardizationCase)
    } catch (error) {
      standardizationCase.status = 'failed'
      standardizationCase.errorCode = 'ontology_staging_failed'
      standardizationCase.errorMessage = error instanceof Error ? error.message.slice(0, 2000) : 'Material standardization staging failed'
      standardizationCase.revision += 1
      await this.caseRepository.save(standardizationCase)
      throw error
    }
  }
}

function scopeWhere(scope: DrawingScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId }
}

function scopeEntity(scope: DrawingScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId }
}
