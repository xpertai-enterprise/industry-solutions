export type DownloadableFile = {
  name: string
  url: string
}

export async function downloadFileDirectly(file: DownloadableFile): Promise<void> {
  let downloadUrl = file.url
  let objectUrl: string | undefined
  try {
    const response = await globalThis.fetch(file.url, { credentials: 'include' })
    if (response.ok) {
      objectUrl = globalThis.URL.createObjectURL(await response.blob())
      downloadUrl = objectUrl
    }
  } catch {
    // A normal browser download still works when a cross-origin URL rejects fetch.
  }
  const anchor = globalThis.document.createElement('a')
  anchor.href = downloadUrl
  anchor.download = file.name
  anchor.rel = 'noopener noreferrer'
  anchor.target = '_blank'
  anchor.click()
  anchor.remove()
  if (objectUrl) globalThis.setTimeout(() => globalThis.URL.revokeObjectURL(objectUrl), 1_000)
}
