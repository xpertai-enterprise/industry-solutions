import { DRAWING_PAGE_CROPS } from './drawing-page-artifacts'
import type { DrawingNormalizedBox, DrawingPageCropName, DrawingPageRotation } from './drawing-material.types'

const NORMALIZED_BOX_EPSILON = 0.000_001
export const MAX_AUTOFIT_NORMALIZED_BOX_OVERFLOW = 0.05

export interface DrawingNormalizedBoxAdjustment {
  original: DrawingNormalizedBox
  adjusted: DrawingNormalizedBox
  shiftedEdges: Array<'right' | 'bottom'>
  reason: 'minor_normalized_page_overflow'
}

export interface DrawingNormalizedBoxFit {
  box: DrawingNormalizedBox
  adjustment?: DrawingNormalizedBoxAdjustment
}

/**
 * Keep a slightly imprecise model-generated box inside its normalized page.
 * Width and height are preserved; the box is shifted left/up instead of being
 * silently shrunk. Material overflows are rejected with instructions that an
 * agent can apply to its next tool call.
 */
export function fitNormalizedEvidenceBox(
  box: DrawingNormalizedBox,
  coordinateSpace = 'upright normalized page'
): DrawingNormalizedBoxFit {
  validateNormalizedBoxScalars(box, coordinateSpace)

  const rightOverflow = Math.max(0, box.x + box.width - 1)
  const bottomOverflow = Math.max(0, box.y + box.height - 1)
  if (
    rightOverflow > MAX_AUTOFIT_NORMALIZED_BOX_OVERFLOW + NORMALIZED_BOX_EPSILON ||
    bottomOverflow > MAX_AUTOFIT_NORMALIZED_BOX_OVERFLOW + NORMALIZED_BOX_EPSILON
  ) {
    throw createNormalizedBoxBoundsError(box, coordinateSpace)
  }

  const shiftedEdges: DrawingNormalizedBoxAdjustment['shiftedEdges'] = []
  const adjusted: DrawingNormalizedBox = { ...box }
  if (rightOverflow > 0) {
    adjusted.x = clampNormalized(1 - box.width)
    shiftedEdges.push('right')
  }
  if (bottomOverflow > 0) {
    adjusted.y = clampNormalized(1 - box.height)
    shiftedEdges.push('bottom')
  }

  if (!shiftedEdges.length) return { box: adjusted }
  return {
    box: adjusted,
    adjustment: {
      original: { ...box },
      adjusted: { ...adjusted },
      shiftedEdges,
      reason: 'minor_normalized_page_overflow'
    }
  }
}

/** Strict persistence invariant for boxes measured in normalized coordinates. */
export function validateNormalizedBox(
  box: DrawingNormalizedBox,
  coordinateSpace = 'normalized page'
): void {
  validateNormalizedBoxScalars(box, coordinateSpace)
  if (
    box.x + box.width > 1 + NORMALIZED_BOX_EPSILON ||
    box.y + box.height > 1 + NORMALIZED_BOX_EPSILON
  ) {
    throw createNormalizedBoxBoundsError(box, coordinateSpace)
  }
}

/**
 * Convert a box measured on the clockwise-rotated recognition page back to the
 * unrotated, full PDF page rendered by the host. All coordinates use a
 * top-left origin and are normalized to [0, 1].
 */
export function canonicalizeRecognitionBox(
  box: DrawingNormalizedBox,
  recognitionRotation: DrawingPageRotation
): DrawingNormalizedBox {
  const canonical =
    recognitionRotation === 90
      ? {
          x: box.y,
          y: 1 - box.x - box.width,
          width: box.height,
          height: box.width
        }
      : recognitionRotation === 180
        ? {
            x: 1 - box.x - box.width,
            y: 1 - box.y - box.height,
            width: box.width,
            height: box.height
          }
        : recognitionRotation === 270
          ? {
              x: 1 - box.y - box.height,
              y: box.x,
              width: box.height,
              height: box.width
            }
          : box

  return {
    x: clampNormalized(canonical.x),
    y: clampNormalized(canonical.y),
    width: clampNormalized(canonical.width),
    height: clampNormalized(canonical.height)
  }
}

/** Map a box measured in one generated crop back to the complete upright page. */
export function mapDrawingCropBoxToUpright(
  box: DrawingNormalizedBox,
  crop: DrawingPageCropName
): DrawingNormalizedBox {
  const [left, top, right, bottom] = DRAWING_PAGE_CROPS[crop]
  const localX = Math.max(0, Math.min(1, box.x))
  const localY = Math.max(0, Math.min(1, box.y))
  const localWidth = Math.max(0.001, Math.min(box.width, 1 - localX))
  const localHeight = Math.max(0.001, Math.min(box.height, 1 - localY))
  return {
    x: left + localX * (right - left),
    y: top + localY * (bottom - top),
    width: localWidth * (right - left),
    height: localHeight * (bottom - top)
  }
}

function clampNormalized(value: number): number {
  if (Math.abs(value) < Number.EPSILON * 16) return 0
  if (Math.abs(1 - value) < Number.EPSILON * 16) return 1
  return Number(Math.min(1, Math.max(0, value)).toFixed(12))
}

function validateNormalizedBoxScalars(box: DrawingNormalizedBox, coordinateSpace: string): void {
  const entries = Object.entries(box) as Array<[keyof DrawingNormalizedBox, number]>
  const invalid = entries.filter(([, value]) => !Number.isFinite(value) || value < 0 || value > 1)
  if (invalid.length) {
    throw new Error(
      `Invalid evidence box on the ${coordinateSpace} [0,1]: ${invalid
        .map(([name, value]) => `${name}=${formatCoordinate(value)}`)
        .join(', ')}. Every coordinate must be a finite number between 0 and 1. Do not retry the unchanged box.`
    )
  }
  if (box.width <= 0 || box.height <= 0) {
    throw new Error(
      `Invalid evidence box on the ${coordinateSpace} [0,1]: width=${formatCoordinate(box.width)} and height=${formatCoordinate(box.height)} must both be greater than 0. Do not retry the unchanged box.`
    )
  }
}

function createNormalizedBoxBoundsError(box: DrawingNormalizedBox, coordinateSpace: string): Error {
  const problems: string[] = []
  const right = box.x + box.width
  const bottom = box.y + box.height
  if (right > 1 + NORMALIZED_BOX_EPSILON) {
    problems.push(
      `right edge is ${formatCoordinate(right)} because x=${formatCoordinate(box.x)} + width=${formatCoordinate(box.width)}; it exceeds 1 by ${formatCoordinate(right - 1)}. Keep width=${formatCoordinate(box.width)} and move x to <=${formatCoordinate(1 - box.width)}, or keep x=${formatCoordinate(box.x)} and reduce width to <=${formatCoordinate(1 - box.x)}.`
    )
  }
  if (bottom > 1 + NORMALIZED_BOX_EPSILON) {
    problems.push(
      `bottom edge is ${formatCoordinate(bottom)} because y=${formatCoordinate(box.y)} + height=${formatCoordinate(box.height)}; it exceeds 1 by ${formatCoordinate(bottom - 1)}. Keep height=${formatCoordinate(box.height)} and move y to <=${formatCoordinate(1 - box.height)}, or keep y=${formatCoordinate(box.y)} and reduce height to <=${formatCoordinate(1 - box.y)}.`
    )
  }
  return new Error(
    `Invalid evidence box on the ${coordinateSpace} [0,1]: ${problems.join(' ')} Do not retry the unchanged box.`
  )
}

function formatCoordinate(value: number): string {
  return Number.isFinite(value) ? value.toFixed(6) : String(value)
}
