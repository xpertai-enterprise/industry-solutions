jest.mock('@xpert-ai/plugin-sdk', () => ({ pluginArtifactTableName: (ns: string, key: string) => `plugin_${ns}_${key}` }))
import { componentChangeRecordSchema, componentEditSchema, type ComponentEdit } from './component-change-contracts'
import { editComponentRecord } from './component-edit'
import { appendComponentChanges } from './component-plan'
import { previewDocumentPlan } from './plan-preview'
import { compileDocumentPlan, type EngineeringLine, type EngineeringMatch } from './engineering'
import { assertDocumentAuthority, DOCUMENT_BOM_ENGINEERING_FEATURE } from './document-bom.store'
import { superBomFixture } from '../../../../scripts/super-bom-import/model-fixture'
import { parseSuperBomModel } from '../../domain/super-bom-model'
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const model = parseSuperBomModel(superBomFixture({ requirementCategories: [], features: [], nodes: [], rules: [] }))
const root: EngineeringLine = { key: 'root', parentKey: null, materialNo: 'AUTO-MOTOR', name: '汽车驱动总成', quantity: 1, unit: 'SET', attributes: {}, status: 'active', change: 'unchanged', materialStatus: 'formal' }
const component = { ...root, key: 'sensor', parentKey: 'root', materialNo: 'AUTO-SENSOR', name: '汽车温度传感器', quantity: 1, unit: 'PCS' }
const match: EngineeringMatch = { selectedRootId: id(1), rootContentHash: 'hash', candidates: [], features: [], lines: [root, component], algorithm: 'feature-contract-v1', evaluatedAt: '2026-01-01' }
const record = componentChangeRecordSchema.parse({ id: 'auto-sensor', title: '汽车测温', searchId: id(2), matchId: id(3), featuresId: id(4), type: 'add_component', targetNodeKey: 'root', materialName: '汽车新传感器', quantity: 6, unit: 'PCS', baseline: 'unknown', rationale: '依据汽车测温要求生成新组件草稿。', unresolved: ['安装接口待核实'], evidence: [{ sourceId: id(5), sourceRevision: '1', chunkId: 'auto-clause', quote: '汽车测温要求' }], featureKeys: [], requirements: {}, catalogStatus: 'local_only', createdAt: '2026-01-01' })
const edit = (command: ComponentEdit['command']): ComponentEdit => ({ id: record.id, matchId: record.matchId, featuresId: record.featuresId, reason: '人工核对汽车测温配置并调整草稿', command })
const command = (type: typeof record.type, targetNodeKey: string): ComponentEdit['command'] => ({ mode: 'edit', type, targetNodeKey, quantity: 6, unit: 'PCS', materialName: record.materialName })
it('converts an addition into a replacement at the original occurrence, and back into a child addition', () => {
  const replacement = componentChangeRecordSchema.parse(editComponentRecord(record, edit(command('replace_component', 'sensor')), match, id(9)))
  const plan = compileDocumentPlan(model, [], [], match, [], [replacement])
  expect(plan.operations.find(o => o.id === 'component:auto-sensor')).toMatchObject({ type: 'replace_component', targetNodeKey: 'sensor', quantity: 6 })
  const preview = previewDocumentPlan(match.lines, plan)
  expect(preview.lines).toHaveLength(2)
  expect(preview.lines.find(n => n.key === 'sensor')).toMatchObject({ name: record.materialName, quantity: 6 })
  const addition = editComponentRecord(replacement, edit(command('add_component', 'root')), match, id(9))
  expect(previewDocumentPlan(match.lines, compileDocumentPlan(model, [], [], match, [], [addition])).lines).toHaveLength(3)
  expect(match.lines[1]).toEqual(component)
  expect(addition.evidence).toEqual(record.evidence)
  expect(addition.unresolved).toEqual(record.unresolved)
})
it('withdraws deletion without hiding the source node and restores it without inventing a new component', () => {
  const removal = editComponentRecord(record, edit(command('remove_component', 'sensor')), match, id(9))
  const removed = compileDocumentPlan(model, [], [], match, [], [removal])
  expect(removed.operations.find(o => o.type === 'remove_component')).toMatchObject({ targetNodeKey: 'sensor' })
  const withdrawn = editComponentRecord(removal, edit({ mode: 'withdraw' }), match, id(9))
  const plan = compileDocumentPlan(model, [], [], match, [], [withdrawn])
  expect(plan.operations).toHaveLength(0)
  expect(plan.componentChanges[0]).toMatchObject({ withdrawn: true, humanEdit: { userId: id(9) } })
  expect(previewDocumentPlan(match.lines, plan).lines.find(n => n.key === 'sensor')).toMatchObject({ materialNo: 'AUTO-SENSOR', change: 'unchanged' })
  const restored = editComponentRecord(withdrawn, edit({ mode: 'restore' }), match, id(9))
  expect(compileDocumentPlan(model, [], [], match, [], [restored]).operations.some(o => o.type === 'remove_component')).toBe(true)
})
it('does not interpret removal or withdrawal as satisfying the linked requirement', () => {
  const linked = { ...record, type: 'remove_component' as const, targetNodeKey: 'sensor', featureKeys: ['sensor_type'], requirements: { sensor_type: 'RTD' } }
  const blockers: string[] = [], operations: any[] = []
  appendComponentChanges(model, [{ featureKey: 'sensor_type', value: 'RTD', confidence: 1, evidence: record.evidence }], match, [linked], operations, blockers)
  expect(blockers).toContain('feature_change_unresolved:sensor_type')
  appendComponentChanges(model, [], match, [{ ...linked, withdrawn: true }], operations, blockers)
  expect(operations).toHaveLength(1)
})
it('clears the formal code when a proposed material name changes and preserves source provenance', () => {
  const coded = { ...record, candidate: { id: 'master:AUTO-SENSOR', materialNo: 'AUTO-SENSOR', name: 'old', unit: 'PCS', source: 'material_master' as const, attributes: {}, checks: [], status: 'compatible' as const } }
  const updated = editComponentRecord(coded, edit(command('add_component', 'root')), match, id(9))
  expect(updated.candidate).toBeUndefined()
  expect(updated.searchId).toBe(record.searchId)
})
it('rejects invalid nodes, root changes, assembly replacement, unit changes, and quantities violating confirmed totals', () => {
  expect(() => editComponentRecord(record, edit(command('replace_component', 'missing')), match, id(9))).toThrow('实际节点')
  expect(() => editComponentRecord(record, edit(command('remove_component', 'root')), match, id(9))).toThrow('根节点')
  expect(() => editComponentRecord(record, edit(command('replace_component', 'sensor')), { ...match, lines: [...match.lines, { ...component, key: 'child', parentKey: 'sensor' }] }, id(9))).toThrow('完整候选子树')
  expect(() => editComponentRecord(record, edit({ ...command('update_quantity', 'sensor'), mode: 'edit', unit: 'EA' } as ComponentEdit['command']), match, id(9))).toThrow('原节点单位')
  expect(() => editComponentRecord({ ...record, quantityFeatureKey: 'count', requirements: { count: 2 } }, edit(command('add_component', 'root')), match, id(9))).toThrow('已确认要求 2')
  expect(componentEditSchema.safeParse(edit({ ...command('add_component', 'root'), quantity: -1 } as ComponentEdit['command'])).success).toBe(false)
})
it('requires an authenticated human surface for editing, withdrawal, and restoration', () => {
  const actor = { agentKey: 'Agent_BomEngineer', features: [DOCUMENT_BOM_ENGINEERING_FEATURE], scope: { userId: id(1), organizationId: id(2), tenantId: id(3) } }
  expect(() => assertDocumentAuthority({ ...actor, surface: 'agent' }, 'edit_component_change')).toThrow('human')
  expect(() => assertDocumentAuthority({ ...actor, surface: 'view' }, 'edit_component_change')).not.toThrow()
})
