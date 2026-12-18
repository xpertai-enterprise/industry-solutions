import { Injectable } from '@nestjs/common'
import type { BomMaterialItem } from '../entities'
import type { BomProductProfileComponentRow } from '../types'
import type {
  SuperBomRuleTraceEntry,
  SuperBomStructureIntentDto,
  TechnicalBomProjectionStatus,
  TechnicalBomValidationIssue
} from './quick-quotation.types'

export interface PbomStructureProjectionSource {
  rootId: string
  matchId: string
  candidateKey: string
}

export interface PbomStructureProjectionLine {
  lineKey: string
  parentLineKey?: string
  sourceNodeKey: string
  sourceRoleKey?: string
  projectionStatus: TechnicalBomProjectionStatus
  projectionEvidence: string[]
  nodeType: 'assembly' | 'material'
  materialNo?: string
  description: string
  specification?: string
  quantity: number
  unit: string
  position: number
  level: number
  sourceReferences: string[]
  ruleTrace: SuperBomRuleTraceEntry[]
}

export interface PbomStructureProjectionResult {
  lines: PbomStructureProjectionLine[]
  issues: TechnicalBomValidationIssue[]
  excludedItemIds: string[]
}

interface ResolvedRoleMapping {
  itemId: string
  roleKey: string
  row: BomProductProfileComponentRow
}

@Injectable()
export class PbomStructureProjectionService {
  project(
    items: BomMaterialItem[],
    componentRows: BomProductProfileComponentRow[],
    structureIntent: SuperBomStructureIntentDto,
    source: PbomStructureProjectionSource
  ): PbomStructureProjectionResult {
    const itemById = new Map(items.flatMap((item) => item.id ? [[item.id, item] as const] : []))
    if (!itemById.has(source.rootId)) throw new Error('Selected Standard PBOM root is not present in the projection input')
    const mappings = resolveRoleMappings(items, componentRows)
    const mappingsByItem = groupBy(mappings, (mapping) => mapping.itemId)
    const mappingsByRole = groupBy(mappings, (mapping) => mapping.roleKey)
    const intentByRole = new Map(
      structureIntent.nodes
        .filter((node) => node.nodeType !== 'operation')
        .flatMap((node) => {
          const roleKey = normalizeRoleKey(node.nodeKey)
          return roleKey ? [[roleKey, node] as const] : []
        })
    )
    const issues: TechnicalBomValidationIssue[] = []

    for (const roleKey of intentByRole.keys()) {
      if (!(mappingsByRole.get(roleKey)?.length)) {
        const sourceRoleKey = intentByRole.get(roleKey)?.nodeKey ?? roleKey
        issues.push({
          code: 'missing_required_role',
          severity: 'error',
          message: `Standard PBOM does not map required structure role '${sourceRoleKey}'`
        })
      }
    }
    for (const [roleKey, roleMappings] of mappingsByRole) {
      if (roleMappings.length <= 1) continue
      const repeatable = roleMappings.every((mapping) => mapping.row.roleCardinality === 'repeatable')
      if (!repeatable && intentByRole.has(roleKey)) {
        const sourceRoleKey = intentByRole.get(roleKey)?.nodeKey ?? roleKey
        issues.push({
          code: 'ambiguous_role_mapping',
          severity: 'error',
          message: `Structure role '${sourceRoleKey}' maps to multiple Standard PBOM rows but is not repeatable`
        })
      }
    }

    const activeMappedItemIds = new Set(
      mappings.filter((mapping) => intentByRole.has(mapping.roleKey)).map((mapping) => mapping.itemId)
    )
    const protectedAncestorIds = collectAncestorIds(items, activeMappedItemIds)
    const excluded = new Set<string>()
    for (const mapping of mappings) {
      if (!intentByRole.has(mapping.roleKey) && !protectedAncestorIds.has(mapping.itemId)) excluded.add(mapping.itemId)
    }
    cascadeExcludedItems(items, excluded)

    const keptItems = items.filter((item) => item.id && !excluded.has(item.id))
    const keptIds = new Set(keptItems.flatMap((item) => item.id ? [item.id] : []))
    const parentIds = new Set(keptItems.flatMap((item) => item.parentId && keptIds.has(item.parentId) ? [item.parentId] : []))
    const levels = calculateProjectedLevels(keptItems, source.rootId)
    const lines = keptItems.map((item, index): PbomStructureProjectionLine => {
      const itemId = requireItemId(item)
      const itemMappings = mappingsByItem.get(itemId) ?? []
      const matchedMapping = itemMappings.find((mapping) => intentByRole.has(mapping.roleKey))
      const intentNode = matchedMapping ? intentByRole.get(matchedMapping.roleKey) : undefined
      const projectionStatus: TechnicalBomProjectionStatus = matchedMapping
        ? 'matched'
        : protectedAncestorIds.has(itemId) ? 'ancestor' : 'unmapped'
      const nodeType = itemId === source.rootId || parentIds.has(itemId) ? 'assembly' : 'material'
      // Role mappings govern configurable structure/assembly boundaries. Ordinary
      // leaf materials are expected to remain under those boundaries and do not
      // each require their own Super BOM role. Keep them traceably without
      // turning every PBOM part into a validation warning.
      if (projectionStatus === 'unmapped' && nodeType === 'assembly') {
        issues.push({
          code: 'unmapped_pbom_node',
          severity: 'warning',
          message: `Standard PBOM assembly '${item.itemNumber ?? itemId}' has no structure role mapping and was retained safely`
        })
      }
      const parentId = item.parentId && keptIds.has(item.parentId) ? item.parentId : undefined
      const roleEvidence = matchedMapping?.row.evidenceText?.trim()
      return {
        lineKey: `pbom:${itemId}`,
        parentLineKey: parentId ? `pbom:${parentId}` : undefined,
        sourceNodeKey: itemId,
        sourceRoleKey: matchedMapping?.roleKey,
        projectionStatus,
        projectionEvidence: matchedMapping
          ? [`role:${matchedMapping.roleKey}`, ...(roleEvidence ? [roleEvidence] : [])]
          : projectionStatus === 'ancestor'
            ? ['retained-as-required-ancestor']
            : ['retained-by-safe-unmapped-policy'],
        nodeType,
        materialNo: item.itemNumber?.trim() || undefined,
        description: item.name?.trim() || item.chineseDescription?.trim() || item.itemNumber?.trim() || itemId,
        specification: item.chineseDescription?.trim() || item.material?.trim() || undefined,
        quantity: parsePositiveBomQuantity(item.quantity),
        unit: item.unit?.trim() || item.defaultUnit?.trim() || 'PC',
        position: item.sortIndex ?? index,
        level: levels.get(itemId) ?? Math.max(0, item.structureLevel ?? 0),
        sourceReferences: [
          `standard-pbom-root:${source.rootId}`,
          `standard-pbom-item:${itemId}`,
          `pbom-match:${source.matchId}`,
          `pbom-candidate:${source.candidateKey}`,
          ...(matchedMapping ? [`super-bom-role:${matchedMapping.roleKey}`] : [])
        ],
        ruleTrace: intentNode?.ruleTrace ?? []
      }
    })

    return { lines, issues, excludedItemIds: [...excluded] }
  }
}

function resolveRoleMappings(
  items: BomMaterialItem[],
  rows: BomProductProfileComponentRow[]
): ResolvedRoleMapping[] {
  const itemIds = new Set(items.flatMap((item) => item.id ? [item.id] : []))
  const idsByItemNumber = groupBy(
    items.filter((item) => item.id && item.itemNumber?.trim()),
    (item) => item.itemNumber?.trim() ?? ''
  )
  return rows.flatMap((row) => {
    const roleKey = normalizeRoleKey(row.roleKey)
    if (!roleKey) return []
    const directId = row.sourceItemId?.trim()
    if (directId && itemIds.has(directId)) return [{ itemId: directId, roleKey, row }]
    const itemNumber = row.itemNumber?.trim()
    const itemMatches = itemNumber ? idsByItemNumber.get(itemNumber) ?? [] : []
    if (itemMatches.length !== 1 || !itemMatches[0].id) return []
    return [{ itemId: itemMatches[0].id, roleKey, row }]
  })
}

function normalizeRoleKey(value: string | undefined): string | undefined {
  const key = value
    ?.trim()
    .toLocaleLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return key || undefined
}

function cascadeExcludedItems(items: BomMaterialItem[], excluded: Set<string>): void {
  let changed = true
  while (changed) {
    changed = false
    for (const item of items) {
      if (!item.id || !item.parentId || excluded.has(item.id) || !excluded.has(item.parentId)) continue
      excluded.add(item.id)
      changed = true
    }
  }
}

function collectAncestorIds(items: BomMaterialItem[], seeds: Set<string>): Set<string> {
  const byId = new Map(items.flatMap((item) => item.id ? [[item.id, item] as const] : []))
  const ancestors = new Set<string>()
  for (const seed of seeds) {
    let parentId = byId.get(seed)?.parentId
    const path = new Set<string>()
    while (parentId && byId.has(parentId) && !path.has(parentId)) {
      ancestors.add(parentId)
      path.add(parentId)
      parentId = byId.get(parentId)?.parentId
    }
  }
  return ancestors
}

function calculateProjectedLevels(items: BomMaterialItem[], rootId: string): Map<string, number> {
  const byId = new Map(items.flatMap((item) => item.id ? [[item.id, item] as const] : []))
  const levels = new Map<string, number>()
  const visit = (itemId: string, path: Set<string>): number => {
    const known = levels.get(itemId)
    if (known !== undefined) return known
    if (path.has(itemId)) throw new Error(`Standard PBOM contains a parent cycle at '${itemId}'`)
    const item = byId.get(itemId)
    if (!item || itemId === rootId || !item.parentId || !byId.has(item.parentId)) {
      levels.set(itemId, 0)
      return 0
    }
    const level = visit(item.parentId, new Set(path).add(itemId)) + 1
    levels.set(itemId, level)
    return level
  }
  for (const itemId of byId.keys()) visit(itemId, new Set())
  return levels
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const result = new Map<string, T[]>()
  for (const item of items) {
    const value = key(item)
    const group = result.get(value) ?? []
    group.push(item)
    result.set(value, group)
  }
  return result
}

function requireItemId(item: BomMaterialItem): string {
  if (!item.id) throw new Error('Standard PBOM item id is required for structure projection')
  return item.id
}

function parsePositiveBomQuantity(value?: string): number {
  if (!value?.trim()) return 1
  const parsed = Number(value.replace(',', '.').match(/[-+]?\d+(?:\.\d+)?/)?.[0])
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1
}
