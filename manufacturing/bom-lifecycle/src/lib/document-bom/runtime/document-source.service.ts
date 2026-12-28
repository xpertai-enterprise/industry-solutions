import { productEvidenceId } from './product-evidence'
import { slimClauseRefs } from './evidence-refs'
import { budgetPage, MAX_READ_CHARS, readQuerySchema, slimRowView } from './source-read-views'
import { sourceParserConfig } from './source-processing'
import { productsReferenceSource, sourceDeletionBlocker } from './source-deletion-policy'
import { Inject, Injectable } from '@nestjs/common'
import { XPERT_RUNTIME_CAPABILITIES_TOKEN, KnowledgebaseDocumentsRuntimeCapability, type KnowledgebaseDocumentFile, type WorkspacePortableFileReference, type XpertViewFileResource, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { In, IsNull, Like, type EntityManager } from 'typeorm'
import { CaseKnowledgeScopeService } from '../../application/nodes/source-package/case-knowledge-scope.service'
import { toKnowledgeDocumentReference } from '../../application/nodes/source-package/knowledge-document-reference'
import { scopedColumns, scopedWhere } from '../../application/core/scope'
import { DomainRuleViolation } from '../../domain/errors'
import { LifecycleAgentExecutionEntity, LifecycleSourceDocumentEntity } from '../../infrastructure/entities'
import { documentUploadSourceTypes } from '../blueprints'
import type { DocumentBomSourceType } from '../contracts'
import { DocumentBomStore, assertDocumentAuthority, documentHash, type DocumentTransaction } from './document-bom.store'
import { DocumentBomSourceReadEntity, DocumentBomSourceSnapshotEntity, LifecycleCaseProductEntity, ProductIntakeTaskEntity } from './document-bom.entities'
import { documentSourceSnapshotSchema, type DocumentActor, type DocumentMutation } from './contracts'

const sourcePageSchema = z.object({ documentId: z.string(), knowledgebaseId: z.string(), revision: z.string().min(1), sourceHash: z.string().nullish(), total: z.number().int().nonnegative(), chunks: z.array(z.object({ id: z.string().min(1), text: z.string(), page: z.number().int().positive().optional() })) })

@Injectable()
export class DocumentSourceService {
  constructor(private readonly store: DocumentBomStore, private readonly knowledge: CaseKnowledgeScopeService, @Inject(XPERT_RUNTIME_CAPABILITIES_TOKEN) private readonly capabilities: RuntimeCapabilityRegistry) {}

  /** Only opaque source IDs cross the iframe boundary. Resolve and authorize the original on every grant. */
  async originalFile(actor: DocumentActor, caseId: string, fileKey: string): Promise<XpertViewFileResource> {
    const key = z.object({ sourceId: z.string().uuid(), revision: z.string().min(1).max(300) }).strict().parse(JSON.parse(fileKey))
    await this.store.requireCase(this.store.dataSource.manager, caseId, actor.scope)
    const source = await this.store.dataSource.getRepository(LifecycleSourceDocumentEntity).findOne({ where: scopedWhere<LifecycleSourceDocumentEntity>(actor.scope, { id: key.sourceId, caseId }) })
    if (!source?.knowledgeDocumentId) throw new DomainRuleViolation('source_not_found', '来源文件不属于当前 Case')
    if (key.revision !== (source.snapshotRevision ?? 'unprocessed')) throw new DomainRuleViolation('source_revision_changed', '来源版本已变化，请刷新工作台后查看原文')
    const reference = await this.knowledge.requireSourceDocumentReference({ caseId, knowledgeDocumentId: source.knowledgeDocumentId, knowledgebaseId: source.knowledgebaseId, scope: actor.scope })
    // Studio's revision hashes ordered chunks; the Knowledge revision has a different identity.
    // Without a snapshot the Case row cannot hold stale evidence, so a first-parse hash drift must not claim a reprocessed source.
    const result = await this.capabilities.require(KnowledgebaseDocumentsRuntimeCapability).getDocumentStatus({ knowledgebaseId: reference.knowledgebaseId, documentIds: [source.knowledgeDocumentId] })
    const document = result.documents.find((item) => item.id === source.knowledgeDocumentId)
    if (source.snapshotRevision && reference.contentHash !== source.contentHash) {
      const record = await this.store.dataSource.getRepository(DocumentBomSourceSnapshotEntity).findOne({ where: scopedWhere<DocumentBomSourceSnapshotEntity>(actor.scope, { caseId, sourceId: source.id, sourceRevision: source.snapshotRevision }) })
      const evidence = record?.snapshot.evidence
      // Reindexing cannot invalidate the original file behind canonical evidence.
      // Old snapshots without a byte identity retain the stricter index check.
      if (evidence?.kind !== 'parsed_document' || !evidence.sourceHash || evidence.sourceHash !== document?.sourceHash) throw new DomainRuleViolation('source_revision_changed', '来源已重新处理，请刷新工作台后定位证据')
    }
    if (!document?.filePath) throw new DomainRuleViolation('original_file_unavailable', '该来源未保留可预览的原始文件')
    const fileName = document.name ?? source.name
    const mimeType = document.mimeType ?? 'application/octet-stream'
    const fileReference: WorkspacePortableFileReference = {
      source: 'platform.workspace.files',
      ...(actor.scope.tenantId ? { tenantId: actor.scope.tenantId } : {}),
      ...(actor.scope.organizationId ? { organizationId: actor.scope.organizationId } : {}),
      ...(actor.scope.userId ? { userId: actor.scope.userId } : {}),
      catalog: 'knowledges',
      knowledgeId: reference.knowledgebaseId,
      scopeId: reference.knowledgebaseId,
      filePath: document.filePath,
      workspacePath: document.filePath,
      originalName: fileName,
      name: fileName,
      mimeType,
      ...(typeof document.size === 'number' ? { size: document.size } : {})
    }
    return {
      reference: fileReference,
      fileName,
      mimeType,
      ...(typeof document.size === 'number' ? { size: document.size } : {})
    }
  }

  async processingOptions(actor: DocumentActor, input: { caseId: string; fileName: string; processor?: string; transformerIntegration?: string }) {
    await this.store.requireCase(this.store.dataSource.manager, input.caseId, actor.scope)
    const knowledgeScope = await this.knowledge.requireCaseScope(input.caseId, actor.scope)
    const sourceFolder = knowledgeScope.layerFolders.source
    if (!sourceFolder) throw new DomainRuleViolation('source_scope_unavailable', '来源知识库目录尚未准备好')
    return this.capabilities.require(KnowledgebaseDocumentsRuntimeCapability).getProcessingOptions({
      knowledgebaseId: sourceFolder.knowledgebaseId, fileName: input.fileName,
      processor: input.processor, transformerIntegration: input.transformerIntegration
    })
  }

  async upload(actor: DocumentActor, input: DocumentMutation & { sourceType: DocumentBomSourceType; processor?: string; transformerIntegration?: string }, file: KnowledgebaseDocumentFile) {
    assertDocumentAuthority(actor, 'upload_source')
    if (actor.surface !== 'view') throw new DomainRuleViolation('human_upload_required', 'Upload source files through the Studio')
    if (!Buffer.isBuffer(file.buffer) || !file.buffer.length || file.buffer.length > 100 * 1024 * 1024) throw new DomainRuleViolation('invalid_source_file', 'Select a non-empty source file of at most 100 MB')
    return this.store.mutate(actor, 'upload_source', { ...input, fileHash: documentHash({ bytes: file.buffer.toString('base64') }) }, async (tx) => {
      if (tx.documentCase.productsConfirmed || tx.documentCase.confirmedAt) throw new DomainRuleViolation('source_package_frozen', 'Create a new Case for a revised source package after confirming products')
      if (await this.hasRunningExecution(tx.manager, actor, input.caseId) || await tx.manager.getRepository(ProductIntakeTaskEntity).existsBy(scopedWhere<ProductIntakeTaskEntity>(actor.scope, { caseId: input.caseId, status: 'running' })))
        throw new DomainRuleViolation('source_task_running', 'Wait for identification to finish or stop it before changing source documents.')
      if (!documentUploadSourceTypes(tx.documentCase.kind).includes(input.sourceType)) throw new DomainRuleViolation('source_type_not_allowed', 'The source type must be a primary or supplementary document supported by this entry')
      const processing = await this.processingOptions(actor, { ...input, fileName: file.originalname ?? '' })
      if (processing.integrationRequired && !processing.selectedIntegrationId) throw new DomainRuleViolation('source_integration_required', '请选择当前解析引擎可用的系统集成')
      const upload = await this.knowledge.uploadSourceDocument({ caseId: input.caseId, scope: actor.scope, targetScope: 'case_specific', sourceType: input.sourceType, processor: 'default', documentProcessing: { processor: processing.processor, parserConfig: sourceParserConfig(processing) }, spreadsheetMode: 'form_document', file })
      const reference = await this.knowledge.requireSourceDocumentReference({ caseId: input.caseId, knowledgebaseId: upload.knowledgebaseId, knowledgeDocumentId: upload.document.id, scope: actor.scope })
      const repository = tx.manager.getRepository(LifecycleSourceDocumentEntity)
      const source = await repository.save(repository.create({ ...scopedColumns(actor.scope), ...reference, caseId: input.caseId, sourceType: input.sourceType }))
      return { artifactId: source.id, status: 'source_processing' }
    })
  }

  private async loadSources(actor: DocumentActor, caseId: string) {
    return this.store.dataSource.getRepository(LifecycleSourceDocumentEntity).find({ where: scopedWhere<LifecycleSourceDocumentEntity>(actor.scope, { caseId }), order: { createdAt: 'ASC', id: 'ASC' } })
  }

  async retry(actor: DocumentActor, input: DocumentMutation & { sourceId: string }) {
    return this.store.mutate(actor, 'retry_source', input, async (tx) => {
      const source = await this.mutableSource(tx, input.sourceId)
      if (source.status !== 'failed') throw new DomainRuleViolation('source_not_failed', '仅支持处理解析失败的来源，请刷新状态后重试。')
      if (!source.knowledgeDocumentId) throw new DomainRuleViolation('source_retry_unavailable', '该来源没有可重试的知识库文件，请删除后重新上传。')
      const reference = await this.knowledge.requireSourceDocumentReference({ caseId: input.caseId, knowledgebaseId: source.knowledgebaseId, knowledgeDocumentId: source.knowledgeDocumentId, scope: actor.scope })
      if (reference.status !== 'failed') throw new DomainRuleViolation('source_status_changed', '文件处理状态已变化，请刷新后查看。')
      const result = await this.capabilities.require(KnowledgebaseDocumentsRuntimeCapability).startProcessing({ knowledgebaseId: reference.knowledgebaseId, documentIds: [reference.knowledgeDocumentId] })
      const document = result.documents.find(item => item.id === reference.knowledgeDocumentId)
      if (!document) throw new DomainRuleViolation('source_retry_failed', '未能启动文件处理，请刷新状态后重试。')
      const current = toKnowledgeDocumentReference(document, reference.knowledgebaseId)
      // The platform keeps the parser configuration and clears its previous failure when restarting.
      source.status = current.status
      source.platformStatus = current.platformStatus
      source.processingProgress = current.processingProgress ?? 0
      source.processMessage = current.processMessage ?? ''
      await tx.manager.getRepository(LifecycleSourceDocumentEntity).save(source)
      return { artifactId: source.id, status: 'source_processing' }
    })
  }

  async remove(actor: DocumentActor, input: DocumentMutation & { sourceId: string }) {
    return this.store.mutate(actor, 'delete_source', input, async (tx) => {
      const source = await this.mutableSource(tx, input.sourceId)
      const products = await tx.manager.getRepository(LifecycleCaseProductEntity).find({ where: scopedWhere<LifecycleCaseProductEntity>(actor.scope, { caseId: input.caseId }) })
      const blocker = sourceDeletionBlocker({ status: source.status, referenced: productsReferenceSource(products, source.id) })
      if (blocker) throw new DomainRuleViolation(blocker.code, blocker.zh_Hans)
      // The knowledge document may have been restarted outside the Studio since its last refresh.
      if (source.knowledgeDocumentId) {
        const current = await this.knowledge.requireSourceDocumentReference({ caseId: input.caseId, knowledgebaseId: source.knowledgebaseId, knowledgeDocumentId: source.knowledgeDocumentId, scope: actor.scope })
        const currentBlocker = sourceDeletionBlocker({ status: current.status, referenced: false })
        if (currentBlocker) throw new DomainRuleViolation(currentBlocker.code, currentBlocker.zh_Hans)
      }
      // Remove this Case association. Knowledge documents and immutable evidence remain governed separately.
      await tx.manager.getRepository(LifecycleSourceDocumentEntity).delete(scopedWhere<LifecycleSourceDocumentEntity>(actor.scope, { id: source.id, caseId: input.caseId }))
      return { artifactId: source.id, status: 'source_deleted' }
    })
  }

  private async mutableSource(tx: DocumentTransaction, sourceId: string) {
    if (tx.product) throw new DomainRuleViolation('source_case_action_required', '请在当前 Case 的来源资料中操作文件。')
    if (tx.documentCase.productsConfirmed || tx.documentCase.confirmedAt) throw new DomainRuleViolation('source_package_frozen', '产品清单已确认，来源资料已冻结。')
    const caseId = tx.caseEntity.id
    const running = await tx.manager.getRepository(LifecycleAgentExecutionEntity).existsBy(scopedWhere<LifecycleAgentExecutionEntity>(tx.actor.scope, { caseId, requestId: Like('document:%'), status: In(['queued', 'running', 'unknown']) }))
    const intake = await tx.manager.getRepository(ProductIntakeTaskEntity).existsBy(scopedWhere<ProductIntakeTaskEntity>(tx.actor.scope, { caseId, status: 'running' }))
    if (running || intake) throw new DomainRuleViolation('source_task_running', '当前 Case 的任务正在运行，请等待完成或停止任务后再操作来源。')
    const source = await tx.manager.getRepository(LifecycleSourceDocumentEntity).findOne({ where: scopedWhere<LifecycleSourceDocumentEntity>(tx.actor.scope, { id: sourceId, caseId }), lock: { mode: 'pessimistic_write' } })
    if (!source) throw new DomainRuleViolation('source_not_found', '来源文件不属于当前 Case 或已删除。')
    return source
  }

  /** Poll governed knowledge metadata; text and snapshot adoption happen only on a full refresh. */
  async processingStatus(actor: DocumentActor, caseId: string) {
    await this.store.requireCase(this.store.dataSource.manager, caseId, actor.scope)
    const sources = await this.loadSources(actor, caseId)
    const statuses: { id: string; status: string; processMessage?: string }[] = []
    for (const source of sources) {
      const current = source.knowledgeDocumentId
        ? await this.knowledge.requireSourceDocumentReference({ caseId, knowledgeDocumentId: source.knowledgeDocumentId, knowledgebaseId: source.knowledgebaseId, scope: actor.scope })
        : source
      statuses.push({ id: source.id, status: current.status, processMessage: current.status === 'failed' ? current.processMessage?.slice(0, 500) : undefined })
    }
    return statuses
  }

  async refresh(actor: DocumentActor, caseId: string, options: { rereadText?: boolean } = {}) {
    const { documentCase } = await this.store.requireCase(this.store.dataSource.manager, caseId, actor.scope)
    // Explicit intake recovery must re-read governed text even when its content hash is unchanged.
    // Never replace an execution's snapshot while it runs or rebuild a confirmed manifest's sources.
    const frozen = documentCase.productsConfirmed || Boolean(documentCase.confirmedAt) || await this.hasRunningExecution(this.store.dataSource.manager, actor, caseId)
    const rereadText = options.rereadText && !frozen
    const sources = await this.loadSources(actor, caseId)
    for (const source of sources) {
      if (!source.knowledgeDocumentId) continue
      const previousStatus = source.status
      const previousHash = source.contentHash
      const previousRevision = source.snapshotRevision
      if (previousRevision && frozen) continue
      const reference = await this.knowledge.requireSourceDocumentReference({ caseId, knowledgeDocumentId: source.knowledgeDocumentId, knowledgebaseId: source.knowledgebaseId, scope: actor.scope })
      Object.assign(source, reference)
      const snapshotRepository = this.store.dataSource.getRepository(DocumentBomSourceSnapshotEntity)
      if (!rereadText && (source.status === 'recognized' || source.status === 'reviewed') && previousRevision && reference.contentHash && previousHash === reference.contentHash) {
        const existing = await snapshotRepository.findOne({ where: scopedWhere<DocumentBomSourceSnapshotEntity>(actor.scope, { caseId, sourceId: source.id, sourceRevision: previousRevision }), select: { id: true } })
        if (existing) { source.snapshotRevision = previousRevision; await this.updateRefreshedSource(actor, source, previousStatus, previousRevision); continue }
      }
      if (source.status === 'recognized' || source.status === 'reviewed') {
        const chunks: z.infer<typeof sourcePageSchema>['chunks'] = []
        let signature = ''; let total = 0; let parsedRevision: string | undefined
        let sourceHash: string | null | undefined
        do {
          const api = this.capabilities.require(KnowledgebaseDocumentsRuntimeCapability)
          if (typeof api.readSource !== 'function') throw new DomainRuleViolation('document_read_capability_required', 'The platform must provide governed pre-split source reading. Update and restart the API.')
          const page = sourcePageSchema.parse(await api.readSource({ knowledgebaseId: reference.knowledgebaseId, documentId: source.knowledgeDocumentId, offset: chunks.length, limit: 100, ...(parsedRevision ? { revision: parsedRevision } : {}) }))
          if (page.documentId !== source.knowledgeDocumentId || page.knowledgebaseId !== reference.knowledgebaseId) throw new DomainRuleViolation('source_scope_mismatch', 'Source reading returned a different document')
          const next = documentHash({ kind: 'parsed_document', revision: page.revision, sourceHash: page.sourceHash ?? null, total: page.total })
          if (signature && signature !== next) throw new DomainRuleViolation('source_changed_during_read', 'Source processing changed; refresh to read one consistent revision')
          signature = next; total = page.total
          parsedRevision = page.revision; sourceHash = page.sourceHash
          if (total > 10000 || (chunks.length < total && !page.chunks.length)) throw new DomainRuleViolation('source_text_incomplete', 'The source exceeds the supported chunk limit or its text is incomplete')
          chunks.push(...page.chunks)
        } while (chunks.length < total)
        if (chunks.length !== total || new Set(chunks.map(chunk => chunk.id)).size !== total) throw new DomainRuleViolation('source_text_incomplete', 'Source pages contain duplicated or inconsistent blocks')
        if (!chunks.length || chunks.every((chunk) => !chunk.text.trim())) throw new DomainRuleViolation('source_text_empty', 'The source has no readable text; select a suitable OCR processor')
        const revision = documentHash({ signature, chunks })
        const snapshot = documentSourceSnapshotSchema.parse({ sourceId: source.id, knowledgeDocumentId: source.knowledgeDocumentId, revision, name: source.name, sourceType: source.sourceType, evidence: { kind: 'parsed_document', revision: parsedRevision, sourceHash }, chunks })
        // Adopt under the same Case lock as confirmation/execution start. A read begun
        // before confirmation must not replace its frozen evidence when it finishes.
        await this.store.dataSource.transaction(async manager => {
          const { documentCase: current } = await this.store.requireCase(manager, caseId, actor.scope, true)
          if (current.productsConfirmed || current.confirmedAt || await this.hasRunningExecution(manager, actor, caseId)) return
          const repository = manager.getRepository(DocumentBomSourceSnapshotEntity)
          await repository.createQueryBuilder().insert().values({ ...scopedColumns(actor.scope), caseId, sourceId: source.id, sourceRevision: revision, snapshot }).orIgnore().execute()
          source.snapshotRevision = revision
          await this.updateRefreshedSource(actor, source, previousStatus, previousRevision, manager)
        })
        continue
      }
      await this.updateRefreshedSource(actor, source, previousStatus, previousRevision)
    }
    return this.loadSources(actor, caseId)
  }

  private async hasRunningExecution(manager: EntityManager, actor: DocumentActor, caseId: string) {
    return manager.getRepository(LifecycleAgentExecutionEntity).existsBy(scopedWhere<LifecycleAgentExecutionEntity>(actor.scope, { caseId, requestId: Like('document:%'), status: In(['queued', 'running', 'unknown']) }))
  }

  private async updateRefreshedSource(actor: DocumentActor, source: LifecycleSourceDocumentEntity, previousStatus: LifecycleSourceDocumentEntity['status'], previousRevision: string | null | undefined, manager = this.store.dataSource.manager) {
    // An in-flight refresh must neither reinsert a deleted association nor overwrite a retry.
    // Project entity columns explicitly: knowledge references also contain presentation-only fields.
    await manager.getRepository(LifecycleSourceDocumentEntity).update(
      scopedWhere<LifecycleSourceDocumentEntity>(actor.scope, { id: source.id, caseId: source.caseId, status: previousStatus, snapshotRevision: previousRevision ?? IsNull() }),
      {
        name: source.name, status: source.status, platformStatus: source.platformStatus,
        processingProgress: source.processingProgress, processMessage: source.processMessage,
        processorType: source.processorType, snapshotRevision: source.snapshotRevision,
        chunkCount: source.chunkCount, contentHash: source.contentHash, recognitionProvider: source.recognitionProvider,
        knowledgebaseId: source.knowledgebaseId, knowledgeDocumentId: source.knowledgeDocumentId,
        folderId: source.folderId, folderPathSnapshot: source.folderPathSnapshot
      }
    )
  }

  /** One scoped read page. Each view returns only what the current task selects with; the frozen text,
   *  row quotes and offsets stay server-side and are rebuilt at the write boundary from the returned identifiers. */
  async read(actor: DocumentActor, caseId: string, sourceId: string, query: { offset?: number; limit?: number; view?: 'text' | 'rows' | 'refs' } & Record<string, unknown>) {
    // The tool boundary passes the full validated input (caseId, sourceId included); the view
    // budget schema stays strict but only ever sees the three fields it owns.
    const { offset, limit, view } = readQuerySchema.parse({ offset: query.offset, limit: query.limit, view: query.view })
    let sources = await this.loadSources(actor, caseId)
    if (!sources.some(item => item.id === sourceId && item.snapshotRevision)) {
      // Executions refresh all snapshots on start; this fallback covers first access outside an execution.
      sources = await this.refresh(actor, caseId)
    }
    const source = sources.find(item => item.id === sourceId)
    if (!source?.snapshotRevision) throw new DomainRuleViolation('source_not_ready', 'Wait for this Case source to finish processing')
    const record = await this.store.dataSource.getRepository(DocumentBomSourceSnapshotEntity).findOneByOrFail(scopedWhere<DocumentBomSourceSnapshotEntity>(actor.scope, { caseId, sourceId, sourceRevision: source.snapshotRevision }))
    const chunks = record.snapshot.chunks
    const productId = actor.execution?.nodeKey !== 'document-products' ? actor.execution?.productLineId : undefined
    const product = productId ? await this.store.dataSource.getRepository(LifecycleCaseProductEntity).findOneByOrFail(scopedWhere<LifecycleCaseProductEntity>(actor.scope, { id: productId, caseId })) : undefined
    const header = { sourceId, sourceRevision: record.sourceRevision, name: source.name, view,
      ...(product ? { productScope: { lineNo: product.input.lineNo, name: product.input.name, model: product.input.model }, scopeGuidance: 'Save requirements only for this product line. Text includes adjacent products for context; clause references exclude explicitly different product lines, while common or unclear clauses still need applicability review.' } : {}) }
    if (view === 'rows' || view === 'refs') {
      const rowSource = { id: sourceId, revision: record.sourceRevision, chunks }
      if (view === 'rows') {
        const { tables, rows, unprojected } = slimRowView(rowSource)
        const { items, truncated } = budgetPage(rows, offset, limit, row => JSON.stringify(row).length)
        const seen = new Set(items.map(row => row.tableId))
        const chunkIds = new Set(items.map(row => row.chunkId))
        await this.registerReads(actor, caseId, sourceId, record.sourceRevision, chunks.filter(chunk => chunkIds.has(chunk.id)))
        return { ...header, total: rows.length, offset, nextOffset: truncated ? offset + items.length : null, truncated, unprojected,
          tables: tables.filter(table => seen.has(table.tableId)), rows: items,
          chunks: chunks.filter(chunk => chunkIds.has(chunk.id)).map(chunk => ({ chunkId: chunk.id, evidenceId: productEvidenceId(sourceId, record.sourceRevision, chunk), evidenceReference: { sourceId, sourceRevision: record.sourceRevision, chunkId: chunk.id, ...(chunk.page === undefined ? {} : { page: chunk.page }) } })) }
      }
      const refs = slimClauseRefs(rowSource, 120, product?.input.lineNo)
      const { items, truncated } = budgetPage(refs, offset, limit, ref => JSON.stringify(ref).length)
      const chunkIds = new Set(items.map(ref => ref.chunkId))
      await this.registerReads(actor, caseId, sourceId, record.sourceRevision, chunks.filter(chunk => chunkIds.has(chunk.id)))
      return { ...header, total: refs.length, offset, nextOffset: truncated ? offset + items.length : null, truncated, refs: items }
    }
    const { items, truncated } = budgetPage(chunks, offset, limit, chunk => chunk.text.length + 400)
    const oversized = items.filter(item => item.text.length + 400 > MAX_READ_CHARS)
    // An oversized chunk was not delivered as text: the agent must be able to advance past it.
    const advanced = truncated || oversized.length > 0
    await this.registerReads(actor, caseId, sourceId, record.sourceRevision, items.filter(item => !oversized.includes(item)))
    return { ...header, total: chunks.length, offset, nextOffset: advanced ? offset + items.length : null, truncated: advanced,
      evidenceGuidance: 'evidenceId identifies a whole chunk; it is not a writable refId. Before saving requirements, read view=refs for clause refId or view=rows for cellRefIds. Clause evidence requires applicability and must apply to this exact product line.',
      ...(oversized.length ? { chunkTooLarge: oversized.map(item => item.id) } : {}),
      chunks: items.map(chunk => ({ chunkId: chunk.id, ...(chunk.page === undefined ? {} : { page: chunk.page }), ...(oversized.includes(chunk) ? { oversized: true as const, chars: chunk.text.length } : { text: chunk.text }),
        evidenceId: productEvidenceId(sourceId, record.sourceRevision, chunk), evidenceReference: { sourceId, sourceRevision: record.sourceRevision, chunkId: chunk.id, ...(chunk.page === undefined ? {} : { page: chunk.page }) } })) }
  }

  private async registerReads(actor: DocumentActor, caseId: string, sourceId: string, sourceRevision: string, chunks: { id: string }[]) {
    if (!actor.execution || !chunks.length) return
    await this.store.dataSource.getRepository(DocumentBomSourceReadEntity).createQueryBuilder().insert().values(chunks.map(chunk => ({ ...scopedColumns(actor.scope), caseId, productScope: actor.execution!.productLineId ?? 'case', operationId: actor.execution!.operationId, sourceId, sourceRevision, chunkId: chunk.id }))).orIgnore().execute()
  }
}
