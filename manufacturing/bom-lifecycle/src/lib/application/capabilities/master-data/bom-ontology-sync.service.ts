import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import {
  BOM_ONTOLOGY_BASE_IRI,
  BOM_ONTOLOGY_MANIFEST,
  BOM_ONTOLOGY_RESOURCE_ID,
  buildBomOntologyDefinitionDraft
} from '../../../domain/bom-ontology'
import type { JsonObject, LifecycleScope } from '../../../domain/types'
import { BomOntologyDefinitionEntity, BomOntologySyncRunEntity } from '../../../infrastructure/entities/master-data.entities'
import { DataXpertOntologyClient } from '../../../infrastructure/data-xpert-ontology.client'
import { scopedColumns, scopedWhere } from '../../core/scope'

const DEFINITION_NAME = '统一 BOM 生命周期本体'
const DEFINITION_DESCRIPTION = 'BOM Lifecycle 插件统一维护的 BOM 抽象语义定义。业务场景实例按场景子图增量发布到同一组织级数据集，权威业务数据与大体量证据保留在 BOM Lifecycle 插件中。'

@Injectable()
export class BomOntologySyncService {
  constructor(
    @InjectRepository(BomOntologyDefinitionEntity)
    private readonly definitionRepository: Repository<BomOntologyDefinitionEntity>,
    @InjectRepository(BomOntologySyncRunEntity)
    private readonly syncRepository: Repository<BomOntologySyncRunEntity>,
    private readonly dataXpert: DataXpertOntologyClient
  ) {}

  async getWorkbench(scope: LifecycleScope) {
    const definition = await this.ensureDefinition(scope)
    const runs = await this.syncRepository.find({
      where: scopedWhere(scope, { definitionId: definition.id }),
      order: { createdAt: 'DESC' },
      take: 20
    })
    const remoteStatus = await this.dataXpert.getDefinitionStatus(scope)
    return {
      definition: toDefinitionDto(definition),
      target: { ...this.dataXpert.configuration(scope), status: remoteStatus },
      counts: remoteStatus.counts,
      latestSync: runs[0] ? toSyncDto(runs[0]) : undefined,
      syncRuns: runs.map(toSyncDto)
    }
  }

  async synchronize(scope: LifecycleScope, input: { confirmOverwrite: boolean }) {
    const definition = await this.ensureDefinition(scope)
    const run = await this.syncRepository.save(this.syncRepository.create({
      ...scopedColumns(scope),
      definitionId: definition.id,
      resourceId: definition.resourceId,
      semanticVersion: definition.semanticVersion,
      sourceRevision: definition.revision,
      status: 'pending'
    }))
    try {
      const configuration = this.dataXpert.configuration(scope)
      if (!configuration.enabled) {
        run.status = 'disabled'
        run.operation = 'ontology_system_disabled'
        run.errorMessage = '本体系统开关已关闭（ontologySystemEnabled=false），本体相关功能已屏蔽'
        run.completedAt = new Date()
        await this.syncRepository.save(run)
        return { run: toSyncDto(run), definition: toDefinitionDto(definition) }
      }
      if (!configuration.configured) {
        run.status = 'configuration_required'
        run.operation = 'configure_data_xpert_api'
        run.errorMessage = '尚未配置 dataXpertApiBaseUrl；同步程序已就绪，待 Data-Xpert 接入后执行'
        run.completedAt = new Date()
        await this.syncRepository.save(run)
        return { run: toSyncDto(run), definition: toDefinitionDto(definition) }
      }
      const result = await this.dataXpert.synchronize(scope, input)
      run.status = 'succeeded'
      run.operation = result.operation
      run.remoteDefinitionId = result.definitionId
      run.remoteSnapshotId = result.snapshotId || undefined
      run.remoteGraphVersion = result.graphVersion || undefined
      run.completedAt = new Date()
      definition.status = 'published'
      definition.publishedAt = new Date()
      await this.definitionRepository.manager.transaction(async (manager) => {
        await manager.getRepository(BomOntologySyncRunEntity).save(run)
        await manager.getRepository(BomOntologyDefinitionEntity).save(definition)
      })
      return { run: toSyncDto(run), definition: toDefinitionDto(definition), result }
    } catch (error) {
      run.status = 'failed'
      run.operation = 'sync_failed'
      run.errorMessage = error instanceof Error ? error.message : 'Data-Xpert 同步失败'
      run.completedAt = new Date()
      await this.syncRepository.save(run)
      throw error
    }
  }

  private async ensureDefinition(scope: LifecycleScope) {
    const definition = toJsonObject(buildBomOntologyDefinitionDraft())
    const hash = contentHash(definition)
    const existing = await this.definitionRepository.findOne({
      where: scopedWhere(scope, { resourceId: BOM_ONTOLOGY_RESOURCE_ID })
    })
    if (existing) {
      if (
        existing.contentHash !== hash
        || existing.semanticVersion !== BOM_ONTOLOGY_MANIFEST.version.semanticVersion
        || existing.baseIri !== BOM_ONTOLOGY_BASE_IRI
      ) {
        existing.name = DEFINITION_NAME
        existing.description = DEFINITION_DESCRIPTION
        existing.baseIri = BOM_ONTOLOGY_BASE_IRI
        existing.semanticVersion = BOM_ONTOLOGY_MANIFEST.version.semanticVersion
        existing.definition = definition
        existing.contentHash = hash
        existing.status = 'draft'
        existing.revision += 1
        return this.definitionRepository.save(existing)
      }
      return existing
    }
    return this.definitionRepository.save(this.definitionRepository.create({
      ...scopedColumns(scope),
      resourceId: BOM_ONTOLOGY_RESOURCE_ID,
      name: DEFINITION_NAME,
      description: DEFINITION_DESCRIPTION,
      baseIri: BOM_ONTOLOGY_BASE_IRI,
      semanticVersion: BOM_ONTOLOGY_MANIFEST.version.semanticVersion,
      status: 'draft',
      revision: 1,
      definition,
      contentHash: hash
    }))
  }
}

function toDefinitionDto(entity: BomOntologyDefinitionEntity) {
  return {
    id: entity.id,
    resourceId: entity.resourceId,
    name: entity.name,
    description: entity.description,
    baseIri: entity.baseIri,
    semanticVersion: entity.semanticVersion,
    status: entity.status,
    revision: entity.revision,
    definition: entity.definition,
    contentHash: entity.contentHash,
    releaseNotes: BOM_ONTOLOGY_MANIFEST.version.notes,
    publishedAt: entity.publishedAt?.toISOString(),
    updatedAt: entity.updatedAt?.toISOString()
  }
}

function toSyncDto(entity: BomOntologySyncRunEntity) {
  return {
    id: entity.id,
    resourceId: entity.resourceId,
    semanticVersion: entity.semanticVersion,
    sourceRevision: entity.sourceRevision,
    status: entity.status,
    operation: entity.operation,
    remoteDefinitionId: entity.remoteDefinitionId,
    remoteSnapshotId: entity.remoteSnapshotId,
    remoteGraphVersion: entity.remoteGraphVersion,
    errorMessage: entity.errorMessage,
    createdAt: entity.createdAt?.toISOString(),
    completedAt: entity.completedAt?.toISOString()
  }
}

function contentHash(value: JsonObject) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function toJsonObject(value: unknown): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject
}
