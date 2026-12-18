type WorkspacePreviewResponse = Pick<Response, 'ok' | 'status' | 'blob'>

export interface WorkspacePreviewRuntime {
  fetchFile: (url: string, init: RequestInit) => Promise<WorkspacePreviewResponse>
  createObjectUrl: (blob: Blob) => string
  revokeObjectUrl: (url: string) => void
}

const browserRuntime: WorkspacePreviewRuntime = {
  fetchFile: (url, init) => globalThis.fetch(url, init),
  createObjectUrl: (blob) => globalThis.URL.createObjectURL(blob),
  revokeObjectUrl: (url) => globalThis.URL.revokeObjectURL(url)
}

export async function loadWorkspacePreview(
  url: string,
  runtime: WorkspacePreviewRuntime = browserRuntime
): Promise<string> {
  const response = await runtime.fetchFile(url, { credentials: 'include' })
  if (!response.ok) {
    throw new Error(`图纸资料加载失败（HTTP ${response.status}）。`)
  }
  return runtime.createObjectUrl(await response.blob())
}

export function releaseWorkspacePreview(
  url: string,
  runtime: WorkspacePreviewRuntime = browserRuntime
) {
  if (url.startsWith('blob:')) runtime.revokeObjectUrl(url)
}
