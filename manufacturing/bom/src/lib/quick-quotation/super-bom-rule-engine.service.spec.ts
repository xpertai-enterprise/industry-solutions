import 'reflect-metadata'
import {
  QuickQuoteSuperBomNode,
  QuickQuoteSuperBomRule
} from './quick-quotation.entities'
import { SuperBomRuleEngineService } from './super-bom-rule-engine.service'

describe('SuperBomRuleEngineService', () => {
  const service = new SuperBomRuleEngineService()

  it('produces a traceable BOM slice without mutating the published Super BOM nodes', () => {
    const root = node({ nodeKey: 'motor', nodeType: 'assembly', description: 'Motor', quantity: 1, baseIncluded: true })
    const standardBoard = node({ nodeKey: 'board_standard', parentNodeKey: 'motor', description: 'Standard board role', quantity: 1, baseIncluded: true })
    const outdoorBoard = node({ nodeKey: 'board_outdoor', parentNodeKey: 'motor', description: 'Outdoor board role', quantity: 1, baseIncluded: false })
    const rule = Object.assign(new QuickQuoteSuperBomRule(), {
      id: 'rule-id',
      code: 'OUTDOOR_BOARD',
      name: 'Use outdoor board',
      active: true,
      priority: 10,
      targetNodeKey: 'board_standard',
      action: 'replace' as const,
      condition: { all: [
        { factKey: 'environment', operator: 'eq' as const, value: 'outdoor' },
        { factKey: 'lead_wire_count', operator: 'gte' as const, value: 4 }
      ] },
      payload: {
        replacementNodeKey: 'board_outdoor',
        description: 'Outdoor four-lead board role',
        derivedFacts: [{ key: 'control_board_selection_key', value: 'OUTDOOR_4' }]
      }
    })

    const result = service.slice({
      nodes: [root, standardBoard, outdoorBoard],
      rules: [rule],
      facts: new Map([['environment', 'outdoor'], ['lead_wire_count', 4]])
    })

    expect(result.lines.find((line) => line.lineKey === 'board_standard')).toMatchObject({ included: false })
    expect(result.lines.find((line) => line.lineKey === 'board_outdoor')).toMatchObject({
      included: true,
      description: 'Outdoor four-lead board role',
      sourceType: 'rule',
      level: 1
    })
    expect(result.derivedFacts).toEqual([{ key: 'control_board_selection_key', value: 'OUTDOOR_4', ruleId: 'rule-id' }])
    expect(result.trace).toEqual([expect.objectContaining({ ruleCode: 'OUTDOOR_BOARD', matched: true })])
    expect(outdoorBoard.description).toBe('Outdoor board role')
    expect(outdoorBoard.baseIncluded).toBe(false)
  })

  it('keeps base lines unchanged when a rule does not match', () => {
    const result = service.slice({
      nodes: [node({ nodeKey: 'material', description: 'Material role', quantity: 1, baseIncluded: true })],
      rules: [Object.assign(new QuickQuoteSuperBomRule(), {
        id: 'rule-id', code: 'EXCLUDE_SPECIAL', name: 'Exclude', active: true, priority: 1,
        targetNodeKey: 'material', action: 'exclude' as const,
        condition: { factKey: 'special', operator: 'eq' as const, value: true }
      })],
      facts: new Map([['special', false]])
    })

    expect(result.lines[0]).toMatchObject({ included: true, sourceType: 'super_bom' })
    expect(result.trace[0]).toMatchObject({ matched: false })
  })

  it('rejects cyclic Super BOM parent relationships', () => {
    expect(() => service.slice({
      nodes: [
        node({ nodeKey: 'a', parentNodeKey: 'b', description: 'A', quantity: 1, baseIncluded: true }),
        node({ nodeKey: 'b', parentNodeKey: 'a', description: 'B', quantity: 1, baseIncluded: true })
      ],
      rules: [],
      facts: new Map()
    })).toThrow("parent cycle")
  })

  it('excludes an entire structure-role subtree', () => {
    const root = node({ nodeKey: 'root', nodeType: 'assembly', description: 'Root', baseIncluded: true })
    const assembly = node({ nodeKey: 'optional_assembly', parentNodeKey: 'root', nodeType: 'assembly', description: 'Optional assembly', baseIncluded: true })
    const child = node({ nodeKey: 'optional_material', parentNodeKey: 'optional_assembly', description: 'Optional material', baseIncluded: true })
    const result = service.slice({
      nodes: [root, assembly, child],
      rules: [Object.assign(new QuickQuoteSuperBomRule(), {
        id: 'exclude-rule', code: 'EXCLUDE_ASSEMBLY', name: 'Exclude assembly', active: true, priority: 1,
        targetNodeKey: 'optional_assembly', action: 'exclude' as const,
        condition: { factKey: 'include_optional', operator: 'eq' as const, value: false }
      })],
      facts: new Map([['include_optional', false]])
    })

    expect(result.lines.find((line) => line.lineKey === 'root')?.included).toBe(true)
    expect(result.lines.find((line) => line.lineKey === 'optional_assembly')?.included).toBe(false)
    expect(result.lines.find((line) => line.lineKey === 'optional_material')).toMatchObject({
      included: false,
      sourceType: 'rule'
    })
  })

  it('includes all ancestors when a deeply nested role is included', () => {
    const result = service.slice({
      nodes: [
        node({ nodeKey: 'root', nodeType: 'assembly', description: 'Root', baseIncluded: false }),
        node({ nodeKey: 'assembly', parentNodeKey: 'root', nodeType: 'assembly', description: 'Assembly', baseIncluded: false }),
        node({ nodeKey: 'material', parentNodeKey: 'assembly', description: 'Material', baseIncluded: false })
      ],
      rules: [Object.assign(new QuickQuoteSuperBomRule(), {
        id: 'include-rule', code: 'INCLUDE_MATERIAL', name: 'Include material', active: true, priority: 1,
        targetNodeKey: 'material', action: 'include' as const,
        condition: { factKey: 'selected', operator: 'eq' as const, value: true }
      })],
      facts: new Map([['selected', true]])
    })

    expect(result.lines.map((line) => [line.lineKey, line.included])).toEqual([
      ['root', true],
      ['assembly', true],
      ['material', true]
    ])
  })
})

function node(input: Partial<QuickQuoteSuperBomNode> & Pick<QuickQuoteSuperBomNode, 'nodeKey' | 'description'>) {
  return Object.assign(new QuickQuoteSuperBomNode(), {
    nodeType: 'material',
    unit: 'PC',
    position: 0,
    metadata: {},
    ...input
  })
}
