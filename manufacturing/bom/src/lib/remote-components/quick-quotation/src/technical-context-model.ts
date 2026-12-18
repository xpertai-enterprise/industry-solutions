export interface TechnicalContextEvidenceTarget {
  sourceDocumentId: string
  key: string
  value: string
  confidence?: number
  evidence: {
    page?: number
    evidenceText?: string
    box?: { x: number; y: number; width: number; height: number }
  }
}

export interface TechnicalContextAttributeView {
  id: string
  sourceDocumentId: string
  attributeCode: string
  displayValue: string
  unit: string
  status: string
  confidence?: number
  evidence?: TechnicalContextEvidenceTarget
}

export interface TechnicalContextComponentView {
  sourceDocumentId: string
  componentPath: string
  occurrenceIndex?: number
  attributes: TechnicalContextAttributeView[]
}

export interface TechnicalContextViewModel {
  sourceCount: number
  componentCount: number
  componentAttributeCount: number
  supplementalAttributeCount: number
  excludedUnvalidatedCount: number
  excludedRejectedCount: number
  components: TechnicalContextComponentView[]
  supplementalAttributes: TechnicalContextAttributeView[]
}

export function technicalContextViewModel(snapshot: unknown): TechnicalContextViewModel {
  const root = record(snapshot)
  const components = records(root?.['components']).map((component) => ({
    sourceDocumentId: text(component['sourceDocumentId']),
    componentPath: text(component['componentPath']),
    occurrenceIndex: optionalNumber(component['occurrenceIndex']),
    attributes: records(component['attributes']).map(attributeView)
  })).filter((component) => component.sourceDocumentId && component.componentPath)
    .sort((left, right) => compareText(left.sourceDocumentId, right.sourceDocumentId)
      || compareText(left.componentPath, right.componentPath))
  const supplementalAttributes = records(root?.['supplementalAttributes']).map(attributeView)
    .filter((attribute) => attribute.sourceDocumentId && attribute.attributeCode)
    .sort((left, right) => compareText(left.sourceDocumentId, right.sourceDocumentId)
      || compareText(left.attributeCode, right.attributeCode))
  const excluded = record(root?.['excludedCounts'])
  return {
    sourceCount: records(root?.['sources']).length,
    componentCount: components.length,
    componentAttributeCount: components.reduce((count, component) => count + component.attributes.length, 0),
    supplementalAttributeCount: supplementalAttributes.length,
    excludedUnvalidatedCount: number(excluded?.['unvalidated']),
    excludedRejectedCount: number(excluded?.['rejected']),
    components,
    supplementalAttributes
  }
}

function attributeView(value: Record<string, unknown>): TechnicalContextAttributeView {
  const sourceDocumentId = text(value['sourceDocumentId'])
  const attributeCode = text(value['attributeCode'])
  const displayValue = text(value['displayValue']) || displayNormalizedValue(value['normalizedValue'])
  const confidence = optionalNumber(value['confidence'])
  const firstEvidence = records(value['evidence'])[0]
  const locator = record(firstEvidence?.['locator'])
  const boxRecord = record(locator?.['box'])
  const box = boxRecord ? normalizedBox(boxRecord) : undefined
  const evidence = firstEvidence
    ? {
        sourceDocumentId,
        key: attributeCode,
        value: displayValue,
        confidence,
        evidence: {
          page: optionalNumber(firstEvidence['page']),
          evidenceText: text(firstEvidence['evidenceText']) || undefined,
          box
        }
      }
    : undefined
  return {
    id: text(value['characteristicId']) || `${sourceDocumentId}:${attributeCode}`,
    sourceDocumentId,
    attributeCode,
    displayValue,
    unit: text(value['unit']),
    status: text(value['status']),
    confidence,
    evidence
  }
}

function displayNormalizedValue(value: unknown): string {
  const normalized = record(value)
  if (!normalized) return ''
  const kind = text(normalized['kind'])
  if (kind === 'enum') return text(normalized['label']) || text(normalized['code'])
  if (kind === 'boolean') return normalized['value'] === true ? 'true' : normalized['value'] === false ? 'false' : ''
  if (kind === 'list') return Array.isArray(normalized['items'])
    ? normalized['items'].map(displayNormalizedValue).filter(Boolean).join(', ')
    : ''
  const scalar = normalized['value']
  return typeof scalar === 'string' || typeof scalar === 'number' ? String(scalar) : ''
}

function normalizedBox(value: Record<string, unknown>): { x: number; y: number; width: number; height: number } | undefined {
  const x = optionalNumber(value['x'])
  const y = optionalNumber(value['y'])
  const width = optionalNumber(value['width'])
  const height = optionalNumber(value['height'])
  return x === undefined || y === undefined || width === undefined || height === undefined
    ? undefined
    : { x, y, width, height }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function records(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? value.map(record).filter(isPresent) : []
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function number(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function compareText(left: string, right: string): number {
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' })
}

function isPresent<T>(value: T | null | undefined): value is T {
  return value !== undefined && value !== null
}
