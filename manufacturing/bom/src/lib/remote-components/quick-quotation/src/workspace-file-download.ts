export interface WorkspaceFileDownloadGrant {
  url: string
  fileName: string
}

interface WorkspaceFileResponse {
  ok: boolean
  blob: () => Promise<Blob>
}

interface WorkspaceFileDownloadAnchor {
  href: string
  download: string
  rel: string
  target: string
  click: () => void
  remove: () => void
}

export interface WorkspaceFileDownloadRuntime {
  fetchFile: (url: string) => Promise<WorkspaceFileResponse>
  createObjectUrl: (blob: Blob) => string
  revokeObjectUrl: (url: string) => void
  createAnchor: () => WorkspaceFileDownloadAnchor
  scheduleRelease: (release: () => void) => void
}

export async function downloadWorkspaceFile(
  grant: WorkspaceFileDownloadGrant,
  runtime: WorkspaceFileDownloadRuntime = browserDownloadRuntime()
): Promise<void> {
  if (!grant.url) throw new Error('Workspace file access URL is unavailable')

  let downloadUrl = grant.url
  let objectUrl: string | undefined
  try {
    const response = await runtime.fetchFile(grant.url)
    if (response.ok) {
      objectUrl = runtime.createObjectUrl(await response.blob())
      downloadUrl = objectUrl
    }
  } catch {
    // The sandboxed remote component may not receive the host's HttpOnly
    // workspace-file cookie. A top-level navigation still carries the scoped
    // SameSite cookie and lets the platform stream the authorized download.
  }

  const anchor = runtime.createAnchor()
  anchor.href = downloadUrl
  anchor.download = grant.fileName || 'quick-quotation.xlsx'
  anchor.rel = 'noopener noreferrer'
  anchor.target = '_blank'
  anchor.click()
  anchor.remove()

  if (objectUrl) {
    runtime.scheduleRelease(() => runtime.revokeObjectUrl(objectUrl))
  }
}

function browserDownloadRuntime(): WorkspaceFileDownloadRuntime {
  return {
    fetchFile: (url) => globalThis.fetch(url, { credentials: 'include' }),
    createObjectUrl: (blob) => globalThis.URL.createObjectURL(blob),
    revokeObjectUrl: (url) => globalThis.URL.revokeObjectURL(url),
    createAnchor: () => globalThis.document.createElement('a'),
    scheduleRelease: (release) => globalThis.setTimeout(release, 1_000)
  }
}
