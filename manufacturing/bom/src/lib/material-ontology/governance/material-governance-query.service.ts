import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import { BomMaterialMaster } from '../../entities'
import type { MaterialScope } from '../contracts'
import {
  MaterialImportBatch,
  MaterialFieldMappingProposalEntity,
  MaterialIndexState,
  MaterialOntologyRelease,
  MaterialOntologyChangeProposal,
  SourceMaterialRecord
} from '../entities'
import { scopeWhere } from '../master/canonical-material.service'

@Injectable()
export class MaterialGovernanceQueryService {
  constructor(
    @InjectRepository(MaterialOntologyRelease)
    private readonly releaseRepository: Repository<MaterialOntologyRelease>,
    @InjectRepository(MaterialOntologyChangeProposal)
    private readonly ontologyProposalRepository: Repository<MaterialOntologyChangeProposal>,
    @InjectRepository(MaterialImportBatch)
    private readonly batchRepository: Repository<MaterialImportBatch>,
    @InjectRepository(SourceMaterialRecord)
    private readonly sourceRecordRepository: Repository<SourceMaterialRecord>,
    @InjectRepository(MaterialFieldMappingProposalEntity)
    private readonly mappingProposalRepository: Repository<MaterialFieldMappingProposalEntity>,
    @InjectRepository(BomMaterialMaster)
    private readonly materialRepository: Repository<BomMaterialMaster>,
    @InjectRepository(MaterialIndexState)
    private readonly indexStateRepository: Repository<MaterialIndexState>
  ) {}

  async getWorkbench(scope: MaterialScope) {
    const [release, batches, ontologyProposals, publishedMaterialCount, indexed, failed, notConfigured, pending] = await Promise.all([
      this.releaseRepository.findOne({ where: { ...scopeWhere(scope), status: 'published' }, order: { publishedAt: 'DESC' } }),
      this.batchRepository.find({ where: { ...scopeWhere(scope), status: 'review_required' }, order: { createdAt: 'DESC' }, take: 30 }),
      this.ontologyProposalRepository.find({
        where: { ...scopeWhere(scope), status: 'proposed' },
        order: { createdAt: 'DESC' },
        take: 100
      }),
      this.materialRepository.count({ where: {
        ...scopeWhere(scope),
        isStandard: true,
        status: 'active',
        governanceStatus: 'published'
      } }),
      this.indexStateRepository.count({ where: { ...scopeWhere(scope), status: 'indexed' } }),
      this.indexStateRepository.count({ where: { ...scopeWhere(scope), status: 'failed' } }),
      this.indexStateRepository.count({ where: { ...scopeWhere(scope), status: 'not_configured' } }),
      this.indexStateRepository.count({ where: { ...scopeWhere(scope), status: In(['pending', 'indexing']) } })
    ])
    const batchIds = batches.flatMap((item) => item.id ? [item.id] : [])
    const records = batchIds.length ? await this.sourceRecordRepository.find({
      where: { ...scopeWhere(scope), importBatchId: In(batchIds) },
      order: { createdAt: 'ASC' },
      take: 500
    }) : []
    const recordIds = records.flatMap((item) => item.id ? [item.id] : [])
    const mappingProposals = recordIds.length ? await this.mappingProposalRepository.find({
      where: { ...scopeWhere(scope), sourceRecordId: In(recordIds) },
      order: { sourceField: 'ASC' }
    }) : []
    const materialNos = [...new Set(records.flatMap((record) => {
      const materialNo = record.normalizedDraft?.materialNo?.trim()
        || safeMaterialNo(record.rawRecord['material_no'])
      return materialNo ? [materialNo] : []
    }))]
    const identityCandidates = materialNos.length ? await this.materialRepository.find({
      where: {
        ...scopeWhere(scope),
        materialNo: In(materialNos),
        isStandard: true,
        status: 'active',
        governanceStatus: 'published'
      },
      order: { standardizedAt: 'ASC', createdAt: 'ASC' },
      take: 500
    }) : []
    return {
      ontology: release ? {
        id: release.id,
        version: release.version,
        status: release.status,
        revision: release.revision,
        contentHash: release.contentHash,
        publishedAt: release.publishedAt?.toISOString()
      } : null,
      indexSummary: {
        publishedMaterials: publishedMaterialCount,
        expectedViews: publishedMaterialCount * 3,
        indexed,
        failed,
        notConfigured,
        pending
      },
      ontologyProposals: ontologyProposals.map((proposal) => ({
        id: proposal.id,
        proposalType: proposal.proposalType,
        proposedCode: proposal.proposedCode,
        payload: proposal.payload,
        evidence: proposal.evidence,
        status: proposal.status,
        baseOntologyVersion: proposal.baseOntologyVersion,
        revision: proposal.revision
      })),
      importReviews: batches.map((batch) => ({
        id: batch.id,
        sourceSystemId: batch.sourceSystemId,
        sourceKind: batch.sourceKind,
        status: batch.status,
        counts: batch.counts,
        warnings: batch.warnings,
        createdAt: batch.createdAt?.toISOString(),
        records: records.filter((item) => item.importBatchId === batch.id && item.mappingStatus !== 'mapped').map((record) => ({
          id: record.id,
          sourceObject: record.sourceObject,
          externalKey: record.externalKey,
          mappingStatus: record.mappingStatus,
          mappingConfidence: record.mappingConfidence,
          revision: record.revision,
          canonicalMaterialId: record.materialMasterId,
          identityCandidates: identityCandidates
            .filter((candidate) => candidate.materialNo === (record.normalizedDraft?.materialNo?.trim()
              || safeMaterialNo(record.rawRecord['material_no'])))
            .map((candidate) => ({
              id: candidate.id,
              materialNo: candidate.materialNo,
              materialName: candidate.materialName,
              specification: candidate.specification,
              primaryCategoryCode: candidate.primaryCategoryCode,
              canonicalRevision: candidate.canonicalRevision,
              matchBasis: 'exact_material_no'
            })),
          fields: Object.entries(record.rawRecord).slice(0, 50).map(([field, value]) => ({
            field,
            sample: safeSample(value)
          })),
          proposals: mappingProposals.filter((item) => item.sourceRecordId === record.id).map((proposal) => ({
            sourceField: proposal.sourceField,
            targetKind: proposal.targetKind,
            targetCode: proposal.targetCode,
            confidence: proposal.confidence,
            alternativeConfidence: proposal.alternativeConfidence,
            status: proposal.status,
            evidence: proposal.evidence,
            revision: proposal.revision
          }))
        }))
      })).filter((batch) => batch.records.length > 0)
    }
  }
}

function safeMaterialNo(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function safeSample(value: unknown): string | number | boolean | null {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'string') return value.slice(0, 200)
  if (Array.isArray(value)) return value.slice(0, 10).map((item) => String(item).slice(0, 50)).join(', ')
  return '[object]'
}
