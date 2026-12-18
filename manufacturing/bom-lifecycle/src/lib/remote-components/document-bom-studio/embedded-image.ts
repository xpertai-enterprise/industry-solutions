const imageSignatures: Array<{ bytes: number[]; mime: string }> = [
  { bytes: [0xff, 0xd8, 0xff], mime: 'image/jpeg' },
  { bytes: [0x89, 0x50, 0x4e, 0x47], mime: 'image/png' },
  { bytes: [0x47, 0x49, 0x46, 0x38], mime: 'image/gif' },
  { bytes: [0x42, 0x4d], mime: 'image/bmp' }
]

function decodeBase64Head(base64: string, length: number) {
  const sample = base64.slice(0, Math.ceil(length * 4 / 3) + 4)
  let binary: string
  try { binary = atob(sample) } catch { return null }
  return Array.from(binary.slice(0, length), (char) => char.charCodeAt(0))
}

/**
 * docx-preview encodes embedded images with an unspecified MIME type
 * (data:application/octet-stream), which a strict data:image allow-list would
 * strip, breaking every embedded picture. Sniff the magic bytes and rewrite a
 * real raster image type; anything else (payloads, SVG, unknown binaries) has
 * no previewable image src.
 */
export function safeEmbeddedImageSrc(src: string | null | undefined): string | null {
  if (!src) return null
  if (/^(data:image\/(png|jpeg|pjpeg|gif|bmp|webp|x-icon|vnd\.microsoft\.icon|avif);|blob:)/i.test(src)) return src
  const match = /^data:application\/octet-stream;base64,([A-Za-z0-9+/=\s]+)$/i.exec(src)
  if (!match) return null
  const codes = decodeBase64Head(match[1], 12)
  if (!codes) return null
  if (codes.length >= 12 && codes[0] === 0x52 && codes[1] === 0x49 && codes[2] === 0x46 && codes[3] === 0x46 && codes[8] === 0x57 && codes[9] === 0x45 && codes[10] === 0x42 && codes[11] === 0x50) return `data:image/webp;base64,${match[1]}`
  const found = imageSignatures.find((signature) => signature.bytes.every((byte, index) => codes[index] === byte))
  return found ? `data:${found.mime};base64,${match[1]}` : null
}
