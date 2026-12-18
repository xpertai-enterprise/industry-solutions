import 'reflect-metadata'
import { BomMaterialItem } from '../entities'
import type { SuperBomStructureIntentDto } from './quick-quotation.types'
import { PbomStructureProjectionService } from './pbom-structure-projection.service'

describe('PbomStructureProjectionService', () => {
  const service = new PbomStructureProjectionService()

  it('projects enabled roles, keeps ancestors and unmapped rows, and removes excluded role subtrees', () => {
    const root = item({ id: 'root', itemNumber: 'ROOT', structureLevel: 0 })
    const required = item({ id: 'required', parentId: 'root', itemNumber: 'REQ', structureLevel: 1 })
    const requiredChild = item({ id: 'required-child', parentId: 'required', itemNumber: 'REQ-CHILD', structureLevel: 2 })
    const optional = item({ id: 'optional', parentId: 'root', itemNumber: 'OPT', structureLevel: 1 })
    const optionalChild = item({ id: 'optional-child', parentId: 'optional', itemNumber: 'OPT-CHILD', structureLevel: 2 })
    const unmapped = item({ id: 'unmapped', parentId: 'root', itemNumber: 'SAFE', structureLevel: 1 })
    const trace = [{
      ruleId: 'rule-1', ruleCode: 'ENABLE_REQUIRED', action: 'include' as const,
      targetNodeKey: 'required_role', matched: true, factKeys: ['arbitrary_feature']
    }]
    const intent: SuperBomStructureIntentDto = {
      superBomVersionId: 'version-1',
      nodes: [{
        nodeKey: 'required_role', nodeType: 'assembly', description: 'Required role', quantity: 1,
        unit: 'PC', level: 0, sourceReferences: ['super-bom-node:required_role'], ruleTrace: trace
      }],
      derivedFacts: []
    }

    const result = service.project(
      [root, required, requiredChild, optional, optionalChild, unmapped],
      [
        { roleKey: 'required_role', sourceItemId: 'required', itemNumber: 'REQ' },
        { roleKey: 'optional_role', sourceItemId: 'optional', itemNumber: 'OPT' }
      ],
      intent,
      { rootId: 'root', matchId: 'match-1', candidateKey: 'candidate-1' }
    )

    expect(result.lines.map((line) => line.sourceNodeKey)).toEqual([
      'root', 'required', 'required-child', 'unmapped'
    ])
    expect(result.excludedItemIds).toEqual(expect.arrayContaining(['optional', 'optional-child']))
    expect(result.lines.find((line) => line.sourceNodeKey === 'root')).toMatchObject({
      projectionStatus: 'ancestor',
      projectionEvidence: ['retained-as-required-ancestor']
    })
    expect(result.lines.find((line) => line.sourceNodeKey === 'required')).toMatchObject({
      sourceRoleKey: 'required_role',
      projectionStatus: 'matched',
      ruleTrace: trace
    })
    expect(result.lines.find((line) => line.sourceNodeKey === 'unmapped')?.projectionStatus).toBe('unmapped')
    expect(result.issues.some((issue) => issue.code === 'unmapped_pbom_node')).toBe(false)
    expect(result.issues.some((issue) => issue.severity === 'error')).toBe(false)
  })

  it('warns for an unmapped assembly boundary but not for its ordinary leaf materials', () => {
    const root = item({ id: 'root', itemNumber: 'ROOT', structureLevel: 0 })
    const required = item({ id: 'required', parentId: 'root', itemNumber: 'REQ', structureLevel: 1 })
    const unmappedAssembly = item({ id: 'extra-assembly', parentId: 'root', itemNumber: 'EXTRA-ASM', structureLevel: 1 })
    const unmappedLeaf = item({ id: 'extra-leaf', parentId: 'extra-assembly', itemNumber: 'EXTRA-PART', structureLevel: 2 })
    const intent: SuperBomStructureIntentDto = {
      superBomVersionId: 'version-1',
      nodes: [role('required_role')],
      derivedFacts: []
    }

    const result = service.project(
      [root, required, unmappedAssembly, unmappedLeaf],
      [{ roleKey: 'required_role', sourceItemId: 'required' }],
      intent,
      { rootId: 'root', matchId: 'match-1', candidateKey: 'candidate-1' }
    )

    expect(result.issues.filter((issue) => issue.code === 'unmapped_pbom_node')).toEqual([
      expect.objectContaining({ message: expect.stringContaining('EXTRA-ASM') })
    ])
  })

  it('reports missing required and ambiguous single-cardinality role mappings as blockers', () => {
    const root = item({ id: 'root', itemNumber: 'ROOT', structureLevel: 0 })
    const first = item({ id: 'first', parentId: 'root', itemNumber: 'FIRST', structureLevel: 1 })
    const second = item({ id: 'second', parentId: 'root', itemNumber: 'SECOND', structureLevel: 1 })
    const intent: SuperBomStructureIntentDto = {
      superBomVersionId: 'version-1',
      nodes: [role('required_role'), role('missing_role')],
      derivedFacts: []
    }

    const result = service.project(
      [root, first, second],
      [
        { roleKey: 'required_role', sourceItemId: 'first', roleCardinality: 'single' },
        { roleKey: 'required_role', sourceItemId: 'second', roleCardinality: 'single' }
      ],
      intent,
      { rootId: 'root', matchId: 'match-1', candidateKey: 'candidate-1' }
    )

    expect(result.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'missing_required_role', severity: 'error' }),
      expect.objectContaining({ code: 'ambiguous_role_mapping', severity: 'error' })
    ]))
  })

  it('matches uppercase Super BOM node keys with normalized PBOM role keys', () => {
    const root = item({ id: 'root', itemNumber: 'ROOT', structureLevel: 0 })
    const stator = item({ id: 'stator', parentId: 'root', itemNumber: 'STATOR-001', structureLevel: 1 })
    const intent: SuperBomStructureIntentDto = {
      superBomVersionId: 'version-1',
      nodes: [role('MOTOR_ROOT'), role('STATOR')],
      derivedFacts: []
    }

    const result = service.project(
      [root, stator],
      [
        { roleKey: 'motor_root', sourceItemId: 'root', roleCardinality: 'single' },
        { roleKey: 'stator', sourceItemId: 'stator', roleCardinality: 'single' }
      ],
      intent,
      { rootId: 'root', matchId: 'match-1', candidateKey: 'candidate-1' }
    )

    expect(result.issues.some((issue) => issue.severity === 'error')).toBe(false)
    expect(result.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceNodeKey: 'root', sourceRoleKey: 'motor_root', projectionStatus: 'matched' }),
      expect.objectContaining({ sourceNodeKey: 'stator', sourceRoleKey: 'stator', projectionStatus: 'matched' })
    ]))
  })
})

function item(input: Partial<BomMaterialItem> & Pick<BomMaterialItem, 'id' | 'itemNumber'>): BomMaterialItem {
  return Object.assign(new BomMaterialItem(), {
    rootId: 'root',
    name: input.itemNumber,
    quantity: '1',
    unit: 'PC',
    ...input
  })
}

function role(nodeKey: string): SuperBomStructureIntentDto['nodes'][number] {
  return {
    nodeKey,
    nodeType: 'material',
    description: nodeKey,
    quantity: 1,
    unit: 'PC',
    level: 1,
    sourceReferences: [`super-bom-node:${nodeKey}`],
    ruleTrace: []
  }
}
