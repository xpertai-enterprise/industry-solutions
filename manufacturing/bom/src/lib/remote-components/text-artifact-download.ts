export interface TextArtifactDownload {
  content: string
  fileName: string
  mediaType: string
}

export function downloadTextArtifact(artifact: TextArtifactDownload): void {
  const blob = new Blob([artifact.content], {
    type: `${artifact.mediaType};charset=utf-8`
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = artifact.fileName
  link.style.display = 'none'
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}
