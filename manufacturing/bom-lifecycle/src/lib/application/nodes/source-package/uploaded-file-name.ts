/** Repairs the common UTF-8-as-Latin-1 multipart filename corruption. */
export function normalizeUploadedFileName(value?: string) {
  const source = value?.trim().normalize('NFC') ?? ''
  if (!source || [...source].some((character) => character.charCodeAt(0) > 255)) return source
  const decoded = Buffer.from(source, 'latin1').toString('utf8').normalize('NFC')
  return !decoded.includes('\uFFFD') && /[\u3400-\u9FFF]/u.test(decoded) ? decoded : source
}

export function normalizeImportedFileDescription(value?: string) {
  const text = value?.trim() ?? ''
  const match = /^从\s+(.+)\s+导入$/u.exec(text)
  return match ? `从 ${normalizeUploadedFileName(match[1])} 导入` : text
}
