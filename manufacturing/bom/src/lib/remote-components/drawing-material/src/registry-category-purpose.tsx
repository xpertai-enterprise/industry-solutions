import * as React from 'react'
import { Badge } from '@xpert-ai/shadcn-ui'
import {
  DEFAULT_DRAWING_MATERIAL_CATEGORY_PURPOSE,
  isDrawingMaterialCategoryPurpose,
  type DrawingMaterialCategoryPurpose
} from '../../../drawing-material/drawing-category-purpose'

export interface RegistryCategoryPurposeText {
  materialStandardization: string
  quotationSupport: string
  unknownPurpose: string
}

export function resolveRegistryCategoryPurpose(value: string | undefined): DrawingMaterialCategoryPurpose | undefined {
  if (!value) return DEFAULT_DRAWING_MATERIAL_CATEGORY_PURPOSE
  return isDrawingMaterialCategoryPurpose(value) ? value : undefined
}

export function registryCategoryPurposeLabel(
  value: string | undefined,
  text: RegistryCategoryPurposeText
): string {
  const purpose = resolveRegistryCategoryPurpose(value)
  if (purpose === 'material_standardization') return text.materialStandardization
  if (purpose === 'quotation_support') return text.quotationSupport
  return text.unknownPurpose
}

export function RegistryCategoryPurposeBadge({
  value,
  text
}: {
  value?: string
  text: RegistryCategoryPurposeText
}): React.ReactElement {
  const purpose = resolveRegistryCategoryPurpose(value)
  return (
    <Badge variant={purpose === 'quotation_support' ? 'outline' : 'secondary'}>
      {registryCategoryPurposeLabel(value, text)}
    </Badge>
  )
}
