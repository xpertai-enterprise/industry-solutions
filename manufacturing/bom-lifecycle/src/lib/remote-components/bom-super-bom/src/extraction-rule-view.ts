import type { JsonObject, JsonValue } from '../../bom-lifecycle-flow/src/bridge'

export type Measurement = 'radius' | 'diameter' | 'length' | 'angle'
export type DrawingSourceMimeType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | 'application/pdf'
export type DrawingSourceOrigin = 'upload' | 'clipboard'

export interface DrawingSourceFile {
  fileKey: string
  name: string
  mimeType: DrawingSourceMimeType
  size: number
  source: DrawingSourceOrigin
}

export interface DrawingRuleForm {
  scope: string
  reference: string
  target: string
  measurement: Measurement
  exampleValue: string
  unit: string
}

export type DrawingRuleTrialStatus = 'matched' | 'ambiguous' | 'not_found' | 'failed'
export type DrawingRuleTrialConfidence = 'high' | 'medium' | 'low'
export type DrawingRuleExecutionStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'interrupted' | 'unknown'

export interface DrawingRuleTrialCandidate {
  value: number
  unit: string
  sourceMeasurement: Measurement
  derivation?: string
}

export interface DrawingRuleTrialEvidence {
  page?: number
  location: string
  observedText?: string
  rationale: string
}

export interface DrawingRuleTrialResult {
  status: DrawingRuleTrialStatus
  confidence?: DrawingRuleTrialConfidence
  candidate?: DrawingRuleTrialCandidate
  alternatives: DrawingRuleTrialCandidate[]
  evidence: DrawingRuleTrialEvidence[]
  message: string
}

export interface DrawingRuleExecutionRecord {
  id: string
  trialId: string
  taskId?: string
  executionId?: string
  conversationId?: string
  threadId?: string
  sourceFileName: string
  status: DrawingRuleExecutionStatus
  resultStatus?: DrawingRuleTrialStatus
  message?: string
  errorMessage?: string
  startedAt: string
  updatedAt: string
  completedAt?: string
}

export interface IndexedFeatureBinding {
  index: number
  item: JsonObject
}

export interface FeatureBindingGroup {
  featureKey: string
  bindings: IndexedFeatureBinding[]
}

export interface FeatureBindingSourceGroup {
  featureKey: string
  sourceKind: string
  bindings: IndexedFeatureBinding[]
}

export interface FeatureBindingAliasDraft {
  featureKey: string
  sourceKind: string
  aliases: string[]
}

export const measurementLabels: Record<Measurement, string> = {
  radius: '半径 R', diameter: '直径 Ø', length: '长度', angle: '角度'
}

export const DRAWING_SOURCE_MAX_BYTES = 25 * 1024 * 1024
export const DRAWING_SOURCE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,application/pdf,.pdf'

export function groupFeatureBindings(items: JsonObject[]): FeatureBindingGroup[] {
  const groups: FeatureBindingGroup[] = []
  const byFeature = new Map<string, FeatureBindingGroup>()

  items.forEach((item, index) => {
    const featureKey = stringValue(item['featureKey']) || `__unassigned_${index}`
    const existing = byFeature.get(featureKey)
    if (existing) {
      existing.bindings.push({ index, item })
      return
    }
    const group = { featureKey, bindings: [{ index, item }] }
    groups.push(group)
    byFeature.set(featureKey, group)
  })

  return groups
}

export function groupFeatureBindingSources(bindings: IndexedFeatureBinding[]): FeatureBindingSourceGroup[] {
  const groups: FeatureBindingSourceGroup[] = []
  const bySource = new Map<string, FeatureBindingSourceGroup>()

  bindings.forEach((binding) => {
    const featureKey = stringValue(binding.item['featureKey'])
    const sourceKind = stringValue(binding.item['sourceKind'])
    const key = `${featureKey}\u0000${sourceKind}`
    const existing = bySource.get(key)
    if (existing) {
      existing.bindings.push(binding)
      return
    }
    const group = { featureKey, sourceKind, bindings: [binding] }
    groups.push(group)
    bySource.set(key, group)
  })

  return groups
}

export function featureBindingAliases(bindings: IndexedFeatureBinding[]): string[] {
  return uniqueAliases(bindings.map((binding) => stringValue(binding.item['sourceAttributeCode'])))
}

export function upsertFeatureBindingAliases(
  items: JsonObject[],
  draft: FeatureBindingAliasDraft,
  mode: 'merge' | 'replace' = 'replace'
): JsonObject[] {
  const featureKey = draft.featureKey.trim()
  const sourceKind = draft.sourceKind.trim()
  const matchingIndices = items.flatMap((item, index) => (
    stringValue(item['featureKey']) === featureKey && stringValue(item['sourceKind']) === sourceKind ? [index] : []
  ))
  const existingAliases = matchingIndices.map((index) => stringValue(items[index]?.['sourceAttributeCode']))
  const aliases = uniqueAliases(mode === 'merge' ? [...existingAliases, ...draft.aliases] : draft.aliases)
  if (!featureKey || !sourceKind) throw new Error('请选择产品特征和资料类型。')
  if (!aliases.length) throw new Error(sourceKind === 'drawing_characteristic' ? '请填写图纸中的特征名称。' : '至少填写一个字段别名。')
  if (sourceKind === 'drawing_characteristic' && aliases.length > 1) throw new Error('一个图纸规则只能对应一个特征名称。')

  const insertionIndex = matchingIndices[0] ?? items.length
  const base = matchingIndices.length ? items[matchingIndices[0]] : undefined
  const replacement = aliases.map((alias) => ({
    ...(base ?? {}),
    featureKey,
    sourceKind,
    sourceAttributeCode: alias,
    priority: numberValue(base?.['priority']) || 100,
    confirmationPolicy: base?.['confirmationPolicy'] ?? 'manual',
    active: base?.['active'] !== false,
    evidenceIds: stringArray(base?.['evidenceIds'])
  }))
  const next = items.filter((_, index) => !matchingIndices.includes(index))
  next.splice(insertionIndex, 0, ...replacement)
  return next
}

export function removeFeatureBindingSource(items: JsonObject[], featureKey: string, sourceKind: string): JsonObject[] {
  return items.filter((item) => !(
    stringValue(item['featureKey']) === featureKey && stringValue(item['sourceKind']) === sourceKind
  ))
}

export function hasConfiguredDrawingRule(binding: JsonObject): boolean {
  const locator = objectValue(binding['drawingLocator'])
  if (!locator) return false
  return Boolean(
    stringValue(locator['scope']).trim()
    && stringValue(locator['reference']).trim()
    && stringValue(locator['target']).trim()
    && isMeasurement(stringValue(locator['measurement']))
  )
}

export function drawingSourceFile(binding: JsonObject): DrawingSourceFile | undefined {
  const locator = objectValue(binding['drawingLocator'])
  const sourceFile = objectValue(locator?.['sourceFile'])
  const mimeType = normalizeDrawingSourceMimeType(stringValue(sourceFile?.['name']), stringValue(sourceFile?.['mimeType']))
  const size = numberValue(sourceFile?.['size'])
  const source = sourceFile?.['source'] === 'clipboard' ? 'clipboard' : 'upload'
  const fileKey = stringValue(sourceFile?.['fileKey']).trim()
  const name = stringValue(sourceFile?.['name']).trim()
  if (!fileKey || !name || !mimeType || size < 0 || size > DRAWING_SOURCE_MAX_BYTES) return undefined
  return { fileKey, name, mimeType, size, source }
}

export function hasDrawingSourceFile(binding: JsonObject): boolean {
  return Boolean(drawingSourceFile(binding))
}

export function validateDrawingSourceFile(file: Pick<File, 'name' | 'type' | 'size'>): DrawingSourceMimeType {
  if (!file.size) throw new Error('图纸文件为空。')
  if (file.size > DRAWING_SOURCE_MAX_BYTES) throw new Error('图纸文件不能超过 25 MB。')
  const mimeType = normalizeDrawingSourceMimeType(file.name, file.type)
  if (!mimeType) throw new Error('仅支持 PNG、JPG、WebP、GIF 或 PDF 文件。')
  return mimeType
}

export function normalizeDrawingSourceMimeType(fileName: string, mimeType: string): DrawingSourceMimeType | '' {
  const normalized = mimeType.trim().toLowerCase()
  if (isDrawingSourceMimeType(normalized)) return normalized
  const lowerName = fileName.trim().toLowerCase()
  if (lowerName.endsWith('.png')) return 'image/png'
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg'
  if (lowerName.endsWith('.webp')) return 'image/webp'
  if (lowerName.endsWith('.gif')) return 'image/gif'
  if (lowerName.endsWith('.pdf')) return 'application/pdf'
  return ''
}

export function drawingRuleForm(binding: JsonObject): DrawingRuleForm {
  const locator = objectValue(binding['drawingLocator'])
  const storedMeasurement = stringValue(locator?.['measurement'])
  const measurement = isMeasurement(storedMeasurement) ? storedMeasurement : 'radius'
  return {
    scope: stringValue(locator?.['scope']),
    reference: stringValue(locator?.['reference']),
    target: stringValue(locator?.['target']),
    measurement,
    exampleValue: typeof locator?.['exampleValue'] === 'number' ? String(numberValue(locator['exampleValue'])) : '',
    unit: stringValue(locator?.['unit'])
  }
}

export function drawingRuleTrialResult(value: JsonValue | undefined): DrawingRuleTrialResult | undefined {
  const item = objectValue(value)
  const status = stringValue(item?.['status'])
  if (!['matched', 'ambiguous', 'not_found', 'failed'].includes(status)) return undefined
  const confidenceValue = stringValue(item?.['confidence'])
  const confidence = ['high', 'medium', 'low'].includes(confidenceValue)
    ? confidenceValue as DrawingRuleTrialConfidence
    : undefined
  const candidate = drawingTrialCandidate(item?.['candidate'])
  const alternatives = arrayValue(item?.['alternatives']).flatMap((entry) => {
    const parsed = drawingTrialCandidate(entry)
    return parsed ? [parsed] : []
  })
  const evidence = arrayValue(item?.['evidence']).flatMap((entry) => {
    const record = objectValue(entry)
    const location = stringValue(record?.['location']).trim()
    const rationale = stringValue(record?.['rationale']).trim()
    if (!location || !rationale) return []
    const page = numberValue(record?.['page'])
    const observedText = stringValue(record?.['observedText']).trim()
    return [{ ...(page > 0 ? { page } : {}), location, ...(observedText ? { observedText } : {}), rationale }]
  })
  const message = stringValue(item?.['message']).trim()
  if (!message || status === 'matched' && (!candidate || !evidence.length)) return undefined
  if (status === 'ambiguous' && alternatives.length < 2) return undefined
  return { status: status as DrawingRuleTrialStatus, ...(confidence ? { confidence } : {}), ...(candidate ? { candidate } : {}), alternatives, evidence, message }
}

export function drawingRuleExecutionRecord(value: JsonValue | undefined): DrawingRuleExecutionRecord | undefined {
  const item = objectValue(value)
  const id = stringValue(item?.['id']).trim()
  const trialId = stringValue(item?.['trialId']).trim()
  const sourceFileName = stringValue(item?.['sourceFileName']).trim()
  const statusValue = stringValue(item?.['status'])
  const startedAt = stringValue(item?.['startedAt']).trim()
  const updatedAt = stringValue(item?.['updatedAt']).trim()
  if (!id || !trialId || !sourceFileName || !startedAt || !updatedAt || !isDrawingRuleExecutionStatus(statusValue)) return undefined
  const resultStatusValue = stringValue(item?.['resultStatus'])
  const resultStatus = isDrawingRuleTrialStatus(resultStatusValue) ? resultStatusValue : undefined
  const taskId = stringValue(item?.['taskId']).trim()
  const executionId = stringValue(item?.['executionId']).trim()
  const conversationId = stringValue(item?.['conversationId']).trim()
  const threadId = stringValue(item?.['threadId']).trim()
  const message = stringValue(item?.['message']).trim()
  const errorMessage = stringValue(item?.['errorMessage']).trim()
  const completedAt = stringValue(item?.['completedAt']).trim()
  return {
    id,
    trialId,
    ...(taskId ? { taskId } : {}),
    ...(executionId ? { executionId } : {}),
    ...(conversationId ? { conversationId } : {}),
    ...(threadId ? { threadId } : {}),
    sourceFileName,
    status: statusValue,
    ...(resultStatus ? { resultStatus } : {}),
    ...(message ? { message } : {}),
    ...(errorMessage ? { errorMessage } : {}),
    startedAt,
    updatedAt,
    ...(completedAt ? { completedAt } : {})
  }
}

export function drawingRuleExecutionHistory(value: JsonValue | undefined): DrawingRuleExecutionRecord[] {
  return arrayValue(value).flatMap((item) => {
    const execution = drawingRuleExecutionRecord(item)
    return execution ? [execution] : []
  })
}

export function actionResponseMessage(response: JsonObject, fallback: string) {
  const raw = response['message']
  if (typeof raw === 'string' && raw.trim()) return raw.trim()
  const localized = objectValue(raw)
  return stringValue(localized?.['zh_Hans']).trim()
    || stringValue(localized?.['en_US']).trim()
    || fallback
}

export function measurementPrefix(value: Measurement) {
  return value === 'radius' ? 'R ' : value === 'diameter' ? 'Ø ' : ''
}

export function measurementUnit(value: Measurement) {
  return value === 'angle' ? '°' : 'mm'
}

function isMeasurement(value: string): value is Measurement {
  return value in measurementLabels
}

function isDrawingRuleTrialStatus(value: string): value is DrawingRuleTrialStatus {
  return value === 'matched' || value === 'ambiguous' || value === 'not_found' || value === 'failed'
}

function isDrawingRuleExecutionStatus(value: string): value is DrawingRuleExecutionStatus {
  return value === 'queued' || value === 'running' || value === 'succeeded'
    || value === 'failed' || value === 'interrupted' || value === 'unknown'
}

function isDrawingSourceMimeType(value: string): value is DrawingSourceMimeType {
  return ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'].includes(value)
}

function drawingTrialCandidate(value: JsonValue | undefined): DrawingRuleTrialCandidate | undefined {
  const item = objectValue(value)
  const rawValue = item?.['value']
  const unit = stringValue(item?.['unit']).trim()
  const sourceMeasurement = stringValue(item?.['sourceMeasurement'])
  if (typeof rawValue !== 'number' || !Number.isFinite(rawValue) || !unit || !isMeasurement(sourceMeasurement)) return undefined
  const derivation = stringValue(item?.['derivation']).trim()
  return { value: rawValue, unit, sourceMeasurement, ...(derivation ? { derivation } : {}) }
}

function arrayValue(value: JsonValue | undefined): JsonValue[] {
  return Array.isArray(value) ? value : []
}

function stringValue(value: JsonValue | undefined) {
  return typeof value === 'string' ? value : ''
}

function numberValue(value: JsonValue | undefined) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function stringArray(value: JsonValue | undefined) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())).map((item) => item.trim())
    : []
}

function uniqueAliases(values: string[]) {
  const aliases: string[] = []
  const seen = new Set<string>()
  values.forEach((value) => {
    const alias = value.trim()
    const normalized = alias.toLocaleLowerCase()
    if (!alias || seen.has(normalized)) return
    seen.add(normalized)
    aliases.push(alias)
  })
  return aliases
}

function objectValue(value: JsonValue | undefined): JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}
