import { createHash } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import * as XLSX from 'xlsx'
import type { JsonObject, JsonValue, ValidationIssue } from '../../../domain/types'
import { normalizeUploadedFileName } from '../../nodes/source-package/uploaded-file-name'

const REQUIRED_HEADERS = ['结构级别', '编号']
const TREE_HEADERS = ['结构级别', '编号', '名称', '中文描述', '数量', '单位', '版本', '位号', '材质', '大小/量纲', '备注', '属性', '原始信息']
const FEATURE_HEADERS = ['特征编码', '特征名称', '规范值', '单位']
export const PBOM_RAW_IMPORT_SCHEMA = 'pbom-raw-structure-v1'

export interface PbomWorkbookNode {
  nodeKey: string
  parentNodeKey?: string
  level: number
  sortIndex: number
  itemNumber: string
  name: string
  description?: string
  quantity: number
  unit: string
  version?: string
  referenceDesignator?: string
  material?: string
  dimension?: string
  remark?: string
  attributes: JsonObject
}

export interface PbomWorkbookFeature {
  featureKey: string
  featureName: string
  normalizedValue: JsonValue
  unit?: string
  source?: 'feature_sheet' | 'root_fact'
}

export interface PbomWorkbookInspection {
  importMode?: 'structure_only' | 'legacy'
  fileName: string
  sourceFileHash: string
  worksheetName?: string
  root?: { rootExternalKey: string; itemNumber: string; name: string; description?: string; version: string }
  nodes: PbomWorkbookNode[]
  features: PbomWorkbookFeature[]
  validationIssues: ValidationIssue[]
  canCommit: boolean
}

@Injectable()
export class PbomWorkbookService {
  inspect(file: { buffer: Buffer; originalname?: string }): PbomWorkbookInspection {
    if (!file.buffer.length) throw new Error('标准 PBOM 工作簿为空')
    if (file.buffer.length > 20 * 1024 * 1024) throw new Error('标准 PBOM 工作簿不能超过 20 MB')
    let workbook: XLSX.WorkBook
    try { workbook = XLSX.read(file.buffer, { type: 'buffer', cellDates: false }) }
    catch (error) { throw new Error(`无法读取标准 PBOM 工作簿：${error instanceof Error ? error.message : '未知格式'}`) }
    const treeSheetName = workbook.SheetNames.find((name) => ['标准pbom', 'standardpbom'].includes(normalizeHeader(name)))
      ?? workbook.SheetNames.find((name) => hasRequiredHeaders(workbook.Sheets[name]))
    const issues: ValidationIssue[] = []
    const structureOnly = readImportProfile(workbook, issues)
    if (!treeSheetName) {
      return result(file, undefined, [], [], [{ code: 'pbom_sheet_missing', severity: 'error', message: '工作簿缺少包含“结构级别”和“编号”的标准 PBOM 工作表' }])
    }
    const sheet = workbook.Sheets[treeSheetName]
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: '', blankrows: true })
    const headerIndex = rows.findIndex((row) => REQUIRED_HEADERS.every((required) => row.some((value) => normalizeHeader(String(value)) === normalizeHeader(required))))
    const headers = new Map<string, number>()
    ;(rows[headerIndex] ?? []).forEach((value, index) => { const key = normalizeHeader(String(value)); if (key) headers.set(key, index) })
    const nodes: PbomWorkbookNode[] = []
    const levelStack = new Map<number, string>()
    for (let rowIndex = headerIndex + 1; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex] ?? []
      const itemNumber = cell(row, headers, ['编号', '物料号', 'itemnumber', 'materialno'])
      if (!itemNumber) continue
      const levelText = cell(row, headers, ['结构级别', '层级', 'level'])
      const level = Number(levelText)
      if (!Number.isInteger(level) || level < 0 || (structureOnly && !levelText)) {
        issues.push({ code: 'pbom_level_invalid', severity: 'error', target: `row:${rowIndex + 1}`, message: `第 ${rowIndex + 1} 行结构级别必须是非负整数` })
        continue
      }
      if (level > 0 && !levelStack.has(level - 1)) {
        issues.push({ code: 'pbom_parent_missing', severity: 'error', target: `row:${rowIndex + 1}`, message: `第 ${rowIndex + 1} 行找不到层级 ${level - 1} 的父节点` })
      }
      const nodeKey = `${rowIndex + 1}:${itemNumber}`
      const quantity = numberCell(cell(row, headers, ['数量', 'bom数量', 'quantity', 'qty']), structureOnly ? -1 : 1)
      if (quantity <= 0) issues.push({ code: 'pbom_quantity_invalid', severity: 'error', target: `row:${rowIndex + 1}`, message: `第 ${rowIndex + 1} 行数量必须大于 0` })
      const attributes = parseNodeAttributes(cell(row, headers, ['属性', 'attributes']), rowIndex + 1, issues)
      const rawText = cell(row, headers, ['原始信息', 'rawinformation', 'rawtext'])
      if (rawText) attributes['sourceRawText'] = rawText
      if (structureOnly) attributes['pbomImportMode'] = 'structure_only'
      nodes.push({
        nodeKey,
        parentNodeKey: level ? levelStack.get(level - 1) : undefined,
        level,
        sortIndex: nodes.length,
        itemNumber,
        name: cell(row, headers, ['名称', 'name']) || itemNumber,
        description: optionalCell(row, headers, ['中文描述', '描述', 'description']),
        quantity,
        unit: cell(row, headers, ['单位', 'unit']) || (structureOnly ? 'UNKNOWN' : 'EA'),
        version: optionalCell(row, headers, ['版本', 'version']),
        referenceDesignator: optionalCell(row, headers, ['位号', 'referencedesignator']),
        material: optionalCell(row, headers, ['材质', 'material']),
        dimension: optionalCell(row, headers, ['大小/量纲', '尺寸', 'dimension']),
        remark: optionalCell(row, headers, ['备注', 'remark']),
        attributes
      })
      levelStack.set(level, nodeKey)
      for (const key of [...levelStack.keys()]) if (key > level) levelStack.delete(key)
    }
    const roots = nodes.filter((node) => node.level === 0)
    if (roots.length !== 1) issues.push({ code: 'pbom_root_count_invalid', severity: 'error', message: `一个工作簿必须且只能包含一行层级 0，当前为 ${roots.length} 行` })
    const rootNode = roots[0]
    const sheetFeatures = readFeatures(workbook, issues)
    if (structureOnly && sheetFeatures.length) issues.push({ code: 'pbom_raw_import_features_forbidden', severity: 'error', message: '仅导入原始结构模式不接受特征值；请移除 PBOM特征 数据，导入后由系统 Agent 提取。' })
    const features = structureOnly ? [] : mergeFeatures(sheetFeatures, readRootFactFeatures(rootNode?.remark))
    const inferredCount = features.filter((feature) => feature.source === 'root_fact').length
    if (inferredCount) {
      issues.push({
        code: 'pbom_features_inferred_from_root_fact',
        severity: 'warning',
        message: sheetFeatures.length
          ? `已从根节点备注的 key=value 事实补充 ${inferredCount} 个 PBOM 特征；建议在新版“PBOM特征”工作表中显式维护`
          : `旧版工作簿未提供“PBOM特征”工作表；已从根节点备注的 key=value 事实识别 ${inferredCount} 个 PBOM 特征`
      })
    }
    if (!features.length) issues.push({ code: 'pbom_features_missing', severity: 'warning', message: '仅保存 BOM 结构及原始信息。请手动启动系统 Agent 提取并复核特征，再建立知识索引。' })
    const root = rootNode ? {
      rootExternalKey: `${rootNode.itemNumber}:${rootNode.version || '1'}`,
      itemNumber: rootNode.itemNumber,
      name: rootNode.name,
      description: rootNode.description,
      version: rootNode.version || '1'
    } : undefined
    return { ...result(file, treeSheetName, nodes, features, issues, root), importMode: structureOnly ? 'structure_only' : 'legacy' }
  }

  createTemplate(locale?: string) {
    const zh = locale?.toLowerCase().replace(/_/g, '-').startsWith('zh') !== false
    const workbook = XLSX.utils.book_new()
    const tree = XLSX.utils.aoa_to_sheet([TREE_HEADERS, [0, 'AUTO-MOTOR-ROOT-001', '汽车驱动电机', '标准成品根', 1, 'EA', '1.0'], [1, 'STATOR-001', '定子组件', '', 1, 'EA', '1.0']])
    tree['!cols'] = [12, 22, 24, 36, 12, 10, 18, 18, 22, 22, 36].map((wch) => ({ wch }))
    const features = XLSX.utils.aoa_to_sheet([FEATURE_HEADERS])
    features['!cols'] = [24, 28, 34, 12].map((wch) => ({ wch }))
    const instructions = XLSX.utils.aoa_to_sheet(zh ? [
      ['标准 PBOM 导入说明'], ['规则', '说明'], ['必填列', '标准PBOM 工作表必须包含“结构级别”和“编号”。'],
      ['层级', '根物料填 0；直接子件填 1；一个工作簿只允许一棵 PBOM 树。'],
      ['原始信息', '描述及原始信息保留原文，不将型号、材质或备注转换为特征。数量填写父装配内用量，未提供的单位留空。'],
      ['特征与索引', '本模板仅导入结构，PBOM特征表留空。导入后手动启动 Agent 提取并复核，再手动建立知识索引。'],
      ['版本', '重复导入同一根物料、版本和超级 BOM 时创建新修订并停用旧修订，不删除历史引用。']
    ] : [
      ['Standard PBOM import instructions'], ['Rule', 'Description'], ['Required', 'The PBOM sheet requires level and item number columns.'],
      ['Hierarchy', 'Use level 0 for the single root, level 1 for direct children. Quantities are per parent assembly; leave unknown units blank.'], ['Features', 'Raw structure only. Leave the feature sheet empty. Run Agent extraction, review, then index manually.']
    ])
    XLSX.utils.book_append_sheet(workbook, tree, zh ? '标准PBOM' : 'Standard PBOM')
    XLSX.utils.book_append_sheet(workbook, features, zh ? 'PBOM特征' : 'PBOM Features')
    XLSX.utils.book_append_sheet(workbook, instructions, zh ? '填写说明' : 'Instructions')
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['schema', PBOM_RAW_IMPORT_SCHEMA]]), zh ? '导入配置' : 'Import Config')
    return {
      fileName: zh ? '标准PBOM导入模板.xlsx' : 'standard-pbom-import-template.xlsx',
      buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    }
  }
}

function readImportProfile(workbook: XLSX.WorkBook, issues: ValidationIssue[]): boolean {
  const name = workbook.SheetNames.find(item => ['导入配置', 'importconfig'].includes(normalizeHeader(item)))
  if (!name) return false
  const rows = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets[name], { header: 1, raw: false, defval: '' })
  const schemas = rows.filter(row => normalizeHeader(String(row[0])) === 'schema')
  if (schemas.length !== 1 || schemas[0][1]?.trim() !== PBOM_RAW_IMPORT_SCHEMA) {
    issues.push({ code: 'pbom_import_profile_invalid', severity: 'error', message: `导入配置须声明唯一 schema：${PBOM_RAW_IMPORT_SCHEMA}` })
  }
  // A present but invalid profile must never fall back to automatic feature inference.
  return true
}

function readFeatures(workbook: XLSX.WorkBook, issues: ValidationIssue[]): PbomWorkbookFeature[] {
  const name = workbook.SheetNames.find((item) => ['pbom特征', 'pbomfeatures', 'features'].includes(normalizeHeader(item)))
  if (!name) return []
  const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, raw: false, defval: '', blankrows: false })
  const headers = new Map<string, number>()
  ;(rows[0] ?? []).forEach((value, index) => { const key = normalizeHeader(String(value)); if (key) headers.set(key, index) })
  const features: PbomWorkbookFeature[] = []
  for (let index = 1; index < rows.length; index += 1) {
    const row = rows[index] ?? []
    const featureKey = cell(row, headers, ['特征编码', 'featurekey', 'key'])
    if (!featureKey) continue
    const rawValue = cell(row, headers, ['规范值', '值', 'normalizedvalue', 'value'])
    if (!rawValue) {
      issues.push({ code: 'pbom_feature_value_missing', severity: 'error', target: `feature-row:${index + 1}`, message: `PBOM 特征第 ${index + 1} 行规范值不能为空` })
      continue
    }
    features.push({
      featureKey,
      featureName: cell(row, headers, ['特征名称', 'name']) || featureKey,
      normalizedValue: parseValue(rawValue),
      unit: optionalCell(row, headers, ['单位', 'unit']),
      source: 'feature_sheet'
    })
  }
  const duplicates = features.filter((item, index) => features.findIndex((other) => normalizeHeader(other.featureKey) === normalizeHeader(item.featureKey)) !== index)
  if (duplicates.length) issues.push({ code: 'pbom_feature_duplicate', severity: 'error', message: `PBOM 特征编码重复：${[...new Set(duplicates.map((item) => item.featureKey))].join('、')}` })
  return features
}

function readRootFactFeatures(remark?: string): PbomWorkbookFeature[] {
  if (!remark?.trim()) return []
  const features: PbomWorkbookFeature[] = []
  const ignoredKeys = new Set(['role', 'node_role', 'source', 'source_row', 'source_file'])
  const pattern = /([a-z][a-z0-9_.-]*)\s*=\s*([^；;\n]+)/gi
  for (const match of remark.matchAll(pattern)) {
    const featureKey = match[1]?.trim()
    const rawValue = match[2]?.trim()
    if (!featureKey || !rawValue || ignoredKeys.has(featureKey.toLowerCase())) continue
    features.push({
      featureKey,
      featureName: featureKey,
      normalizedValue: parseValue(rawValue),
      source: 'root_fact'
    })
  }
  return features
}

function mergeFeatures(sheetFeatures: PbomWorkbookFeature[], rootFactFeatures: PbomWorkbookFeature[]) {
  const byKey = new Map(sheetFeatures.map((feature) => [normalizeHeader(feature.featureKey), feature]))
  for (const feature of rootFactFeatures) {
    const key = normalizeHeader(feature.featureKey)
    if (!byKey.has(key)) byKey.set(key, feature)
  }
  return [...byKey.values()]
}

function result(file: { buffer: Buffer; originalname?: string }, worksheetName: string | undefined, nodes: PbomWorkbookNode[], features: PbomWorkbookFeature[], validationIssues: ValidationIssue[], root?: PbomWorkbookInspection['root']): PbomWorkbookInspection {
  return {
    fileName: normalizeUploadedFileName(file.originalname) || '标准PBOM工作簿.xlsx',
    sourceFileHash: createHash('sha256').update(file.buffer).digest('hex'),
    worksheetName,
    root,
    nodes,
    features,
    validationIssues,
    canCommit: Boolean(root) && !validationIssues.some((issue) => issue.severity === 'error')
  }
}

function hasRequiredHeaders(sheet?: XLSX.WorkSheet) {
  if (!sheet) return false
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: '', blankrows: false }).slice(0, 20)
  return rows.some((row) => REQUIRED_HEADERS.every((required) => row.some((value) => normalizeHeader(String(value)) === normalizeHeader(required))))
}
function cell(row: unknown[], headers: Map<string, number>, aliases: string[]) { const index = aliases.map(normalizeHeader).map((alias) => headers.get(alias)).find((value) => value !== undefined); return index === undefined ? '' : String(row[index] ?? '').trim() }
function optionalCell(row: unknown[], headers: Map<string, number>, aliases: string[]) { return cell(row, headers, aliases) || undefined }
function numberCell(value: string, fallback: number) { if (!value) return fallback; const number = Number(value); return Number.isFinite(number) ? number : -1 }
function normalizeHeader(value: string) { return value.trim().toLowerCase().replace(/[\s_\-./]+/g, '') }
function parseValue(value: string): JsonValue { const text = value.trim(); if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text); if (['true', '是', 'yes'].includes(text.toLowerCase())) return true; if (['false', '否', 'no'].includes(text.toLowerCase())) return false; if ((text.startsWith('[') && text.endsWith(']')) || (text.startsWith('{') && text.endsWith('}'))) { try { return JSON.parse(text) as JsonValue } catch { return text } } return text }

/** Raw reference facts are preserved independently of the active feature vocabulary. */
function parseNodeAttributes(text: string, row: number, issues: ValidationIssue[]): JsonObject {
  if (!text) return {}
  try {
    if (text.length > 16000) throw new Error('attributes too large')
    const value: unknown = JSON.parse(text)
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 100) throw new Error('attributes object required')
    if (Object.keys(value).some((key) => ['__proto__', 'prototype', 'constructor'].includes(key)) || Object.values(value).some((item) => item !== null && !['string', 'number', 'boolean'].includes(typeof item))) throw new Error('scalar reference facts required')
    return value as JsonObject
  } catch {
    issues.push({ code: 'pbom_attributes_invalid', severity: 'error', target: `row:${row}`, message: `第 ${row} 行属性必须为最多100个标量字段的 JSON 对象；数值单位使用同名字段加 _unit` })
    return {}
  }
}
