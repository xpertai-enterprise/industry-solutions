import { beginMappingReview, beginMappingReviewSchema, getMappingReview, mappingReviewContext, mappingReviewContextSchema, confirmMappingReview } from './pbom-mapping-review'
import { submitMappingDecisionsSchema } from '../../../domain/pbom-mapping-confirmation'
import { exportPbomObjectPackage } from './pbom-object-exchange'
import { importPbomObjectData, importPbomObjectDataSchema } from './pbom-object-batch'
import { readExtractionBatch, submitExtractionBatch, extractionBatchContextSchema, submitExtractionBatchSchema, extractionBatchProgress } from './pbom-batch-extraction'
import { previewPbomObjectMatch, pbomObjectMatchSchema } from './pbom-object-matching'
import { pbomFeatureWorkspace, savePbomFeatureWorkspace, type SavePbomFeatureWorkspace } from './pbom-feature-workspace'
import { ownsPbomFeature, pbomNodeOwner } from '../../../domain/pbom-feature-ownership'
import { getSuperBomFeatures } from '../../../domain/super-bom-model'
import { copyNodeFeatures } from './pbom-document/copy-node-features'
import { PbomNodeFeatureEntity } from '../../../infrastructure/entities/pbom-document.entities'
import { reservePbomExtraction, getPbomExtraction, pbomExtractionContext, submitPbomExtraction, type ExtractionSubmission, startPbomExtractionSchema, extractionContextSchema } from './pbom-extraction'
import type { z } from 'zod/v3'
import type { AgentMiddlewareAssistantTaskResult } from '@xpert-ai/plugin-sdk'
import { loadPbomOverview } from './pbom-overview'
import type { OverviewFilter } from '../../../domain/pbom-overview'
import { createHash, randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, ILike, In, type EntityManager } from 'typeorm'
import { parseSuperBomModel, type SuperBomFeature, type SuperBomModel } from '../../../domain/super-bom-model'
import type { JsonObject, JsonValue, LifecycleScope, ValidationIssue } from '../../../domain/types'
import {
  PbomFeatureValueEntity,
  PbomFeatureCandidateEntity,
  PbomImportRunEntity,
  PbomExtractionRunEntity,
  PbomNodeEntity,
  PbomRootEntity,
  PbomSearchProjectionEntity,
  SuperBomFamilyEntity,
  SuperBomVersionEntity
} from '../../../infrastructure/entities'
import { PbomSyncClient, type PbomSyncSnapshot } from '../../../infrastructure/pbom-sync.client'
import { scopedColumns, scopedWhere } from '../../core/scope'
import { PbomWorkbookService, type PbomWorkbookFeature, type PbomWorkbookInspection } from './pbom-workbook.service'
import { addPbomFeature, addPbomFeatureSchema, validateManualPbomValue, unusedPbomFeatures, type AddPbomFeatureInput } from './pbom-feature-maintenance'

interface PreparedSuperBomRebind {
  source: PbomRootEntity
  targetVersion: SuperBomVersionEntity
  targetFamily: SuperBomFamilyEntity
  inspection: PbomWorkbookInspection
  featureCoverage: ReturnType<typeof featureCoverage> | undefined
  projectedContentHash: string
  existingTarget: PbomRootEntity | undefined
  disposition: 'reuse_existing_revision' | 'create_new_revision'
  nextRevision: number
  objectSnapshot: JsonObject
}

@Injectable()
export class PbomLibraryService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly workbooks: PbomWorkbookService,
    private readonly syncClient: PbomSyncClient
  ) {}

  beginMappingReview(scope: LifecycleScope, input: z.infer<typeof beginMappingReviewSchema>) { return this.dataSource.transaction(m => beginMappingReview(m, scope, input)) }
  mappingReview(scope: LifecycleScope, runId: string, cancel = false) { return this.dataSource.transaction(m => getMappingReview(m, scope, runId, cancel)) }
  mappingReviewContext(scope: LifecycleScope, input: z.infer<typeof mappingReviewContextSchema>) { return this.dataSource.transaction(m => mappingReviewContext(m, scope, input)) }
  confirmMappingReview(scope: LifecycleScope, input: z.infer<typeof submitMappingDecisionsSchema>) { return this.dataSource.transaction(m => confirmMappingReview(m, scope, input)) }

  overview(scope: LifecycleScope, filter: OverviewFilter = {}, rootIds?: string[]) {
    return this.dataSource.transaction('REPEATABLE READ', manager => loadPbomOverview(manager, scope, filter, rootIds))
  }

  async list(scope: LifecycleScope, input: { rootIds?: string[]; page?: number; pageSize?: number; search?: string; status?: string }) {
    const page = Math.max(1, input.page ?? 1)
    const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 30))
    const where = input.search?.trim()
      ? [
          scopedWhere<PbomRootEntity>(scope, { name: ILike(`%${escapeLike(input.search.trim())}%`) }),
          scopedWhere<PbomRootEntity>(scope, { itemNumber: ILike(`%${escapeLike(input.search.trim())}%`) })
        ]
      : scopedWhere<PbomRootEntity>(scope, input.status && input.status !== 'all' ? { status: input.status as PbomRootEntity['status'] } : {})
    const [items, total] = await this.dataSource.manager.getRepository(PbomRootEntity).findAndCount({
      where: input.rootIds ? [where].flat().map(filter => ({ ...filter, id: In(input.rootIds!) })) : where,
      order: { status: 'ASC', updatedAt: 'DESC' },
      skip: (page - 1) * pageSize,
      take: pageSize
    })
    return { items: items.map(rootDto), total, page, pageSize, sync: this.syncClient.configuration(scope) }
  }

  async get(scope: LifecycleScope, rootId: string) {
    const manager = this.dataSource.manager
    const root = await manager.getRepository(PbomRootEntity).findOne({ where: scopedWhere<PbomRootEntity>(scope, { id: rootId }) })
    if (!root) throw new Error('标准 PBOM 不存在')
    const [nodes, features, projections, nodeFeatures] = await Promise.all([
      manager.getRepository(PbomNodeEntity).find({ where: scopedWhere<PbomNodeEntity>(scope, { rootId }), order: { sortIndex: 'ASC' } }),
      manager.getRepository(PbomFeatureValueEntity).find({ where: scopedWhere<PbomFeatureValueEntity>(scope, { rootId }), order: { featureKey: 'ASC' } }),
      manager.getRepository(PbomSearchProjectionEntity).find({ where: scopedWhere<PbomSearchProjectionEntity>(scope, { rootId }), order: { updatedAt: 'DESC' } }),
      manager.getRepository(PbomNodeFeatureEntity).find({ where: scopedWhere<PbomNodeFeatureEntity>(scope, { rootId }), order: { nodeKey: 'ASC', featureKey: 'ASC' } })
    ])
    return {
      workspace: await pbomFeatureWorkspace(manager, scope, root).catch(error => ({ modelReady: false, message: error instanceof Error ? error.message : '特征模型不可用' })),
      root: rootDto(root),
      nodes: nodes.map(nodeDto),
      features: features.map(featureDto),
      nodeFeatures,
      projections: projections.map((projection) => ({
        knowledgebaseId: projection.knowledgebaseId,
        indexVersion: projection.indexVersion,
        rootContentHash: projection.rootContentHash,
        status: projection.status,
        vectorStatus: projection.vectorStatus ?? 'unavailable',
        graphStatus: projection.graphStatus ?? 'unavailable',
        graphSourceVersion: projection.graphSourceVersion ?? null,
        graphPublicationId: projection.graphPublicationId ?? null,
        chunkCount: projection.chunkCount,
        documentId: projection.documentId ?? null,
        folderId: projection.folderId ?? null,
        folderPath: projection.folderPath ?? null,
        errorMessage: projection.errorMessage ?? null,
        indexedAt: projection.indexedAt?.toISOString() ?? null
      }))
    }
  }

  async revisions(scope: LifecycleScope, rootId: string) {
    const repo = this.dataSource.getRepository(PbomRootEntity)
    const root = await repo.findOneByOrFail(scopedWhere<PbomRootEntity>(scope, { id: rootId }))
    return (await repo.find({ where: scopedWhere<PbomRootEntity>(scope, { rootExternalKey: root.rootExternalKey }), order: { revision: 'DESC' } })).map(rootDto)
  }

  async publishedSuperBomOptions(scope: LifecycleScope) {
    const manager = this.dataSource.manager
    const versions = await manager.getRepository(SuperBomVersionEntity).find({ where: scopedWhere<SuperBomVersionEntity>(scope, { status: 'published' }), order: { publishedAt: 'DESC' } })
    const familyIds = [...new Set(versions.map((item) => item.familyId))]
    const families = familyIds.length ? await manager.getRepository(SuperBomFamilyEntity).find({ where: scopedWhere<SuperBomFamilyEntity>(scope, { id: In(familyIds) }) }) : []
    return versions.filter(version => { try { parseSuperBomModel(version.model); return true } catch { return false } }).map((version) => {
      const family = families.find((item) => item.id === version.familyId)
      return {
        id: version.id,
        version: version.version,
        familyId: version.familyId,
        familyCode: family?.code ?? '',
        familyName: family?.name ?? '',
        label: `${family?.code ?? 'SUPER-BOM'} / ${version.version}`,
        contentHash: version.contentHash ?? ''
      }
    })
  }

  exportObjectPackage(scope: LifecycleScope, rootId: string) { return this.dataSource.transaction('REPEATABLE READ', manager => exportPbomObjectPackage(manager, scope, rootId)) }
  importObjectPackage(scope: LifecycleScope, input: z.infer<typeof importPbomObjectDataSchema>) { return this.dataSource.transaction(manager => importPbomObjectData(manager, scope, input)) }

  previewObjectMatch(scope: LifecycleScope, input: z.infer<typeof pbomObjectMatchSchema>) { return this.dataSource.transaction('REPEATABLE READ', manager => previewPbomObjectMatch(manager, scope, input)) }

  async saveFeatures(scope: LifecycleScope, input: SavePbomFeatureWorkspace) {
    const result = await this.dataSource.transaction(manager => savePbomFeatureWorkspace(manager, scope, input))
    return { ...result, root: rootDto(result.root) }
  }

  availableFeatures(scope: LifecycleScope, rootId: string) {
    return unusedPbomFeatures(this.dataSource.manager, scope, rootId)
  }

  reserveExtraction(scope: LifecycleScope, input: z.infer<typeof startPbomExtractionSchema>) {
    return this.dataSource.transaction(manager => reservePbomExtraction(manager, scope, input))
  }
  extractionContext(scope: LifecycleScope, input: z.infer<typeof extractionContextSchema>) {
    return this.dataSource.transaction('REPEATABLE READ', manager => pbomExtractionContext(manager, scope, input))
  }
  submitExtraction(scope: LifecycleScope, input: ExtractionSubmission) {
    return this.dataSource.transaction(manager => submitPbomExtraction(manager, scope, input))
  }
  extractionRun(scope: LifecycleScope, runId: string) { return getPbomExtraction(this.dataSource.manager, scope, runId) }
  extractionBatchContext(scope: LifecycleScope, input: z.infer<typeof extractionBatchContextSchema>) { return this.dataSource.transaction(manager => readExtractionBatch(manager, scope, extractionBatchContextSchema.parse(input))) }
  submitExtractionBatch(scope: LifecycleScope, input: z.infer<typeof submitExtractionBatchSchema>) { return this.dataSource.transaction(manager => submitExtractionBatch(manager, scope, submitExtractionBatchSchema.parse(input))) }
  extractionBatchProgress(scope: LifecycleScope, runId: string) { return extractionBatchProgress(this.dataSource.manager, scope, runId) }
  async extractionHistory(scope: LifecycleScope, rootId: string, page = 1) {
    const root = await this.dataSource.getRepository(PbomRootEntity).findOneByOrFail(scopedWhere<PbomRootEntity>(scope, { id: rootId }))
    const pageSize = 20
    page = Math.max(1, Math.floor(page))
    const [items, total] = await this.dataSource.getRepository(PbomExtractionRunEntity).createQueryBuilder('run')
      .innerJoin(PbomRootEntity, 'source', 'source.id = run.rootId AND source.scopeKey = run.scopeKey')
      .where(scopedWhere<PbomExtractionRunEntity>(scope, {}))
      .andWhere('source.rootExternalKey = :key', { key: root.rootExternalKey })
      .orderBy('run.createdAt', 'DESC').addOrderBy('run.id', 'DESC').skip((page - 1) * pageSize).take(pageSize).getManyAndCount()
    return { items, total, page, pageSize }
  }
  latestExtraction(scope: LifecycleScope, rootId: string) {
    return this.dataSource.getRepository(PbomExtractionRunEntity).findOne({ where: [scopedWhere<PbomExtractionRunEntity>(scope, { rootId }), scopedWhere<PbomExtractionRunEntity>(scope, { resultRootId: rootId })], order: { createdAt: 'DESC' } })
  }
  updateExtractionTask(scope: LifecycleScope, runId: string, task: AgentMiddlewareAssistantTaskResult) {
    return this.dataSource.transaction(async manager => {
      const repo = manager.getRepository(PbomExtractionRunEntity)
      const run = await repo.findOneOrFail({ where: scopedWhere<PbomExtractionRunEntity>(scope, { id: runId }), lock: { mode: 'pessimistic_write' } })
      run.task = { ...run.task, ...task }
      if (run.status !== 'succeeded') {
        const terminal = !['queued', 'running', 'unknown'].includes(task.status)
        run.status = terminal ? 'failed' : 'running'
        if (terminal) run.errorMessage = task.errorMessage || 'Agent 已结束，但未提交有效提取结果'
      }
      return repo.save(run)
    })
  }

  async addFeature(scope: LifecycleScope, input: AddPbomFeatureInput) {
    const result = await this.dataSource.transaction(manager => addPbomFeature(manager, scope, input))
    return { ...result, root: rootDto(result.root) }
  }

  async previewWorkbook(scope: LifecycleScope, file: { buffer: Buffer; originalname?: string }, superBomVersionId?: string) {
    const parsed = this.workbooks.inspect(file)
    const { inspection, featureCoverage } = superBomVersionId
      ? await this.applySuperBomContract(scope, parsed, superBomVersionId)
      : { inspection: parsed, featureCoverage: undefined }
    const duplicate = inspection.root ? await this.dataSource.manager.getRepository(PbomRootEntity).findOne({
      where: scopedWhere<PbomRootEntity>(scope, {
        rootExternalKey: inspection.root.rootExternalKey,
        ...(superBomVersionId ? { superBomVersionId } : {}),
        status: 'active'
      }),
      order: { revision: 'DESC' }
    }) : undefined
    return { ...inspection, featureCoverage, duplicate: duplicate ? rootDto(duplicate) : null }
  }

  async importWorkbook(scope: LifecycleScope, file: { buffer: Buffer; originalname?: string }, superBomVersionId: string) {
    const parsed = this.workbooks.inspect(file)
    const { inspection } = await this.applySuperBomContract(scope, parsed, superBomVersionId)
    if (!inspection.canCommit || !inspection.root) throw new Error(inspection.validationIssues.find((item) => item.severity === 'error')?.message ?? '标准 PBOM 工作簿未通过校验')
    const imported = await this.dataSource.transaction((manager) => this.ingest(manager, scope, inspection, {
      sourceType: 'upload',
      sourceSystem: 'workbook',
      superBomVersionId,
      sourceFileName: inspection.fileName,
      sourceFileHash: inspection.sourceFileHash,
      worksheetName: inspection.worksheetName
    }))
    return { ...imported, importMode: inspection.importMode, indexDeferred: inspection.importMode === 'structure_only' || !inspection.features.length }
  }

  async synchronize(scope: LifecycleScope) {
    if (!this.syncClient.configuration(scope).configured) {
      const run = await this.dataSource.manager.getRepository(PbomImportRunEntity).save(this.dataSource.manager.getRepository(PbomImportRunEntity).create({
        ...scopedColumns(scope), mode: 'sync', status: 'configuration_required', sourceSystem: 'external-pbom-api',
        insertedCount: 0, replacedCount: 0, validationIssues: [],
        errorMessage: '尚未配置 pbomSyncApiBaseUrl；同步程序已就绪，待 PLM/SAP PBOM 接口接入后执行', completedAt: new Date()
      }))
      return { status: run.status, runId: run.id, inserted: 0, unchanged: 0, failed: 0 }
    }
    const snapshots = await this.syncClient.fetchSnapshots(scope)
    let inserted = 0
    let unchanged = 0
    let failed = 0
    const results: JsonObject[] = []
    for (const snapshot of snapshots) {
      try {
        const result = await this.dataSource.transaction((manager) => this.ingest(manager, scope, snapshotInspection(snapshot), {
          sourceType: 'sync', sourceSystem: snapshot.sourceSystem, sourceRevision: snapshot.sourceRevision,
          superBomVersionId: snapshot.superBomVersionId
        }))
        if (result.status === 'unchanged') unchanged += 1
        else inserted += 1
        results.push(result as unknown as JsonObject)
      } catch (error) {
        failed += 1
        await this.recordFailedSync(scope, snapshot, error)
        results.push({ rootExternalKey: snapshot.rootExternalKey, status: 'failed', message: errorMessage(error) })
      }
    }
    return { status: failed ? 'completed_with_errors' : 'succeeded', inserted, unchanged, failed, results }
  }

  async setStatus(scope: LifecycleScope, rootId: string, status: 'active' | 'inactive') {
    const repository = this.dataSource.manager.getRepository(PbomRootEntity)
    const root = await repository.findOne({ where: scopedWhere<PbomRootEntity>(scope, { id: rootId }) })
    if (!root) throw new Error('标准 PBOM 不存在')
    root.status = status
    return rootDto(await repository.save(root))
  }

  async previewSuperBomRebind(scope: LifecycleScope, rootId: string, targetSuperBomVersionId: string) {
    const prepared = await this.prepareSuperBomRebind(this.dataSource.manager, scope, rootId, targetSuperBomVersionId)
    return rebindPreviewDto(prepared)
  }

  async rebindSuperBomVersion(
    scope: LifecycleScope,
    rootId: string,
    targetSuperBomVersionId: string,
    expectedRevision: number
  ) {
    return this.dataSource.transaction(async (manager) => {
      const prepared = await this.prepareSuperBomRebind(manager, scope, rootId, targetSuperBomVersionId, true)
      if (prepared.source.revision !== expectedRevision) {
        throw new Error(`PBOM 修订已变化：期望 R${expectedRevision}，当前为 R${prepared.source.revision}，请刷新后重试`)
      }
      const blockingIssue = prepared.inspection.validationIssues.find((issue) => issue.severity === 'error')
      if (!prepared.inspection.canCommit || blockingIssue) throw new Error(blockingIssue?.message ?? 'PBOM 无法关联到所选超级 BOM 版本')

      const result = await this.ingest(manager, scope, prepared.inspection, {
        sourceType: prepared.source.sourceType,
        sourceSystem: prepared.source.sourceSystem,
        sourceRevision: prepared.source.sourceRevision,
        superBomVersionId: targetSuperBomVersionId,
        sourceFileName: prepared.source.sourceFileName,
        sourceFileHash: prepared.source.sourceFileHash,
        worksheetName: prepared.source.worksheetName,
        objectSnapshot: prepared.objectSnapshot
      })
      const nextRoot = result.root as ReturnType<typeof rootDto>
      if (result.status === 'succeeded' && nextRoot.id !== prepared.source.id) {
        const components = await manager.getRepository(PbomNodeFeatureEntity).findBy(scopedWhere<PbomNodeFeatureEntity>(scope, { rootId: prepared.source.id }))
        const model = parseSuperBomModel(prepared.targetVersion.model)
        for (const fact of components) {
          const definition = getSuperBomFeatures(model).find(f => f.key === fact.featureKey)
          if (!definition || definition.ownerKind === 'root' || definition.unit !== fact.unit) throw new Error('组件特征在目标超级 BOM 中的定义或单位已变化，请通过文档更新重新校验归属')
          const node = prepared.inspection.nodes.find(n => n.nodeKey === fact.nodeKey)
          if (!node || !ownsPbomFeature(definition, pbomNodeOwner(node), model)) throw new Error('组件特征归属在目标超级 BOM 中不匹配')
        }
        const count = await copyNodeFeatures(manager, scope, prepared.source.id, nextRoot.id)
        if (count) { nextRoot.featureCount += count; await manager.getRepository(PbomRootEntity).update(scopedWhere<PbomRootEntity>(scope, { id: nextRoot.id }), { featureCount: nextRoot.featureCount }) }
        const candidateRepository = manager.getRepository(PbomFeatureCandidateEntity)
        const candidates = await candidateRepository.findBy(scopedWhere<PbomFeatureCandidateEntity>(scope, { rootId: prepared.source.id }))
        if (candidates.length) await candidateRepository.save(candidates.map(({ id, createdAt, updatedAt, ...c }) => ({ ...c, ...scopedColumns(scope), rootId: nextRoot.id })))
        const prior = await manager.getRepository(PbomFeatureValueEntity).findBy(scopedWhere<PbomFeatureValueEntity>(scope, { rootId: prepared.source.id }))
        for (const fact of prior) await manager.getRepository(PbomFeatureValueEntity).update(scopedWhere<PbomFeatureValueEntity>(scope, { rootId: nextRoot.id, featureKey: fact.featureKey }), { valueSource: fact.valueSource, ...(fact.evidence ? { evidence: fact.evidence } : {}) })
      }
      if (nextRoot.id !== prepared.source.id && prepared.source.status === 'active') {
        prepared.source.status = 'inactive'
        await manager.getRepository(PbomRootEntity).save(prepared.source)
      }
      return {
        ...result,
        previousRoot: rootDto(prepared.source),
        rebind: rebindPreviewDto(prepared)
      }
    })
  }

  private async prepareSuperBomRebind(
    manager: EntityManager,
    scope: LifecycleScope,
    rootId: string,
    targetSuperBomVersionId: string,
    lockSource = false
  ): Promise<PreparedSuperBomRebind> {
    const rootRepository = manager.getRepository(PbomRootEntity)
    const source = await rootRepository.findOne({
      where: scopedWhere<PbomRootEntity>(scope, { id: rootId }),
      ...(lockSource ? { lock: { mode: 'pessimistic_write' as const } } : {})
    })
    if (!source) throw new Error('标准 PBOM 不存在')

    const [nodes, features, targetVersion] = await Promise.all([
      manager.getRepository(PbomNodeEntity).find({ where: scopedWhere<PbomNodeEntity>(scope, { rootId }), order: { sortIndex: 'ASC' } }),
      manager.getRepository(PbomFeatureValueEntity).find({ where: scopedWhere<PbomFeatureValueEntity>(scope, { rootId }), order: { featureKey: 'ASC' } }),
      manager.getRepository(SuperBomVersionEntity).findOne({
        where: scopedWhere<SuperBomVersionEntity>(scope, { id: targetSuperBomVersionId, status: 'published' })
      })
    ])
    if (!targetVersion?.contentHash) throw new Error('目标超级 BOM 版本不存在、尚未发布或缺少内容哈希')
    const targetFamily = await manager.getRepository(SuperBomFamilyEntity).findOne({
      where: scopedWhere<SuperBomFamilyEntity>(scope, { id: targetVersion.familyId, status: 'active' })
    })
    if (!targetFamily) throw new Error('目标超级 BOM 产品族不存在或未启用')

    const validationIssues: ValidationIssue[] = []
    if (source.status !== 'active') validationIssues.push({
      code: 'pbom_rebind_source_inactive', severity: 'error', message: '只能为当前启用的 PBOM 修订更改超级 BOM 版本'
    })
    if (source.superBomVersionId === targetVersion.id) validationIssues.push({
      code: 'pbom_rebind_target_unchanged', severity: 'error', message: '目标超级 BOM 版本与当前关联版本相同'
    })
    if (source.superBomFamilyId !== targetVersion.familyId) validationIssues.push({
      code: 'pbom_rebind_family_mismatch', severity: 'error', message: '更改关联仅允许选择同一产品族的已发布超级 BOM 版本；跨产品族请重新导入 PBOM'
    })

    const storedInspection: PbomWorkbookInspection = {
      fileName: source.sourceFileName ?? `${source.itemNumber}-R${source.revision}`,
      sourceFileHash: source.sourceFileHash ?? source.contentHash,
      worksheetName: source.worksheetName,
      root: {
        rootExternalKey: source.rootExternalKey,
        itemNumber: source.itemNumber,
        name: source.name,
        description: source.description,
        version: source.version
      },
      nodes: nodes.map((node) => ({
        nodeKey: node.nodeKey,
        parentNodeKey: node.parentNodeKey,
        level: node.level,
        sortIndex: node.sortIndex,
        itemNumber: node.itemNumber,
        name: node.name,
        description: node.description,
        quantity: node.quantity,
        unit: node.unit,
        version: node.version,
        referenceDesignator: node.referenceDesignator,
        material: node.material,
        dimension: node.dimension,
        remark: node.remark,
        attributes: node.attributes
      })),
      features: features.map((feature) => ({
        featureKey: feature.featureKey,
        featureName: feature.featureName,
        normalizedValue: feature.normalizedValue,
        unit: feature.unit
      })),
      validationIssues,
      canCommit: validationIssues.length === 0
    }
    const contract = await this.applySuperBomContract(scope, storedInspection, targetVersion.id, manager)
    const history = await rootRepository.find({
      where: scopedWhere<PbomRootEntity>(scope, { rootExternalKey: source.rootExternalKey }),
      order: { revision: 'DESC' }
    })
    const [nodeFeatures, candidates] = await Promise.all([
      manager.getRepository(PbomNodeFeatureEntity).findBy(scopedWhere<PbomNodeFeatureEntity>(scope, { rootId })),
      manager.getRepository(PbomFeatureCandidateEntity).findBy(scopedWhere<PbomFeatureCandidateEntity>(scope, { rootId }))
    ])
    const targetModel = parseSuperBomModel(targetVersion.model)
    for (const fact of [...nodeFeatures, ...candidates]) {
      const definition = getSuperBomFeatures(targetModel).find(f => f.key === fact.featureKey)
      const node = fact.nodeKey ? nodes.find(n => n.nodeKey === fact.nodeKey) : undefined
      try {
        if (!definition || (fact.nodeKey && !node) || !ownsPbomFeature(definition, node ? pbomNodeOwner(node) : undefined, targetModel)) throw new Error('对象归属不匹配')
        if ((definition.unit ?? '') !== (fact.unit ?? '')) throw new Error('单位不一致')
        validateManualPbomValue(definition, addPbomFeatureSchema.shape.value.parse('normalizedValue' in fact ? fact.normalizedValue : fact.value))
      } catch (e) { contract.inspection.validationIssues.push({ code: 'pbom_object_feature_incompatible', severity: 'error', target: fact.featureKey, message: e instanceof Error ? e.message : '对象特征不兼容' }); contract.inspection.canCommit = false }
    }
    const objectSnapshot = {
      nodeFeatures: nodeFeatures.map(f => ({ nodeKey: f.nodeKey, featureKey: f.featureKey, value: f.normalizedValue, unit: f.unit ?? null, evidence: f.evidence ?? null, valueSource: f.valueSource })),
      candidates: candidates.map(c => ({ nodeKey: c.nodeKey, featureKey: c.featureKey, value: c.value, unit: c.unit ?? null, evidence: c.evidence, runId: c.runId, status: c.status })),
      rootEvidence: features.map(f => ({ featureKey: f.featureKey, valueSource: f.valueSource, evidence: f.evidence ?? null }))
    } as unknown as JsonObject
    const projectedContentHash = hash({
      superBomContentHash: targetVersion.contentHash,
      root: contract.inspection.root,
      nodes: contract.inspection.nodes,
      features: contract.inspection.features, objectSnapshot
    })
    const existingTarget = history.find((item) => item.superBomVersionId === targetVersion.id && item.status === 'active')
    return {
      source,
      targetVersion,
      targetFamily,
      inspection: contract.inspection,
      featureCoverage: contract.featureCoverage,
      projectedContentHash,
      existingTarget,
      disposition: existingTarget?.contentHash === projectedContentHash ? 'reuse_existing_revision' as const : 'create_new_revision' as const,
      objectSnapshot, nextRevision: (history[0]?.revision ?? 0) + 1
    }
  }

  private async applySuperBomContract(
    scope: LifecycleScope,
    inspection: PbomWorkbookInspection,
    superBomVersionId: string,
    manager: EntityManager = this.dataSource.manager
  ) {
    const version = await manager.getRepository(SuperBomVersionEntity).findOne({
      where: scopedWhere<SuperBomVersionEntity>(scope, { id: superBomVersionId, status: 'published' })
    })
    if (!version) {
      const issue: ValidationIssue = { code: 'super_bom_version_unavailable', severity: 'error', message: '所选超级 BOM 版本不存在或尚未发布' }
      return {
        inspection: { ...inspection, validationIssues: [...inspection.validationIssues, issue], canCommit: false },
        featureCoverage: undefined
      }
    }
    const model = parseSuperBomModel(version.model)
    const definitions = new Map(getSuperBomFeatures(model).map((feature) => [normalizeKey(feature.key), feature]))
    const invalid = inspection.features.filter((feature) => !definitions.has(normalizeKey(feature.featureKey)))
    const normalizedFeatures = inspection.features
      .filter((feature) => definitions.has(normalizeKey(feature.featureKey)))
      .map((feature) => normalizeFeature(feature, definitions.get(normalizeKey(feature.featureKey))!))
    const provided = new Set(normalizedFeatures.map((feature) => normalizeKey(feature.featureKey)))
    const required = getSuperBomFeatures(model).filter((feature) => feature.matchPolicy.requiredForMatch)
    const missingRequired = required.filter((feature) => !provided.has(normalizeKey(feature.key)))
    const contractIssues: ValidationIssue[] = [
      ...(invalid.length ? [{
        code: 'pbom_feature_not_defined',
        severity: 'error' as const,
        message: `PBOM 特征未在所选超级 BOM 中定义：${invalid.map((feature) => feature.featureKey).join('、')}`
      }] : []),
      ...(missingRequired.length ? [{
        code: 'pbom_required_features_missing',
        severity: 'warning' as const,
        message: `PBOM 可导入并参与召回，但缺少 ${missingRequired.length} 个必选匹配特征，补齐前不能通过 Feature 选择门禁：${missingRequired.map((feature) => feature.name || feature.key).join('、')}`
      }] : [])
    ]
    const validationIssues = [...inspection.validationIssues, ...contractIssues]
    return {
      inspection: {
        ...inspection,
        features: normalizedFeatures,
        validationIssues,
        canCommit: Boolean(inspection.root) && !validationIssues.some((issue) => issue.severity === 'error')
      },
      featureCoverage: featureCoverage(model, normalizedFeatures)
    }
  }

  private async ingest(
    manager: EntityManager,
    scope: LifecycleScope,
    inspection: PbomWorkbookInspection,
    source: {
      sourceType: 'upload' | 'sync' | 'agent'
      sourceSystem: string
      sourceRevision?: string
      superBomVersionId: string
      sourceFileName?: string
      sourceFileHash?: string
      worksheetName?: string
      objectSnapshot?: JsonObject
    }
  ) {
    if (!inspection.root) throw new Error('标准 PBOM 缺少根节点')
    const version = await manager.getRepository(SuperBomVersionEntity).findOne({ where: scopedWhere<SuperBomVersionEntity>(scope, { id: source.superBomVersionId, status: 'published' }) })
    if (!version?.contentHash) throw new Error('所选超级 BOM 必须是已发布且具有内容哈希的版本')
    const family = await manager.getRepository(SuperBomFamilyEntity).findOne({ where: scopedWhere<SuperBomFamilyEntity>(scope, { id: version.familyId, status: 'active' }) })
    if (!family) throw new Error('所选超级 BOM 产品族不存在或未启用')
    const model = parseSuperBomModel(version.model)
    const allowedFeatures = new Set(getSuperBomFeatures(model).filter(item => item.ownerKind === 'root').map((item) => normalizeKey(item.key)))
    const invalidFeatures = inspection.features.filter((item) => !allowedFeatures.has(normalizeKey(item.featureKey)))
    if (invalidFeatures.length) throw new Error(`PBOM 特征未在所选超级 BOM 中定义：${invalidFeatures.map((item) => item.featureKey).join('、')}`)
    const definitions = new Map(getSuperBomFeatures(model).map((feature) => [normalizeKey(feature.key), feature]))
    const normalizedFeatures = inspection.features.map((feature) => normalizeFeature(feature, definitions.get(normalizeKey(feature.featureKey))!))
    const contentHash = hash({ superBomContentHash: version.contentHash, root: inspection.root, nodes: inspection.nodes, features: normalizedFeatures, ...(source.objectSnapshot ? { objectSnapshot: source.objectSnapshot } : {}) })
    const rootRepository = manager.getRepository(PbomRootEntity)
    const history = await rootRepository.find({ where: scopedWhere<PbomRootEntity>(scope, { rootExternalKey: inspection.root.rootExternalKey }), order: { revision: 'DESC' } })
    const current = history.find((item) => item.superBomVersionId === version.id && item.status === 'active')
    if (current?.contentHash === contentHash) {
      const run = await this.recordRun(manager, scope, {
        mode: source.sourceType, status: 'unchanged', rootId: current.id, sourceSystem: source.sourceSystem,
        sourceFileName: source.sourceFileName, sourceRevision: source.sourceRevision, insertedCount: 0, replacedCount: 0,
        validationIssues: inspection.validationIssues
      })
      return { status: 'unchanged', root: rootDto(current), runId: run.id }
    }
    if (current) { current.status = 'inactive'; await rootRepository.save(current) }
    const importBatchId = randomUUID()
    const now = new Date()
    const root = await rootRepository.save(rootRepository.create({
      ...scopedColumns(scope),
      ...inspection.root,
      revision: (history[0]?.revision ?? 0) + 1,
      productFamily: family.code,
      status: 'active',
      sourceType: source.sourceType,
      sourceSystem: source.sourceSystem,
      sourceRevision: source.sourceRevision,
      superBomFamilyId: family.id,
      superBomVersionId: version.id,
      superBomVersion: version.version,
      superBomContentHash: version.contentHash,
      sourceFileName: source.sourceFileName,
      sourceFileHash: source.sourceFileHash,
      worksheetName: source.worksheetName,
      importBatchId,
      nodeCount: inspection.nodes.length,
      featureCount: normalizedFeatures.length,
      contentHash,
      importedAt: now,
      synchronizedAt: source.sourceType === 'sync' ? now : undefined
    }))
    const nodeRepository = manager.getRepository(PbomNodeEntity)
    await nodeRepository.save(inspection.nodes.map((node) => nodeRepository.create({ ...scopedColumns(scope), rootId: root.id, ...node })))
    const featureRepository = manager.getRepository(PbomFeatureValueEntity)
    await featureRepository.save(normalizedFeatures.map((feature) => featureRepository.create({
      ...scopedColumns(scope),
      rootId: root.id,
      featureKey: feature.featureKey,
      featureName: feature.featureName,
      normalizedValue: feature.normalizedValue,
      unit: feature.unit,
      valueSource: source.sourceType === 'upload'
        ? feature.source === 'root_fact' ? 'upload:root_fact' : 'upload:feature_sheet'
        : source.sourceType
    })))
    const run = await this.recordRun(manager, scope, {
      mode: source.sourceType, status: 'succeeded', rootId: root.id, sourceSystem: source.sourceSystem,
      sourceFileName: source.sourceFileName, sourceRevision: source.sourceRevision,
      insertedCount: inspection.nodes.length + normalizedFeatures.length + 1,
      replacedCount: current ? 1 : 0,
      validationIssues: inspection.validationIssues
    })
    return { status: 'succeeded', root: rootDto(root), runId: run.id, replacedRootId: current?.id ?? null }
  }

  private recordRun(manager: EntityManager, scope: LifecycleScope, input: {
    mode: 'upload' | 'sync' | 'agent'
    status: PbomImportRunEntity['status']
    rootId?: string
    sourceSystem: string
    sourceFileName?: string
    sourceRevision?: string
    insertedCount: number
    replacedCount: number
    validationIssues: ValidationIssue[]
    errorMessage?: string
  }) {
    const repository = manager.getRepository(PbomImportRunEntity)
    return repository.save(repository.create({ ...scopedColumns(scope), ...input, completedAt: new Date() }))
  }

  private async recordFailedSync(scope: LifecycleScope, snapshot: PbomSyncSnapshot, error: unknown) {
    const repository = this.dataSource.manager.getRepository(PbomImportRunEntity)
    await repository.save(repository.create({
      ...scopedColumns(scope), mode: 'sync', status: 'failed', sourceSystem: snapshot.sourceSystem,
      sourceRevision: snapshot.sourceRevision, insertedCount: 0, replacedCount: 0, validationIssues: [],
      errorMessage: errorMessage(error), completedAt: new Date()
    }))
  }
}

function snapshotInspection(snapshot: PbomSyncSnapshot): PbomWorkbookInspection {
  return {
    fileName: `${snapshot.sourceSystem}:${snapshot.rootExternalKey}`,
    sourceFileHash: hash(snapshot),
    root: { rootExternalKey: snapshot.rootExternalKey, itemNumber: snapshot.itemNumber, name: snapshot.name, description: snapshot.description, version: snapshot.version },
    nodes: snapshot.nodes as never,
    features: snapshot.features as never,
    validationIssues: validateSnapshot(snapshot),
    canCommit: true
  }
}

function validateSnapshot(snapshot: PbomSyncSnapshot): ValidationIssue[] {
  const roots = snapshot.nodes.filter((item) => item.level === 0)
  if (roots.length !== 1) throw new Error(`同步 PBOM ${snapshot.rootExternalKey} 必须且只能包含一个层级 0 根节点`)
  const keys = new Set(snapshot.nodes.map((item) => item.nodeKey))
  for (const node of snapshot.nodes) if (node.parentNodeKey && !keys.has(node.parentNodeKey)) throw new Error(`同步 PBOM 节点 ${node.nodeKey} 引用了不存在的父节点 ${node.parentNodeKey}`)
  return snapshot.features.length ? [] : [{ code: 'pbom_features_missing', severity: 'warning', message: '同步快照未提供 PBOM 特征，无法参与有效匹配' }]
}

function normalizeFeature(feature: PbomWorkbookFeature, definition: SuperBomFeature): PbomWorkbookFeature {
  return {
    ...feature,
    featureKey: definition.key,
    featureName: definition.name,
    normalizedValue: normalizeFeatureValue(feature.normalizedValue, definition)
  }
}

function normalizeFeatureValue(value: JsonValue, definition: SuperBomFeature): JsonValue {
  if (definition.valueType === 'number') {
    const number = typeof value === 'number' ? value : Number(value)
    return Number.isFinite(number) ? number : value
  }
  if (definition.valueType === 'boolean' && typeof value === 'string') {
    if (['true', 'yes', '是'].includes(value.trim().toLowerCase())) return true
    if (['false', 'no', '否'].includes(value.trim().toLowerCase())) return false
  }
  if (definition.valueType === 'enum' && typeof value === 'string') {
    const normalized = normalizeComparable(value)
    const option = definition.options.find((item) => [item['value'], item['code'], item['label']]
      .some((candidate) => typeof candidate === 'string' && normalizeComparable(candidate) === normalized))
    const optionValue = option?.['value']
    if (isJsonValue(optionValue)) return optionValue
  }
  return value
}

function featureCoverage(model: SuperBomModel, features: PbomWorkbookFeature[]) {
  const provided = new Set(features.map((feature) => normalizeKey(feature.featureKey)))
  const required = getSuperBomFeatures(model).filter((feature) => feature.ownerKind === 'root' && feature.matchPolicy.requiredForMatch)
  const missing = required.filter((feature) => !provided.has(normalizeKey(feature.key)))
  return {
    providedCount: features.length,
    definedCount: getSuperBomFeatures(model).filter(feature => feature.ownerKind === 'root').length,
    requiredForMatchCount: required.length,
    completeForMatch: missing.length === 0,
    missingRequiredFeatures: missing.map((feature) => ({ key: feature.key, name: feature.name }))
  }
}

function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return true
  if (Array.isArray(value)) return value.every(isJsonValue)
  return typeof value === 'object' && Object.values(value).every(isJsonValue)
}

function normalizeComparable(value: string) { return value.trim().toLowerCase().replace(/[\s_\-./]+/g, '') }

function rebindPreviewDto(prepared: PreparedSuperBomRebind) {
  return {
    canCommit: prepared.inspection.canCommit,
    disposition: prepared.disposition,
    current: {
      rootId: prepared.source.id,
      familyId: prepared.source.superBomFamilyId,
      familyCode: prepared.source.productFamily,
      versionId: prepared.source.superBomVersionId,
      version: prepared.source.superBomVersion,
      pbomRevision: prepared.source.revision
    },
    target: {
      familyId: prepared.targetFamily.id,
      familyCode: prepared.targetFamily.code,
      familyName: prepared.targetFamily.name,
      versionId: prepared.targetVersion.id,
      version: prepared.targetVersion.version,
      contentHash: prepared.targetVersion.contentHash
    },
    outcome: prepared.disposition === 'reuse_existing_revision'
      ? { revision: prepared.existingTarget?.revision ?? prepared.source.revision, rootId: prepared.existingTarget?.id ?? null }
      : { revision: prepared.nextRevision, rootId: null },
    featureCoverage: prepared.featureCoverage,
    validationIssues: prepared.inspection.validationIssues,
    projectedContentHash: prepared.projectedContentHash
  }
}

function rootDto(entity: PbomRootEntity) { return { id: entity.id, rootExternalKey: entity.rootExternalKey, itemNumber: entity.itemNumber, name: entity.name, description: entity.description, version: entity.version, revision: entity.revision, productFamily: entity.productFamily, status: entity.status, sourceType: entity.sourceType, sourceSystem: entity.sourceSystem, sourceRevision: entity.sourceRevision, superBomFamilyId: entity.superBomFamilyId, superBomVersionId: entity.superBomVersionId, superBomVersion: entity.superBomVersion, sourceFileName: entity.sourceFileName, nodeCount: entity.nodeCount, featureCount: entity.featureCount, contentHash: entity.contentHash, importedAt: entity.importedAt?.toISOString(), synchronizedAt: entity.synchronizedAt?.toISOString(), updatedAt: entity.updatedAt?.toISOString() } }
function nodeDto(entity: PbomNodeEntity) { return { id: entity.id, nodeKey: entity.nodeKey, parentNodeKey: entity.parentNodeKey, level: entity.level, sortIndex: entity.sortIndex, itemNumber: entity.itemNumber, name: entity.name, description: entity.description, quantity: entity.quantity, unit: entity.unit, version: entity.version, referenceDesignator: entity.referenceDesignator, material: entity.material, dimension: entity.dimension, remark: entity.remark, attributes: entity.attributes } }
function featureDto(entity: PbomFeatureValueEntity) { return { id: entity.id, featureKey: entity.featureKey, featureName: entity.featureName, normalizedValue: entity.normalizedValue, unit: entity.unit, valueSource: entity.valueSource, evidence: entity.evidence } }
function hash(value: unknown) { return createHash('sha256').update(stableJson(value)).digest('hex') }
function stableJson(value: unknown): string { if (value === null || typeof value !== 'object') return JSON.stringify(value); if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`; const object = value as Record<string, unknown>; return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(',')}}` }
function normalizeKey(value: string) { return value.trim().toLowerCase().replace(/[^a-z0-9._\u4e00-\u9fff-]+/g, '_') }
function escapeLike(value: string) { return value.replace(/[%_]/g, (match) => `\\${match}`) }
function errorMessage(error: unknown) { return error instanceof Error ? error.message : String(error) }
