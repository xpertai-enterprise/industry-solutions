import {
  loadWorkspacePreview,
  releaseWorkspacePreview,
  type WorkspacePreviewRuntime
} from './workspace-preview'

function runtime(overrides: Partial<WorkspacePreviewRuntime> = {}): WorkspacePreviewRuntime {
  return {
    fetchFile: jest.fn(async () => ({ ok: true, status: 200, blob: async () => new Blob(['drawing']) })),
    createObjectUrl: jest.fn(() => 'blob:drawing-preview'),
    revokeObjectUrl: jest.fn(),
    ...overrides
  }
}

describe('workspace drawing preview', () => {
  it('loads a grant with credentials and exposes a local object URL', async () => {
    const previewRuntime = runtime()

    await expect(loadWorkspacePreview('http://localhost:3000/api/workspace-files/content/session/grant/drawing.png', previewRuntime))
      .resolves.toBe('blob:drawing-preview')

    expect(previewRuntime.fetchFile).toHaveBeenCalledWith(
      'http://localhost:3000/api/workspace-files/content/session/grant/drawing.png',
      { credentials: 'include' }
    )
    expect(previewRuntime.createObjectUrl).toHaveBeenCalledTimes(1)
  })

  it('reports an HTTP preview failure without creating an object URL', async () => {
    const previewRuntime = runtime({
      fetchFile: jest.fn(async () => ({ ok: false, status: 403, blob: async () => new Blob() }))
    })

    await expect(loadWorkspacePreview('http://localhost:3000/denied.png', previewRuntime))
      .rejects.toThrow('图纸资料加载失败（HTTP 403）。')
    expect(previewRuntime.createObjectUrl).not.toHaveBeenCalled()
  })

  it('revokes only local object URLs', () => {
    const previewRuntime = runtime()

    releaseWorkspacePreview('blob:drawing-preview', previewRuntime)
    releaseWorkspacePreview('http://localhost:3000/drawing.png', previewRuntime)

    expect(previewRuntime.revokeObjectUrl).toHaveBeenCalledTimes(1)
    expect(previewRuntime.revokeObjectUrl).toHaveBeenCalledWith('blob:drawing-preview')
  })
})
