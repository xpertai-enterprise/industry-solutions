import { IsNull, type Repository } from 'typeorm'
import type { DrawingMaterialCharacteristic } from '../drawing-material/drawing-material.entities'
import type {
  BomContractProductLine,
  BomDocumentScope,
  BomReferenceCandidate,
  BomReferenceMatch
} from '../types'
import type {
  QuickQuoteFeatureSourceBinding,
  QuickQuoteTechnicalBomLine,
  QuickQuoteTechnicalBomRevision,
  QuickQuotationConfigurationFact,
  QuickQuotationProject,
  QuickQuotationSourceDocument
} from './quick-quotation.entities'
import type {
  ConfigurationFactDto,
  QuickQuotationFactValue,
  QuickQuotationProjectDto,
  QuickQuotationScope,
  QuickQuotationSourceDocumentDto,
  QuickQuotePbomMatchDto,
  SuperBomFeatureDefinitionDto,
  SuperBomStructureIntentDto,
  TechnicalBomLineDto,
  TechnicalBomComponentContextSnapshotV1,
  TechnicalBomLineStatus,
  TechnicalBomRevisionDto,
  TechnicalBomValidationIssue
} from './quick-quotation.types'

export function collapseConfirmedFacts(facts: QuickQuotationConfigurationFact[]): Map<string, QuickQuotationFactValue> {
  const result = new Map<string, QuickQuotationFactValue>()
  for (const fact of facts.filter((item) => item.status === 'confirmed')) {
    const existing = result.get(fact.key)
    if (existing !== undefined && stableFactValue(existing) !== stableFactValue(fact.value)) {
      throw new Error(`Configuration fact '${fact.key}' has multiple confirmed values`)
    }
    result.set(fact.key, fact.value)
  }
  return result
}

export function isConfiguredFactValue(value: QuickQuotationFactValue | undefined): value is QuickQuotationFactValue {
  if (value === undefined || value === null) return false
  if (typeof value === 'string') return value.trim().length > 0
  if (Array.isArray(value)) return value.length > 0
  return true
}

export function validateFeatureFactValue(feature: SuperBomFeatureDefinitionDto, value: QuickQuotationFactValue): void {
  if (feature.valueType === 'string' && typeof value !== 'string') {
    throw new Error(`Feature '${feature.name}' requires a text value`)
  }
  if (feature.valueType === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) {
    throw new Error(`Feature '${feature.name}' requires a numeric value`)
  }
  if (feature.valueType === 'boolean' && typeof value !== 'boolean') {
    throw new Error(`Feature '${feature.name}' requires a boolean value`)
  }
  if (feature.valueType === 'multi_enum' && !Array.isArray(value)) {
    throw new Error(`Feature '${feature.name}' requires one or more option values`)
  }
  if (feature.valueType === 'enum' && Array.isArray(value)) {
    throw new Error(`Feature '${feature.name}' requires exactly one option value`)
  }
  if (feature.valueType === 'enum' || feature.valueType === 'multi_enum') {
    const allowed = new Set(feature.options.map((option) => stableFactValue(option.value)))
    const selected = Array.isArray(value) ? value : [value]
    if (selected.some((item) => !allowed.has(stableFactValue(item)))) {
      throw new Error(`Feature '${feature.name}' contains an unsupported option value`)
    }
  }
}

export function validateTechnicalLines(
  lines: QuickQuoteTechnicalBomLine[],
  facts: QuickQuotationConfigurationFact[]
): TechnicalBomValidationIssue[] {
  const issues: TechnicalBomValidationIssue[] = []
  const active = lines.filter((line) => line.status === 'active')
  const keys = new Set(active.map((line) => line.lineKey))
  for (const line of active) {
    if (line.projectionStatus === 'unmapped') {
      issues.push({
        code: 'unmapped_pbom_node',
        severity: 'warning',
        lineId: line.id,
        message: `Standard PBOM row '${line.materialNo ?? line.description}' has no structure role mapping and was retained safely`
      })
    }
    if (line.nodeType === 'material' && !line.materialNo?.trim()) {
      issues.push({
        code: 'missing_material_number',
        severity: 'error',
        lineId: line.id,
        message: `Material line '${line.description}' has no material number`
      })
    }
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
      issues.push({
        code: 'invalid_quantity',
        severity: 'error',
        lineId: line.id,
        message: `BOM line '${line.description}' must have a positive quantity`
      })
    }
    if (line.parentLineKey && !keys.has(line.parentLineKey)) {
      issues.push({
        code: 'missing_parent',
        severity: 'error',
        lineId: line.id,
        message: `BOM line '${line.description}' references a missing or excluded parent`
      })
    }
  }
  for (const fact of facts.filter((item) => item.status === 'conflict')) {
    issues.push({
      code: 'unresolved_fact_conflict',
      severity: 'error',
      factKey: fact.key,
      message: `Configuration fact '${fact.key}' has unresolved conflicting values`
    })
  }
  return issues
}

export function collectTechnicalBomDeletionLines<
  T extends { lineKey: string; parentLineKey?: string; status: TechnicalBomLineStatus }
>(lines: T[], rootLineKey: string): T[] {
  const descendantKeys = new Set([rootLineKey])
  let expanded = true
  while (expanded) {
    expanded = false
    for (const candidate of lines) {
      if (candidate.parentLineKey && descendantKeys.has(candidate.parentLineKey) && !descendantKeys.has(candidate.lineKey)) {
        descendantKeys.add(candidate.lineKey)
        expanded = true
      }
    }
  }
  return lines.filter((item) => item.status === 'active' && descendantKeys.has(item.lineKey))
}

export function resolveTechnicalBomInsertionIndex(
  lines: Array<{ id?: string; level: number }>,
  insertAfter?: { id?: string; level: number },
  requestedPosition?: number
): number {
  if (insertAfter) {
    const anchorIndex = lines.findIndex((line) => line.id === insertAfter.id)
    if (anchorIndex < 0) throw new Error('Technical BOM insertion anchor was not found')
    let insertionIndex = anchorIndex + 1
    while (insertionIndex < lines.length && lines[insertionIndex].level > insertAfter.level) insertionIndex += 1
    return insertionIndex
  }
  if (requestedPosition !== undefined && Number.isFinite(requestedPosition)) {
    return Math.max(0, Math.min(lines.length, Math.trunc(requestedPosition)))
  }
  return lines.length
}

export function normalizeTechnicalBomLineOrder<T extends { id?: string }>(lines: T[], lineIds: string[]): string[] {
  if (lineIds.length !== lines.length || new Set(lineIds).size !== lineIds.length) {
    throw new Error('Technical BOM line order must contain every active line exactly once')
  }
  const activeIds = new Set(lines.map((line) => requireId(line.id, 'technical BOM line')))
  if (lineIds.some((id) => !activeIds.has(id))) {
    throw new Error('Technical BOM line order contains an unknown or inactive line')
  }
  return [...lineIds]
}

export function resolveDrawingFeatureBinding(
  bindings: QuickQuoteFeatureSourceBinding[],
  characteristic: Pick<DrawingMaterialCharacteristic, 'categoryCode' | 'attributeCode'>
): QuickQuoteFeatureSourceBinding | undefined {
  const categoryCode = normalizeSourceCode(characteristic.categoryCode)
  const attributeCode = normalizeSourceCode(characteristic.attributeCode)
  return bindings
    .filter((binding) =>
      binding.active &&
      binding.sourceKind === 'drawing_characteristic' &&
      normalizeSourceCode(binding.sourceAttributeCode) === attributeCode &&
      (!binding.sourceCategoryCode || normalizeSourceCode(binding.sourceCategoryCode) === categoryCode)
    )
    .sort((left, right) => {
      const specificity = Number(Boolean(right.sourceCategoryCode)) - Number(Boolean(left.sourceCategoryCode))
      return specificity || left.priority - right.priority || left.featureKey.localeCompare(right.featureKey)
    })[0]
}

export function drawingFactValue(characteristic: DrawingMaterialCharacteristic): QuickQuotationFactValue {
  const value = characteristic.normalizedValue
  if (value.kind === 'string') return value.value
  if (value.kind === 'enum') return value.code
  if (value.kind === 'number' || value.kind === 'dimension') return value.value
  if (value.kind === 'boolean') return value.value
  if (value.kind === 'list') return value.items.map((item) => item.kind === 'string'
    ? item.value
    : item.kind === 'enum'
      ? item.code
      : displayNormalizedValue(item))
  return characteristic.displayValue
}

export function displayNormalizedValue(value: DrawingMaterialCharacteristic['normalizedValue']): string {
  if (value.kind === 'string') return value.value
  if (value.kind === 'enum') return value.code
  if (value.kind === 'number') return String(value.value)
  if (value.kind === 'dimension') return `${value.value} ${value.unit}`
  if (value.kind === 'boolean') return value.value ? 'true' : 'false'
  if (value.kind === 'list') return value.items.map(displayNormalizedValue).join(', ')
  return JSON.stringify(value)
}

export function buildPbomMatchProduct(
  project: QuickQuotationProject,
  features: SuperBomFeatureDefinitionDto[],
  facts: Map<string, QuickQuotationFactValue>,
  structure: SuperBomStructureIntentDto
): BomContractProductLine {
  const featureByKey = new Map(features.map((feature) => [feature.key, feature]))
  const value = (...keys: string[]) => {
    for (const key of keys) {
      const configured = facts.get(key)
      if (configured !== undefined) return factValueText(configured)
    }
    return undefined
  }
  const configuredFeatureAttributes = [...facts].map(([key, configured]) => ({
    key,
    label: featureByKey.get(key)?.name ?? key,
    value: factValueText(configured),
    normalizedValue: factValueText(configured),
    category: 'quick_quotation_feature' as const,
    sourceRole: 'contract' as const,
    evidenceText: `${featureByKey.get(key)?.name ?? key}: ${factValueText(configured)}`,
    matchMode: featureByKey.get(key)?.matchPolicy.mode ?? 'exact',
    requiredForMatch: featureByKey.get(key)?.matchPolicy.requiredForMatch ?? false,
    matchWeight: featureByKey.get(key)?.matchPolicy.weight ?? 1,
    missingPolicy: featureByKey.get(key)?.matchPolicy.missingPolicy ?? 'warn'
  }))
  const structureRoleAttributes = structure.nodes.filter((node) => node.nodeType !== 'operation').map((node) => ({
    key: `structure.role.${node.nodeKey}`,
    label: node.description || node.nodeKey,
    value: 'present',
    normalizedValue: 'present',
    category: 'quick_quotation_structure_role' as const,
    sourceRole: 'contract' as const,
    evidenceText: `Super BOM role ${node.nodeKey}`,
    matchMode: 'exact' as const,
    requiredForMatch: true,
    matchWeight: 1,
    missingPolicy: 'block' as const
  }))
  const technicalAttributes = [...configuredFeatureAttributes, ...structureRoleAttributes]
  const structureRequirements = structure.nodes.map((node) => [
    `${'  '.repeat(node.level)}${node.description}`,
    node.specification,
    `qty=${node.quantity} ${node.unit}`
  ].filter(Boolean).join(' · '))
  const configuredFeatures = configuredFeatureAttributes.map((attribute) => `${attribute.label}: ${attribute.value}`)
  return {
    matchingMode: 'structured',
    lineNo: '1',
    productName: value('product_name', 'material_name', 'whole_machine_type') ?? project.name,
    model: value('product_model', 'model'),
    frameSize: value('frame_size'),
    capacityKw: value('rated_power', 'capacity_kw'),
    power: value('power', 'rated_power'),
    poles: value('poles', 'pole_count'),
    voltage: value('rated_voltage', 'voltage'),
    frequency: value('frequency', 'rated_frequency'),
    insulationClass: value('insulation_class'),
    explosionProofGrade: value('explosion_proof_grade'),
    coolingMethod: value('cooling_method'),
    environment: value('environment'),
    protectionGrade: value('protection_grade'),
    mountingMode: value('mounting_mode'),
    rotationDirection: value('rotation_direction'),
    terminalBoxInletMode: value('terminal_box_inlet_mode'),
    terminalBoxPosition: value('terminal_box_position'),
    quantity: String(project.quantity),
    remark: `Quick quotation ${project.projectNo}; Super BOM structure intent ${project.superBomVersionId}`,
    protocolFeatures: [...configuredFeatures, ...structureRequirements],
    technicalAttributes,
    rawText: [
      `Quotation project: ${project.name}`,
      'Selected product features:',
      ...configuredFeatures,
      'Required BOM structure:',
      ...structureRequirements
    ].join('\n')
  }
}

export function resolveQuickQuotePbomSelection(
  project: Pick<QuickQuotationProject, 'selectedPbomRootId' | 'selectedPbomCandidateKey'>,
  match: BomReferenceMatch
): { rootId: string; candidateKey: string } | undefined {
  const candidateKey = project.selectedPbomCandidateKey ?? match.selectedCandidateKey ?? match.recommendedCandidateKey
  const candidate = candidateKey
    ? match.topCandidates.find((item) => item.candidateKey === candidateKey)
    : undefined
  const rootId = (candidateKey === project.selectedPbomCandidateKey ? project.selectedPbomRootId : undefined) ??
    (candidateKey === match.selectedCandidateKey ? match.selectedRootId : undefined) ??
    candidate?.localRootId ??
    (candidate?.rootId && isUuid(candidate.rootId) ? candidate.rootId : undefined) ??
    (candidateKey === match.recommendedCandidateKey ? match.recommendedRootId : undefined)
  return candidateKey && rootId ? { rootId, candidateKey } : undefined
}

export function toPbomMatchDto(match: BomReferenceMatch): QuickQuotePbomMatchDto {
  const selected = resolveQuickQuotePbomSelection({}, match)
  return {
    runId: match.runId,
    matchId: requireId(match.id, 'Standard PBOM match'),
    status: selected ? 'selected' : 'pending',
    selectedRootId: selected?.rootId,
    selectedCandidateKey: selected?.candidateKey,
    warnings: match.trace?.warnings ?? [],
    candidates: match.topCandidates.map(toPbomCandidateDto)
  }
}

export function toPbomCandidateDto(candidate: BomReferenceCandidate) {
  const controlledDifferences = (candidate.differences.componentDifferences ?? [])
    .filter((difference) => Boolean(difference.matchMode || difference.requiredForMatch || difference.missingPolicy))
  const roleDifferences = controlledDifferences.filter((difference) => difference.featureKey.startsWith('structure.role.'))
  return {
    rank: candidate.rank,
    candidateKey: candidate.candidateKey,
    localRootId: candidate.localRootId ?? (isUuid(candidate.rootId) ? candidate.rootId : undefined),
    detailAvailable: candidate.detailAvailable !== false,
    itemNumber: candidate.itemNumber,
    name: candidate.name,
    chineseDescription: candidate.chineseDescription,
    version: candidate.version,
    productCode: candidate.productCode,
    score: candidate.score,
    confidence: candidate.confidence,
    decision: candidate.decision,
    differenceCount: countDifferences(candidate.differences),
    eligible: candidate.eligible !== false,
    disqualificationReasons: candidate.disqualificationReasons ?? [],
    featureDifferences: controlledDifferences
      .filter((difference) => !difference.featureKey.startsWith('structure.role.'))
      .map((difference) => ({
        featureKey: difference.featureKey,
        targetValue: difference.targetValue,
        pbomValue: difference.bomValue,
        status: difference.status,
        requiredForMatch: difference.requiredForMatch ?? false
      })),
    roleCoverage: {
      required: roleDifferences.length,
      matched: roleDifferences.filter((difference) => difference.status === '沿用').length,
      missingRoleKeys: roleDifferences
        .filter((difference) => difference.status !== '沿用')
        .map((difference) => difference.featureKey.slice('structure.role.'.length))
    }
  }
}

export function countDifferences(value: unknown): number {
  if (!value || typeof value !== 'object') return 0
  return Object.entries(value).reduce((total, [key, item]) => {
    if (Array.isArray(item) && /difference|missing|conflict/i.test(key)) return total + item.length
    return total
  }, 0)
}

export function factValueText(value: QuickQuotationFactValue): string {
  if (Array.isArray(value)) return value.join(', ')
  if (value === null) return ''
  return String(value)
}

export function toBomDocumentScope(scope: QuickQuotationScope): BomDocumentScope {
  if (!scope.tenantId) throw new Error('Tenant context is required for Standard PBOM matching')
  return {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId ?? null,
    userId: scope.userId ?? null
  }
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

export function toProjectDto(item: QuickQuotationProject): QuickQuotationProjectDto {
  return {
    id: requireId(item.id, 'quick quotation project'),
    projectNo: item.projectNo,
    name: item.name,
    customerName: item.customerName,
    copiedFromProjectId: item.copiedFromProjectId,
    familyId: item.familyId,
    superBomVersionId: item.superBomVersionId,
    status: item.status,
    quantity: item.quantity,
    revision: item.revision,
    currentPbomMatchRunId: item.currentPbomMatchRunId,
    currentPbomMatchId: item.currentPbomMatchId,
    selectedPbomRootId: item.selectedPbomRootId,
    selectedPbomCandidateKey: item.selectedPbomCandidateKey,
    currentTechnicalRevisionId: item.currentTechnicalRevisionId,
    currentCostingRevisionId: item.currentCostingRevisionId,
    currentQuotationRevisionId: item.currentQuotationRevisionId,
    createdAt: item.createdAt?.toISOString(),
    updatedAt: item.updatedAt?.toISOString()
  }
}

export function toFactDto(item: QuickQuotationConfigurationFact): ConfigurationFactDto {
  return {
    id: requireId(item.id, 'configuration fact'),
    projectId: item.projectId,
    key: item.key,
    value: item.value,
    sourceType: item.sourceType,
    status: item.status,
    confidence: item.confidence,
    evidence: item.evidence,
    sourceReference: item.sourceReference || undefined,
    revision: item.revision,
    reviewedById: item.reviewedById,
    reviewedAt: item.reviewedAt?.toISOString(),
    createdAt: item.createdAt?.toISOString(),
    updatedAt: item.updatedAt?.toISOString()
  }
}

export function toSourceDto(item: QuickQuotationSourceDocument): QuickQuotationSourceDocumentDto {
  return {
    id: requireId(item.id, 'quick quotation source'),
    projectId: item.projectId,
    type: item.type,
    name: item.name,
    drawingDocumentId: item.drawingDocumentId,
    file: item.file,
    understoodFileId: item.understoodFileId,
    fileAssetId: item.fileAssetId,
    extractionExecutionId: item.extractionExecutionId,
    status: item.status,
    errorCode: item.errorCode,
    errorMessage: item.errorMessage,
    createdAt: item.createdAt?.toISOString(),
    updatedAt: item.updatedAt?.toISOString()
  }
}

export function toTechnicalLineDto(item: QuickQuoteTechnicalBomLine): TechnicalBomLineDto {
  return {
    id: requireId(item.id, 'technical BOM line'),
    revisionId: item.revisionId,
    lineKey: item.lineKey,
    parentLineKey: item.parentLineKey,
    sourceNodeKey: item.sourceNodeKey,
    sourceRoleKey: item.sourceRoleKey,
    projectionStatus: item.projectionStatus,
    projectionEvidence: item.projectionEvidence ?? [],
    nodeType: item.nodeType,
    materialNo: item.materialNo,
    description: item.description,
    specification: item.specification,
    quantity: item.quantity,
    unit: item.unit,
    position: item.position,
    level: item.level,
    status: item.status,
    sourceType: item.sourceType,
    sourceReferences: item.sourceReferences,
    ruleTrace: item.ruleTrace,
    revision: item.revision
  }
}

export function toTechnicalRevisionDto(
  item: QuickQuoteTechnicalBomRevision,
  lines?: QuickQuoteTechnicalBomLine[]
): TechnicalBomRevisionDto {
  return {
    id: requireId(item.id, 'technical BOM revision'),
    projectId: item.projectId,
    revisionNo: item.revisionNo,
    status: item.status,
    sourceSuperBomVersionId: item.sourceSuperBomVersionId,
    sourcePbomRootId: item.sourcePbomRootId,
    sourcePbomMatchRunId: item.sourcePbomMatchRunId,
    sourcePbomMatchId: item.sourcePbomMatchId,
    sourcePbomCandidateKey: item.sourcePbomCandidateKey,
    structureSnapshot: item.structureSnapshot,
    factSnapshot: item.factSnapshot ?? [],
    componentContextSnapshot: normalizeTechnicalBomComponentContextSnapshot(item.componentContextSnapshot),
    validationIssues: item.validationIssues,
    lineCount: item.lineCount,
    lockedAt: item.lockedAt?.toISOString(),
    createdAt: item.createdAt?.toISOString(),
    updatedAt: item.updatedAt?.toISOString(),
    lines: lines?.map(toTechnicalLineDto)
  }
}

export function emptyTechnicalBomComponentContextSnapshot(): TechnicalBomComponentContextSnapshotV1 {
  return {
    schemaVersion: 1,
    sources: [],
    components: [],
    supplementalAttributes: [],
    excludedCounts: { unvalidated: 0, rejected: 0 }
  }
}

export function normalizeTechnicalBomComponentContextSnapshot(
  snapshot: TechnicalBomComponentContextSnapshotV1 | null | undefined
): TechnicalBomComponentContextSnapshotV1 {
  if (!snapshot || snapshot.schemaVersion !== 1) return emptyTechnicalBomComponentContextSnapshot()
  return {
    schemaVersion: 1,
    sources: Array.isArray(snapshot.sources) ? snapshot.sources : [],
    components: Array.isArray(snapshot.components) ? snapshot.components : [],
    supplementalAttributes: Array.isArray(snapshot.supplementalAttributes) ? snapshot.supplementalAttributes : [],
    excludedCounts: {
      unvalidated: Number(snapshot.excludedCounts?.unvalidated) || 0,
      rejected: Number(snapshot.excludedCounts?.rejected) || 0
    }
  }
}

export function lineAuditSnapshot(line: QuickQuoteTechnicalBomLine): Record<string, string | number | boolean | null> {
  return {
    lineKey: line.lineKey,
    parentLineKey: line.parentLineKey ?? null,
    materialNo: line.materialNo ?? null,
    description: line.description,
    specification: line.specification ?? null,
    quantity: line.quantity,
    unit: line.unit,
    status: line.status,
    revision: line.revision
  }
}

export function scopeWhere(scope: QuickQuotationScope) {
  return {
    tenantId: scope.tenantId ?? IsNull(),
    organizationId: scope.organizationId ?? IsNull()
  }
}

export function scopeEntity(scope: QuickQuotationScope) {
  return {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    createdById: scope.userId
  }
}

export function applyScope(
  qb: ReturnType<Repository<QuickQuotationProject>['createQueryBuilder']>,
  scope: QuickQuotationScope,
  alias: string
): void {
  if (scope.tenantId) qb.andWhere(`${alias}.tenantId = :quickQuoteTenantId`, { quickQuoteTenantId: scope.tenantId })
  else qb.andWhere(`${alias}.tenantId IS NULL`)
  if (scope.organizationId) qb.andWhere(`${alias}.organizationId = :quickQuoteOrganizationId`, { quickQuoteOrganizationId: scope.organizationId })
  else qb.andWhere(`${alias}.organizationId IS NULL`)
}

export function buildProjectNumber(id: string): string {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  return `QQ-${date}-${id.replace(/-/g, '').slice(0, 8).toUpperCase()}`
}

export function stableFactValue(value: QuickQuotationFactValue): string {
  return JSON.stringify(Array.isArray(value) ? [...value].sort() : value)
}

export function normalizeSourceCode(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/[^a-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '')
}

export function requiredText(value: string, label: string): string {
  const text = value.trim()
  if (!text) throw new Error(`${label} is required`)
  return text
}

export function optionalText(value?: string): string | undefined {
  const text = value?.trim()
  return text || undefined
}

export function positiveNumber(value: number, label: string): number {
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${label} must be greater than zero`)
  return value
}

export function positiveInteger(value: number): number {
  if (!Number.isInteger(value) || value < 1) throw new Error('Pagination values must be positive integers')
  return value
}

export function requireId(value: string | undefined, label: string): string {
  if (!value) throw new Error(`${label} id is required`)
  return value
}
