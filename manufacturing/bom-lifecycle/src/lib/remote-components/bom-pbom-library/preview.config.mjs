import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const componentRoot = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(componentRoot, '../../../../../../../xpert')
const familyId = '10000000-0000-4000-8000-000000000001'
const version1Id = '20000000-0000-4000-8000-000000000001'
const version2Id = '20000000-0000-4000-8000-000000000002'
const version3Id = '20000000-0000-4000-8000-000000000003'
const rootId = '30000000-0000-4000-8000-000000000001'
const availableFeatures = [
  { key: 'platform', name: '整车平台', valueType: 'enum', options: [{ value: 'EV-A', label: 'EV-A' }], unit: '' },
  { key: 'environment_condition', name: '环境条件', valueType: 'enum', options: [{ value: 'AUTO-ENV-A', label: '汽车环境 A' }, { value: 'AUTO-ENV-B', label: '汽车环境 B' }], unit: '' },
  { key: 'suppliers', name: '汽车零部件供应商', valueType: 'multi_enum', options: [{ value: 'AUTO-A', label: '供应商 A' }, { value: 'AUTO-B', label: '供应商 B' }], unit: '' },
  { key: 'temperature_limit', name: '汽车电机温度阈值', valueType: 'number', options: [], unit: '°C' },
  { key: 'heater', name: '汽车电机加热器', valueType: 'boolean', options: [], unit: '' }
]

const superBomOptions = [
  { id: version3Id, version: '3.0.0', familyId, familyCode: 'MOTOR_01', familyName: '汽车驱动电机', label: 'MOTOR_01 / 3.0.0', contentHash: 'super-content-v3' },
  { id: version2Id, version: '2.0.0', familyId, familyCode: 'MOTOR_01', familyName: '汽车驱动电机', label: 'MOTOR_01 / 2.0.0', contentHash: 'super-content-v2' },
  { id: version1Id, version: '1.0.0', familyId, familyCode: 'MOTOR_01', familyName: '汽车驱动电机', label: 'MOTOR_01 / 1.0.0', contentHash: 'super-content-v1' }
]

const currentRoot = {
  id: rootId,
  rootExternalKey: 'AUTO-MOTOR-PBOM-001:1.0',
  itemNumber: 'AUTO-MOTOR-PBOM-001',
  name: '汽车驱动电机标准 PBOM',
  description: '用于企业级 PBOM 库交互验证的合成样例',
  version: '1.0',
  revision: 2,
  productFamily: 'MOTOR_01',
  status: 'active',
  sourceType: 'upload',
  sourceSystem: 'workbook',
  sourceRevision: 'SOURCE-R2',
  superBomFamilyId: familyId,
  superBomVersionId: version1Id,
  superBomVersion: '1.0.0',
  sourceFileName: '汽车驱动电机标准PBOM.xlsx',
  nodeCount: 28,
  featureCount: 3,
  contentHash: 'pbom-content-r2',
  importedAt: '2026-08-16T08:00:00.000Z',
  updatedAt: '2026-08-16T08:00:00.000Z'
}

const previewRoots = [
  currentRoot,
  ...Array.from({ length: 8 }, (_, index) => ({
    ...currentRoot,
    id: `31000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    rootExternalKey: `AUTO-MOTOR-PBOM-${String(index + 2).padStart(3, '0')}:1.0`,
    itemNumber: `AUTO-MOTOR-PBOM-${String(index + 2).padStart(3, '0')}`,
    name: `汽车驱动电机标准 PBOM ${String(index + 2).padStart(2, '0')}`,
    revision: 1,
    nodeCount: 28,
    contentHash: `pbom-content-preview-${index + 2}`
  }))
]

const detail = (root) => ({
  root,
  nodes: [
    { id: `${root.id}:1`, level: 0, itemNumber: root.itemNumber, name: '汽车驱动电机总成', quantity: 1, unit: 'EA', version: '1.0' },
    { id: `${root.id}:2`, level: 1, itemNumber: 'AUTO-MOTOR-STATOR-001', name: '定子组件', quantity: 1, unit: 'EA', version: '1.0' },
    { id: `${root.id}:3`, level: 1, itemNumber: 'AUTO-MOTOR-ROTOR-001', name: '转子组件', quantity: 1, unit: 'EA', version: '1.0' },
    { id: `${root.id}:4`, level: 1, itemNumber: 'AUTO-MOTOR-COOLING-001', name: '冷却组件', quantity: 1, unit: 'EA', version: '1.0' },
    ...Array.from({ length: 24 }, (_, index) => ({
      id: `${root.id}:${index + 5}`,
      level: 2,
      itemNumber: `AUTO-MOTOR-PART-${String(index + 1).padStart(3, '0')}`,
      name: `汽车驱动电机标准零件 ${String(index + 1).padStart(2, '0')}`,
      quantity: index % 3 + 1,
      unit: 'PC',
      version: '1.0',
      description: '用于验证密集 PBOM 结构列表的中性汽车行业样例'
    }))
  ],
  features: [
    { id: `${root.id}:platform`, featureKey: 'platform', featureName: '整车平台', normalizedValue: 'EV-A', valueSource: 'upload:feature_sheet' },
    { id: `${root.id}:rated_power`, featureKey: 'rated_power', featureName: '额定功率', normalizedValue: 150, unit: 'kW', valueSource: 'upload:feature_sheet' },
    { id: `${root.id}:rated_voltage`, featureKey: 'rated_voltage', featureName: '额定电压', normalizedValue: 800, unit: 'V', valueSource: 'upload:feature_sheet' }
  ],
  projections: [{ knowledgebaseId: 'kb-domain-demo', rootContentHash: root.contentHash, status: 'indexed', chunkCount: 1, documentId: `document:${root.id}`, folderId: `folder:${root.superBomVersion}`, folderPath: `super-bom/MOTOR_01/${root.superBomVersion}`, indexedAt: root.updatedAt }]
})

export default {
  title: 'Standard PBOM Library · Remote View Preview',
  workspaceRoot,
  instanceId: 'bom-pbom-library-preview',
  component: { root: componentRoot, runtime: 'react' },
  hostContext: {
    manifest: { key: 'bom_lifecycle_pbom_library' },
    payload: {},
    initialQuery: { page: 1, pageSize: 100, selectionId: rootId, parameters: {} },
    locale: 'zh-Hans',
    theme: { mode: 'light', density: 'compact', tokens: {} },
    debug: { enabled: false, production: true }
  },
  state: {
    roots: structuredClone(previewRoots),
    details: Object.fromEntries(previewRoots.map((root) => [root.id, detail(structuredClone(root))])),
    superBomOptions: structuredClone(superBomOptions),
    actionLog: []
  },
  async handleRequest(message, { state }) {
    if (message.type === 'requestData') {
      const table = message.query?.parameters?.table ?? 'library'
      if (table === 'feature_options') {
        const current = state.details[message.query?.parameters?.rootId]
        const items = current?.root.status === 'active' ? availableFeatures.filter(feature => !current.features.some(value => value.featureKey === feature.key)) : []
        return { data: { items, total: items.length, meta: { table, revision: current?.root.revision } } }
      }
      if (table === 'detail') return { data: { item: state.details[message.query?.parameters?.rootId] ?? null, meta: { table } } }
      const status = message.query?.parameters?.status ?? 'active'
      const search = String(message.query?.search ?? '').toLowerCase()
      const items = state.roots.filter((root) => (status === 'all' || root.status === status) && (!search || JSON.stringify(root).toLowerCase().includes(search)))
      return { data: { items, total: items.length, meta: { table, superBomOptions: state.superBomOptions, sync: { configured: false } } } }
    }
    if (message.type === 'invokeClientCommand') return { result: { success: true, status: 'opened', target: message.payload?.target } }
    if (message.type === 'executeAction') {
      const input = message.input ?? {}
      state.actionLog.push({ actionKey: message.actionKey, input: structuredClone(input) })
      if (message.actionKey === 'add_pbom_feature') {
        const current = state.details[input.rootId]
        const feature = availableFeatures.find(item => item.key === input.featureKey)
        if (!current || current.root.status !== 'active' || current.root.revision !== input.expectedRevision || !feature || current.features.some(item => item.featureKey === feature.key)) return { result: { success: false, message: 'PBOM 已变化，请刷新' } }
        if (state.failNextFeatureSave) { state.failNextFeatureSave = false; return { result: { success: false, message: '测试保存失败，请重试' } } }
        const nextRoot = { ...current.root, id: `32000000-0000-4000-8000-${String(state.actionLog.length).padStart(12, '0')}`, revision: current.root.revision + 1, featureCount: current.features.length + 1, contentHash: `preview-manual-${state.actionLog.length}` }
        current.root.status = 'inactive'
        state.roots.find(root => root.id === input.rootId).status = 'inactive'
        state.roots.unshift(nextRoot)
        state.details[nextRoot.id] = { ...structuredClone(current), root: nextRoot, features: [...structuredClone(current.features), { id: `${nextRoot.id}:${feature.key}`, featureKey: feature.key, featureName: feature.name, normalizedValue: input.value, unit: feature.unit, valueSource: 'manual' }], projections: [] }
        return { result: { success: true, refresh: false, data: { root: nextRoot } } }
      }
      if (message.actionKey === 'preview_pbom_super_bom_rebind') {
        const source = state.roots.find((root) => root.id === input.rootId)
        const target = state.superBomOptions.find((option) => option.id === input.targetSuperBomVersionId)
        if (!source || !target) return { result: { success: false, message: 'PBOM 或目标 Super BOM 版本不存在' } }
        const blocked = target.id === version3Id
        return { result: { success: true, refresh: false, data: {
          canCommit: !blocked,
          disposition: 'create_new_revision',
          current: { rootId: source.id, versionId: source.superBomVersionId, version: source.superBomVersion, pbomRevision: source.revision },
          target: { familyId: target.familyId, familyCode: target.familyCode, versionId: target.id, version: target.version },
          outcome: { revision: Math.max(...state.roots.map((root) => root.revision)) + 1, rootId: null },
          featureCoverage: { providedCount: 3, requiredForMatchCount: blocked ? 4 : 3, completeForMatch: !blocked },
          validationIssues: blocked ? [{ code: 'pbom_feature_not_defined', severity: 'error', message: '目标版本不再定义当前 PBOM 的 rated_voltage Feature。' }] : []
        } } }
      }
      if (message.actionKey === 'rebind_pbom_super_bom_version') {
        const source = state.roots.find((root) => root.id === input.rootId)
        const target = state.superBomOptions.find((option) => option.id === input.targetSuperBomVersionId)
        if (!source || source.status !== 'active' || !target) return { result: { success: false, message: 'PBOM 已变化，请刷新后重试' } }
        if (source.revision !== input.expectedRevision) return { result: { success: false, message: `PBOM 修订已变化：期望 R${input.expectedRevision}，当前为 R${source.revision}` } }
        const nextRoot = { ...source, id: '30000000-0000-4000-8000-000000000002', revision: source.revision + 1, superBomVersionId: target.id, superBomVersion: target.version, contentHash: 'pbom-content-r3', updatedAt: '2026-08-17T09:00:00.000Z' }
        source.status = 'inactive'
        if (state.details[source.id]) state.details[source.id].root.status = 'inactive'
        state.roots.push(nextRoot)
        state.details[nextRoot.id] = detail(nextRoot)
        return { result: { success: true, refresh: true, message: 'PBOM 已关联到新的 Super BOM 版本', data: { status: 'succeeded', root: nextRoot, previousRoot: source } } }
      }
      return { result: { success: true, refresh: true, message: '操作已完成' } }
    }
    throw new Error(`Unsupported preview request '${message.type}'.`)
  }
}
