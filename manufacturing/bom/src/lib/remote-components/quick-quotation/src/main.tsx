import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  ASSISTANT_CHAT_SEND_MESSAGE_COMMAND,
  ASSISTANT_CONTEXT_SET_COMMAND,
  WORKBENCH_ASSISTANT_CONVERSATION_TARGET,
  WORKBENCH_NAVIGATION_OPEN_COMMAND,
  XPERT_REMOTE_COMPONENT_INVOKE_CLIENT_COMMAND_MESSAGE_TYPE
} from '@xpert-ai/contracts'
import {
  Add01Icon,
  Alert02Icon,
  ArrowRight02Icon,
  CalculatorIcon,
  Coins01Icon,
  CopyIcon,
  Delete02Icon,
  FileAddIcon,
  GitBranchIcon,
  GripVerticalIcon,
  Loading02Icon,
  LockIcon,
  PencilIcon,
  RefreshCwIcon,
  Search01Icon,
  Share02Icon,
  SparklesIcon,
  Tick02Icon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  installShadcnThemeVars
} from '@xpert-ai/shadcn-ui'
import { ProductConfiguration } from './product-configuration'
import { CostingSetupDialog } from './costing-setup-dialog'
import { MaterialPriceReviewPanel } from './material-price-review'
import { buildMaterialPriceReviewPrompt, materialPriceReviewMessages } from './material-price-review.i18n'
import type { QuickQuotationPriceSource, QuickQuotationWorkbookModel } from './quick-quotation-workbook'
import { QuotationStage } from './quotation-stage'
import { projectionStatusLabel, technicalIssueSummary } from './technical-bom-display'
import { TechnicalContextPanel } from './technical-context-panel'
import type { TechnicalContextEvidenceTarget } from './technical-context-model'
import { downloadWorkspaceFile } from './workspace-file-download'
import { createRemoteI18n, defineRemoteMessages, normalizeRemoteLocale, pickLocalizedText, type RemoteLocale } from '../../i18n'

const CHANNEL = 'xpertai.remote_component'
const VERSION = 1
const QUICK_QUOTATION_ASSISTANT_CONTEXT_KEY = 'quickQuotation'
type Locale = RemoteLocale
type JsonPrimitive = string | number | boolean | null
type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
interface JsonObject { [key: string]: JsonValue | undefined }
type BridgeValue = JsonValue | ArrayBuffer | BridgeObject | BridgeValue[]
interface BridgeObject { [key: string]: BridgeValue | undefined }
interface HostMessage extends JsonObject {
  channel: string
  protocolVersion: number
  instanceId?: string
  type: string
  requestId?: string
  message?: string
  locale?: string
  theme?: JsonValue
}
interface Pending { resolve: (message: HostMessage) => void; reject: (error: Error) => void; timeoutId: number }

let instanceId: string | null = null
let sequence = 0
const pending = new Map<string, Pending>()
let initialize: ((locale: Locale) => void) | undefined
let refreshFromHost: (() => void) | undefined

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  if (!isObject(event.data) || event.data['channel'] !== CHANNEL || event.data['protocolVersion'] !== VERSION) return
  const message = event.data as HostMessage
  if (message.type === 'init') {
    instanceId = typeof message.instanceId === 'string' ? message.instanceId : null
    const locale = normalizeLocale(message.locale)
    document.documentElement.lang = locale
    applyTheme(message.theme)
    initialize?.(locale)
    post('resize', { height: Math.max(document.body.scrollHeight, 640), viewportBound: true })
    return
  }
  if (message.instanceId === instanceId && message.type === 'hostEvent') {
    refreshFromHost?.()
    return
  }
  if (message.instanceId !== instanceId || !message.requestId) return
  const request = pending.get(message.requestId)
  if (!request) return
  window.clearTimeout(request.timeoutId)
  pending.delete(message.requestId)
  if (message.type === 'error') request.reject(new Error(message.message ?? 'Remote request failed'))
  else request.resolve(message)
})

function post(type: string, body: BridgeObject = {}, transfer: Transferable[] = []): void {
  if (!instanceId && type !== 'ready') return
  parent.postMessage({ channel: CHANNEL, protocolVersion: VERSION, instanceId, type, ...body }, '*', transfer)
}

function request(type: string, body: BridgeObject, transfer: Transferable[] = []): Promise<HostMessage> {
  const requestId = String(++sequence)
  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      pending.delete(requestId)
      reject(new Error('Request timed out. Please try again.'))
    }, 30_000)
    pending.set(requestId, { resolve, reject, timeoutId })
    post(type, { requestId, ...body }, transfer)
  })
}

function requestData(parameters: JsonObject = {}, search?: string): Promise<HostMessage> {
  return request('requestData', { query: { page: 1, pageSize: 100, search, parameters } })
}

function executeAction(actionKey: string, input: JsonObject = {}): Promise<HostMessage> {
  return request('executeAction', { actionKey, input })
}

function requestFileAccess(
  fileKey: string,
  targetId: string,
  purpose: 'preview' | 'download' = 'download'
): Promise<HostMessage> {
  return request('requestFileAccess', { fileKey, targetId, purpose })
}

async function executeFileAction(actionKey: string, file: File, input: JsonObject): Promise<HostMessage> {
  const buffer = await file.arrayBuffer()
  return request('executeFileAction', {
    actionKey,
    input,
    file: { name: file.name, type: file.type, size: file.size, lastModified: file.lastModified, buffer }
  }, [buffer])
}

const MESSAGES = defineRemoteMessages({
  'en-US': {
    title: 'Quick Quotation', newProject: 'New project', download: 'Download Excel', refresh: 'Refresh', projects: 'Quotation projects', empty: 'Create or select a quotation project.', publishSemanticSnapshot: 'Publish semantic snapshot', ontologyPublished: 'Semantic snapshot published', ontologyResource: 'Dataset', ontologyPartition: 'Project partition', refreshCompleted: 'Quick quotation refreshed',
    configuration: 'Product configuration', pbom: 'PBOM candidates', technical: 'Technical BOM', costing: 'Quotation review', quotation: 'Formal quotation',
    matchPbom: 'Match Standard PBOM', selectPbom: 'Use this PBOM', selectedPbom: 'Selected', score: 'Match score', differences: 'Differences',
    generate: 'Generate technical BOM', validate: 'Validate Technical BOM', lock: 'Lock', lockTechnical: 'Lock and enter quotation review', calculate: 'Generate provisional quotation', recalculate: 'Adjust assumptions', lockCosting: 'Lock costing and create quotation', createQuote: 'Create formal quotation',
    source: 'Source', status: 'Status', key: 'Fact / line', value: 'Value', materialNo: 'Material no.', quantity: 'Quantity', unit: 'Unit', trace: 'Rule trace',
    name: 'Project name', customer: 'Customer', family: 'Super BOM family', create: 'Create', cancel: 'Cancel', lockTitle: 'Lock this revision?',
    lockDescription: 'Locked revisions are immutable and become the input of the next stage.', error: 'Operation failed', revision: 'Revision', total: 'Total', unpriced: 'Unpriced lines',
    linkDrawing: 'Link drawing', addLine: 'Add BOM line', addLineBelow: 'Add a line below', editLine: 'Edit BOM line', deleteLine: 'Delete BOM line', reorderLine: 'Drag to reorder sibling BOM lines', reorderDifferentParent: 'BOM lines can only be reordered among siblings with the same parent.', drawingId: 'Drawing document ID', description: 'Description', specification: 'Specification', save: 'Save',
    nodeType: 'Line type', parentLine: 'Parent line', noParent: 'Top level', assembly: 'Assembly', material: 'Material', operation: 'Operation',
    deleteLineTitle: 'Delete this Technical BOM line?', deleteLineDescription: 'The selected line and all of its child lines will be removed from this revision. The deletion remains in the change audit.',
    createAdjustment: 'Create adjustment revision', adjustmentTitle: 'Create an editable Technical BOM revision?', adjustmentDescription: 'The locked revision remains unchanged. A new draft is copied from it, while the current costing and quotation references are cleared for recalculation.',
    technicalLockedHint: 'This Technical BOM revision is locked and immutable. Create an adjustment revision to change its lines.',
    quotationNo: 'Quotation no.', amount: 'Amount', quotationLines: 'Quotation lines',
    pbomReady: 'Standard PBOM selected', pbomReadyDescription: 'Next, copy its complete hierarchy and material numbers into an editable Technical BOM draft.', continueTechnical: 'Generate Technical BOM',
    currentStage: 'Current', completedStage: 'Completed', notStartedStage: 'Not started',
    validationIssues: 'Validation issues', technicalValidated: 'Technical BOM is validated and ready to lock.', technicalDraftHint: 'Validate the Technical BOM before locking it as the official costing input.',
    costingSetup: 'Provisional quotation setup', costingSetupDescription: 'The highest-ranked valid analog is selected automatically when exact pricing is unavailable. Configure assumptions and generate a live, auditable estimate.',
    createCosting: 'Generate provisional quotation', pricingGuidance: 'The default highest-ranked candidate contributes to the live total whenever it has a numeric price record; price-condition mismatches are warnings only.',
    noCosting: 'No provisional quotation yet', noCostingDescription: 'Generate the provisional quotation to include each line’s highest-ranked recalled candidate and review all risks in one place.',
    currency: 'Currency', taxRate: 'Tax rate (%)', scrapRate: 'Scrap rate (%)', laborCost: 'Labor cost', depreciationCost: 'Depreciation cost', energyCost: 'Energy cost', otherManufacturingCost: 'Other manufacturing cost', salesCost: 'Sales cost', targetMargin: 'Target gross margin (%)',
    manualPrices: 'Quotation line prices', unitPrice: 'Unit price', priceSource: 'Price source', automaticPrice: 'Price list match', manualPrice: 'Manual override', materialCost: 'Material cost', scrapCost: 'Scrap cost', manufacturingCost: 'Manufacturing cost', subtotal: 'Subtotal', tax: 'Tax',
    costingReady: 'All lines have usable exact or provisional prices. Locking the costing basis will create the formal quotation automatically.', costingBlocked: 'The live total already includes default provisional selections; {pending} low-confidence line(s) are warnings only, while {missing} line(s) still have no usable price.',
    workflowLabel: 'Quick quotation workflow', configurationStageDescription: 'Set product features', pbomSelectedDescription: 'Selected, ready to generate', pbomSelectionDescription: 'Choose a Standard BOM', technicalStageDescription: 'Adjust and review BOM', costingStageDescription: 'Live total and price review', quotationStageDescription: 'Formal quote revision', lockedStageTitle: 'Locked output', lockedStageDescription: 'Confirm and export',
    noPbomCandidates: 'Save the product configuration, then match the customer Standard PBOM library.', roles: 'Roles', eligible: 'Eligible', blocked: 'Blocked', noQuotationTitle: 'Preparing the formal quotation', noQuotation: 'The quotation revision is created automatically after the costing revision is locked.', targetMarginInvalid: 'Target gross margin must be less than 100%.', nonNegativeInvalid: 'Enter valid non-negative numeric values.',
    createProjectDescription: 'Choose a published Super BOM family to create a traceable quotation project.', noPublishedFamily: 'Publish a product family version in the Super BOM Library first.', linkDrawingDescription: 'Link a Drawing Library document and import confirmed characteristics from its latest run as evidence-backed facts.', technicalLineDescription: 'Manual changes are audited and return the technical revision to validation.',
    copyProject: 'Copy as new project', copyProjectTitle: 'Copy this quotation as a new project', copyProjectDescription: 'Reuse confirmed product inputs in a new independent project. All downstream results will be recalculated.', copyProjectConfirm: 'Copy as new project', copySource: 'Source project', copyModel: 'Pinned configuration model', copyIncludes: 'Copies project details and confirmed product Feature values.', copyExcludes: 'Does not copy PBOM matches, Technical BOM, costing, quotation numbers, locks, approvals, or exports.', copiedNameSuffix: 'Copy',
    closedProjectTitle: 'This quotation project is locked', closedProjectDescription: 'Create a revision to continue the same quotation, or copy it when starting an independent quotation project.', createProjectRevision: 'Create quotation revision', projectRevisionTitle: 'Create a new quotation revision?', projectRevisionDescription: 'The locked quotation remains unchanged. A new editable Technical BOM revision will be created in the same project, and costing and quotation outputs must be recalculated.'
  },
  'zh-Hans': {
    title: '快速报价', newProject: '新建项目', download: '下载 Excel', refresh: '刷新', projects: '报价项目', empty: '请创建或选择一个报价项目。', publishSemanticSnapshot: '发布语义快照', ontologyPublished: '语义快照已发布', ontologyResource: '本体数据集', ontologyPartition: '项目子图', refreshCompleted: '快速报价已刷新',
    configuration: '产品配置', pbom: 'PBOM 候选', technical: '技术 BOM', costing: '报价审核', quotation: '正式报价',
    matchPbom: '匹配标准 PBOM', selectPbom: '采用此 PBOM', selectedPbom: '已选择', score: '匹配分', differences: '差异',
    generate: '生成技术 BOM', validate: '校验技术 BOM', lock: '锁定', lockTechnical: '锁定并进入报价审核', calculate: '生成暂估报价', recalculate: '调整核算参数', lockCosting: '锁定成本并生成报价', createQuote: '生成正式报价',
    source: '来源', status: '状态', key: '事实 / 行', value: '值', materialNo: '物料号', quantity: '数量', unit: '单位', trace: '规则轨迹',
    name: '项目名称', customer: '客户', family: '超级 BOM 产品族', create: '创建', cancel: '取消', lockTitle: '确认锁定此版本？',
    lockDescription: '锁定后不可修改，并将成为下一阶段的正式输入。', error: '操作失败', revision: '版本', total: '合计', unpriced: '未定价行',
    linkDrawing: '关联图纸', addLine: '新增 BOM 行', addLineBelow: '在下方新增一行', editLine: '编辑 BOM 行', deleteLine: '删除 BOM 行', reorderLine: '拖动调整同级 BOM 行顺序', reorderDifferentParent: '只能在同一父级下调整 BOM 行顺序。', drawingId: '图纸文档 ID', description: '描述', specification: '规格', save: '保存',
    nodeType: '行类型', parentLine: '父级行', noParent: '顶层', assembly: '组件', material: '物料', operation: '工序',
    deleteLineTitle: '确认删除此技术 BOM 行？', deleteLineDescription: '将从当前修订中删除所选行及其全部子行；删除记录仍保留在变更审计中。',
    createAdjustment: '创建调整修订', adjustmentTitle: '创建可编辑的技术 BOM 修订？', adjustmentDescription: '已锁定版本保持不变；系统将复制为新草稿，并清除当前成本与报价引用，等待重新核算。',
    technicalLockedHint: '此技术 BOM 修订已锁定，不能直接修改。请创建调整修订后再增删改。',
    quotationNo: '报价单号', amount: '金额', quotationLines: '报价明细',
    pbomReady: '已选择标准 PBOM', pbomReadyDescription: '下一步会复制其完整层级和物料号，生成可编辑、可审核的技术 BOM 草稿。', continueTechnical: '生成技术 BOM',
    currentStage: '当前', completedStage: '已完成', notStartedStage: '未开始',
    validationIssues: '校验问题', technicalValidated: '技术 BOM 已校验，可以锁定并作为成本核算的正式输入。', technicalDraftHint: '请先校验技术 BOM，再锁定并进入成本核算。',
    costingSetup: '暂估报价配置', costingSetupDescription: '无精确价格时系统自动采用最高排名的有效相似物料；配置核算参数后生成可实时汇总、可审计的暂估报价。',
    createCosting: '生成暂估报价', pricingGuidance: '默认的最高排名候选只要有数值价格记录就会参与实时合计；价格条件不匹配仅作风险提示。',
    noCosting: '尚未生成暂估报价', noCostingDescription: '生成暂估报价后，系统会采用每行召回排名第一的候选，并在同一界面集中提示风险、审核和汇总。',
    currency: '币种', taxRate: '税率（%）', scrapRate: '损耗率（%）', laborCost: '人工成本', depreciationCost: '折旧成本', energyCost: '能源成本', otherManufacturingCost: '其他制造成本', salesCost: '销售成本', targetMargin: '目标毛利率（%）',
    manualPrices: '报价物料明细', unitPrice: '单价', priceSource: '价格来源', automaticPrice: '价格表匹配', manualPrice: '手工覆盖', materialCost: '材料成本', scrapCost: '损耗成本', manufacturingCost: '制造成本', subtotal: '未税小计', tax: '税额',
    costingReady: '所有物料均已有精确价格或默认暂估价；锁定核算依据后将自动生成正式报价。', costingBlocked: '实时合计已包含默认暂估选择；{pending} 行低置信度结果仅作风险提示，仍有 {missing} 行没有可用价格。',
    workflowLabel: '快速报价流程', configurationStageDescription: '配置产品特征', pbomSelectedDescription: '已选，待生成技术 BOM', pbomSelectionDescription: '选择标准 PBOM', technicalStageDescription: '调整并审核 BOM', costingStageDescription: '实时汇总与价格审核', quotationStageDescription: '生成正式报价', lockedStageTitle: '锁定输出', lockedStageDescription: '确认并导出',
    noPbomCandidates: '保存产品配置后，点击“匹配标准 PBOM”获取客户 PBOM 库中的相似候选。', roles: '结构角色', eligible: '可采用', blocked: '已阻断', noQuotationTitle: '正在准备正式报价', noQuotation: '成本版本锁定后，系统会自动生成报价版本，无需再次操作。', targetMarginInvalid: '目标毛利率必须小于 100%。', nonNegativeInvalid: '请输入有效的非负数值。',
    createProjectDescription: '选择已发布的超级 BOM 产品族，创建可追溯的报价项目。', noPublishedFamily: '请先在超级 BOM 库发布一个产品族版本。', linkDrawingDescription: '关联图纸库中的文档，并导入其最新已确认识别特性作为带证据的配置事实。', technicalLineDescription: '人工修改会写入技术 BOM 变更审计，并使版本回到待校验状态。',
    copyProject: '复制为新项目', copyProjectTitle: '复制当前报价为新项目', copyProjectDescription: '在新的独立项目中复用已确认的产品输入，所有下游结果都会重新计算。', copyProjectConfirm: '复制为新项目', copySource: '来源项目', copyModel: '固定配置模型', copyIncludes: '复制项目资料和已确认的产品特征值。', copyExcludes: '不复制 PBOM 匹配、技术 BOM、成本、报价单号、锁定、审批及导出结果。', copiedNameSuffix: '副本',
    closedProjectTitle: '当前报价项目已锁定', closedProjectDescription: '继续同一报价请创建修订；开始独立报价项目时可复制当前项目。', createProjectRevision: '创建报价修订', projectRevisionTitle: '创建新的报价修订？', projectRevisionDescription: '已锁定报价保持不变；系统将在同一项目中创建可编辑的技术 BOM 修订，成本与报价输出需要重新计算。'
  }
})

const STATUS_LABELS: Readonly<Record<Locale, Readonly<Record<string, string>>>> = {
  'en-US': {
    draft: 'Draft', configuring: 'Configuring', pbom_review: 'PBOM candidate review', technical_review: 'Technical review', technical_locked: 'Technical BOM locked', costing: 'Costing', priced: 'Priced', closed: 'Closed', candidate: 'Candidate', confirmed: 'Confirmed', conflict: 'Conflict', rejected: 'Rejected', validated: 'Validated', locked: 'Locked', superseded: 'Superseded', unpriced: 'Unpriced', manual: 'Manual pricing'
  },
  'zh-Hans': {
    draft: '草稿', configuring: '配置中', pbom_review: 'PBOM 候选审核', technical_review: '技术审核', technical_locked: '技术 BOM 已锁定', costing: '成本核算中', priced: '已定价', closed: '已关闭', candidate: '候选', confirmed: '已确认', conflict: '冲突', rejected: '已拒绝', validated: '已校验', locked: '已锁定', superseded: '已替代', unpriced: '未定价', manual: '人工定价'
  }
}

type Tab = 'configuration' | 'pbom' | 'technical' | 'costing' | 'quotation' | 'locked'
type ViewStep = Tab

function App() {
  const [locale, setLocale] = React.useState<Locale>('en-US')
  const [ready, setReady] = React.useState(false)
  const [projects, setProjects] = React.useState<JsonObject[]>([])
  const [families, setFamilies] = React.useState<JsonObject[]>([])
  const [projectId, setProjectId] = React.useState('')
  const [detail, setDetail] = React.useState<JsonObject>()
  const [step, setStep] = React.useState<ViewStep>('configuration')
  const [busy, setBusy] = React.useState(false)
  const [agentReviewRequested, setAgentReviewRequested] = React.useState(false)
  const [toolbarAction, setToolbarAction] = React.useState<'refresh' | 'publish'>()
  const [error, setError] = React.useState('')
  const [ontologyPublication, setOntologyPublication] = React.useState<JsonObject>()
  const [createOpen, setCreateOpen] = React.useState(false)
  const [copyOpen, setCopyOpen] = React.useState(false)
  const [projectRevisionOpen, setProjectRevisionOpen] = React.useState(false)
  const [drawingOpen, setDrawingOpen] = React.useState(false)
  const [costingOpen, setCostingOpen] = React.useState(false)
  const [lineDialog, setLineDialog] = React.useState<{ line?: JsonObject; insertAfter?: JsonObject }>()
  const [deleteLine, setDeleteLine] = React.useState<JsonObject>()
  const [adjustmentOpen, setAdjustmentOpen] = React.useState(false)
  const [lockAction, setLockAction] = React.useState<{ key: string; input: JsonObject; next?: 'costing' | 'quotation' | 'locked' }>()
  const actionErrorRef = React.useRef('')
  const automaticQuotationAttemptRef = React.useRef('')
  const t = createRemoteI18n(MESSAGES, locale).messages
  const priceReviewT = materialPriceReviewMessages(locale)

  React.useEffect(() => {
    initialize = (nextLocale) => { setLocale(nextLocale); setReady(true) }
    post('ready')
    return () => {
      initialize = undefined
      for (const requestItem of pending.values()) window.clearTimeout(requestItem.timeoutId)
      pending.clear()
    }
  }, [])

  const loadProjects = React.useCallback(async (preferredId?: string) => {
    const response = await requestData({ table: 'projects' })
    const root = responseRoot(response)
    const meta = objectValue(root['meta']) ?? root
    const tableData = objectValue(meta['table']) ?? meta
    const nextProjects = arrayObjects(tableData['items'])
    setProjects(nextProjects)
    setFamilies(arrayObjects(meta['families']))
    setProjectId((current) => preferredId || current || stringValue(nextProjects[0]?.['id']))
  }, [])

  const loadDetail = React.useCallback(async (id: string) => {
    const response = await requestData({ table: 'project_detail', projectId: id })
    setDetail(objectValue(responseRoot(response)['item']))
  }, [])

  React.useEffect(() => {
    if (!ready) return
    setBusy(true)
    loadProjects().catch((cause) => setError(errorText(cause))).finally(() => setBusy(false))
  }, [ready, loadProjects])

  React.useEffect(() => {
    if (!projectId) { setDetail(undefined); return }
    setAgentReviewRequested(false)
    setBusy(true)
    loadDetail(projectId).catch((cause) => setError(errorText(cause))).finally(() => setBusy(false))
  }, [projectId, loadDetail])

  React.useEffect(() => {
    refreshFromHost = () => {
      if (projectId) void loadDetail(projectId).catch((cause) => setError(errorText(cause)))
    }
    return () => { refreshFromHost = undefined }
  }, [loadDetail, projectId])

  React.useEffect(() => {
    if (!ready) return
    const payload: BridgeObject = projectId
      ? { key: QUICK_QUOTATION_ASSISTANT_CONTEXT_KEY, context: { projectId } }
      : { key: QUICK_QUOTATION_ASSISTANT_CONTEXT_KEY, clear: true }
    void request(XPERT_REMOTE_COMPONENT_INVOKE_CLIENT_COMMAND_MESSAGE_TYPE, {
      commandKey: ASSISTANT_CONTEXT_SET_COMMAND,
      payload
    }).catch((cause) => setError(errorText(cause)))
  }, [projectId, ready])

  React.useEffect(() => {
    if (!projectId) return
    const sources = arrayObjects(detail?.['sources'])
    if (!sources.some((source) => stringValue(source['status']) === 'processing')) return
    const timer = window.setInterval(() => {
      void loadDetail(projectId).catch((cause) => setError(errorText(cause)))
    }, 3_000)
    return () => window.clearInterval(timer)
  }, [detail, loadDetail, projectId])

  const refresh = React.useCallback(async () => {
    setToolbarAction('refresh'); setBusy(true); setError('')
    try {
      await loadProjects(projectId)
      if (projectId) await loadDetail(projectId)
      post('notify', { level: 'success', message: t.refreshCompleted })
    } catch (cause) {
      const message = errorText(cause)
      setError(message)
      post('notify', { level: 'error', message })
    } finally {
      setBusy(false); setToolbarAction(undefined)
    }
  }, [loadDetail, loadProjects, projectId, t.refreshCompleted])

  const publishOntology = React.useCallback(async () => {
    if (!projectId) return
    setToolbarAction('publish'); setBusy(true); setError(''); setOntologyPublication(undefined)
    try {
      const response = await executeAction('publish_quick_quotation_ontology', { projectId })
      const result = responseRoot(response)
      if (result['success'] === false) {
        throw new Error(actionErrorMessage(result, locale, t.error))
      }
      setOntologyPublication(objectValue(result['data']))
      post('notify', {
        level: 'success',
        message: localizedValue(result['message'], locale) || t.ontologyPublished
      })
    } catch (cause) {
      const message = errorText(cause)
      setError(message)
      post('notify', { level: 'error', message })
    } finally {
      setBusy(false); setToolbarAction(undefined)
    }
  }, [locale, projectId, t.error, t.ontologyPublished])

  const runAction = React.useCallback(async (key: string, input: JsonObject = {}) => {
    setBusy(true); setError(''); actionErrorRef.current = ''
    try {
      const response = await executeAction(key, input)
      const result = responseRoot(response)
      if (result['success'] === false) {
        throw new Error(actionErrorMessage(result, locale, t.error))
      }
      await loadProjects(projectId)
      if (projectId) await loadDetail(projectId)
      post('notify', {
        level: 'success',
        message: localizedValue(result['message'], locale)
      })
      return true
    } catch (cause) {
      const message = errorText(cause)
      actionErrorRef.current = message
      setError(message)
      post('notify', { level: 'error', message })
      return false
    } finally { setBusy(false) }
  }, [loadDetail, loadProjects, locale, projectId, t.error])

  const uploadSource = React.useCallback(async (file: File, sourceDocumentType: string) => {
    setBusy(true); setError(''); actionErrorRef.current = ''
    try {
      const response = await executeFileAction('upload_quick_quotation_source', file, {
        projectId,
        sourceDocumentType
      })
      const result = responseRoot(response)
      if (result['success'] === false) throw new Error(actionErrorMessage(result, locale, t.error))
      await loadProjects(projectId)
      await loadDetail(projectId)
    } catch (cause) {
      const message = errorText(cause)
      actionErrorRef.current = message
      setError(message)
      throw new Error(message)
    } finally {
      setBusy(false)
    }
  }, [loadDetail, loadProjects, locale, projectId, t.error])

  const openSourcePreview = React.useCallback(async (sourceId: string, fact?: JsonObject) => {
    if (!sourceId) return
    setBusy(true); setError('')
    try {
      const response = await executeAction('resolve_quick_quotation_source_file', { projectId, sourceId })
      const result = responseRoot(response)
      if (result['success'] === false) throw new Error(actionErrorMessage(result, locale, t.error))
      const file = objectValue(objectValue(result['data'])?.['file'])
      const fileKey = stringValue(file?.['fileKey']) || stringValue(file?.['id'])
      const targetId = stringValue(file?.['targetId']) || projectId
      if (!file || !fileKey || !targetId) throw new Error(t.error)
      const grant = responseRoot(await requestFileAccess(fileKey, targetId, 'preview'))
      const url = stringValue(grant['url'])
      if (!url) throw new Error(t.error)
      const payload: JsonObject = { ...file, url, previewUrl: url }
      const evidence = sourceEvidencePayload(fact)
      if (evidence) payload['evidence'] = evidence
      const commandResponse = await request('invokeClientCommand', {
        commandKey: 'workbench.file.open',
        payload
      })
      const commandResult = responseRoot(commandResponse)
      if (commandResult['success'] === false) {
        throw new Error(actionErrorMessage(commandResult, locale, t.error))
      }
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }, [locale, projectId, t.error])

  const openSourceExecution = React.useCallback(async (source: JsonObject) => {
    const material = objectValue(source['materialExtraction'])
    const conversationId = stringValue(material?.['conversationId'])
    if (!conversationId) return
    setBusy(true); setError('')
    try {
      const commandResponse = await request('invokeClientCommand', {
        commandKey: WORKBENCH_NAVIGATION_OPEN_COMMAND,
        payload: {
          target: WORKBENCH_ASSISTANT_CONVERSATION_TARGET,
          conversationId,
          threadId: stringValue(material?.['threadId']) || undefined,
          executionId: stringValue(material?.['executionId']) || undefined
        }
      })
      const commandResult = responseRoot(commandResponse)
      if (commandResult['success'] === false) {
        throw new Error(actionErrorMessage(commandResult, locale, t.error))
      }
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false)
    }
  }, [locale, t.error])

  const technical = objectValue(detail?.['technicalBom'])
  const costing = objectValue(detail?.['costing'])
  const quotation = objectValue(detail?.['quotation'])
  const projectClosed = stringValue(detail?.['status']) === 'closed'
  const contentTab: Tab = step
  const canGenerateTechnicalBom = hasSelectedPbom(detail)
  const matchStandardPbom = React.useCallback(async () => {
    setStep('pbom')
    await runAction('match_standard_pbom_candidates', { projectId })
  }, [projectId, runAction])
  const generateTechnicalBom = React.useCallback(async () => {
    const succeeded = await runAction('generate_technical_bom', { projectId })
    if (succeeded) setStep('technical')
  }, [projectId, runAction])
  const validateTechnicalBom = React.useCallback(async () => {
    if (!technical) return
    const succeeded = await runAction('validate_technical_bom', { technicalRevisionId: stringValue(technical['id']) })
    if (succeeded) setStep('technical')
  }, [runAction, technical])
  const createCostingRevision = React.useCallback(async (input: JsonObject) => {
    const succeeded = await runAction('create_costing_revision', { projectId, ...input })
    if (succeeded) {
      setCostingOpen(false)
      setStep('costing')
      return
    }
    throw new Error(actionErrorRef.current || t.error)
  }, [projectId, runAction, t.error])
  const previewCostingRevision = React.useCallback(async (input: JsonObject): Promise<JsonObject> => {
    const response = await executeAction('preview_costing_revision', { projectId, ...input })
    const result = responseRoot(response)
    if (result['success'] === false) throw new Error(actionErrorMessage(result, locale, t.error))
    return objectValue(result['data']) ?? {}
  }, [locale, projectId, t.error])
  const startMaterialPriceMatch = React.useCallback(async (technicalBomLineId: string) => {
    await runAction('start_material_price_match', {
      projectId,
      lineId: technicalBomLineId,
      currency: stringValue(objectValue(costing?.['assumptions'])?.['currency']) || 'CNY'
    })
  }, [costing, projectId, runAction])
  const confirmMaterialPriceAnalogy = React.useCallback(async (input: JsonObject) => {
    await runAction('confirm_material_price_analogy', input)
  }, [runAction])
  const runAgentMaterialPriceReview = React.useCallback(async () => {
    if (!projectId) return
    setBusy(true)
    setError('')
    try {
      const contextResponse = await request(XPERT_REMOTE_COMPONENT_INVOKE_CLIENT_COMMAND_MESSAGE_TYPE, {
        commandKey: ASSISTANT_CONTEXT_SET_COMMAND,
        payload: {
          key: QUICK_QUOTATION_ASSISTANT_CONTEXT_KEY,
          context: { projectId }
        }
      })
      const contextResult = responseRoot(contextResponse)
      if (contextResult['success'] === false) {
        throw new Error(actionErrorMessage(contextResult, locale, priceReviewT.agentReviewFailed))
      }
      const commandResponse = await request(XPERT_REMOTE_COMPONENT_INVOKE_CLIENT_COMMAND_MESSAGE_TYPE, {
        commandKey: ASSISTANT_CHAT_SEND_MESSAGE_COMMAND,
        payload: {
          text: buildMaterialPriceReviewPrompt(locale, projectId),
          clientMessageId: `bom-price-review:${projectId}:${Date.now()}`,
          followUpMode: 'queue',
          state: {
            quickQuotation: {
              action: 'review_material_price_candidates',
              projectId
            }
          }
        }
      })
      const commandResult = responseRoot(commandResponse)
      if (commandResult['success'] === false) {
        throw new Error(actionErrorMessage(commandResult, locale, priceReviewT.agentReviewFailed))
      }
      setAgentReviewRequested(true)
      post('notify', { level: 'success', message: priceReviewT.agentReviewSent })
    } catch (cause) {
      const message = errorText(cause) || priceReviewT.agentReviewFailed
      setError(message)
      post('notify', { level: 'error', message })
    } finally {
      setBusy(false)
    }
  }, [locale, priceReviewT.agentReviewFailed, priceReviewT.agentReviewSent, projectId])
  const reorderTechnicalBomLines = React.useCallback(async (sourceId: string, targetId: string, dropAfter: boolean) => {
    if (!technical) return
    const lines = arrayObjects(technical['lines']).filter((line) => stringValue(line['status']) === 'active')
    const lineIds = reorderedTechnicalBomLineIds(lines, sourceId, targetId, dropAfter)
    if (!lineIds) {
      setError(t.reorderDifferentParent)
      return
    }
    await runAction('reorder_technical_bom_lines', {
      technicalRevisionId: stringValue(technical['id']),
      lineOrderJson: JSON.stringify(lineIds)
    })
  }, [runAction, t.reorderDifferentParent, technical])
  const lockQuotation = React.useCallback(() => {
    if (!quotation) return
    setLockAction({
      key: 'lock_quotation_revision',
      input: { quotationId: stringValue(quotation['id']) },
      next: 'locked'
    })
  }, [quotation])
  const lockTechnicalBom = React.useCallback(() => {
    if (!technical) return
    setLockAction({
      key: 'lock_technical_bom',
      input: { technicalRevisionId: stringValue(technical['id']) },
      next: 'costing'
    })
  }, [technical])
  const lockCostingRevision = React.useCallback(() => {
    if (!costing) return
    setLockAction({
      key: 'lock_costing_revision',
      input: { costingRevisionId: stringValue(costing['id']) },
      next: 'quotation'
    })
  }, [costing])
  const createQuotationRevision = React.useCallback(async () => {
    const succeeded = await runAction('create_quotation_revision', { projectId })
    if (succeeded) setStep('quotation')
  }, [projectId, runAction])
  React.useEffect(() => {
    const costingId = stringValue(costing?.['id'])
    if (!projectId || !costingId || quotation || busy || stringValue(costing?.['status']) !== 'locked') return
    const attemptKey = `${projectId}:${costingId}`
    if (automaticQuotationAttemptRef.current === attemptKey) return
    automaticQuotationAttemptRef.current = attemptKey
    void createQuotationRevision()
  }, [busy, costing, createQuotationRevision, projectId, quotation])
  const downloadQuotation = React.useCallback(async () => {
    setBusy(true); setError('')
    try {
      const response = await executeAction('export_quick_quotation_excel', { projectId, locale })
      const root = responseRoot(response)
      if (root['success'] === false) throw new Error(actionErrorMessage(root, locale, t.error))
      const file = objectValue(objectValue(root['data'])?.['file'])
      const fileKey = stringValue(file?.['fileKey']) || stringValue(file?.['id'])
      if (!fileKey) throw new Error('Workspace file key is unavailable')
      const grant = responseRoot(await requestFileAccess(fileKey, projectId))
      await downloadWorkspaceFile({
        url: stringValue(grant['url']),
        fileName: stringValue(grant['fileName']) || stringValue(file?.['name']) || 'quick-quotation.xlsx'
      })
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
  }, [locale, projectId, t.error])

  return <TooltipProvider>
    <div className="qq-shell">
      <div className="qq-bar">
        <span className="qq-brand">{t.title}</span>
        <Select value={projectId} onValueChange={setProjectId}>
          <SelectTrigger className="qq-select qq-grow" aria-label={t.projects}>
            <SelectValue placeholder={t.projects}/>
          </SelectTrigger>
          <SelectContent>
            {projects.map((project) => <SelectItem key={stringValue(project['id'])} value={stringValue(project['id'])}>{stringValue(project['projectNo'])} · {stringValue(project['name'])}</SelectItem>)}
          </SelectContent>
        </Select>
        <ActionButton label={t.newProject} onClick={() => setCreateOpen(true)}><Icon icon={Add01Icon} size={16}/><span className="qq-label">{t.newProject}</span></ActionButton>
        <ActionButton label={t.copyProject} onClick={() => setCopyOpen(true)} disabled={!detail || busy}><Icon icon={CopyIcon} size={16}/><span className="qq-label">{t.copyProject}</span></ActionButton>
        <ActionButton label={t.publishSemanticSnapshot} onClick={() => void publishOntology()} disabled={!detail || busy}>{toolbarAction === 'publish' ? <Icon icon={Loading02Icon} size={16} className="qq-spin"/> : <Icon icon={Share02Icon} size={16}/>}<span className="qq-label">{t.publishSemanticSnapshot}</span></ActionButton>
        <ActionButton label={t.refresh} onClick={() => void refresh()} disabled={busy}>{toolbarAction === 'refresh' ? <Icon icon={Loading02Icon} size={16} className="qq-spin"/> : <Icon icon={RefreshCwIcon} size={16}/>}</ActionButton>
      </div>
      {ontologyPublication && <div className="qq-info-strip qq-ontology-publication" role="status">
        <Icon icon={Share02Icon} size={16}/>
        <strong>{t.ontologyPublished}</strong>
        <span>{t.ontologyResource}: <code>{stringValue(ontologyPublication['resourceId'])}</code></span>
        <span>{t.ontologyPartition}: <code>{stringValue(ontologyPublication['partitionKey'])}</code></span>
        <span>{stringValue(ontologyPublication['sourceVersion'])}</span>
      </div>}
      <StageStrip detail={detail} locale={locale} selectedStep={step} onSelect={setStep}/>
      <div className="qq-body">
        <div className="qq-content">
          <section className={(contentTab === 'quotation' || contentTab === 'locked') && quotation ? 'qq-scroll qq-scroll-workbook' : 'qq-scroll'}>
            {projectClosed && <div className="qq-project-locked-banner" role="status">
              <Icon icon={Alert02Icon} size={18}/>
              <div><strong>{t.closedProjectTitle}</strong><span>{t.closedProjectDescription}</span></div>
              <div className="qq-row-actions ml-auto">
                <Button size="sm" disabled={busy} onClick={() => setProjectRevisionOpen(true)}><Icon icon={GitBranchIcon} size={14}/>{t.createProjectRevision}</Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setCopyOpen(true)}><Icon icon={CopyIcon} size={14}/>{t.copyProject}</Button>
              </div>
            </div>}
            {error && <div className="qq-alert"><Icon icon={Alert02Icon} size={15}/> {error}</div>}
            {!detail ? <div className="qq-empty">{busy ? '…' : t.empty}</div> : contentTab === 'configuration'
              ? <ProductConfiguration detail={detail} locale={locale} busy={busy} readOnly={projectClosed} onLinkDrawing={() => setDrawingOpen(true)} onRefreshDrawing={async (sourceId) => {
                await runAction('sync_quick_quotation_source_material_features', { projectId, sourceId })
              }} onStopSource={async (sourceId) => {
                await runAction('stop_quick_quotation_source_extraction', { projectId, sourceId })
              }} onRestartSource={async (sourceId) => {
                await runAction('restart_quick_quotation_source_extraction', { projectId, sourceId })
              }} onOpenSource={async (sourceId) => {
                await openSourcePreview(sourceId)
              }} onOpenExecution={async (source) => {
                await openSourceExecution(source)
              }} onOpenEvidence={async (fact) => {
                await openSourcePreview(stringValue(objectValue(fact['evidence'])?.['documentId']), fact)
              }} onUploadSource={uploadSource} onReviewFact={async (fact, decision, value) => {
                await runAction('review_configuration_fact', {
                  projectId,
                  factId: stringValue(fact['id']),
                  reviewDecision: decision,
                  valueJson: value === undefined ? undefined : JSON.stringify(value),
                  expectedRevision: numberValue(fact['revision'])
                })
              }} onReviewFacts={async (facts) => {
                await runAction('review_configuration_facts', {
                  projectId,
                  factIdsJson: JSON.stringify(facts.map((fact) => stringValue(fact['id'])))
                })
              }} onSave={async (configuration) => {
                await runAction('save_product_configuration', { projectId, configurationJson: JSON.stringify(configuration), expectedRevision: numberValue(detail['revision']) })
              }}/>
              : <LayerView
                  tab={contentTab}
                  detail={detail}
                  locale={locale}
                  onEditLine={(line) => setLineDialog({ line })}
                  onInsertLineAfter={(line) => setLineDialog({ insertAfter: line })}
                  onReorderLine={reorderTechnicalBomLines}
                  onDeleteLine={setDeleteLine}
                  onAddTechnicalLine={() => setLineDialog({})}
                  onCreateTechnicalRevision={() => setAdjustmentOpen(true)}
                  onMatchPbom={matchStandardPbom}
                  onSelectPbom={(matchId, candidateKey) => runAction('select_standard_pbom_candidate', { projectId, matchId, candidateKey })}
                  onGenerateTechnicalBom={generateTechnicalBom}
                  onValidateTechnicalBom={validateTechnicalBom}
                  onLockTechnicalBom={lockTechnicalBom}
                  onConfigureCosting={() => setCostingOpen(true)}
                  onStartMaterialPriceMatch={startMaterialPriceMatch}
                  onConfirmMaterialPriceAnalogy={confirmMaterialPriceAnalogy}
                  onRunAgentMaterialPriceReview={runAgentMaterialPriceReview}
                  agentReviewRequested={agentReviewRequested}
                  onLockCosting={lockCostingRevision}
                  onLockQuotation={lockQuotation}
                  onDownloadQuotation={downloadQuotation}
                  onOpenTechnicalContextEvidence={async (target) => {
                    const evidence: JsonObject = {
                      documentId: target.sourceDocumentId,
                      page: target.evidence.page,
                      evidenceText: target.evidence.evidenceText,
                      box: target.evidence.box
                    }
                    const fact: JsonObject = {
                      key: target.key,
                      value: target.value,
                      confidence: target.confidence,
                      evidence
                    }
                    await openSourcePreview(target.sourceDocumentId, fact)
                  }}
                  canGenerateTechnicalBom={canGenerateTechnicalBom}
                  busy={busy}
                />}
          </section>
        </div>
      </div>
    </div>
    <CreateProjectDialog open={createOpen} onOpenChange={setCreateOpen} families={families} locale={locale} onCreate={async (input) => {
      setCreateOpen(false)
      setBusy(true)
      try {
        const response = await executeAction('create_quick_quotation_project', input)
        const data = objectValue(responseRoot(response)['data'])
        const id = stringValue(data?.['id'])
        await loadProjects(id)
      } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
    }}/>
    <CopyProjectDialog open={copyOpen} onOpenChange={setCopyOpen} source={detail} locale={locale} busy={busy} onCopy={async (input) => {
      setBusy(true)
      setError('')
      try {
        const response = await executeAction('copy_quick_quotation_project', input)
        const result = responseRoot(response)
        if (result['success'] === false) throw new Error(actionErrorMessage(result, locale, t.error))
        const data = objectValue(result['data'])
        const id = stringValue(data?.['id'])
        setCopyOpen(false)
        setStep('configuration')
        await loadProjects(id)
      } catch (cause) { setError(errorText(cause)) } finally { setBusy(false) }
    }}/>
    <DrawingLinkDialog open={drawingOpen} onOpenChange={setDrawingOpen} locale={locale} onSave={async (drawingDocumentId) => {
      setDrawingOpen(false)
      await runAction('link_quick_quotation_drawing', { projectId, drawingDocumentId })
    }}/>
    <TechnicalLineDialog open={Boolean(lineDialog)} onOpenChange={(open) => { if (!open) setLineDialog(undefined) }} locale={locale} line={lineDialog?.line} insertAfter={lineDialog?.insertAfter} lines={arrayObjects(technical?.['lines']).filter((line) => stringValue(line['status']) === 'active')} onSave={async (lineJson) => {
      const line = lineDialog?.line
      setLineDialog(undefined)
      if (line) await runAction('update_technical_bom_line', { technicalRevisionId: stringValue(technical?.['id']), lineId: stringValue(line['id']), lineJson: JSON.stringify({ ...lineJson, expectedRevision: numberValue(line['revision']) }) })
      else await runAction('add_technical_bom_line', { technicalRevisionId: stringValue(technical?.['id']), lineJson: JSON.stringify(lineJson) })
    }}/>
    <AlertDialog open={Boolean(deleteLine)} onOpenChange={(open) => { if (!open) setDeleteLine(undefined) }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{t.deleteLineTitle}</AlertDialogTitle><AlertDialogDescription>{t.deleteLineDescription}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{t.cancel}</AlertDialogCancel><AlertDialogAction className="qq-destructive-action" disabled={busy} onClick={() => {
        const deleting = deleteLine
        setDeleteLine(undefined)
        if (!deleting || !technical) return
        void runAction('delete_technical_bom_line', {
          technicalRevisionId: stringValue(technical['id']),
          lineId: stringValue(deleting['id']),
          expectedRevision: numberValue(deleting['revision'])
        })
      }}>{t.deleteLine}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
    </AlertDialog>
    <AlertDialog open={adjustmentOpen} onOpenChange={setAdjustmentOpen}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{t.adjustmentTitle}</AlertDialogTitle><AlertDialogDescription>{t.adjustmentDescription}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{t.cancel}</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={() => {
        setAdjustmentOpen(false)
        if (!technical) return
        void runAction('create_technical_bom_adjustment_revision', {
          projectId,
          sourceRevisionId: stringValue(technical['id'])
        }).then((succeeded) => { if (succeeded) setStep('technical') })
      }}>{t.createAdjustment}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
    </AlertDialog>
    <AlertDialog open={projectRevisionOpen} onOpenChange={setProjectRevisionOpen}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{t.projectRevisionTitle}</AlertDialogTitle><AlertDialogDescription>{t.projectRevisionDescription}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{t.cancel}</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={() => {
        setProjectRevisionOpen(false)
        void runAction('create_quick_quotation_project_revision', { projectId }).then((succeeded) => {
          if (succeeded) setStep('technical')
        })
      }}>{t.createProjectRevision}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
    </AlertDialog>
    <CostingSetupDialog
      open={costingOpen}
      onOpenChange={setCostingOpen}
      locale={locale}
      costing={costing}
      technical={technical}
      busy={busy}
      onPreview={previewCostingRevision}
      onSave={createCostingRevision}
    />
    <AlertDialog open={Boolean(lockAction)} onOpenChange={(open) => { if (!open) setLockAction(undefined) }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{t.lockTitle}</AlertDialogTitle><AlertDialogDescription>{t.lockDescription}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{t.cancel}</AlertDialogCancel><AlertDialogAction onClick={() => {
        const action = lockAction
        setLockAction(undefined)
        if (!action) return
        void runAction(action.key, action.input).then((succeeded) => {
          if (!succeeded) return
          if (action.next === 'costing') {
            setStep('costing')
            setCostingOpen(true)
          } else if (action.next === 'quotation') setStep('quotation')
          else if (action.next === 'locked') setStep('locked')
        })
      }}>{t.lock}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
    </AlertDialog>
  </TooltipProvider>
}

function ActionButton(props: { label: string; onClick: () => unknown | Promise<unknown>; disabled?: boolean; children: React.ReactNode }) {
  return <Tooltip><TooltipTrigger asChild><Button variant="outline" size="sm" aria-label={props.label} disabled={props.disabled} onClick={() => void props.onClick()}>{props.children}</Button></TooltipTrigger><TooltipContent>{props.label}</TooltipContent></Tooltip>
}

function StageStrip({ detail, locale, selectedStep, onSelect }: { detail?: JsonObject; locale: Locale; selectedStep: ViewStep; onSelect: (step: ViewStep) => void }) {
  const t = createRemoteI18n(MESSAGES, locale).messages
  const pbomDescription = hasSelectedPbom(detail)
    ? t.pbomSelectedDescription
    : t.pbomSelectionDescription
  const stages: Array<{ key: ViewStep; title: string; description: string }> = [
    { key: 'configuration', title: t.configuration, description: t.configurationStageDescription },
    { key: 'pbom', title: t.pbom, description: pbomDescription },
    { key: 'technical', title: t.technical, description: t.technicalStageDescription },
    { key: 'costing', title: t.costing, description: t.costingStageDescription },
    { key: 'quotation', title: t.quotation, description: t.quotationStageDescription },
    { key: 'locked', title: t.lockedStageTitle, description: t.lockedStageDescription }
  ]
  const status = stringValue(detail?.['status'])
  const workflowStep = status === 'pbom_review'
    ? 1
    : status === 'technical_review'
      ? 2
      : status === 'technical_locked' || status === 'costing'
        ? 3
        : status === 'priced'
          ? 4
          : status === 'closed'
            ? 5
            : 0
  return <nav className="qq-stages" aria-label={t.workflowLabel}>{stages.map((stage, index) => {
    const complete = index < workflowStep
    const current = index === workflowStep
    const selected = stage.key === selectedStep
    const stateLabel = complete ? t.completedStage : current ? statusLabel(status, locale) : t.notStartedStage
    return <Tooltip key={stage.key}><TooltipTrigger asChild><Button
      type="button"
      variant="ghost"
      className="qq-step h-auto hover:bg-transparent hover:text-foreground dark:hover:bg-transparent"
      data-complete={complete}
      data-current={current}
      data-view-active={selected}
      aria-current={selected ? 'step' : undefined}
      aria-label={`${index + 1}. ${stage.title}. ${stage.description}. ${stateLabel}`}
      onClick={() => onSelect(stage.key)}
    >
      <span className="qq-step-number shrink-0" aria-hidden="true">{complete ? <Icon icon={Tick02Icon} size={14}/> : index + 1}</span>
      <span className="qq-step-copy"><strong>{stage.title}</strong><small>{stage.description}</small></span>
      {current ? <Badge className="qq-step-state" variant="secondary">{t.currentStage}</Badge> : null}
    </Button></TooltipTrigger><TooltipContent>{stateLabel}</TooltipContent></Tooltip>
  })}</nav>
}

function LayerView({ tab, detail, locale, onEditLine, onInsertLineAfter, onReorderLine, onDeleteLine, onAddTechnicalLine, onCreateTechnicalRevision, onMatchPbom, onSelectPbom, onGenerateTechnicalBom, onValidateTechnicalBom, onLockTechnicalBom, onConfigureCosting, onStartMaterialPriceMatch, onConfirmMaterialPriceAnalogy, onRunAgentMaterialPriceReview, agentReviewRequested, onLockCosting, onLockQuotation, onDownloadQuotation, onOpenTechnicalContextEvidence, canGenerateTechnicalBom, busy }: {
  tab: Tab
  detail: JsonObject
  locale: Locale
  onEditLine: (line: JsonObject) => void
  onInsertLineAfter: (line: JsonObject) => void
  onReorderLine: (sourceId: string, targetId: string, dropAfter: boolean) => void | Promise<void>
  onDeleteLine: (line: JsonObject) => void
  onAddTechnicalLine: () => void
  onCreateTechnicalRevision: () => void
  onMatchPbom: () => void | Promise<void>
  onSelectPbom: (matchId: string, candidateKey: string) => unknown | Promise<unknown>
  onGenerateTechnicalBom: () => void | Promise<void>
  onValidateTechnicalBom: () => void | Promise<void>
  onLockTechnicalBom: () => void
  onConfigureCosting: () => void
  onStartMaterialPriceMatch: (technicalBomLineId: string) => void | Promise<void>
  onConfirmMaterialPriceAnalogy: (input: JsonObject) => void | Promise<void>
  onRunAgentMaterialPriceReview: () => void | Promise<void>
  agentReviewRequested: boolean
  onLockCosting: () => void
  onLockQuotation: () => void
  onDownloadQuotation: () => void | Promise<void>
  onOpenTechnicalContextEvidence: (target: TechnicalContextEvidenceTarget) => void | Promise<void>
  canGenerateTechnicalBom: boolean
  busy: boolean
}) {
  const t = createRemoteI18n(MESSAGES, locale).messages
  if (tab === 'configuration') {
    const facts = arrayObjects(detail['facts'])
    return <SectionCard title={t.configuration} meta={`${facts.length}`}><Table variant="sm" className="qq-table"><TableHeader><TableRow><TableHead>{t.key}</TableHead><TableHead>{t.value}</TableHead><TableHead>{t.source}</TableHead><TableHead>{t.status}</TableHead></TableRow></TableHeader><TableBody>{facts.map((fact) => <TableRow key={stringValue(fact['id'])}><TableCell>{stringValue(fact['key'])}</TableCell><TableCell>{displayValue(fact['value'])}</TableCell><TableCell>{stringValue(fact['sourceType'])}<div className="qq-muted">{stringValue(fact['sourceReference'])}</div></TableCell><TableCell><StatusBadge value={stringValue(fact['status'])} locale={locale}/></TableCell></TableRow>)}</TableBody></Table></SectionCard>
  }
  if (tab === 'pbom') {
    const match = objectValue(detail['pbomMatch'])
    const candidates = arrayObjects(match?.['candidates'])
    const selectedCandidateKey = stringValue(match?.['selectedCandidateKey'])
    const selectedCandidate = candidates.find((candidate) => stringValue(candidate['candidateKey']) === selectedCandidateKey)
    const technicalStatus = stringValue(objectValue(detail['technicalBom'])?.['status'])
    const pbomWorkflowLocked = technicalStatus === 'locked' || technicalStatus === 'superseded'
    return <SectionCard title={t.pbom} meta={candidates.length ? `${candidates.length}` : '—'} actions={<Button size="sm" variant="outline" disabled={busy || pbomWorkflowLocked} onClick={() => void onMatchPbom()}><Icon icon={Search01Icon} size={15}/>{t.matchPbom}</Button>}>
      {candidates.length === 0
        ? <div className="qq-empty">{t.noPbomCandidates}</div>
        : <>{selectedCandidate && <div className="qq-pbom-next">
          <span className="qq-pbom-next-icon" aria-hidden="true"><Icon icon={Tick02Icon} size={16}/></span>
          <span className="qq-pbom-next-copy">
            <strong>{t.pbomReady} · {stringValue(selectedCandidate['itemNumber']) || stringValue(selectedCandidate['name']) || selectedCandidateKey}</strong>
            <small>{t.pbomReadyDescription}</small>
          </span>
          <Button size="sm" onClick={() => void onGenerateTechnicalBom()} disabled={busy || pbomWorkflowLocked || !canGenerateTechnicalBom}>
            <Icon icon={SparklesIcon} size={15}/><span>{t.continueTechnical}</span><Icon icon={ArrowRight02Icon} size={15}/>
          </Button>
        </div>}<Table variant="sm" className="qq-table"><TableHeader><TableRow><TableHead>#</TableHead><TableHead>{t.materialNo}</TableHead><TableHead>{t.key}</TableHead><TableHead>{t.score}</TableHead><TableHead>{t.differences}</TableHead><TableHead>{t.status}</TableHead></TableRow></TableHeader><TableBody>{candidates.map((candidate) => {
          const candidateKey = stringValue(candidate['candidateKey'])
          const selected = candidateKey === selectedCandidateKey
          const eligible = candidate['eligible'] !== false
          const reasons = arrayStrings(candidate['disqualificationReasons'])
          const roleCoverage = objectValue(candidate['roleCoverage'])
          const featureDifferences = arrayObjects(candidate['featureDifferences'])
          return <TableRow key={candidateKey} data-state={selected ? 'selected' : undefined}><TableCell>{numberValue(candidate['rank'])}</TableCell><TableCell>{stringValue(candidate['itemNumber']) || '—'}</TableCell><TableCell><strong>{stringValue(candidate['chineseDescription']) || stringValue(candidate['name']) || stringValue(candidate['productCode']) || candidateKey}</strong><div className="qq-muted">{stringValue(candidate['version'])}</div></TableCell><TableCell>{(numberValue(candidate['score']) * 100).toFixed(1)}%<div className="qq-muted">{(numberValue(candidate['confidence']) * 100).toFixed(1)}%</div></TableCell><TableCell><strong>{numberValue(candidate['differenceCount'])}</strong><div className="qq-muted">{t.roles}: {numberValue(roleCoverage?.['matched'])}/{numberValue(roleCoverage?.['required'])}</div>{featureDifferences.slice(0, 3).map((difference) => <div className="qq-muted qq-wrap" key={`${candidateKey}-${stringValue(difference['featureKey'])}`}>{stringValue(difference['featureKey'])}: {stringValue(difference['status'])}</div>)}</TableCell><TableCell><div className="qq-candidate-state"><Badge variant={eligible ? 'outline' : 'destructive'}>{eligible ? t.eligible : t.blocked}</Badge>{reasons.length > 0 && <div className="qq-muted qq-wrap">{reasons.join('; ')}</div>}{selected ? <Badge variant="secondary"><Icon icon={Tick02Icon} size={13}/>{t.selectedPbom}</Badge> : <Button size="sm" variant="outline" disabled={!eligible} onClick={() => void onSelectPbom(stringValue(match?.['matchId']), candidateKey)}>{t.selectPbom}</Button>}</div></TableCell></TableRow>
        })}</TableBody></Table></>}
    </SectionCard>
  }
  if (tab === 'technical') {
    const technical = objectValue(detail['technicalBom'])
    const lines = arrayObjects(technical?.['lines']).filter((line) => stringValue(line['status']) === 'active')
    const issues = arrayObjects(technical?.['validationIssues'])
    const issueSummary = technicalIssueSummary(issues.map((issue) => ({
      code: stringValue(issue['code']),
      message: stringValue(issue['message']) || undefined
    })), locale)
    const editable = technical && stringValue(technical['status']) !== 'locked' && stringValue(technical['status']) !== 'superseded'
    return <SectionCard title={t.technical} meta={technical ? `${t.revision} ${numberValue(technical['revisionNo'])} · ${statusLabel(stringValue(technical['status']), locale)}` : '—'} actions={editable ? <Button size="sm" variant="outline" disabled={busy} onClick={onAddTechnicalLine}><Icon icon={Add01Icon} size={15}/>{t.addLine}</Button> : undefined}>
      {technical && <div className={issues.length ? 'qq-inline-warning' : 'qq-info-strip'}>
        {issues.length ? <Icon icon={Alert02Icon} size={15}/> : <Icon icon={Tick02Icon} size={15}/>}
        <span>{issues.length ? `${t.validationIssues}: ${issueSummary}` : stringValue(technical['status']) === 'locked' ? t.technicalLockedHint : stringValue(technical['status']) === 'validated' ? t.technicalValidated : t.technicalDraftHint}</span>
        {stringValue(technical['status']) === 'draft' && <Button className="ml-auto" size="sm" variant="outline" disabled={busy} onClick={() => void onValidateTechnicalBom()}>{t.validate}</Button>}
        {stringValue(technical['status']) === 'validated' && <Button className="ml-auto" size="sm" disabled={busy} onClick={onLockTechnicalBom}><Icon icon={LockIcon} size={14}/>{t.lockTechnical}</Button>}
        {stringValue(technical['status']) === 'locked' && <Button className="ml-auto" size="sm" variant="outline" disabled={busy || stringValue(detail['status']) === 'closed'} onClick={onCreateTechnicalRevision}><Icon icon={GitBranchIcon} size={14}/>{t.createAdjustment}</Button>}
      </div>}
      {technical ? <TechnicalContextPanel
        snapshot={technical['componentContextSnapshot']}
        locale={locale}
        busy={busy}
        onOpenEvidence={onOpenTechnicalContextEvidence}
      /> : null}
      <Table variant="sm" className="qq-table qq-technical-table"><TableHeader><TableRow>{editable && <TableHead className="qq-drag-column"><span className="sr-only">{t.reorderLine}</span></TableHead>}<TableHead>{t.key}</TableHead><TableHead>{t.materialNo}</TableHead><TableHead>{t.quantity}</TableHead><TableHead>{t.source}</TableHead><TableHead>{t.trace}</TableHead>{editable && <TableHead>{t.editLine}</TableHead>}</TableRow></TableHeader><TableBody>{lines.map((line) => {
        const lineId = stringValue(line['id'])
        return <TableRow
          className="qq-technical-row"
          key={lineId}
          onDragOver={editable ? (event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move' } : undefined}
          onDrop={editable ? (event) => {
            event.preventDefault()
            const sourceId = event.dataTransfer.getData('text/plain')
            if (!sourceId || sourceId === lineId) return
            const bounds = event.currentTarget.getBoundingClientRect()
            void onReorderLine(sourceId, lineId, event.clientY > bounds.top + bounds.height / 2)
          } : undefined}
        >
          {editable && <TableCell className="qq-drag-column"><Tooltip><TooltipTrigger asChild><Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="qq-drag-handle"
            draggable
            aria-label={t.reorderLine}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', lineId)
            }}
          ><Icon icon={GripVerticalIcon} size={15}/></Button></TooltipTrigger><TooltipContent>{t.reorderLine}</TooltipContent></Tooltip></TableCell>}
          <TableCell><span style={{ paddingLeft: `${numberValue(line['level']) * 14}px` }}>{stringValue(line['description'])}</span></TableCell>
          <TableCell>{stringValue(line['materialNo']) || '—'}</TableCell>
          <TableCell>{numberValue(line['quantity'])} {stringValue(line['unit'])}</TableCell>
          <TableCell>{stringValue(line['sourceType'])}<div className="qq-muted">{stringValue(line['sourceRoleKey']) || '—'} · {projectionStatusLabel(stringValue(line['projectionStatus']), locale) || '—'}</div></TableCell>
          <TableCell className="qq-wrap">{arrayObjects(line['ruleTrace']).map((trace) => `${stringValue(trace['ruleCode'])}:${stringValue(trace['action'])}`).join(', ') || arrayStrings(line['projectionEvidence']).join(', ') || '—'}</TableCell>
          {editable && <TableCell><div className="qq-row-actions"><ActionButton label={t.addLineBelow} onClick={() => onInsertLineAfter(line)}><Icon icon={Add01Icon} size={14}/></ActionButton><ActionButton label={t.editLine} onClick={() => onEditLine(line)}><Icon icon={PencilIcon} size={14}/></ActionButton><ActionButton label={t.deleteLine} onClick={() => onDeleteLine(line)}><Icon icon={Delete02Icon} size={14}/></ActionButton></div></TableCell>}
        </TableRow>
      })}</TableBody></Table>
    </SectionCard>
  }
  if (tab === 'costing') {
    const costing = objectValue(detail['costing'])
    const summary = objectValue(costing?.['summary'])
    const lines = arrayObjects(costing?.['lines'])
    const priceReviews = arrayObjects(detail['priceReviews'])
    if (!costing) {
      const reviewLineIds = new Set(priceReviews.map((review) => stringValue(objectValue(review['run'])?.['technicalBomLineId'])).filter(Boolean))
      const reviewLines = arrayObjects(objectValue(detail['technicalBom'])?.['lines'])
        .filter((line) => reviewLineIds.has(stringValue(line['id'])))
        .map((line) => ({ ...line, technicalBomLineId: stringValue(line['id']), pricingStatus: 'estimated_pending' }))
      return <><SectionCard title={t.costing} meta="—"><div className="qq-costing-empty"><Icon icon={CalculatorIcon} size={28}/><strong>{t.noCosting}</strong><span>{t.noCostingDescription}</span><Button disabled={stringValue(objectValue(detail['technicalBom'])?.['status']) !== 'locked'} onClick={onConfigureCosting}><Icon icon={CalculatorIcon} size={15}/>{t.calculate}</Button></div></SectionCard><MaterialPriceReviewPanel locale={locale} lines={reviewLines} reviews={priceReviews} busy={busy} agentReviewRequested={agentReviewRequested} onRunAgentReview={onRunAgentMaterialPriceReview} onStartMatch={onStartMaterialPriceMatch} onConfirm={onConfirmMaterialPriceAnalogy}/></>
    }
    const currency = stringValue(objectValue(costing['assumptions'])?.['currency']) || 'CNY'
    const unpricedCount = numberValue(summary?.['unpricedLineCount'])
    const pendingCount = lines.filter((line) => stringValue(line['pricingStatus']) === 'estimated_pending').length
    const missingCount = lines.filter((line) => stringValue(line['pricingStatus']) === 'unpriced').length
    const costingStatus = stringValue(costing['status'])
    return <><SectionCard title={t.costing} meta={`${t.revision} ${numberValue(costing['revisionNo'])} · ${statusLabel(stringValue(costing['status']), locale)}`}>
      {summary && <div className="qq-costing-summary">
        <CostMetric label={t.materialCost} value={numberValue(summary['materialCost'])} currency={currency}/>
        <CostMetric label={t.scrapCost} value={numberValue(summary['scrapCost'])} currency={currency}/>
        <CostMetric label={t.manufacturingCost} value={numberValue(summary['manufacturingCost'])} currency={currency}/>
        <CostMetric label={t.subtotal} value={numberValue(summary['subtotal'])} currency={currency}/>
        <CostMetric label={t.tax} value={numberValue(summary['taxAmount'])} currency={currency}/>
        <CostMetric label={t.total} value={numberValue(summary['total'])} currency={currency} emphasized/>
      </div>}
      <div className={unpricedCount ? 'qq-inline-warning' : 'qq-info-strip'}><span>{unpricedCount ? `${t.costingBlocked.replace('{pending}', String(pendingCount)).replace('{missing}', String(missingCount))} ${t.pricingGuidance}` : t.costingReady}</span><div className="qq-row-actions ml-auto">{costingStatus !== 'locked' && <Button size="sm" variant="outline" disabled={busy} onClick={onConfigureCosting}>{t.recalculate}</Button>}{costingStatus === 'validated' && <Button size="sm" disabled={busy} onClick={onLockCosting}><Icon icon={Coins01Icon} size={14}/>{t.lockCosting}</Button>}</div></div>
    </SectionCard><MaterialPriceReviewPanel locale={locale} lines={lines} reviews={priceReviews} busy={busy} agentReviewRequested={agentReviewRequested} onRunAgentReview={onRunAgentMaterialPriceReview} onStartMatch={onStartMaterialPriceMatch} onConfirm={onConfirmMaterialPriceAnalogy}/>{lines.length > 0 && <SectionCard title={t.manualPrices}><Table variant="sm" className="qq-table"><TableHeader><TableRow><TableHead>{t.materialNo}</TableHead><TableHead>{t.key}</TableHead><TableHead>{t.quantity}</TableHead><TableHead>{t.unitPrice}</TableHead><TableHead>{t.materialCost}</TableHead><TableHead>{t.scrapCost}</TableHead><TableHead>{t.total}</TableHead><TableHead>{t.priceSource}</TableHead></TableRow></TableHeader><TableBody>{lines.map((line) => <TableRow key={stringValue(line['id'])}><TableCell>{stringValue(line['materialNo']) || '—'}</TableCell><TableCell>{stringValue(line['description'])}</TableCell><TableCell>{numberValue(line['quantity'])} {stringValue(line['unit'])}</TableCell><TableCell>{hasNumber(line['unitPrice']) ? `${currency} ${numberValue(line['unitPrice']).toFixed(6)}` : '—'}</TableCell><TableCell>{numberValue(line['materialCost']).toFixed(2)}</TableCell><TableCell>{numberValue(line['scrapCost']).toFixed(2)}</TableCell><TableCell>{numberValue(line['totalCost']).toFixed(2)}</TableCell><TableCell><StatusBadge value={stringValue(line['pricingStatus'])} locale={locale}/></TableCell></TableRow>)}</TableBody></Table></SectionCard>}</>
  }
  const quotation = objectValue(detail['quotation'])
  if (!quotation) return <SectionCard title={t.quotation} meta="—"><div className="qq-stage-empty"><Icon icon={FileAddIcon} size={28}/><strong>{t.noQuotationTitle}</strong><span>{t.noQuotation}</span></div></SectionCard>
  const workbookModel = createQuickQuotationWorkbookModel(detail, locale)
  if (!workbookModel) return <SectionCard title={t.quotation} meta="—"><div className="qq-empty">{t.error}</div></SectionCard>
  return <QuotationStage
    mode={tab === 'locked' ? 'locked' : 'version'}
    locale={locale}
    data={{
      model: workbookModel,
      status: stringValue(quotation['status']),
      lockedAt: stringValue(quotation['lockedAt']) || undefined,
      costingRevisionId: stringValue(quotation['costingRevisionId']) || undefined
    }}
    busy={busy}
    onLock={onLockQuotation}
    onDownload={onDownloadQuotation}
  />
}

function SectionCard({ title, meta, actions, children }: { title: string; meta?: string; actions?: React.ReactNode; children?: React.ReactNode }) {
  return <Card className="qq-card"><CardHeader className="qq-card-head"><CardTitle>{title}</CardTitle>{meta && <Badge variant="outline">{meta}</Badge>}{actions}</CardHeader>{children && <CardContent className="qq-card-content">{children}</CardContent>}</Card>
}

function StatusBadge({ value, locale }: { value: string; locale: Locale }) {
  const variant = ['conflict', 'rejected', 'unpriced'].includes(value)
    ? 'destructive'
    : ['confirmed', 'validated', 'locked', 'priced', 'closed'].includes(value)
      ? 'default'
      : ['draft', 'candidate', 'configuring'].includes(value)
        ? 'secondary'
        : 'outline'
  return <Badge variant={variant}>{statusLabel(value, locale)}</Badge>
}

function CostMetric({ label, value, currency, emphasized = false }: { label: string; value: number; currency: string; emphasized?: boolean }) {
  return <div className={emphasized ? 'qq-cost-metric qq-cost-metric-total' : 'qq-cost-metric'}><span>{label}</span><strong>{currency} {value.toFixed(2)}</strong></div>
}

function CreateProjectDialog({ open, onOpenChange, families, locale, onCreate }: { open: boolean; onOpenChange: (open: boolean) => void; families: JsonObject[]; locale: Locale; onCreate: (input: JsonObject) => Promise<void> }) {
  const t = createRemoteI18n(MESSAGES, locale).messages
  const availableFamilies = families.filter((family) => stringValue(family['status']) === 'active' && Boolean(stringValue(family['activeVersionId'])))
  const [name, setName] = React.useState('')
  const [customer, setCustomer] = React.useState('')
  const [familyId, setFamilyId] = React.useState('')
  React.useEffect(() => { if (open && !availableFamilies.some((family) => stringValue(family['id']) === familyId)) setFamilyId(stringValue(availableFamilies[0]?.['id'])) }, [availableFamilies, familyId, open])
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent><DialogHeader><DialogTitle>{t.newProject}</DialogTitle><DialogDescription>{t.createProjectDescription}</DialogDescription></DialogHeader><div className="qq-dialog-fields"><div className="qq-field"><Label htmlFor="qq-project-name">{t.name}</Label><Input id="qq-project-name" value={name} onChange={(event) => setName(event.target.value)}/></div><div className="qq-field"><Label htmlFor="qq-project-customer">{t.customer}</Label><Input id="qq-project-customer" value={customer} onChange={(event) => setCustomer(event.target.value)}/></div><div className="qq-field"><Label htmlFor="qq-project-family">{t.family}</Label><Select value={familyId} onValueChange={setFamilyId}><SelectTrigger id="qq-project-family" className="w-full"><SelectValue placeholder={t.family}/></SelectTrigger><SelectContent>{availableFamilies.map((family) => <SelectItem key={stringValue(family['id'])} value={stringValue(family['id'])}>{stringValue(family['code'])} · {stringValue(family['name'])}</SelectItem>)}</SelectContent></Select>{availableFamilies.length === 0 && <span className="qq-muted">{t.noPublishedFamily}</span>}</div></div><DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>{t.cancel}</Button><Button disabled={!name.trim() || !familyId} onClick={() => void onCreate({ projectName: name.trim(), customerName: customer.trim(), familyId })}>{t.create}</Button></DialogFooter></DialogContent></Dialog>
}

function CopyProjectDialog({ open, onOpenChange, source, locale, busy, onCopy }: { open: boolean; onOpenChange: (open: boolean) => void; source?: JsonObject; locale: Locale; busy: boolean; onCopy: (input: JsonObject) => Promise<void> }) {
  const t = createRemoteI18n(MESSAGES, locale).messages
  const sourceId = stringValue(source?.['id'])
  const family = objectValue(source?.['family'])
  const version = objectValue(source?.['version'])
  const [name, setName] = React.useState('')
  const [customer, setCustomer] = React.useState('')
  const [quantity, setQuantity] = React.useState('1')
  React.useEffect(() => {
    if (!open || !sourceId) return
    setName(`${stringValue(source?.['name'])} - ${t.copiedNameSuffix}`)
    setCustomer(stringValue(source?.['customerName']))
    setQuantity(String(numberValue(source?.['quantity']) || 1))
  }, [open, sourceId, source, t.copiedNameSuffix])
  const parsedQuantity = Number(quantity)
  const valid = Boolean(sourceId && name.trim() && Number.isFinite(parsedQuantity) && parsedQuantity > 0)
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent><DialogHeader><DialogTitle>{t.copyProjectTitle}</DialogTitle><DialogDescription>{t.copyProjectDescription}</DialogDescription></DialogHeader>
    <div className="qq-copy-scope" role="note">
      <div><span>{t.copySource}</span><strong>{stringValue(source?.['projectNo'])} · {stringValue(source?.['name'])}</strong></div>
      <div><span>{t.copyModel}</span><strong>{stringValue(family?.['code'])} · {stringValue(version?.['version'])}</strong></div>
      <p><Icon icon={Tick02Icon} size={14}/>{t.copyIncludes}</p>
      <p><Icon icon={Alert02Icon} size={14}/>{t.copyExcludes}</p>
    </div>
    <div className="qq-dialog-fields">
      <div className="qq-field"><Label htmlFor="qq-copy-project-name">{t.name}</Label><Input autoFocus id="qq-copy-project-name" value={name} onChange={(event) => setName(event.target.value)}/></div>
      <div className="qq-field"><Label htmlFor="qq-copy-project-customer">{t.customer}</Label><Input id="qq-copy-project-customer" value={customer} onChange={(event) => setCustomer(event.target.value)}/></div>
      <div className="qq-field"><Label htmlFor="qq-copy-project-quantity">{t.quantity}</Label><Input id="qq-copy-project-quantity" type="number" min="0.000001" step="any" value={quantity} onChange={(event) => setQuantity(event.target.value)}/></div>
    </div>
    <DialogFooter><Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>{t.cancel}</Button><Button disabled={busy || !valid} onClick={() => void onCopy({ sourceProjectId: sourceId, projectName: name.trim(), customerName: customer.trim(), quantity: parsedQuantity })}><Icon icon={CopyIcon} size={15}/>{t.copyProjectConfirm}</Button></DialogFooter>
  </DialogContent></Dialog>
}

function DrawingLinkDialog({ open, onOpenChange, locale, onSave }: { open: boolean; onOpenChange: (open: boolean) => void; locale: Locale; onSave: (documentId: string) => Promise<void> }) {
  const t = createRemoteI18n(MESSAGES, locale).messages
  const [documentId, setDocumentId] = React.useState('')
  React.useEffect(() => { if (!open) setDocumentId('') }, [open])
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent><DialogHeader><DialogTitle>{t.linkDrawing}</DialogTitle><DialogDescription>{t.linkDrawingDescription}</DialogDescription></DialogHeader><div className="qq-dialog-fields"><div className="qq-field"><Label htmlFor="qq-drawing-id">{t.drawingId}</Label><Input id="qq-drawing-id" value={documentId} onChange={(event) => setDocumentId(event.target.value)}/></div></div><DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>{t.cancel}</Button><Button disabled={!documentId.trim()} onClick={() => void onSave(documentId.trim())}>{t.save}</Button></DialogFooter></DialogContent></Dialog>
}

function TechnicalLineDialog({ open, onOpenChange, locale, line, insertAfter, lines, onSave }: { open: boolean; onOpenChange: (open: boolean) => void; locale: Locale; line?: JsonObject; insertAfter?: JsonObject; lines: JsonObject[]; onSave: (line: JsonObject) => Promise<void> }) {
  const t = createRemoteI18n(MESSAGES, locale).messages
  const [description, setDescription] = React.useState('')
  const [materialNo, setMaterialNo] = React.useState('')
  const [specification, setSpecification] = React.useState('')
  const [quantity, setQuantity] = React.useState('1')
  const [unit, setUnit] = React.useState('PC')
  const [nodeType, setNodeType] = React.useState('material')
  const [parentLineKey, setParentLineKey] = React.useState('__root__')
  React.useEffect(() => {
    if (!open) return
    setDescription(stringValue(line?.['description']))
    setMaterialNo(stringValue(line?.['materialNo']))
    setSpecification(stringValue(line?.['specification']))
    setQuantity(line ? String(numberValue(line['quantity']) || 1) : '1')
    setUnit(stringValue(line?.['unit']) || 'PC')
    setNodeType(stringValue(line?.['nodeType']) || 'material')
    setParentLineKey(stringValue(line?.['parentLineKey']) || stringValue(insertAfter?.['parentLineKey']) || '__root__')
  }, [insertAfter, line, open])
  const parentOptions = lines.filter((candidate) => stringValue(candidate['id']) !== stringValue(line?.['id']))
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent><DialogHeader><DialogTitle>{line ? t.editLine : insertAfter ? t.addLineBelow : t.addLine}</DialogTitle><DialogDescription>{t.technicalLineDescription}</DialogDescription></DialogHeader><div className="qq-dialog-fields"><div className="qq-field"><Label htmlFor="qq-line-description">{t.description}</Label><Input id="qq-line-description" value={description} onChange={(event) => setDescription(event.target.value)}/></div><div className="qq-field"><Label htmlFor="qq-line-material">{t.materialNo}</Label><Input id="qq-line-material" value={materialNo} onChange={(event) => setMaterialNo(event.target.value)}/></div><div className="qq-field"><Label htmlFor="qq-line-specification">{t.specification}</Label><Input id="qq-line-specification" value={specification} onChange={(event) => setSpecification(event.target.value)}/></div><div className="qq-field"><Label htmlFor="qq-line-type">{t.nodeType}</Label><Select value={nodeType} onValueChange={setNodeType}><SelectTrigger id="qq-line-type"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="assembly">{t.assembly}</SelectItem><SelectItem value="material">{t.material}</SelectItem><SelectItem value="operation">{t.operation}</SelectItem></SelectContent></Select></div>{!line && <div className="qq-field"><Label htmlFor="qq-line-parent">{t.parentLine}</Label><Select value={parentLineKey} onValueChange={setParentLineKey}><SelectTrigger id="qq-line-parent"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="__root__">{t.noParent}</SelectItem>{parentOptions.map((candidate) => <SelectItem key={stringValue(candidate['lineKey'])} value={stringValue(candidate['lineKey'])}>{'　'.repeat(numberValue(candidate['level']))}{stringValue(candidate['description'])}</SelectItem>)}</SelectContent></Select></div>}<div className="qq-field"><Label htmlFor="qq-line-quantity">{t.quantity}</Label><Input id="qq-line-quantity" type="number" min="0.000001" step="any" value={quantity} onChange={(event) => setQuantity(event.target.value)}/></div><div className="qq-field"><Label htmlFor="qq-line-unit">{t.unit}</Label><Input id="qq-line-unit" value={unit} onChange={(event) => setUnit(event.target.value)}/></div></div><DialogFooter><Button variant="outline" onClick={() => onOpenChange(false)}>{t.cancel}</Button><Button disabled={!description.trim() || !(Number(quantity) > 0) || !unit.trim()} onClick={() => void onSave({ description: description.trim(), materialNo: materialNo.trim() || null, specification: specification.trim() || null, quantity: Number(quantity), unit: unit.trim(), nodeType, parentLineKey: !line && parentLineKey !== '__root__' ? parentLineKey : undefined, insertAfterLineId: !line ? stringValue(insertAfter?.['id']) || undefined : undefined })}>{t.save}</Button></DialogFooter></DialogContent></Dialog>
}

function responseRoot(response: HostMessage): JsonObject {
  return objectValue(response['result']) ?? objectValue(response['data']) ?? objectValue(response['payload']) ?? response
}
function actionErrorMessage(result: JsonObject, locale: Locale, fallback: string): string {
  const data = objectValue(result['data'])
  return localizedValue(data?.['errorMessage'], locale)
    || localizedValue(result['message'], locale)
    || stringValue(data?.['error'])
    || fallback
}
function objectValue(value: JsonValue | undefined): JsonObject | undefined { return isObject(value) ? value : undefined }
function arrayObjects(value: JsonValue | undefined): JsonObject[] { return Array.isArray(value) ? value.filter(isObject) : [] }
function stringValue(value: JsonValue | undefined): string { return typeof value === 'string' ? value : '' }
function numberValue(value: JsonValue | undefined): number { return typeof value === 'number' && Number.isFinite(value) ? value : 0 }

function sourceEvidencePayload(fact?: JsonObject): JsonObject | undefined {
  if (!fact) return undefined
  const evidence = objectValue(fact['evidence'])
  if (!evidence) return undefined
  const locator: JsonObject = { coordinateSpace: 'normalized_top_left' }
  const page = numberValue(evidence['page'])
  if (page > 0) locator['page'] = page
  const box = objectValue(evidence['box'])
  if (box) locator['box'] = box
  const payload: JsonObject = {
    text: stringValue(evidence['evidenceText']),
    attributeCode: stringValue(fact['key']),
    displayValue: displayEvidenceValue(fact['value']),
    locator
  }
  if (typeof fact['confidence'] === 'number' && Number.isFinite(fact['confidence'])) {
    payload['confidence'] = fact['confidence']
  }
  return payload
}

function displayEvidenceValue(value: JsonValue | undefined): string {
  if (Array.isArray(value)) return value.map(String).join(', ')
  return value === null || value === undefined ? '' : String(value)
}
function hasNumber(value: JsonValue | undefined): value is number { return typeof value === 'number' && Number.isFinite(value) }
function hasSelectedPbom(detail: JsonObject | undefined): boolean {
  const match = objectValue(detail?.['pbomMatch'])
  const candidateKey = stringValue(detail?.['selectedPbomCandidateKey']) || stringValue(match?.['selectedCandidateKey'])
  const selectedCandidate = arrayObjects(match?.['candidates']).find((candidate) => stringValue(candidate['candidateKey']) === candidateKey)
  const rootId = stringValue(detail?.['selectedPbomRootId']) || stringValue(match?.['selectedRootId']) || stringValue(selectedCandidate?.['localRootId'])
  return Boolean(candidateKey && rootId)
}
function createQuickQuotationWorkbookModel(detail: JsonObject, locale: Locale): QuickQuotationWorkbookModel | undefined {
  const quotation = objectValue(detail['quotation'])
  const costing = objectValue(detail['costing'])
  const technical = objectValue(detail['technicalBom'])
  const summary = objectValue(costing?.['summary'])
  if (!quotation || !costing || !summary) return undefined

  const technicalLines = arrayObjects(technical?.['lines'])
  const technicalLinesById = new Map(technicalLines.map((line) => [stringValue(line['id']), line]))
  const lines = arrayObjects(costing['lines']).map((line) => {
    const technicalLine = technicalLinesById.get(stringValue(line['technicalBomLineId']))
    return {
      line,
      technicalLine,
      position: numberValue(technicalLine?.['position'])
    }
  }).sort((left, right) => {
    const positionDifference = left.position - right.position
    if (positionDifference) return positionDifference
    const lineKeyDifference = stringValue(left.technicalLine?.['lineKey']).localeCompare(stringValue(right.technicalLine?.['lineKey']))
    return lineKeyDifference || stringValue(left.line['id']).localeCompare(stringValue(right.line['id']))
  }).map(({ line, technicalLine }, index) => ({
    id: stringValue(line['id']) || `${index + 1}`,
    position: index + 1,
    materialNo: stringValue(line['materialNo']),
    description: stringValue(line['description']),
    specification: stringValue(technicalLine?.['specification']) || undefined,
    unit: stringValue(line['unit']),
    quantity: numberValue(line['quantity']),
    unitPrice: hasNumber(line['unitPrice']) ? numberValue(line['unitPrice']) : undefined,
    materialCost: numberValue(line['materialCost']),
    scrapCost: numberValue(line['scrapCost']),
    totalCost: numberValue(line['totalCost']),
    priceSource: quickQuotationPriceSource(line)
  }))

  return {
    id: stringValue(quotation['id']),
    versionKey: [
      stringValue(quotation['updatedAt']),
      stringValue(costing['updatedAt']),
      numberValue(quotation['revisionNo']),
      lines.length
    ].join(':'),
    projectNo: stringValue(detail['projectNo']),
    projectName: stringValue(detail['name']),
    customerName: stringValue(quotation['customerName']) || stringValue(detail['customerName']) || undefined,
    quotationNo: stringValue(quotation['quotationNo']),
    revisionNo: numberValue(quotation['revisionNo']),
    statusLabel: statusLabel(stringValue(quotation['status']), locale),
    quotationDate: stringValue(quotation['createdAt']) || undefined,
    validUntil: stringValue(quotation['validUntil']) || undefined,
    currency: stringValue(quotation['currency']) || stringValue(objectValue(costing['assumptions'])?.['currency']) || 'CNY',
    grossMarginRate: numberValue(quotation['grossMarginRate']) || numberValue(summary['grossMarginRate']),
    lines,
    summary: {
      materialCost: numberValue(summary['materialCost']),
      scrapCost: numberValue(summary['scrapCost']),
      manufacturingCost: numberValue(summary['manufacturingCost']),
      salesCost: numberValue(summary['salesCost']),
      grossMarginAmount: numberValue(summary['grossMarginAmount']),
      subtotal: numberValue(quotation['amount']),
      taxAmount: numberValue(quotation['taxAmount']),
      total: numberValue(quotation['total'])
    }
  }
}
function quickQuotationPriceSource(line: JsonObject): QuickQuotationPriceSource {
  const status = stringValue(line['pricingStatus'])
  if (status === 'manual') return 'manual'
  if (stringValue(line['priceEntryId']) || stringValue(line['priceListId']) || status === 'priced') return 'price_list'
  return 'unpriced'
}
function reorderedTechnicalBomLineIds(lines: JsonObject[], sourceId: string, targetId: string, dropAfter: boolean): string[] | undefined {
  const sourceIndex = lines.findIndex((line) => stringValue(line['id']) === sourceId)
  const targetIndex = lines.findIndex((line) => stringValue(line['id']) === targetId)
  if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return undefined
  const source = lines[sourceIndex]
  const target = lines[targetIndex]
  if (stringValue(source['parentLineKey']) !== stringValue(target['parentLineKey'])) return undefined

  const sourceLevel = numberValue(source['level'])
  let sourceEnd = sourceIndex + 1
  while (sourceEnd < lines.length && numberValue(lines[sourceEnd]['level']) > sourceLevel) sourceEnd += 1
  if (targetIndex >= sourceIndex && targetIndex < sourceEnd) return undefined

  const moving = lines.slice(sourceIndex, sourceEnd)
  const remaining = [...lines.slice(0, sourceIndex), ...lines.slice(sourceEnd)]
  let insertionIndex = remaining.findIndex((line) => stringValue(line['id']) === targetId)
  if (insertionIndex < 0) return undefined
  if (dropAfter) {
    const targetLevel = numberValue(target['level'])
    insertionIndex += 1
    while (insertionIndex < remaining.length && numberValue(remaining[insertionIndex]['level']) > targetLevel) insertionIndex += 1
  }
  remaining.splice(insertionIndex, 0, ...moving)
  return remaining.map((line) => stringValue(line['id']))
}
function displayValue(value: JsonValue | undefined): string { return Array.isArray(value) ? value.map(String).join(', ') : value === null || value === undefined ? '—' : String(value) }
function arrayStrings(value: JsonValue | undefined): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [] }
function errorText(error: unknown): string { return error instanceof Error ? error.message : 'Unknown error' }
const normalizeLocale = normalizeRemoteLocale
function localizedMessage(value: JsonValue | undefined, locale: Locale): string { return pickLocalizedText(value, locale) }
function localizedValue(value: JsonValue | undefined, locale: Locale): string { return stringValue(value) || localizedMessage(value, locale) }
function statusLabel(value: string, locale: Locale): string {
  return STATUS_LABELS[locale][value] ?? value.replaceAll('_', ' ')
}
function applyTheme(theme: JsonValue | undefined) {
  const object = objectValue(theme)
  const mode = typeof theme === 'string' ? theme : stringValue(object?.['mode'])
  document.documentElement.classList.toggle('dark', mode === 'dark')
  document.documentElement.style.colorScheme = mode === 'dark' ? 'dark' : 'light'
  const remoteUi = Reflect.get(window, 'XpertRemoteUI')
  if (remoteUi && typeof remoteUi === 'object') {
    const apply = Reflect.get(remoteUi, 'applyTheme')
    if (typeof apply === 'function') Reflect.apply(apply, remoteUi, [theme])
  }
  installShadcnThemeVars({ density: stringValue(object?.['density']) === 'compact' ? 'compact' : 'default' })
}

createRoot(document.getElementById('root')!).render(<App/>)
