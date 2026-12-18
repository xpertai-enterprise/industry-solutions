import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import {
  MaterialPriceCondition,
  MaterialPriceList
} from './material-pricing.entities'
import type { MaterialPriceType, MaterialScope } from '../material-ontology/contracts'
import {
  MaterialFieldMappingProposalEntity,
  MaterialSourceSystem,
  SourceMaterialRecord
} from '../material-ontology/entities'
import { scopeEntity, scopeWhere } from '../material-ontology/master/canonical-material.service'

const PRICE_TARGET_TYPES: Record<string, MaterialPriceType> = {
  standard_cost: 'standard_cost',
  moving_average: 'moving_average',
  contract_price: 'contract_price',
  supplier_quote: 'supplier_quote'
}

@Injectable()
export class MaterialPriceImportService {
  constructor(
    @InjectRepository(MaterialPriceList)
    private readonly priceListRepository: Repository<MaterialPriceList>,
    @InjectRepository(MaterialPriceCondition)
    private readonly priceRepository: Repository<MaterialPriceCondition>,
    @InjectRepository(MaterialSourceSystem)
    private readonly sourceSystemRepository: Repository<MaterialSourceSystem>
  ) {}

  async importApprovedSourcePrice(
    scope: MaterialScope,
    record: SourceMaterialRecord,
    proposals: MaterialFieldMappingProposalEntity[]
  ) {
    if (!record.materialMasterId) throw new Error('Source price import requires an approved Canonical Material mapping')
    const approved = proposals.filter((item) => item.targetKind === 'price' && ['auto_accepted', 'approved'].includes(item.status))
    const amountProposal = approved.find((item) => item.targetCode in PRICE_TARGET_TYPES)
      ?? approved.find((item) => item.targetCode === 'unit_price')
    if (!amountProposal) return null
    const unitPrice = numberValue(record.rawRecord[amountProposal.sourceField])
    if (unitPrice === undefined || unitPrice < 0) throw new Error('Approved source price is not a non-negative number')
    const source = await this.sourceSystemRepository.findOne({
      where: { ...scopeWhere(scope), id: record.sourceSystemId, status: 'active' }
    })
    if (!source) throw new Error('Material source system was not found for price import')
    const get = (targetCode: string) => {
      const proposal = approved.find((item) => item.targetCode === targetCode)
      return proposal ? record.rawRecord[proposal.sourceField] : undefined
    }
    const currency = (textValue(get('currency')) ?? 'CNY').toLocaleUpperCase()
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error('Approved source price currency must be an ISO 4217 alpha-3 code')
    const priceType = PRICE_TARGET_TYPES[amountProposal.targetCode]
      ?? (source.kind === 'excel' ? 'manual_price_list' : 'purchase_info')
    const priceList = await this.findOrCreatePriceList(scope, source, currency)
    const materialNo = record.normalizedDraft?.materialNo ?? record.externalKey
    const minimumQuantity = numberValue(get('minimum_quantity'))
    const effectiveFrom = dateValue(get('effective_from'))
    const effectiveTo = dateValue(get('effective_to'))
    const conditionKey = hash([
      source.id,
      materialNo,
      priceType,
      currency,
      minimumQuantity ?? '',
      effectiveFrom?.toISOString() ?? '',
      textValue(get('supplier_code')) ?? '',
      textValue(get('plant_code')) ?? '',
      textValue(get('purchasing_organization')) ?? ''
    ])
    const existing = await this.priceRepository.findOne({
      where: { ...scopeWhere(scope), priceListId: requireId(priceList.id, 'price list'), conditionKey }
    })
    const entry = existing ?? this.priceRepository.create({
      ...scopeEntity(scope),
      priceListId: requireId(priceList.id, 'price list'),
      conditionKey,
      materialNo
    })
    Object.assign(entry, {
      materialMasterId: record.materialMasterId,
      sourceMaterialRecordId: record.id,
      mappingStatus: 'mapped',
      description: record.normalizedDraft?.canonicalName,
      categoryCode: record.normalizedDraft?.primaryCategoryCode,
      unit: textValue(record.normalizedDraft?.baseUnitCode) ?? textValue(get('price_unit')) ?? 'PC',
      currency,
      unitPrice,
      priceType,
      priceBaseQuantity: positiveOrDefault(numberValue(get('price_base_quantity')), 1),
      priceUnit: textValue(get('price_unit')) ?? record.normalizedDraft?.baseUnitCode ?? 'PC',
      minimumQuantity,
      supplierCode: textValue(get('supplier_code')),
      plantCode: textValue(get('plant_code')),
      purchasingOrganizationCode: textValue(get('purchasing_organization')),
      effectiveFrom,
      effectiveTo,
      status: 'active',
      revision: (existing?.revision ?? 0) + 1
    } satisfies Partial<MaterialPriceCondition>)
    return this.priceRepository.save(entry)
  }

  private async findOrCreatePriceList(scope: MaterialScope, source: MaterialSourceSystem, currency: string) {
    const externalSystem = `${source.code}:${source.id}`
    const existing = await this.priceListRepository.findOne({
      where: { ...scopeWhere(scope), externalSystem, currency, status: 'active' },
      order: { updatedAt: 'DESC' }
    })
    return existing ?? this.priceListRepository.save(this.priceListRepository.create({
      ...scopeEntity(scope),
      name: `${source.name} · ${currency}`,
      currency,
      sourceType: 'external',
      externalSystem,
      status: 'active',
      revision: 1,
      importedAt: new Date(),
      syncedAt: new Date()
    }))
  }
}

function textValue(value: unknown) {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return undefined
}

function numberValue(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number(value.replace(/,/g, '').trim())
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

function dateValue(value: unknown) {
  const text = textValue(value)
  if (!text) return undefined
  const compact = text.match(/^(\d{4})(\d{2})(\d{2})$/)
  const date = compact
    ? new Date(`${compact[1]}-${compact[2]}-${compact[3]}T00:00:00.000Z`)
    : new Date(text)
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid approved source price date: ${text}`)
  return date
}

function positiveOrDefault(value: number | undefined, fallback: number) {
  return value !== undefined && value > 0 ? value : fallback
}

function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function requireId(value: string | undefined, label: string) {
  if (!value) throw new Error(`${label} id is unavailable`)
  return value
}
