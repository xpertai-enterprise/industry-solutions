import { descriptionCoverageSchema } from './super-bom-description'
import { decodeSuperBomModelV3 } from './super-bom-exchange'
import { createHash } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import { z } from 'zod/v3'

const key = z.string().min(1).max(180)
const nullableText = z.string().nullable()
export const importFieldSchema = z.object({ key, label: key, segment: z.enum(['main', 'tail']), headerColumn: z.number().int().positive(),
  sourceColumns: z.array(z.number().int().positive()).min(1), cardinality: z.enum(['scalar', 'fragments']),
  kind: z.enum(['engineering_feature', 'description_feature', 'structure_attribute', 'source_attribute']), ownerKind: key,
  categoryKey: key, valueType: z.enum(['string', 'number']), featureKey: key.optional(), unit: key.optional() }).strict()
export const importRecordSchema = z.object({ recordId: key, lineNumbers: z.array(z.number().int().positive()).length(2),
  main: z.array(z.string()).max(500), tail: z.array(z.string()).max(500), rawLines: z.array(z.string()).length(2),
  values: z.record(z.union([nullableText, z.array(z.string())])), configurationId: key }).strict()
export const importNodeSchema = z.object({ nodeKey: key, parentNodeKey: key, configurationId: key, sourceRecordId: key,
  level: z.number().int().positive(), materialNumber: key, parentMaterialNumber: key, description: z.string(), bomItem: key,
  route: z.string(), path: z.string(), quantityDecimal: z.string().regex(/^-?\d+(\.\d+)?$/), unit: key,
  quantityState: z.enum(['positive', 'zero_source_quantity', 'negative_source_quantity']), sourceAttributesRef: key,
  featureValues: z.record(z.string()), parentFeatureValues: z.record(z.string()), nodeType: z.enum(['material', 'assembly']),
  componentRole: nullableText, engineeringClass: nullableText }).strict()
const rootValueSchema = z.object({ state: z.enum(['missing', 'observed']), value: z.union([z.string(), z.number(), z.null()]),
  exactDecimal: z.string().optional(), rawValue: z.string().optional(), sourceFieldKey: key, evidenceSelection: key }).strict()
export const importConfigurationSchema = z.object({ id: key, kind: z.literal('observed_configuration'), rootNodeKey: key,
  sourceIdentity: z.object({ rootMaterial: key, plant: key, salesOrder: key, salesOrderItem: key, workOrder: key }).strict(),
  sourceRecordIds: z.array(key), rootFeatureValues: z.record(rootValueSchema), defaultConfiguration: z.literal(false) }).strict()
const manifestSchema = z.object({ format: z.literal('super-bom-import-package'), schemaVersion: z.literal(3),
  status: key, profileId: key, sourceSha256: z.string().regex(/^[a-f0-9]{64}$/), counts: z.record(z.number().int().nonnegative()),
  target: z.object({ kind: z.literal('super_bom_family'), familyCode: key, mode: key }).strict(),
  files: z.array(z.object({ path: key, sha256: z.string().regex(/^[a-f0-9]{64}$/), bytes: z.number().int().nonnegative() }).strict()).max(12) }).strict()
const envelopeSchema = z.object({ sourceFileName: key, sha256: key, encoding: z.literal('utf-16le'), bomHex: z.literal('fffe'), preambleLines: z.array(z.string()).length(6) }).strict()
export const importFeatureSchema = z.object({ key, name: key, valueType: z.enum(['string', 'number']), unit: nullableText,
  ownerKind: key, categoryKey: key, sourceFieldKey: key, required: z.literal(false), allowedValuesMode: z.literal('unconstrained'),
  observedValues: z.array(z.object({ value: z.string(), occurrenceCount: z.number().int().positive() }).strict()),
  sourceAuthority: z.literal('observed_export'), semanticStatus: z.literal('source_defined') }).strict()
export const importMaterialSchema = z.object({ materialNumber: key, plant: key, descriptions: z.array(z.string()),
  sourceMaterialTypes: z.array(key), occurrenceNodeKeys: z.array(key) }).strict()
const REQUIRED_FILES = ['source-envelope.json', 'source-records.jsonl', 'field-definitions.json', 'feature-definitions.json',
  'configurations.json', 'nodes.jsonl', 'material-references.json', 'coverage.json', 'mapping-profile.json']
const ALLOWED_FILES = new Set(['manifest.json', ...REQUIRED_FILES, 'model.json', 'description-coverage.json'])
export type ImportSourceRecord = z.infer<typeof importRecordSchema>
export type ImportSourceNode = z.infer<typeof importNodeSchema>
export type ImportSourceField = z.infer<typeof importFieldSchema>
export type ImportConfiguration = z.infer<typeof importConfigurationSchema>
export const importDigest = (value: Buffer | string) => createHash('sha256').update(value).digest('hex')

function check(condition: boolean, code: string): asserts condition { if (!condition) throw new Error(code) }
/** Bound allocation during decompression, independently of attacker-controlled ZIP size metadata. */
export function readSuperBomArchiveMembers(buffer: Buffer) {
  check(buffer.length > 22 && buffer.length <= 20 * 1024 * 1024, 'import_package_size_invalid')
  let eocd = -1
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) if (buffer.readUInt32LE(i) === 0x06054b50 && i + 22 + buffer.readUInt16LE(i + 20) === buffer.length) { eocd = i; break }
  check(eocd >= 0, 'unsupported_super_bom_format')
  const count = buffer.readUInt16LE(eocd + 10), directoryStart = buffer.readUInt32LE(eocd + 16)
  check(count >= 2 && count <= 12 && buffer.readUInt16LE(eocd + 4) === 0 && buffer.readUInt16LE(eocd + 6) === 0 && buffer.readUInt16LE(eocd + 8) === count, 'import_zip_entries_invalid')
  check(directoryStart + buffer.readUInt32LE(eocd + 12) === eocd, 'import_zip_directory_invalid')
  let cursor = directoryStart, total = 0
  const files = new Map<string, Buffer>(), intervals: [number, number][] = []
  for (let i = 0; i < count; i++) {
    check(cursor + 46 <= eocd && buffer.readUInt32LE(cursor) === 0x02014b50, 'import_zip_directory_invalid')
    const flags = buffer.readUInt16LE(cursor + 8), method = buffer.readUInt16LE(cursor + 10), crc = buffer.readUInt32LE(cursor + 16)
    const compressed = buffer.readUInt32LE(cursor + 20), size = buffer.readUInt32LE(cursor + 24), length = buffer.readUInt16LE(cursor + 28), local = buffer.readUInt32LE(cursor + 42)
    check(!(flags & 1) && [0, 8].includes(method) && size < 48 * 1024 * 1024, 'import_member_size_or_method_invalid')
    total += size; check(total <= 96 * 1024 * 1024, 'import_expansion_limit')
    const next = cursor + 46 + length + buffer.readUInt16LE(cursor + 30) + buffer.readUInt16LE(cursor + 32)
    check(next <= eocd && local + 30 <= directoryStart && buffer.readUInt32LE(local) === 0x04034b50, 'import_zip_local_header_invalid')
    const name = buffer.subarray(cursor + 46, cursor + 46 + length).toString('utf8')
    check(ALLOWED_FILES.has(name) && !files.has(name), 'import_member_path_invalid')
    const localLength = buffer.readUInt16LE(local + 26), dataStart = local + 30 + localLength + buffer.readUInt16LE(local + 28), dataEnd = dataStart + compressed
    check(dataEnd <= directoryStart && buffer.subarray(local + 30, local + 30 + localLength).toString('utf8') === name && buffer.readUInt16LE(local + 8) === method && buffer.readUInt16LE(local + 6) === flags, 'import_zip_local_header_mismatch')
    check(intervals.every(([start, end]) => dataEnd <= start || local >= end), 'import_zip_overlapping_members')
    intervals.push([local, dataEnd])
    const packed = buffer.subarray(dataStart, dataEnd)
    const bytes = method === 0 ? Buffer.from(packed) : inflateRawSync(packed, { maxOutputLength: Math.max(1, size) })
    check(bytes.length === size && crc32(bytes) === crc, 'import_member_crc_or_size_mismatch')
    files.set(name, bytes); cursor = next
  }
  check(cursor === eocd && files.has('manifest.json'), 'import_member_missing')
  return files
}
export function readSuperBomPackageMembers(buffer: Buffer) {
  const files = readSuperBomArchiveMembers(buffer)
  check(REQUIRED_FILES.every(name => files.has(name)), 'import_member_missing')
  return files
}
const crcTable = Array.from({ length: 256 }, (_, value) => { for (let i = 0; i < 8; i++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1; return value >>> 0 })
function crc32(buffer: Buffer) { let crc = 0xffffffff; for (const value of buffer) crc = (crc >>> 8) ^ crcTable[(crc ^ value) & 255]; return (crc ^ 0xffffffff) >>> 0 }

export async function parseSuperBomImportPackage(buffer: Buffer) {
  const files = readSuperBomPackageMembers(buffer)
  const read = (name: string): unknown => JSON.parse(files.get(name)!.toString('utf8'))
  const rawManifest = read('manifest.json') as { schemaVersion?: unknown }
  check(rawManifest.schemaVersion === 3, '仅支持 v3 导入包，请先使用一次性转换工具升级')
  const manifest = manifestSchema.parse(rawManifest)
  const profile = read('mapping-profile.json') as { fields: unknown[] }
  check(manifest.profileId === 'dynamic-bom-two-line-tsv@1' && importDigest(stableSourceProfile(profile)) === 'e95423191df760adde14c42d6ac9a43dff70fa06da5eb0d248b12e40de8abf41', 'unsupported_source_mapping_profile')
  check(new Set(manifest.files.map(f => f.path)).size === manifest.files.length && manifest.files.length === files.size - 1, 'import_manifest_members_invalid')
  for (const member of manifest.files) {
    const bytes = files.get(member.path)
    check(Boolean(bytes && bytes.length === member.bytes && importDigest(bytes) === member.sha256), 'import_member_hash_mismatch')
  }
  const lines = <T extends z.ZodTypeAny>(name: string, schema: T): z.infer<T>[] => {
    const rows = files.get(name)!.toString('utf8').trimEnd().split('\n')
    check(rows.length <= 20000, 'import_record_limit')
    return rows.map((line, index) => { const result = schema.safeParse(JSON.parse(line)); if (!result.success) throw new Error(`import_row_invalid:${name}:${index + 1}:${result.error.message}`); return result.data })
  }
  const envelope = envelopeSchema.parse(read('source-envelope.json'))
  const fields = z.array(importFieldSchema).min(1).max(500).parse(read('field-definitions.json'))
  check(stableSourceProfile(fields) === stableSourceProfile(profile.fields), 'import_field_profile_mismatch')
  const records = lines('source-records.jsonl', importRecordSchema)
  const configurations = z.array(importConfigurationSchema).max(20000).parse(read('configurations.json'))
  const nodes = lines('nodes.jsonl', importNodeSchema)
  const features = z.array(importFeatureSchema).max(500).parse(read('feature-definitions.json'))
  const materials = z.array(importMaterialSchema).max(20000).parse(read('material-references.json'))
  const reconstructed = Buffer.concat([Buffer.from('fffe', 'hex'), Buffer.from(envelope.preambleLines.join('') + records.flatMap(r => r.rawLines).join(''), 'utf16le')])
  check(importDigest(reconstructed) === manifest.sourceSha256 && envelope.sha256 === manifest.sourceSha256, 'import_source_reconstruction_failed')
  const result = { manifest, envelope, fields, records, configurations, nodes, features, materials, files,
    descriptionCoverage: files.has('description-coverage.json') ? z.array(descriptionCoverageSchema).max(40000).parse(read('description-coverage.json')) : undefined,
    packageHash: importDigest(buffer), model: files.has('model.json') ? decodeSuperBomModelV3(read('model.json')) : undefined }
  validateImportContents(result)
  for (const target of [...(result.model?.featureAssignments ?? []).map(a => ({ kind: a.ownerKind, ref: a.ownerRef })), ...(result.model?.featureUsages ?? []).map(u => ({ kind: u.targetOwnerKind, ref: u.targetOwnerRef }))]) {
    if (target.kind === 'material') check(materials.some(m => m.materialNumber === target.ref), 'import_material_owner_reference_missing')
    if (target.kind === 'node_instance') check(nodes.some(n => n.nodeKey === target.ref), 'import_node_owner_reference_missing')
  }
  return result
}
export type ParsedSuperBomImport = Awaited<ReturnType<typeof parseSuperBomImportPackage>>

function validateImportContents(input: Omit<ParsedSuperBomImport, 'model'> & { model?: unknown }) {
  const { fields, records, configurations, nodes, features, materials, manifest } = input
  const recordMap = new Map(records.map(r => [r.recordId, r])), nodeMap = new Map(nodes.map(n => [n.nodeKey, n]))
  const configs = new Map(configurations.map(c => [c.id, c])), roots = new Set(configurations.map(c => c.rootNodeKey))
  check(roots.size === configurations.length && [...roots].every(root => !nodeMap.has(root)), 'import_root_identity_invalid')
  check(recordMap.size === records.length && nodeMap.size === nodes.length && configs.size === configurations.length, 'import_duplicate_identity')
  check(new Set(fields.map(f => f.key)).size === fields.length, 'import_duplicate_field')
  const fieldMap = new Map(fields.map(f => [f.key, f]))
  let nonempty = 0, engineeringPresent = 0, engineeringMissing = 0
  for (const record of records) {
    const used = new Set<string>()
    check(configs.has(record.configurationId) && Object.keys(record.values).length === fields.length, 'import_record_scope_invalid')
    for (const [i, segment] of (['main', 'tail'] as const).entries()) check(JSON.stringify(record[segment]) === JSON.stringify(record.rawLines[i].replace(/[\r\n]+$/, '').split('\t')), 'import_raw_cells_mismatch')
    for (const field of fields) {
      const values = field.sourceColumns.map(column => {
        const cell = `${field.segment}:${column}`; check(!used.has(cell), 'import_duplicate_cell_mapping'); used.add(cell)
        return record[field.segment][column - 1]?.trim() ?? ''
      })
      const value = field.cardinality === 'fragments' ? values : values[0] || null
      check(JSON.stringify(value) === JSON.stringify(record.values[field.key]), `import_field_value_mismatch:${record.recordId}:${field.key}`)
      if (field.kind === 'engineering_feature') { if (value === null) engineeringMissing++; else engineeringPresent++ }
    }
    for (const segment of ['main', 'tail'] as const) record[segment].forEach((value, index) => { if (value.trim()) { nonempty++; check(used.has(`${segment}:${index + 1}`), 'import_unmapped_nonempty_cell') } })
  }
  const memberships = configurations.flatMap(c => c.sourceRecordIds)
  check(memberships.length === records.length && new Set(memberships).size === records.length && memberships.every(id => recordMap.has(id)), 'import_configuration_membership_invalid')
  for (const config of configurations) {
    const rows = config.sourceRecordIds.map(id => recordMap.get(id)!)
    check(rows.every(r => r.configurationId === config.id), 'import_configuration_scope_mismatch')
    const identity = config.sourceIdentity
    check(rows.every(r => [1, 23, 26, 27, 28].map(column => r.main[column].trim()).join('\u0000') ===
      [identity.rootMaterial, identity.plant, identity.salesOrder, identity.salesOrderItem, identity.workOrder].join('\u0000')), 'import_source_identity_mismatch')
    for (const field of fields.filter(f => f.kind === 'engineering_feature')) {
      const values = new Set(rows.map(r => r.values[field.key]).filter(value => value !== null))
      const fact = config.rootFeatureValues[field.featureKey!]
      check(values.size <= 1 && Boolean(fact), 'import_configuration_feature_conflict')
      const raw = [...values][0] ?? null
      check(fact.value === (raw === null ? null : field.valueType === 'number' ? Number(raw) : raw), 'import_configuration_feature_mismatch')
      check(fact.state === (raw === null ? 'missing' : 'observed') && fact.sourceFieldKey === field.key, 'import_configuration_feature_state_mismatch')
      if (raw !== null && field.valueType === 'number') check(fact.rawValue === raw, 'import_configuration_raw_value_mismatch')
    }
  }
  for (const node of nodes) {
    const record = recordMap.get(node.sourceRecordId)
    check(Boolean(record && record.configurationId === node.configurationId), 'import_node_scope_invalid')
    check(node.quantityDecimal === record!.main[21].trim() && node.materialNumber === record!.main[19].trim() && node.description === record!.main[20].trim(), 'import_node_source_mismatch')
    const cells = record!.main.map(cell => cell.trim())
    check(node.level === Number(cells[3]) && node.parentMaterialNumber === cells[10] && node.bomItem === cells[18] && node.route === cells[5] && node.path === cells[6] && node.unit === cells[22], 'import_node_attributes_mismatch')
    check(node.sourceAttributesRef === record!.recordId && Object.keys(node.featureValues).length === 1 && node.featureValues['component_specification_text'] === cells[20]
      && Object.keys(node.parentFeatureValues).length === 1 && node.parentFeatureValues['parent_specification_text'] === cells[13], 'import_node_features_mismatch')
    check(node.quantityState === (Number(node.quantityDecimal) < 0 ? 'negative_source_quantity' : Number(node.quantityDecimal) === 0 ? 'zero_source_quantity' : 'positive'), 'import_quantity_state_mismatch')
    const parent = nodeMap.get(node.parentNodeKey)
    check(node.level === 1 ? roots.has(node.parentNodeKey) && configs.get(node.configurationId)!.rootNodeKey === node.parentNodeKey
      : Boolean(parent && parent.level === node.level - 1 && parent.configurationId === node.configurationId && parent.materialNumber === node.parentMaterialNumber), 'import_parent_invalid')
  }
  check(new Set(nodes.map(n => n.sourceRecordId)).size === records.length && nodes.length === records.length, 'import_node_coverage_invalid')
  for (const feature of features) {
    check(fieldMap.get(feature.sourceFieldKey)?.featureKey === feature.key, 'import_feature_field_mismatch')
    const observed = new Map<string, number>()
    for (const record of records) { const value = record.values[feature.sourceFieldKey]; if (typeof value === 'string') observed.set(value, (observed.get(value) ?? 0) + 1) }
    check(observed.size === feature.observedValues.length && feature.observedValues.every(v => observed.get(v.value) === v.occurrenceCount), 'import_observed_values_mismatch')
  }
  check(features.length === fields.filter(f => f.featureKey).length, 'import_feature_definition_coverage_invalid')
  const materialNodes = materials.flatMap(m => m.occurrenceNodeKeys)
  check(materialNodes.length === nodes.length && new Set(materialNodes).size === nodes.length && materialNodes.every(key => nodeMap.has(key)), 'import_material_coverage_invalid')
  check(new Set(materials.map(material => `${material.plant}:${material.materialNumber}`)).size === materials.length, 'import_duplicate_material')
  for (const material of materials) check(material.occurrenceNodeKeys.every(key => {
    const node = nodeMap.get(key)!
    return node.materialNumber === material.materialNumber && configs.get(node.configurationId)!.sourceIdentity.plant === material.plant && material.descriptions.includes(node.description)
  }), 'import_material_reference_mismatch')
  const measured = { records: records.length, nodes: nodes.length, sourceFields: fields.length, featureDefinitions: features.length,
    configurations: configurations.length, configurationRoots: configurations.length, componentMaterials: materials.length,
    rootMaterials: new Set(configurations.map(c => c.sourceIdentity.rootMaterial)).size,
    sourceNonemptyCells: nonempty, engineeringNonemptyCells: engineeringPresent, engineeringMissingCells: engineeringMissing,
    negativeQuantityNodes: nodes.filter(n => Number(n.quantityDecimal) < 0).length, zeroQuantityNodes: nodes.filter(n => Number(n.quantityDecimal) === 0).length }
  for (const [key, value] of Object.entries(measured)) check(manifest.counts[key] === value, `import_count_mismatch:${key}`)
}

function stableSourceProfile(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(stableSourceProfile).join(',') + ']'
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stableSourceProfile((value as Record<string, unknown>)[key])).join(',') + '}'
  return JSON.stringify(value)
}
