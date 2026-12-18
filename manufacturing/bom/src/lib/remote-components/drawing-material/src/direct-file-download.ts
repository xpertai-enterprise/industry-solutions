export interface DownloadableFile {
  name: string
  url: string
}

interface DownloadResponse {
  ok: boolean
  blob: () => Promise<Blob>
}

interface DownloadAnchor {
  href: string
  download: string
  rel: string
  target: string
  click: () => void
  remove: () => void
}

export interface DirectFileDownloadRuntime {
  fetchFile: (url: string) => Promise<DownloadResponse>
  createObjectUrl: (blob: Blob) => string
  revokeObjectUrl: (url: string) => void
  createAnchor: () => DownloadAnchor
  scheduleRelease: (release: () => void) => void
}

export async function downloadFileDirectly(
  file: DownloadableFile,
  runtime: DirectFileDownloadRuntime = browserDownloadRuntime()
): Promise<void> {
  let downloadUrl = file.url
  let objectUrl: string | undefined

  try {
    const response = await runtime.fetchFile(file.url)
    if (response.ok) {
      objectUrl = runtime.createObjectUrl(await response.blob())
      downloadUrl = objectUrl
    }
  } catch {
    // Public workspace URLs can reject cross-origin fetch while still supporting a normal download link.
  }

  const anchor = runtime.createAnchor()
  anchor.href = downloadUrl
  anchor.download = file.name
  anchor.rel = 'noopener noreferrer'
  anchor.target = '_blank'
  anchor.click()
  anchor.remove()

  if (objectUrl) {
    runtime.scheduleRelease(() => runtime.revokeObjectUrl(objectUrl))
  }
}

function browserDownloadRuntime(): DirectFileDownloadRuntime {
  return {
    fetchFile: (url) => globalThis.fetch(url, { credentials: 'include' }),
    createObjectUrl: (blob) => globalThis.URL.createObjectURL(blob),
    revokeObjectUrl: (url) => globalThis.URL.revokeObjectURL(url),
    createAnchor: () => globalThis.document.createElement('a'),
    scheduleRelease: (release) => globalThis.setTimeout(release, 1_000)
  }
}
