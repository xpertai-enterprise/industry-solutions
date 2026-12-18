import { isProjectFile } from './project-file-reference'
import { WorkspaceFilesRuntimeCapability, WORKSPACE_FILES_SOURCE, type RuntimeCapabilityRegistry, type WorkspacePortableFileReference } from '@xpert-ai/plugin-sdk'
import type { DataSource } from 'typeorm'
import { In } from 'typeorm'
import { ReconciliationAuditEvent, ReconciliationBatch, ReconciliationExportArtifact, ReconciliationSourceFile } from './entities'
import type { ReconciliationProject } from './reconciliation-project.entity'
import type { ReconciliationScope } from './types'
import { scopeColumns, scopeWhere } from './scope'

/** Copy legacy files through authorized platform APIs; never relabel an old reference. */
export async function migrateProjectFiles(dataSource: DataSource, capabilities: RuntimeCapabilityRegistry, scope: ReconciliationScope, project: ReconciliationProject) {
  const files = capabilities.require(WorkspaceFilesRuntimeCapability)
  const batches = await dataSource.getRepository(ReconciliationBatch).findBy({ ...scopeWhere<ReconciliationBatch>(scope), businessProjectId: project.id })
  if (!batches.length) return
  const batchIds = In(batches.map(batch => batch.id))
  const sources = dataSource.getRepository(ReconciliationSourceFile)
  for (const source of await sources.findBy({ ...scopeWhere<ReconciliationSourceFile>(scope), batchId: batchIds })) {
    if (!source.fileReference) throw new Error('历史源文件缺少引用，请补充源文件后重试项目关联。')
    let reference = source.fileReference
    if (!isProjectFile(reference, project.workspaceProjectId)) {
      reference = await copy(reference, 'sources', source.id, source.originalName)
    }
    if (!source.fileAssetId || reference !== source.fileReference) {
      const understood = await files.understandFile({ ...reference, purpose: 'workspace', parseMode: 'auto', runInline: false,
        metadata: { businessProjectId: project.id, batchId: source.batchId, sourceId: source.id } })
      await sources.update({ ...scopeWhere<ReconciliationSourceFile>(scope), id: source.id }, { fileReference: reference, fileAssetId: understood.fileAssetId })
      await audit(source.batchId, source.id, 'source_file')
    }
  }
  const exports = dataSource.getRepository(ReconciliationExportArtifact)
  for (const artifact of await exports.findBy({ ...scopeWhere<ReconciliationExportArtifact>(scope), batchId: batchIds })) {
    if (isProjectFile(artifact.fileReference, project.workspaceProjectId)) continue
    const reference = await copy(artifact.fileReference, 'exports', artifact.id, artifact.fileName)
    await exports.update({ ...scopeWhere<ReconciliationExportArtifact>(scope), id: artifact.id }, { fileReference: reference })
    await audit(artifact.batchId, artifact.id, 'export_artifact')
  }
  async function copy(old: WorkspacePortableFileReference, folder: string, id: string, name: string): Promise<WorkspacePortableFileReference> {
    // Only migrate this Assistant's legacy files or this Project's own files.
    if (!((old.catalog === 'xperts' && old.scopeId === project.xpertId) ||
      isProjectFile(old, project.workspaceProjectId))) throw new Error('历史文件属于其他文件空间，不能迁入当前项目。')
    const loaded = await files.readBuffer({ ...old, tenantId: scope.tenantId, organizationId: scope.organizationId, userId: scope.userId })
    const uploaded = await files.uploadBuffer({ tenantId: scope.tenantId, organizationId: scope.organizationId, userId: scope.userId,
      catalog: 'projects', projectId: project.workspaceProjectId, scopeId: project.workspaceProjectId, xpertId: project.xpertId,
      buffer: loaded.buffer, originalName: name, fileName: name, mimeType: loaded.mimeType,
      folder: `files/sales-reconciliation/${folder}/${id}`, metadata: { businessProjectId: project.id } })
    return { source: WORKSPACE_FILES_SOURCE, catalog: uploaded.catalog, scopeId: uploaded.scopeId,
      projectId: project.workspaceProjectId, xpertId: project.xpertId, filePath: uploaded.filePath,
      workspacePath: uploaded.workspacePath, originalName: name, name: uploaded.name, mimeType: uploaded.mimeType, size: uploaded.size }
  }
  async function audit(batchId: string, entityId: string, entityType: string) {
    const repository = dataSource.getRepository(ReconciliationAuditEvent)
    await repository.save(repository.create({ ...scopeColumns(scope), createdById: scope.userId, batchId, entityId, entityType,
      action: 'project_file_migrated', summary: '文件已迁入销售对账项目', detail: { businessProjectId: project.id } }))
  }
}
