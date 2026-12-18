import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { IsNull, Repository } from 'typeorm'
import type {
  MaterialFieldMappingProposal,
  MaterialNormalizedAttribute,
  MaterialNormalizedDraft,
  MaterialScope,
  MaterialSourceKind,
  SourceMaterialEnvelope
} from '../contracts'
import { MaterialCatalogService, normalizeTerm } from '../catalog/material-catalog.service'
import {
  MaterialFieldMappingProposalEntity,
  MaterialOntologyChangeProposal,
  MaterialMappingTemplate,
  SourceFieldEvidence,
  SourceMaterialRecord
} from '../entities'
import { UnitNormalizerService } from '../normalization/unit-normalizer.service'
import { scopeEntity, scopeWhere } from '../master/canonical-material.service'

type MappingRule = {
  targetKind: MaterialFieldMappingProposal['targetKind']
  targetCode: string
  aliases: string[]
}

const BASE_MAPPING_RULES: MappingRule[] = [
  rule('identity', 'material_no', ['material_no', 'material_number', 'material_code', 'materialno', '物料号', '物料编码', '物料代码', 'MATNR', 'part_no', 'part_number', '零件号']),
  rule('identity', 'canonical_name', ['canonical_name', 'material_name', 'material_description', 'description', '物料名称', '物料描述', '品名', '名称', 'MAKTX', 'MAKTG', 'part_name']),
  rule('identity', 'specification', ['specification', 'spec', 'part_specification', '规格', '零件规格']),
  rule('identity', 'base_unit', ['base_unit', 'unit', 'uom', '单位', '基本单位', '计量单位', 'MEINS']),
  rule('identity', 'legacy_no', ['legacy_no', '旧物料号', 'BISMT']),
  rule('identity', 'gtin', ['gtin', 'ean', 'upc', '国际商品条码', '条码']),
  rule('identity', 'manufacturer_part_number', ['manufacturer_part_number', 'mpn', '制造商料号', '厂家料号']),
  rule('identity', 'drawing_number', ['drawing_number', 'drawing_no', '图号', '零件图号']),
  rule('identity', 'brand', ['brand', '品牌', 'manufacturer', '制造商']),
  rule('identity', 'model', ['model', '型号', '规格型号']),
  rule('identity', 'material_kind', ['material_kind', 'material_type', '物料类型', 'MTART']),
  rule('category', 'primary_category', ['primary_category', 'category', 'category_code', '物料分类', '类别代码', '功能分类', 'plm_class']),
  rule('category', 'sap_material_group', ['material_group', '物料组', 'MATKL']),
  rule('price', 'unit_price', ['unit_price', 'price', 'untaxed_unit_price', '单价', '未税单价', '含税单价', '采购价', 'NETPR']),
  rule('price', 'standard_cost', ['standard_cost', '标准成本', 'STPRS']),
  rule('price', 'moving_average', ['moving_average', 'moving_average_price', '移动平均价', 'VERPR']),
  rule('price', 'contract_price', ['contract_price', '合同价', '协议价']),
  rule('price', 'supplier_quote', ['supplier_quote', '供应商报价', '询报价']),
  rule('price', 'currency', ['currency', '币种', 'WAERS']),
  rule('price', 'minimum_quantity', ['minimum_quantity', 'min_qty', 'moq', '起订量', '最小起订量', '最小订购量']),
  rule('price', 'price_base_quantity', ['price_base_quantity', 'price_unit_quantity', '价格单位数量', 'PEINH']),
  rule('price', 'price_unit', ['price_unit', '计价单位', 'KMEIN']),
  rule('price', 'effective_from', ['effective_from', 'valid_from', '有效期从', 'DATAB']),
  rule('price', 'effective_to', ['effective_to', 'valid_to', '有效期至', 'DATBI']),
  rule('price', 'supplier_code', ['supplier_code', 'vendor', '供应商编码', 'LIFNR']),
  rule('price', 'plant_code', ['plant_code', 'plant', '工厂', 'WERKS']),
  rule('price', 'purchasing_organization', ['purchasing_organization', '采购组织', 'EKORG']),
  rule('ignore', 'unmapped', ['reference_file_name', 'drawing_file_name', '图纸文件名', 'external_reference', 'external_ref', '外部引用'])
]

const DRAWING_SNAPSHOT_MAPPING_RULES: MappingRule[] = [
  rule('identity', 'model', ['product_model']),
  rule('attribute', 'power', ['rated_output', 'rated_power']),
  rule('attribute', 'voltage', ['rated_voltage']),
  rule('attribute', 'speed', ['rated_speed']),
  rule('attribute', 'ip_rating', ['protection_grade']),
  rule('ignore', 'unmapped', [
    'drawing_snapshot_id',
    'drawing_batch_id',
    'registry_version',
    'source_document_ids',
    'source_run_ids'
  ])
]

@Injectable()
export class MaterialMappingService {
  constructor(
    @InjectRepository(MaterialMappingTemplate)
    private readonly templateRepository: Repository<MaterialMappingTemplate>,
    @InjectRepository(MaterialFieldMappingProposalEntity)
    private readonly proposalRepository: Repository<MaterialFieldMappingProposalEntity>,
    @InjectRepository(MaterialOntologyChangeProposal)
    private readonly ontologyProposalRepository: Repository<MaterialOntologyChangeProposal>,
    @InjectRepository(SourceFieldEvidence)
    private readonly evidenceRepository: Repository<SourceFieldEvidence>,
    @InjectRepository(SourceMaterialRecord)
    private readonly sourceRecordRepository: Repository<SourceMaterialRecord>,
    private readonly catalogService: MaterialCatalogService,
    private readonly unitNormalizer: UnitNormalizerService
  ) {}

  async propose(
    scope: MaterialScope,
    sourceSystemId: string,
    sourceKind: MaterialSourceKind,
    sourceRecord: SourceMaterialRecord,
    envelope: SourceMaterialEnvelope
  ) {
    const context = await this.catalogService.getPublishedContext(scope)
    const template = await this.templateRepository.findOne({
      where: {
        ...scopeWhere(scope),
        sourceSystemId,
        sourceObject: envelope.sourceObject,
        status: 'published'
      },
      order: { publishedAt: 'DESC', createdAt: 'DESC' }
    })
    const proposals: MaterialFieldMappingProposal[] = []
    for (const [sourceField, value] of Object.entries(envelope.values)) {
      const templateMapping = template?.mappings.find((item) => normalizeTerm(item.sourceField) === normalizeTerm(sourceField))
      if (templateMapping) {
        proposals.push({
          sourceField,
          targetKind: templateMapping.targetKind,
          targetCode: templateMapping.targetCode,
          confidence: 1,
          conversion: { unitCode: templateMapping.unitCode, enumCodeMap: templateMapping.enumCodeMap },
          evidence: ['published_mapping_template'],
          status: 'auto_accepted'
        })
        continue
      }
      const proposal = inferMapping(sourceField, value, context.attributes, sourceKind)
      if (proposal.targetKind === 'attribute') {
        const sourceUnit = scalar(envelope.values[`${sourceField}__unit`])
        if (sourceUnit) proposal.conversion = { ...proposal.conversion, unitCode: sourceUnit }
      }
      proposals.push(proposal)
    }
    const sourceRecordId = requireId(sourceRecord.id, 'source material record')
    await Promise.all([
      this.proposalRepository.save(proposals.map((item) => this.proposalRepository.create({
        ...scopeEntity(scope),
        sourceRecordId,
        ...item,
        revision: 1
      }))),
      this.evidenceRepository.save(proposals.map((item) => this.evidenceRepository.create({
        ...scopeEntity(scope),
        sourceRecordId,
        sourceField: item.sourceField,
        rawValue: envelope.values[item.sourceField],
        targetKind: item.targetKind,
        targetCode: item.targetCode,
        confidence: item.confidence,
        extractionMethod: template ? 'template' : item.evidence.includes('ontology_synonym') ? 'synonym' : 'rule',
        evidence: item.evidence
      })))
    ])
    for (const item of proposals.filter((proposal) => proposal.targetKind === 'ignore' && proposal.evidence.includes('no_mapping_rule'))) {
      const proposedCode = ontologyCode(item.sourceField)
      const existing = await this.ontologyProposalRepository.findOne({
        where: { ...scopeWhere(scope), sourceRecordId, proposalType: 'new_attribute', proposedCode }
      })
      if (!existing) await this.ontologyProposalRepository.save(this.ontologyProposalRepository.create({
        ...scopeEntity(scope),
        sourceRecordId,
        proposalType: 'new_attribute',
        proposedCode,
        payload: {
          sourceField: item.sourceField,
          inferredDataType: inferredDataType(envelope.values[item.sourceField]),
          sample: safeProposalSample(envelope.values[item.sourceField])
        },
        evidence: item.evidence,
        status: 'proposed',
        baseOntologyVersion: context.release.version,
        revision: 1
      }))
    }
    const draft = this.buildDraft(envelope, proposals, context.attributes, sourceSystemId)
    sourceRecord.normalizedDraft = draft
    sourceRecord.mappingConfidence = proposals.length ? Math.min(...proposals.map((item) => item.confidence)) : 0
    sourceRecord.mappingStatus = proposals.every((item) => item.status === 'auto_accepted') ? 'staged' : 'review_required'
    sourceRecord.revision += 1
    await this.sourceRecordRepository.save(sourceRecord)
    return { proposals, draft }
  }

  async getContext(scope: MaterialScope, sourceRecordId: string) {
    const sourceRecord = await this.sourceRecordRepository.findOne({ where: { ...scopeWhere(scope), id: sourceRecordId } })
    if (!sourceRecord) throw new Error('Source material record was not found')
    const proposals = await this.proposalRepository.find({
      where: { ...scopeWhere(scope), sourceRecordId },
      order: { sourceField: 'ASC' }
    })
    const context = await this.catalogService.getPublishedContext(scope)
    return {
      sourceRecord,
      proposals,
      ontologyVersion: context.release.version,
      allowedTargets: {
        categories: context.categories.map((item) => ({ code: item.code, nameZh: item.nameZh, nameEn: item.nameEn, leaf: item.leaf })),
        attributes: context.attributes.map((item) => ({ code: item.code, nameZh: item.nameZh, nameEn: item.nameEn, dataType: item.dataType, unitCode: item.standardUnitCode }))
      }
    }
  }

  async submitJudgement(
    scope: MaterialScope,
    sourceRecordId: string,
    baseRevision: number,
    mappings: Array<{
      sourceField: string
      targetKind: MaterialFieldMappingProposal['targetKind']
      targetCode: string
      confidence: number
      reason: string
    }>
  ) {
    const context = await this.getContext(scope, sourceRecordId)
    if (context.sourceRecord.revision !== baseRevision) throw new Error('Source material record revision is stale')
    const categoryCodes = new Set(context.allowedTargets.categories.map((item) => item.code))
    const attributeCodes = new Set(context.allowedTargets.attributes.map((item) => item.code))
    const proposalByField = new Map(context.proposals.map((item) => [item.sourceField, item]))
    for (const mapping of mappings) {
      if (!Number.isFinite(mapping.confidence) || mapping.confidence < 0 || mapping.confidence > 1) throw new Error('Mapping confidence must be between 0 and 1')
      if (!mapping.reason.trim()) throw new Error('Mapping judgement reason is required')
      validateTarget(mapping.targetKind, mapping.targetCode, categoryCodes, attributeCodes)
      const proposal = proposalByField.get(mapping.sourceField)
      if (!proposal) throw new Error(`Mapping source field is outside the proposed record: ${mapping.sourceField}`)
      proposal.targetKind = mapping.targetKind
      proposal.targetCode = mapping.targetCode
      proposal.confidence = mapping.confidence
      proposal.evidence = [...proposal.evidence, `agent:${mapping.reason.trim().slice(0, 300)}`]
      proposal.status = 'review_required'
      proposal.revision += 1
      await this.proposalRepository.save(proposal)
    }
    context.sourceRecord.revision += 1
    context.sourceRecord.mappingStatus = 'review_required'
    await this.sourceRecordRepository.save(context.sourceRecord)
    return this.getContext(scope, sourceRecordId)
  }

  buildDraft(
    envelope: SourceMaterialEnvelope,
    proposals: MaterialFieldMappingProposal[],
    definitions: Array<{ code: string; dataType: import('../contracts').MaterialAttributeDataType; dimensionCode?: string; standardUnitCode?: string }>,
    sourceSystemId?: string
  ): MaterialNormalizedDraft {
    const accepted = proposals.filter((item) => item.status === 'auto_accepted' || item.status === 'approved')
    const byTarget = new Map(accepted.map((item) => [`${item.targetKind}:${item.targetCode}`, envelope.values[item.sourceField]]))
    const primaryCategory = scalar(byTarget.get('category:primary_category'))
    const sapMaterialGroup = scalar(byTarget.get('category:sap_material_group'))
    const attributes: MaterialNormalizedAttribute[] = []
    for (const proposal of accepted.filter((item) => item.targetKind === 'attribute')) {
      const definition = definitions.find((item) => item.code === proposal.targetCode)
      const raw = envelope.values[proposal.sourceField]
      if (!definition || raw === undefined || Array.isArray(raw)) continue
      try {
        attributes.push({
          attributeCode: definition.code,
          value: this.unitNormalizer.normalizeValue(definition, raw, proposal.conversion?.unitCode),
          originalValue: scalar(raw),
          originalUnit: proposal.conversion?.unitCode,
          sourceField: proposal.sourceField
        })
      } catch {
        // Invalid values remain in immutable source evidence and require governance review.
      }
    }
    const materialNo = scalar(byTarget.get('identity:material_no')) ?? envelope.externalKey
    const specification = scalar(byTarget.get('identity:specification'))
    const legacyNo = scalar(byTarget.get('identity:legacy_no'))
    const gtin = scalar(byTarget.get('identity:gtin'))
    const manufacturerPartNo = scalar(byTarget.get('identity:manufacturer_part_number'))
    const drawingNo = scalar(byTarget.get('identity:drawing_number'))
    const model = scalar(byTarget.get('identity:model'))
    return {
      canonicalName: scalar(byTarget.get('identity:canonical_name')) ?? materialNo,
      materialNo,
      specification,
      materialKind: materialKind(scalar(byTarget.get('identity:material_kind'))),
      primaryCategoryCode: primaryCategory,
      baseUnitCode: scalar(byTarget.get('identity:base_unit')),
      brand: scalar(byTarget.get('identity:brand')),
      model,
      manufacturerPartNo,
      drawingNo,
      identifiers: [
        { type: 'material_no' as const, value: materialNo, sourceSystemId, primary: true },
        ...(legacyNo ? [{ type: 'legacy_no' as const, value: legacyNo, sourceSystemId }] : []),
        ...(gtin ? [{ type: 'gtin' as const, value: gtin, sourceSystemId }] : []),
        ...(manufacturerPartNo ? [{ type: 'manufacturer_part_no' as const, value: manufacturerPartNo, sourceSystemId }] : []),
        ...(drawingNo ? [{ type: 'drawing_no' as const, value: drawingNo, sourceSystemId }] : []),
        ...(model ? [{ type: 'model' as const, value: model, sourceSystemId }] : [])
      ],
      classificationAssignments: sapMaterialGroup ? [{
        scheme: 'sap_material_group',
        code: sapMaterialGroup,
        confidence: 1,
        status: 'proposed'
      }] : [],
      attributes
    }
  }
}

function inferMapping(
  sourceField: string,
  value: SourceMaterialEnvelope['values'][string],
  attributes: Array<{ code: string; nameZh: string; nameEn: string; synonyms: string[] }>,
  sourceKind: MaterialSourceKind
): MaterialFieldMappingProposal {
  const normalized = normalizeTerm(sourceField)
  if (sourceKind === 'drawing_snapshot' && (sourceField.endsWith('__unit') || /^bom_item\[\d+\]\.bom_item$/.test(sourceField))) {
    return proposal(sourceField, 'ignore', 'unmapped', 0.99, 0.2, ['drawing_snapshot_metadata', valueEvidence(value)])
  }
  const scopedRules = sourceKind === 'drawing_snapshot'
    ? [...BASE_MAPPING_RULES, ...DRAWING_SNAPSHOT_MAPPING_RULES]
    : BASE_MAPPING_RULES
  const base = scopedRules.find((item) => item.aliases.some((alias) => normalizeTerm(alias) === normalized))
  if (base) return proposal(sourceField, base.targetKind, base.targetCode, 0.99, 0.2, [`header_exact:${sourceKind}`, valueEvidence(value)])
  if (isEmptySourceValue(value)) return proposal(sourceField, 'ignore', 'unmapped', 0.99, 0.2, ['empty_source_value'])
  const attribute = attributes.find((item) => [item.code, item.nameZh, item.nameEn, ...item.synonyms].some((alias) => normalizeTerm(alias) === normalized))
  if (attribute) return proposal(sourceField, 'attribute', attribute.code, 0.96, 0.3, ['ontology_synonym', valueEvidence(value)])
  return proposal(sourceField, 'ignore', 'unmapped', 0.2, 0.19, ['no_mapping_rule', valueEvidence(value)])
}

function proposal(
  sourceField: string,
  targetKind: MaterialFieldMappingProposal['targetKind'],
  targetCode: string,
  confidence: number,
  alternativeConfidence: number,
  evidence: string[]
): MaterialFieldMappingProposal {
  return {
    sourceField,
    targetKind,
    targetCode,
    confidence,
    alternativeConfidence,
    evidence,
    status: confidence >= 0.95 && confidence - alternativeConfidence >= 0.1 ? 'auto_accepted' : 'review_required'
  }
}

function validateTarget(kind: MaterialFieldMappingProposal['targetKind'], code: string, categoryCodes: Set<string>, attributeCodes: Set<string>) {
  if (kind === 'attribute' && !attributeCodes.has(code)) throw new Error(`Mapping target attribute is not published: ${code}`)
  if (kind === 'category' && !['primary_category', 'sap_material_group'].includes(code) && !categoryCodes.has(code)) {
    throw new Error(`Mapping target category is not published: ${code}`)
  }
  if (kind === 'identity' && !['material_no', 'canonical_name', 'specification', 'base_unit', 'legacy_no', 'gtin', 'manufacturer_part_number', 'drawing_number', 'brand', 'model', 'material_kind'].includes(code)) {
    throw new Error(`Mapping identity target is not allowlisted: ${code}`)
  }
  if (kind === 'price' && ![
    'unit_price', 'standard_cost', 'moving_average', 'contract_price', 'supplier_quote',
    'currency', 'minimum_quantity', 'price_base_quantity', 'price_unit',
    'effective_from', 'effective_to', 'supplier_code', 'plant_code', 'purchasing_organization'
  ].includes(code)) throw new Error(`Mapping price target is not allowlisted: ${code}`)
  if (kind === 'ignore' && code !== 'unmapped') throw new Error('Ignored mapping target must be unmapped')
}

function materialKind(value: string | undefined): MaterialNormalizedDraft['materialKind'] {
  const normalized = value?.trim().toLocaleUpperCase()
  return ({
    FERT: 'finished_good', HALB: 'semi_finished', ROH: 'raw_material', HAWA: 'purchased_part',
    VERP: 'packaging', HIBE: 'consumable', FHMI: 'tooling', ERSA: 'spare_part', DIEN: 'service'
  } as const)[normalized as keyof typeof SAP_MATERIAL_KIND] ?? enterpriseMaterialKind(normalized)
}

const SAP_MATERIAL_KIND = {
  FERT: 'finished_good', HALB: 'semi_finished', ROH: 'raw_material', HAWA: 'purchased_part',
  VERP: 'packaging', HIBE: 'consumable', FHMI: 'tooling', ERSA: 'spare_part', DIEN: 'service'
} as const

function enterpriseMaterialKind(value: string | undefined): MaterialNormalizedDraft['materialKind'] {
  const allowed = new Set(['finished_good', 'semi_finished', 'raw_material', 'purchased_part', 'packaging', 'consumable', 'tooling', 'spare_part', 'service'])
  const normalized = value?.toLocaleLowerCase()
  return normalized && allowed.has(normalized) ? normalized as MaterialNormalizedDraft['materialKind'] : undefined
}

function valueEvidence(value: SourceMaterialEnvelope['values'][string]) {
  if (Array.isArray(value)) return `value_type:list:${value.length}`
  return `value_type:${value === null ? 'null' : typeof value}`
}

function isEmptySourceValue(value: SourceMaterialEnvelope['values'][string]) {
  return value == null || (typeof value === 'string' && !value.trim()) || (Array.isArray(value) && value.length === 0)
}

function scalar(value: SourceMaterialEnvelope['values'][string] | undefined) {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return undefined
}

function rule(targetKind: MappingRule['targetKind'], targetCode: string, aliases: string[]): MappingRule {
  return { targetKind, targetCode, aliases }
}

function requireId(value: string | undefined, label: string) {
  if (!value) throw new Error(`${label} id is unavailable`)
  return value
}

function ontologyCode(value: string) {
  const code = value.trim().replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '').toLocaleLowerCase()
  return code.slice(0, 128) || 'unmapped_attribute'
}

function inferredDataType(value: SourceMaterialEnvelope['values'][string]) {
  if (typeof value === 'number') return 'number'
  if (typeof value === 'boolean') return 'boolean'
  if (Array.isArray(value)) return 'list'
  return 'text'
}

function safeProposalSample(value: SourceMaterialEnvelope['values'][string]) {
  if (typeof value === 'string') return value.slice(0, 200)
  if (Array.isArray(value)) return value.slice(0, 10)
  return value
}
