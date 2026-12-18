import { BadRequestException, Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { createHash, randomUUID } from 'crypto'
import * as XLSX from 'xlsx'
import { DeepPartial, FindOptionsWhere, In, IsNull, Repository } from 'typeorm'
import { normalizeBomUploadFileName } from './bom-file-name'
import { BomMaterialItem } from './entities'
import { BomDocumentScope } from './types'

export type BomMaterialExcelFile = {
  buffer: Buffer
  originalname?: string
  mimetype?: string
  size?: number
}

export type BomMaterialExcelPreviewNode = {
  rowIndex: number
  structureLevel?: number
  itemNumber?: string
  name?: string
  chineseDescription?: string
  quantity?: string
  unit?: string
  version?: string
  referenceDesignator?: string
  materialType?: string
  status?: string
  children: BomMaterialExcelPreviewNode[]
}

export type BomMaterialExcelDuplicatePreview = {
  exists: boolean
  rootIds: string[]
  count: number
  replacedItemCount: number
  sourceFileName?: string
  importedAt?: Date
}

export type BomMaterialExcelPreviewResult = {
  fileName: string
  worksheetName?: string
  rowCount: number
  root?: BomMaterialExcelPreviewNode
  warnings: string[]
  errors: string[]
  duplicate: BomMaterialExcelDuplicatePreview
  treePreview: BomMaterialExcelPreviewNode[]
  canCommit: boolean
  sourceFileHash: string
}

export type BomMaterialExcelCommitResult = {
  rootId: string
  importBatchId: string
  insertedCount: number
  replacedCount: number
  sourceFileHash: string
}

export type BomMaterialExcelTemplate = {
  buffer: Buffer
  fileName: string
}

export type BomMaterialExcelHeaderDefinition = {
  header: string
  field: keyof BomMaterialItem
}

export const BOM_MATERIAL_EXCEL_HEADER_DEFINITIONS: BomMaterialExcelHeaderDefinition[] = [
  { header: '结构级别', field: 'structureLevel' },
  { header: '编号', field: 'itemNumber' },
  { header: '名称', field: 'name' },
  { header: '中文描述', field: 'chineseDescription' },
  { header: '数量', field: 'quantity' },
  { header: '位号', field: 'referenceDesignator' },
  { header: '备注', field: 'remark' },
  { header: '版本', field: 'version' },
  { header: '包含选项', field: 'includeOption' },
  { header: '部门', field: 'department' },
  { header: '材质', field: 'material' },
  { header: '材料毛重', field: 'materialGrossWeight' },
  { header: '参考', field: 'reference' },
  { header: '参考物料号', field: 'referenceMaterialNo' },
  { header: '仓储地点', field: 'storageLocation' },
  { header: '产品代码', field: 'productCode' },
  { header: '常规状况', field: 'generalCondition' },
  { header: '成本目标价（元）', field: 'targetCostPriceCny' },
  { header: '成品', field: 'finishedProduct' },
  { header: '成品描述', field: 'finishedProductDescription' },
  { header: '创建时间', field: 'sourceCreatedTime' },
  { header: '创建者', field: 'sourceCreator' },
  { header: '大小/量纲', field: 'sizeOrDimension' },
  { header: '代号', field: 'code' },
  { header: '单位', field: 'unit' },
  { header: '地址', field: 'address' },
  { header: '对象类型', field: 'objectType' },
  { header: '对象类型指示符', field: 'objectTypeIndicator' },
  { header: '发布返回信息(ERP)', field: 'erpReleaseReturnInfo' },
  { header: '放大后数量', field: 'expandedQuantity' },
  { header: '辅料信息', field: 'auxiliaryMaterialInfo' },
  { header: '更改标记', field: 'changeMark' },
  { header: '更改状况', field: 'changeStatus' },
  { header: '工厂视图', field: 'plantView' },
  { header: '工艺备注', field: 'processRemark' },
  { header: '工艺路线', field: 'routing' },
  { header: '工作量 X', field: 'workloadX' },
  { header: '工作量 Y', field: 'workloadY' },
  { header: '工作量 Z', field: 'workloadZ' },
  { header: '共享状况', field: 'sharingStatus' },
  { header: '构建状况', field: 'buildStatus' },
  { header: '国家/地区', field: 'countryOrRegion' },
  { header: '环保属性', field: 'environmentalAttribute' },
  { header: '检索号', field: 'retrievalNo' },
  { header: '精度', field: 'precision' },
  { header: '净重', field: 'netWeight' },
  { header: '可配置模块', field: 'configurableModule' },
  { header: '客户编号', field: 'customerNo' },
  { header: '历史分类节点', field: 'historicalClassificationNode' },
  { header: '历史分类属性', field: 'historicalClassificationAttribute' },
  { header: '零件被使用次数', field: 'partUsageCount' },
  { header: '默认单位', field: 'defaultUnit' },
  { header: '默认追踪代码', field: 'defaultTraceCode' },
  { header: '材料定额备注', field: 'materialQuotaRemark' },
  { header: '旧物料号', field: 'legacyMaterialNo' },
  { header: '排序字符串', field: 'sortString' },
  { header: '前置任务视图版本', field: 'previousTaskViewVersion' },
  { header: '旧料号', field: 'previousMaterialNo' },
  { header: '上次修改时间', field: 'sourceLastModifiedTime' },
  { header: '上下文', field: 'context' },
  { header: '生命周期模板', field: 'lifecycleTemplate' },
  { header: '使用', field: 'usage' },
  { header: '视图', field: 'view' },
  { header: '数量', field: 'bomQuantity' },
  { header: '数量选项', field: 'quantityOption' },
  { header: '所有者', field: 'owner' },
  { header: '图号', field: 'drawingNo' },
  { header: '外部', field: 'external' },
  { header: '位置', field: 'position' },
  { header: '物料发布时间', field: 'materialReleaseTime' },
  { header: '扩工厂状态(ERP)', field: 'extendedPlantStatusErp' },
  { header: '物料发布状态(MES)', field: 'materialReleaseStatusMes' },
  { header: '物料放大倍数', field: 'materialMagnification' },
  { header: '物料分类', field: 'materialClassification' },
  { header: '物料类型', field: 'materialType' },
  { header: '物料组', field: 'materialGroup' },
  { header: '行号', field: 'rowNo' },
  { header: '行业领域', field: 'industrySector' },
  { header: '修改者', field: 'sourceModifier' },
  { header: '选用状态', field: 'selectionStatus' },
  { header: '源', field: 'source' },
  { header: '重量（毛重）', field: 'grossWeight' },
  { header: '重量单位', field: 'weightUnit' },
  { header: '装配模式', field: 'assemblyMode' },
  { header: '状态', field: 'status' },
  { header: '追踪代码', field: 'traceCode' },
  { header: '资源大类', field: 'resourceCategory' },
  { header: '资源小类', field: 'resourceSubcategory' },
  { header: '最新', field: 'latest' },
  { header: 'BOM备注', field: 'bomRemark' },
  { header: 'BOM发布状态(ERP)', field: 'bomReleaseStatusErp' },
  { header: 'BOM发布状态(MES)', field: 'bomReleaseStatusMes' },
  { header: 'BOM可选', field: 'bomOptional' },
  { header: 'BOM描述', field: 'bomDescription' },
  { header: 'BOM用途', field: 'bomUsage' },
  { header: 'ERP 验证代码', field: 'erpValidationCode' },
  { header: 'SAP工厂', field: 'sapPlant' },
  { header: 'WMS发布状态', field: 'wmsReleaseStatus' },
  { header: 'wms返回信息', field: 'wmsReturnInfo' }
]

type ParsedBomMaterialExcel = {
  fileName: string
  sourceFileHash: string
  worksheetName?: string
  rows: Array<DeepPartial<BomMaterialItem>>
  warnings: string[]
  errors: string[]
  treePreview: BomMaterialExcelPreviewNode[]
  root?: BomMaterialExcelPreviewNode
}

type ColumnMapping = {
  columnIndex: number
  header: string
  field: keyof BomMaterialItem
}

const REQUIRED_HEADERS = new Set(['结构级别', '编号'])
const EXCEL_EXTENSIONS = new Set(['.xlsx', '.xls'])
const TEMPLATE_HEADERS = [
  '结构级别',
  '编号',
  '名称',
  '中文描述',
  '数量',
  '单位',
  '版本',
  '位号',
  '材质',
  '大小/量纲',
  '备注'
] as const

@Injectable()
export class BomMaterialExcelImportService {
  constructor(
    @InjectRepository(BomMaterialItem)
    private readonly materialItemRepository: Repository<BomMaterialItem>
  ) {}

  createTemplate(locale?: string): BomMaterialExcelTemplate {
    const zh = locale?.toLowerCase().replace(/_/g, '-').startsWith('zh') === true
    const workbook = XLSX.utils.book_new()
    const dataSheet = XLSX.utils.aoa_to_sheet([[...TEMPLATE_HEADERS]])
    dataSheet['!cols'] = [
      { wch: 12 },
      { wch: 22 },
      { wch: 24 },
      { wch: 36 },
      { wch: 12 },
      { wch: 10 },
      { wch: 18 },
      { wch: 18 },
      { wch: 22 },
      { wch: 22 },
      { wch: 36 }
    ]
    dataSheet['!autofilter'] = { ref: `A1:${XLSX.utils.encode_col(TEMPLATE_HEADERS.length - 1)}1` }

    const instructionRows = zh
      ? [
          ['标准 PBOM 导入说明'],
          ['规则', '说明'],
          ['必填列', '“结构级别”和“编号”必须存在，其余列可按需填写。'],
          ['层级', '根物料填 0；直接子件填 1；下一级子件填 2，依次类推。'],
          ['单棵树', '一个工作簿只能导入一棵 PBOM 树，即只能有一行层级 0。'],
          ['编号格式', '物料号按文本处理，请不要改为科学计数法。'],
          ['示例', '根物料：结构级别 0；子件：结构级别 1。请将实际数据填入“标准PBOM”工作表。']
        ]
      : [
          ['Standard PBOM import instructions'],
          ['Rule', 'Description'],
          ['Required columns', 'The columns “结构级别” (level) and “编号” (material number) are required. Other columns are optional.'],
          ['Hierarchy', 'Use 0 for the root material, 1 for direct children, 2 for the next level, and so on.'],
          ['One tree', 'Each workbook imports exactly one PBOM tree and therefore contains exactly one level-0 row.'],
          ['Material numbers', 'Material numbers are read as text. Do not convert long numbers to scientific notation.'],
          ['Example', 'Enter real data in the Standard PBOM sheet. A root row uses level 0 and its child rows use level 1.']
        ]
    const instructionSheet = XLSX.utils.aoa_to_sheet(instructionRows)
    instructionSheet['!cols'] = [{ wch: 24 }, { wch: 96 }]

    XLSX.utils.book_append_sheet(workbook, dataSheet, zh ? '标准PBOM' : 'Standard PBOM')
    XLSX.utils.book_append_sheet(workbook, instructionSheet, zh ? '填写说明' : 'Instructions')
    return {
      buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
      fileName: zh ? '标准PBOM导入模板.xlsx' : 'standard-pbom-import-template.xlsx'
    }
  }

  async preview(file: BomMaterialExcelFile, scope: BomDocumentScope): Promise<BomMaterialExcelPreviewResult> {
    const parsed = this.parse(file)
    const duplicate = parsed.root
      ? await this.buildDuplicatePreview(
          await this.findDuplicateRoots(this.toRootMaterial(parsed.root), scope),
          scope
        )
      : emptyDuplicatePreview()

    return {
      fileName: parsed.fileName,
      worksheetName: parsed.worksheetName,
      rowCount: parsed.rows.length,
      root: parsed.root,
      warnings: parsed.warnings,
      errors: parsed.errors,
      duplicate,
      treePreview: parsed.treePreview,
      canCommit: parsed.errors.length === 0 && Boolean(parsed.root),
      sourceFileHash: parsed.sourceFileHash
    }
  }

  async commit(file: BomMaterialExcelFile, scope: BomDocumentScope): Promise<BomMaterialExcelCommitResult> {
    const parsed = this.parse(file)
    if (parsed.errors.length || !parsed.root) {
      throw new BadRequestException(parsed.errors[0] ?? 'Excel preview failed')
    }
    const previewRoot = parsed.root

    return this.materialItemRepository.manager.transaction(async (manager) => {
      const repository = manager.getRepository(BomMaterialItem)
      const duplicateRoots = await this.findDuplicateRoots(this.toRootMaterial(previewRoot), scope, repository)
      const replacedCount = await this.deleteDuplicateTrees(repository, duplicateRoots, scope)
      const importBatchId = randomUUID()
      const importedAt = new Date()
      const saved = await this.insertTreeRows(repository, parsed.rows, scope, {
        importBatchId,
        sourceFileName: parsed.fileName,
        sourceFileHash: parsed.sourceFileHash,
        worksheetName: parsed.worksheetName,
        importedAt
      })

      const root = saved.find((item) => item.structureLevel === 0 && !item.parentId) ?? saved[0]
      if (!root?.id) {
        throw new BadRequestException('BOM root was not saved')
      }

      return {
        rootId: root.id,
        importBatchId,
        insertedCount: saved.length,
        replacedCount,
        sourceFileHash: parsed.sourceFileHash
      }
    })
  }

  private parse(file: BomMaterialExcelFile): ParsedBomMaterialExcel {
    this.validateFile(file)
    const workbook = XLSX.read(file.buffer, { type: 'buffer', cellDates: false })
    const sourceFileHash = createHash('sha256').update(file.buffer).digest('hex')
    const fileName = normalizeFileName(file.originalname)
    const warnings: string[] = []
    const errors: string[] = []

    for (const worksheetName of workbook.SheetNames) {
      const worksheet = workbook.Sheets[worksheetName]
      const rows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
        header: 1,
        raw: false,
        defval: '',
        blankrows: false
      })
      const headerRowIndex = findHeaderRowIndex(rows)
      if (headerRowIndex < 0) {
        continue
      }

      const headerRow = rows[headerRowIndex] ?? []
      const columnMappings = buildColumnMappings(headerRow)
      const requiredMappedHeaders = new Set(
        columnMappings.filter((item) => REQUIRED_HEADERS.has(item.header)).map((item) => item.header)
      )
      for (const requiredHeader of REQUIRED_HEADERS) {
        if (!requiredMappedHeaders.has(requiredHeader)) {
          errors.push(`缺少必需表头：${requiredHeader}`)
        }
      }

      const unmappedHeaders = headerRow
        .map(normalizeHeader)
        .filter((header) => header && !columnMappings.some((item) => item.header === header))
      if (unmappedHeaders.length) {
        warnings.push(`未识别表头：${[...new Set(unmappedHeaders)].join('、')}`)
      }

      const materialRows = rows
        .slice(headerRowIndex + 1)
        .map((row, index) => this.mapRow(row, columnMappings, headerRowIndex + index + 2, errors))
        .filter((row): row is DeepPartial<BomMaterialItem> => Boolean(row))

      const treePreview = buildPreviewTree(materialRows, errors)
      const roots = treePreview.filter((item) => item.structureLevel === 0)
      if (roots.length !== 1) {
        errors.push(`一个 Excel 文件只能包含一棵 BOM 树，当前检测到 ${roots.length} 个根节点`)
      }

      return {
        fileName,
        sourceFileHash,
        worksheetName,
        rows: materialRows,
        warnings,
        errors,
        treePreview,
        root: roots[0]
      }
    }

    return {
      fileName,
      sourceFileHash,
      rows: [],
      warnings,
      errors: ['未找到包含“结构级别”和“编号”的工作表'],
      treePreview: []
    }
  }

  private validateFile(file: BomMaterialExcelFile) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Excel file is required')
    }
    const fileName = normalizeFileName(file.originalname)
    const lowerFileName = fileName.toLowerCase()
    const extension = [...EXCEL_EXTENSIONS].find((item) => lowerFileName.endsWith(item))
    if (!extension) {
      throw new BadRequestException('Only .xlsx and .xls files are supported')
    }
  }

  private mapRow(
    row: unknown[],
    mappings: ColumnMapping[],
    sourceRowNumber: number,
    errors: string[]
  ): DeepPartial<BomMaterialItem> | null {
    const entity: DeepPartial<BomMaterialItem> = {}
    let hasValue = false

    for (const mapping of mappings) {
      const value = normalizeCellValue(row[mapping.columnIndex])
      if (value === undefined) {
        continue
      }
      hasValue = true
      ;(entity as Record<string, unknown>)[mapping.field] =
        mapping.field === 'structureLevel' ? parseStructureLevel(value, sourceRowNumber, errors) : value
    }

    if (!hasValue) {
      return null
    }
    if (entity.structureLevel === undefined) {
      errors.push(`第 ${sourceRowNumber} 行结构级别不能为空`)
    }
    if (!entity.itemNumber) {
      errors.push(`第 ${sourceRowNumber} 行编号不能为空`)
    }

    return entity
  }

  private async findDuplicateRoots(
    root: Pick<BomMaterialItem, 'itemNumber' | 'version'>,
    scope: BomDocumentScope,
    repository = this.materialItemRepository
  ): Promise<BomMaterialItem[]> {
    const itemNumber = root.itemNumber?.trim()
    if (!itemNumber) {
      return []
    }

    const where: FindOptionsWhere<BomMaterialItem> = {
      ...this.scopeWhere(scope),
      parentId: IsNull(),
      structureLevel: 0,
      itemNumber
    }
    if (root.version?.trim()) {
      where.version = root.version.trim()
    }

    return repository.find({
      where,
      order: {
        importedAt: 'DESC',
        updatedAt: 'DESC'
      }
    })
  }

  private async buildDuplicatePreview(
    duplicateRoots: BomMaterialItem[],
    scope: BomDocumentScope
  ): Promise<BomMaterialExcelDuplicatePreview> {
    if (!duplicateRoots.length) {
      return emptyDuplicatePreview()
    }
    const rootIds = duplicateRoots.map((item) => item.id).filter((id): id is string => Boolean(id))
    const replacedItemCount = await this.countItemsInTrees(this.materialItemRepository, rootIds, scope)
    const first = duplicateRoots[0]
    return {
      exists: true,
      rootIds,
      count: duplicateRoots.length,
      replacedItemCount,
      sourceFileName: first.sourceFileName,
      importedAt: first.importedAt
    }
  }

  private async deleteDuplicateTrees(
    repository: Repository<BomMaterialItem>,
    duplicateRoots: BomMaterialItem[],
    scope: BomDocumentScope
  ) {
    const rootIds = duplicateRoots.map((item) => item.id).filter((id): id is string => Boolean(id))
    if (!rootIds.length) {
      return 0
    }

    const ids = await this.findTreeItemIds(repository, rootIds, scope)
    if (!ids.length) {
      return 0
    }
    await repository.delete({
      ...this.scopeWhere(scope),
      id: In(ids)
    })
    return ids.length
  }

  private async insertTreeRows(
    repository: Repository<BomMaterialItem>,
    rows: Array<DeepPartial<BomMaterialItem>>,
    scope: BomDocumentScope,
    metadata: Pick<
      BomMaterialItem,
      'importBatchId' | 'sourceFileName' | 'sourceFileHash' | 'worksheetName' | 'importedAt'
    >
  ) {
    const stack = new Map<number, BomMaterialItem>()
    const savedItems: BomMaterialItem[] = []

    for (const [index, row] of rows.entries()) {
      const structureLevel = typeof row.structureLevel === 'number' ? row.structureLevel : 0
      const parent = findParentByLevel(stack, structureLevel)
      const item = repository.create({
        ...row,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId ?? undefined,
        assistantId: scope.assistantId ?? undefined,
        createdById: scope.userId ?? undefined,
        importedById: scope.userId ?? undefined,
        ...metadata,
        structureLevel,
        sortIndex: index,
        parentId: parent?.id,
        rootId: parent ? parent.rootId ?? parent.id : undefined
      })
      const saved = await repository.save(item)

      if (!parent && saved.id && !saved.rootId) {
        saved.rootId = saved.id
        await repository.save(saved)
      }

      stack.set(structureLevel, saved)
      for (const level of [...stack.keys()]) {
        if (level > structureLevel) {
          stack.delete(level)
        }
      }
      savedItems.push(saved)
    }

    return savedItems
  }

  private async countItemsInTrees(repository: Repository<BomMaterialItem>, rootIds: string[], scope: BomDocumentScope) {
    if (!rootIds.length) {
      return 0
    }
    return this.findTreeItemIds(repository, rootIds, scope).then((ids) => ids.length)
  }

  private async findTreeItemIds(repository: Repository<BomMaterialItem>, rootIds: string[], scope: BomDocumentScope) {
    const items = await repository.find({
      where: [
        {
          ...this.scopeWhere(scope),
          id: In(rootIds)
        },
        {
          ...this.scopeWhere(scope),
          rootId: In(rootIds)
        }
      ],
      select: {
        id: true
      }
    })
    return items.map((item) => item.id).filter((id): id is string => Boolean(id))
  }

  private toRootMaterial(root: BomMaterialExcelPreviewNode): Pick<BomMaterialItem, 'itemNumber' | 'version'> {
    return {
      itemNumber: root.itemNumber,
      version: root.version
    }
  }

  private scopeWhere(scope: BomDocumentScope): FindOptionsWhere<BomMaterialItem> {
    const where: FindOptionsWhere<BomMaterialItem> = {
      tenantId: scope.tenantId
    }
    if (scope.organizationId !== undefined) {
      where.organizationId = scope.organizationId ?? IsNull()
    }
    return where
  }
}

function buildColumnMappings(headerRow: unknown[]): ColumnMapping[] {
  const mappings: ColumnMapping[] = []
  const headerOccurrence = new Map<string, number>()

  headerRow.forEach((cell, columnIndex) => {
    const header = normalizeHeader(cell)
    if (!header) {
      return
    }
    const occurrence = (headerOccurrence.get(header) ?? 0) + 1
    headerOccurrence.set(header, occurrence)
    const field = resolveFieldByHeader(header, occurrence)
    if (!field) {
      return
    }
    mappings.push({ columnIndex, header, field })
  })

  return mappings
}

function resolveFieldByHeader(header: string, occurrence: number): keyof BomMaterialItem | undefined {
  let count = 0
  for (const definition of BOM_MATERIAL_EXCEL_HEADER_DEFINITIONS) {
    if (normalizeHeader(definition.header) !== header) {
      continue
    }
    count += 1
    if (count === occurrence) {
      return definition.field
    }
  }
  return undefined
}

function findHeaderRowIndex(rows: unknown[][]) {
  return rows.findIndex((row) => {
    const headers = new Set(row.map(normalizeHeader).filter(Boolean))
    return [...REQUIRED_HEADERS].every((header) => headers.has(header))
  })
}

function buildPreviewTree(rows: Array<DeepPartial<BomMaterialItem>>, errors: string[]) {
  const roots: BomMaterialExcelPreviewNode[] = []
  const stack = new Map<number, BomMaterialExcelPreviewNode>()

  rows.forEach((row, index) => {
    const structureLevel = typeof row.structureLevel === 'number' ? row.structureLevel : 0
    const node: BomMaterialExcelPreviewNode = {
      rowIndex: index + 1,
      structureLevel,
      itemNumber: row.itemNumber,
      name: row.name,
      chineseDescription: row.chineseDescription,
      quantity: row.quantity,
      unit: row.unit,
      version: row.version,
      referenceDesignator: row.referenceDesignator,
      materialType: row.materialType,
      status: row.status,
      children: []
    }
    const parent = findParentByLevel(stack, structureLevel)
    if (parent) {
      parent.children.push(node)
    } else {
      roots.push(node)
      if (structureLevel > 0) {
        errors.push(`第 ${index + 1} 条数据结构级别为 ${structureLevel}，未找到上级节点`)
      }
    }
    stack.set(structureLevel, node)
    for (const level of [...stack.keys()]) {
      if (level > structureLevel) {
        stack.delete(level)
      }
    }
  })

  return roots
}

function findParentByLevel<T>(stack: Map<number, T>, structureLevel: number) {
  for (let level = structureLevel - 1; level >= 0; level -= 1) {
    const parent = stack.get(level)
    if (parent) {
      return parent
    }
  }
  return null
}

function parseStructureLevel(value: string, sourceRowNumber: number, errors: string[]) {
  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed) || parsed < 0) {
    errors.push(`第 ${sourceRowNumber} 行结构级别无效：${value}`)
    return 0
  }
  return parsed
}

function normalizeCellValue(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  const normalized = String(value).replace(/\u00a0/g, ' ').trim()
  return normalized ? normalized : undefined
}

function normalizeHeader(value: unknown) {
  return normalizeCellValue(value)?.replace(/\s+/g, ' ') ?? ''
}

function normalizeFileName(value: unknown) {
  return normalizeBomUploadFileName(value)
}

function emptyDuplicatePreview(): BomMaterialExcelDuplicatePreview {
  return {
    exists: false,
    rootIds: [],
    count: 0,
    replacedItemCount: 0
  }
}
