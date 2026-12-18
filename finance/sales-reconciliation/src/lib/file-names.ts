import { Buffer } from 'node:buffer'
import { TextDecoder } from 'node:util'

export function normalizeUploadedFileName(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return 'source.xlsx'

  const decoded = repairUtf8Mojibake(trimmed)
  return decoded.replace(/[\\/]/g, '-') || 'source.xlsx'
}

export function repairUtf8Mojibake(value: string) {
  let repaired = value
  for (let pass = 0; pass < 2; pass += 1) {
    const candidate = decodeUtf8MojibakeOnce(repaired)
    if (!candidate || candidate === repaired) break
    repaired = candidate
  }
  return repaired
}

function decodeUtf8MojibakeOnce(value: string) {
  const bytes: number[] = []
  for (const character of value) {
    const codePoint = character.codePointAt(0)!
    if (codePoint <= 0xff) {
      bytes.push(codePoint)
      continue
    }
    const windowsByte = WINDOWS_1252_REVERSE.get(character)
    if (windowsByte === undefined) return undefined
    bytes.push(windowsByte)
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes))
  } catch {
    return undefined
  }
}

const WINDOWS_1252_REVERSE = new Map<string, number>([
  ['€', 0x80],
  ['‚', 0x82],
  ['ƒ', 0x83],
  ['„', 0x84],
  ['…', 0x85],
  ['†', 0x86],
  ['‡', 0x87],
  ['ˆ', 0x88],
  ['‰', 0x89],
  ['Š', 0x8a],
  ['‹', 0x8b],
  ['Œ', 0x8c],
  ['Ž', 0x8e],
  ['‘', 0x91],
  ['’', 0x92],
  ['“', 0x93],
  ['”', 0x94],
  ['•', 0x95],
  ['–', 0x96],
  ['—', 0x97],
  ['˜', 0x98],
  ['™', 0x99],
  ['š', 0x9a],
  ['›', 0x9b],
  ['œ', 0x9c],
  ['ž', 0x9e],
  ['Ÿ', 0x9f]
])
