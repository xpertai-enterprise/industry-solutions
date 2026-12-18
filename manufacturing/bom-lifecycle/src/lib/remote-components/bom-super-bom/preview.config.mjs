import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const componentRoot = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(componentRoot, '../../../../../../../xpert')
const familyId = '10000000-0000-4000-8000-000000000101'
const draftId = '20000000-0000-4000-8000-000000000220'
const previewDrawingPath = resolve(componentRoot, '../../../../docs/小型电机文档/bom/标准bom/LWEX40000702-1.PNG')
const previewDrawingBuffer = readFileSync(previewDrawingPath)
const previewDrawingUrl = `data:image/png;base64,${previewDrawingBuffer.toString('base64')}`

const model = {
  sourceEvidence: [],
  requirementCategories: [
    { code: 'product_identity', name: '产品身份', position: 100, evidenceIds: [] },
    { code: 'mechanical_structure', name: '机械结构', position: 200, evidenceIds: [] },
    { code: 'electrical_performance', name: '电气性能', position: 300, evidenceIds: [] }
  ],
  features: [
    { key: 'product_series', name: '产品系列', requirementCategoryCode: 'product_identity', valueType: 'string', position: 10, evidenceIds: [] },
    { key: 'product_model', name: '完整电机型号', requirementCategoryCode: 'product_identity', valueType: 'string', position: 20, evidenceIds: [] },
    { key: 'frame_size', name: '机座号', requirementCategoryCode: 'mechanical_structure', valueType: 'string', position: 30, evidenceIds: [] },
    { key: 'rated_power', name: '额定功率', requirementCategoryCode: 'electrical_performance', valueType: 'number', position: 40, evidenceIds: [] },
    { key: 'rated_voltage', name: '额定电压', requirementCategoryCode: 'electrical_performance', valueType: 'number', position: 50, evidenceIds: [] }
  ],
  featureBindings: [
    { featureKey: 'product_series', sourceKind: 'excel_attribute', sourceAttributeCode: '产品型号', priority: 10, confirmationPolicy: 'manual', active: true, evidenceIds: [] },
    { featureKey: 'product_series', sourceKind: 'document_attribute', sourceAttributeCode: '产品系列', priority: 20, confirmationPolicy: 'manual', active: true, evidenceIds: [] },
    { featureKey: 'product_model', sourceKind: 'excel_attribute', sourceAttributeCode: '父项描述', priority: 10, confirmationPolicy: 'manual', active: true, evidenceIds: [] },
    { featureKey: 'product_model', sourceKind: 'document_attribute', sourceAttributeCode: '电机型号', priority: 20, confirmationPolicy: 'manual', active: true, evidenceIds: [] },
    { featureKey: 'frame_size', sourceKind: 'excel_attribute', sourceAttributeCode: '机座号', priority: 10, confirmationPolicy: 'manual', active: true, evidenceIds: [] },
    {
      featureKey: 'frame_size', sourceKind: 'drawing_characteristic', sourceAttributeCode: '安装法兰止口半径',
      priority: 20, confirmationPolicy: 'manual', active: true, evidenceIds: [],
      drawingLocator: {
        scope: '外形图 · 驱动端视图', reference: '输出轴中心', target: '从中心向外第 2 个同心圆',
        measurement: 'radius', exampleValue: 62.5, unit: 'mm',
        sourceFile: {
          fileKey: 'uploads/super-bom/drawing-rules/preview-drive-end.png', name: '汽车驱动电机驱动端.png',
          mimeType: 'image/png', size: previewDrawingBuffer.length, source: 'upload'
        }
      }
    },
    { featureKey: 'rated_power', sourceKind: 'excel_attribute', sourceAttributeCode: '功率kW', priority: 10, confirmationPolicy: 'manual', active: true, evidenceIds: [] },
    { featureKey: 'rated_power', sourceKind: 'document_attribute', sourceAttributeCode: '额定功率', priority: 20, confirmationPolicy: 'manual', active: true, evidenceIds: [] },
    { featureKey: 'rated_voltage', sourceKind: 'excel_attribute', sourceAttributeCode: '电压等级', priority: 10, confirmationPolicy: 'manual', active: true, evidenceIds: [] }
  ],
  nodes: [{ nodeKey: 'motor_assembly', nodeType: 'assembly', description: '汽车驱动电机总成', quantity: 1, unit: 'EA', baseIncluded: true, position: 10, metadata: {}, evidenceIds: [] }],
  rules: []
}

const version = (id, value, status, revision, source = model) => ({
  id, familyId, version: value, status, revision, changeSummary: value === '2.2.0' ? '补充驱动端图纸取值规则' : '汽车驱动电机超级 BOM 基线',
  evidenceCount: source.sourceEvidence.length, categoryCount: source.requirementCategories.length,
  featureCount: source.features.length, bindingCount: source.featureBindings.length, nodeCount: source.nodes.length, ruleCount: source.rules.length
})

const family = {
  id: familyId, code: 'MOTOR_01', name: '汽车驱动电机', description: '面向汽车驱动电机产品族的版本化超级 BOM。', status: 'active',
  versions: [
    version(draftId, '2.2.0', 'draft', 1),
    version('20000000-0000-4000-8000-000000000210', '2.1.0', 'published', 4),
    version('20000000-0000-4000-8000-000000000200', '2.0.0', 'retired', 3)
  ]
}

export default {
  title: 'Super BOM · Remote View Preview',
  workspaceRoot,
  instanceId: 'bom-super-bom-preview',
  component: { root: componentRoot, runtime: 'react' },
  hostContext: {
    manifest: { key: 'bom_lifecycle_super_bom' }, payload: {},
    initialQuery: { page: 1, pageSize: 100, selectionId: draftId, parameters: {} },
    locale: 'zh-Hans', theme: { mode: 'light', density: 'compact', tokens: {} }, debug: { enabled: false, production: true }
  },
  state: { family: structuredClone(family), models: { [draftId]: structuredClone(model) }, actionLog: [], trialPolls: {} },
  async handleRequest(message, { state }) {
    if (message.type === 'requestData') {
      const table = message.query?.parameters?.table ?? 'library'
      if (table === 'version') {
        const versionId = message.query?.parameters?.versionId
        const selected = state.family.versions.find((item) => item.id === versionId)
        return { data: { item: selected ? { family: state.family, version: selected, ...(state.models[versionId] ?? model) } : null, meta: { table } } }
      }
      return { data: { items: [state.family], total: 1, meta: { table } } }
    }
    if (message.type === 'invokeClientCommand') return { result: { success: true } }
    if (message.type === 'requestFileAccess') return { data: {
      url: previewDrawingUrl, fileName: '汽车驱动电机驱动端.png', mimeType: 'image/png', size: previewDrawingBuffer.length
    } }
    if (message.type === 'executeAction') {
      const input = message.input ?? {}
      state.actionLog.push({ actionKey: message.actionKey, input: structuredClone(input) })
      if (message.actionKey === 'run_super_bom_drawing_rule_trial') {
        const trialId = input.trialId ?? '31111111-1111-4111-8111-111111111111'
        if (input.operation === 'start') {
          state.trialPolls[trialId] = 0
          return { result: { success: true, refresh: false, message: '图纸规则试运行已启动', data: { trialId, status: 'running', task: { taskId: 'preview-task-1', executionId: 'preview-execution-1', status: 'running' } } } }
        }
        state.trialPolls[trialId] = (state.trialPolls[trialId] ?? 0) + 1
        if (state.trialPolls[trialId] < 2) {
          return { result: { success: true, refresh: false, message: '图纸规则试运行进行中', data: { trialId, status: 'running', task: { taskId: 'preview-task-1', executionId: 'preview-execution-1', status: 'running' } } } }
        }
        return { result: { success: true, refresh: false, message: '图纸规则试运行已完成', data: {
          schemaVersion: 1, status: 'matched', confidence: 'high',
          candidate: { value: 82.5, unit: 'mm', sourceMeasurement: 'diameter', derivation: '图纸标注 Ø165，按半径读取方式换算为 165 ÷ 2。' },
          alternatives: [],
          evidence: [{ page: 1, location: '外形图驱动端视图右侧外圆', observedText: 'Ø165', rationale: '尺寸引线连接到以输出轴中心为圆心的目标外圆。' }],
          message: '按输出轴中心定位到目标圆，找到唯一尺寸标注。'
        } } }
      }
      if (message.actionKey === 'save_super_bom_model') {
        const selected = state.family.versions.find((item) => item.id === input.versionId)
        if (!selected || selected.status !== 'draft') return { result: { success: false, message: '仅草稿版本允许修改' } }
        if (input.model?.expectedRevision !== selected.revision) return { result: { success: false, message: '超级 BOM 版本已变化，请刷新后重试' } }
        const { expectedRevision: _expectedRevision, ...nextModel } = input.model
        state.models[input.versionId] = structuredClone(nextModel)
        selected.revision += 1
        selected.featureCount = nextModel.features?.length ?? 0
        selected.bindingCount = nextModel.featureBindings?.length ?? 0
        selected.nodeCount = nextModel.nodes?.length ?? 0
        selected.ruleCount = nextModel.rules?.length ?? 0
        return { result: { success: true, refresh: true, message: '超级 BOM 模型已保存' } }
      }
      return { result: { success: true, refresh: false, message: '预览操作已完成' } }
    }
    throw new Error(`Unsupported preview request '${message.type}'.`)
  }
}
