import { createHash } from 'node:crypto'
import * as XLSX from 'xlsx'
import { catalogDeclarationSchema, catalogMaterialSchema, catalogFeatureSchema, catalogValueSchema, materialIdentity, type CatalogDeclaration, type CatalogInspection, type CatalogIssue, type CatalogMaterial } from '../../../domain/material-catalog'

const headers = {
  '物料': ['物料编码', '版本', '名称', '工厂', '物料类别', '单位', '状态', '组件角色'],
  '物料特征': ['物料编码', '版本', '工厂', '特征编码', '值(JSON)', '单位'],
  '受控别名': ['物料编码', '版本', '工厂', '别名']
}
export function materialCatalogTemplate(): Buffer {
  const book = XLSX.utils.book_new()
  for (const [name, columns] of Object.entries(headers)) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([columns]), name)
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
}

/** Empty cells and malformed rows are evidence gaps, never fabricated defaults. */
export function inspectMaterialCatalog(file: { buffer: Buffer; originalname?: string }, rawDeclaration: CatalogDeclaration): CatalogInspection {
  const declaration = catalogDeclarationSchema.parse(rawDeclaration)
  if (!file.buffer.length || file.buffer.length > 20 * 1024 * 1024) throw new Error('catalog_file_size_invalid')
  const book = XLSX.read(file.buffer, { type: 'buffer', cellDates: false })
  const issues: CatalogIssue[] = [], materials: CatalogMaterial[] = []
  const rowsFor = (name: keyof typeof headers) => {
    const sheet = book.Sheets[name]
    if (!sheet) { issues.push({ code: 'catalog_sheet_missing', sheet: name, row: 1 }); return [] }
    const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: '', blankrows: true })
    if (!headers[name].every((h, i) => rows[0]?.[i] === h)) { issues.push({ code: 'catalog_headers_invalid', sheet: name, row: 1 }); return [] }
    return rows.slice(1).map((cells, index) => ({ cells: cells.map(c => String(c).trim()), row: index + 2 })).filter(r => r.cells.some(Boolean))
  }
  const byKey = new Map<string, CatalogMaterial>()
  for (const { cells: c, row } of rowsFor('物料')) {
    const parsed = catalogMaterialSchema.safeParse({ materialNo: c[0], version: c[1], name: c[2], plant: c[3], materialClass: c[4], unit: c[5], status: c[6], componentRoles: (c[7] ?? '').split('|').filter(Boolean), aliases: [], features: [], row })
    if (!parsed.success) { for (const issue of parsed.error.issues) issues.push({ code: 'catalog_item_invalid', sheet: '物料', row, field: issue.path.join('.') }); continue }
    const material = parsed.data, identity = materialIdentity(material)
    if (byKey.has(identity)) { issues.push({ code: 'catalog_identity_duplicate', sheet: '物料', row }); continue }
    if (!declaration.plants.includes(material.plant) || !declaration.materialClasses.includes(material.materialClass)) issues.push({ code: 'catalog_item_outside_scope', sheet: '物料', row })
    materials.push(material); byKey.set(identity, material)
  }
  for (const { cells: c, row } of rowsFor('物料特征')) {
    const material = byKey.get(materialIdentity({ materialNo: c[0], version: c[1], plant: c[2] }))
    if (!material) { issues.push({ code: 'catalog_feature_owner_missing', sheet: '物料特征', row }); continue }
    if (!c[3] || material.features.some(f => f.key === c[3])) { issues.push({ code: 'catalog_feature_key_invalid', sheet: '物料特征', row }); continue }
    try {
      const value = catalogValueSchema.parse(c[4] ? JSON.parse(c[4]) : null)
      const feature = catalogFeatureSchema.parse({ key: c[3], value, ...(c[5] ? { unit: c[5] } : {}), row })
      if (material.features.length >= 1000) throw new Error('catalog_too_many_features')
      material.features.push(feature)
    } catch { issues.push({ code: 'catalog_feature_value_invalid', sheet: '物料特征', row }) }
  }
  const aliasOwners = new Map<string, string>()
  for (const { cells: c, row } of rowsFor('受控别名')) {
    const identity = materialIdentity({ materialNo: c[0], version: c[1], plant: c[2] }), material = byKey.get(identity)
    if (!material || !c[3] || c[3].length > 160) { issues.push({ code: 'catalog_alias_invalid', sheet: '受控别名', row }); continue }
    const aliasKey = JSON.stringify([material.plant, c[3]])
    if (aliasOwners.has(aliasKey) && aliasOwners.get(aliasKey) !== identity) issues.push({ code: 'catalog_alias_ambiguous', sheet: '受控别名', row })
    aliasOwners.set(aliasKey, identity)
    material.aliases = [...new Set([...material.aliases, c[3]])]
  }
  if (materials.length !== declaration.expectedCount) issues.push({ code: 'catalog_count_mismatch', sheet: '物料', row: 1 })
  if (materials.length > 100000) issues.push({ code: 'catalog_too_large', sheet: '物料', row: 1 })
  return { fileName: file.originalname ?? 'material-catalog.xlsx', fileHash: createHash('sha256').update(file.buffer).digest('hex'), declaration, materials, issues, canPublish: !issues.length }
}
