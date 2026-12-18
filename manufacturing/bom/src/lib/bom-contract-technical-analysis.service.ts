import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import {
  BomContractDocument,
  BomContractProductAttribute,
  BomContractTechnicalDifferenceEntity
} from './entities'
import {
  BomContractOption,
  BomContractProductLine,
  BomContractProductTechnicalAttribute,
  BomContractSourceDocument,
  BomContractSourceDocumentRole,
  BomContractTechnicalDifference,
  BomContractTechnicalDifferenceStatus,
  BomContractTechnicalSummary,
  BomDocumentScope
} from './types'

type AttributeDraft = BomContractProductTechnicalAttribute & {
  lineNo: string
  key: string
  value: string
}

type DifferenceReviewInput = {
  status: BomContractTechnicalDifferenceStatus
  reviewComment?: string
}

type RebuildTechnicalInput = {
  technicalDifferences?: BomContractTechnicalDifference[]
  preserveExistingDifferences?: boolean
  replaceDifferenceLineNos?: string[]
  replaceUnscopedDifferences?: boolean
}

@Injectable()
// Persists Agent/LLM technical analysis results; semantic comparison happens before the save tool is called.
export class BomContractTechnicalAnalysisService {
  constructor(
    @InjectRepository(BomContractProductAttribute)
    private readonly attributeRepository: Repository<BomContractProductAttribute>,
    @InjectRepository(BomContractTechnicalDifferenceEntity)
    private readonly differenceRepository: Repository<BomContractTechnicalDifferenceEntity>
  ) {}

  async rebuildForContract(
    scope: BomDocumentScope,
    contract: BomContractDocument,
    input: RebuildTechnicalInput = {}
  ): Promise<BomContractTechnicalSummary> {
    if (!contract.id || !contract.contractNo) {
      return emptySummary()
    }

    const existingDifferences = await this.differenceRepository.find({
      where: {
        ...this.scopeWhere(scope),
        contractId: contract.id
      }
    })
    const existingReviewByFingerprint = new Map(
      existingDifferences.map((item) => [differenceFingerprint(toTechnicalDifference(item)), item])
    )

    const attributes = this.buildAttributes(scope, contract)
    await this.attributeRepository.delete({
      ...this.scopeWhere(scope),
      contractId: contract.id
    })
    const savedAttributes = attributes.length
      ? await this.attributeRepository.save(attributes.map((item) => this.attributeRepository.create(item)))
      : []

    const builtDifferences = this.buildDifferences(contract, attributes, input.technicalDifferences)
    const differences = input.preserveExistingDifferences
      ? mergePreservedDifferences(existingDifferences.map(toTechnicalDifference), builtDifferences, input)
      : builtDifferences
    const differenceEntities = differences.map((item) => {
      const existing = existingReviewByFingerprint.get(differenceFingerprint(item))
      return this.differenceRepository.create({
        tenantId: scope.tenantId,
        organizationId: scope.organizationId ?? undefined,
        createdById: scope.userId ?? undefined,
        assistantId: existing?.assistantId ?? scope.assistantId ?? undefined,
        conversationId: scope.conversationId ?? undefined,
        contractId: contract.id,
        contractNo: contract.contractNo,
        lineNo: item.lineNo,
        attributeKey: item.attributeKey,
        label: item.label,
        category: item.category,
        differenceType: item.differenceType,
        severity: item.severity,
        status: existing?.status ?? item.status,
        remarkValue: item.remarkValue,
        agreementValue: item.agreementValue,
        remarkAttribute: item.remarkAttribute,
        agreementAttributes: item.agreementAttributes,
        evidence: item.evidence,
        suggestion: item.suggestion,
        reviewedById: existing?.reviewedById,
        reviewedAt: existing?.reviewedAt,
        reviewComment: existing?.reviewComment
      })
    })

    await this.differenceRepository.delete({
      ...this.scopeWhere(scope),
      contractId: contract.id
    })
    const savedDifferences = differenceEntities.length
      ? await this.differenceRepository.save(differenceEntities)
      : []

    return {
      attributeCount: savedAttributes.length,
      differenceCount: savedDifferences.length,
      pendingDifferenceCount: savedDifferences.filter((item) => item.status === 'pending').length
    }
  }

  async rebuildByContractId(scope: BomDocumentScope, contract: BomContractDocument | null | undefined) {
    if (!contract) {
      throw new NotFoundException('Parsed contract was not found')
    }
    return this.rebuildForContract(scope, contract)
  }

  async deleteForContract(
    scope: BomDocumentScope,
    input: { contractId?: string; contractNo?: string }
  ): Promise<{ attributeCount: number; differenceCount: number }> {
    if (!input.contractId && !input.contractNo) {
      return {
        attributeCount: 0,
        differenceCount: 0
      }
    }
    const where = {
      ...this.scopeWhere(scope),
      ...(input.contractId ? { contractId: input.contractId } : {}),
      ...(input.contractNo ? { contractNo: input.contractNo } : {})
    }
    const [attributes, differences] = await Promise.all([
      this.attributeRepository.delete(where),
      this.differenceRepository.delete(where)
    ])

    return {
      attributeCount: attributes.affected ?? 0,
      differenceCount: differences.affected ?? 0
    }
  }

  async decorateContractOptions(scope: BomDocumentScope, options: BomContractOption[]) {
    const contractIds = options.map((item) => item.id).filter(Boolean)
    if (!contractIds.length) {
      return options
    }

    const [attributes, differences] = await Promise.all([
      this.attributeRepository.find({
        where: {
          ...this.scopeWhere(scope),
          contractId: In(contractIds)
        },
        order: {
          lineNo: 'ASC',
          attributeKey: 'ASC',
          sourceRole: 'ASC'
        }
      }),
      this.differenceRepository.find({
        where: {
          ...this.scopeWhere(scope),
          contractId: In(contractIds)
        },
        order: {
          lineNo: 'ASC',
          severity: 'DESC',
          attributeKey: 'ASC'
        }
      })
    ])

    const attrsByContract = groupBy(attributes.map(toTechnicalAttribute), 'contractId')
    const diffsByContract = groupBy(differences.map(toTechnicalDifference), 'contractId')
    return options.map((item) => {
      const technicalAttributes = attrsByContract.get(item.id) ?? []
      const technicalDifferences = diffsByContract.get(item.id) ?? []
      return {
        ...item,
        technicalAttributes,
        technicalDifferences,
        products: attachTechnicalDataToProducts(item.products, technicalAttributes, technicalDifferences),
        technicalSummary: summarizeTechnicalData(technicalAttributes, technicalDifferences)
      }
    })
  }

  async enrichProductsForMatch(
    scope: BomDocumentScope,
    contract: BomContractDocument
  ): Promise<BomContractProductLine[]> {
    if (!contract.id) {
      return contract.products ?? []
    }

    const [attributes, differences] = await Promise.all([
      this.attributeRepository.find({
        where: {
          ...this.scopeWhere(scope),
          contractId: contract.id
        }
      }),
      this.differenceRepository.find({
        where: {
          ...this.scopeWhere(scope),
          contractId: contract.id
        }
      })
    ])

    return attachTechnicalDataToProducts(
      contract.products ?? [],
      attributes.map(toTechnicalAttribute),
      differences.map(toTechnicalDifference)
    )
  }

  async reviewDifference(
    scope: BomDocumentScope,
    differenceId: string,
    input: DifferenceReviewInput
  ) {
    if (!['confirmed', 'ignored', 'needs_correction', 'pending'].includes(input.status)) {
      throw new BadRequestException('Unsupported contract technical difference status')
    }

    const difference = await this.differenceRepository.findOne({
      where: {
        id: differenceId,
        ...this.scopeWhere(scope)
      }
    })
    if (!difference) {
      throw new NotFoundException(`Contract technical difference '${differenceId}' was not found`)
    }

    const saved = await this.differenceRepository.save({
      ...difference,
      status: input.status,
      reviewedById: scope.userId ?? undefined,
      reviewedAt: input.status === 'pending' ? undefined : new Date(),
      reviewComment: optionalText(input.reviewComment) ?? difference.reviewComment
    })
    return toTechnicalDifference(saved)
  }

  private buildAttributes(scope: BomDocumentScope, contract: BomContractDocument): Partial<BomContractProductAttribute>[] {
    const products = contract.products ?? []
    const allLineNos = products.map((product, index) => lineNoOf(product, index)).filter(Boolean)
    const drafts: AttributeDraft[] = []

    products.forEach((product, index) => {
      const lineNo = lineNoOf(product, index)
      drafts.push(...normalizeExplicitAttributes(product, lineNo, contract.sourceDocuments ?? [], allLineNos))
    })

    return uniqueAttributes(drafts).map((attribute) => ({
      tenantId: scope.tenantId,
      organizationId: scope.organizationId ?? undefined,
      createdById: scope.userId ?? undefined,
      assistantId: scope.assistantId ?? undefined,
      conversationId: scope.conversationId ?? undefined,
      contractId: contract.id,
      contractNo: contract.contractNo,
      lineNo: attribute.lineNo,
      attributeKey: attribute.key,
      label: attribute.label,
      category: attribute.category,
      value: attribute.value,
      normalizedValue: attribute.normalizedValue,
      sourceRole: attribute.sourceRole,
      sourceDocumentName: attribute.sourceDocumentName,
      page: attribute.page == null ? undefined : String(attribute.page),
      sourceLocation: attribute.sourceLocation,
      evidenceText: attribute.evidenceText,
      confidence: attribute.confidence,
      appliesToLineNos: attribute.appliesToLineNos,
      rawAttribute: attribute
    }))
  }

  private buildDifferences(
    contract: BomContractDocument,
    attributes: Partial<BomContractProductAttribute>[],
    inputDifferences: BomContractTechnicalDifference[] = []
  ): BomContractTechnicalDifference[] {
    const nestedDifferences = (contract.products ?? []).flatMap((product, index) => {
      const lineNo = lineNoOf(product, index)
      return (product.technicalDifferences ?? []).map((difference) => ({
        ...difference,
        lineNo: difference.lineNo ?? lineNo
      }))
    })
    const sourceIndex = buildDifferenceSourceIndex(attributes)
    return uniqueDifferences(
      [...inputDifferences, ...nestedDifferences].map((difference) =>
        normalizeAgentDifference(contract, difference, sourceIndex)
      )
    )
  }

  private scopeWhere(scope: BomDocumentScope) {
    return {
      tenantId: scope.tenantId,
      ...(scope.organizationId ? { organizationId: scope.organizationId } : {})
    }
  }
}

function normalizeExplicitAttributes(
  product: BomContractProductLine,
  defaultLineNo: string,
  sourceDocuments: BomContractSourceDocument[],
  allLineNos: string[]
): AttributeDraft[] {
  return (product.technicalAttributes ?? []).flatMap((attribute) => {
    if (!attribute?.key || !attribute.value) {
      return []
    }
    const key = normalizeAttributeKey(attribute.key, attribute.label, attribute.value)
    const value = attribute.value.trim()
    const normalizedValue = normalizeAttributeValue(key, attribute.normalizedValue ?? value)
    const sourceRole = normalizeSourceRole(attribute.sourceRole)
    const sourceDocumentName = optionalText(attribute.sourceDocumentName)
    const inferredLineNos = resolveAppliesToLineNos(
      attribute.appliesToLineNos,
      sourceDocumentName,
      sourceDocuments,
      defaultLineNo,
      allLineNos
    )
    return inferredLineNos.map((lineNo) => ({
      ...attribute,
      key,
      label: optionalText(attribute.label) ?? defaultAttributeLabel(key),
      value,
      normalizedValue,
      category: optionalText(attribute.category) ?? defaultAttributeCategory(key),
      sourceRole,
      sourceDocumentName,
      lineNo,
      appliesToLineNos: inferredLineNos
    }))
  })
}

function resolveAppliesToLineNos(
  explicitLineNos: Array<string | number> | undefined,
  hint: string | undefined,
  _sourceDocuments: BomContractSourceDocument[],
  defaultLineNo: string,
  allLineNos: string[]
) {
  const explicit = normalizeLineNos(explicitLineNos)
  if (explicit.length) {
    return filterKnownLineNos(explicit, allLineNos)
  }

  const hints = [hint].filter(Boolean) as string[]
  for (const item of hints) {
    const inferred = inferLineNosFromText(item)
    if (inferred.length) {
      return filterKnownLineNos(inferred, allLineNos)
    }
  }

  return [defaultLineNo]
}

function inferLineNosFromText(text: string) {
  const normalized = text.replace(/[，、]/g, ' ')
  const rangeMatch = normalized.match(/第?\s*([一二三四五六七八九十\d]+)\s*(?:至|到|-|~)\s*([一二三四五六七八九十\d]+)\s*项/)
  if (rangeMatch) {
    const start = parseChineseNumber(rangeMatch[1])
    const end = parseChineseNumber(rangeMatch[2])
    if (start != null && end != null && end >= start && end - start <= 100) {
      return Array.from({ length: end - start + 1 }, (_, index) => String(start + index))
    }
  }

  const compactMatch = normalized.match(/第\s*([一二三四五六七八九十\d\s]+)\s*项/)
  if (compactMatch) {
    return normalizeLineNos(compactMatch[1].trim().split(/\s+/).map(parseChineseNumber).filter((item) => item != null) as number[])
  }

  return normalizeLineNos(
    [...normalized.matchAll(/第\s*([一二三四五六七八九十\d]+)\s*项/g)]
      .map((match) => parseChineseNumber(match[1]))
      .filter((item) => item != null) as number[]
  )
}

function parseChineseNumber(value: string) {
  const trimmed = value.trim()
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed)
  }
  const map: Record<string, number> = {
    一: 1,
    二: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
    十: 10
  }
  if (trimmed === '十') {
    return 10
  }
  if (trimmed.startsWith('十')) {
    return 10 + (map[trimmed.slice(1)] ?? 0)
  }
  if (trimmed.includes('十')) {
    const [left, right] = trimmed.split('十')
    return (map[left] ?? 0) * 10 + (right ? map[right] ?? 0 : 0)
  }
  return map[trimmed]
}

function normalizeLineNos(values: Array<string | number> | undefined) {
  return uniqueText((values ?? []).map((item) => String(item).trim()).filter(Boolean))
}

function filterKnownLineNos(lineNos: string[], allLineNos: string[]) {
  const known = lineNos.filter((lineNo) => !allLineNos.length || allLineNos.includes(lineNo))
  return known.length ? known : lineNos
}

function normalizeAttributeKey(key: string, label?: string, value?: string) {
  const text = `${key} ${label ?? ''} ${value ?? ''}`.toLowerCase()
  if (text.includes('bearing') || text.includes('轴承')) {
    return 'bearingBrand'
  }
  if (text.includes('paint') || text.includes('ral') || text.includes('油漆') || text.includes('颜色')) {
    return 'paintColor'
  }
  if (text.includes('fan') || text.includes('风扇')) {
    return 'fanMaterial'
  }
  if (text.includes('gland') || text.includes('格兰')) {
    return 'glandMaterial'
  }
  if (text.includes('防雨罩') || text.includes('rain')) {
    return 'rainCover'
  }
  if (text.includes('注油') || text.includes('油嘴')) {
    return 'oilNozzle'
  }
  if (text.includes('接线盒')) {
    return 'terminalBoxPosition'
  }
  if (text.includes('接地')) {
    return 'groundingHole'
  }
  if (text.includes('润滑') || text.includes('grease') || text.includes('7008')) {
    return 'grease'
  }
  return key.trim()
}

function normalizeAttributeValue(key: string, value: string) {
  const text = value.trim()
  if (key === 'bearingBrand') {
    if (/SKF/i.test(text)) {
      return 'SKF'
    }
    if (/NSK/i.test(text)) {
      return 'NSK'
    }
  }
  if (key === 'paintColor') {
    const match = text.match(/\bRAL\d{4}\b/i)
    return match?.[0].toUpperCase() ?? text.toUpperCase()
  }
  if (['rainCover', 'oilNozzle', 'groundingHole'].includes(key) && /有|是|包含|带|防雨罩|注油嘴|接地/.test(text)) {
    return '有'
  }
  return text.replace(/\s+/g, '').toUpperCase()
}

function defaultAttributeLabel(key: string) {
  const labels: Record<string, string> = {
    bearingBrand: '轴承品牌',
    paintColor: '油漆颜色',
    fanMaterial: '风扇材质',
    glandMaterial: '格兰材质',
    rainCover: '防雨罩',
    oilNozzle: '注油嘴',
    terminalBoxPosition: '接线盒方向',
    groundingHole: '接地螺栓孔',
    grease: '润滑脂'
  }
  return labels[key] ?? key
}

function defaultAttributeCategory(key: string) {
  const categories: Record<string, string> = {
    bearingBrand: '轴承',
    paintColor: '表面处理',
    fanMaterial: '风扇',
    glandMaterial: '接线附件',
    rainCover: '防护附件',
    oilNozzle: '润滑',
    terminalBoxPosition: '接线盒',
    groundingHole: '接地',
    grease: '润滑'
  }
  return categories[key] ?? '技术要求'
}

function normalizeSourceRole(value: string | undefined): BomContractSourceDocumentRole {
  if (value === 'contract' || value === 'technical_agreement' || value === 'drawing' || value === 'other') {
    return value
  }
  return 'other'
}

function uniqueAttributes(attributes: AttributeDraft[]) {
  const seen = new Set<string>()
  const result: AttributeDraft[] = []
  attributes.forEach((item) => {
    const key = [
      item.lineNo,
      item.key,
      item.normalizedValue ?? item.value,
      item.sourceRole,
      item.sourceDocumentName,
      item.page
    ].join('|')
    if (seen.has(key)) {
      return
    }
    seen.add(key)
    result.push(item)
  })
  return result
}

function uniqueDifferences(differences: BomContractTechnicalDifference[]) {
  const seen = new Set<string>()
  const result: BomContractTechnicalDifference[] = []
  differences.forEach((item) => {
    const key = differenceFingerprint(item)
    if (seen.has(key)) {
      return
    }
    seen.add(key)
    result.push(item)
  })
  return result
}

function mergePreservedDifferences(
  existingDifferences: BomContractTechnicalDifference[],
  nextDifferences: BomContractTechnicalDifference[],
  input: RebuildTechnicalInput
) {
  const nextFingerprints = new Set(nextDifferences.map(differenceFingerprint))
  const replaceLineNos = new Set(normalizeLineNos(input.replaceDifferenceLineNos))
  const preserved = existingDifferences.filter((difference) => {
    if (nextFingerprints.has(differenceFingerprint(difference))) {
      return false
    }
    const lineNo = difference.lineNo == null ? undefined : String(difference.lineNo)
    if (!lineNo) {
      return !input.replaceUnscopedDifferences
    }
    return !replaceLineNos.has(lineNo)
  })
  return uniqueDifferences([...preserved, ...nextDifferences])
}

function buildDifferenceSourceIndex(attributes: Partial<BomContractProductAttribute>[]) {
  const result = new Map<string, BomContractProductTechnicalAttribute[]>()
  attributes.forEach((attribute) => {
    const lineNo = optionalText(attribute.lineNo)
    const key = optionalText(attribute.attributeKey)
    const value = optionalText(attribute.value)
    const sourceRole = normalizeSourceRole(attribute.sourceRole)
    if (!lineNo || !key || !value) {
      return
    }
    const sourceAttribute: BomContractProductTechnicalAttribute = {
      contractId: attribute.contractId,
      contractNo: attribute.contractNo,
      lineNo,
      key,
      label: attribute.label,
      value,
      normalizedValue: attribute.normalizedValue,
      category: attribute.category,
      sourceRole,
      sourceDocumentName: attribute.sourceDocumentName,
      page: attribute.page,
      sourceLocation: attribute.sourceLocation,
      evidenceText: attribute.evidenceText,
      confidence: attribute.confidence,
      appliesToLineNos: attribute.appliesToLineNos
    }
    const indexKey = differenceSourceIndexKey(lineNo, key, sourceRole)
    const list = result.get(indexKey) ?? []
    list.push(sourceAttribute)
    result.set(indexKey, list)
  })
  return result
}

function differenceSourceIndexKey(lineNo: string, attributeKey: string, sourceRole: BomContractSourceDocumentRole) {
  return [lineNo, attributeKey, sourceRole].join('|')
}

function normalizeAgentDifference(
  contract: BomContractDocument,
  difference: BomContractTechnicalDifference,
  sourceIndex: Map<string, BomContractProductTechnicalAttribute[]>
): BomContractTechnicalDifference {
  const lineNo = difference.lineNo == null ? undefined : String(difference.lineNo)
  const attributeKey = difference.attributeKey
  const agreementAttributes =
    difference.agreementAttributes?.length
      ? difference.agreementAttributes
      : sourceAttributesForDifference(sourceIndex, lineNo, attributeKey, ['technical_agreement', 'drawing'])
  const remarkAttribute =
    difference.remarkAttribute ?? sourceAttributesForDifference(sourceIndex, lineNo, attributeKey, ['contract'])[0]
  return {
    ...difference,
    contractId: contract.id,
    contractNo: contract.contractNo,
    lineNo,
    label: difference.label ?? defaultAttributeLabel(difference.attributeKey),
    category: difference.category ?? defaultAttributeCategory(difference.attributeKey),
    severity: difference.severity ?? (difference.differenceType === 'value_conflict' ? 'error' : 'warning'),
    status: difference.status ?? 'pending',
    remarkAttribute,
    agreementAttributes,
    evidence: uniqueText(difference.evidence)
  }
}

function sourceAttributesForDifference(
  sourceIndex: Map<string, BomContractProductTechnicalAttribute[]>,
  lineNo: string | undefined,
  attributeKey: string,
  sourceRoles: BomContractSourceDocumentRole[]
) {
  if (!lineNo || !attributeKey) {
    return []
  }
  return sourceRoles.flatMap((sourceRole) => sourceIndex.get(differenceSourceIndexKey(lineNo, attributeKey, sourceRole)) ?? [])
}

function differenceFingerprint(item: BomContractTechnicalDifference) {
  return [
    item.lineNo,
    item.attributeKey,
    item.differenceType,
    item.remarkValue ?? '',
    item.agreementValue ?? ''
  ].join('|')
}

function attachTechnicalDataToProducts(
  products: BomContractProductLine[],
  attributes: BomContractProductTechnicalAttribute[],
  differences: BomContractTechnicalDifference[]
) {
  return products.map((product, index) => {
    const lineNo = lineNoOf(product, index)
    return {
      ...product,
      technicalAttributes: attributes.filter((item) => item.lineNo === lineNo),
      technicalDifferences: differences.filter((item) => item.lineNo === lineNo)
    }
  })
}

function toTechnicalAttribute(entity: BomContractProductAttribute): BomContractProductTechnicalAttribute {
  return {
    id: entity.id,
    contractId: entity.contractId,
    contractNo: entity.contractNo,
    lineNo: entity.lineNo,
    key: entity.attributeKey ?? '',
    label: entity.label,
    value: entity.value ?? '',
    normalizedValue: entity.normalizedValue,
    category: entity.category,
    sourceRole: entity.sourceRole,
    sourceDocumentName: entity.sourceDocumentName,
    page: entity.page,
    sourceLocation: entity.sourceLocation,
    evidenceText: entity.evidenceText,
    confidence: entity.confidence,
    appliesToLineNos: entity.appliesToLineNos
  }
}

function toTechnicalDifference(entity: BomContractTechnicalDifferenceEntity): BomContractTechnicalDifference {
  return {
    id: entity.id,
    contractId: entity.contractId,
    contractNo: entity.contractNo,
    lineNo: entity.lineNo,
    attributeKey: entity.attributeKey ?? '',
    label: entity.label,
    category: entity.category,
    differenceType: entity.differenceType ?? 'source_uncertain',
    severity: entity.severity ?? 'warning',
    status: entity.status ?? 'pending',
    remarkValue: entity.remarkValue,
    agreementValue: entity.agreementValue,
    remarkAttribute: entity.remarkAttribute,
    agreementAttributes: entity.agreementAttributes,
    evidence: entity.evidence,
    suggestion: entity.suggestion,
    reviewComment: entity.reviewComment,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt
  }
}

function summarizeTechnicalData(
  attributes: BomContractProductTechnicalAttribute[],
  differences: BomContractTechnicalDifference[]
): BomContractTechnicalSummary {
  return {
    attributeCount: attributes.length,
    differenceCount: differences.length,
    pendingDifferenceCount: differences.filter((item) => item.status === 'pending').length
  }
}

function emptySummary(): BomContractTechnicalSummary {
  return {
    attributeCount: 0,
    differenceCount: 0,
    pendingDifferenceCount: 0
  }
}

function groupBy<T extends Record<string, any>>(items: T[], key: keyof T) {
  const result = new Map<string, T[]>()
  items.forEach((item) => {
    const groupKey = item[key]
    if (typeof groupKey !== 'string' || !groupKey) {
      return
    }
    const group = result.get(groupKey) ?? []
    group.push(item)
    result.set(groupKey, group)
  })
  return result
}

function lineNoOf(product: BomContractProductLine, index: number) {
  return String(product.lineNo ?? index + 1)
}

function optionalText(value: string | null | undefined) {
  return value?.trim() || undefined
}

function uniqueText(values: Array<string | undefined> = []) {
  const seen = new Set<string>()
  const result: string[] = []
  values.forEach((value) => {
    const text = optionalText(value)
    if (!text || seen.has(text)) {
      return
    }
    seen.add(text)
    result.push(text)
  })
  return result
}
