import {
  UPLOADABLE_SOURCE_TYPES,
  allowedUploadSourceTypesForTemplate,
  defaultUploadSourceTypeForTemplate,
  isUploadableSourceType,
  type UploadableSourceType
} from '../../../../../domain/source-document-type.catalog'
import type { JsonObject } from '../../bridge'

export function allowedUploadSourceTypesFromOverview(overview: JsonObject): UploadableSourceType[] {
  const projected = overview['allowedUploadSourceTypes']
  if (Array.isArray(projected)) {
    const allowed = projected.filter(
      (value): value is UploadableSourceType => typeof value === 'string' && isUploadableSourceType(value)
    )
    if (allowed.length) return [...new Set(allowed)]
  }

  const flowTemplateKey = typeof overview['flowTemplateKey'] === 'string'
    ? overview['flowTemplateKey']
    : ''
  const fallback = allowedUploadSourceTypesForTemplate(flowTemplateKey)
  return fallback.length ? [...fallback] : [...UPLOADABLE_SOURCE_TYPES]
}

export function defaultUploadSourceTypeFromOverview(
  overview: JsonObject,
  allowedSourceTypes: readonly UploadableSourceType[]
): UploadableSourceType {
  const projected = overview['defaultUploadSourceType']
  if (typeof projected === 'string' && isUploadableSourceType(projected) && allowedSourceTypes.includes(projected)) {
    return projected
  }

  const flowTemplateKey = typeof overview['flowTemplateKey'] === 'string'
    ? overview['flowTemplateKey']
    : ''
  const fallback = defaultUploadSourceTypeForTemplate(flowTemplateKey)
  return allowedSourceTypes.includes(fallback) ? fallback : allowedSourceTypes[0] ?? 'other'
}
