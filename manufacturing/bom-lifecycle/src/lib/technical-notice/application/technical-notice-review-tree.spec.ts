import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
import type { SuperBomModel } from '../../domain/super-bom-model'
import { buildTechnicalNoticeReviewTree, type TechnicalNoticeReviewItemRow } from './technical-notice-review-tree'

describe('buildTechnicalNoticeReviewTree', () => {
  const model: SuperBomModel = superBomFixture({
    requirementCategories: [{ code: 'core', name: 'Core', position: 1, evidenceIds: [] }],
    features: [],
    featureBindings: [],
    sourceEvidence: [],
    rules: [],
    nodes: [{
      nodeKey: 'AUTO-MOTOR-001', nodeType: 'assembly', description: 'Automotive drive motor',
      quantity: 1, unit: 'PC', baseIncluded: true, position: 1,
      metadata: { materialNumber: 'AUTO-MOTOR-001', componentRole: 'root' }, evidenceIds: []
    }, {
      nodeKey: 'COOLING-ASSEMBLY', parentNodeKey: 'AUTO-MOTOR-001', nodeType: 'assembly',
      description: 'Cooling assembly', quantity: 1, unit: 'PC', baseIncluded: true, position: 2,
      metadata: { materialNumber: 'COOLING-001', componentRole: 'cooling_assembly' }, evidenceIds: []
    }, {
      nodeKey: 'COOLING-FAN', parentNodeKey: 'COOLING-ASSEMBLY', nodeType: 'material',
      description: 'Cooling fan', quantity: 1, unit: 'PC', baseIncluded: true, position: 3,
      metadata: { materialNumber: 'FAN-001', componentRole: 'cooling_fan' }, evidenceIds: []
    }]
  })

  it('places root Features and exact component changes on the frozen hierarchy', () => {
    const rows: TechnicalNoticeReviewItemRow[] = [item('feature-1', 'feature', {
      kind: 'feature', value: { featureKey: 'protection_grade', ownerType: 'root', rawValue: 'IP67', normalizedValue: 'IP67', confidence: .98 }
    }), item('change-1', 'clause', {
      kind: 'clause', value: {
        clauseId: 'change-1', rawText: 'Replace the cooling fan', operationType: 'replace_component',
        sourceComponent: { materialNumber: 'FAN-001' }, replacementMaterial: { materialNumber: 'FAN-002' }, confidence: .96
      }
    })]

    const projection = buildTechnicalNoticeReviewTree({
      interpretationId: 'interpretation-1', interpretationRevision: 4,
      superBom: { familyCode: 'AUTO-MOTOR', familyName: 'Automotive motor', version: '1.0', revision: 1, contentHash: 'hash' },
      selectedPbom: {
        rootId: 'pbom-root-1', itemNumber: 'AUTO-MOTOR-001', name: 'Automotive drive motor',
        version: 'A', revision: 3, sourceSystem: 'PLM', sourceFileName: 'AUTO-MOTOR-001.xlsx'
      },
      model, items: rows
    })

    expect(projection.nodes.find((node) => node.nodeKey === 'AUTO-MOTOR-001')?.features).toHaveLength(1)
    expect(projection.nodes.find((node) => node.nodeKey === 'COOLING-FAN')?.changes).toHaveLength(1)
    expect(projection.unlocated).toEqual([])
    expect(projection.selectedPbom).toEqual(expect.objectContaining({
      rootId: 'pbom-root-1', itemNumber: 'AUTO-MOTOR-001', revision: 3
    }))
  })

  it('keeps missing and ambiguous targets outside the tree instead of guessing', () => {
    const ambiguousModel = {
      ...model,
      nodes: [...model.nodes, {
        ...model.nodes[2], nodeKey: 'COOLING-FAN-B', position: 4
      }]
    }
    const rows = [item('change-ambiguous', 'clause', {
      kind: 'clause', value: {
        clauseId: 'change-ambiguous', rawText: 'Update cooling fan', operationType: 'update_component_attribute',
        sourceComponent: { componentRole: 'cooling_fan' }, featureKey: 'material', newValue: 'aluminum', confidence: .75
      }
    })]

    const projection = buildTechnicalNoticeReviewTree({
      interpretationId: 'interpretation-1', interpretationRevision: 4,
      superBom: { familyCode: 'AUTO-MOTOR', familyName: 'Automotive motor', version: '1.0', revision: 1, contentHash: 'hash' },
      model: ambiguousModel, items: rows
    })

    expect(projection.unlocated).toEqual([expect.objectContaining({
      locationStatus: 'ambiguous', nodeKeys: ['COOLING-FAN', 'COOLING-FAN-B']
    })])
    expect(projection.nodes.every((node) => node.changes.length === 0)).toBe(true)
  })
})

function item(id: string, kind: 'feature' | 'clause', payload: Record<string, unknown>): TechnicalNoticeReviewItemRow {
  return {
    id, kind, itemKey: id, payload: payload as never, evidenceCount: 1,
    evidence: [], reviewStatus: 'candidate', revision: 1
  }
}
