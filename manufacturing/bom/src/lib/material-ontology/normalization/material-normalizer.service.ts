import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import type { MaterialNormalizedAttribute, MaterialNormalizedDraft, MaterialScope } from '../contracts'
import { MaterialCatalogService, normalizeTerm } from '../catalog/material-catalog.service'
import { UnitNormalizerService } from './unit-normalizer.service'

export type MaterialNormalizationResult = {
  draft: MaterialNormalizedDraft
  fingerprint: string
  ontologyVersion: string
  warnings: string[]
}

@Injectable()
export class MaterialNormalizerService {
  constructor(
    private readonly catalogService: MaterialCatalogService,
    private readonly unitNormalizer: UnitNormalizerService
  ) {}

  async normalize(scope: MaterialScope, input: MaterialNormalizedDraft): Promise<MaterialNormalizationResult> {
    const context = await this.catalogService.getPublishedContext(scope)
    const warnings: string[] = []
    const canonicalName = cleanText(input.canonicalName)
    if (!canonicalName) throw new Error('Canonical material name is required')
    const category = resolveCategory(input.primaryCategoryCode, canonicalName, context.categories, context.synonyms)
    if (!category) warnings.push('primary_category_unresolved')
    else if (!category.leaf) warnings.push('primary_category_is_not_leaf')
    const definitionByCode = new Map(context.attributes.map((item) => [item.code, item]))
    const attributes: MaterialNormalizedAttribute[] = []
    const seen = new Set<string>()
    const model = optionalText(input.model) ?? inferModel(canonicalName, input.specification)
    for (const attribute of input.attributes ?? []) {
      const targetCode = resolveAttributeCode(attribute.attributeCode, context.attributes, context.synonyms)
      const definition = targetCode ? definitionByCode.get(targetCode) : undefined
      if (!definition) {
        warnings.push(`unknown_attribute:${attribute.attributeCode}`)
        continue
      }
      if (seen.has(definition.code)) throw new Error(`Duplicate normalized attribute ${definition.code}`)
      seen.add(definition.code)
      const rawValue = isAlreadyNormalized(attribute.value) ? rawFromNormalized(attribute.value) : attribute.value
      const ontologyValue = definition.dataType === 'enum'
        ? resolveEnumValue(definition, rawValue, context.codeValues, context.synonyms)
        : rawValue
      const normalizedValue = this.unitNormalizer.normalizeValue(
        definition,
        ontologyValue,
        isAlreadyNormalized(attribute.value) ? unitFromNormalized(attribute.value) ?? attribute.originalUnit : attribute.originalUnit
      )
      attributes.push({
        ...attribute,
        attributeCode: definition.code,
        value: normalizedValue,
        originalUnit: attribute.originalUnit,
        evidenceIds: uniqueSorted(attribute.evidenceIds ?? [])
      })
    }
    const modelDefinition = definitionByCode.get('model')
    if (model && modelDefinition && !seen.has('model')) {
      attributes.push({
        attributeCode: 'model',
        value: { kind: 'text', value: model },
        originalValue: model,
        sourceField: input.model ? 'model' : 'canonical_name'
      })
    }
    const baseUnitCode = this.unitNormalizer.normalizeUnitCode(input.baseUnitCode)
    const draft: MaterialNormalizedDraft = {
      materialKind: input.materialKind ?? inferMaterialKind(category?.code),
      primaryCategoryCode: category?.code,
      canonicalName,
      aliases: uniqueSorted([...(input.aliases ?? []), ...inferAliases(canonicalName)].map(cleanText).filter(Boolean)),
      materialNo: optionalText(input.materialNo),
      specification: optionalText(input.specification),
      brand: optionalText(input.brand),
      model,
      manufacturerPartNo: optionalText(input.manufacturerPartNo),
      drawingNo: optionalText(input.drawingNo),
      identifiers: uniqueIdentifiers(input.identifiers ?? []),
      baseUnitCode,
      functionUseContext: optionalText(input.functionUseContext),
      manufacturingProcess: uniqueSorted((input.manufacturingProcess ?? []).map(cleanText).filter(Boolean)),
      classificationAssignments: [...(input.classificationAssignments ?? [])]
        .filter((item) => item.code.trim())
        .sort((left, right) => `${left.scheme}:${left.version ?? ''}:${left.code}`.localeCompare(`${right.scheme}:${right.version ?? ''}:${right.code}`)),
      attributes: attributes.sort((left, right) => left.attributeCode.localeCompare(right.attributeCode))
    }
    return {
      draft,
      fingerprint: createHash('sha256').update(stableStringify(draft)).digest('hex'),
      ontologyVersion: context.release.version,
      warnings
    }
  }
}

function resolveCategory(
  requested: string | undefined,
  name: string,
  categories: Array<{ code: string; nameZh: string; nameEn: string; synonyms: string[]; leaf: boolean }>,
  synonyms: Array<{ kind: string; normalizedTerm: string; targetCode: string; priority: number }>
) {
  const normalizedRequested = requested ? normalizeTerm(requested) : undefined
  const direct = normalizedRequested
    ? categories.find((item) => [item.code, item.nameZh, item.nameEn, ...item.synonyms].some((value) => normalizeTerm(value) === normalizedRequested))
    : undefined
  if (direct) return direct
  // Broad synonyms such as “组件” must not shadow a more specific
  // deterministic classifier such as “控制板组件”. An explicit source
  // category still wins through the exact branch above.
  const keywordCode = inferCategoryCode(name)
  const keywordMatch = categories.find((item) => item.code === keywordCode)
  if (keywordMatch) return keywordMatch
  const synonymTargets = synonyms
    .filter((item) => item.kind === 'category' && (normalizedRequested ? item.normalizedTerm === normalizedRequested : normalizeTerm(name).includes(item.normalizedTerm)))
    .sort((left, right) => right.priority - left.priority)
  if (synonymTargets.length && synonymTargets[0]?.targetCode !== synonymTargets[1]?.targetCode) {
    const match = categories.find((item) => item.code === synonymTargets[0]?.targetCode)
    if (match) return match
  }
  const normalizedName = normalizeTerm(name)
  const inferred = categories
    .filter((item) => item.leaf)
    .flatMap((item) => [item.nameZh, item.nameEn, ...item.synonyms]
      .map((term) => normalizeTerm(term))
      .filter((term) => term && normalizedName.includes(term))
      .map((term) => ({ item, specificity: term.length })))
    .sort((left, right) => right.specificity - left.specificity)
  if (inferred[0] && (!inferred[1] || inferred[0].specificity > inferred[1].specificity || inferred[0].item.code === inferred[1].item.code)) {
    return inferred[0].item
  }
  return categories.find((item) => item.code === 'ASSEMBLY.SUBASSEMBLY')
}

function inferCategoryCode(name: string) {
  const rules: Array<[RegExp, string]> = [
    [/轴承油脂|防锈油|防锈脂|润滑油|润滑脂/, 'CHEMICAL.LUBRICANT'],
    [/胶水|胶黏剂|粘合剂/, 'CHEMICAL.ADHESIVE'],
    [/油漆|涂料|防护漆/, 'CHEMICAL.COATING'],
    [/循环包装箱|包装箱|纸箱|托盘|包装袋|塑料袋|防锈袋|箱标|铭牌底纸/, 'PACKAGING_CONSUMABLE.PACKAGING'],
    [/控制板组件|控制板|控制器|电控板/, 'ELECTRICAL_ELECTRONIC.CONTROL_BOARD'],
    [/(?:^|[^a-z])pcb(?:$|[^a-z])|印制电路板|线路板/i, 'ELECTRICAL_ELECTRONIC.PCB'],
    [/深沟球轴承|滚珠轴承|滚针轴承|轴承/, 'MECHANICAL_COMPONENT.BEARING'],
    [/开口挡圈|挡圈|卡簧/, 'MECHANICAL_COMPONENT.RETAINING_RING'],
    [/波形弹簧|弹簧|波弹/, 'MECHANICAL_COMPONENT.SPRING'],
    [/密封圈|油封|O形圈|防水橡胶圈|防水帽/i, 'MECHANICAL_COMPONENT.SEAL'],
    [/接线端子|端子|接插件|连接器|插头/, 'ELECTRICAL_ELECTRONIC.CONNECTOR'],
    [/引出线|连接线|线束|电缆|导线|线缆/, 'ELECTRICAL_ELECTRONIC.CABLE'],
    [/传感器|检测器|变送器/, 'ELECTRICAL_ELECTRONIC.SENSOR'],
    [/绝缘膜|槽绝缘|绝缘纸|绝缘材料/, 'POLYMER_ELASTOMER.INSULATION'],
    [/漆包铜圆线|铜圆线|铜线|铜排|铜棒/, 'RAW_METAL.COPPER'],
    [/铝圆线|铝线|铝材|铝板|铝棒/, 'RAW_METAL.ALUMINUM'],
    [/磁钢|磁瓦|硅钢片/, 'RAW_METAL.MAGNETIC_MATERIAL'],
    [/钢板|钢棒|钢带|钢材/, 'RAW_METAL.STEEL'],
    [/塑料|PBT|PVC|树脂|模塑料/i, 'POLYMER_ELASTOMER.PLASTIC'],
    [/橡胶|弹性体|硅胶/, 'POLYMER_ELASTOMER.RUBBER'],
    [/注塑|包塑/, 'FABRICATED_PART.INJECTION_MOLDED_PART'],
    [/冲压|钣金/, 'FABRICATED_PART.STAMPED_PART'],
    [/铸件|铸造/, 'FABRICATED_PART.CAST_PART'],
    [/锻件|锻造/, 'FABRICATED_PART.FORGED_PART'],
    [/机加工|车削|铣削/, 'FABRICATED_PART.MACHINED_PART'],
    [/胶带|打包带|干燥剂|焊锡|辅助材料|辅料/, 'PACKAGING_CONSUMABLE.CONSUMABLE'],
    [/模具|夹具|刀具|工装/, 'TOOLING_MRO.TOOLING']
  ]
  return rules.find(([pattern]) => pattern.test(name))?.[1]
}

function inferModel(name: string, specification?: string) {
  const explicitSpecification = optionalText(specification)
  if (explicitSpecification) return explicitSpecification
  const segments = name.split(/[_＿]/).map((item) => item.trim()).filter(Boolean)
  const segment = segments.slice(1).find((item) => /[A-Za-z]/.test(item) && /\d/.test(item))
    ?? segments.slice(1).find((item) => /^\d{3,}[A-Za-z0-9+.-]*$/.test(item))
  if (segment) return segment.replace(/[（(].*$/, '').trim()
  return name.match(/(?:[A-Za-z]{2,}[A-Za-z0-9.-]*\d[A-Za-z0-9.-]*|\d{3,}[A-Za-z][A-Za-z0-9.-]*)/)?.[0]
}

function inferAliases(name: string) {
  const base = name.split(/[_＿]/)[0]?.trim()
  return base && base !== name && base.length >= 2 ? [base] : []
}

function inferMaterialKind(categoryCode: string | undefined): MaterialNormalizedDraft['materialKind'] {
  if (!categoryCode) return undefined
  if (categoryCode.startsWith('RAW_') || categoryCode.startsWith('POLYMER_') || categoryCode.startsWith('CHEMICAL.')) return 'raw_material'
  if (categoryCode === 'PACKAGING_CONSUMABLE.PACKAGING') return 'packaging'
  if (categoryCode === 'PACKAGING_CONSUMABLE.CONSUMABLE') return 'consumable'
  if (categoryCode === 'TOOLING_MRO.TOOLING') return 'tooling'
  if (categoryCode === 'TOOLING_MRO.SPARE_PART') return 'spare_part'
  if (categoryCode.startsWith('ASSEMBLY.')) return 'semi_finished'
  return 'purchased_part'
}

function resolveAttributeCode(
  requested: string,
  definitions: Array<{ code: string; nameZh: string; nameEn: string; synonyms: string[] }>,
  synonyms: Array<{ kind: string; normalizedTerm: string; targetCode: string; priority: number }>
) {
  const normalized = normalizeTerm(requested)
  const direct = definitions.find((item) => [item.code, item.nameZh, item.nameEn, ...item.synonyms].some((value) => normalizeTerm(value) === normalized))
  if (direct) return direct.code
  const matches = synonyms
    .filter((item) => item.kind === 'attribute' && item.normalizedTerm === normalized)
    .sort((left, right) => right.priority - left.priority)
  return matches[0]?.targetCode === matches[1]?.targetCode || !matches[1] ? matches[0]?.targetCode : undefined
}

function resolveEnumValue(
  definition: { code: string; codeSetId?: string },
  rawValue: unknown,
  values: Array<{ codeSetId: string; code: string; labelZh: string; labelEn: string }>,
  synonyms: Array<{ kind: string; normalizedTerm: string; targetCode: string; attributeScope?: string; priority: number }>
) {
  const raw = typeof rawValue === 'string' ? rawValue.trim() : String(rawValue ?? '').trim()
  if (!raw) return rawValue
  const normalized = normalizeTerm(raw)
  const direct = values.find((item) => item.codeSetId === definition.codeSetId && [item.code, item.labelZh, item.labelEn]
    .some((value) => normalizeTerm(value) === normalized))
  if (direct) return direct.code
  const matches = synonyms
    .filter((item) => item.kind === 'enum_value' && item.attributeScope === definition.code && item.normalizedTerm === normalized)
    .sort((left, right) => right.priority - left.priority)
  return matches[0]?.targetCode === matches[1]?.targetCode || !matches[1] ? matches[0]?.targetCode ?? raw : raw
}

function isAlreadyNormalized(value: unknown): value is MaterialNormalizedAttribute['value'] {
  return typeof value === 'object' && value !== null && 'kind' in value
}

function rawFromNormalized(value: MaterialNormalizedAttribute['value']): unknown {
  switch (value.kind) {
    case 'text': return value.value
    case 'number': return value.value
    case 'boolean': return value.value
    case 'enum': return value.code
    case 'range': return { min: value.min, max: value.max, unitCode: value.unitCode }
    case 'tolerance': return value
    case 'list': return value.items.map(rawFromNormalized)
  }
}

function unitFromNormalized(value: MaterialNormalizedAttribute['value']) {
  return value.kind === 'number' || value.kind === 'range' || value.kind === 'tolerance' ? value.unitCode : undefined
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    const item = value as Record<string, unknown>
    return `{${Object.keys(item).filter((key) => item[key] !== undefined).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(item[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function cleanText(value: string) {
  return value.trim().replace(/\s+/g, ' ')
}

function optionalText(value: string | undefined) {
  const result = value?.trim()
  return result || undefined
}

function uniqueSorted(values: string[]) {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right))
}

function uniqueIdentifiers(values: NonNullable<MaterialNormalizedDraft['identifiers']>) {
  const byKey = new Map(values.flatMap((item) => {
    const value = item.value.trim()
    return value ? [[`${item.type}:${item.sourceSystemId ?? ''}:${normalizeTerm(value)}`, { ...item, value }] as const] : []
  }))
  return [...byKey.values()].sort((left, right) => `${left.type}:${left.sourceSystemId ?? ''}:${left.value}`.localeCompare(`${right.type}:${right.sourceSystemId ?? ''}:${right.value}`))
}

export { stableStringify }
