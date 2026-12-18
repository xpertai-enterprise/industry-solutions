import { Injectable } from '@nestjs/common'
import { Workbook, type Row, type Worksheet } from 'exceljs'
import * as XLSX from 'xlsx'
import type {
  QuickQuotationFactValue,
  QuickCostingLineDto,
  QuickCostingRevisionDto,
  QuickQuotationProjectDetailDto,
  QuickQuotationRevisionDto,
  QuickQuotationScope,
  QuickQuoteFeatureConfirmationPolicy,
  QuickQuoteFeatureMatchMode,
  QuickQuoteFeatureMissingPolicy,
  QuickQuoteFeatureSourceKind,
  SuperBomFeatureValueType,
  SuperBomNodeType,
  SuperBomRuleAction,
  SuperBomRuleActionPayload,
  SuperBomRuleCondition
} from './quick-quotation.types'
import { QuickQuotationCostingService } from './quick-quotation-costing.service'
import { addTechnicalContextWorksheet } from './quick-quotation-component-context-excel'
import { quickQuotationImportedFamilyDescription } from './quick-quotation-i18n'
import { QuickQuotationProjectService } from './quick-quotation-project.service'
import { SuperBomService, type SuperBomVersionModelInput } from './super-bom.service'

export interface SuperBomWorkbookImportInput {
  targetVersionId?: string
  familyCode?: string
  familyName?: string
  version?: string
  changeSummary?: string
  publish?: boolean
  expectedRevision?: number
  locale?: string
}

@Injectable()
export class QuickQuotationExcelService {
  constructor(
    private readonly superBomService: SuperBomService,
    private readonly projectService: QuickQuotationProjectService,
    private readonly costingService: QuickQuotationCostingService
  ) {}

  async importSuperBomWorkbook(
    scope: QuickQuotationScope,
    file: { buffer: Buffer; originalname?: string },
    input: SuperBomWorkbookImportInput
  ) {
    const workbook = readImportWorkbook(file.buffer)
    const model = workbookToSuperBomModel(workbook)
    const targetVersionId = input.targetVersionId?.trim()
    if (targetVersionId) {
      const saved = await this.superBomService.replaceVersionModel(scope, targetVersionId, {
        ...model,
        expectedRevision: input.expectedRevision
      })
      return input.publish
        ? this.superBomService.publishVersion(scope, saved.version.id)
        : saved
    }
    const code = requiredText(input.familyCode ?? '', 'familyCode')
    const families = await this.superBomService.listFamilies(scope)
    const family = families.find((item) => item.code === code) ?? await this.superBomService.createFamily(scope, {
      code,
      name: input.familyName?.trim() || code,
      description: quickQuotationImportedFamilyDescription(
        file.originalname?.trim() || (input.locale?.toLowerCase().startsWith('zh') ? '超级 BOM 工作簿' : 'Super BOM workbook'),
        input.locale
      )
    })
    const draft = await this.superBomService.createDraftVersion(scope, {
      familyId: family.id,
      version: requiredText(input.version ?? '', 'version'),
      changeSummary: input.changeSummary
    })
    const saved = await this.superBomService.replaceVersionModel(scope, draft.version.id, model)
    return input.publish
      ? this.superBomService.publishVersion(scope, saved.version.id)
      : saved
  }

  async exportSuperBomTemplate(
    scope: QuickQuotationScope,
    versionId: string,
    locale?: string
  ): Promise<{ fileName: string; buffer: Buffer }> {
    const model = await this.superBomService.getVersionModel(scope, requiredText(versionId, 'versionId'))
    const zh = locale?.trim().replace(/_/g, '-').toLowerCase().startsWith('zh') ?? false
    const workbook = new Workbook()
    workbook.creator = '@xpert-ai/plugin-bom'
    workbook.created = new Date()
    workbook.modified = new Date()

    addSuperBomInstructions(workbook, model.family.code, model.family.name, model.version.version, zh)

    const features = workbook.addWorksheet('Features')
    addHeader(features, SUPER_BOM_FEATURE_HEADERS)
    for (const feature of model.features) {
      features.addRow([
        feature.key,
        feature.name,
        feature.description ?? '',
        feature.valueType,
        feature.required,
        feature.matchPolicy.mode,
        feature.matchPolicy.requiredForMatch,
        feature.matchPolicy.weight,
        feature.matchPolicy.missingPolicy,
        feature.position,
        feature.options.length ? JSON.stringify(feature.options.map((option) => ({
          code: option.code,
          label: option.label,
          value: option.value,
          position: option.position,
          active: option.active
        }))) : ''
      ])
    }
    setWidths(features, [24, 20, 36, 16, 12, 18, 18, 16, 18, 12, 72])
    addListValidation(features, 'D2:D1000', ['string', 'number', 'boolean', 'enum', 'multi_enum'])
    addListValidation(features, 'E2:E1000', ['TRUE', 'FALSE'])
    addListValidation(features, 'F2:F1000', ['exact', 'set_contains', 'numeric_range', 'semantic'])
    addListValidation(features, 'G2:G1000', ['TRUE', 'FALSE'])
    addListValidation(features, 'I2:I1000', ['block', 'warn', 'ignore'])

    const bindings = workbook.addWorksheet('FeatureBindings')
    addHeader(bindings, SUPER_BOM_BINDING_HEADERS)
    for (const binding of model.featureBindings) {
      bindings.addRow([
        binding.featureKey,
        binding.sourceKind,
        binding.sourceCategoryCode ?? '',
        binding.sourceAttributeCode,
        binding.priority,
        binding.confirmationPolicy,
        binding.active
      ])
    }
    setWidths(bindings, [24, 24, 24, 32, 14, 22, 12])
    addListValidation(bindings, 'B2:B1000', ['drawing_characteristic', 'document_attribute', 'excel_attribute'])
    addListValidation(bindings, 'F2:F1000', ['manual', 'trusted_source'])
    addListValidation(bindings, 'G2:G1000', ['TRUE', 'FALSE'])

    const nodes = workbook.addWorksheet('Nodes')
    addHeader(nodes, SUPER_BOM_NODE_HEADERS)
    for (const node of model.nodes) {
      nodes.addRow([
        node.nodeKey,
        node.parentNodeKey ?? '',
        node.nodeType,
        node.description,
        node.specification ?? '',
        node.quantity,
        node.unit,
        node.baseIncluded,
        node.position,
        node.metadata && Object.keys(node.metadata).length ? JSON.stringify(node.metadata) : ''
      ])
    }
    setWidths(nodes, [24, 24, 18, 34, 30, 14, 12, 16, 12, 48])
    addListValidation(nodes, 'C2:C1000', ['assembly', 'material', 'operation'])
    addListValidation(nodes, 'H2:H1000', ['TRUE', 'FALSE'])

    const rules = workbook.addWorksheet('Rules')
    addHeader(rules, SUPER_BOM_RULE_HEADERS)
    for (const rule of model.rules) {
      rules.addRow([
        rule.code,
        rule.name,
        rule.priority,
        rule.targetNodeKey,
        rule.action,
        JSON.stringify(rule.condition),
        rule.payload ? JSON.stringify(rule.payload) : '',
        rule.active,
        rule.explanation ?? ''
      ])
    }
    setWidths(rules, [22, 26, 14, 24, 16, 64, 64, 12, 40])
    addListValidation(rules, 'E2:E1000', ['include', 'exclude', 'replace', 'derive'])
    addListValidation(rules, 'H2:H1000', ['TRUE', 'FALSE'])

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer())
    return {
      fileName: `${safeFileName(model.family.code)}-${safeFileName(model.version.version)}-${zh ? '超级BOM导入模板' : 'super-bom-import-template'}.xlsx`,
      buffer
    }
  }

  async exportProjectWorkbook(
    scope: QuickQuotationScope,
    projectId: string,
    locale?: string
  ): Promise<{ fileName: string; buffer: Buffer }> {
    const baseProject = await this.projectService.getProject(scope, projectId)
    const [costingRevision, quotation] = await Promise.all([
      baseProject.currentCostingRevisionId
        ? this.costingService.getCostingRevision(scope, baseProject.currentCostingRevisionId, true)
        : Promise.resolve(undefined),
      baseProject.currentQuotationRevisionId
        ? this.costingService.getQuotationRevision(scope, baseProject.currentQuotationRevisionId)
        : Promise.resolve(undefined)
    ])
    const project = { ...baseProject, costing: costingRevision, quotation }
    const zh = locale?.trim().replace(/_/g, '-').toLowerCase().startsWith('zh') ?? false
    const labels = zh ? ZH_LABELS : EN_LABELS
    const workbook = new Workbook()
    workbook.creator = '@xpert-ai/plugin-bom'
    workbook.created = new Date()
    workbook.calcProperties.fullCalcOnLoad = true

    if (project.costing && project.quotation) {
      addFormalQuotationSheet(workbook, project, project.costing, project.quotation, zh)
    }

    const summary = workbook.addWorksheet(labels.summary)
    summary.columns = [{ width: 24 }, { width: 38 }]
    addTitle(summary, labels.title)
    addKeyValueRows(summary, [
      [labels.projectNo, project.projectNo],
      [labels.projectName, project.name],
      [labels.customer, project.customerName ?? ''],
      [labels.status, project.status],
      [labels.quantity, project.quantity],
      [labels.superBom, `${project.family?.code ?? ''} / ${project.version?.version ?? ''}`],
      [labels.technicalRevision, project.technicalBom?.revisionNo ?? ''],
      [labels.costingRevision, project.costing?.revisionNo ?? ''],
      [labels.quotationNo, project.quotation?.quotationNo ?? ''],
      [labels.total, project.quotation ? `${project.quotation.total} ${project.quotation.currency}` : '']
    ])

    const facts = workbook.addWorksheet(labels.configurationFacts)
    addHeader(facts, [labels.key, labels.value, labels.source, labels.status, labels.confidence, labels.evidence])
    for (const fact of project.facts) {
      facts.addRow([
        fact.key,
        displayFactValue(fact.value),
        [fact.sourceType, fact.sourceReference].filter(Boolean).join(' · '),
        fact.status,
        fact.confidence ?? '',
        fact.evidence ? JSON.stringify(fact.evidence) : ''
      ])
    }
    setWidths(facts, [24, 32, 28, 16, 14, 64])

    const technical = workbook.addWorksheet(labels.technicalBom)
    addHeader(technical, [labels.level, labels.lineKey, labels.parent, labels.materialNo, labels.description, labels.specification, labels.quantity, labels.unit, labels.source, labels.ruleTrace])
    for (const line of project.technicalBom?.lines ?? []) {
      technical.addRow([
        line.level,
        line.lineKey,
        line.parentLineKey ?? '',
        line.materialNo ?? '',
        line.description,
        line.specification ?? '',
        line.quantity,
        line.unit,
        line.sourceType,
        line.ruleTrace.map((item) => `${item.ruleCode}:${item.action}:${item.matched}`).join('; ')
      ])
    }
    setWidths(technical, [10, 28, 28, 22, 32, 36, 12, 10, 18, 60])

    addTechnicalContextWorksheet(workbook, project.technicalBom?.componentContextSnapshot, zh)

    const costingSheet = workbook.addWorksheet(labels.costing)
    addHeader(costingSheet, [labels.materialNo, labels.description, labels.quantity, labels.unit, labels.unitPrice, labels.materialCost, labels.scrapCost, labels.totalCost, labels.status])
    for (const line of project.costing?.lines ?? []) {
      costingSheet.addRow([line.materialNo ?? '', line.description, line.quantity, line.unit, line.unitPrice ?? '', line.materialCost, line.scrapCost, line.totalCost, line.pricingStatus])
    }
    if (project.costing) {
      costingSheet.addRow([])
      costingSheet.addRow([labels.materialCost, project.costing.summary.materialCost])
      costingSheet.addRow([labels.manufacturingCost, project.costing.summary.manufacturingCost])
      costingSheet.addRow([labels.salesCost, project.costing.summary.salesCost])
      costingSheet.addRow([labels.taxAmount, project.costing.summary.taxAmount])
      costingSheet.addRow([labels.total, project.costing.summary.total])
    }
    setWidths(costingSheet, [22, 34, 12, 10, 14, 16, 14, 16, 16])

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer())
    return { fileName: `${project.projectNo}-${zh ? '快速报价' : 'quick-quotation'}.xlsx`, buffer }
  }
}

function workbookToSuperBomModel(workbook: Workbook): SuperBomVersionModelInput {
  const featureSheet = findWorksheet(workbook, ['features', '特征', '配置特征'], false)
  const bindingSheet = findWorksheet(workbook, ['featurebindings', 'feature bindings', '特征绑定', '来源绑定'], false)
  const nodeSheet = findWorksheet(workbook, ['nodes', 'super bom', '超级bom', '超级 bom', '物料节点'], true)
  const ruleSheet = findWorksheet(workbook, ['rules', '规则', '选配规则'], false)
  return {
    features: featureSheet ? readFeatures(featureSheet) : [],
    featureBindings: bindingSheet ? readFeatureBindings(bindingSheet) : [],
    nodes: readNodes(nodeSheet),
    rules: ruleSheet ? readRules(ruleSheet) : []
  }
}

function readFeatures(sheet: Worksheet): SuperBomVersionModelInput['features'] {
  const table = tableRows(sheet)
  return table.rows.map((row, index) => {
    const valueType = cellText(row, table.headers, ['valuetype', 'type', '值类型'], true)
    if (!isFeatureValueType(valueType)) throw new Error(`Features row ${index + 2}: unsupported valueType '${valueType}'`)
    const optionsJson = cellText(row, table.headers, ['optionsjson', 'options', '选项'], false)
    const matchMode = cellText(row, table.headers, ['matchmode', '匹配模式'], false) || 'exact'
    if (!isFeatureMatchMode(matchMode)) throw new Error(`Features row ${index + 2}: unsupported matchMode '${matchMode}'`)
    const missingPolicy = cellText(row, table.headers, ['missingpolicy', '缺失策略'], false) || undefined
    if (missingPolicy && !isFeatureMissingPolicy(missingPolicy)) {
      throw new Error(`Features row ${index + 2}: unsupported missingPolicy '${missingPolicy}'`)
    }
    const required = cellBoolean(row, table.headers, ['required', '必填'], false)
    const requiredForMatch = cellBoolean(row, table.headers, ['requiredformatch', '匹配必填'], required)
    const resolvedMissingPolicy: QuickQuoteFeatureMissingPolicy = missingPolicy && isFeatureMissingPolicy(missingPolicy)
      ? missingPolicy
      : requiredForMatch ? 'block' : 'warn'
    return {
      key: cellText(row, table.headers, ['key', 'featurekey', '特征键', '特征代码'], true),
      name: cellText(row, table.headers, ['name', '特征名称', '名称'], true),
      description: cellText(row, table.headers, ['description', '说明', '描述'], false) || undefined,
      valueType,
      required,
      matchPolicy: {
        mode: matchMode,
        requiredForMatch,
        weight: cellNumber(row, table.headers, ['matchweight', '匹配权重'], 1),
        missingPolicy: resolvedMissingPolicy
      },
      position: cellNumber(row, table.headers, ['position', '排序'], index),
      options: optionsJson ? parseFeatureOptions(optionsJson, index + 2) : undefined
    }
  })
}

function readFeatureBindings(sheet: Worksheet): NonNullable<SuperBomVersionModelInput['featureBindings']> {
  const table = tableRows(sheet)
  return table.rows.map((row, index) => {
    const sourceKind = cellText(row, table.headers, ['sourcekind', '来源类型'], true)
    if (!isFeatureSourceKind(sourceKind)) {
      throw new Error(`FeatureBindings row ${index + 2}: unsupported sourceKind '${sourceKind}'`)
    }
    const confirmationPolicy = cellText(
      row,
      table.headers,
      ['confirmationpolicy', '确认策略'],
      false
    ) || 'manual'
    if (!isFeatureConfirmationPolicy(confirmationPolicy)) {
      throw new Error(`FeatureBindings row ${index + 2}: unsupported confirmationPolicy '${confirmationPolicy}'`)
    }
    return {
      featureKey: cellText(row, table.headers, ['featurekey', '特征键'], true),
      sourceKind,
      sourceCategoryCode: cellText(row, table.headers, ['sourcecategorycode', '来源分类代码'], false) || undefined,
      sourceAttributeCode: cellText(row, table.headers, ['sourceattributecode', '来源属性代码'], true),
      priority: cellNumber(row, table.headers, ['priority', '优先级'], 100),
      confirmationPolicy,
      active: cellBoolean(row, table.headers, ['active', '启用'], true)
    }
  })
}

function readNodes(sheet: Worksheet): SuperBomVersionModelInput['nodes'] {
  const table = tableRows(sheet)
  const nodes = table.rows.map((row, index) => {
    const rawNodeType = cellText(row, table.headers, ['nodetype', 'type', '节点类型'], false) || 'material'
    if (!isNodeType(rawNodeType)) throw new Error(`Nodes row ${index + 2}: unsupported nodeType '${rawNodeType}'`)
    return {
      nodeKey: cellText(row, table.headers, ['nodekey', 'linekey', '节点键', '行键'], true),
      parentNodeKey: cellText(row, table.headers, ['parentnodekey', 'parent', '父节点键', '父项'], false) || undefined,
      nodeType: rawNodeType,
      description: cellText(row, table.headers, ['description', 'materialname', '物料描述', '名称'], true),
      specification: cellText(row, table.headers, ['specification', 'spec', '规格'], false) || undefined,
      quantity: cellNumber(row, table.headers, ['quantity', 'qty', '数量'], 1),
      unit: cellText(row, table.headers, ['unit', '单位'], false) || 'PC',
      baseIncluded: cellBoolean(row, table.headers, ['baseincluded', 'included', '默认包含'], true),
      position: cellNumber(row, table.headers, ['position', '排序', '序号'], index),
      metadata: parseNodeMetadata(cellText(row, table.headers, ['metadatajson', 'metadata', '元数据json', '元数据'], false), index + 2)
    }
  })
  if (!nodes.length) throw new Error('Super BOM workbook contains no node rows')
  return nodes
}

function readRules(sheet: Worksheet): SuperBomVersionModelInput['rules'] {
  const table = tableRows(sheet)
  return table.rows.map((row, index) => {
    const action = cellText(row, table.headers, ['action', '动作'], true)
    if (!isRuleAction(action)) throw new Error(`Rules row ${index + 2}: unsupported action '${action}'`)
    return {
      code: cellText(row, table.headers, ['code', 'rulecode', '规则代码'], true),
      name: cellText(row, table.headers, ['name', '规则名称', '名称'], true),
      priority: cellNumber(row, table.headers, ['priority', '优先级'], index),
      targetNodeKey: cellText(row, table.headers, ['targetnodekey', 'target', '目标节点键'], true),
      action,
      condition: parseRuleCondition(cellText(row, table.headers, ['conditionjson', 'condition', '条件json', '条件'], true), index + 2),
      payload: parseRulePayload(cellText(row, table.headers, ['payloadjson', 'payload', '动作参数json'], false), index + 2),
      active: cellBoolean(row, table.headers, ['active', '启用'], true),
      explanation: cellText(row, table.headers, ['explanation', '说明'], false) || undefined
    }
  })
}

function tableRows(sheet: Worksheet): { headers: Map<string, number>; rows: Row[] } {
  const headerRow = sheet.getRow(1)
  const headers = new Map<string, number>()
  headerRow.eachCell((cell, column) => {
    const key = normalizeHeader(cell.text)
    if (key) headers.set(key, column)
  })
  if (!headers.size) throw new Error(`Worksheet '${sheet.name}' has no header row`)
  const rows: Row[] = []
  sheet.eachRow((row, rowNumber) => {
    let hasValue = false
    row.eachCell((cell) => {
      if (cell.text.trim()) hasValue = true
    })
    if (rowNumber > 1 && hasValue) rows.push(row)
  })
  return { headers, rows }
}

function cellText(row: Row, headers: Map<string, number>, aliases: string[], required: boolean): string {
  const column = aliases.map(normalizeHeader).map((alias) => headers.get(alias)).find((item) => item !== undefined)
  if (!column) {
    if (required) throw new Error(`Worksheet '${row.worksheet.name}' is missing column '${aliases[0]}'`)
    return ''
  }
  const value = row.getCell(column).text.trim()
  if (required && !value) throw new Error(`Worksheet '${row.worksheet.name}' row ${row.number}: '${aliases[0]}' is required`)
  return value
}

function cellNumber(row: Row, headers: Map<string, number>, aliases: string[], fallback: number): number {
  const text = cellText(row, headers, aliases, false)
  if (!text) return fallback
  const value = Number(text)
  if (!Number.isFinite(value)) throw new Error(`Worksheet '${row.worksheet.name}' row ${row.number}: '${aliases[0]}' must be numeric`)
  return value
}

function cellBoolean(row: Row, headers: Map<string, number>, aliases: string[], fallback: boolean): boolean {
  const value = cellText(row, headers, aliases, false).toLowerCase()
  if (!value) return fallback
  if (['true', '1', 'yes', 'y', '是', '启用'].includes(value)) return true
  if (['false', '0', 'no', 'n', '否', '停用'].includes(value)) return false
  throw new Error(`Worksheet '${row.worksheet.name}' row ${row.number}: '${aliases[0]}' must be boolean`)
}

function findWorksheet(workbook: Workbook, aliases: string[], required: boolean): Worksheet {
  const normalized = aliases.map(normalizeHeader)
  const sheet = workbook.worksheets.find((item) => normalized.includes(normalizeHeader(item.name)))
  if (!sheet && required) throw new Error(`Workbook is missing required worksheet '${aliases[0]}'`)
  return sheet as Worksheet
}

function parseFeatureOptions(value: string, row: number): NonNullable<SuperBomVersionModelInput['features'][number]['options']> {
  const parsed = parseJson(value, `Features row ${row} options`)
  if (!Array.isArray(parsed)) throw new Error(`Features row ${row}: options must be a JSON array`)
  return parsed.map((item, index) => {
    const record = requireRecord(item, `Features row ${row} options[${index}]`)
    return {
      code: requiredRecordText(record, 'code'),
      label: requiredRecordText(record, 'label'),
      value: parseFactValue(record['value'], `Features row ${row} options[${index}].value`),
      position: optionalRecordNumber(record, 'position'),
      active: optionalRecordBoolean(record, 'active')
    }
  })
}

function parseRuleCondition(value: string, row: number): SuperBomRuleCondition {
  return parseConditionValue(parseJson(value, `Rules row ${row} condition`), `Rules row ${row} condition`)
}

function parseConditionValue(value: JsonValue, label: string): SuperBomRuleCondition {
  const record = requireRecord(value, label)
  const factKey = record['factKey']
  if (typeof factKey === 'string') {
    const operator = requiredRecordText(record, 'operator')
    if (!isRuleOperator(operator)) throw new Error(`${label}: unsupported operator '${operator}'`)
    return { factKey, operator, value: record['value'] === undefined ? undefined : parseFactValue(record['value'], `${label}.value`) }
  }
  const all = parseConditionArray(record['all'], `${label}.all`)
  const any = parseConditionArray(record['any'], `${label}.any`)
  const not = record['not'] === undefined ? undefined : parseConditionValue(record['not'], `${label}.not`)
  if (!all?.length && !any?.length && !not) throw new Error(`${label} must define factKey, all, any or not`)
  return { all, any, not }
}

function parseConditionArray(value: JsonValue | undefined, label: string): SuperBomRuleCondition[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`)
  return value.map((item, index) => parseConditionValue(item, `${label}[${index}]`))
}

function parseRulePayload(value: string, row: number): SuperBomRuleActionPayload | undefined {
  if (!value) return undefined
  const record = requireRecord(parseJson(value, `Rules row ${row} payload`), `Rules row ${row} payload`)
  const derived = record['derivedFacts']
  if (derived !== undefined && !Array.isArray(derived)) throw new Error(`Rules row ${row}: derivedFacts must be an array`)
  return {
    replacementNodeKey: optionalRecordText(record, 'replacementNodeKey'),
    description: optionalRecordText(record, 'description'),
    specification: optionalRecordText(record, 'specification'),
    quantity: optionalRecordNumber(record, 'quantity'),
    unit: optionalRecordText(record, 'unit'),
    derivedFacts: derived?.map((item, index) => {
      const fact = requireRecord(item, `Rules row ${row} derivedFacts[${index}]`)
      return { key: requiredRecordText(fact, 'key'), value: parseFactValue(fact['value'], `Rules row ${row} derivedFacts[${index}].value`) }
    })
  }
}

function parseNodeMetadata(value: string, row: number): Record<string, string | number | boolean | null> | undefined {
  if (!value) return undefined
  const record = requireRecord(parseJson(value, `Nodes row ${row} metadata`), `Nodes row ${row} metadata`)
  const metadata: Record<string, string | number | boolean | null> = {}
  for (const [key, item] of Object.entries(record)) {
    if (item !== null && typeof item !== 'string' && typeof item !== 'number' && typeof item !== 'boolean') {
      throw new Error(`Nodes row ${row} metadata.${key} must be a scalar`)
    }
    metadata[key] = item
  }
  return metadata
}

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }

function parseJson(value: string, label: string): JsonValue {
  try { return JSON.parse(value) as JsonValue } catch { throw new Error(`${label} must be valid JSON`) }
}
function requireRecord(value: JsonValue, label: string): { [key: string]: JsonValue } { if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error(`${label} must be an object`); return value }
function requiredRecordText(record: { [key: string]: JsonValue }, key: string): string { const value = record[key]; if (typeof value !== 'string' || !value.trim()) throw new Error(`${key} is required`); return value.trim() }
function optionalRecordText(record: { [key: string]: JsonValue }, key: string): string | undefined { const value = record[key]; if (value === undefined || value === null || value === '') return undefined; if (typeof value !== 'string') throw new Error(`${key} must be text`); return value.trim() || undefined }
function optionalRecordNumber(record: { [key: string]: JsonValue }, key: string): number | undefined { const value = record[key]; if (value === undefined || value === null) return undefined; if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${key} must be numeric`); return value }
function optionalRecordBoolean(record: { [key: string]: JsonValue }, key: string): boolean | undefined { const value = record[key]; if (value === undefined || value === null) return undefined; if (typeof value !== 'boolean') throw new Error(`${key} must be boolean`); return value }
function parseFactValue(value: JsonValue | undefined, label: string): QuickQuotationFactValue { if (value === undefined) throw new Error(`${label} is required`); if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value; if (Array.isArray(value) && value.every((item) => typeof item === 'string')) return value; throw new Error(`${label} must be a scalar or string array`) }
function isRuleOperator(value: string): value is SuperBomRuleCondition extends { operator: infer T } ? T : never { return ['eq', 'neq', 'in', 'not_in', 'exists', 'not_exists', 'gte', 'lte', 'contains'].includes(value) }
function isFeatureValueType(value: string): value is SuperBomFeatureValueType { return ['string', 'number', 'boolean', 'enum', 'multi_enum'].includes(value) }
function isFeatureMatchMode(value: string): value is QuickQuoteFeatureMatchMode { return ['exact', 'set_contains', 'numeric_range', 'semantic'].includes(value) }
function isFeatureMissingPolicy(value: string): value is QuickQuoteFeatureMissingPolicy { return ['block', 'warn', 'ignore'].includes(value) }
function isFeatureSourceKind(value: string): value is QuickQuoteFeatureSourceKind { return ['drawing_characteristic', 'document_attribute', 'excel_attribute'].includes(value) }
function isFeatureConfirmationPolicy(value: string): value is QuickQuoteFeatureConfirmationPolicy { return value === 'manual' || value === 'trusted_source' }
function isNodeType(value: string): value is SuperBomNodeType { return value === 'assembly' || value === 'material' || value === 'operation' }
function isRuleAction(value: string): value is SuperBomRuleAction { return value === 'include' || value === 'exclude' || value === 'replace' || value === 'derive' }
function normalizeHeader(value: string): string { return value.trim().toLowerCase().replace(/[\s_\-./]+/g, '') }
function requiredText(value: string, label: string): string { const result = value.trim(); if (!result) throw new Error(`${label} is required`); return result }
function displayFactValue(value: QuickQuotationFactValue): string { return Array.isArray(value) ? value.join(', ') : value === null ? '' : String(value) }
function addTitle(sheet: Worksheet, title: string) { sheet.mergeCells('A1:B1'); const cell = sheet.getCell('A1'); cell.value = title; cell.font = { bold: true, size: 18 }; cell.alignment = { horizontal: 'center' }; sheet.getRow(1).height = 30 }
function addKeyValueRows(sheet: Worksheet, rows: Array<[string, string | number]>) { rows.forEach((row) => sheet.addRow(row)); sheet.getColumn(1).font = { bold: true } }
function addHeader(sheet: Worksheet, labels: string[]) { const row = sheet.addRow(labels); row.font = { bold: true, color: { argb: 'FFFFFFFF' } }; row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF27272A' } }; row.alignment = { vertical: 'middle' }; sheet.views = [{ state: 'frozen', ySplit: 1 }]; sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: labels.length } } }
function setWidths(sheet: Worksheet, widths: number[]) { widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width }); sheet.eachRow((row, rowNumber) => { if (rowNumber > 1) row.alignment = { vertical: 'top', wrapText: true } }) }

interface FormalQuotationLabels {
  title: string
  projectNo: string
  projectName: string
  customer: string
  quotationNo: string
  revision: string
  status: string
  quotationDate: string
  validUntil: string
  currency: string
  grossMarginRate: string
  sequence: string
  materialNo: string
  description: string
  specification: string
  unit: string
  quantity: string
  unitPrice: string
  materialAmount: string
  scrapCost: string
  lineCost: string
  priceSource: string
  priceList: string
  manual: string
  estimated: string
  unpriced: string
  materialCost: string
  manufacturingCost: string
  salesCost: string
  grossMarginAmount: string
  subtotal: string
  tax: string
  total: string
}

interface FormalQuotationLine {
  position: number
  materialNo: string
  description: string
  specification: string
  unit: string
  quantity: number
  unitPrice?: number
  materialCost: number
  scrapCost: number
  totalCost: number
  priceSource: 'price_list' | 'estimated' | 'manual' | 'unpriced'
}

const FORMAL_QUOTATION_ZH_LABELS: FormalQuotationLabels = {
  title: '快速报价单', projectNo: '项目编号', projectName: '报价项目', customer: '客户名称', quotationNo: '报价单号',
  revision: '报价版本', status: '状态', quotationDate: '报价日期', validUntil: '有效期至', currency: '币种', grossMarginRate: '毛利率',
  sequence: '序号', materialNo: '物料号', description: '物料描述', specification: '零件规格 / 技术 BOM', unit: '单位', quantity: '数量',
  unitPrice: '未税单价', materialAmount: '材料金额', scrapCost: '损耗成本', lineCost: '行成本', priceSource: '价格来源',
  priceList: '价格表匹配', estimated: '相似物料估算（已确认）', manual: '手工定价', unpriced: '未定价', materialCost: '材料成本', manufacturingCost: '制造成本',
  salesCost: '销售成本', grossMarginAmount: '毛利额', subtotal: '未税报价小计', tax: '税额', total: '报价合计'
}

const FORMAL_QUOTATION_EN_LABELS: FormalQuotationLabels = {
  title: 'QUICK QUOTATION', projectNo: 'Project No.', projectName: 'Project', customer: 'Customer', quotationNo: 'Quotation No.',
  revision: 'Revision', status: 'Status', quotationDate: 'Quotation date', validUntil: 'Valid until', currency: 'Currency', grossMarginRate: 'Gross margin',
  sequence: 'No.', materialNo: 'Material No.', description: 'Description', specification: 'Specification', unit: 'Unit', quantity: 'Quantity',
  unitPrice: 'Unit price', materialAmount: 'Material amount', scrapCost: 'Scrap cost', lineCost: 'Line cost', priceSource: 'Price source',
  priceList: 'Price list', estimated: 'Similar-material estimate (confirmed)', manual: 'Manual override', unpriced: 'Unpriced', materialCost: 'Material cost', manufacturingCost: 'Manufacturing cost',
  salesCost: 'Sales cost', grossMarginAmount: 'Gross margin amount', subtotal: 'Quotation subtotal', tax: 'Tax', total: 'Quotation total'
}

const FORMAL_QUOTATION_COLORS = {
  foreground: 'FF18181B',
  mutedForeground: 'FF71717A',
  background: 'FFFFFFFF',
  card: 'FFF4F4F5',
  border: 'FFD4D4D8',
  primary: 'FF27272A',
  success: 'FF059669',
  warning: 'FFEA580C',
  destructive: 'FFDC2626'
} as const

function addFormalQuotationSheet(
  workbook: Workbook,
  project: QuickQuotationProjectDetailDto,
  costing: QuickCostingRevisionDto,
  quotation: QuickQuotationRevisionDto,
  zh: boolean
): void {
  const labels = zh ? FORMAL_QUOTATION_ZH_LABELS : FORMAL_QUOTATION_EN_LABELS
  const sheet = workbook.addWorksheet(labels.title.slice(0, 31), {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 6, topLeftCell: 'C7', activeCell: 'C7', showGridLines: true }]
  })
  const lines = formalQuotationLines(project, costing)
  const bodyFont = zh ? 'Microsoft YaHei' : 'Arial'
  const headerRow = 6
  const dataStartRow = 7
  const summaryStartRow = dataStartRow + lines.length + 1
  const summaryRows: Array<[string, number]> = [
    [labels.materialCost, costing.summary.materialCost],
    [labels.scrapCost, costing.summary.scrapCost],
    [labels.manufacturingCost, costing.summary.manufacturingCost],
    [labels.salesCost, costing.summary.salesCost],
    [labels.grossMarginAmount, costing.summary.grossMarginAmount],
    [labels.subtotal, quotation.amount],
    [labels.tax, quotation.taxAmount],
    [labels.total, quotation.total]
  ]
  const lastRow = summaryStartRow + summaryRows.length - 1

  sheet.mergeCells('A1:K1')
  for (const row of [2, 3]) {
    sheet.mergeCells(`B${row}:D${row}`)
    sheet.mergeCells(`F${row}:H${row}`)
    sheet.mergeCells(`J${row}:K${row}`)
  }
  sheet.mergeCells('B4:D4')
  sheet.mergeCells('J4:K4')

  sheet.getCell('A1').value = labels.title
  setMetaPair(sheet, 'A2', labels.projectNo, 'B2', project.projectNo)
  setMetaPair(sheet, 'E2', labels.quotationNo, 'F2', quotation.quotationNo)
  setMetaPair(sheet, 'I2', labels.revision, 'J2', quotation.revisionNo)
  setMetaPair(sheet, 'A3', labels.projectName, 'B3', project.name)
  setMetaPair(sheet, 'E3', labels.quotationDate, 'F3', quotationDateValue(quotation.createdAt))
  setMetaPair(sheet, 'I3', labels.validUntil, 'J3', quotationDateValue(quotation.validUntil))
  setMetaPair(sheet, 'A4', labels.customer, 'B4', quotation.customerName || project.customerName || '—')
  setMetaPair(sheet, 'E4', labels.currency, 'F4', quotation.currency || costing.assumptions.currency || 'CNY')
  setMetaPair(sheet, 'G4', labels.status, 'H4', formalQuotationStatus(quotation.status, zh))
  setMetaPair(sheet, 'I4', labels.grossMarginRate, 'J4', quotation.grossMarginRate || costing.summary.grossMarginRate)

  const headers = [
    labels.sequence, labels.materialNo, labels.description, labels.specification, labels.unit, labels.quantity,
    labels.unitPrice, labels.materialAmount, labels.scrapCost, labels.lineCost, labels.priceSource
  ]
  sheet.getRow(headerRow).values = headers

  for (const [index, line] of lines.entries()) {
    const rowNumber = dataStartRow + index
    const row = sheet.getRow(rowNumber)
    row.values = [
      line.position,
      line.materialNo || '—',
      line.description,
      line.specification || '—',
      line.unit,
      line.quantity,
      line.unitPrice ?? '—',
      line.materialCost,
      line.scrapCost,
      line.totalCost,
      formalPriceSourceLabel(line.priceSource, labels)
    ]
    row.height = 25.5
    row.getCell(2).numFmt = '@'
    row.getCell(2).font = { name: bodyFont, size: 10, bold: true, color: { argb: FORMAL_QUOTATION_COLORS.primary } }
    row.getCell(11).font = {
      name: bodyFont,
      size: 9,
      color: { argb: formalPriceSourceColor(line.priceSource) },
      bold: line.priceSource === 'unpriced'
    }
  }

  summaryRows.forEach(([label, value], index) => {
    const rowNumber = summaryStartRow + index
    sheet.mergeCells(`H${rowNumber}:J${rowNumber}`)
    sheet.getCell(`H${rowNumber}`).value = label
    sheet.getCell(`K${rowNumber}`).value = value
    sheet.getRow(rowNumber).height = index === summaryRows.length - 1 ? 26 : 23
  })

  sheet.columns = [8, 22, 30, 42, 10, 12, 16, 18, 16, 18, 22].map((width) => ({ width }))
  sheet.getRow(1).height = 31.5
  for (const rowNumber of [2, 3, 4]) sheet.getRow(rowNumber).height = 22.5
  sheet.getRow(5).height = 10
  sheet.getRow(headerRow).height = 28.5

  sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    if (rowNumber > lastRow) return
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { ...cell.font, name: bodyFont, size: cell.font?.size ?? 10 }
      cell.alignment = { ...cell.alignment, vertical: 'middle' }
    })
  })

  styleFormalQuotationTitle(sheet, bodyFont)
  styleFormalQuotationMeta(sheet, bodyFont)
  styleFormalQuotationTable(sheet, bodyFont, headerRow, dataStartRow, lines.length)
  styleFormalQuotationSummary(sheet, bodyFont, summaryStartRow, summaryRows.length)

  sheet.pageSetup = {
    paperSize: 9,
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: { left: 0.3, right: 0.3, top: 0.45, bottom: 0.45, header: 0.2, footer: 0.2 },
    printArea: `A1:K${lastRow}`
  }
  sheet.headerFooter.oddFooter = zh ? `第 &P 页，共 &N 页` : `Page &P of &N`
}

function formalQuotationLines(project: QuickQuotationProjectDetailDto, costing: QuickCostingRevisionDto): FormalQuotationLine[] {
  const technicalLines = project.technicalBom?.lines ?? []
  const technicalById = new Map(technicalLines.map((line) => [line.id, line]))
  return [...(costing.lines ?? [])]
    .map((line) => ({ line, technicalLine: technicalById.get(line.technicalBomLineId) }))
    .sort((left, right) => {
      const position = (left.technicalLine?.position ?? Number.MAX_SAFE_INTEGER) - (right.technicalLine?.position ?? Number.MAX_SAFE_INTEGER)
      return position || (left.technicalLine?.lineKey ?? '').localeCompare(right.technicalLine?.lineKey ?? '') || left.line.id.localeCompare(right.line.id)
    })
    .map(({ line, technicalLine }, index) => ({
      position: index + 1,
      materialNo: line.materialNo ?? '',
      description: line.description,
      specification: technicalLine?.specification ?? '',
      unit: line.unit,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      materialCost: line.materialCost,
      scrapCost: line.scrapCost,
      totalCost: line.totalCost,
      priceSource: formalPriceSource(line)
    }))
}

function formalPriceSource(line: QuickCostingLineDto): FormalQuotationLine['priceSource'] {
  if (line.pricingStatus === 'manual') return 'manual'
  if (line.pricingStatus === 'estimated_confirmed') return 'estimated'
  if (
    line.priceEntryId
    || line.priceListId
    || line.pricingStatus === 'priced_exact'
    || line.pricingStatus === 'priced_equivalent'
    || (line.pricingStatus as string) === 'priced'
  ) return 'price_list'
  return 'unpriced'
}

function formalPriceSourceLabel(source: FormalQuotationLine['priceSource'], labels: FormalQuotationLabels): string {
  if (source === 'manual') return labels.manual
  if (source === 'estimated') return labels.estimated
  if (source === 'price_list') return labels.priceList
  return labels.unpriced
}

function formalPriceSourceColor(source: FormalQuotationLine['priceSource']): string {
  if (source === 'manual') return FORMAL_QUOTATION_COLORS.warning
  if (source === 'estimated') return FORMAL_QUOTATION_COLORS.warning
  if (source === 'price_list') return FORMAL_QUOTATION_COLORS.success
  return FORMAL_QUOTATION_COLORS.destructive
}

function formalQuotationStatus(status: QuickQuotationRevisionDto['status'], zh: boolean): string {
  const labels: Record<QuickQuotationRevisionDto['status'], [string, string]> = {
    draft: ['Draft', '草稿'], priced: ['Priced', '已计价'], locked: ['Locked', '已锁定'], superseded: ['Superseded', '已替代']
  }
  return labels[status][zh ? 1 : 0]
}

function quotationDateValue(value?: string): Date | string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value.slice(0, 10) : date
}

function setMetaPair(sheet: Worksheet, labelAddress: string, label: string, valueAddress: string, value: string | number | Date): void {
  sheet.getCell(labelAddress).value = label
  sheet.getCell(valueAddress).value = value
}

function styleFormalQuotationTitle(sheet: Worksheet, bodyFont: string): void {
  const title = sheet.getCell('A1')
  title.fill = solidFill(FORMAL_QUOTATION_COLORS.primary)
  title.font = { name: bodyFont, size: 16, bold: true, color: { argb: FORMAL_QUOTATION_COLORS.background } }
  title.alignment = { horizontal: 'center', vertical: 'middle' }
  title.border = { bottom: { style: 'medium', color: { argb: FORMAL_QUOTATION_COLORS.primary } } }
}

function styleFormalQuotationMeta(sheet: Worksheet, bodyFont: string): void {
  const labelAddresses = ['A2', 'E2', 'I2', 'A3', 'E3', 'I3', 'A4', 'E4', 'G4', 'I4']
  for (const address of labelAddresses) {
    const cell = sheet.getCell(address)
    cell.fill = solidFill(FORMAL_QUOTATION_COLORS.card)
    cell.font = { name: bodyFont, size: 10, bold: true, color: { argb: FORMAL_QUOTATION_COLORS.mutedForeground } }
    cell.alignment = { vertical: 'middle' }
  }
  for (const rowNumber of [2, 3, 4]) {
    for (let column = 1; column <= 11; column += 1) {
      const cell = sheet.getRow(rowNumber).getCell(column)
      cell.border = { bottom: { style: 'thin', color: { argb: FORMAL_QUOTATION_COLORS.border } } }
    }
  }
  for (const address of ['F3', 'J3']) sheet.getCell(address).numFmt = 'yyyy-mm-dd'
  sheet.getCell('J4').numFmt = '0.00%'
  sheet.getCell('J4').alignment = { horizontal: 'right', vertical: 'middle' }
}

function styleFormalQuotationTable(sheet: Worksheet, bodyFont: string, headerRow: number, dataStartRow: number, lineCount: number): void {
  const header = sheet.getRow(headerRow)
  header.eachCell({ includeEmpty: true }, (cell) => {
    cell.fill = solidFill(FORMAL_QUOTATION_COLORS.card)
    cell.font = { name: bodyFont, size: 10, bold: true, color: { argb: FORMAL_QUOTATION_COLORS.foreground } }
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    cell.border = {
      top: { style: 'thin', color: { argb: FORMAL_QUOTATION_COLORS.border } },
      bottom: { style: 'medium', color: { argb: FORMAL_QUOTATION_COLORS.border } }
    }
  })
  for (let rowNumber = dataStartRow; rowNumber < dataStartRow + lineCount; rowNumber += 1) {
    const row = sheet.getRow(rowNumber)
    row.eachCell({ includeEmpty: true }, (cell, column) => {
      cell.border = { bottom: { style: 'thin', color: { argb: FORMAL_QUOTATION_COLORS.border } } }
      cell.alignment = {
        horizontal: [1, 5].includes(column) ? 'center' : column >= 6 && column <= 10 ? 'right' : 'left',
        vertical: 'middle',
        wrapText: column === 3 || column === 4
      }
    })
    row.getCell(6).numFmt = '0.######'
    for (const column of [7, 8, 9, 10]) row.getCell(column).numFmt = '#,##0.000000'
  }
}

function styleFormalQuotationSummary(sheet: Worksheet, bodyFont: string, summaryStartRow: number, rowCount: number): void {
  for (let index = 0; index < rowCount; index += 1) {
    const rowNumber = summaryStartRow + index
    const isTotal = index === rowCount - 1
    const label = sheet.getCell(`H${rowNumber}`)
    const value = sheet.getCell(`K${rowNumber}`)
    for (let column = 8; column <= 11; column += 1) {
      const cell = sheet.getRow(rowNumber).getCell(column)
      cell.fill = solidFill(isTotal ? FORMAL_QUOTATION_COLORS.primary : index === 5 ? FORMAL_QUOTATION_COLORS.card : FORMAL_QUOTATION_COLORS.background)
      cell.border = { bottom: { style: 'thin', color: { argb: FORMAL_QUOTATION_COLORS.border } } }
    }
    label.font = { name: bodyFont, size: isTotal ? 11 : 10, bold: true, color: { argb: isTotal ? FORMAL_QUOTATION_COLORS.background : FORMAL_QUOTATION_COLORS.foreground } }
    label.alignment = { horizontal: 'right', vertical: 'middle' }
    value.font = { name: bodyFont, size: isTotal ? 11 : 10, bold: isTotal || index === 5, color: { argb: isTotal ? FORMAL_QUOTATION_COLORS.background : FORMAL_QUOTATION_COLORS.foreground } }
    value.alignment = { horizontal: 'right', vertical: 'middle' }
    value.numFmt = '#,##0.000000'
  }
}

function solidFill(argb: string): { type: 'pattern'; pattern: 'solid'; fgColor: { argb: string } } {
  return { type: 'pattern', pattern: 'solid', fgColor: { argb } }
}

const SUPER_BOM_FEATURE_HEADERS = ['key', 'name', 'description', 'valueType', 'required', 'matchMode', 'requiredForMatch', 'matchWeight', 'missingPolicy', 'position', 'optionsJson']
const SUPER_BOM_BINDING_HEADERS = ['featureKey', 'sourceKind', 'sourceCategoryCode', 'sourceAttributeCode', 'priority', 'confirmationPolicy', 'active']
const SUPER_BOM_NODE_HEADERS = ['nodeKey', 'parentNodeKey', 'nodeType', 'description', 'specification', 'quantity', 'unit', 'baseIncluded', 'position', 'metadataJson']
const SUPER_BOM_RULE_HEADERS = ['code', 'name', 'priority', 'targetNodeKey', 'action', 'conditionJson', 'payloadJson', 'active', 'explanation']

function addSuperBomInstructions(
  workbook: Workbook,
  familyCode: string,
  familyName: string,
  version: string,
  zh: boolean
): void {
  const sheet = workbook.addWorksheet(zh ? '导入说明' : 'Instructions')
  sheet.columns = [{ width: 24 }, { width: 100 }]
  sheet.mergeCells('A1:B1')
  const title = sheet.getCell('A1')
  title.value = zh ? '超级 BOM 导入模板' : 'Super BOM Import Template'
  title.font = { bold: true, size: 18, color: { argb: 'FFFFFFFF' } }
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF18181B' } }
  title.alignment = { horizontal: 'left', vertical: 'middle' }
  sheet.getRow(1).height = 34
  const rows: Array<[string, string]> = zh ? [
    ['产品族代码', familyCode],
    ['产品族名称', familyName],
    ['来源版本', version],
    ['使用方式', '仅编辑 Features、FeatureBindings、Nodes、Rules 四张表；保留第 1 行英文列名。'],
    ['导入行为', '选择“覆盖当前草稿”后，四张表会整体替换当前草稿模型；已发布版本不可覆盖。'],
    ['Features', '产品特征。optionsJson 必须是 JSON 数组；匹配模式：exact / set_contains / numeric_range / semantic；缺失策略：block / warn / ignore。'],
    ['FeatureBindings', '可选的资料来源映射。来源类型：drawing_characteristic / document_attribute / excel_attribute。'],
    ['Nodes', '必填，且至少一行。只表示结构角色，不填具体物料号；节点类型：assembly / material / operation。'],
    ['Rules', '可选。conditionJson 和 payloadJson 必须是合法 JSON；动作：include / exclude / replace / derive。'],
    ['布尔值', '使用 TRUE / FALSE（也支持是 / 否）。'],
    ['注意', '删除数据行即表示导入后删除对应模型项；导入前建议保留一份原始文件。']
  ] : [
    ['Family code', familyCode],
    ['Family name', familyName],
    ['Source version', version],
    ['How to use', 'Edit only Features, FeatureBindings, Nodes and Rules. Keep the English headers in row 1.'],
    ['Import behavior', 'Overwrite current draft replaces all four model sections. Published versions remain immutable.'],
    ['Features', 'Product features. optionsJson must be a JSON array. Match modes: exact / set_contains / numeric_range / semantic.'],
    ['FeatureBindings', 'Optional source mappings. Source kinds: drawing_characteristic / document_attribute / excel_attribute.'],
    ['Nodes', 'Required with at least one row. Use structure roles only, not concrete material numbers.'],
    ['Rules', 'Optional. conditionJson and payloadJson must be valid JSON. Actions: include / exclude / replace / derive.'],
    ['Booleans', 'Use TRUE / FALSE.'],
    ['Caution', 'Deleting a data row deletes that model item after overwrite. Keep a backup copy before import.']
  ]
  for (const row of rows) sheet.addRow(row)
  sheet.getColumn(1).font = { bold: true }
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber > 1) {
      row.alignment = { vertical: 'top', wrapText: true }
      row.height = 30
    }
  })
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
}

function addListValidation(sheet: Worksheet, range: string, values: string[]): void {
  const match = /^([A-Z]+)(\d+):\1(\d+)$/.exec(range)
  if (!match) throw new Error(`Unsupported validation range '${range}'`)
  for (let row = Number(match[2]); row <= Number(match[3]); row += 1) {
    sheet.getCell(`${match[1]}${row}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`"${values.join(',')}"`],
      showErrorMessage: true,
      errorTitle: 'Invalid value',
      error: `Choose one of: ${values.join(', ')}`
    }
  }
}

function safeFileName(value: string): string {
  return value.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-').replace(/^-+|-+$/g, '') || 'super-bom'
}

/**
 * ExcelJS is intentionally retained for styled exports, but is not used to parse
 * uploaded workbooks. Its OOXML reader rejects otherwise valid files whose core
 * elements use namespace prefixes (for example `x:workbook`). SheetJS already
 * backs the plugin's other imports and normalizes those files reliably.
 */
function readImportWorkbook(buffer: Buffer): Workbook {
  if (!buffer.length) throw new Error('Super BOM workbook is empty')

  let source: XLSX.WorkBook
  try {
    source = XLSX.read(buffer, { type: 'buffer', cellDates: false })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'unknown workbook format'
    throw new Error(`Super BOM workbook could not be read: ${detail}`)
  }
  if (!source.SheetNames.length) throw new Error('Super BOM workbook contains no worksheets')

  const workbook = new Workbook()
  for (const sheetName of source.SheetNames) {
    const sourceSheet = source.Sheets[sheetName]
    if (!sourceSheet) continue
    const rows = XLSX.utils.sheet_to_json<string[]>(sourceSheet, {
      header: 1,
      defval: '',
      raw: false,
      blankrows: false
    })
    const targetSheet = workbook.addWorksheet(sheetName)
    targetSheet.addRows(rows)
  }
  return workbook
}

const EN_LABELS = { summary: 'Summary', title: 'Quick Quotation', projectNo: 'Project No.', projectName: 'Project', customer: 'Customer', status: 'Status', quantity: 'Project quantity', superBom: 'Super BOM', technicalRevision: 'Technical BOM revision', costingRevision: 'Costing revision', quotationNo: 'Quotation No.', total: 'Total', configurationFacts: 'Configuration Facts', key: 'Key', value: 'Value', source: 'Source', confidence: 'Confidence', evidence: 'Evidence', technicalBom: 'Technical BOM', level: 'Level', lineKey: 'Line key', parent: 'Parent', materialNo: 'Material No.', description: 'Description', specification: 'Specification', unit: 'Unit', ruleTrace: 'Rule trace', costing: 'Costing', unitPrice: 'Unit price', materialCost: 'Material cost', scrapCost: 'Scrap cost', totalCost: 'Total cost', manufacturingCost: 'Manufacturing cost', salesCost: 'Sales cost', taxAmount: 'Tax' }
const ZH_LABELS = { summary: '摘要', title: '快速报价', projectNo: '项目编号', projectName: '项目名称', customer: '客户', status: '状态', quantity: '项目数量', superBom: '超级 BOM', technicalRevision: '技术 BOM 版本', costingRevision: '成本版本', quotationNo: '报价单号', total: '合计', configurationFacts: '配置事实', key: '键', value: '值', source: '来源', confidence: '置信度', evidence: '证据', technicalBom: '技术 BOM', level: '层级', lineKey: '行键', parent: '父项', materialNo: '物料号', description: '描述', specification: '规格', unit: '单位', ruleTrace: '规则轨迹', costing: '成本核算', unitPrice: '单价', materialCost: '材料成本', scrapCost: '损耗成本', totalCost: '总成本', manufacturingCost: '制造费用', salesCost: '销售费用', taxAmount: '税额' }
