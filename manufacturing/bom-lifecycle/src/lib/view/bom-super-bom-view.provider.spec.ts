jest.mock('@xpert-ai/plugin-sdk', () => ({
  RequestContext: { currentUserId: () => 'admin-auto', currentTenantId: () => 'tenant-auto', getOrganizationId: () => 'org-auto', hasPermission: jest.fn(() => true) },
  AssistantTaskRuntimeCapability: class AssistantTaskRuntimeCapability {},
  ViewExtensionProvider: () => (target: unknown) => target,
  WorkspaceFilesRuntimeCapability: class WorkspaceFilesRuntimeCapability {},
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`,
  renderRemoteReactIframeHtml: jest.fn(() => '<!doctype html><html><body>Super BOM</body></html>')
}))

import { AssistantTaskRuntimeCapability, WorkspaceFilesRuntimeCapability } from '@xpert-ai/plugin-sdk'
import { AGENT_WORKBENCH_FIXED_SLOT, BOM_SUPER_BOM_VIEW_KEY } from '../constants'
import { BomSuperBomViewProvider } from './bom-super-bom-view.provider'

describe('Super BOM drawing source files', () => {
  const context = {
    hostType: 'agent', hostId: 'assistant-auto-motor', tenantId: 'tenant-auto', organizationId: 'org-auto',
    userId: 'user-auto', locale: 'zh-Hans'
  }

  it('declares a file upload action and preview access for drawing sources', () => {
    const provider = new BomSuperBomViewProvider({} as never, {} as never)
    const manifest = provider.getViewManifests(context as never, AGENT_WORKBENCH_FIXED_SLOT)[0]

    expect(manifest.fileAccess?.purposes).toEqual(['preview', 'download'])
    expect(manifest.actions?.find((action) => action.key === 'upload_super_bom_drawing_source')).toMatchObject({
      actionType: 'invoke', transport: 'file'
    })
    expect(manifest.actions?.find((action) => action.key === 'run_super_bom_drawing_rule_trial')).toMatchObject({
      actionType: 'invoke', placement: 'row'
    })
    expect(manifest.clientCommands?.map((command) => command.key)).toContain('workbench.navigation.open')
  })

  it('uploads an image to Workspace Files and returns a persistable reference', async () => {
    const uploadBuffer = jest.fn(async () => ({
      name: '汽车驱动电机驱动端.png', filePath: 'uploads/super-bom/drawing-rules/drive-end.png',
      workspacePath: 'uploads/super-bom/drawing-rules/drive-end.png', mimeType: 'image/png', size: 4,
      catalog: 'xperts' as const
    }))
    const provider = new BomSuperBomViewProvider(
      {} as never, {} as never, { get: jest.fn(() => ({ uploadBuffer })) } as never
    )

    const result = await provider.executeViewFileAction(
      context as never,
      BOM_SUPER_BOM_VIEW_KEY,
      'upload_super_bom_drawing_source',
      { input: { versionId: 'version-auto-1', featureKey: 'frame_size', source: 'clipboard' } } as never,
      { buffer: Buffer.from([1, 2, 3, 4]), originalname: '汽车驱动电机驱动端.png', mimetype: 'image/png', size: 4 }
    )

    expect(uploadBuffer).toHaveBeenCalledWith(expect.objectContaining({
      folder: 'uploads/super-bom/drawing-rules', originalName: '汽车驱动电机驱动端.png',
      mimeType: 'image/png', metadata: { versionId: 'version-auto-1', featureKey: 'frame_size', source: 'clipboard' }
    }))
    expect(result).toMatchObject({
      success: true,
      data: { file: { fileKey: 'uploads/super-bom/drawing-rules/drive-end.png', mimeType: 'image/png', source: 'clipboard' } }
    })
  })

  it('resolves only uploaded drawing files for preview', async () => {
    const resolveFile = jest.fn(async () => ({
      name: '汽车驱动电机驱动端.pdf', filePath: 'uploads/super-bom/drawing-rules/drive-end.pdf',
      workspacePath: 'uploads/super-bom/drawing-rules/drive-end.pdf', size: 12_000,
      catalog: 'xperts' as const
    }))
    const provider = new BomSuperBomViewProvider(
      {} as never, {} as never, { get: jest.fn(() => ({ resolveFile })) } as never
    )

    await expect(provider.resolveViewFile(context as never, BOM_SUPER_BOM_VIEW_KEY, {
      fileKey: 'uploads/super-bom/drawing-rules/drive-end.pdf', targetId: 'version-auto-1', purpose: 'preview'
    })).resolves.toMatchObject({ fileName: '汽车驱动电机驱动端.pdf', mimeType: 'application/pdf', size: 12_000 })
    expect(resolveFile).toHaveBeenCalledWith(expect.objectContaining({
      filePath: 'uploads/super-bom/drawing-rules/drive-end.pdf', catalog: 'xperts', xpertId: context.hostId
    }))
    await expect(provider.resolveViewFile(context as never, BOM_SUPER_BOM_VIEW_KEY, {
      fileKey: 'exports/super-bom/template.xlsx', targetId: 'version-auto-1', purpose: 'preview'
    })).rejects.toThrow('文件访问请求无效')
  })

  it('starts a read-only Assistant trial with the actual drawing and unsaved locator', async () => {
    const workspaceFiles = {
      resolveFile: jest.fn(async () => ({
        name: '驱动端.png', filePath: 'uploads/super-bom/drawing-rules/drive-end.png',
        workspacePath: 'uploads/super-bom/drawing-rules/drive-end.png', mimeType: 'image/png', size: 12_000,
        catalog: 'xperts' as const
      })),
      understandFile: jest.fn(async () => ({
        id: 'file-1', fileId: 'file-1', fileAssetId: 'asset-1', name: '驱动端.png',
        filePath: 'uploads/super-bom/drawing-rules/drive-end.png', workspacePath: 'uploads/super-bom/drawing-rules/drive-end.png',
        mimeType: 'image/png', size: 12_000, catalog: 'xperts' as const, status: 'ready', parseStatus: 'ready'
      }))
    }
    const startTask = jest.fn(async () => ({ status: 'running' as const, taskId: 'task-1', executionId: 'execution-1' }))
    const runtime = { get: jest.fn((capability) => {
      if (capability === WorkspaceFilesRuntimeCapability) return workspaceFiles
      if (capability === AssistantTaskRuntimeCapability) return { startTask }
      return undefined
    }) }
    const service = { getVersion: jest.fn(async () => ({ version: { id: 'version-auto-1' } })) }
    const recordQueued = jest.fn(async () => ({ id: 'record-1', status: 'queued' }))
    const execution = {
      id: 'record-1', trialId: 'trial-1', versionId: 'version-auto-1', featureKey: 'frame_size',
      sourceFileName: '驱动端.png', taskId: 'task-1', executionId: 'execution-1', conversationId: null, threadId: null,
      status: 'running', resultStatus: null, message: null, errorMessage: null,
      startedAt: '2026-08-20T10:00:00.000Z', updatedAt: '2026-08-20T10:00:00.000Z', completedAt: null
    }
    const updateTask = jest.fn(async () => execution)
    const provider = new BomSuperBomViewProvider(
      service as never, {} as never, runtime as never, { recordQueued, updateTask } as never
    )

    const result = await provider.executeViewAction(context as never, BOM_SUPER_BOM_VIEW_KEY, 'run_super_bom_drawing_rule_trial', {
      input: {
        operation: 'start', versionId: 'version-auto-1', featureKey: 'frame_size',
        sourceFile: { fileKey: 'uploads/super-bom/drawing-rules/drive-end.png', name: '驱动端.png', mimeType: 'image/png', size: 12_000 },
        rule: { scope: '外形图', reference: '输出轴中心', target: '从中心向外第二个圆圈', measurement: 'radius', unit: 'mm', expectedValue: 82.5 }
      }
    } as never)

    expect(result).toMatchObject({ success: true, refresh: false, data: { status: 'running', task: { taskId: 'task-1' }, execution } })
    expect(recordQueued).toHaveBeenCalledWith(expect.objectContaining({
      versionId: 'version-auto-1', featureKey: 'frame_size', sourceFileName: '驱动端.png', xpertId: context.hostId
    }))
    expect(updateTask).toHaveBeenCalledWith(expect.objectContaining({ task: expect.objectContaining({ taskId: 'task-1' }) }))
    expect(workspaceFiles.understandFile).toHaveBeenCalledWith(expect.objectContaining({ parseMode: 'deep', runInline: false }))
    expect(startTask).toHaveBeenCalledWith(expect.objectContaining({
      xpertId: context.hostId,
      files: [expect.objectContaining({ fileAssetId: 'asset-1' })],
      prompt: expect.stringContaining('禁止把它当成图纸识别结果')
    }))
    const prompt = startTask.mock.calls[0][0].prompt
    expect(prompt).toContain('调用 view_image')
    expect(prompt).toContain('parsed_file_page_images')
    expect(prompt).toContain('不得用 parsed_file_search、parsed_file_read 或 parsed_file_preview 代替看图')
  })

  it('returns only the evidence-backed result written by the Assistant tool', async () => {
    const payload = {
      schemaVersion: 1, status: 'matched', confidence: 'high',
      candidate: { value: 82.5, unit: 'mm', sourceMeasurement: 'diameter', derivation: 'Ø165 ÷ 2' },
      alternatives: [],
      evidence: [{ page: 1, location: '驱动端视图外圆', observedText: 'Ø165', rationale: '目标圆与尺寸引线相连' }],
      message: '已找到唯一候选。'
    }
    const readBuffer = jest.fn(async () => ({
      buffer: Buffer.from(JSON.stringify(payload)), name: 'trial.json',
      filePath: 'runtime/super-bom/drawing-rule-trials/trial.json', workspacePath: 'runtime/super-bom/drawing-rule-trials/trial.json',
      catalog: 'xperts' as const
    }))
    const provider = new BomSuperBomViewProvider({} as never, {} as never, {
      get: jest.fn((capability) => capability === WorkspaceFilesRuntimeCapability ? { readBuffer } : undefined)
    } as never)

    const result = await provider.executeViewAction(context as never, BOM_SUPER_BOM_VIEW_KEY, 'run_super_bom_drawing_rule_trial', {
      input: { operation: 'status', trialId: '11111111-1111-4111-8111-111111111111', task: { taskId: 'task-1' } }
    } as never)

    expect(result).toMatchObject({ success: true, refresh: false, data: payload })
    expect(readBuffer).toHaveBeenCalledWith(expect.objectContaining({
      filePath: 'runtime/super-bom/drawing-rule-trials/11111111-1111-4111-8111-111111111111.json', xpertId: context.hostId
    }))
  })

  it('returns scoped durable trial history for the selected feature', async () => {
    const execution = {
      id: 'record-1', trialId: '11111111-1111-4111-8111-111111111111', versionId: 'version-auto-1', featureKey: 'frame_size',
      sourceFileName: '驱动端.png', taskId: 'task-1', executionId: 'execution-1', conversationId: 'conversation-1', threadId: 'thread-1',
      status: 'succeeded', resultStatus: 'matched', message: '已找到唯一候选。', errorMessage: null,
      startedAt: '2026-08-20T10:00:00.000Z', updatedAt: '2026-08-20T10:01:00.000Z', completedAt: '2026-08-20T10:01:00.000Z'
    }
    const list = jest.fn(async () => [execution])
    const service = { getVersion: jest.fn(async () => ({ version: { id: 'version-auto-1' } })) }
    const provider = new BomSuperBomViewProvider(
      service as never, {} as never, undefined, { list } as never
    )

    const result = await provider.executeViewAction(context as never, BOM_SUPER_BOM_VIEW_KEY, 'run_super_bom_drawing_rule_trial', {
      input: { operation: 'history', versionId: 'version-auto-1', featureKey: 'frame_size' }
    } as never)

    expect(result).toMatchObject({ success: true, refresh: false, data: { executions: [execution] } })
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ versionId: 'version-auto-1', featureKey: 'frame_size', limit: 12 }))
  })
})
