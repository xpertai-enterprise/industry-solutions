import base from './preview.config.mjs'
import { readFile } from 'node:fs/promises'
import { transform } from 'esbuild'

// Preview runs the same aggregation as production. Demonstration facts never enter the database.
const source = await readFile(new URL('../../domain/pbom-overview.ts', import.meta.url), 'utf8')
const compiled = await transform(source, { loader: 'ts', format: 'esm' })
const { buildPbomOverview } = await import(`data:text/javascript;base64,${Buffer.from(compiled.code).toString('base64')}`)
const definitions = [
  ['platform', '整车平台'], ['rated_power', '额定功率'], ['rated_voltage', '额定电压'], ['speed', '额定转速'],
  ['frequency', '额定频率'], ['material', '壳体材质'], ['protection', '防护等级'], ['cooling', '冷却方式'],
  ['installation', '安装方式'], ['insulation', '绝缘等级'], ['temperature_limit', '温度阈值'], ['heater', '加热器']
].map(([key, name]) => ({ key, name }))
const families = ['汽车驱动电机', '动力总成', '汽车电动机', '电机控制器']
const template = base.state.roots[0], templateDetail = base.state.details[template.id]
const roots = Array.from({ length: 240 }, (_, index) => ({ ...template,
  id: `39000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  itemNumber: `AUTO-MOTOR-${String(index + 1).padStart(3, '0')}`, rootExternalKey: `AUTO-MOTOR-${index + 1}:1`,
  name: `${families[index % 4]} ${index + 1}`, productFamily: families[index % 4], sourceSystem: index % 3 ? 'ERP' : 'workbook', revision: 1,
  featureCount: 11 - (index % 4 === 3 ? 2 : index % 4 === 0 ? 0 : 1)
}))
const details = Object.fromEntries(roots.map(root => [root.id, { ...structuredClone(templateDetail), root,
  features: definitions.slice(0, root.featureCount).map((definition, index) => ({ id: `${root.id}:${definition.key}`, featureKey: definition.key, featureName: definition.name,
    normalizedValue: ['EV-A', 75, 400, 1500, 50, '铝合金', 'IP54', '水冷', 'B3', 'F', 120][index],
    valueSource: index < 6 ? 'sync' : index < root.featureCount - 1 ? 'agent:extraction' : 'manual' }))
}]))
export default {
  ...base, viewportBound: true, title: 'PBOM 数据总览 · 演示预览', instanceId: 'bom-pbom-overview-preview',
  hostContext: { ...base.hostContext, initialQuery: { page: 1, pageSize: 100, parameters: {} } },
  state: { ...base.state, roots, details },
  async handleRequest(message, context) {
    if (message.type === 'requestData' && message.query?.parameters?.table === 'extractions') {
      const rootId = message.query.parameters.rootId
      const runs = ['running', 'succeeded', 'failed', 'succeeded'].map((status, index) => ({ id: `demo-run-${index}`, rootId, resultRootId: rootId, expectedRevision: 1, status, extractedCount: status === 'succeeded' ? 2 : 0, createdAt: new Date(Date.now() - (index + 1) * 90000).toISOString(), updatedAt: new Date(Date.now() - index * 90000).toISOString(), summary: status === 'succeeded' ? '汽车电机描述中识别出功率与防护等级。演示记录。' : '', errorMessage: status === 'failed' ? '示例：源修订已变化，结果未写入。' : '' }))
      return { data: { item: runs[0], items: runs, total: runs.length, meta: { page: 1, pageSize: 20 } } }
    }
    if (message.type === 'requestData' && message.query?.parameters?.table === 'overview') {
      const { state } = context, parameters = message.query.parameters
      const schema = new Map(state.roots.map(root => [root.superBomVersionId, definitions]))
      const values = Object.values(state.details).flatMap(detail => detail.features.map(feature => ({ ...feature, rootId: detail.root.id })))
      return { data: { item: { ...buildPbomOverview(state.roots, values, schema, {
        sourceSystem: parameters.sourceSystem, productFamily: parameters.productFamily, missingOnly: parameters.missingOnly === 'true',
        page: message.query.page, pageSize: message.query.pageSize
      }), executions: { total: 48, running: 3, queued: 1, succeeded: 40, failed: 4, extracted: 80 }, demo: true } } }
    }
    return base.handleRequest(message, context)
  }
}
