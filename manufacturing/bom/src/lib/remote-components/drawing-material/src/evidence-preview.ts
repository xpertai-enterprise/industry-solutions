import type {
  WorkbenchOpenFileEvidence,
  WorkbenchOpenFileEvidenceBox
} from '@xpert-ai/contracts'

type EvidenceLocator = NonNullable<WorkbenchOpenFileEvidence['locator']>

export function readWorkbenchEvidenceLocator(value: unknown): EvidenceLocator | undefined {
  if (!isRecord(value)) return undefined

  const box = readWorkbenchEvidenceBox(value['box']) ?? readLegacyBbox(value['bbox'])
  const locator: EvidenceLocator = {}
  const sourceType = readString(value['sourceType'])
  const page = readFiniteNumber(value['page'])
  const coordinateSpace = readString(value['coordinateSpace'])
  const recognitionRotation = readFiniteNumber(value['recognitionRotation'])
  const orientationConfidence = readFiniteNumber(value['orientationConfidence'])
  if (sourceType) locator.sourceType = sourceType
  if (page !== undefined) locator.page = page
  if (coordinateSpace) locator.coordinateSpace = coordinateSpace
  if (recognitionRotation !== undefined) locator.recognitionRotation = recognitionRotation
  if (orientationConfidence !== undefined) locator.orientationConfidence = orientationConfidence
  if (box) locator.box = box

  return Object.values(locator).some((item) => item !== undefined) ? locator : undefined
}

export function readWorkbenchEvidenceBox(value: unknown): WorkbenchOpenFileEvidenceBox | undefined {
  if (!isRecord(value)) return undefined

  const x = readFiniteNumber(value['x'])
  const y = readFiniteNumber(value['y'])
  const width = readFiniteNumber(value['width'])
  const height = readFiniteNumber(value['height'])
  if (x === undefined || y === undefined || width === undefined || height === undefined) return undefined

  return { x, y, width, height }
}

function readLegacyBbox(value: unknown): WorkbenchOpenFileEvidenceBox | undefined {
  if (!Array.isArray(value) || value.length !== 4) return undefined

  const [left, top, right, bottom] = value.map(readFiniteNumber)
  if (
    left === undefined
    || top === undefined
    || right === undefined
    || bottom === undefined
    || right <= left
    || bottom <= top
  ) return undefined

  return {
    x: left,
    y: top,
    width: roundedDifference(right, left),
    height: roundedDifference(bottom, top)
  }
}

function roundedDifference(end: number, start: number): number {
  return Number((end - start).toFixed(12))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function readFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}
