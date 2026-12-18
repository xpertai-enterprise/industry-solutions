import type { ImportNode } from './contracts'

const mappingKeys = ['superBomNodeKey', 'componentRole', 'structureNodeType', 'objectClassRef', 'materialRef'] as const

/** Delta drafts inherit explicit ownership saved on the source PBOM occurrence. */
export function restoreImportNodeMapping(node: ImportNode): ImportNode {
  const restored = { ...node }
  for (const key of mappingKeys) {
    const stored = node.attributes?.[key]
    if (restored[key] === undefined && typeof stored === 'string') restored[key] = stored
  }
  return restored
}
