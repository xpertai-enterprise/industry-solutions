import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const familyId = '10000000-0000-4000-8000-000000000101', versionId = '20000000-0000-4000-8000-000000000220'
const definitions = [
  { key: 'motor_type', name: '汽车电动机型号', valueType: 'string', options: [{ value: 'AUTO-A' }, { value: 'AUTO-B' }] },
  { key: 'power', name: '额定功率', valueType: 'number', unit: 'kW', options: [{ value: 75 }, { value: 150 }] }
].map(d => ({ revision: 1, categoryKey: 'identity', requirementCategoryCode: 'identity', purposes: ['display'], aliases: [], position: 0, optionValidation: 'warn', evidenceIds: [], ...d }))
const model = { schemaVersion: 2, featureDefinitions: definitions,
  featureAssignments: definitions.map(d => ({ key: d.key, definitionRef: d.key, definitionRevision: 1, ownerKind: 'root', ownerRef: 'root', required: false, evidenceIds: [] })),
  requirementCategories: [{code: 'identity', name: '产品特征', position: 0, evidenceIds: []}], objectClasses: [], componentRoles: [], featureUsages: [], sourceEvidence: [], importDatasetRefs: [], featureBindings: [], nodes: [], rules: [] }
const version = { id: versionId, familyId, version: '1.0.0', status: 'draft', revision: 1, featureCount: 2 }
const family = { id: familyId, code: 'AUTO_MOTOR', name: '汽车电动机', status: 'active', versions: [version] }
export default {
  title: 'Super BOM specification values', instanceId: 'super-bom-values',
  component: {root: dirname(fileURLToPath(import.meta.url)), runtime: 'react'},
  hostContext: { manifest: { key: 'bom_lifecycle_super_bom' }, payload: {}, initialQuery: { selectionId: versionId }, locale: 'zh-Hans', theme: { mode: 'light', density: 'compact', tokens: {} }, debug: {enabled: false} },
  state: {model, family, saves: 0},
  async handleRequest(message, {state}) {
    if (message.type === 'requestData') {
      const table = message.query?.parameters?.table
      if (table === 'library') return {data: {items: [state.family]}}
      if (table === 'version') return {data: {item: {family: state.family, version: state.family.versions[0], ...state.model}}}
      return {data: {items: [], total: 0}}
    }
    if (message.type === 'executeAction' && message.actionKey === 'save_super_bom_model') {
      const { expectedRevision, ...next } = message.input.model
      if (expectedRevision !== state.family.versions[0].revision) throw Error('stale revision')
      state.model = next; state.family.versions[0].revision++; state.saves++
      return {result: {success: true, refresh: true}}
    }
    if (message.type === 'invokeClientCommand') return {result: {success: true}}
    throw Error(`Unexpected request: ${message.type} ${message.actionKey}`)
  }
}
