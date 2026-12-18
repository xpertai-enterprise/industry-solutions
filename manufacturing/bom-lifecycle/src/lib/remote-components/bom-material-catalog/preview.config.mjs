import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const declaration = { namespace: 'automotive-test', title: 'Automotive materials', plants: ['AUTO-PLANT'], materialClasses: ['bearing'], exportedAt: '2026-01-01T00:00:00.000Z', validUntil: '2099-01-01T00:00:00.000Z', expectedCount: 1, complete: true }
export default {
  title: 'Automotive material catalog settings', instanceId: 'automotive-catalog-settings', viewportBound: true,
  component: { root: dirname(fileURLToPath(import.meta.url)) },
  hostContext: { locale: 'zh-Hans', theme: { mode: 'light', density: 'default', tokens: {} }, manifest: { key: 'material-catalog' }, initialQuery: {} },
  state: { snapshots: [{ id: 'auto-draft', title: declaration.title, namespace: declaration.namespace, declaration, revision: 1, itemCount: 1, status: 'draft', issues: [] }], actions: [], failPublish: true,
    materials: [{ id: 'auto-bearing', materialNo: 'AUTO-B-0', version: 'R1', name: '汽车前轴承', plant: 'AUTO-PLANT', materialClass: 'bearing', unit: 'EA', status: 'active', features: [
      { key: 'source_remark', value: '汽车驱动电机前轴承，采用密封结构。完整保留供应来源中的规格描述、装配方向以及检验注意事项，供后续追溯。\n装配前需核对密封面方向；原始标识：AUTO-NOTE-001。', row: 2 },
      { key: 'bore', value: 30, unit: 'mm', row: 3 }
    ] }] },
  async handleRequest(message, { state }) {
    if (message.type === 'requestData') {
      if (!message.query?.parameters?.snapshotId) return { data: { items: state.snapshots, total: state.snapshots.length } }
      const text = message.query.search?.toLowerCase() ?? ''
      const items = state.materials.filter(item => [item.materialNo, item.name, ...item.features.filter(f => f.key === 'source_remark').map(f => f.value)].some(value => typeof value === 'string' && value.toLowerCase().includes(text)))
      return { data: { items, total: items.length } }
    }
    if (message.type === 'executeAction') {
      state.actions.push({ key: message.actionKey, input: structuredClone(message.input) })
      const snapshot = state.snapshots.find(row => row.id === message.input.snapshotId)
      if (message.actionKey === 'publish_catalog') {
        if (state.failPublish) return { result: { success: false, message: { zh_Hans: 'catalog_exported_in_future', en_US: 'catalog_exported_in_future' } } }
        snapshot.status = 'published'; snapshot.revision++
      } else if (message.actionKey === 'update_catalog_settings') {
        if (state.failNextSettings) {
          state.failNextSettings = false
          return { result: { success: false, message: { zh_Hans: 'catalog_revision_stale', en_US: 'catalog_revision_stale' } } }
        }
        if (snapshot.status === 'published') {
          const draft = { ...snapshot, id: 'auto-replacement', declaration: message.input.declaration, title: message.input.declaration.title, status: 'draft', revision: 1 }
          state.snapshots.unshift(draft)
          return { result: { success: true, data: { snapshot: draft } } }
        }
        snapshot.declaration = message.input.declaration; snapshot.title = message.input.declaration.title; snapshot.revision++
      }
      return { result: { success: true, data: { snapshot } } }
    }
    return {}
  }
}
