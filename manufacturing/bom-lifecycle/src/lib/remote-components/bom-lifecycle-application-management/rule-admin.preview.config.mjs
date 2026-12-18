import base from './preview.config.mjs'

const targets = ['bom.feature_binding', 'bom.normalization_policy', 'bom.pbom_matching_policy', 'bom.ocr_routing_policy']
const rules = targets.map((targetId, index) => ({
  targetId, canManage: true, status: index === 0 ? 'blocked' : index === 2 ? 'managed_release' : 'missing',
  preview: { hash: String(index + 1).repeat(64), contentJson: JSON.stringify({ kind: targetId, example: 'Automotive motor rules', revision: 1 }, null, 2),
    ready: index !== 0, issues: index === 0 ? ['published_super_bom_required'] : [] },
  current: index === 2 ? { versionId: 'automotive-pbom:v1', sequence: 1, revision: 1, hash: '3'.repeat(64),
    contentJson: '{"recommendationThreshold":0.85}', updatedAt: '2026-09-20T08:00:00.000Z' } : null
}))

export default {
  ...base, state: { ...base.state, rules, publications: [], navigation: [] },
  async handleRequest(message, context) {
    const { state } = context
    if (message.type === 'requestData' && message.query?.parameters?.table === 'rule_baselines') return { data: { items: state.rules } }
    if (message.type === 'executeAction' && message.actionKey === 'publish_rule_baseline') {
      const input = message.input
      const rule = state.rules.find(item => item.targetId === input.targetId)
      if (!rule?.canManage || !rule.preview.ready || rule.status === 'managed_release' ||
        input.expectedHash !== rule.preview.hash || input.expectedRevision !== (rule.current?.revision ?? 0)) {
        return { result: { success: false } }
      }
      state.publications.push(input)
      rule.current = { versionId: `${rule.targetId}:v${(rule.current?.sequence ?? 0) + 1}`,
        sequence: (rule.current?.sequence ?? 0) + 1, revision: (rule.current?.revision ?? 0) + 1,
        hash: rule.preview.hash, contentJson: rule.preview.contentJson, updatedAt: '2026-09-20T09:00:00.000Z' }
      rule.status = 'current'
      return { result: { success: true } }
    }
    if (message.type === 'invokeClientCommand') {
      state.navigation.push(message)
      return { result: { success: true } }
    }
    return base.handleRequest(message, context)
  },
  async handleEvent(message, { state }) {
    if (message.type === 'source_incompatible') {
      const item = state.rules.find(rule => rule.targetId === 'bom.feature_binding')
      item.preview.ready = false; item.preview.issues = ['published_super_bom_incompatible']; item.status = 'blocked'
    }
    if (message.type === 'source_updated') {
      const item = state.rules.find(rule => rule.targetId === message.targetId)
      item.preview.hash = 'f'.repeat(64); item.preview.contentJson = '{"unitMappings":[{"sourceUnit":"W","targetUnit":"kW","factor":0.001}]}'
      item.preview.ready = true; item.preview.issues = []; item.status = item.current ? 'update_available' : 'missing'
    }
    if (message.type === 'readonly') for (const item of state.rules) item.canManage = false
  }
}
