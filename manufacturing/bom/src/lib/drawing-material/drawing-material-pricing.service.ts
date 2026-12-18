import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Workbook } from 'exceljs'
import { In, IsNull, Repository, type FindOperator, type ObjectLiteral } from 'typeorm'
import * as XLSX from 'xlsx'
import {
  DrawingExtractionRun,
  DrawingMaterialCharacteristic,
  DrawingSourceDocument
} from './drawing-material.entities'
import {
  MaterialPriceCondition as DrawingMaterialPriceEntry,
  MaterialPriceList as DrawingMaterialPriceList
} from '../material-pricing/material-pricing.entities'
import type {
  DrawingMaterialPriceCharacteristicV1,
  DrawingMaterialPriceEntryDto,
  DrawingMaterialPriceListDto,
  DrawingNormalizedValue,
  DrawingScope
} from './drawing-material.types'
import { normalizeBomUploadFileName, repairBomFileNameEncoding } from '../bom-file-name'
import { normalizeDrawingMaterialLocale } from './drawing-material-i18n'
import { CanonicalMaterialService } from '../material-ontology/master/canonical-material.service'
import { MaterialPriceOntologyService } from '../material-pricing/material-price-ontology.service'
import { MaterialOntologyProjectionQueueService } from '../material-ontology/projection/material-ontology-projection-queue.service'

const TERMINAL_STATUSES = ['validated', 'needs_review'] as const
const DEFAULT_CURRENCY = 'CNY'
const DEFAULT_UNIT = 'PC'
const MATERIAL_NUMBER_CODES = new Set(['material_no', 'material_number', 'material_code', 'part_no', 'drawing_no'])

type PriceImportRow = {
  materialNo: string
  description?: string
  specification?: string
  categoryCode?: string
  unit: string
  currency: string
  unitPrice: number
  minimumQuantity?: number
  defaultQuantity?: number
  referenceDocumentId?: string
  referenceFileName?: string
  externalReference?: string
}

type PriceMaterialProfile = {
  materialNo: string
  syntheticMaterialNo?: boolean
  categoryCode?: string
  registryVersion?: string
  sourceDocumentIds: string[]
  sourceRunIds: string[]
  characteristics: DrawingMaterialPriceCharacteristicV1[]
  description: string
  specification?: string
  quantity?: number
  unit?: string
}

@Injectable()
export class DrawingMaterialPricingService {
  constructor(
    @InjectRepository(DrawingMaterialPriceList)
    private readonly priceListRepository: Repository<DrawingMaterialPriceList>,
    @InjectRepository(DrawingMaterialPriceEntry)
    private readonly priceEntryRepository: Repository<DrawingMaterialPriceEntry>,
    @InjectRepository(DrawingSourceDocument)
    private readonly documentRepository: Repository<DrawingSourceDocument>,
    @InjectRepository(DrawingExtractionRun)
    private readonly runRepository: Repository<DrawingExtractionRun>,
    @InjectRepository(DrawingMaterialCharacteristic)
    private readonly characteristicRepository: Repository<DrawingMaterialCharacteristic>,
    private readonly canonicalMaterialService: CanonicalMaterialService,
    private readonly materialPriceOntologyService: MaterialPriceOntologyService,
    private readonly materialOntologyProjectionQueue: MaterialOntologyProjectionQueueService
  ) {}

  async listPriceLists(
    scope: DrawingScope,
    input: { page?: number; pageSize?: number; search?: string; status?: string } = {}
  ): Promise<{ items: DrawingMaterialPriceListDto[]; total: number; page: number; pageSize: number }> {
    const page = Math.max(1, input.page ?? 1)
    const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 25))
    const qb = this.priceListRepository.createQueryBuilder('list')
    applyScope(qb, scope, 'list')
    if (input.search?.trim()) qb.andWhere('list.name ILIKE :search', { search: `%${input.search.trim()}%` })
    if (input.status) qb.andWhere('list.status = :status', { status: input.status })
    const [lists, total] = await qb.orderBy('list.updatedAt', 'DESC').skip((page - 1) * pageSize).take(pageSize).getManyAndCount()
    const ids = lists.map((item) => item.id).filter((id): id is string => Boolean(id))
    const entries = ids.length
      ? await findEntities<DrawingMaterialPriceEntry>(this.priceEntryRepository, {
          where: { ...scopeWhere(scope), priceListId: In(ids) }
        })
      : []
    const counts = new Map<string, number>()
    entries.forEach((item) => counts.set(item.priceListId, (counts.get(item.priceListId) ?? 0) + 1))
    return {
      items: lists.map((item) => toPriceListDto(item, counts.get(requireId(item.id, 'price list')) ?? 0)),
      total,
      page,
      pageSize
    }
  }

  async listPriceEntries(
    scope: DrawingScope,
    input: { page?: number; pageSize?: number; search?: string; priceListId?: string; status?: string } = {}
  ): Promise<{ items: DrawingMaterialPriceEntryDto[]; total: number; page: number; pageSize: number }> {
    const page = Math.max(1, input.page ?? 1)
    const pageSize = Math.min(200, Math.max(1, input.pageSize ?? 50))
    const qb = this.priceEntryRepository.createQueryBuilder('entry')
    applyScope(qb, scope, 'entry')
    if (input.priceListId) qb.andWhere('entry.priceListId = :priceListId', { priceListId: input.priceListId })
    if (input.status) qb.andWhere('entry.status = :status', { status: input.status })
    if (input.search?.trim()) {
      qb.andWhere('(entry.materialNo ILIKE :search OR entry.description ILIKE :search OR entry.specification ILIKE :search)', {
        search: `%${input.search.trim()}%`
      })
    }
    const [entries, total] = await qb
      .orderBy('entry.updatedAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount()
    const listIds = uniqueStrings(entries.map((item) => item.priceListId))
    const documentIds = uniqueStrings(entries.map((item) => item.referenceDocumentId))
    const [lists, documents] = await Promise.all([
      listIds.length ? this.priceListRepository.find({ where: { ...scopeWhere(scope), id: In(listIds) } }) : [],
      documentIds.length ? this.documentRepository.find({ where: { ...scopeWhere(scope), id: In(documentIds) } }) : []
    ])
    const listById = new Map(lists.map((item) => [item.id, item]))
    const documentById = new Map(documents.map((item) => [item.id, item]))
    return {
      items: entries.map((entry) => toPriceEntryDto(
        entry,
        listById.get(entry.priceListId),
        entry.referenceDocumentId ? documentById.get(entry.referenceDocumentId) : undefined
      )),
      total,
      page,
      pageSize
    }
  }

  async importPriceWorkbook(
    scope: DrawingScope,
    file: { buffer: Buffer; originalname?: string },
    input: { name?: string; currency?: string; externalSystem?: string } = {}
  ): Promise<{
    priceList: DrawingMaterialPriceListDto
    importedCount: number
    canonicalCreatedCount: number
    canonicalMappedCount: number
    pendingMappingCount: number
  }> {
    const fileName = normalizeBomUploadFileName(file.originalname, 'material-prices.xlsx')
    const requestedName = input.name?.trim()
    const rows = parseMaterialPriceWorkbook(file.buffer, input.currency ?? DEFAULT_CURRENCY)
    const uniqueRows = [...new Map(rows.map((row) => [normalizeMaterialNo(row.materialNo), row])).values()]
    const documents = await this.resolveImportDocuments(scope, uniqueRows)
    const profiles = await this.loadDocumentProfiles(scope, [...new Set(documents.values())])
    const ontology = await this.materialPriceOntologyService.ensureCanonicalMaterials(scope, uniqueRows)
    const canonicalByMaterialNo = ontology.canonicalByMaterialNo
    const now = new Date()
    const saved = await this.priceListRepository.manager.transaction(async (manager) => {
      const listRepository = manager.getRepository(DrawingMaterialPriceList)
      const entryRepository = manager.getRepository(DrawingMaterialPriceEntry)
      const list = await saveEntity(listRepository, assignEntity(DrawingMaterialPriceList, {
        ...scopeEntity(scope),
        createdById: scope.userId,
        name: requestedName ? repairBomFileNameEncoding(requestedName) : stripExtension(fileName),
        currency: normalizeCurrency(input.currency ?? uniqueRows[0]?.currency ?? DEFAULT_CURRENCY),
        sourceType: input.externalSystem ? 'external' : 'manual',
        externalSystem: input.externalSystem?.trim() || undefined,
        status: 'active',
        revision: 1,
        importedFileName: fileName,
        importedAt: now,
        syncedAt: input.externalSystem ? now : undefined
      }))
      const priceListId = requireId(list.id, 'price list')
      const entries = uniqueRows.map((row) => {
        const document = documents.get(importDocumentKey(row))
        const profile = document?.id ? profiles.get(document.id) : undefined
        const canonical = canonicalByMaterialNo.get(normalizeMaterialNo(row.materialNo))
        return assignEntity(DrawingMaterialPriceEntry, {
          ...scopeEntity(scope),
          createdById: scope.userId,
          priceListId,
          materialMasterId: canonical?.id,
          mappingStatus: canonical?.id ? 'mapped' : 'pending_mapping',
          materialNo: row.materialNo.trim(),
          description: row.description,
          specification: row.specification,
          categoryCode: row.categoryCode ?? canonical?.primaryCategoryCode ?? profile?.categoryCode,
          unit: normalizeUnit(row.unit),
          currency: normalizeCurrency(row.currency || list.currency),
          unitPrice: roundMoney(row.unitPrice),
          priceType: input.externalSystem ? 'purchase_info' : 'manual_price_list',
          priceBaseQuantity: 1,
          priceUnit: normalizeUnit(row.unit),
          minimumQuantity: row.minimumQuantity,
          referenceDocumentId: document?.id,
          externalReference: row.externalReference,
          characteristics: mergePriceCharacteristics(
            profile?.characteristics ?? [],
            row.defaultQuantity == null
              ? []
              : [{
                  attributeCode: 'source.quantity',
                  displayValue: String(row.defaultQuantity),
                  normalizedValue: { kind: 'number', value: row.defaultQuantity }
                }]
          ),
          status: 'active',
          revision: 1
        })
      })
      await saveEntities(entryRepository, entries)
      return { list, count: entries.length }
    })
    await this.materialOntologyProjectionQueue.publishInteractive(scope, {
      confirmDefinitionOverwrite: true
    })
    return {
      priceList: toPriceListDto(saved.list, saved.count),
      importedCount: saved.count,
      canonicalCreatedCount: ontology.canonicalCreatedCount,
      canonicalMappedCount: ontology.canonicalMappedCount,
      pendingMappingCount: saved.count - ontology.canonicalMappedCount
    }
  }

  async createSimulatedPriceList(
    scope: DrawingScope,
    input: { name?: string; currency?: string; coverage?: number } = {}
  ): Promise<{ priceList: DrawingMaterialPriceListDto; createdCount: number; availableMaterialCount: number }> {
    const materials = await this.loadEligibleDrawingMaterials(scope)
    if (!materials.length) throw new Error('No completed drawing materials are available for simulated pricing')
    const coverage = Math.min(1, Math.max(0.05, input.coverage ?? 1))
    const selected = materials.slice(0, Math.max(1, Math.ceil(materials.length * coverage)))
    const canonicalByMaterialNo = await this.resolveCanonicalByMaterialNo(scope, selected.map((item) => item.materialNo))
    const currency = normalizeCurrency(input.currency ?? DEFAULT_CURRENCY)
    const list = await saveEntity(this.priceListRepository, assignEntity(DrawingMaterialPriceList, {
      ...scopeEntity(scope),
      createdById: scope.userId,
      name: input.name?.trim() || `Simulated drawing prices ${new Date().toISOString().slice(0, 10)}`,
      currency,
      sourceType: 'simulated',
      status: 'active',
      revision: 1,
      importedAt: new Date()
    }))
    const priceListId = requireId(list.id, 'price list')
    const entries = selected.map((material, index) => {
      const canonical = canonicalByMaterialNo.get(normalizeMaterialNo(material.materialNo))
      return assignEntity(DrawingMaterialPriceEntry, {
      ...scopeEntity(scope),
      createdById: scope.userId,
      priceListId,
      materialMasterId: canonical?.id,
      mappingStatus: canonical?.id ? 'mapped' : 'pending_mapping',
      materialNo: material.materialNo,
      description: material.description,
      specification: material.specification,
      categoryCode: material.categoryCode,
      unit: inferMaterialUnit(material),
      currency,
      unitPrice: deterministicPrice(material.materialNo, index),
      priceType: 'manual_price_list',
      priceBaseQuantity: 1,
      priceUnit: inferMaterialUnit(material),
      referenceDocumentId: material.sourceDocumentIds[0],
      characteristics: material.characteristics,
      status: 'active',
      revision: 1
      })
    })
    await saveEntities(this.priceEntryRepository, entries)
    return {
      priceList: toPriceListDto(list, entries.length),
      createdCount: entries.length,
      availableMaterialCount: materials.length
    }
  }

  async createPriceListImportTemplate(
    locale?: string | null
  ): Promise<{ buffer: Buffer; fileName: string }> {
    const normalizedLocale = normalizeDrawingMaterialLocale(locale)
    const workbook = buildMaterialPriceImportTemplate(normalizedLocale)
    return {
      buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
      fileName: normalizedLocale === 'zh-Hans'
        ? '物料价格导入模板.xlsx'
        : 'material-price-import-template.xlsx'
    }
  }

  private async loadEligibleDrawingMaterials(scope: DrawingScope, selectedDocumentIds?: string[]): Promise<PriceMaterialProfile[]> {
    const where = {
      ...scopeWhere(scope),
      status: In([...TERMINAL_STATUSES]),
      ...(selectedDocumentIds?.length ? { id: In(uniqueStrings(selectedDocumentIds)) } : {})
    }
    const documents = await this.documentRepository.find({ where, order: { updatedAt: 'DESC' } })
    const profiles = await this.loadDocumentProfiles(scope, documents)
    const grouped = new Map<string, PriceMaterialProfile>()
    documents.forEach((document) => {
      const id = requireId(document.id, 'document')
      const profile = profiles.get(id)
      if (!profile?.runId) return
      if (profile.categoryCode === 'motor_assembly_bom') {
        expandMotorAssemblyBomMaterials(document, profile).forEach((material) => {
          grouped.set(`${material.materialNo}\u0000${material.sourceRunIds[0] ?? ''}`, material)
        })
        return
      }
      const materialNo = deriveMaterialNo(document, profile.characteristics)
      const key = `${normalizeMaterialNo(materialNo)}\u0000${profile.categoryCode ?? ''}`
      const existing = grouped.get(key)
      if (existing) {
        existing.sourceDocumentIds = uniqueStrings([...existing.sourceDocumentIds, id])
        existing.sourceRunIds = uniqueStrings([...existing.sourceRunIds, profile.runId])
        existing.characteristics = mergePriceCharacteristics(existing.characteristics, profile.characteristics)
        existing.specification = buildSpecification(existing.characteristics)
      } else {
        grouped.set(key, {
          materialNo,
          categoryCode: profile.categoryCode,
          registryVersion: profile.registryVersion,
          sourceDocumentIds: [id],
          sourceRunIds: [profile.runId],
          characteristics: profile.characteristics,
          description: buildMaterialDescription(profile.categoryCode, profile.characteristics),
          specification: buildSpecification(profile.characteristics)
        })
      }
    })
    return [...grouped.values()].sort((left, right) => left.materialNo.localeCompare(right.materialNo))
  }

  private async loadDocumentProfiles(scope: DrawingScope, documents: DrawingSourceDocument[]) {
    const runIds = uniqueStrings(documents.map((item) => item.latestRunId))
    const runs = runIds.length ? await this.runRepository.find({ where: { ...scopeWhere(scope), id: In(runIds) } }) : []
    const characteristics = runIds.length
      ? await findEntities<DrawingMaterialCharacteristic>(this.characteristicRepository, {
          where: { ...scopeWhere(scope), runId: In(runIds) }
        })
      : []
    const runById = new Map(runs.map((item) => [item.id, item]))
    const characteristicsByRun = new Map<string, DrawingMaterialCharacteristic[]>()
    characteristics.filter((item) => item.status !== 'rejected').forEach((item) => {
      const values = characteristicsByRun.get(item.runId) ?? []
      values.push(item)
      characteristicsByRun.set(item.runId, values)
    })
    return new Map(documents.flatMap((document) => {
      const id = document.id
      const runId = document.latestRunId
      const run = runId ? runById.get(runId) : undefined
      if (!id || !runId || !run) return []
      return [[id, {
        runId,
        categoryCode: run.categoryCode,
        registryVersion: run.registryVersion,
        characteristics: mergePriceCharacteristics([], (characteristicsByRun.get(runId) ?? []).map(toPriceCharacteristic))
      }] as const]
    }))
  }

  private async resolveImportDocuments(scope: DrawingScope, rows: PriceImportRow[]): Promise<Map<string, DrawingSourceDocument>> {
    const documentIds = uniqueStrings(rows.map((item) => item.referenceDocumentId))
    const fileNames = uniqueStrings(rows.map((item) => item.referenceFileName))
    const materialNos = uniqueStrings(rows.map((item) => item.materialNo))
    const qb = this.documentRepository.createQueryBuilder('document')
    applyScope(qb, scope, 'document')
    const conditions: string[] = []
    const params: Record<string, string[]> = {}
    if (documentIds.length) { conditions.push('document.id IN (:...documentIds)'); params['documentIds'] = documentIds }
    if (fileNames.length) { conditions.push('document.fileName IN (:...fileNames)'); params['fileNames'] = fileNames }
    if (materialNos.length) { conditions.push('document.materialNo IN (:...materialNos)'); params['materialNos'] = materialNos }
    if (!conditions.length) return new Map()
    qb.andWhere(`(${conditions.join(' OR ')})`, params)
    const documents = await qb.orderBy('document.updatedAt', 'DESC').getMany()
    const byId = new Map(documents.map((item) => [item.id, item]))
    const byFile = new Map(documents.map((item) => [item.fileName, item]))
    const byMaterial = new Map(documents.filter((item) => item.materialNo).map((item) => [normalizeMaterialNo(item.materialNo!), item]))
    return new Map(rows.flatMap((row) => {
      const document = (row.referenceDocumentId ? byId.get(row.referenceDocumentId) : undefined)
        ?? (row.referenceFileName ? byFile.get(row.referenceFileName) : undefined)
        ?? byMaterial.get(normalizeMaterialNo(row.materialNo))
      return document ? [[importDocumentKey(row), document] as const] : []
    }))
  }

  private async resolveCanonicalByMaterialNo(scope: DrawingScope, materialNos: string[]) {
    const unique = uniqueStrings(materialNos)
    const pairs = await Promise.all(unique.map(async (materialNo) => [
      normalizeMaterialNo(materialNo),
      await this.canonicalMaterialService.resolveExact(scope, { materialNo })
    ] as const))
    return new Map(pairs)
  }
}

export function parseMaterialPriceWorkbook(buffer: Buffer, defaultCurrency = DEFAULT_CURRENCY): PriceImportRow[] {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false })
  const firstSheet = workbook.SheetNames[0]
  if (!firstSheet) throw new Error('The material price workbook does not contain a worksheet')
  const sheet = workbook.Sheets[firstSheet]
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: false })
  const headerIndex = grid.findIndex((row) => {
    const headers = row.map((value) => normalizeHeader(String(value ?? '')))
    return headers.some((value) => ['materialno', 'materialnumber', 'materialcode', 'partno', '物料号', '物料编码', '料号'].includes(value))
      && headers.some((value) => ['unitprice', 'price', 'untaxedunitprice', '单价', '未税单价', '单价不含税'].includes(value))
  })
  if (headerIndex < 0) throw new Error('No material price header row was found')
  const headers = grid[headerIndex].map((value) => String(value ?? '').trim())
  const rows = grid.slice(headerIndex + 1).map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ''])))
  const isCostAnalysisWorkbook = grid
    .slice(0, headerIndex + 1)
    .flat()
    .some((value) => /成本分析表/.test(String(value ?? '')))
  const parsed = rows.flatMap((row) => {
    const values = normalizeImportRow(row)
    const materialNo = readAlias(values, ['materialno', 'materialnumber', 'materialcode', 'partno', '物料号', '物料编码', '料号'])
    const description = readAlias(values, ['description', 'materialdescription', 'name', '物料描述', '物料名称', '名称', '品名'])
    const unit = readAlias(values, ['unit', 'uom', '单位'])
    const importedPrice = readNumberAlias(values, ['unitprice', 'price', 'untaxedunitprice', '单价', '未税单价', '价格', '单价不含税'])
    const unitPrice = importedPrice ?? (isCostAnalysisWorkbook && description && unit ? 0 : undefined)
    if (!materialNo || !description || !unit || unitPrice == null || unitPrice < 0) return []
    return [{
      materialNo,
      description,
      specification: readAlias(values, ['specification', 'spec', 'partspecification', '规格', '零件规格']),
      categoryCode: readAlias(values, ['category', 'categorycode', '物料类别', '类别代码']),
      unit,
      currency: readAlias(values, ['currency', '币种']) ?? defaultCurrency,
      unitPrice,
      minimumQuantity: readNumberAlias(values, ['minimumquantity', 'minqty', 'moq', '最小数量', '最小起订量']),
      defaultQuantity: isCostAnalysisWorkbook
        ? readNumberAlias(values, ['quantity', 'qty', '数量'])
        : undefined,
      referenceDocumentId: readAlias(values, ['referencedocumentid', 'drawingdocumentid', '图纸id', '图纸标识']),
      referenceFileName: readAlias(values, ['referencefilename', 'drawingfilename', '图纸文件', '图纸文件名']),
      externalReference: readAlias(values, ['externalreference', 'externalid', '外部引用', '外部标识'])
    } satisfies PriceImportRow]
  })
  if (!parsed.length) {
    throw new Error('No valid price rows were found. Include material number, description, unit, and unit price columns.')
  }
  return parsed
}

export function buildMaterialPriceImportTemplate(locale?: string | null): Workbook {
  const zh = normalizeDrawingMaterialLocale(locale) === 'zh-Hans'
  const workbook = new Workbook()
  workbook.creator = '@xpert-ai/plugin-bom'
  workbook.created = new Date(0)
  workbook.modified = new Date(0)

  const columns = zh
    ? [
        ['物料号*', 'materialNo', 22], ['物料描述*', 'description', 30], ['规格', 'specification', 30],
        ['类别代码', 'categoryCode', 20], ['单位*', 'unit', 12], ['币种', 'currency', 12],
        ['未税单价*', 'unitPrice', 16], ['最小起订量', 'minimumQuantity', 16],
        ['图纸文件名', 'referenceFileName', 28], ['外部引用', 'externalReference', 24]
      ] as const
    : [
        ['Material No.*', 'materialNo', 22], ['Description*', 'description', 30], ['Specification', 'specification', 30],
        ['Category Code', 'categoryCode', 20], ['Unit*', 'unit', 12], ['Currency', 'currency', 12],
        ['Unit Price Excl. Tax*', 'unitPrice', 20], ['Minimum Quantity', 'minimumQuantity', 18],
        ['Drawing File Name', 'referenceFileName', 28], ['External Reference', 'externalReference', 24]
      ] as const
  const sheet = workbook.addWorksheet(zh ? '价格导入模板' : 'Price Import Template', {
    views: [{ state: 'frozen', ySplit: 1 }]
  })
  sheet.columns = columns.map(([header, key, width]) => ({ header, key, width }))
  sheet.autoFilter = { from: 'A1', to: 'J1' }
  sheet.getRow(1).height = 26
  sheet.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF111827' } }
    cell.alignment = { vertical: 'middle', horizontal: 'center' }
    cell.border = { bottom: { style: 'thin', color: { argb: 'FF6B7280' } } }
  })
  for (let rowNumber = 2; rowNumber <= 101; rowNumber += 1) {
    const row = sheet.getRow(rowNumber)
    row.getCell(1).numFmt = '@'
    row.getCell(5).dataValidation = {
      type: 'list', allowBlank: false, formulae: ['"PC,SET,KG,G,M,MM,L"']
    }
    row.getCell(6).dataValidation = {
      type: 'list', allowBlank: true, formulae: ['"CNY,USD,EUR"']
    }
    row.getCell(7).numFmt = '#,##0.000000'
    row.getCell(8).numFmt = '#,##0.######'
  }
  sheet.getColumn(1).numFmt = '@'
  sheet.getColumn(7).numFmt = '#,##0.000000'

  const instructions = workbook.addWorksheet(zh ? '填写说明' : 'Instructions')
  const instructionHeaders = zh
    ? ['字段', '是否必填', '说明', '示例']
    : ['Field', 'Required', 'Description', 'Example']
  instructions.addRow(instructionHeaders)
  const rows = zh
    ? [
        ['物料号', '是', '物料的稳定唯一编号；按文本导入，不会转为科学计数法。', '551060048100'],
        ['物料描述', '是', '报价和匹配时显示的物料名称。', '引出线组件'],
        ['规格', '否', '型号、尺寸、材质等规格描述。', 'UL1007 22AWG'],
        ['类别代码', '否', '物料画像类别代码；用于限制相似价格跨类别匹配。', 'lead_wire_assembly'],
        ['单位', '是', '计价单位。', 'PC'],
        ['币种', '否', '为空时使用导入操作选择的默认币种。', 'CNY'],
        ['未税单价', '是', '不含税单价，必须为非负数字。', '68.360000'],
        ['最小起订量', '否', '供应商或价格条件中的最小数量。', '10'],
        ['图纸文件名', '否', '用于关联图纸库中的来源图纸。', '551060048100.pdf'],
        ['外部引用', '否', 'ERP、采购或供应商系统中的价格记录编号。', 'ERP-PRICE-001']
      ]
    : [
        ['Material No.', 'Yes', 'Stable material identifier; imported as text to preserve long numbers.', '551060048100'],
        ['Description', 'Yes', 'Material name displayed during price matching.', 'Lead wire assembly'],
        ['Specification', 'No', 'Model, dimensions, material, or other specification.', 'UL1007 22AWG'],
        ['Category Code', 'No', 'Material-profile category used to prevent cross-category similarity matches.', 'lead_wire_assembly'],
        ['Unit', 'Yes', 'Pricing unit.', 'PC'],
        ['Currency', 'No', 'Uses the import action default currency when blank.', 'CNY'],
        ['Unit Price Excl. Tax', 'Yes', 'Non-negative unit price excluding tax.', '68.360000'],
        ['Minimum Quantity', 'No', 'Supplier or price-condition minimum quantity.', '10'],
        ['Drawing File Name', 'No', 'Links the price to a source drawing in the drawing library.', '551060048100.pdf'],
        ['External Reference', 'No', 'Price record ID in ERP, procurement, or supplier systems.', 'ERP-PRICE-001']
      ]
  rows.forEach((row) => instructions.addRow(row))
  instructions.columns = [
    { width: 24 }, { width: 14 }, { width: 68 }, { width: 28 }
  ]
  instructions.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF111827' } }
    cell.alignment = { vertical: 'middle' }
  })
  instructions.eachRow((row, rowNumber) => {
    if (rowNumber > 1) row.alignment = { vertical: 'top', wrapText: true }
  })
  return workbook
}

function toPriceCharacteristic(item: DrawingMaterialCharacteristic): DrawingMaterialPriceCharacteristicV1 {
  return {
    attributeCode: item.attributeCode,
    componentPath: item.componentPath,
    displayValue: item.displayValue,
    normalizedValue: item.normalizedValue,
    unit: item.unit
  }
}

function mergePriceCharacteristics(
  left: DrawingMaterialPriceCharacteristicV1[],
  right: DrawingMaterialPriceCharacteristicV1[]
): DrawingMaterialPriceCharacteristicV1[] {
  return [...new Map([...left, ...right].map((item) => [characteristicKey(item), item])).values()]
}

function deriveMaterialNo(document: DrawingSourceDocument, characteristics: DrawingMaterialPriceCharacteristicV1[]): string {
  if (document.materialNo?.trim()) return document.materialNo.trim()
  const characteristic = characteristics.find((item) => MATERIAL_NUMBER_CODES.has(item.attributeCode.toLowerCase()))
  return characteristic?.displayValue.trim() || stripExtension(document.fileName)
}

function buildMaterialDescription(categoryCode: string | undefined, characteristics: DrawingMaterialPriceCharacteristicV1[]): string {
  const named = characteristics.find((item) => ['material_name', 'product_name', 'part_name'].includes(item.attributeCode.toLowerCase()))
  return named?.displayValue || categoryCode?.replace(/_/g, ' ') || 'Drawing material'
}

function expandMotorAssemblyBomMaterials(
  document: DrawingSourceDocument,
  profile: {
    runId: string
    categoryCode?: string
    registryVersion?: string
    characteristics: DrawingMaterialPriceCharacteristicV1[]
  }
): PriceMaterialProfile[] {
  const documentId = requireId(document.id, 'document')
  return profile.characteristics
    .filter((item) => item.attributeCode === 'bom_item')
    .flatMap((item, index) => {
      const fields = readNormalizedObject(item.normalizedValue)
      const name = fields['name'] ?? fields['partName'] ?? fields['description']
      if (!name) return []
      const partNo = fields['partNo'] ?? fields['materialNo'] ?? fields['materialCode']
      const itemNo = fields['itemNo'] ?? String(index + 1)
      const materialNo = partNo || `BOM-${documentId.slice(0, 8)}-${item.componentPath ?? itemNo}`
      const specification = uniqueStrings([
        fields['material'],
        fields['specification'],
        fields['spec'],
        fields['remark']
      ]).join(' · ') || undefined
      return [{
        materialNo,
        syntheticMaterialNo: !partNo,
        categoryCode: profile.categoryCode,
        registryVersion: profile.registryVersion,
        sourceDocumentIds: [documentId],
        sourceRunIds: [profile.runId],
        characteristics: [item],
        description: name,
        specification,
        quantity: positiveNumber(fields['quantity']) ?? 1,
        unit: normalizeUnit(fields['unit'] ?? DEFAULT_UNIT)
      }]
    })
}

function readNormalizedObject(value: DrawingNormalizedValue): Record<string, string> {
  if (value.kind !== 'object') return {}
  return Object.fromEntries(
    Object.entries(value.value).flatMap(([key, item]) => {
      const scalar = normalizedScalar(item)
      return scalar == null ? [] : [[key, scalar]]
    })
  )
}

function normalizedScalar(value: DrawingNormalizedValue): string | undefined {
  switch (value.kind) {
    case 'string': return value.value
    case 'number': return String(value.value)
    case 'boolean': return value.value ? 'true' : 'false'
    case 'enum': return value.label ?? value.code
    case 'dimension': return `${value.value} ${value.unit}`
    case 'list': return value.items.map(normalizedScalar).filter(Boolean).join('; ')
    case 'tolerance': return undefined
    case 'object': return undefined
  }
}

function buildSpecification(characteristics: DrawingMaterialPriceCharacteristicV1[]): string | undefined {
  const values = characteristics
    .filter((item) => !MATERIAL_NUMBER_CODES.has(item.attributeCode.toLowerCase()))
    .slice(0, 5)
    .map((item) => `${item.attributeCode}: ${item.displayValue}${item.unit ? ` ${item.unit}` : ''}`)
  return values.length ? values.join('; ') : undefined
}

function inferMaterialUnit(material: PriceMaterialProfile): string {
  const unit = material.characteristics.find((item) => ['unit', 'uom'].includes(item.attributeCode.toLowerCase()))?.displayValue
  return normalizeUnit(unit ?? DEFAULT_UNIT)
}

function deterministicPrice(materialNo: string, index: number): number {
  const digest = createHash('sha256').update(`${materialNo}:${index}`).digest()
  return roundMoney(5 + digest.readUInt16BE(0) / 65535 * 195)
}

function toPriceListDto(item: DrawingMaterialPriceList, entryCount: number): DrawingMaterialPriceListDto {
  return {
    id: requireId(item.id, 'price list'),
    name: repairBomFileNameEncoding(item.name),
    currency: item.currency,
    sourceType: item.sourceType,
    externalSystem: item.externalSystem,
    status: item.status,
    revision: item.revision,
    entryCount,
    importedFileName: item.importedFileName
      ? repairBomFileNameEncoding(item.importedFileName)
      : item.importedFileName,
    importedAt: item.importedAt?.toISOString(),
    syncedAt: item.syncedAt?.toISOString(),
    updatedAt: item.updatedAt?.toISOString()
  }
}

function toPriceEntryDto(
  entry: DrawingMaterialPriceEntry,
  list?: DrawingMaterialPriceList,
  document?: DrawingSourceDocument
): DrawingMaterialPriceEntryDto {
  return {
    id: requireId(entry.id, 'price entry'),
    priceListId: entry.priceListId,
    priceListName: list?.name ? repairBomFileNameEncoding(list.name) : entry.priceListId,
    materialNo: entry.materialNo,
    materialMasterId: entry.materialMasterId,
    sourceMaterialRecordId: entry.sourceMaterialRecordId,
    mappingStatus: entry.mappingStatus,
    description: entry.description,
    specification: entry.specification,
    categoryCode: entry.categoryCode,
    unit: entry.unit,
    currency: entry.currency,
    unitPrice: entry.unitPrice,
    priceType: entry.priceType,
    priceBaseQuantity: entry.priceBaseQuantity,
    priceUnit: entry.priceUnit,
    minimumQuantity: entry.minimumQuantity,
    referenceDocumentId: entry.referenceDocumentId,
    referenceFileName: document?.fileName,
    externalReference: entry.externalReference,
    sourceType: list?.sourceType ?? 'manual',
    characteristicCount: entry.characteristics.length,
    status: entry.status,
    updatedAt: entry.updatedAt?.toISOString()
  }
}

function normalizeImportRow(row: Record<string, unknown>): Map<string, unknown> {
  return new Map(Object.entries(row).map(([key, value]) => [normalizeHeader(key), value]))
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_\-./()（）:：◆■▲●*＊]+/g, '')
}

function readAlias(row: Map<string, unknown>, aliases: string[]): string | undefined {
  for (const alias of aliases) {
    const value = row.get(normalizeHeader(alias))
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  }
  return undefined
}

function readNumberAlias(row: Map<string, unknown>, aliases: string[]): number | undefined {
  const raw = readAlias(row, aliases)
  if (!raw) return undefined
  const value = Number(raw.replace(/,/g, '').replace(/[￥¥$€£]/g, ''))
  return Number.isFinite(value) ? value : undefined
}

function importDocumentKey(row: PriceImportRow): string {
  return row.referenceDocumentId || row.referenceFileName || normalizeMaterialNo(row.materialNo)
}

function characteristicKey(item: { attributeCode: string; componentPath?: string }): string {
  return `${item.attributeCode}\u0000${item.componentPath ?? ''}`
}

function normalizeMaterialNo(value: string): string {
  return value.trim().toUpperCase().replace(/[\s_\-./]+/g, '')
}

function normalizeCurrency(value: string): string {
  return value.trim().toUpperCase() || DEFAULT_CURRENCY
}

function normalizeUnit(value: string): string {
  return value.trim().toUpperCase() || DEFAULT_UNIT
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 1_000_000) / 1_000_000
}

function positiveNumber(value: number | string | undefined): number | undefined {
  const parsed = typeof value === 'string' ? Number(value.trim()) : value
  return typeof parsed === 'number' && Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

function stripExtension(value: string): string {
  return value.replace(/\.[^.]+$/, '')
}

function uniqueStrings(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value?.trim())).map((value) => value.trim()))]
}

function requireId(value: string | undefined, label: string): string {
  if (!value) throw new Error(`${label} id is missing`)
  return value
}

function scopeWhere(scope: DrawingScope): {
  tenantId: string | FindOperator<string>
  organizationId: string | FindOperator<string>
} {
  return {
    tenantId: scope.tenantId ?? IsNull(),
    organizationId: scope.organizationId ?? IsNull()
  }
}

function scopeEntity(scope: DrawingScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId }
}

function assignEntity<T extends ObjectLiteral>(constructor: new () => T, values: Partial<T>): T {
  return Object.assign(new constructor(), values)
}

function saveEntity<T extends ObjectLiteral>(repository: Repository<T>, entity: T): Promise<T> {
  const save = repository.save as unknown as (value: T) => Promise<T>
  return save.call(repository, entity)
}

function saveEntities<T extends ObjectLiteral>(repository: Repository<T>, entities: T[]): Promise<T[]> {
  const save = repository.save as unknown as (values: T[]) => Promise<T[]>
  return save.call(repository, entities)
}

function findEntities<T extends ObjectLiteral>(repository: unknown, options: object): Promise<T[]> {
  const runtimeRepository = repository as { find(value: object): Promise<T[]> }
  return runtimeRepository.find(options)
}

function applyScope(
  qb: { andWhere(query: string, params: object): unknown },
  scope: DrawingScope,
  alias: string
): void {
  if (scope.tenantId) qb.andWhere(`${alias}.tenantId = :scopeTenantId`, { scopeTenantId: scope.tenantId })
  else qb.andWhere(`${alias}.tenantId IS NULL`, {})
  if (scope.organizationId) qb.andWhere(`${alias}.organizationId = :scopeOrganizationId`, { scopeOrganizationId: scope.organizationId })
  else qb.andWhere(`${alias}.organizationId IS NULL`, {})
}
