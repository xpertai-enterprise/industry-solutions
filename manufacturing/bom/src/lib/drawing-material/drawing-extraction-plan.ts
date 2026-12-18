import type { DrawingPageCropName } from './drawing-material.types'

/** One shared crop plan used by both the legacy and autonomous drawing flows. */
export function resolveDrawingCropPlan(
  categoryCode: string | undefined | null,
  layout?: 'stacked_left' | 'single_right'
): DrawingPageCropName[] {
  if (categoryCode === 'motor_assembly_bom') {
    return layout === 'single_right'
      ? ['title', 'assembly_parts_right']
      : ['title', 'assembly_parts_top', 'assembly_parts_bottom']
  }
  if (categoryCode === 'lead_wire_assembly') {
    return ['title', 'lead_parts_rows_1_3', 'lead_parts_rows_4_6', 'lead_wiring', 'requirements', 'geometry']
  }
  return ['title', 'requirements', 'geometry']
}
