jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  ProjectAccessRuntimeCapability: Symbol('access'), ProjectProvisioningRuntimeCapability: Symbol('provision'),
  WorkspaceFilesRuntimeCapability: Symbol('files'), XPERT_RUNTIME_CAPABILITIES_TOKEN: Symbol('registry'),
  ProjectTypeProvider: () => () => undefined, WORKSPACE_FILES_SOURCE: 'workspace'
}))
import 'reflect-metadata'
import { DataSource, Repository } from 'typeorm'
import { ProjectAccessRuntimeCapability, ProjectProvisioningRuntimeCapability, WorkspaceFilesRuntimeCapability, type RuntimeCapabilityRegistry } from '@xpert-ai/plugin-sdk'
import { ReconciliationProjectService } from './reconciliation-project.service'
import { ReconciliationProjectTypeProvider } from './reconciliation-project-type.provider'
import { ReconciliationProject } from './reconciliation-project.entity'
import { ReconciliationBatch, ReconciliationSourceFile, ReconciliationExportArtifact, ReconciliationAuditEvent } from './entities'
import { SALES_PROJECT_TYPE, SALES_PROJECT_VIEW } from './project-type'

/** Isolated adapter for intentionally partial TypeORM and host-capability test doubles. */
function testDouble<T>(value: object): T { return value as T }

const scope = { tenantId: 'tenant', organizationId: 'organization', userId: 'owner', xpertId: 'assistant' }
const period = { companyCode: 'DEMO', companyName: '示例客户', fiscalYear: 2026, period: 6 }

function harness() {
  let stored: ReconciliationProject | null = null
  let legacy: ReconciliationBatch[] = []
  const order: string[] = []
  const projects = {
    findOneBy: jest.fn(async (where: Partial<ReconciliationProject>) => stored && Object.entries(where).every(([k, v]) => Reflect.get(stored!, k) === v) ? stored : null),
    create: (value: Partial<ReconciliationProject>) => Object.assign(new ReconciliationProject(), { id: 'business-project', ...value }),
    save: jest.fn(async (value: ReconciliationProject) => { order.push('saved'); stored = value; return value }),
    update: jest.fn(async (_where, changes) => { Object.assign(stored!, changes) }),
    findBy: jest.fn(async () => stored ? [stored] : [])
  }
  const batches = {
    find: jest.fn(async () => legacy), findBy: jest.fn(async () => legacy),
    findOne: jest.fn(async () => legacy[legacy.length - 1] ?? null),
    update: jest.fn(async (_where, changes) => { legacy.forEach(row => Object.assign(row, changes)) })
  }
  const sources = { findBy: jest.fn(async () => []), update: jest.fn() }
  const artifacts = { findBy: jest.fn(async () => []), update: jest.fn() }
  const audit = { create: (x: object) => x, save: jest.fn() }
  const manager = { query: jest.fn(), getRepository: (entity: unknown) => {
    if (entity === ReconciliationProject) return projects
    if (entity === ReconciliationBatch) return batches
    if (entity === ReconciliationSourceFile) return sources
    if (entity === ReconciliationExportArtifact) return artifacts
    if (entity === ReconciliationAuditEvent) return audit
    throw new Error('Unexpected entity')
  } }
  const dataSource = testDouble<DataSource>({ ...manager, transaction: async (fn: (m: typeof manager) => Promise<object>) => fn(manager) })
  const accessRecord = () => ({ projectId: stored!.workspaceProjectId, role: 'owner', canManage: true, archived: false,
    assistantIds: [scope.xpertId], ...SALES_PROJECT_TYPE })
  const access = { listReadable: jest.fn(async () => [accessRecord()]), assertEdit: jest.fn(async () => accessRecord()) }
  const ensure = jest.fn(async (input) => { order.push('provisioned'); return { projectId: input.projectId, xpertIds: [input.xpertId], operation: 'created' } })
  const files = { readBuffer: jest.fn(), uploadBuffer: jest.fn(), understandFile: jest.fn() }
  const capabilities = testDouble<RuntimeCapabilityRegistry>({ require: (key: unknown) => {
    if (key === ProjectProvisioningRuntimeCapability) return { ensure }
    if (key === ProjectAccessRuntimeCapability) return access
    if (key === WorkspaceFilesRuntimeCapability) return files
    throw new Error('Unexpected capability')
  } })
  const service = new ReconciliationProjectService(dataSource, capabilities)
  return { service, projects, batches, access, ensure, files, sources, artifacts, audit, order,
    get stored() { return stored! },
    setLegacy(rows: Partial<ReconciliationBatch>[]) { legacy = rows.map(row => Object.assign(new ReconciliationBatch(), row)) } }
}

describe('Sales Reconciliation period Project boundary', () => {
  it('reserves distinct identities before provisioning and reuses one Project for all revisions', async () => {
    const h = harness()
    const first = await h.service.ensurePeriod(scope, period)
    expect(h.order).toEqual(['saved', 'provisioned'])
    expect(first.workspaceProjectId).not.toBe(first.id)
    const second = await h.service.ensurePeriod(scope, period)
    expect(second.workspaceProjectId).toBe(first.workspaceProjectId)
    expect(h.ensure).toHaveBeenCalledTimes(1)
    expect(h.ensure).toHaveBeenCalledWith(expect.objectContaining({ projectType: SALES_PROJECT_TYPE, xpertId: scope.xpertId }))
  })

  it('keeps a failed mapping durable, blocks runtime use and retries the exact same Project id', async () => {
    const h = harness()
    h.ensure.mockRejectedValueOnce(new Error('provision failed'))
    await expect(h.service.ensurePeriod(scope, period)).rejects.toThrow('provision failed')
    const id = h.stored.workspaceProjectId
    expect(h.stored.workspaceSyncStatus).toBe('failed')
    await expect(h.service.current({ ...scope, projectId: id })).rejects.toThrow('同步尚未完成')
    await h.service.ensurePeriod(scope, period)
    expect(h.ensure.mock.calls.map(([input]) => input.projectId)).toEqual([id, id])
    expect(h.stored.workspaceSyncStatus).toBe('ready')
  })

  it('rejects missing scope, foreign organization, project mismatch and a disconnected Assistant', async () => {
    const h = harness()
    const project = await h.service.ensurePeriod(scope, period)
    await expect(h.service.current(scope)).rejects.toThrow('选择')
    await expect(h.service.current({ ...scope, organizationId: 'other', projectId: project.workspaceProjectId })).rejects.toThrow('不是可用')
    const batch = Object.assign(new ReconciliationBatch(), { businessProjectId: project.id })
    await expect(h.service.assertBatch({ ...scope, projectId: 'other' }, batch, 'read')).rejects.toThrow('不属于')
    h.access.listReadable.mockResolvedValueOnce([])
    await expect(h.service.current({ ...scope, projectId: project.workspaceProjectId })).rejects.toThrow('无权')
    await expect(h.service.current({ ...scope, xpertId: 'other', projectId: project.workspaceProjectId })).rejects.toThrow('无权')
    h.access.assertEdit.mockRejectedValueOnce(new Error('Read-only member'))
    await expect(h.service.assertBatch(scope, batch, 'edit')).rejects.toThrow('Read-only member')
  })

  it('only lets the legacy creator bind, with all revisions sharing the mapping', async () => {
    const h = harness()
    h.setLegacy([{ id: 'r1', createdById: 'someone-else' }])
    await expect(h.service.ensurePeriod(scope, period)).rejects.toThrow('原批次创建者')
    expect(h.ensure).not.toHaveBeenCalled()
    h.setLegacy([{ id: 'r1', createdById: scope.userId }, { id: 'r2', createdById: scope.userId }])
    const project = await h.service.ensurePeriod(scope, period)
    expect(h.batches.update).toHaveBeenCalledWith(expect.anything(), { businessProjectId: project.id })
    expect(h.ensure).toHaveBeenCalledTimes(1)
    await expect(h.service.assertBatch(scope, new ReconciliationBatch(), 'edit')).rejects.toThrow('历史批次')
  })

  it('resolves the registered project type to the latest revision and canonical Workbench view', async () => {
    const h = harness()
    const project = await h.service.ensurePeriod(scope, period)
    h.setLegacy([{ id: 'r1' }, { id: 'r2' }])
    const provider = new ReconciliationProjectTypeProvider(testDouble<Repository<ReconciliationProject>>(h.projects), testDouble<Repository<ReconciliationBatch>>(h.batches), h.service)
    const context = { ...scope, ...SALES_PROJECT_TYPE, purpose: 'open' as const }
    await expect(provider.resolve(context, project.workspaceProjectId)).resolves.toMatchObject({ xpertId: scope.xpertId, viewKey: SALES_PROJECT_VIEW, selectionId: 'r2', status: 'active' })
    expect(h.batches.findOne).toHaveBeenCalledWith(expect.objectContaining({ order: { revisionNo: 'DESC' } }))
    await expect(provider.createEntry({ ...context, purpose: 'create' })).resolves.toEqual({ viewKey: SALES_PROJECT_VIEW, selectionId: 'new' })
    await expect(provider.resolve({ ...context, projectTypeKey: 'foreign' }, project.workspaceProjectId)).rejects.toThrow('类型不匹配')
  })
})


describe('Legacy source file migration', () => {
  const legacyFile = () => Object.assign(new ReconciliationSourceFile(), { id: 'source', batchId: 'r1', originalName: 'source.xlsx',
    fileReference: { source: 'workspace', catalog: 'xperts', scopeId: scope.xpertId, filePath: 'imports/source.xlsx' } })
  it('copies bytes through the platform and awaits FileAsset registration before replacing the reference', async () => {
    const h = harness()
    h.setLegacy([{ id: 'r1', createdById: scope.userId }])
    h.sources.findBy.mockResolvedValue([legacyFile()])
    h.files.readBuffer.mockResolvedValue({ buffer: Buffer.from('workbook'), mimeType: 'application/xlsx' })
    h.files.uploadBuffer.mockImplementation(async input => ({ catalog: 'projects', scopeId: input.projectId, filePath: 'files/copied.xlsx', name: 'copied.xlsx' }))
    h.files.understandFile.mockImplementation(async reference => {
      expect(h.sources.update).not.toHaveBeenCalled()
      expect(reference.catalog).toBe('projects')
      return { fileAssetId: 'asset' }
    })
    const project = await h.service.ensurePeriod(scope, period)
    expect(h.files.readBuffer).toHaveBeenCalledWith(expect.objectContaining({ catalog: 'xperts', userId: scope.userId }))
    expect(h.files.uploadBuffer).toHaveBeenCalledWith(expect.objectContaining({ catalog: 'projects', projectId: project.workspaceProjectId, buffer: Buffer.from('workbook') }))
    expect(h.sources.update).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ fileAssetId: 'asset', fileReference: expect.objectContaining({ catalog: 'projects', projectId: project.workspaceProjectId }) }))
    expect(h.audit.save).toHaveBeenCalledWith(expect.objectContaining({ action: 'project_file_migrated' }))
  })
  it('preserves the old reference and failed mapping when copying fails', async () => {
    const h = harness()
    h.setLegacy([{ id: 'r1', createdById: scope.userId }])
    h.sources.findBy.mockResolvedValue([legacyFile()])
    h.files.readBuffer.mockRejectedValue(new Error('file unavailable'))
    await expect(h.service.ensurePeriod(scope, period)).rejects.toThrow('file unavailable')
    expect(h.sources.update).not.toHaveBeenCalled()
    expect(h.stored.workspaceSyncStatus).toBe('failed')
    expect(h.files.uploadBuffer).not.toHaveBeenCalled()
  })
  it('does not copy files from an unrelated Project or Assistant', async () => {
    const h = harness()
    h.setLegacy([{ id: 'r1', createdById: scope.userId }])
    const source = legacyFile()
    source.fileReference!.scopeId = 'foreign-assistant'
    h.sources.findBy.mockResolvedValue([source])
    await expect(h.service.ensurePeriod(scope, period)).rejects.toThrow('其他文件空间')
    expect(h.files.readBuffer).not.toHaveBeenCalled()
  })
})
