jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { PbomFeatureValueEntity, PbomNodeEntity } from '../../infrastructure/entities'
import { TechnicalNoticeInterpretationEntity } from '../infrastructure/technical-notice.entities'
import { assertBomChangeOperationsReviewed, compileClause, detectDuplicateOperationConflicts, matchNodes, matchNodesByHints, normalizeMaterialCandidates } from './bom-change-plan.service'

describe('BOM change-plan compiler', () => {
  const node = Object.assign(new PbomNodeEntity(), {
    nodeKey: 'NODE-FAN', itemNumber: '84350022-01A-R', name: 'Cooling fan', quantity: 1, unit: 'EA',
    attributes: { role: 'cooling_fan', material_grade: 'POLYMER' }
  })
  const interpretation = Object.assign(new TechnicalNoticeInterpretationEntity(), {
    contractSnapshot: {
      featureContracts: [
        { featureKey: 'system_voltage', ownerKind: 'root' },
        { featureKey: 'material_grade', ownerKind: 'component_role', ownerRef: 'cooling_fan' }
      ]
    }
  })

  it('matches governed suffix variants without replacing the original material number', () => {
    expect([...normalizeMaterialCandidates('84350022-01A-R')]).toEqual(['84350022-01A-R', '84350022-01A', '84350022-01'])
    expect(matchNodes([node], '84350022-01')).toEqual([node])
  })

  it('compiles one uniquely targeted operation when the asserted old value matches PBOM', () => {
    const result = compileClause({
      clauseId: 'change-001', rawText: 'Update fan quantity from 1 to 2', operationType: 'update_quantity',
      sourceComponent: { materialNumber: '84350022-01' }, oldValue: 1, newValue: 2, quantity: 2, unit: 'EA'
    }, [], [node], [], interpretation)

    expect(result).toEqual({ operation: expect.objectContaining({
      clauseId: 'change-001', type: 'update_quantity', targetNodeKey: 'NODE-FAN', oldValue: 1, quantity: 2
    }) })
  })

  it('blocks an operation when the notification old value disagrees with PBOM current state', () => {
    const result = compileClause({
      clauseId: 'change-002', rawText: 'Update fan quantity from 3 to 2', operationType: 'update_quantity',
      sourceComponent: { materialNumber: '84350022-01' }, oldValue: 3, newValue: 2, quantity: 2, unit: 'EA'
    }, [], [node], [], interpretation)

    expect(result.conflict).toEqual(expect.objectContaining({
      code: 'old_value_mismatch', clauseId: 'change-002', candidateNodeKeys: ['NODE-FAN'],
      expectedOldValue: 3, actualValue: 1, proposedOperation: expect.objectContaining({ targetNodeKey: 'NODE-FAN' })
    }))
  })

  it('validates root Feature old values against the selected PBOM Feature snapshot', () => {
    const rootFeature = Object.assign(new PbomFeatureValueEntity(), {
      featureKey: 'system_voltage', normalizedValue: 400
    })
    const result = compileClause({
      clauseId: 'change-003', rawText: 'Change system voltage from 380 to 400', operationType: 'update_root_attribute',
      featureKey: 'system_voltage', oldValue: 380, newValue: 400
    }, [], [node], [rootFeature], interpretation)

    expect(result.conflict).toEqual(expect.objectContaining({
      code: 'old_value_mismatch', expectedOldValue: 380, actualValue: 400
    }))
  })

  it('does not reject structural replacement clauses only because their optional feature annotation is outside the contract', () => {
    const result = compileClause({
      clauseId: 'change-004', rawText: 'Replace the fan', operationType: 'replace_component',
      sourceComponent: { materialNumber: 'OLD-FAN' }, replacementMaterial: { materialNumber: 'NEW-FAN' },
      featureKey: 'fan_material_type'
    }, [], [Object.assign(new PbomNodeEntity(), { ...node, nodeKey: 'OLD', itemNumber: 'OLD-FAN' })], [], interpretation)

    expect(result.operation).toEqual(expect.objectContaining({
      clauseId: 'change-004', type: 'replace_component', targetNodeKey: 'OLD'
    }))
  })

  it('audits an explicitly identified replacement already present in PBOM instead of creating a duplicate mutation', () => {
    const result = compileClause({
      clauseId: 'change-005', rawText: 'Add the governed fan', operationType: 'add_component',
      destinationParent: { materialNumber: 'ROOT' }, replacementMaterial: { materialNumber: '84350022-01' },
      featureKey: 'fan_material_type'
    }, [], [node], [], interpretation)

    expect(result).toEqual({ excludedClause: expect.objectContaining({
      clauseId: 'change-005', disposition: 'already_satisfied', matchedNodeKeys: ['NODE-FAN']
    }) })
  })

  it('uses the direct parent material to disambiguate repeated automotive fasteners', () => {
    const assemblyA = Object.assign(new PbomNodeEntity(), { nodeKey: 'ASSEMBLY-A', itemNumber: 'AUTO-ASSY-A', name: 'Front drive assembly', level: 1, attributes: {} })
    const assemblyB = Object.assign(new PbomNodeEntity(), { nodeKey: 'ASSEMBLY-B', itemNumber: 'AUTO-ASSY-B', name: 'Rear drive assembly', level: 1, attributes: {} })
    const boltA = Object.assign(new PbomNodeEntity(), { nodeKey: 'BOLT-A', parentNodeKey: 'ASSEMBLY-A', itemNumber: 'AUTO-BOLT-001', name: 'Mounting bolt', level: 2, quantity: 4, unit: 'EA', attributes: { role: 'fastener' } })
    const boltB = Object.assign(new PbomNodeEntity(), { nodeKey: 'BOLT-B', parentNodeKey: 'ASSEMBLY-B', itemNumber: 'AUTO-BOLT-001', name: 'Mounting bolt', level: 2, quantity: 4, unit: 'EA', attributes: { role: 'fastener' } })
    const nodes = [assemblyA, assemblyB, boltA, boltB]

    expect(matchNodesByHints(nodes, { materialNumber: 'AUTO-BOLT-001', parentMaterialNumber: 'AUTO-ASSY-A' })).toEqual([boltA])
    expect(compileClause({
      clauseId: 'change-parent', rawText: 'Update front drive mounting bolt quantity', operationType: 'update_quantity',
      sourceComponent: { materialNumber: 'AUTO-BOLT-001', parentMaterialNumber: 'AUTO-ASSY-A' }, quantity: 6
    }, [], nodes, [], interpretation).operation).toEqual(expect.objectContaining({
      targetNodeKey: 'BOLT-A', reviewStatus: 'auto_validated', matchMode: 'hierarchy_exact', targetPath: expect.any(Array)
    }))
  })

  it('expands one governed all-matches clause into stable per-node operations', () => {
    const fasteners = ['FASTENER-1', 'FASTENER-2'].map((nodeKey, index) => Object.assign(new PbomNodeEntity(), {
      nodeKey, itemNumber: `AUTO-FASTENER-00${index + 1}`, name: 'Drive motor fastener', level: 2,
      quantity: 1, unit: 'EA', attributes: { role: 'fastener', material_grade: '8.8' }
    }))
    const result = compileClause({
      clauseId: 'change-all-fasteners', rawText: 'All fasteners use grade 10.9', operationType: 'update_component_attribute',
      sourceComponent: { componentRole: 'fastener', applyToAllMatches: true }, featureKey: 'material_grade', oldValue: '8.8', newValue: '10.9'
    }, [], fasteners, [], Object.assign(new TechnicalNoticeInterpretationEntity(), {
      contractSnapshot: { featureContracts: [{ featureKey: 'material_grade', ownerKind: 'component_role', ownerRef: 'fastener' }] }
    }))

    expect(result.operations).toHaveLength(2)
    expect(result.operations?.map((operation) => operation['operationKey'])).toEqual([
      'op:change-all-fasteners:FASTENER-1', 'op:change-all-fasteners:FASTENER-2'
    ])
  })

  it('keeps the uniquely resolved source when a move destination parent is ambiguous', () => {
    const source = Object.assign(new PbomNodeEntity(), {
      nodeKey: 'SENSOR-1', itemNumber: 'AUTO-SENSOR-001', name: 'Drive sensor', level: 2, attributes: { role: 'sensor' }
    })
    const parentA = Object.assign(new PbomNodeEntity(), {
      nodeKey: 'CONTROL-A', itemNumber: 'AUTO-CONTROL-001', name: 'Front controller', level: 1, attributes: { role: 'controller' }
    })
    const parentB = Object.assign(new PbomNodeEntity(), {
      nodeKey: 'CONTROL-B', itemNumber: 'AUTO-CONTROL-002', name: 'Rear controller', level: 1, attributes: { role: 'controller' }
    })

    const result = compileClause({
      clauseId: 'move-sensor',
      operationType: 'move_component',
      sourceComponent: { materialNumber: 'AUTO-SENSOR-001' },
      destinationParent: { componentRole: 'controller' },
      rawText: 'Move the drive sensor under the specified controller.'
    }, [], [source, parentA, parentB], [], interpretation)

    expect(result.conflict).toEqual(expect.objectContaining({
      code: 'destination_parent_ambiguous',
      candidateNodeKeys: ['CONTROL-A', 'CONTROL-B'],
      proposedOperation: expect.objectContaining({ targetNodeKey: 'SENSOR-1' })
    }))
  })

  it('turns repeated mutations of the same target property into an explicit conflict', () => {
    const duplicates = detectDuplicateOperationConflicts([
      { operationKey: 'op-1', clauseId: 'change-1', type: 'update_quantity', targetNodeKey: 'NODE-FAN', reviewStatus: 'candidate' },
      { operationKey: 'op-2', clauseId: 'change-2', type: 'update_quantity', targetNodeKey: 'NODE-FAN', reviewStatus: 'candidate' }
    ])
    expect(duplicates).toEqual([expect.objectContaining({
      code: 'duplicate_target_operation', operationKeys: ['op-1', 'op-2'], candidateNodeKeys: ['NODE-FAN']
    })])
  })

  it('rejects a direct confirmation attempt while any effective operation is unreviewed', () => {
    expect(() => assertBomChangeOperationsReviewed([
      { operationKey: 'op-pending', reviewStatus: 'candidate' },
      { operationKey: 'op-accepted', reviewStatus: 'accepted' }
    ])).toThrow(expect.objectContaining({ code: 'bom_change_plan_review_incomplete' }))
    expect(() => assertBomChangeOperationsReviewed([{ operationKey: 'op-accepted', reviewStatus: 'accepted' }])).not.toThrow()
  })
})
