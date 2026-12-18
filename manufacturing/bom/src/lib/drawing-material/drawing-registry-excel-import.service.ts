import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Workbook } from 'exceljs'
import { IsNull, type Repository } from 'typeorm'
import * as XLSX from 'xlsx'
import { normalizeBomUploadFileName } from '../bom-file-name'
import {
  DrawingRegistryExcelImport,
  type DrawingRegistryExcelImportCategoryPlan,
  type DrawingRegistryExcelImportCategoryResult,
  type DrawingRegistryExcelImportDifference,
  type DrawingRegistryExcelImportPlan,
  type DrawingRegistryExcelImportResult,
  type DrawingRegistryExcelImportRow,
  type DrawingRegistryExcelImportSource
} from './drawing-registry-excel-import.entity'
import { DrawingRegistryService } from './drawing-registry.service'
import type {
  DrawingNormalizedValue,
  DrawingRegistryAttributeInput,
  DrawingRegistryRule,
  DrawingRegistryValidationIssue,
  DrawingScope
} from './drawing-material.types'

const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_ROWS = 2_000
const CATEGORY_CODE_PATTERN = /^[a-z][a-z0-9_]*$/
const ATTRIBUTE_CODE_PATTERN = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/
const COMPONENT_TYPE_PATTERN = /^[a-z][a-z0-9_]*$/
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const VALUE_TYPES = new Set<DrawingNormalizedValue['kind']>([
  'string',
  'number',
  'boolean',
  'enum',
  'dimension',
  'tolerance',
  'object',
  'list'
])
const RULE_TYPES = new Set(['unit_conversion', 'enum_mapping', 'compare', 'count', 'sum', 'derive'])

const IMPORT_HEADERS = [
  'category_code',
  'category_name',
  'category_description',
  'classification_hints',
  'requested_version',
  'operation',
  'attribute_code',
  'attribute_label',
  'attribute_description',
  'value_type',
  'cardinality',
  'component_type',
  'default_unit',
  'allowed_units',
  'required',
  'active',
  'aliases',
  'enum_values_json',
  'rules_json',
  'precise_location',
  'image_lookup_method'
] as const

const REQUIRED_HEADERS = [
  'category_code',
  'operation',
  'attribute_code',
  'attribute_label',
  'value_type',
  'cardinality',
  'required',
  'active'
] as const

type ImportHeader = typeof IMPORT_HEADERS[number]
type RawImportRow = Record<ImportHeader, string>

export interface DrawingRegistryExcelPreviewDto {
  code: 'drawing_registry_excel_previewed'
  previewId: string
  status: 'previewed'
  fileName: string
  canApply: boolean
  categoryCount: number
  rowCount: number
  counts: {
    categoriesAdded: number
    categoriesUpdated: number
    attributesAdded: number
    attributesUpdated: number
    attributesDeprecated: number
    unchanged: number
    blockingIssues: number
    warnings: number
  }
  categories: Array<{
    categoryCode: string
    requestedVersion?: string
    existing: boolean
    changeCount: number
  }>
  differences: DrawingRegistryExcelImportDifference[]
  blockingIssues: DrawingRegistryValidationIssue[]
  warnings: DrawingRegistryValidationIssue[]
  nextAction: string
}

export interface DrawingRegistryExcelApplyDto {
  code: 'drawing_registry_excel_draft_applied'
  previewId: string
  status: 'validated' | 'needs_review'
  categoryCount: number
  appliedCount: number
  skippedCount: number
  categories: Array<{
    categoryCode: string
    version: string
    revision: number
    status: 'validated' | 'needs_review'
    errors: number
    warnings: number
  }>
  blockingIssues: DrawingRegistryValidationIssue[]
  nextAction: string
}

@Injectable()
export class DrawingRegistryExcelImportService {
  constructor(
    @InjectRepository(DrawingRegistryExcelImport)
    private readonly importRepository: Repository<DrawingRegistryExcelImport>,
    private readonly registryService: DrawingRegistryService
  ) {}

  async createTemplate(locale?: string | null): Promise<{ buffer: Buffer; fileName: string }> {
    const zh = locale?.toLowerCase().startsWith('zh') ?? true
    const workbook = new Workbook()
    workbook.creator = '@xpert-ai/plugin-bom'
    workbook.created = new Date()
    const instructions = workbook.addWorksheet('Instructions', { views: [{ state: 'frozen', ySplit: 1 }] })
    instructions.columns = [{ width: 28 }, { width: 110 }]
    instructions.addRow(zh ? ['项目', '说明'] : ['Item', 'Description'])
    const instructionRows = zh
      ? [
          ['流程', '上传 → 预检差异 → 生成草稿 → 校验 → 在工作台人工发布。导入不会自动发布。'],
          ['工作表', '只编辑 Attributes。每行一个属性，可跨多个类别批量维护。'],
          ['operation', 'upsert 新增/更新属性；deprecate 停用已有属性。缺失的行不会被自动删除。'],
          ['列表字段', 'classification_hints、allowed_units、aliases 使用英文竖线 | 分隔。'],
          ['JSON 字段', 'enum_values_json 与 rules_json 必须是 JSON 数组；无值时留空或填 []。'],
          ['现有类别', '类别名称和描述不是版本化字段，导入时仅作为参考；属性变更只进入草稿。'],
          ['新类别', 'category_name 必填；类别会以 inactive 创建，版本为 0.1.0 草稿。']
        ]
      : [
          ['Flow', 'Upload → preview differences → create drafts → validate → publish manually in Workbench. Import never publishes.'],
          ['Worksheet', 'Edit Attributes only. Use one row per attribute; multiple categories are supported.'],
          ['operation', 'upsert adds/updates; deprecate disables an existing attribute. Missing rows are never implicitly deleted.'],
          ['List fields', 'Separate classification_hints, allowed_units and aliases with |.'],
          ['JSON fields', 'enum_values_json and rules_json must be JSON arrays; leave blank or use [] when empty.'],
          ['Existing categories', 'Category name and description are informational because they are not versioned; attribute changes go to drafts only.'],
          ['New categories', 'category_name is required; the category is created inactive with a 0.1.0 draft.']
        ]
    instructions.addRows(instructionRows)
    styleHeader(instructions.getRow(1))

    const sheet = workbook.addWorksheet('Attributes', {
      views: [{ state: 'frozen', ySplit: 1 }],
      properties: { defaultRowHeight: 20 }
    })
    sheet.addRow([...IMPORT_HEADERS])
    styleHeader(sheet.getRow(1))
    sheet.autoFilter = { from: 'A1', to: 'U1' }
    sheet.columns = IMPORT_HEADERS.map((header) => ({
      key: header,
      width: columnWidth(header)
    }))
    for (let row = 2; row <= 2_001; row += 1) {
      sheet.getCell(`F${row}`).dataValidation = {
        type: 'list',
        allowBlank: false,
        formulae: ['"upsert,deprecate"']
      }
      sheet.getCell(`J${row}`).dataValidation = {
        type: 'list',
        allowBlank: false,
        formulae: ['"string,number,boolean,enum,dimension,tolerance,object,list"']
      }
      sheet.getCell(`K${row}`).dataValidation = {
        type: 'list',
        allowBlank: false,
        formulae: ['"single,repeatable"']
      }
      for (const column of ['O', 'P']) {
        sheet.getCell(`${column}${row}`).dataValidation = {
          type: 'list',
          allowBlank: false,
          formulae: ['"TRUE,FALSE"']
        }
      }
    }
    const example = workbook.addWorksheet('Example')
    example.addRow([...IMPORT_HEADERS])
    example.addRow([
      'custom_fastener',
      zh ? '自定义紧固件' : 'Custom fastener',
      '',
      zh ? '螺栓|紧固件' : 'bolt|fastener',
      '0.1.0',
      'upsert',
      'nominal_diameter',
      zh ? '公称直径' : 'Nominal diameter',
      '',
      'dimension',
      'single',
      '',
      'mm',
      'mm|cm',
      'TRUE',
      'TRUE',
      zh ? '直径|规格' : 'diameter|size',
      '[]',
      '[]',
      zh ? '主视图尺寸标注' : 'main-view dimension callout',
      zh ? '查看尺寸线与引出标注' : 'inspect dimension and leader callouts'
    ])
    styleHeader(example.getRow(1))
    example.columns = IMPORT_HEADERS.map((header) => ({ key: header, width: columnWidth(header) }))
    return {
      buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
      fileName: zh ? '图纸物料画像导入模板.xlsx' : 'drawing-material-profile-import-template.xlsx'
    }
  }

  async preview(
    scope: DrawingScope,
    file: { buffer: Buffer; originalname?: string },
    source: DrawingRegistryExcelImportSource
  ): Promise<DrawingRegistryExcelPreviewDto> {
    assertWorkbookFile(file)
    const fileName = normalizeBomUploadFileName(file.originalname, 'drawing-material-profile.xlsx')
    const parsed = parseWorkbook(file.buffer)
    const plan = await this.buildPlan(scope, parsed.rows, parsed.issues)
    const saved = await this.importRepository.save(
      this.importRepository.create({
        ...scopeEntity(scope),
        createdById: scope.userId,
        source,
        status: 'previewed',
        fileName,
        fileHash: createHash('sha256').update(file.buffer).digest('hex'),
        plan
      })
    )
    return toPreviewDto(saved)
  }

  async apply(
    scope: DrawingScope,
    previewId: string,
    changeSummary: string
  ): Promise<DrawingRegistryExcelApplyDto> {
    const id = requireText(previewId, 'previewId')
    const summary = requireText(changeSummary, 'changeSummary', 500)
    const current = await this.importRepository.findOne({ where: { ...scopeWhere(scope), id } })
    if (!current) throw new Error('Drawing Registry Excel preview was not found')
    if (current.status === 'applied' && current.result) return toApplyDto(current)
    if (current.status === 'applying') throw new Error('Drawing Registry Excel import is already applying')
    if (current.status !== 'previewed') throw new Error('Create a new Excel preview before applying')
    if (current.plan.blockingIssues.length) {
      throw new Error(`Excel preview has ${current.plan.blockingIssues.length} blocking issue(s)`)
    }
    const claimed = await this.importRepository.update(
      { ...scopeWhere(scope), id, status: 'previewed' },
      { status: 'applying', errorCode: undefined, errorMessage: undefined }
    )
    if (claimed.affected !== 1) throw new Error('Drawing Registry Excel preview changed; refresh before applying')

    try {
      await this.assertFresh(scope, current.plan)
      const result = await this.applyPlan(scope, current.plan, summary)
      current.status = 'applied'
      current.result = result
      current.appliedById = scope.userId
      current.appliedAt = new Date()
      current.errorCode = undefined
      current.errorMessage = undefined
      await this.importRepository.save(current)
      return toApplyDto(current)
    } catch (error) {
      current.status = 'failed'
      current.errorCode = error instanceof StaleExcelPreviewError ? 'stale_preview' : 'apply_failed'
      current.errorMessage = safeError(error)
      await this.importRepository.save(current)
      throw error
    }
  }

  private async buildPlan(
    scope: DrawingScope,
    parsedRows: ParsedRow[],
    parseIssues: DrawingRegistryValidationIssue[]
  ): Promise<DrawingRegistryExcelImportPlan> {
    const blockingIssues = [...parseIssues]
    const warnings: DrawingRegistryValidationIssue[] = []
    const differences: DrawingRegistryExcelImportDifference[] = []
    const categories: DrawingRegistryExcelImportCategoryPlan[] = []
    const grouped = groupParsedRows(parsedRows, blockingIssues)

    for (const group of grouped.values()) {
      const baseline = await this.registryService.getImportBaseline(scope, group.categoryCode)
      const existing = Boolean(baseline.category)
      const categoryName = group.categoryName || baseline.category?.name || ''
      if (!existing && !categoryName) {
        blockingIssues.push(issue(
          'missing_category_name',
          `New category '${group.categoryCode}' requires category_name`
        ))
      }
      if (!existing && group.requestedVersion && group.requestedVersion !== '0.1.0') {
        blockingIssues.push(issue(
          'invalid_new_category_version',
          `New category '${group.categoryCode}' must use version 0.1.0`
        ))
      }
      if (existing) {
        const ignoredFields = [
          group.categoryName && group.categoryName !== baseline.category?.name ? 'category_name' : undefined,
          group.categoryDescription && group.categoryDescription !== baseline.category?.description
            ? 'category_description'
            : undefined
        ].filter((field): field is string => Boolean(field))
        if (ignoredFields.length) {
          warnings.push(warning(
            'category_metadata_ignored',
            `Existing category '${group.categoryCode}' metadata is informational and will not bypass draft versioning: ${ignoredFields.join(', ')}`
          ))
        }
        const currentHints = baseline.draft?.classificationHints ?? baseline.category?.classificationHints ?? []
        if (
          group.classificationHints.length
          && stableJson(group.classificationHints) !== stableJson(currentHints)
        ) {
          differences.push({
            type: 'category_update',
            categoryCode: group.categoryCode,
            changedFields: ['classification_hints']
          })
        }
      }
      const baselineByCode = new Map(baseline.definitions.map((definition) => [definition.code, definition]))
      for (const row of group.rows) {
        const existingDefinition = baselineByCode.get(row.attributeCode)
        if (row.operation === 'deprecate') {
          if (!existingDefinition) {
            blockingIssues.push(issue(
              'attribute_not_found',
              `Row ${row.rowNumber}: cannot deprecate missing attribute '${row.attributeCode}'`,
              row.attributeCode
            ))
          } else {
            differences.push({
              type: existingDefinition.active ? 'attribute_deprecate' : 'unchanged',
              categoryCode: group.categoryCode,
              attributeCode: row.attributeCode,
              rowNumber: row.rowNumber
            })
          }
          continue
        }
        if (!row.attribute) continue
        try {
          this.registryService.validateAttributeInput(row.attribute)
        } catch (error) {
          blockingIssues.push(issue(
            'invalid_attribute',
            `Row ${row.rowNumber}: ${safeError(error)}`,
            row.attributeCode
          ))
          continue
        }
        if (!existingDefinition) {
          differences.push({
            type: 'attribute_add',
            categoryCode: group.categoryCode,
            attributeCode: row.attributeCode,
            rowNumber: row.rowNumber
          })
          continue
        }
        const changedFields = attributeChangedFields(existingDefinition, row.attribute)
        differences.push({
          type: changedFields.length ? 'attribute_update' : 'unchanged',
          categoryCode: group.categoryCode,
          attributeCode: row.attributeCode,
          changedFields: changedFields.length ? changedFields : undefined,
          rowNumber: row.rowNumber
        })
      }
      if (!existing) differences.unshift({ type: 'category_add', categoryCode: group.categoryCode })
      categories.push({
        categoryCode: group.categoryCode,
        categoryName,
        categoryDescription: group.categoryDescription,
        classificationHints: group.classificationHints,
        requestedVersion: group.requestedVersion,
        existing,
        baselineActiveVersion: baseline.category?.activeVersion,
        baselineDraftVersion: baseline.draft?.version,
        baselineDraftRevision: baseline.draft?.revision,
        rows: group.rows
      })
    }
    const actionable = differences.some((difference) => difference.type !== 'unchanged')
    if (!actionable && !blockingIssues.length) {
      blockingIssues.push(issue('no_changes', 'The workbook contains no Registry changes'))
    }
    return {
      categories,
      differences,
      blockingIssues,
      warnings,
      rowCount: parsedRows.length
    }
  }

  private async assertFresh(scope: DrawingScope, plan: DrawingRegistryExcelImportPlan): Promise<void> {
    for (const categoryPlan of plan.categories) {
      const current = await this.registryService.getImportBaseline(scope, categoryPlan.categoryCode)
      if (!categoryPlan.existing) {
        if (current.category) throw new StaleExcelPreviewError(categoryPlan.categoryCode)
        continue
      }
      if (
        !current.category
        || current.category.activeVersion !== categoryPlan.baselineActiveVersion
        || current.draft?.version !== categoryPlan.baselineDraftVersion
        || current.draft?.revision !== categoryPlan.baselineDraftRevision
      ) {
        throw new StaleExcelPreviewError(categoryPlan.categoryCode)
      }
    }
  }

  private async applyPlan(
    scope: DrawingScope,
    plan: DrawingRegistryExcelImportPlan,
    changeSummary: string
  ): Promise<DrawingRegistryExcelImportResult> {
    const results: DrawingRegistryExcelImportCategoryResult[] = []
    let appliedCount = 0
    let skippedCount = 0
    for (const categoryPlan of plan.categories) {
      if (!categoryPlan.existing) {
        await this.registryService.createCategory(scope, {
          code: categoryPlan.categoryCode,
          name: categoryPlan.categoryName,
          description: categoryPlan.categoryDescription,
          classificationHints: categoryPlan.classificationHints
        })
      } else {
        await this.registryService.createDraft(scope, categoryPlan.categoryCode, categoryPlan.requestedVersion)
      }
      let baseline = await this.registryService.getImportBaseline(scope, categoryPlan.categoryCode)
      const draft = baseline.draft
      if (!draft) throw new Error(`Registry draft for '${categoryPlan.categoryCode}' was not created`)
      let revision = draft.revision
      const byCode = new Map(baseline.definitions.map((definition) => [definition.code, definition]))
      if (
        categoryPlan.existing
        && categoryPlan.classificationHints.length
        && stableJson(categoryPlan.classificationHints) !== stableJson(draft.classificationHints)
      ) {
        const updatedDraft = await this.registryService.updateDraftClassificationHints(
          scope,
          categoryPlan.categoryCode,
          draft.version,
          revision,
          categoryPlan.classificationHints
        )
        revision = updatedDraft.revision
        appliedCount += 1
      }
      for (const row of categoryPlan.rows) {
        const existing = byCode.get(row.attributeCode)
        if (row.operation === 'deprecate') {
          if (!existing?.active) {
            skippedCount += 1
            continue
          }
          const changed = await this.registryService.deprecateAttribute(
            scope,
            categoryPlan.categoryCode,
            draft.version,
            revision,
            requireId(existing.id, 'attribute')
          )
          revision = changed.revision
          byCode.set(row.attributeCode, changed.definition)
          appliedCount += 1
          continue
        }
        if (!row.attribute) throw new Error(`Row ${row.rowNumber} has no attribute definition`)
        if (existing && !attributeChangedFields(existing, row.attribute).length) {
          skippedCount += 1
          continue
        }
        const changed = await this.registryService.upsertAttribute(
          scope,
          categoryPlan.categoryCode,
          draft.version,
          revision,
          { ...row.attribute, id: existing?.id }
        )
        revision = changed.revision
        byCode.set(row.attributeCode, changed.definition)
        appliedCount += 1
      }
      const validation = await this.registryService.validateDraft(
        scope,
        categoryPlan.categoryCode,
        draft.version
      )
      results.push({
        categoryCode: categoryPlan.categoryCode,
        version: draft.version,
        revision,
        status: validation.valid ? 'validated' : 'needs_review',
        errors: validation.errors,
        warnings: validation.warnings,
        issues: validation.issues
      })
      baseline = await this.registryService.getImportBaseline(scope, categoryPlan.categoryCode)
      if (baseline.draft) results[results.length - 1].revision = baseline.draft.revision
    }
    return {
      status: results.every((result) => result.status === 'validated') ? 'validated' : 'needs_review',
      changeSummary,
      categories: results,
      appliedCount,
      skippedCount
    }
  }
}

class StaleExcelPreviewError extends Error {
  constructor(categoryCode: string) {
    super(`Registry category '${categoryCode}' changed after preview; upload the workbook again`)
  }
}

interface ParsedRowGroup {
  categoryCode: string
  categoryName: string
  categoryDescription?: string
  classificationHints: string[]
  requestedVersion?: string
  rows: DrawingRegistryExcelImportRow[]
}

interface ParsedRow {
  categoryCode: string
  categoryName: string
  categoryDescription?: string
  classificationHints: string[]
  requestedVersion?: string
  row: DrawingRegistryExcelImportRow
}

function parseWorkbook(buffer: Buffer): {
  rows: ParsedRow[]
  issues: DrawingRegistryValidationIssue[]
} {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false })
  const sheetName = workbook.SheetNames.find((name) => name.trim().toLowerCase() === 'attributes')
  if (!sheetName) return { rows: [], issues: [issue('missing_sheet', "Workbook requires an 'Attributes' sheet")] }
  const sheet = workbook.Sheets[sheetName]
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: false })
  if (!matrix.length) return { rows: [], issues: [issue('missing_header', 'Attributes sheet is empty')] }
  const headers = matrix[0].map((value) => normalizeHeader(value))
  const missing = REQUIRED_HEADERS.filter((required) => !headers.includes(required))
  const issues: DrawingRegistryValidationIssue[] = missing.map((header) =>
    issue('missing_header', `Attributes sheet is missing required column '${header}'`)
  )
  if (matrix.length - 1 > MAX_ROWS) {
    issues.push(issue('too_many_rows', `Attributes sheet supports at most ${MAX_ROWS} data rows`))
  }
  const rows: ParsedRow[] = []
  for (let index = 1; index < Math.min(matrix.length, MAX_ROWS + 1); index += 1) {
    const values = matrix[index]
    if (values.every((value) => !cellText(value))) continue
    const record = Object.fromEntries(
      IMPORT_HEADERS.map((header) => {
        const column = headers.indexOf(header)
        return [header, column >= 0 ? cellText(values[column]) : '']
      })
    ) as RawImportRow
    const parsed = parseRow(record, index + 1, issues)
    if (parsed) rows.push(parsed)
  }
  if (!rows.length && !issues.length) issues.push(issue('empty_workbook', 'Attributes sheet contains no data rows'))
  return { rows, issues }
}

function parseRow(
  raw: RawImportRow,
  rowNumber: number,
  issues: DrawingRegistryValidationIssue[]
): ParsedRow | undefined {
  const categoryCode = raw.category_code.trim().toLowerCase()
  const attributeCode = raw.attribute_code.trim().toLowerCase()
  const operation = (raw.operation.trim().toLowerCase() || 'upsert') as 'upsert' | 'deprecate'
  let valid = true
  const add = (code: string, message: string, attribute?: string) => {
    issues.push(issue(code, `Row ${rowNumber}: ${message}`, attribute))
    valid = false
  }
  if (!CATEGORY_CODE_PATTERN.test(categoryCode)) add('invalid_category_code', `invalid category_code '${raw.category_code}'`)
  if (!ATTRIBUTE_CODE_PATTERN.test(attributeCode)) add('invalid_attribute_code', `invalid attribute_code '${raw.attribute_code}'`)
  if (operation !== 'upsert' && operation !== 'deprecate') add('invalid_operation', "operation must be 'upsert' or 'deprecate'")
  const requestedVersion = optionalText(raw.requested_version)
  if (requestedVersion && !SEMVER_PATTERN.test(requestedVersion)) add('invalid_version', `invalid requested_version '${requestedVersion}'`)
  const common = {
    categoryCode,
    categoryName: raw.category_name.trim(),
    categoryDescription: optionalText(raw.category_description),
    classificationHints: splitList(raw.classification_hints),
    requestedVersion
  }
  if (operation === 'deprecate') {
    return valid
      ? { ...common, row: { rowNumber, operation, attributeCode } }
      : undefined
  }
  const valueType = raw.value_type.trim().toLowerCase() as DrawingNormalizedValue['kind']
  const cardinality = raw.cardinality.trim().toLowerCase() as 'single' | 'repeatable'
  const componentType = optionalText(raw.component_type)?.toLowerCase()
  if (!raw.attribute_label.trim()) add('missing_attribute_label', 'attribute_label is required', attributeCode)
  if (!VALUE_TYPES.has(valueType)) add('invalid_value_type', `unsupported value_type '${raw.value_type}'`, attributeCode)
  if (cardinality !== 'single' && cardinality !== 'repeatable') {
    add('invalid_cardinality', "cardinality must be 'single' or 'repeatable'", attributeCode)
  }
  if (cardinality === 'repeatable' && (!componentType || !COMPONENT_TYPE_PATTERN.test(componentType))) {
    add('invalid_component_type', 'repeatable attributes require a valid component_type', attributeCode)
  }
  const required = parseBoolean(raw.required)
  const active = parseBoolean(raw.active)
  if (required === undefined) add('invalid_required', "required must be TRUE or FALSE", attributeCode)
  if (active === undefined) add('invalid_active', "active must be TRUE or FALSE", attributeCode)
  const enumValues = parseJsonArray<{ code: string; labels: string[] }>(
    raw.enum_values_json,
    'enum_values_json',
    rowNumber,
    issues
  )
  const rules = parseJsonArray<DrawingRegistryRule>(raw.rules_json, 'rules_json', rowNumber, issues)
  if (enumValues === undefined || rules === undefined) valid = false
  if (enumValues?.some((item) => !isRecord(item) || typeof item.code !== 'string' || !Array.isArray(item.labels))) {
    add('invalid_enum_values', 'enum_values_json items require code and labels[]', attributeCode)
  }
  if (rules?.some((rule) => !isRecord(rule) || typeof rule.type !== 'string' || !RULE_TYPES.has(rule.type))) {
    add('invalid_rules', 'rules_json contains an unsupported rule type', attributeCode)
  }
  if (!valid) return undefined
  return {
    ...common,
    row: {
      rowNumber,
      operation,
      attributeCode,
      attribute: {
        code: attributeCode,
        label: raw.attribute_label.trim(),
        description: optionalText(raw.attribute_description),
        preciseLocation: optionalText(raw.precise_location),
        imageLookupMethod: optionalText(raw.image_lookup_method),
        valueType,
        cardinality,
        componentType: cardinality === 'repeatable' ? componentType : undefined,
        defaultUnit: optionalText(raw.default_unit),
        allowedUnits: splitList(raw.allowed_units),
        required: required!,
        active: active!,
        aliases: splitList(raw.aliases),
        enumValues: enumValues?.length ? enumValues : undefined,
        rules: rules ?? [],
        origin: 'local'
      }
    }
  }
}

function groupParsedRows(
  rows: ParsedRow[],
  issues: DrawingRegistryValidationIssue[]
): Map<string, ParsedRowGroup> {
  const grouped = new Map<string, ParsedRowGroup>()
  const seen = new Set<string>()
  for (const parsed of rows) {
    const duplicateKey = `${parsed.categoryCode}\u0000${parsed.row.attributeCode}`
    if (seen.has(duplicateKey)) {
      issues.push(issue(
        'duplicate_attribute_row',
        `Row ${parsed.row.rowNumber}: duplicate attribute '${parsed.row.attributeCode}' in '${parsed.categoryCode}'`,
        parsed.row.attributeCode
      ))
      continue
    }
    seen.add(duplicateKey)
    const current = grouped.get(parsed.categoryCode)
    if (!current) {
      grouped.set(parsed.categoryCode, {
        categoryCode: parsed.categoryCode,
        categoryName: parsed.categoryName,
        categoryDescription: parsed.categoryDescription,
        classificationHints: parsed.classificationHints,
        requestedVersion: parsed.requestedVersion,
        rows: [parsed.row]
      })
      continue
    }
    if (
      (parsed.categoryName && current.categoryName && parsed.categoryName !== current.categoryName)
      || (
        parsed.categoryDescription
        && current.categoryDescription
        && parsed.categoryDescription !== current.categoryDescription
      )
      || (parsed.requestedVersion && current.requestedVersion && parsed.requestedVersion !== current.requestedVersion)
      || (
        parsed.classificationHints.length > 0
        && current.classificationHints.length > 0
        && JSON.stringify(parsed.classificationHints) !== JSON.stringify(current.classificationHints)
      )
    ) {
      issues.push(issue(
        'inconsistent_category_metadata',
        `Row ${parsed.row.rowNumber}: category metadata differs from earlier rows for '${parsed.categoryCode}'`
      ))
    }
    if (!current.categoryName) current.categoryName = parsed.categoryName
    if (!current.categoryDescription) current.categoryDescription = parsed.categoryDescription
    if (!current.requestedVersion) current.requestedVersion = parsed.requestedVersion
    if (!current.classificationHints.length) current.classificationHints = parsed.classificationHints
    current.rows.push(parsed.row)
  }
  return grouped
}

function attributeChangedFields(
  current: {
    label: string
    description?: string
    preciseLocation?: string
    imageLookupMethod?: string
    valueType: DrawingNormalizedValue['kind']
    cardinality: 'single' | 'repeatable'
    componentType?: string
    defaultUnit?: string
    allowedUnits: string[]
    required: boolean
    active: boolean
    aliases: string[]
    enumValues?: { code: string; labels: string[] }[]
    rules: DrawingRegistryRule[]
    ontologyPropertyCode?: string
  },
  next: DrawingRegistryAttributeInput
): string[] {
  const fields = [
    'label',
    'description',
    'preciseLocation',
    'imageLookupMethod',
    'valueType',
    'cardinality',
    'componentType',
    'defaultUnit',
    'allowedUnits',
    'required',
    'active',
    'aliases',
    'enumValues',
    'rules',
    'ontologyPropertyCode'
  ] as const
  return fields.filter((field) => stableJson(current[field]) !== stableJson(next[field]))
}

function toPreviewDto(entity: DrawingRegistryExcelImport): DrawingRegistryExcelPreviewDto {
  const plan = entity.plan
  const counts = {
    categoriesAdded: plan.differences.filter((item) => item.type === 'category_add').length,
    categoriesUpdated: plan.differences.filter((item) => item.type === 'category_update').length,
    attributesAdded: plan.differences.filter((item) => item.type === 'attribute_add').length,
    attributesUpdated: plan.differences.filter((item) => item.type === 'attribute_update').length,
    attributesDeprecated: plan.differences.filter((item) => item.type === 'attribute_deprecate').length,
    unchanged: plan.differences.filter((item) => item.type === 'unchanged').length,
    blockingIssues: plan.blockingIssues.length,
    warnings: plan.warnings.length
  }
  return {
    code: 'drawing_registry_excel_previewed',
    previewId: requireId(entity.id, 'Excel import preview'),
    status: 'previewed',
    fileName: entity.fileName,
    canApply: plan.blockingIssues.length === 0,
    categoryCount: plan.categories.length,
    rowCount: plan.rowCount,
    counts,
    categories: plan.categories.slice(0, 50).map((category) => ({
      categoryCode: category.categoryCode,
      requestedVersion: category.requestedVersion ?? category.baselineDraftVersion,
      existing: category.existing,
      changeCount: plan.differences.filter(
        (difference) => difference.categoryCode === category.categoryCode && difference.type !== 'unchanged'
      ).length
    })),
    differences: plan.differences.slice(0, 100),
    blockingIssues: plan.blockingIssues.slice(0, 50),
    warnings: plan.warnings.slice(0, 50),
    nextAction: plan.blockingIssues.length
      ? 'Fix the listed workbook issues and preview again.'
      : 'Apply this preview to create or update Registry drafts and run validation.'
  }
}

function toApplyDto(entity: DrawingRegistryExcelImport): DrawingRegistryExcelApplyDto {
  const result = entity.result
  if (!result) throw new Error('Drawing Registry Excel import result is unavailable')
  const blockingIssues = result.categories.flatMap((category) =>
    category.issues.filter((item) => item.severity === 'error')
  ).slice(0, 50)
  return {
    code: 'drawing_registry_excel_draft_applied',
    previewId: requireId(entity.id, 'Excel import preview'),
    status: result.status,
    categoryCount: result.categories.length,
    appliedCount: result.appliedCount,
    skippedCount: result.skippedCount,
    categories: result.categories.slice(0, 50).map((category) => ({
      categoryCode: category.categoryCode,
      version: category.version,
      revision: category.revision,
      status: category.status,
      errors: category.errors,
      warnings: category.warnings
    })),
    blockingIssues,
    nextAction: result.status === 'validated'
      ? 'Review and publish the validated drafts manually in Drawing Material Workbench.'
      : 'Resolve validation issues in Drawing Material Workbench, validate again, then publish manually.'
  }
}

function assertWorkbookFile(file: { buffer: Buffer; originalname?: string }): void {
  if (!Buffer.isBuffer(file.buffer) || !file.buffer.length) throw new Error('Excel file is empty')
  if (file.buffer.length > MAX_FILE_BYTES) throw new Error('Excel file exceeds the 10 MB limit')
  const fileName = file.originalname?.trim()
  if (fileName && !fileName.toLowerCase().endsWith('.xlsx')) {
    throw new Error('Only .xlsx Drawing Registry profile workbooks are supported')
  }
}

function parseJsonArray<T>(
  value: string,
  field: string,
  rowNumber: number,
  issues: DrawingRegistryValidationIssue[]
): T[] | undefined {
  if (!value.trim()) return []
  try {
    const parsed: unknown = JSON.parse(value)
    if (!Array.isArray(parsed)) throw new Error('must be a JSON array')
    return parsed as T[]
  } catch (error) {
    issues.push(issue('invalid_json', `Row ${rowNumber}: ${field} ${safeError(error)}`))
    return undefined
  }
}

function issue(code: string, message: string, attributeCode?: string): DrawingRegistryValidationIssue {
  return { severity: 'error', code, message, attributeCode }
}

function warning(code: string, message: string, attributeCode?: string): DrawingRegistryValidationIssue {
  return { severity: 'warning', code, message, attributeCode }
}

function normalizeHeader(value: unknown): string {
  return cellText(value).trim().toLowerCase().replace(/[\s-]+/g, '_')
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  return String(value).trim()
}

function splitList(value: string): string[] {
  return [...new Set(value.split('|').map((item) => item.trim()).filter(Boolean))]
}

function optionalText(value: string): string | undefined {
  return value.trim() || undefined
}

function parseBoolean(value: string): boolean | undefined {
  const normalized = value.trim().toLowerCase()
  if (['true', '1', 'yes', 'y', '是'].includes(normalized)) return true
  if (['false', '0', 'no', 'n', '否'].includes(normalized)) return false
  return undefined
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return JSON.stringify(value)
  if (value && typeof value === 'object') {
    return JSON.stringify(
      Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)))
    )
  }
  return JSON.stringify(value ?? null)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function requireText(value: string | undefined, field: string, maxLength = 200): string {
  const text = value?.trim()
  if (!text) throw new Error(`${field} is required`)
  if (text.length > maxLength) throw new Error(`${field} exceeds ${maxLength} characters`)
  return text
}

function requireId(id: string | undefined, label: string): string {
  if (!id) throw new Error(`${label} id is missing`)
  return id
}

function safeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function scopeEntity(scope: DrawingScope) {
  return { tenantId: scope.tenantId, organizationId: scope.organizationId }
}

function scopeWhere(scope: DrawingScope) {
  return {
    tenantId: scope.tenantId ?? IsNull(),
    organizationId: scope.organizationId ?? IsNull()
  }
}

function styleHeader(row: import('exceljs').Row): void {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F766E' } }
  row.alignment = { vertical: 'middle', horizontal: 'center' }
}

function columnWidth(header: ImportHeader): number {
  if (['category_description', 'attribute_description', 'precise_location', 'image_lookup_method'].includes(header)) return 28
  if (['enum_values_json', 'rules_json'].includes(header)) return 34
  if (['classification_hints', 'allowed_units', 'aliases'].includes(header)) return 24
  return Math.max(14, header.length + 2)
}
