/**
 * Browsers and multipart adapters may expose UTF-8 file names as Latin-1 text.
 * Repair that reversible mojibake without changing legitimate ASCII/Unicode names.
 */
export function repairBomFileNameEncoding(value: string): string {
  const fileName = value.trim()
  if (!fileName) return fileName

  let candidate = fileName
  let best = fileName
  for (let depth = 0; depth < 3; depth += 1) {
    if (Array.from(candidate).some((character) => character.charCodeAt(0) > 255)) break
    const repaired = Buffer.from(candidate, 'latin1').toString('utf8')
    if (!repaired || repaired.includes('\uFFFD') || repaired === candidate) break
    if (cjkCount(repaired) > cjkCount(best)) best = repaired
    candidate = repaired
  }
  return best
}

export function normalizeBomUploadFileName(value: unknown, fallback = 'bom.xlsx'): string {
  return typeof value === 'string' && value.trim() ? repairBomFileNameEncoding(value) : fallback
}

function cjkCount(value: string): number {
  return Array.from(value).filter((character) => /[\u3400-\u9FFF]/.test(character)).length
}
