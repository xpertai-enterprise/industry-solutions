import sharp from 'sharp'
import type { DrawingPageCropName } from './drawing-material.types'

export const DRAWING_PAGE_CROPS = {
  title: [0.35, 0.72, 1, 1],
  requirements: [0, 0.48, 0.72, 1],
  geometry: [0.18, 0, 1, 0.62],
  // Lead-wire drawings place the parts list and pin/color table outside the
  // generic title crop. Dedicated high-resolution crops keep row bindings and
  // terminal order legible without asking the VLM to infer across crop edges.
  lead_parts: [0.37, 0.47, 0.99, 0.77],
  // The source table grows upward from its header. Split it into overlapping
  // three-row bands so the vision model sees readable cell text instead of a
  // downsampled six-row panorama. Row 3 is intentionally present in both
  // bands; extraction instructions assign it only to rows_1_3.
  lead_parts_rows_1_3: [0.37, 0.615, 0.99, 0.73],
  lead_parts_rows_4_6: [0.37, 0.505, 0.99, 0.625],
  lead_wiring: [0.71, 0, 0.99, 0.18],
  geometry_section: [0.52, 0.08, 0.64, 0.4],
  geometry_height: [0.51, 0.34, 0.66, 0.5],
  geometry_outline: [0.67, 0.05, 0.84, 0.3],
  geometry_structure: [0.72, 0.12, 0.96, 0.46],
  // Assembly quotation drawings use either two embedded drawings stacked on
  // the left or one embedded drawing with a parts table on the right. These
  // tight alternatives keep table text large enough for reliable VLM reading.
  assembly_parts_top: [0.39, 0.19, 0.59, 0.43],
  assembly_parts_bottom: [0.39, 0.52, 0.59, 0.9],
  assembly_parts_right: [0.52, 0.43, 0.74, 0.86]
} as const satisfies Record<DrawingPageCropName, readonly [number, number, number, number]>

export type DrawingOrientationAnalysis = {
  recognitionRotation: 0 | 90 | 180 | 270
  confidence: number
  scores: Record<0 | 90 | 180 | 270, number>
}

export type DrawingAssemblyPartsLayoutAnalysis = {
  layout: 'stacked_left' | 'single_right'
  confidence: number
  densities: {
    assembly_parts_top: number
    assembly_parts_bottom: number
    assembly_parts_right: number
  }
}

export async function analyzeDrawingPageOrientation(source: Buffer): Promise<DrawingOrientationAnalysis> {
  const rotations = [0, 90, 180, 270] as const
  const sourceMetadata = await sharp(source).metadata()
  if (!sourceMetadata.width || !sourceMetadata.height) throw new Error('Unable to determine drawing page dimensions')
  const scored = await Promise.all(
    rotations.map(async (rotation) => {
      const { data, info } = await sharp(source)
        .rotate(rotation)
        .resize({ width: 600, height: 600, fit: 'inside', withoutEnlargement: true })
        .grayscale()
        .raw()
        .toBuffer({ resolveWithObject: true })
      const rows = new Array<number>(info.height).fill(0)
      const columns = new Array<number>(info.width).fill(0)
      let top = 0
      let bottom = 0
      for (let y = 0; y < info.height; y += 1) {
        for (let x = 0; x < info.width; x += 1) {
          const dark = data[y * info.width + x] < 200 ? 1 : 0
          rows[y] += dark / info.width
          columns[x] += dark / info.height
          if (y < info.height * 0.35) top += dark
          if (y >= info.height * 0.65) bottom += dark
        }
      }
      const bandArea = info.width * info.height * 0.35
      const horizontalTextScore = variance(rows) - variance(columns)
      const lowerPageDensityScore = (bottom - top) / bandArea
      return { rotation, score: horizontalTextScore * 4 + lowerPageDensityScore }
    })
  )
  const rawScores = Object.fromEntries(scored.map((item) => [item.rotation, roundScore(item.score)])) as Record<
    0 | 90 | 180 | 270,
    number
  >

  // Every downstream crop is defined in one landscape engineering-page space.
  // Pixel-density scoring is useful for choosing polarity within that space, but
  // it is not reliable across landscape/portrait candidates: a dense title table
  // can otherwise make a sideways panel win (3DICNT80 is a real example). PDF
  // renderers also normally preserve an already-upright landscape page, so keep
  // rotation 0 unless the upside-down evidence is decisively stronger.
  const sourceIsLandscape = sourceMetadata.width >= sourceMetadata.height
  const eligible = sourceIsLandscape
    ? scored.filter((item) => item.rotation === 0 || item.rotation === 180)
    : scored.filter((item) => item.rotation === 90 || item.rotation === 270)
  eligible.sort((left, right) => right.score - left.score)
  let best = eligible[0]
  if (sourceIsLandscape) {
    const zero = eligible.find((item) => item.rotation === 0)!
    const upsideDown = eligible.find((item) => item.rotation === 180)!
    best = upsideDown.score > zero.score + 0.15 ? upsideDown : zero
  }
  const runnerUp = eligible.find((item) => item.rotation !== best.rotation) ?? best
  const gap = Math.max(0, Math.abs(best.score - runnerUp.score))
  return {
    recognitionRotation: best.rotation,
    confidence: Math.min(0.99, 0.78 + gap * 4),
    scores: rawScores
  }
}

export async function createDrawingOrientationContactSheet(source: Buffer): Promise<Buffer> {
  const panelWidth = 900
  const panelHeight = 700
  const labelHeight = 60
  const imageHeight = panelHeight - labelHeight
  const rotations = [0, 90, 180, 270] as const
  const panels = await Promise.all(
    rotations.map(async (rotation) => {
      const image = await sharp(source)
        .rotate(rotation)
        .resize({
          width: panelWidth,
          height: imageHeight,
          fit: 'contain',
          background: '#ffffff'
        })
        .png()
        .toBuffer()
      const label = Buffer.from(`
        <svg width="${panelWidth}" height="${labelHeight}" xmlns="http://www.w3.org/2000/svg">
          <rect width="100%" height="100%" fill="#111827" />
          <text x="50%" y="40" text-anchor="middle" font-family="Arial, sans-serif"
            font-size="30" font-weight="700" fill="#ffffff">ROTATE ${rotation}° CLOCKWISE</text>
        </svg>
      `)
      return sharp({
        create: { width: panelWidth, height: panelHeight, channels: 3, background: '#ffffff' }
      })
        .composite([
          { input: label, left: 0, top: 0 },
          { input: image, left: 0, top: labelHeight }
        ])
        .png()
        .toBuffer()
    })
  )

  return sharp({
    create: { width: panelWidth * 2, height: panelHeight * 2, channels: 3, background: '#d1d5db' }
  })
    .composite([
      { input: panels[0], left: 0, top: 0 },
      { input: panels[1], left: panelWidth, top: 0 },
      { input: panels[2], left: 0, top: panelHeight },
      { input: panels[3], left: panelWidth, top: panelHeight }
    ])
    .png()
    .toBuffer()
}

export async function analyzeDrawingAssemblyPartsLayout(
  upright: Buffer
): Promise<DrawingAssemblyPartsLayoutAnalysis> {
  const metadata = await sharp(upright).metadata()
  if (!metadata.width || !metadata.height) throw new Error('Unable to determine upright drawing page dimensions')
  const cropNames = ['assembly_parts_top', 'assembly_parts_bottom', 'assembly_parts_right'] as const
  const entries = await Promise.all(
    cropNames.map(async (name) => {
      const [left, top, right, bottom] = DRAWING_PAGE_CROPS[name]
      const pixelLeft = Math.floor(left * metadata.width!)
      const pixelTop = Math.floor(top * metadata.height!)
      const pixelRight = Math.ceil(right * metadata.width!)
      const pixelBottom = Math.ceil(bottom * metadata.height!)
      const width = Math.max(1, Math.min(metadata.width! - pixelLeft, pixelRight - pixelLeft))
      const height = Math.max(1, Math.min(metadata.height! - pixelTop, pixelBottom - pixelTop))
      const { data, info } = await sharp(upright)
        .extract({ left: pixelLeft, top: pixelTop, width, height })
        .resize({ width: 300, height: 300, fit: 'fill' })
        .grayscale()
        .raw()
        .toBuffer({ resolveWithObject: true })
      let darkPixels = 0
      for (const pixel of data) if (pixel < 200) darkPixels += 1
      return [name, darkPixels / (info.width * info.height)] as const
    })
  )
  const densities = Object.fromEntries(entries) as DrawingAssemblyPartsLayoutAnalysis['densities']
  const stackedDensity = Math.min(densities.assembly_parts_top, densities.assembly_parts_bottom)
  const rightDensity = densities.assembly_parts_right
  const layout = rightDensity > 0.08 && rightDensity > stackedDensity * 1.2 ? 'single_right' : 'stacked_left'
  const separation = Math.abs(rightDensity - stackedDensity) / Math.max(0.01, rightDensity, stackedDensity)
  return {
    layout,
    confidence: Math.min(0.99, 0.75 + separation * 0.24),
    densities: {
      assembly_parts_top: roundScore(densities.assembly_parts_top),
      assembly_parts_bottom: roundScore(densities.assembly_parts_bottom),
      assembly_parts_right: roundScore(densities.assembly_parts_right)
    }
  }
}

export async function createDrawingUprightArtifacts(
  source: Buffer,
  recognitionRotation: 0 | 90 | 180 | 270
): Promise<{
  upright: Buffer
  width: number
  height: number
  crops: Record<DrawingPageCropName, { buffer: Buffer; bounds: readonly [number, number, number, number] }>
}> {
  const upright = await sharp(source).rotate(recognitionRotation).png().toBuffer()
  const metadata = await sharp(upright).metadata()
  if (!metadata.width || !metadata.height) throw new Error('Unable to determine upright drawing page dimensions')

  const entries = await Promise.all(
    Object.entries(DRAWING_PAGE_CROPS).map(async ([name, bounds]) => {
      const [left, top, right, bottom] = bounds
      const pixelLeft = Math.floor(left * metadata.width!)
      const pixelTop = Math.floor(top * metadata.height!)
      const pixelRight = Math.ceil(right * metadata.width!)
      const pixelBottom = Math.ceil(bottom * metadata.height!)
      const width = Math.max(1, Math.min(metadata.width! - pixelLeft, pixelRight - pixelLeft))
      const height = Math.max(1, Math.min(metadata.height! - pixelTop, pixelBottom - pixelTop))
      const scale = name.startsWith('assembly_parts_') || name.startsWith('lead_')
        ? 4
        : name.startsWith('geometry_') ? 3 : 2
      const buffer = await sharp(upright)
        .extract({ left: pixelLeft, top: pixelTop, width, height })
        .resize({ width: width * scale, height: height * scale, fit: 'fill' })
        .png()
        .toBuffer()
      return [name as DrawingPageCropName, { buffer, bounds }] as const
    })
  )

  return {
    upright,
    width: metadata.width,
    height: metadata.height,
    crops: Object.fromEntries(entries) as Record<
      DrawingPageCropName,
      { buffer: Buffer; bounds: readonly [number, number, number, number] }
    >
  }
}

function variance(values: number[]): number {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length
}

function roundScore(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000
}
