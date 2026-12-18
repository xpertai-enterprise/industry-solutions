export const DRAWING_MATERIAL_CATEGORY_PURPOSES = [
  'material_standardization',
  'quotation_support'
] as const

export type DrawingMaterialCategoryPurpose = (typeof DRAWING_MATERIAL_CATEGORY_PURPOSES)[number]

export const DEFAULT_DRAWING_MATERIAL_CATEGORY_PURPOSE: DrawingMaterialCategoryPurpose =
  'material_standardization'

export function isDrawingMaterialCategoryPurpose(value: string): value is DrawingMaterialCategoryPurpose {
  return DRAWING_MATERIAL_CATEGORY_PURPOSES.some((purpose) => purpose === value)
}

export function parseDrawingMaterialCategoryPurpose(
  value: string | undefined | null,
  fallback: DrawingMaterialCategoryPurpose = DEFAULT_DRAWING_MATERIAL_CATEGORY_PURPOSE
): DrawingMaterialCategoryPurpose {
  const normalized = value?.trim()
  if (!normalized) return fallback
  if (isDrawingMaterialCategoryPurpose(normalized)) return normalized
  throw new Error(`Drawing material category purpose '${normalized}' is invalid`)
}
