import { Inject, Injectable, Optional } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import {
  KnowledgebaseRuntimeCapability,
  XPERT_RUNTIME_CAPABILITIES_TOKEN,
  type AgentMiddlewareRuntimeCapabilityRegistry
} from '@xpert-ai/plugin-sdk'
import { Repository } from 'typeorm'
import { BOM_DOCUMENT_INTAKE_PLUGIN_NAME, bomArtifactSlug } from '../../constants'
import type { CanonicalEmbeddingDocument, MaterialEmbeddingView, MaterialScope } from '../contracts'
import { MATERIAL_ONTOLOGY_SCHEMA_VERSION } from '../contracts'
import { MaterialIndexState } from '../entities'
import { CanonicalEmbeddingSerializer } from './canonical-embedding-serializer'
import { MaterialVectorIndexPort, type MaterialVectorRecall } from './material-vector-index.port'
import { MaterialOntologyConfigService } from './material-ontology-config.service'
import { CanonicalMaterialService, scopeEntity, scopeWhere } from '../master/canonical-material.service'

export const MATERIAL_ONTOLOGY_DOCUMENT_TYPE = bomArtifactSlug('material-ontology-v2')
const MATERIAL_ONTOLOGY_AGENT_KEY = bomArtifactSlug('material-ontology-index')

@Injectable()
export class KnowledgebaseMaterialVectorIndexAdapter extends MaterialVectorIndexPort {
  private readonly serializer = new CanonicalEmbeddingSerializer()

  constructor(
    @InjectRepository(MaterialIndexState)
    private readonly stateRepository: Repository<MaterialIndexState>,
    private readonly materialService: CanonicalMaterialService,
    private readonly configService: MaterialOntologyConfigService,
    @Optional()
    @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN)
    private readonly runtimeCapabilities?: AgentMiddlewareRuntimeCapabilityRegistry
  ) {
    super()
  }

  async indexMaterial(scope: MaterialScope, materialId: string, xpertId: string) {
    const profile = await this.materialService.getProfile(scope, materialId)
    const materialRevision = profile.material.canonicalRevision ?? 1
    const documents = this.serializer.serialize(profile)
    const config = this.configService.get(scope)
    if (!config.enabled || !config.knowledgebaseId) {
      await this.saveStates(
        scope,
        materialId,
        materialRevision,
        documents,
        profile.material.ontologyVersion ?? MATERIAL_ONTOLOGY_SCHEMA_VERSION,
        config.embeddingProfileVersion,
        undefined,
        'not_configured'
      )
      return { indexed: 0, skipped: documents.length, status: 'not_configured' }
    }
    const existing = await this.stateRepository.find({
      where: { ...scopeWhere(scope), materialMasterId: materialId, embeddingProfileVersion: config.embeddingProfileVersion }
    })
    let indexed = 0
    let skipped = 0
    try {
      const knowledgebase = this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability)
      if (!knowledgebase) throw new Error('Knowledgebase runtime capability is unavailable')
      for (const document of documents) {
        const state = existing.find((item) => item.view === document.view)
        if (
          state?.status === 'indexed'
          && state.contentHash === document.contentHash
          && state.canonicalRevision === materialRevision
          && state.knowledgebaseId === config.knowledgebaseId
        ) {
          skipped += 1
          continue
        }
        const prefix = writeKeyPrefix(materialId, document.view)
        await knowledgebase.deleteChunks({
          xpertId,
          agentKey: MATERIAL_ONTOLOGY_AGENT_KEY,
          knowledgebaseIds: [config.knowledgebaseId],
          knowledgebaseId: config.knowledgebaseId,
          writeKeyPrefix: prefix
        })
        const writeKey = `${prefix}${document.contentHash}`
        await knowledgebase.writeChunk({
          xpertId,
          agentKey: MATERIAL_ONTOLOGY_AGENT_KEY,
          knowledgebaseIds: [config.knowledgebaseId],
          knowledgebaseId: config.knowledgebaseId,
          title: `${profile.material.materialNo ?? materialId} · ${profile.material.materialName ?? 'Canonical material'} · ${document.view}`,
          text: document.text,
          metadata: {
            documentType: MATERIAL_ONTOLOGY_DOCUMENT_TYPE,
            schemaVersion: profile.material.ontologyVersion ?? MATERIAL_ONTOLOGY_SCHEMA_VERSION,
            embeddingProfileVersion: config.embeddingProfileVersion,
            materialMasterId: materialId,
            materialNo: profile.material.materialNo ?? null,
            categoryCode: profile.material.primaryCategoryCode ?? null,
            materialStatus: profile.material.status ?? 'active',
            governanceStatus: profile.material.governanceStatus ?? 'published',
            view: document.view,
            contentHash: document.contentHash,
            canonicalRevision: materialRevision
          },
          writeKey
        })
        const next = state ?? this.stateRepository.create({
          ...scopeEntity(scope), materialMasterId: materialId, view: document.view
        })
        Object.assign(next, {
          schemaVersion: profile.material.ontologyVersion ?? MATERIAL_ONTOLOGY_SCHEMA_VERSION,
          canonicalRevision: materialRevision,
          contentHash: document.contentHash,
          embeddingProfileVersion: config.embeddingProfileVersion,
          knowledgebaseId: config.knowledgebaseId,
          writeKey,
          status: 'indexed',
          errorMessage: undefined,
          indexedAt: new Date()
        } satisfies Partial<MaterialIndexState>)
        await this.stateRepository.save(next)
        indexed += 1
      }
      return { indexed, skipped, status: 'indexed' }
    } catch (error) {
      await this.saveStates(
        scope,
        materialId,
        materialRevision,
        documents,
        profile.material.ontologyVersion ?? MATERIAL_ONTOLOGY_SCHEMA_VERSION,
        config.embeddingProfileVersion,
        config.knowledgebaseId,
        'failed',
        error instanceof Error ? error.message : 'Canonical material indexing failed'
      )
      throw error
    }
  }

  async recall(
    scope: MaterialScope,
    documents: CanonicalEmbeddingDocument[],
    topKByView: Record<MaterialEmbeddingView, number>
  ): Promise<{ items: MaterialVectorRecall[]; warnings: string[] }> {
    const config = this.configService.get(scope)
    if (!config.enabled || !config.knowledgebaseId) return { items: [], warnings: ['material_vector_index_not_configured'] }
    const knowledgebase = this.runtimeCapabilities?.get(KnowledgebaseRuntimeCapability)
    if (!knowledgebase) return { items: [], warnings: ['material_vector_index_unavailable'] }
    const items: MaterialVectorRecall[] = []
    const warnings: string[] = []
    for (const document of documents) {
      try {
        const matches = await knowledgebase.search({
          tenantId: scope.tenantId,
          organizationId: scope.organizationId,
          knowledgebaseIds: [config.knowledgebaseId],
          query: document.text,
          k: topKByView[document.view],
          score: config.recallThreshold,
          filter: { documentType: MATERIAL_ONTOLOGY_DOCUMENT_TYPE, view: document.view },
          source: `${MATERIAL_ONTOLOGY_DOCUMENT_TYPE}:${document.view}`
        })
        matches.forEach((match, index) => {
          const materialMasterId = metadataString(match, 'materialMasterId')
          if (!materialMasterId) return
          items.push({
            materialMasterId,
            view: document.view,
            score: readScore(match, index),
            rank: index + 1
          })
        })
      } catch {
        warnings.push(`material_vector_recall_failed:${document.view}`)
      }
    }
    return { items, warnings }
  }

  private async saveStates(
    scope: MaterialScope,
    materialId: string,
    revision: number,
    documents: CanonicalEmbeddingDocument[],
    schemaVersion: string,
    profileVersion: string,
    knowledgebaseId: string | undefined,
    status: MaterialIndexState['status'],
    errorMessage?: string
  ) {
    const existing = await this.stateRepository.find({
      where: { ...scopeWhere(scope), materialMasterId: materialId, embeddingProfileVersion: profileVersion }
    })
    await this.stateRepository.save(documents.map((document) => {
      const state = existing.find((item) => item.view === document.view) ?? this.stateRepository.create({
        ...scopeEntity(scope), materialMasterId: materialId, view: document.view
      })
      Object.assign(state, {
        schemaVersion,
        canonicalRevision: revision,
        contentHash: document.contentHash,
        embeddingProfileVersion: profileVersion,
        knowledgebaseId,
        status,
        errorMessage,
        ...(status === 'indexed' ? {} : { indexedAt: null })
      } satisfies Partial<MaterialIndexState>)
      return state
    }))
  }
}

function writeKeyPrefix(materialId: string, view: MaterialEmbeddingView) {
  return `${BOM_DOCUMENT_INTAKE_PLUGIN_NAME}:${MATERIAL_ONTOLOGY_DOCUMENT_TYPE}:${materialId}:${view}:`
}

function metadataString(value: unknown, key: string) {
  if (!value || typeof value !== 'object') return undefined
  const metadata = (value as { metadata?: unknown }).metadata
  if (!metadata || typeof metadata !== 'object') return undefined
  const item = (metadata as Record<string, unknown>)[key]
  return typeof item === 'string' && item.trim() ? item : undefined
}

function readScore(value: unknown, index: number) {
  if (value && typeof value === 'object') {
    const item = value as Record<string, unknown>
    for (const key of ['score', 'similarity', 'relevanceScore']) {
      const score = item[key]
      if (typeof score === 'number' && Number.isFinite(score)) return clamp(score)
    }
  }
  return clamp(1 - index * 0.02)
}

function clamp(value: number) {
  return Math.min(1, Math.max(0, value))
}
