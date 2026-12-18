import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, ILike, In } from 'typeorm'
import * as XLSX from 'xlsx'
import type { LifecycleScope } from '../../../domain/types'
import {
  MaterialPriceConditionEntity,
  MaterialPriceListEntity,
  TechnicalBomLineEntity
} from '../../../infrastructure/entities'
import { scopedColumns, scopedWhere } from '../../core/scope'
import { normalizeUploadedFileName } from '../source-package/uploaded-file-name'

const PRICE_HEADERS = ['物料号', '物料名称', '规格', '单位', '币种', '未税单价', '最低数量', '供应商编码', '工厂编码', '含税']

export interface MaterialPriceMatch {
  materialNo: string
  conditionId?: string
  unitPrice?: number
  currency: string
  source: 'price_list' | 'unpriced'
}

@Injectable()
export class MaterialPriceService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listPriceLists(scope: LifecycleScope, input: { page?: number; pageSize?: number; search?: string; status?: string } = {}) {
    const page = Math.max(1, input.page ?? 1)
    const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 30))
    const where = input.search?.trim()
      ? scopedWhere<MaterialPriceListEntity>(scope, { name: ILike(`%${escapeLike(input.search.trim())}%`) })
      : scopedWhere<MaterialPriceListEntity>(scope, input.status && input.status !== 'all' ? { status: input.status as MaterialPriceListEntity['status'] } : {})
    const [lists, total] = await this.dataSource.manager.getRepository(MaterialPriceListEntity).findAndCount({
      where, order: { status: 'ASC', updatedAt: 'DESC' }, skip: (page - 1) * pageSize, take: pageSize
    })
    const ids = lists.map((list) => list.id)
    const entries = ids.length ? await this.dataSource.manager.getRepository(MaterialPriceConditionEntity).find({
      where: scopedWhere<MaterialPriceConditionEntity>(scope, { priceListId: In(ids) })
    }) : []
    const counts = new Map<string, number>()
    entries.forEach((entry) => counts.set(entry.priceListId, (counts.get(entry.priceListId) ?? 0) + 1))
    return { items: lists.map((list) => priceListDto(list, counts.get(list.id) ?? 0)), total, page, pageSize }
  }

  async listPriceEntries(scope: LifecycleScope, input: { page?: number; pageSize?: number; priceListId?: string; search?: string; status?: string } = {}) {
    const page = Math.max(1, input.page ?? 1)
    const pageSize = Math.min(200, Math.max(1, input.pageSize ?? 50))
    const base = { ...(input.priceListId ? { priceListId: input.priceListId } : {}), ...(input.status && input.status !== 'all' ? { status: input.status as MaterialPriceConditionEntity['status'] } : {}) }
    const where = input.search?.trim()
      ? [
          scopedWhere<MaterialPriceConditionEntity>(scope, { ...base, materialNo: ILike(`%${escapeLike(input.search.trim())}%`) }),
          scopedWhere<MaterialPriceConditionEntity>(scope, { ...base, description: ILike(`%${escapeLike(input.search.trim())}%`) })
        ]
      : scopedWhere<MaterialPriceConditionEntity>(scope, base)
    const [entries, total] = await this.dataSource.manager.getRepository(MaterialPriceConditionEntity).findAndCount({
      where, order: { updatedAt: 'DESC' }, skip: (page - 1) * pageSize, take: pageSize
    })
    return { items: entries.map(priceEntryDto), total, page, pageSize }
  }

  async createSimulatedPriceList(scope: LifecycleScope, input: { name?: string; currency?: string } = {}) {
    const lines = await this.dataSource.manager.getRepository(TechnicalBomLineEntity).find({
      where: scopedWhere<TechnicalBomLineEntity>(scope, { status: 'active', materialReferenceStatus: 'formal' }),
      order: { materialNo: 'ASC' }
    })
    const materials = [...new Map(lines.filter((line) => line.materialNo).map((line) => [normalizeMaterialNo(line.materialNo!), line])).values()]
    if (!materials.length) throw new Error('当前工作区尚无可用于模拟定价的正式技术 BOM 物料')
    const currency = normalizeCurrency(input.currency ?? 'CNY')
    const repository = this.dataSource.manager.getRepository(MaterialPriceListEntity)
    const list = await repository.save(repository.create({
      ...scopedColumns(scope), name: input.name?.trim() || `模拟物料价格表 ${new Date().toISOString().slice(0, 10)}`,
      currency, sourceType: 'simulated', status: 'active', revision: 1, importedAt: new Date()
    }))
    const entryRepository = this.dataSource.manager.getRepository(MaterialPriceConditionEntity)
    const entries = materials.map((line, index) => entryRepository.create({
      ...scopedColumns(scope), priceListId: list.id, conditionKey: conditionKey(list.id, line.materialNo!, line.unit),
      // Persist the same normalized key that `match` queries with. Technical
      // BOM imports may preserve mixed-case test material numbers (Test/STest),
      // while price matching is intentionally case-insensitive.
      materialNo: normalizeMaterialNo(line.materialNo!), description: line.materialName, specification: displayFeatureSnapshot(line.featureSnapshot),
      unit: line.unit, currency, unitPrice: money(deterministicPrice(line.materialNo!, index), 6), priceBaseQuantity: 1,
      taxIncluded: false, status: 'active', revision: 1
    }))
    await entryRepository.save(entries)
    return { priceList: priceListDto(list, entries.length), createdCount: entries.length }
  }

  createTemplate(locale?: string) {
    const zh = locale?.toLowerCase().replace(/_/g, '-').startsWith('zh') !== false
    const workbook = XLSX.utils.book_new()
    const sheet = XLSX.utils.aoa_to_sheet([
      PRICE_HEADERS,
      ['8JD9531800200', 'D32波弹', 'D32', 'PC', 'CNY', 12.8, 1, 'SUP-001', 'PLANT-01', false]
    ])
    sheet['!cols'] = [24, 28, 36, 12, 12, 16, 16, 20, 18, 12].map((wch) => ({ wch }))
    XLSX.utils.book_append_sheet(workbook, sheet, zh ? '物料价格' : 'Material Prices')
    return { fileName: zh ? '物料价格导入模板.xlsx' : 'material-price-import-template.xlsx', buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer }
  }

  async importWorkbook(scope: LifecycleScope, file: { buffer: Buffer; originalname?: string }, input: { name?: string; currency?: string } = {}) {
    if (!file.buffer.length) throw new Error('物料价格工作簿为空')
    if (file.buffer.length > 20 * 1024 * 1024) throw new Error('物料价格工作簿不能超过 20 MB')
    const workbook = XLSX.read(file.buffer, { type: 'buffer', cellDates: false })
    const sheet = workbook.Sheets[workbook.SheetNames[0]]
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
    const parsed = rows.map((row, index) => parsePriceRow(row, index + 2, input.currency)).filter((row): row is ParsedPriceRow => Boolean(row))
    if (!parsed.length) throw new Error('工作簿没有可导入的物料价格行')
    const currency = normalizeCurrency(input.currency ?? parsed[0].currency)
    const fileName = normalizeUploadedFileName(file.originalname) || '物料价格.xlsx'
    return this.dataSource.transaction(async (manager) => {
      const listRepository = manager.getRepository(MaterialPriceListEntity)
      const list = await listRepository.save(listRepository.create({
        ...scopedColumns(scope), name: input.name?.trim() || stripExtension(fileName), currency, sourceType: 'manual',
        status: 'active', revision: 1, importedFileName: fileName, importedAt: new Date()
      }))
      const repository = manager.getRepository(MaterialPriceConditionEntity)
      const entries = parsed.map((row) => repository.create({
        ...scopedColumns(scope), priceListId: list.id, conditionKey: conditionKey(list.id, row.materialNo, row.unit),
        ...row, unitPrice: money(row.unitPrice, 6), status: 'active', revision: 1
      }))
      await repository.save(entries)
      return { priceList: priceListDto(list, entries.length), importedCount: entries.length }
    })
  }

  async setStatus(scope: LifecycleScope, priceListId: string, status: 'active' | 'inactive') {
    const repository = this.dataSource.manager.getRepository(MaterialPriceListEntity)
    const list = await repository.findOne({ where: scopedWhere<MaterialPriceListEntity>(scope, { id: priceListId }) })
    if (!list) throw new Error('物料价格表不存在')
    list.status = status
    return priceListDto(await repository.save(list), await this.dataSource.manager.getRepository(MaterialPriceConditionEntity).count({ where: scopedWhere<MaterialPriceConditionEntity>(scope, { priceListId }) }))
  }

  async match(scope: LifecycleScope, input: { priceListId?: string; materialNos: string[]; currency: string; quantities?: Record<string, number> }) {
    const currency = normalizeCurrency(input.currency)
    let priceListId = input.priceListId
    if (!priceListId) {
      priceListId = (await this.dataSource.manager.getRepository(MaterialPriceListEntity).findOne({
        where: scopedWhere<MaterialPriceListEntity>(scope, { status: 'active', currency }), order: { updatedAt: 'DESC' }
      }))?.id
    }
    const normalized = [...new Set(input.materialNos.map(normalizeMaterialNo).filter(Boolean))]
    const entries = priceListId && normalized.length ? await this.dataSource.manager.getRepository(MaterialPriceConditionEntity).find({
      where: scopedWhere<MaterialPriceConditionEntity>(scope, { priceListId, status: 'active', materialNo: In(normalized) }),
      order: { minimumQuantity: 'DESC', updatedAt: 'DESC' }
    }) : []
    const now = Date.now()
    return {
      priceListId: priceListId ?? null,
      currency,
      matches: normalized.map((materialNo): MaterialPriceMatch => {
        const quantity = input.quantities?.[materialNo] ?? 0
        const entry = entries.find((candidate) => normalizeMaterialNo(candidate.materialNo) === materialNo
          && candidate.currency === currency
          && (!candidate.minimumQuantity || quantity >= candidate.minimumQuantity)
          && (!candidate.effectiveFrom || candidate.effectiveFrom.getTime() <= now)
          && (!candidate.effectiveTo || candidate.effectiveTo.getTime() >= now))
        return entry ? { materialNo, conditionId: entry.id, unitPrice: Number(entry.unitPrice) / Math.max(1, entry.priceBaseQuantity), currency, source: 'price_list' } : { materialNo, currency, source: 'unpriced' }
      })
    }
  }
}

interface ParsedPriceRow {
  materialNo: string
  description?: string
  specification?: string
  unit: string
  currency: string
  unitPrice: number
  minimumQuantity?: number
  supplierCode?: string
  plantCode?: string
  taxIncluded: boolean
  priceBaseQuantity: number
}

function parsePriceRow(row: Record<string, unknown>, rowNumber: number, defaultCurrency?: string): ParsedPriceRow | undefined {
  // Keep the importer compatible with the original BOM plugin workbook. Its
  // customer-facing template marks required headers with `*` and uses a few
  // older labels, while the new workbench template uses normalized labels.
  const materialNo = text(row['物料号'] ?? row['物料号*'] ?? row['Material No.'] ?? row['materialNo'])
  if (!materialNo) return undefined
  const unitPrice = numberValue(row['未税单价'] ?? row['未税单价*'] ?? row['Unit Price'] ?? row['unitPrice'])
  if (unitPrice === undefined || unitPrice < 0) throw new Error(`第 ${rowNumber} 行未税单价必须是非负数`)
  const minimumQuantity = numberValue(row['最低数量'] ?? row['最小起订量'] ?? row['Minimum Quantity'] ?? row['minimumQuantity'])
  return {
    materialNo: normalizeMaterialNo(materialNo), description: text(row['物料名称'] ?? row['物料描述'] ?? row['物料描述*'] ?? row['Description']),
    specification: text(row['规格'] ?? row['Specification']), unit: text(row['单位'] ?? row['单位*'] ?? row['Unit']) || 'EA',
    currency: normalizeCurrency(text(row['币种'] ?? row['Currency']) || defaultCurrency || 'CNY'), unitPrice,
    minimumQuantity, supplierCode: text(row['供应商编码'] ?? row['Supplier']), plantCode: text(row['工厂编码'] ?? row['Plant']),
    taxIncluded: booleanValue(row['含税'] ?? row['Tax Included']), priceBaseQuantity: 1
  }
}

function priceListDto(list: MaterialPriceListEntity, entryCount: number) { return { id: list.id, name: list.name, currency: list.currency, sourceType: list.sourceType, externalSystem: list.externalSystem ?? null, status: list.status, revision: list.revision, importedFileName: list.importedFileName ?? null, importedAt: list.importedAt?.toISOString() ?? null, syncedAt: list.syncedAt?.toISOString() ?? null, entryCount, updatedAt: list.updatedAt?.toISOString() ?? null } }
function priceEntryDto(entry: MaterialPriceConditionEntity) { return { id: entry.id, priceListId: entry.priceListId, materialNo: entry.materialNo, description: entry.description ?? null, specification: entry.specification ?? null, unit: entry.unit, currency: entry.currency, unitPrice: Number(entry.unitPrice), minimumQuantity: entry.minimumQuantity ?? null, supplierCode: entry.supplierCode ?? null, plantCode: entry.plantCode ?? null, taxIncluded: entry.taxIncluded, status: entry.status, effectiveFrom: entry.effectiveFrom?.toISOString() ?? null, effectiveTo: entry.effectiveTo?.toISOString() ?? null, updatedAt: entry.updatedAt?.toISOString() ?? null } }
function conditionKey(listId: string, materialNo: string, unit: string) { return createHash('sha256').update(`${listId}:${normalizeMaterialNo(materialNo)}:${unit.trim().toUpperCase()}`).digest('hex') }
function deterministicPrice(materialNo: string, index: number) { const hash = createHash('sha256').update(materialNo).digest(); return Math.round((5 + ((hash.readUInt32BE(0) + index * 97) % 250_000) / 100) * 100) / 100 }
function displayFeatureSnapshot(value?: object) { return value ? JSON.stringify(value).slice(0, 2_000) : undefined }
function normalizeMaterialNo(value: string) { return value.trim().toUpperCase() }
function normalizeCurrency(value: string) { const currency = value.trim().toUpperCase(); if (!/^[A-Z]{3}$/.test(currency)) throw new Error('币种必须是 ISO 4217 三位字母代码'); return currency }
function stripExtension(value: string) { return value.replace(/\.[^.]+$/, '') }
function escapeLike(value: string) { return value.replace(/[%_]/g, (match) => `\\${match}`) }
function text(value: unknown) { return typeof value === 'string' && value.trim() ? value.trim() : typeof value === 'number' ? String(value) : undefined }
function numberValue(value: unknown) { if (typeof value === 'number' && Number.isFinite(value)) return value; const parsed = typeof value === 'string' ? Number(value.replace(/,/g, '').trim()) : NaN; return Number.isFinite(parsed) ? parsed : undefined }
function booleanValue(value: unknown) { return value === true || ['true', '是', 'yes', '1'].includes(String(value).trim().toLowerCase()) }
function money(value: number, scale = 4) { return value.toFixed(scale) }
