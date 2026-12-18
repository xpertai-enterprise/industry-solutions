import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  type WorkbenchOpenFile,
  type WorkbenchOpenFileEvidence,
  WORKBENCH_NAVIGATION_OPEN_COMMAND,
  XPERT_REMOTE_COMPONENT_INVOKE_CLIENT_COMMAND_MESSAGE_TYPE
} from '@xpert-ai/contracts'
import {
  Activity01Icon,
  BoxesIcon,
  Cancel01Icon,
  CheckmarkSquare02Icon,
  DatabaseIcon,
  Download01Icon,
  FileTextIcon,
  MessageSquareTextIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PlayIcon,
  RefreshCwIcon,
  Search01Icon,
  SendIcon,
  TablePropertiesIcon,
  Upload01Icon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  type IconSvgElement,
  Badge,
  Button,
  Card,
  CardContent,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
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
  cn,
  installShadcnThemeVars
} from '@xpert-ai/shadcn-ui'
import { RegistryWorkbench, type RegistryData, type RegistryObject, type RegistryQuery } from './registry-workbench'
import { BatchMatrixWorkbench } from './batch-matrix-workbench'
import { DrawingLibraryWorkbench } from './drawing-library-workbench'
import { downloadFileDirectly } from './direct-file-download'
import {
  DrawingProcessingWorkbench,
  extractionDisplayStatus,
  extractionTaskAction,
  type DrawingProcessingFocusTarget,
  type ProcessingObject
} from './drawing-processing-workbench'
import type { BatchObject } from './batch-matrix-types'
import {
  createAssistantConversationNavigationPayload,
  createKnowledgebaseDocumentsNavigationPayload
} from './workbench-navigation'
import {
  defineRemoteMessages,
  formatRemoteMessage,
  getRemoteMessages,
  normalizeDrawingMaterialLocale,
  pickLocalizedText,
  type DrawingMaterialLocale
} from './i18n'
import { createSandboxMemoryStorage } from '../../sandbox-memory-storage'
import { readWorkbenchEvidenceLocator } from './evidence-preview'
import { notifySuccessfulAction } from './action-feedback'

const CHANNEL = 'xpertai.remote_component'
const VERSION = 1
type JsonPrimitive = string | number | boolean | null
type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
interface JsonObject {
  [key: string]: JsonValue | undefined
}
type BridgeValue = JsonValue | ArrayBuffer | BridgeObject | BridgeValue[]
interface BridgeObject {
  [key: string]: BridgeValue | undefined
}
type TableKey = 'documents' | 'drawing_library' | 'review' | 'batches' | 'registry' | 'deliveries'
type DataTableKey = 'documents' | 'drawing_library' | 'characteristics' | 'issues' | 'batches' | 'registry' | 'proposals' | 'deliveries'
type ReviewMode = 'characteristics' | 'issues'
type Locale = DrawingMaterialLocale
type HostTheme = string | JsonObject

interface UploadBatchRecord {
  id: string
  name: string
  status: string
  revision: number
  documentCount: number
  sealedAt?: string
}

interface WorkspaceFileDescriptor {
  id?: string
  fileKey: string
  targetId?: string
  name: string
  mimeType?: string
  size?: number
}

const HOST_THEME_TOKEN_MAP = {
  fontFamily: '--xui-font-family',
  colorBackground: '--xui-color-background',
  colorForeground: '--xui-color-foreground',
  colorCard: '--xui-color-card',
  colorCardForeground: '--xui-color-card-foreground',
  colorPopover: '--xui-color-popover',
  colorPopoverForeground: '--xui-color-popover-foreground',
  colorMuted: '--xui-color-muted',
  colorMutedForeground: '--xui-color-muted-foreground',
  colorBorder: '--xui-color-border',
  colorInput: '--xui-color-input',
  colorPrimary: '--xui-color-primary',
  colorPrimaryForeground: '--xui-color-primary-foreground',
  colorSecondary: '--xui-color-secondary',
  colorSecondaryForeground: '--xui-color-secondary-foreground',
  colorAccent: '--xui-color-accent',
  colorAccentForeground: '--xui-color-accent-foreground',
  colorRing: '--xui-color-ring',
  colorDestructive: '--xui-color-destructive',
  colorDestructiveBackground: '--xui-color-destructive-background',
  colorSuccess: '--xui-color-success',
  colorSuccessBackground: '--xui-color-success-background',
  colorWarning: '--xui-color-warning',
  colorWarningBackground: '--xui-color-warning-background',
  colorInfo: '--xui-color-info',
  colorInfoBackground: '--xui-color-info-background',
  radiusSm: '--xui-radius-sm',
  radiusMd: '--xui-radius-md',
  radiusLg: '--xui-radius-lg',
  fontSizeXs: '--xui-font-size-xs',
  fontSizeSm: '--xui-font-size-sm',
  fontSizeMd: '--xui-font-size-md',
  fontSizeLg: '--xui-font-size-lg',
  fontSizeControl: '--xui-font-size-control',
  fontSizeButton: '--xui-font-size-button',
  fontSizeTable: '--xui-font-size-table',
  controlHeight: '--xui-control-height',
  buttonHeight: '--xui-button-height',
  buttonHeightSm: '--xui-button-height-sm'
} as const

const DRAWING_MATERIAL_THEME_BRIDGE_STYLE_ID = 'drawing-material-theme-bridge'

const TABLE_KEYS: TableKey[] = ['documents', 'drawing_library', 'batches', 'registry', 'deliveries']
const DRAWING_MATERIAL_SIDEBAR_STORAGE_KEY = 'xpert.plugin-bom.drawing-material.sidebar.collapsed'

interface RuntimeContext {
  ready: boolean
  locale: Locale
  initialQuery: JsonObject
  payload?: JsonObject
  debugEnabled: boolean
}

interface HostMessage extends JsonObject {
  channel: string
  protocolVersion: number
  instanceId?: string
  type: string
  requestId?: string
  message?: string
  payload?: JsonObject
  initialQuery?: JsonObject
  locale?: string
  debug?: JsonObject
  theme?: HostTheme
  event?: JsonValue
}

interface HostResponse extends JsonObject {
  type: string
  requestId?: string
  data?: JsonValue
  payload?: JsonValue
  result?: JsonValue
}

class HostActionError extends Error {
  constructor(message: string, readonly data?: JsonObject) {
    super(message)
    this.name = 'HostActionError'
  }
}

interface PendingRequest {
  resolve: (value: HostResponse) => void
  reject: (error: Error) => void
}

interface TableResult {
  items: JsonObject[]
  total: number
  page: number
  pageSize: number
}

interface I18nMessages {
  brandTitle: string
  title: string
  subtitle: string
  upload: string
  uploadWithBatch: string
  uploadDialogTitle: string
  uploadDialogDescription: string
  uploadBatch: string
  uploadBatchPlaceholder: string
  uploadBatchName: string
  createBatch: string
  chooseFilesUpload: string
  noUploadBatches: string
  sealedBatch: string
  batchDocuments: string
  search: string
  refresh: string
  loading: string
  empty: string
  previous: string
  next: string
  confirm: string
  resolve: string
  approve: string
  reject: string
  rerun: string
  export: string
  open: string
  start: string
  viewResult: string
  viewExecution: string
  allTasks: string
  sync: string
  publishVersion: string
  selected: string
  selectAll: string
  connected: string
  connecting: string
  workspace: string
  workspaceNavigation: string
  workspaceReady: string
  workspaceSummary: string
  collapseSidebar: string
  expandSidebar: string
  records: string
  page: string
  reviewScope: string
  emptyHint: string
  contextInspector: string
  selectedState: string
  idle: string
  inspectorHint: string
  record: string
  noInspectableRecord: string
  total: string
  rowsShown: string
  rowsShownText: string
  statuses: { [key: string]: string }
  sectionDescriptions: { [key in TableKey]: string }
  columns: { [key: string]: string }
  errors: {
    load: string
    fileOpen: string
    conversationOpen: string
    navigationOpen: string
    missingDocument: string
    sourceUnavailable: string
    openSource: string
    action: string
    upload: string
    uploadBatchRequired: string
    registryAction: string
    remoteRequest: string
  }
  tabs: { [key in TableKey]: string }
  reviewModes: { [key in ReviewMode]: string }
}

const I18N = defineRemoteMessages<I18nMessages>({
  'zh-Hans': {
    brandTitle: '图纸物料工作室',
    title: '图纸物料特性提取',
    subtitle: '从图纸证据到已确认物料特性的完整追溯',
    upload: '上传图纸',
    uploadWithBatch: '选择批次并上传图纸',
    uploadDialogTitle: '上传图纸到批次',
    uploadDialogDescription: '请选择一个未封版批次，或先创建新批次。图纸上传后会进入图纸处理，并同步关联到物料库。',
    uploadBatch: '目标批次',
    uploadBatchPlaceholder: '选择批次',
    uploadBatchName: '新批次名称',
    createBatch: '创建批次',
    chooseFilesUpload: '选择文件并上传',
    noUploadBatches: '暂无可用批次，请先创建一个批次。',
    sealedBatch: '已封版',
    batchDocuments: '张图纸',
    search: '搜索',
    refresh: '刷新',
    loading: '正在加载…',
    empty: '暂无数据',
    previous: '上一页',
    next: '下一页',
    confirm: '批量确认',
    resolve: '解决',
    approve: '通过',
    reject: '拒绝',
    rerun: '重新处理',
    export: '导出 Excel',
    open: '打开原图',
    start: '开始处理',
    viewResult: '查看结果',
    viewExecution: '查看执行',
    allTasks: '全部图纸',
    sync: '同步本体',
    publishVersion: '发布版本',
    selected: '已选择',
    selectAll: '全选当前页',
    connected: '已连接',
    connecting: '连接中',
    workspace: '工作空间',
    workspaceNavigation: '工作空间导航',
    workspaceReady: '工作区就绪',
    workspaceSummary: '图纸处理、物料画像与交付共享同一追溯链。',
    collapseSidebar: '折叠导航',
    expandSidebar: '展开导航',
    records: '条记录',
    page: '页',
    reviewScope: '当前审核范围',
    emptyHint: '调整筛选条件，或上传新图纸开始处理。',
    contextInspector: '上下文检查器',
    selectedState: '已选中',
    idle: '空闲',
    inspectorHint: '选择表格行以查看关键属性和可追溯上下文。',
    record: '记录标识',
    noInspectableRecord: '暂无可检查记录',
    total: '总记录',
    rowsShown: '当前显示',
    rowsShownText: '当前显示 {count} 条',
    statuses: {
      uploaded: '已上传', queued: '排队中', classifying: '分类中', extracting: '提取中', finalizing: '收尾中',
      validated: '已验证', needs_review: '待审核', failed: '失败', dispatch_failed: '任务派发失败', extraction_failed: '提取失败', skipped: '已跳过（无物料号）', unsupported: '不支持', superseded: '已被替代',
      candidate: '候选', rejected: '已拒绝', confirmed: '已确认', active: '活动', inactive: '停用', draft: '草稿',
      conflict: '冲突', processing: '处理中', review: '待审核',
      archived: '已归档', previewed: '已预览', applied: '已应用', modified: '已修改', added: '已新增', removed: '已移除',
      open: '待处理', resolved: '已解决', pending: '待处理', succeeded: '成功', not_configured: '未配置',
      approved: '已通过', merged: '已合并', published: '已发布', unknown: '未知'
    },
    sectionDescriptions: {
      documents: '在同一工作台管理图纸任务、审核特性、处理异常并查看执行',
      drawing_library: '管理长期图纸资产、关联物料数据与相似图纸推荐',
      review: '核验特性、证据与异常项',
      batches: '跨图纸合并物料特性，在线校正并生成报价快照',
      registry: '定义物料类别、属性结构、受控规则与版本',
      deliveries: '审计主数据发布、Excel 导出及外部系统交付结果'
    },
    columns: {
      fileName: '所属图纸', materialNo: '物料号', documentMaterialNo: '物料号', format: '格式', status: '状态', latestRunId: '运行',
      updatedAt: '更新时间', attributeCode: '属性', componentPath: '组件', displayValue: '值', unit: '单位',
      confidence: '置信度', evidence: '证据', type: '类型', severity: '级别', message: '说明',
      code: '类别代码', name: '名称', activeVersion: '活动版本', ontologySyncedAt: '同步时间',
      syncWarnings: '同步告警', candidateCode: '候选代码', candidateLabel: '候选名称', source: '来源',
      sampleRawValue: '样例值', target: '目标', targetReference: '目标引用', errorMessage: '失败信息',
      publishedAt: '交付时间', runStatus: '运行状态', sourceName: '来源', actions: '操作'
    },
    errors: {
      load: '加载失败',
      fileOpen: '打开文件失败',
      conversationOpen: '打开执行会话失败',
      navigationOpen: '打开工作区资源失败',
      missingDocument: '缺少图纸 documentId，无法打开原文件',
      sourceUnavailable: '原文件没有可打开的预览地址',
      openSource: '打开原文件失败',
      action: '操作失败',
      upload: '上传失败',
      uploadBatchRequired: '请先选择或创建一个批次',
      registryAction: '物料画像操作失败',
      remoteRequest: '远程请求失败'
    },
    tabs: {
      documents: '图纸处理',
      drawing_library: '图纸库',
      review: '审核中心',
      batches: '物料库',
      registry: '物料画像',
      deliveries: '交付历史'
    },
    reviewModes: {
      characteristics: '特性',
      issues: '异常'
    }
  },
  'en-US': {
    brandTitle: 'Drawing Material Studio',
    title: 'Drawing Material',
    subtitle: 'Traceable drawing evidence to confirmed material characteristics',
    upload: 'Upload drawing',
    uploadWithBatch: 'Choose batch and upload drawings',
    uploadDialogTitle: 'Upload drawings to a batch',
    uploadDialogDescription: 'Choose an unsealed batch, or create a new batch first. Uploaded drawings enter Drawing Processing and are linked to the Material Library.',
    uploadBatch: 'Target batch',
    uploadBatchPlaceholder: 'Select batch',
    uploadBatchName: 'New batch name',
    createBatch: 'Create batch',
    chooseFilesUpload: 'Choose files and upload',
    noUploadBatches: 'No available batches yet. Create a batch first.',
    sealedBatch: 'Sealed',
    batchDocuments: 'drawings',
    search: 'Search',
    refresh: 'Refresh',
    loading: 'Loading…',
    empty: 'No data',
    previous: 'Previous',
    next: 'Next',
    confirm: 'Batch confirm',
    resolve: 'Resolve',
    approve: 'Approve',
    reject: 'Reject',
    rerun: 'Process again',
    export: 'Export Excel',
    open: 'Open source',
    start: 'Start',
    viewResult: 'Review result',
    viewExecution: 'View execution',
    allTasks: 'All drawings',
    sync: 'Sync ontology',
    publishVersion: 'Publish version',
    selected: 'Selected',
    selectAll: 'Select current page',
    connected: 'Connected',
    connecting: 'Connecting',
    workspace: 'Workspace',
    workspaceNavigation: 'Workspace navigation',
    workspaceReady: 'Workspace ready',
    workspaceSummary: 'Drawing processing, material profiles, and delivery share one traceable flow.',
    collapseSidebar: 'Collapse navigation',
    expandSidebar: 'Expand navigation',
    records: 'records',
    page: 'Page',
    reviewScope: 'Review scope',
    emptyHint: 'Adjust filters or upload a drawing to get started.',
    contextInspector: 'Context inspector',
    selectedState: 'Selected',
    idle: 'Idle',
    inspectorHint: 'Select a row to inspect key attributes and traceable context.',
    record: 'Record',
    noInspectableRecord: 'No record available for inspection',
    total: 'Total',
    rowsShown: 'rows shown',
    rowsShownText: '{count} rows shown',
    statuses: {
      uploaded: 'Uploaded', queued: 'Queued', classifying: 'Classifying', extracting: 'Extracting', finalizing: 'Finalizing',
      validated: 'Validated', needs_review: 'Needs review', failed: 'Failed', dispatch_failed: 'Dispatch failed', extraction_failed: 'Extraction failed', skipped: 'Skipped (no material no.)', unsupported: 'Unsupported', superseded: 'Superseded',
      candidate: 'Candidate', rejected: 'Rejected', confirmed: 'Confirmed', active: 'Active', inactive: 'Inactive', draft: 'Draft',
      conflict: 'Conflict', processing: 'Processing', review: 'Review',
      archived: 'Archived', previewed: 'Previewed', applied: 'Applied', modified: 'Modified', added: 'Added', removed: 'Removed',
      open: 'Open', resolved: 'Resolved', pending: 'Pending', succeeded: 'Succeeded', not_configured: 'Not configured',
      approved: 'Approved', merged: 'Merged', published: 'Published', unknown: 'Unknown'
    },
    sectionDescriptions: {
      documents: 'Manage drawing tasks, review characteristics, resolve issues, and inspect execution in one workbench',
      drawing_library: 'Manage drawing assets, linked material data, and similarity recommendations',
      review: 'Verify characteristics, evidence, and exceptions',
      batches: 'Consolidate materials across drawings, correct values, and create quotation snapshots',
      registry: 'Define material categories, attribute structures, controlled rules, and versions',
      deliveries: 'Audit master-data publishing, Excel exports, and external-system deliveries'
    },
    columns: {
      fileName: 'Drawing', materialNo: 'Material no.', documentMaterialNo: 'Material no.', format: 'Format', status: 'Status', latestRunId: 'Run',
      updatedAt: 'Updated at', attributeCode: 'Attribute', componentPath: 'Component', displayValue: 'Value',
      unit: 'Unit', confidence: 'Confidence', evidence: 'Evidence', type: 'Type', severity: 'Severity',
      message: 'Description', code: 'Category code', name: 'Name', activeVersion: 'Active version',
      ontologySyncedAt: 'Synced at', syncWarnings: 'Sync warnings', candidateCode: 'Candidate code',
      candidateLabel: 'Candidate name', source: 'Source', sampleRawValue: 'Sample value', target: 'Target',
      targetReference: 'Target reference', errorMessage: 'Error', publishedAt: 'Delivered at', runStatus: 'Run status', sourceName: 'Source', actions: 'Actions'
    },
    errors: {
      load: 'Load failed',
      fileOpen: 'File open failed',
      conversationOpen: 'Conversation open failed',
      navigationOpen: 'Workspace navigation failed',
      missingDocument: 'Missing drawing documentId',
      sourceUnavailable: 'Source file URL is unavailable',
      openSource: 'Open source failed',
      action: 'Action failed',
      upload: 'Upload failed',
      uploadBatchRequired: 'Choose or create a batch first',
      registryAction: 'Material profile action failed',
      remoteRequest: 'Remote request failed'
    },
    tabs: {
      documents: 'Drawing Processing',
      drawing_library: 'Drawing library',
      review: 'Review center',
      batches: 'Material library',
      registry: 'Material Profiles',
      deliveries: 'Delivery History'
    },
    reviewModes: {
      characteristics: 'Characteristics',
      issues: 'Issues'
    }
  }
})

let instanceId: string | null = null
let currentLocale: Locale = 'en-US'
let sequence = 0
const pending = new Map<string, PendingRequest>()
let setRuntimeContext: ((context: RuntimeContext) => void) | undefined
let handleHostEvent: ((event: JsonValue) => void) | undefined

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readHostMessage(value: unknown): HostMessage | undefined {
  if (!isObject(value)) return undefined
  if (value['channel'] !== CHANNEL || value['protocolVersion'] !== VERSION || typeof value['type'] !== 'string')
    return undefined
  return {
    ...value,
    channel: CHANNEL,
    protocolVersion: VERSION,
    type: value['type']
  }
}

function post(type: string, body: BridgeObject = {}, transfer: Transferable[] = []): void {
  if (!instanceId && type !== 'ready') return
  parent.postMessage({ channel: CHANNEL, protocolVersion: VERSION, instanceId, type, ...body }, '*', transfer)
}

function request(type: string, body: BridgeObject = {}, transfer: Transferable[] = []): Promise<HostResponse> {
  const requestId = String(++sequence)
  return new Promise((resolve, reject) => {
    pending.set(requestId, { resolve, reject })
    post(type, { requestId, ...body }, transfer)
  })
}

function requestFileAccess(
  fileKey: string,
  targetId: string | undefined,
  purpose: 'preview' | 'download'
): Promise<HostResponse> {
  return request('requestFileAccess', { fileKey, targetId, purpose })
}

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  const message = readHostMessage(event.data)
  if (!message) return
  if (message.type === 'init') {
    instanceId = typeof message.instanceId === 'string' ? message.instanceId : null
    const locale = normalizeDrawingMaterialLocale(message.locale)
    currentLocale = locale
    applyHostTheme(message.theme, locale)
    const hostDebug = isObject(message.debug) && message.debug['enabled'] === true
    setRuntimeContext?.({
      ready: true,
      locale,
      initialQuery: isObject(message.initialQuery) ? message.initialQuery : {},
      payload: isObject(message.payload) ? message.payload : undefined,
      debugEnabled: hostDebug
    })
    post('resize', { height: Math.max(document.body.scrollHeight, 640), viewportBound: true })
    return
  }
  if (message.instanceId !== instanceId) return
  if (message.type === 'hostEvent') {
    handleHostEvent?.(message.event ?? null)
    return
  }
  if (message.requestId && pending.has(message.requestId)) {
    const item = pending.get(message.requestId)
    pending.delete(message.requestId)
    if (!item) return
    if (message.type === 'error') item.reject(new Error(message.message ?? getRemoteMessages(I18N, currentLocale).errors.remoteRequest))
    else item.resolve(message)
  }
})

function applyHostTheme(theme: HostTheme | undefined, locale: Locale): void {
  const mode = typeof theme === 'string' ? theme : isObject(theme) ? theme['mode'] : undefined
  const dark = mode === 'dark'
  document.documentElement.lang = locale
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  applyRemoteUiTheme(theme)
  applyHostThemeTokenFallback(theme)
  installDrawingMaterialThemeBridge()
  installShadcnThemeVars({ density: 'compact' })
}

function applyRemoteUiTheme(theme: HostTheme | undefined): void {
  const remoteUi = Reflect.get(window, 'XpertRemoteUI')
  if (!remoteUi || typeof remoteUi !== 'object') return
  const applyTheme = Reflect.get(remoteUi, 'applyTheme')
  if (typeof applyTheme === 'function') Reflect.apply(applyTheme, remoteUi, [theme])
}

/**
 * The SDK bootstrap normally maps host theme tokens to --xui-* variables. Keep
 * the same narrow mapping here so the view still honors the host contract when
 * it is rendered by an older/custom iframe shell without XpertRemoteUI.
 */
function applyHostThemeTokenFallback(theme: HostTheme | undefined): void {
  if (!isObject(theme) || !isObject(theme['tokens'])) return
  const tokens = theme['tokens']
  Object.entries(HOST_THEME_TOKEN_MAP).forEach(([token, cssVariable]) => {
    const value = tokens[token]
    if (typeof value === 'string' && value.trim()) {
      document.documentElement.style.setProperty(cssVariable, value.trim())
    }
  })
}

/**
 * Shadcn consumes its standard variables through installShadcnThemeVars().
 * This bridge derives the additional semantic tokens used by this business
 * view from host-owned --xui-* variables. Inline variables written by the host
 * keep higher priority, so future host warning/info/accent tokens override the
 * derivations automatically.
 */
function installDrawingMaterialThemeBridge(): void {
  let style = document.getElementById(DRAWING_MATERIAL_THEME_BRIDGE_STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = DRAWING_MATERIAL_THEME_BRIDGE_STYLE_ID
    document.head.appendChild(style)
  }
  style.textContent = `
    :root {
      --xui-color-popover: var(--xui-color-card);
      --xui-color-popover-foreground: var(--xui-color-card-foreground);
      --xui-color-secondary: var(--xui-color-muted);
      --xui-color-secondary-foreground: var(--xui-color-foreground);
      --xui-color-accent: var(--xui-color-primary);
      --xui-color-accent-foreground: var(--xui-color-primary-foreground);
      --xui-color-ring: var(--xui-color-primary);
      --xui-color-success-background: color-mix(in srgb, var(--xui-color-success) 10%, var(--xui-color-background));
      --xui-color-warning: color-mix(in srgb, var(--xui-color-destructive) 58%, var(--xui-color-primary));
      --xui-color-warning-background: color-mix(in srgb, var(--xui-color-warning) 10%, var(--xui-color-background));
      --xui-color-info: var(--xui-color-primary);
      --xui-color-info-background: color-mix(in srgb, var(--xui-color-info) 10%, var(--xui-color-background));
    }
    html, body, #root {
      width: 100%;
      height: 100%;
      min-height: 100%;
      overflow: hidden;
    }
  `
}

function debug(enabled: boolean, event: string, data: JsonObject = {}): void {
  if (!enabled) return
  const safe: JsonObject = {}
  Object.entries(data).forEach(([key, value]) => {
    if (!/(token|tenant|organization|api|evidence|raw)/i.test(key))
      safe[key] = Array.isArray(value) ? `array(${value.length})` : value
  })
  console.debug(`[drawing-material] ${event}`, safe)
}

async function executeAction(actionKey: string, input: JsonObject, targetId?: string): Promise<HostResponse> {
  return request('executeAction', { actionKey, input, targetId })
}

async function executeFileAction(actionKey: string, file: File, input: JsonObject): Promise<HostResponse> {
  const buffer = await file.arrayBuffer()
  return request(
    'executeFileAction',
    {
      actionKey,
      input,
      file: { name: file.name, type: file.type, size: file.size, lastModified: file.lastModified, buffer }
    },
    [buffer]
  )
}

async function requestProcessingData(query: ProcessingObject): Promise<ProcessingObject> {
  const parameters: JsonObject = {}
  Object.entries(query).forEach(([key, value]) => {
    if (key === 'page' || key === 'pageSize' || key === 'search' || value === undefined) return
    parameters[key] = value
  })
  return request('requestData', {
    query: {
      page: typeof query['page'] === 'number' ? query['page'] : 1,
      pageSize: typeof query['pageSize'] === 'number' ? query['pageSize'] : 25,
      search: typeof query['search'] === 'string' ? query['search'] : undefined,
      parameters
    }
  })
}

async function requestRegistryData(query: RegistryQuery): Promise<RegistryData> {
  const response = await request('requestData', {
    query: {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      parameters: {
        table: 'registry',
        registryResource: query.resource,
        categoryCode: query.categoryCode,
        version: query.version,
        compareVersion: query.compareVersion,
        target: query.target,
        status: query.status
      }
    }
  })
  return extractRegistryData(response)
}

async function requestBatchData(query: BatchObject): Promise<BatchObject> {
  const rawPage = query['page']
  const rawPageSize = query['pageSize']
  const rawSearch = query['search']
  const page = typeof rawPage === 'number' && Number.isFinite(rawPage) ? rawPage : 1
  const pageSize = typeof rawPageSize === 'number' && Number.isFinite(rawPageSize) ? rawPageSize : 100
  const search = typeof rawSearch === 'string' && rawSearch.trim() ? rawSearch : undefined
  const parameters: JsonObject = {}
  Object.entries(query).forEach(([key, value]) => {
    if (key === 'page' || key === 'pageSize' || key === 'search' || value === undefined) return
    parameters[key] = value
  })
  return request('requestData', {
    query: {
      page,
      pageSize,
      search,
      parameters
    }
  })
}

async function requestLibraryData(query: JsonObject): Promise<JsonObject> {
  const parameters: JsonObject = {}
  Object.entries(query).forEach(([key, value]) => {
    if (key === 'page' || key === 'pageSize' || key === 'search' || value === undefined) return
    parameters[key] = value
  })
  return request('requestData', {
    query: {
      page: typeof query['page'] === 'number' ? query['page'] : 1,
      pageSize: typeof query['pageSize'] === 'number' ? query['pageSize'] : 25,
      search: typeof query['search'] === 'string' ? query['search'] : undefined,
      parameters
    }
  })
}

function extractTable(response: HostResponse): TableResult {
  const root = isObject(response.data) ? response.data : isObject(response.payload) ? response.payload : response
  const meta = isObject(root['meta']) ? root['meta'] : root
  const table = isObject(meta['table']) ? meta['table'] : meta
  const items = Array.isArray(table['items']) ? table['items'].filter(isObject) : []
  return {
    items,
    total: typeof table['total'] === 'number' ? table['total'] : items.length,
    page: typeof table['page'] === 'number' ? table['page'] : 1,
    pageSize: typeof table['pageSize'] === 'number' ? table['pageSize'] : 25
  }
}

function readUploadBatchList(response: JsonObject): UploadBatchRecord[] {
  return readJsonTableItems(response).flatMap((item) => {
    const id = readString(item['id'])
    if (!id) return []
    return [{
      id,
      name: readString(item['name']) ?? id,
      status: readString(item['status']) ?? 'draft',
      revision: readNumber(item['revision']) ?? 1,
      documentCount: readNumber(item['documentCount']) ?? 0,
      sealedAt: readString(item['sealedAt'])
    }]
  })
}

function readJsonTableItems(response: JsonObject): JsonObject[] {
  const root = readJsonRoot(response)
  const meta = isObject(root['meta']) ? root['meta'] : root
  const table = isObject(meta['table']) ? meta['table'] : meta
  return Array.isArray(table['items']) ? table['items'].filter(isObject) : []
}

function readJsonRoot(response: JsonObject): JsonObject {
  return isObject(response['data']) ? response['data'] : isObject(response['payload']) ? response['payload'] : response
}

function readActionString(response: JsonObject, key: string): string | undefined {
  const root = readJsonRoot(response)
  const nested = isObject(root['data']) ? root['data'] : root
  return readString(nested[key])
}

function readNumber(value: JsonValue | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function canUploadToBatch(batch: UploadBatchRecord): boolean {
  return !batch.sealedAt && batch.status !== 'sealed'
}

function extractRegistryData(response: HostResponse): RegistryData {
  const table = extractTable(response)
  const root = isObject(response.data) ? response.data : isObject(response.payload) ? response.payload : response
  const meta = isObject(root['meta']) ? root['meta'] : root
  const registry = isObject(meta['registry']) ? meta['registry'] : {}
  return {
    ...table,
    items: table.items.map((item): RegistryObject => ({ ...item })),
    registry: { ...registry }
  }
}

function extractActionResult(response: HostResponse): JsonObject {
  if (isObject(response.result)) return response.result
  if (isObject(response.data)) return response.data
  if (isObject(response.payload)) return response.payload
  return response
}

function extractActionData(response: HostResponse): JsonObject | undefined {
  const result = extractActionResult(response)
  const data = result['data']
  return isObject(data) ? data : undefined
}

function unwrapActionResult(response: HostResponse): JsonObject {
  const root = extractActionResult(response)
  return isObject(root['data']) && typeof root['success'] !== 'boolean' ? root['data'] : root
}

function assertActionSucceeded(response: HostResponse, locale: Locale): void {
  const result = unwrapActionResult(response)
  if (result['success'] !== false) return
  const message = result['message']
  const errorData = isObject(result['data']) ? result['data'] : undefined
  if (typeof message === 'string') throw new HostActionError(message, errorData)
  const messages = getRemoteMessages(I18N, locale)
  if (isObject(message)) throw new HostActionError(pickLocalizedText(message, locale, messages.errors.registryAction), errorData)
  throw new HostActionError(messages.errors.registryAction, errorData)
}

type StudioIconName =
  | 'document'
  | 'review'
  | 'registry'
  | 'delivery'
  | 'matrix'
  | 'library'
  | 'upload'
  | 'refresh'
  | 'search'
  | 'activity'
  | 'play'
  | 'message'
  | 'download'
  | 'reject'
  | 'collapse'
  | 'expand'

function StudioIcon({ name, className }: { name: StudioIconName; className?: string }): React.ReactElement {
  const icons: Record<StudioIconName, IconSvgElement> = {
    document: FileTextIcon,
    review: CheckmarkSquare02Icon,
    registry: DatabaseIcon,
    delivery: SendIcon,
    matrix: TablePropertiesIcon,
    library: BoxesIcon,
    upload: Upload01Icon,
    refresh: RefreshCwIcon,
    search: Search01Icon,
    activity: Activity01Icon,
    play: PlayIcon,
    message: MessageSquareTextIcon,
    download: Download01Icon,
    reject: Cancel01Icon,
    collapse: PanelLeftCloseIcon,
    expand: PanelLeftOpenIcon
  }
  const icon = icons[name]
  return <Icon icon={icon} aria-hidden="true" strokeWidth={1.8} className={cn('size-4 shrink-0', className)} />
}

const STUDIO_ICONS: Record<TableKey, StudioIconName> = {
  documents: 'document',
  drawing_library: 'library',
  review: 'review',
  batches: 'matrix',
  registry: 'registry',
  deliveries: 'delivery'
}

const drawingMaterialPreferences = createSandboxMemoryStorage()

function readStoredSidebarCollapsed(): boolean {
  return drawingMaterialPreferences.getItem<string>(DRAWING_MATERIAL_SIDEBAR_STORAGE_KEY) === '1'
}

function storeSidebarCollapsed(collapsed: boolean): void {
  drawingMaterialPreferences.setItem(DRAWING_MATERIAL_SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0')
}

function App(): React.ReactElement {
  const [runtime, setRuntime] = React.useState<RuntimeContext>({
    ready: false,
    locale: 'en-US',
    initialQuery: {},
    debugEnabled: false
  })
  const [tab, setTab] = React.useState<TableKey>('documents')
  const [reviewMode, setReviewMode] = React.useState<ReviewMode>('characteristics')
  const [table, setTable] = React.useState<TableResult>({ items: [], total: 0, page: 1, pageSize: 25 })
  const [search, setSearch] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')
  const [selected, setSelected] = React.useState<string[]>([])
  const [focusedItem, setFocusedItem] = React.useState<JsonObject>()
  const [reviewScope, setReviewScope] = React.useState<{
    documentId?: string
    runId?: string
    fileName?: string
    materialNo?: string
    runStatus?: string
  }>({})
  const [registryRefreshToken, setRegistryRefreshToken] = React.useState(0)
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(readStoredSidebarCollapsed)
  const [hasDeliveries, setHasDeliveries] = React.useState(false)
  const [focusedBatchId, setFocusedBatchId] = React.useState<string | undefined>()
  const [processingFocus, setProcessingFocus] = React.useState<DrawingProcessingFocusTarget | undefined>()
  const [uploadDialogOpen, setUploadDialogOpen] = React.useState(false)
  const [uploadBatches, setUploadBatches] = React.useState<UploadBatchRecord[]>([])
  const [uploadBatchId, setUploadBatchId] = React.useState('')
  const [uploadBatchName, setUploadBatchName] = React.useState('')
  const [uploadBatchLoading, setUploadBatchLoading] = React.useState(false)
  const fileRef = React.useRef<HTMLInputElement>(null)
  const stateRef = React.useRef({ tab, reviewMode, search, page: table.page, reviewScope })
  const messages = getRemoteMessages(I18N, runtime.locale)
  const dataTable = tableFor(tab, reviewMode)
  const visibleCharacteristicIds = React.useMemo(
    () =>
      dataTable === 'characteristics'
        ? table.items.map((item, index) => readString(item['id']) ?? String(index))
        : [],
    [dataTable, table.items]
  )
  const selectedVisibleCount = visibleCharacteristicIds.filter((id) => selected.includes(id)).length
  const allVisibleSelected =
    visibleCharacteristicIds.length > 0 && selectedVisibleCount === visibleCharacteristicIds.length
  const someVisibleSelected = selectedVisibleCount > 0 && !allVisibleSelected
  const visibleTableKeys = React.useMemo(
    () => TABLE_KEYS.filter((key) => key !== 'deliveries' || hasDeliveries),
    [hasDeliveries]
  )

  const load = React.useCallback(
    async (nextPage = 1, nextTab = tab, nextSearch = search) => {
      if (!runtime.ready) return
      const currentTable = tableFor(nextTab, reviewMode)
      setLoading(true)
      setError('')
      debug(runtime.debugEnabled, 'request_started', { table: currentTable, page: nextPage })
      try {
        const response = await request('requestData', {
          query: {
            page: nextPage,
            pageSize: 25,
            search: nextSearch,
            parameters: {
              table: currentTable,
              documentId: nextTab === 'review' ? reviewScope.documentId : undefined,
              runId: nextTab === 'review' ? reviewScope.runId : undefined
            }
          }
        })
        const next = extractTable(response)
        setTable(next)
        setSelected([])
        setFocusedItem(next.items[0])
        debug(runtime.debugEnabled, 'state_applied', { table: currentTable, itemCount: next.items.length })
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : messages.errors.load)
      } finally {
        setLoading(false)
      }
    },
    [messages.errors.load, reviewMode, reviewScope.documentId, reviewScope.runId, runtime.debugEnabled, runtime.ready, search, tab]
  )

  const probeDeliveryHistory = React.useCallback(async () => {
    if (!runtime.ready) return
    try {
      const response = await request('requestData', {
        query: { page: 1, pageSize: 1, parameters: { table: 'deliveries' } }
      })
      setHasDeliveries(extractTable(response).total > 0)
    } catch (reason) {
      debug(runtime.debugEnabled, 'delivery_history_probe_failed', {
        message: reason instanceof Error ? reason.message : String(reason)
      })
    }
  }, [runtime.debugEnabled, runtime.ready])

  React.useEffect(() => {
    setRuntimeContext = (next) => setRuntime(next)
    handleHostEvent = (event) => {
      debug(runtime.debugEnabled, 'host_event_received', { hasEvent: event !== null })
      setRegistryRefreshToken((value) => value + 1)
      if (!isDedicatedWorkbenchTab(stateRef.current.tab)) {
        void load(1, stateRef.current.tab, stateRef.current.search)
      }
    }
    post('ready')
    return () => {
      setRuntimeContext = undefined
      handleHostEvent = undefined
    }
  }, [load, runtime.debugEnabled])

  React.useEffect(() => {
    stateRef.current = { tab, reviewMode, search, page: table.page, reviewScope }
  }, [tab, reviewMode, search, table.page, reviewScope])

  React.useEffect(() => {
    if (runtime.ready && !isDedicatedWorkbenchTab(tab)) void load(1, tab, search)
  }, [runtime.ready, tab, reviewMode, reviewScope.documentId, reviewScope.runId])
  React.useEffect(() => {
    void probeDeliveryHistory()
  }, [probeDeliveryHistory, registryRefreshToken])
  React.useEffect(() => {
    if (tab === 'deliveries' && !hasDeliveries) setTab('documents')
  }, [hasDeliveries, tab])
  React.useEffect(() => {
    post('resize', { height: Math.max(document.body.scrollHeight, 640), viewportBound: true })
  }, [table, error])

  const openFileWithHost = React.useCallback(async (file: WorkbenchOpenFile, evidence?: WorkbenchOpenFileEvidence) => {
    const commandResponse = await request(XPERT_REMOTE_COMPONENT_INVOKE_CLIENT_COMMAND_MESSAGE_TYPE, {
      commandKey: 'workbench.file.open',
      payload: openableFileToPayload(file, evidence)
    })
    const commandResult = extractActionResult(commandResponse)
    if (commandResult['success'] === false) {
      const message = commandResult['message']
      throw new Error(typeof message === 'string' ? message : messages.errors.fileOpen)
    }
  }, [messages.errors.fileOpen])

  const accessWorkspaceFile = React.useCallback(async (
    file: WorkspaceFileDescriptor,
    purpose: 'preview' | 'download'
  ): Promise<WorkbenchOpenFile> => {
    const grant = extractActionResult(await requestFileAccess(file.fileKey, file.targetId, purpose))
    const url = readString(grant['url'])
    if (!url) throw new Error(messages.errors.sourceUnavailable)
    return {
      id: file.id ?? file.fileKey,
      name: readString(grant['fileName']) ?? file.name,
      mimeType: readString(grant['mimeType']) ?? file.mimeType,
      size: typeof grant['size'] === 'number' ? grant['size'] : file.size,
      url,
      previewUrl: url
    }
  }, [messages.errors.sourceUnavailable])

  const downloadExportFile = React.useCallback(async (file: WorkspaceFileDescriptor) => {
    const accessible = await accessWorkspaceFile(file, 'download')
    await downloadFileDirectly({ name: accessible.name, url: accessible.url })
  }, [accessWorkspaceFile])

  const openAssistantConversation = React.useCallback(async (item: JsonObject) => {
    const conversationId = readString(item['conversationId'])
    if (!conversationId) return
    const commandResponse = await request(XPERT_REMOTE_COMPONENT_INVOKE_CLIENT_COMMAND_MESSAGE_TYPE, {
      commandKey: WORKBENCH_NAVIGATION_OPEN_COMMAND,
      payload: createAssistantConversationNavigationPayload({
        conversationId,
        threadId: readString(item['threadId']),
        executionId: readString(item['executionId'])
      })
    })
    const commandResult = extractActionResult(commandResponse)
    if (commandResult['success'] === false) {
      const message = commandResult['message']
      throw new Error(typeof message === 'string' ? message : messages.errors.conversationOpen)
    }
  }, [messages.errors.conversationOpen])

  const openKnowledgebaseDocuments = React.useCallback(async (knowledgebaseId: string) => {
    const commandResponse = await request(XPERT_REMOTE_COMPONENT_INVOKE_CLIENT_COMMAND_MESSAGE_TYPE, {
      commandKey: WORKBENCH_NAVIGATION_OPEN_COMMAND,
      payload: createKnowledgebaseDocumentsNavigationPayload(knowledgebaseId)
    })
    const commandResult = extractActionResult(commandResponse)
    if (commandResult['success'] === false) {
      const message = commandResult['message']
      throw new Error(typeof message === 'string' ? message : messages.errors.navigationOpen)
    }
  }, [messages.errors.navigationOpen])

  const openSourcePreview = React.useCallback(
    async (input: { documentId?: string; runId?: string; fileName?: string; evidence?: WorkbenchOpenFileEvidence }) => {
      if (!input.documentId) {
        setError(messages.errors.missingDocument)
        return
      }
      setLoading(true)
      setError('')
      try {
        const response = await executeAction('resolve_drawing_source_file', { documentId: input.documentId })
        assertActionSucceeded(response, runtime.locale)
        const actionData = extractActionData(response)
        const file = readWorkspaceFileDescriptor(isObject(actionData?.['file']) ? actionData?.['file'] : actionData)
        if (!file) {
          throw new Error(messages.errors.sourceUnavailable)
        }
        await openFileWithHost(await accessWorkspaceFile(file, 'preview'), input.evidence)
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : messages.errors.openSource)
      } finally {
        setLoading(false)
      }
    },
    [accessWorkspaceFile, messages.errors.missingDocument, messages.errors.openSource, messages.errors.sourceUnavailable, openFileWithHost, runtime.locale]
  )

  const executeProcessingWorkbenchAction = React.useCallback(
    async (actionKey: string, input: ProcessingObject, targetId?: string): Promise<ProcessingObject> => {
      const response = await executeAction(actionKey, input, targetId)
      assertActionSucceeded(response, runtime.locale)
      if (actionKey === 'export_drawing_characteristics_excel') {
        const file = readWorkspaceFileDescriptor(extractActionData(response)?.['file'])
        if (file) await downloadExportFile(file)
      }
      return response
    },
    [downloadExportFile, runtime.locale]
  )

  const openProcessingSource = React.useCallback(
    (source: { documentId?: string; runId?: string; fileName?: string; evidence?: ProcessingObject }) => {
      void openSourcePreview({
        documentId: source.documentId,
        runId: source.runId,
        fileName: source.fileName,
        evidence: source.evidence ? readEvidencePreview(source.evidence) : undefined
      })
    },
    [openSourcePreview]
  )

  const handleDeliveryChanged = React.useCallback(() => {
    setRegistryRefreshToken((value) => value + 1)
  }, [])

  const handleProcessingFocusTarget = React.useCallback(() => {
    setProcessingFocus(undefined)
  }, [])

  const executeRegistryWorkbenchAction = React.useCallback(
    async (actionKey: string, input: RegistryObject, targetId?: string): Promise<RegistryObject> => {
      setError('')
      const response = await executeAction(actionKey, input, targetId)
      assertActionSucceeded(response, runtime.locale)
      notifySuccessfulAction(unwrapActionResult(response), runtime.locale, (message) => {
        post('notify', { level: 'success', message })
      })
      if (actionKey === 'download_drawing_registry_excel_template') {
        const file = readWorkspaceFileDescriptor(extractActionData(response)?.['file'])
        if (file) await downloadExportFile(file)
      }
      return extractActionData(response) ?? {}
    },
    [downloadExportFile, runtime.locale]
  )

  const executeRegistryWorkbenchFileAction = React.useCallback(
    async (file: File): Promise<RegistryObject> => {
      const response = await executeFileAction('preview_drawing_registry_excel_import', file, {})
      assertActionSucceeded(response, runtime.locale)
      return extractActionData(response) ?? {}
    },
    [runtime.locale]
  )

  const downloadRegistryExcelTemplate = React.useCallback(async () => {
    await executeRegistryWorkbenchAction(
      'download_drawing_registry_excel_template',
      { locale: runtime.locale }
    )
  }, [executeRegistryWorkbenchAction, runtime.locale])

  const executeBatchWorkbenchAction = React.useCallback(
    async (actionKey: string, input: BatchObject): Promise<BatchObject> => {
      const response = await executeAction(actionKey, input)
      assertActionSucceeded(response, runtime.locale)
      if (actionKey === 'export_drawing_batch_matrix_excel') {
        const file = readWorkspaceFileDescriptor(extractActionData(response)?.['file'])
        if (file) await downloadExportFile(file)
      }
      return response
    },
    [downloadExportFile, runtime.locale]
  )

  const executeBatchWorkbenchFileAction = React.useCallback(
    async (file: File, input: BatchObject): Promise<BatchObject> => {
      const response = await executeFileAction('upload_drawing_file', file, input)
      assertActionSucceeded(response, runtime.locale)
      return response
    },
    [runtime.locale]
  )

  const openBatchSource = React.useCallback(
    (source: { documentId: string; runId?: string; fileName?: string; evidence?: BatchObject }) => {
      void openSourcePreview({
        documentId: source.documentId,
        runId: source.runId,
        fileName: source.fileName,
        evidence: source.evidence ? readEvidencePreview(source.evidence) : undefined
      })
    },
    [openSourcePreview]
  )

  const openBatchProcessing = React.useCallback((target: DrawingProcessingFocusTarget) => {
    setError('')
    setProcessingFocus(target)
    setTab('documents')
  }, [])

  const handleBatchFocusTarget = React.useCallback(() => {
    setFocusedBatchId(undefined)
  }, [])

  const executeLibraryWorkbenchAction = React.useCallback(
    async (actionKey: string, input: JsonObject): Promise<JsonObject> => {
      const response = await executeAction(actionKey, input)
      assertActionSucceeded(response, runtime.locale)
      return response
    },
    [runtime.locale]
  )

  const executeLibraryWorkbenchFileAction = React.useCallback(
    async (file: File, input: JsonObject): Promise<JsonObject> => {
      const response = await executeFileAction('upload_drawing_similarity_query', file, input)
      assertActionSucceeded(response, runtime.locale)
      return response
    },
    [runtime.locale]
  )

  const openLibrarySource = React.useCallback(
    (source: { documentId: string; runId?: string; fileName?: string }) => {
      void openSourcePreview({ documentId: source.documentId, runId: source.runId, fileName: source.fileName })
    },
    [openSourcePreview]
  )

  const runAction = React.useCallback(
    async (actionKey: string, input: JsonObject, targetId?: string) => {
      setLoading(true)
      setError('')
      try {
        const response = await executeAction(actionKey, input, targetId)
        assertActionSucceeded(response, runtime.locale)
        if (actionKey === 'export_drawing_characteristics_excel' || actionKey === 'export_drawing_batch_matrix_excel') {
          const file = readWorkspaceFileDescriptor(extractActionData(response)?.['file'])
          if (file) await downloadExportFile(file)
        }
        const result = extractActionResult(response)
        if (result['refresh'] !== false) await load(1)
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : messages.errors.action)
      } finally {
        setLoading(false)
      }
    },
    [downloadExportFile, load, messages.errors.action, runtime.locale]
  )

  const loadUploadBatches = React.useCallback(async (preferredBatchId?: string) => {
    if (!runtime.ready) return
    setUploadBatchLoading(true)
    setError('')
    try {
      const response = await requestProcessingData({ table: 'batches', page: 1, pageSize: 100 })
      const next = readUploadBatchList(response)
      setUploadBatches(next)
      setUploadBatchId((current) => {
        if (preferredBatchId && next.some((batch) => batch.id === preferredBatchId && canUploadToBatch(batch)))
          return preferredBatchId
        if (current && next.some((batch) => batch.id === current && canUploadToBatch(batch))) return current
        return next.find(canUploadToBatch)?.id ?? ''
      })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : messages.errors.load)
    } finally {
      setUploadBatchLoading(false)
    }
  }, [messages.errors.load, runtime.ready])

  const openUploadDialog = React.useCallback(() => {
    setUploadDialogOpen(true)
    void loadUploadBatches()
  }, [loadUploadBatches])

  const createUploadBatch = React.useCallback(async () => {
    setUploadBatchLoading(true)
    setError('')
    try {
      const response = await executeAction('create_drawing_batch', { batchName: uploadBatchName.trim() || undefined })
      assertActionSucceeded(response, runtime.locale)
      const batchId = readActionString(response, 'batchId')
      setUploadBatchName('')
      await loadUploadBatches(batchId)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : messages.errors.action)
    } finally {
      setUploadBatchLoading(false)
    }
  }, [loadUploadBatches, messages.errors.action, runtime.locale, uploadBatchName])

  const upload = React.useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.currentTarget.files ?? [])
      if (!files.length) return
      const batch = uploadBatches.find((item) => item.id === uploadBatchId)
      if (!batch || !canUploadToBatch(batch)) {
        setError(messages.errors.uploadBatchRequired)
        event.currentTarget.value = ''
        return
      }
      setLoading(true)
      setUploadBatchLoading(true)
      setError('')
      try {
        for (const file of files) {
          const response = await executeFileAction('upload_drawing_file', file, { batchId: batch.id })
          assertActionSucceeded(response, runtime.locale)
        }
        setUploadDialogOpen(false)
        setRegistryRefreshToken((value) => value + 1)
        if (!isDedicatedWorkbenchTab(tab)) await load(table.page)
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : messages.errors.upload)
      } finally {
        setLoading(false)
        setUploadBatchLoading(false)
        event.currentTarget.value = ''
      }
    },
    [load, messages.errors.upload, messages.errors.uploadBatchRequired, runtime.locale, table.page, tab, uploadBatchId, uploadBatches]
  )

  const pageCount = Math.max(1, Math.ceil(table.total / table.pageSize))
  const focusedId = focusedItem ? readString(focusedItem['id']) : undefined
  return (
    <main className="flex h-dvh min-h-0 flex-col overflow-hidden bg-muted/20 text-foreground">
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/95 px-3 backdrop-blur sm:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <StudioIcon name="activity" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-sm font-semibold tracking-tight">{messages.brandTitle}</h1>
              <Badge variant="outline" className="xui-status-success hidden text-[10px] sm:inline-flex">
                {runtime.ready ? messages.connected : messages.connecting}
              </Badge>
            </div>
            <p className="truncate text-[11px] text-muted-foreground">{messages.subtitle}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <TooltipProvider delayDuration={250}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    aria-label={messages.refresh}
                    variant="outline"
                    size="sm"
                    disabled={loading}
                    onClick={() => isDedicatedWorkbenchTab(tab)
                      ? setRegistryRefreshToken((value) => value + 1)
                      : void load(table.page)}
                  >
                    <StudioIcon name="refresh" />
                    <span className="hidden sm:inline">{messages.refresh}</span>
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>{messages.refresh}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex shrink-0">
                  <Button size="sm" disabled={loading || !runtime.ready} onClick={openUploadDialog}>
                    <StudioIcon name="upload" />
                    {messages.upload}
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>{messages.uploadWithBatch}</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </header>

      <Dialog
        open={uploadDialogOpen}
        onOpenChange={setUploadDialogOpen}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{messages.uploadDialogTitle}</DialogTitle>
            <DialogDescription>{messages.uploadDialogDescription}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-1">
            <div className="grid gap-2">
              <span className="text-xs font-medium text-muted-foreground">{messages.uploadBatch}</span>
              <Select value={uploadBatchId} onValueChange={setUploadBatchId} disabled={uploadBatchLoading || !uploadBatches.some(canUploadToBatch)}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder={messages.uploadBatchPlaceholder} />
                </SelectTrigger>
                <SelectContent>
                  {uploadBatches.map((batch) => (
                    <SelectItem key={batch.id} value={batch.id} disabled={!canUploadToBatch(batch)}>
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate">{batch.name}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          R{batch.revision} · {batch.documentCount} {messages.batchDocuments}
                        </span>
                        {!canUploadToBatch(batch) && <span className="shrink-0 text-xs text-muted-foreground">· {messages.sealedBatch}</span>}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!uploadBatches.some(canUploadToBatch) && (
                <p className="text-xs text-muted-foreground">{messages.noUploadBatches}</p>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
              <Input
                value={uploadBatchName}
                placeholder={messages.uploadBatchName}
                disabled={uploadBatchLoading}
                onChange={(event) => setUploadBatchName(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void createUploadBatch()
                }}
              />
              <Button type="button" variant="secondary" disabled={uploadBatchLoading} onClick={() => void createUploadBatch()}>
                {messages.createBatch}
              </Button>
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              disabled={loading || uploadBatchLoading || !uploadBatchId}
              onClick={() => fileRef.current?.click()}
            >
              <StudioIcon name="upload" />
              {messages.chooseFilesUpload}
            </Button>
            <input ref={fileRef} type="file" accept=".pdf,.dxf,.dwg" multiple hidden onChange={upload} />
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div
        className={cn(
          'grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]',
          sidebarCollapsed
            ? 'lg:grid-cols-[56px_minmax(0,1fr)]'
            : 'lg:grid-cols-[216px_minmax(0,1fr)]'
        )}
      >
        <aside className="min-h-0 overflow-hidden border-b border-border bg-card lg:border-r lg:border-b-0">
          <div className={cn('p-2 lg:sticky lg:top-0', sidebarCollapsed ? 'lg:px-2 lg:py-3' : 'lg:p-3')}>
            <TooltipProvider delayDuration={250}>
              <div className={cn('mb-2 hidden items-center lg:flex', sidebarCollapsed ? 'justify-center' : 'justify-between px-2')}>
                {!sidebarCollapsed && <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{messages.workspace}</span>}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex shrink-0">
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={sidebarCollapsed ? messages.expandSidebar : messages.collapseSidebar}
                        aria-expanded={!sidebarCollapsed}
                        onClick={() => {
                          const next = !sidebarCollapsed
                          setSidebarCollapsed(next)
                          storeSidebarCollapsed(next)
                        }}
                      >
                        <StudioIcon name={sidebarCollapsed ? 'expand' : 'collapse'} />
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="right" sideOffset={6}>{sidebarCollapsed ? messages.expandSidebar : messages.collapseSidebar}</TooltipContent>
                </Tooltip>
              </div>
              <nav className="flex gap-1 overflow-x-auto lg:flex-col" aria-label={messages.workspaceNavigation}>
                {visibleTableKeys.map((key) => (
                  <Tooltip key={key}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-current={tab === key ? 'page' : undefined}
                        aria-label={messages.tabs[key]}
                        className={cn(
                          'group flex min-w-fit cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-left text-sm outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring lg:w-full',
                          sidebarCollapsed && 'lg:justify-center lg:px-2',
                          tab === key
                            ? 'bg-primary/10 font-medium text-primary'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                        )}
                        onClick={() => setTab(key)}
                      >
                        <StudioIcon name={STUDIO_ICONS[key]} />
                        <span className={cn(sidebarCollapsed && 'lg:hidden')}>{messages.tabs[key]}</span>
                        {tab === key && !sidebarCollapsed && <span className="ml-auto hidden size-1.5 rounded-full bg-primary lg:block" />}
                      </button>
                    </TooltipTrigger>
                    {sidebarCollapsed && <TooltipContent side="right">{messages.tabs[key]}</TooltipContent>}
                  </Tooltip>
                ))}
              </nav>
            </TooltipProvider>
            {!sidebarCollapsed && (
              <div className="mt-5 hidden rounded-lg border border-border bg-muted/30 p-3 lg:block">
                <div className="flex items-center gap-2 text-xs font-medium">
                  <span className={cn('size-2 rounded-full', loading ? 'animate-pulse bg-[var(--xui-color-warning)]' : 'bg-[var(--xui-color-success)]')} />
                  {loading ? messages.loading : messages.workspaceReady}
                </div>
                <p className="mt-2 text-[11px] leading-4 text-muted-foreground">{messages.workspaceSummary}</p>
              </div>
            )}
          </div>
        </aside>

        <section
          className={cn(
            'flex h-full min-h-0 min-w-0 flex-col overflow-hidden',
            tab === 'documents' || tab === 'batches' ? 'p-2' : 'p-3 sm:p-4'
          )}
          aria-label={messages.tabs[tab]}
        >
          {tab !== 'documents' && tab !== 'batches' && tab !== 'registry' && <div className="mb-3 flex shrink-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-lg font-semibold tracking-tight">{messages.tabs[tab]}</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">{messages.sectionDescriptions[tab]}</p>
            </div>
            {tab !== 'drawing_library' && (
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <span className="rounded-md border border-border bg-card px-2 py-1 tabular-nums">
                  {table.total} {messages.records}
                </span>
                <span className="rounded-md border border-border bg-card px-2 py-1 tabular-nums">
                  {messages.page} {table.page}/{pageCount}
                </span>
              </div>
            )}
          </div>}

          {error && (
            <div
              role="alert"
              className="mb-3 shrink-0 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </div>
          )}

          {tab === 'documents' ? (
            <DrawingProcessingWorkbench
              locale={runtime.locale}
              ready={runtime.ready}
              refreshToken={registryRefreshToken}
              requestData={requestProcessingData}
              executeAction={executeProcessingWorkbenchAction}
              openSource={openProcessingSource}
              openConversation={openAssistantConversation}
              onDeliveryChanged={handleDeliveryChanged}
              focusTarget={processingFocus}
              onFocusTargetHandled={handleProcessingFocusTarget}
              onError={setError}
            />
          ) : tab === 'registry' ? (
            <RegistryWorkbench
              locale={runtime.locale}
              description={messages.sectionDescriptions.registry}
              ready={runtime.ready}
              refreshToken={registryRefreshToken}
              requestData={requestRegistryData}
              executeAction={executeRegistryWorkbenchAction}
              executeFileAction={executeRegistryWorkbenchFileAction}
              downloadExcelTemplate={downloadRegistryExcelTemplate}
              onError={setError}
            />
          ) : tab === 'batches' ? (
            <BatchMatrixWorkbench
              locale={runtime.locale}
              ready={runtime.ready}
              refreshToken={registryRefreshToken}
              requestData={requestBatchData}
              executeAction={executeBatchWorkbenchAction}
              executeFileAction={executeBatchWorkbenchFileAction}
              openSource={openBatchSource}
              openProcessing={openBatchProcessing}
              onDeliveryChanged={handleDeliveryChanged}
              focusBatchId={focusedBatchId}
              onFocusBatchHandled={handleBatchFocusTarget}
              onError={setError}
            />
          ) : tab === 'drawing_library' ? (
            <DrawingLibraryWorkbench
              locale={runtime.locale}
              ready={runtime.ready}
              refreshToken={registryRefreshToken}
              requestData={requestLibraryData}
              executeAction={executeLibraryWorkbenchAction}
              executeFileAction={executeLibraryWorkbenchFileAction}
              openSource={openLibrarySource}
              openKnowledgebase={openKnowledgebaseDocuments}
              onError={setError}
            />
          ) : (
            <div className="flex h-full min-h-0 flex-1 flex-col gap-3 overflow-hidden">
              <Card className="shrink-0 gap-0 py-0 shadow-none">
                <CardContent className="flex flex-wrap items-center gap-2 p-2.5">
                  {tab === 'review' && (
                    <div className="flex items-center gap-1 rounded-md bg-muted p-0.5">
                      {(['characteristics', 'issues'] as ReviewMode[]).map((mode) => (
                        <Button
                          key={mode}
                          variant={reviewMode === mode ? 'secondary' : 'ghost'}
                          size="xs"
                          onClick={() => setReviewMode(mode)}
                        >
                          {messages.reviewModes[mode]}
                        </Button>
                      ))}
                    </div>
                  )}
                  <div className="relative min-w-[220px] flex-1">
                    <StudioIcon
                      name="search"
                      className="absolute top-1/2 left-2.5 z-10 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      className="pl-8"
                      value={search}
                      placeholder={`${messages.search} ${messages.tabs[tab]}`}
                      onChange={(event) => setSearch(event.target.value)}
                      onKeyDown={(event) => event.key === 'Enter' && void load(1)}
                    />
                  </div>
                  {tab === 'review' && reviewMode === 'characteristics' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!selected.length}
                      onClick={() =>
                        void runAction('bulk_confirm_drawing_characteristics', {
                          characteristicIds: selected
                        })
                      }
                    >
                      {messages.confirm} · {selected.length}
                    </Button>
                  )}
                  {tab === 'review' && reviewScope.documentId && (
                    <Button variant="ghost" size="sm" onClick={() => setReviewScope({})}>
                      {messages.allTasks}
                    </Button>
                  )}
                </CardContent>
              </Card>

              {tab === 'review' && reviewScope.documentId && (
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <div className="text-[10px] font-medium uppercase tracking-wider text-primary">
                      {messages.reviewScope}
                    </div>
                    <div className="truncate">{reviewScope.fileName ?? reviewScope.documentId}</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                      <span>{messages.columns['materialNo']}: {reviewScope.materialNo ?? '—'}</span>
                      <span>{messages.columns['runStatus']}: {reviewScope.runStatus ? messages.statuses[reviewScope.runStatus] ?? reviewScope.runStatus : '—'}</span>
                      <span className="font-mono">{reviewScope.runId ?? '—'}</span>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() =>
                      void openSourcePreview({
                        documentId: reviewScope.documentId,
                        runId: reviewScope.runId,
                        fileName: reviewScope.fileName
                      })
                    }
                  >
                    {messages.open}
                  </Button>
                </div>
              )}

              <Card className="relative min-h-0 flex-1 gap-0 overflow-hidden py-0 shadow-none">
                {loading && (
                  <div className="absolute inset-0 z-20 grid place-items-center bg-background/75 backdrop-blur-[1px]">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <span className="size-2 animate-pulse rounded-full bg-primary" />
                      {messages.loading}
                    </div>
                  </div>
                )}
                {!loading && table.items.length === 0 ? (
                  <div className="grid min-h-0 flex-1 place-items-center px-6 text-center">
                    <div>
                      <div className="mx-auto grid size-11 place-items-center rounded-xl border border-border bg-muted text-muted-foreground">
                        <StudioIcon name={STUDIO_ICONS[tab]} className="size-5" />
                      </div>
                      <div className="mt-3 text-sm font-medium">{messages.empty}</div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {messages.emptyHint}
                      </p>
                    </div>
                  </div>
                ) : (
                  <CardContent className="min-h-0 flex-1 overflow-auto p-0">
                    <Table variant="sm" className="min-w-[1120px]">
                      <TableHeader>
                        <TableRow className="border-border bg-muted/70 hover:bg-muted/70">
                          {dataTable === 'characteristics' && (
                            <TableHead className="sticky top-0 z-20 w-10 bg-muted/95 backdrop-blur">
                              <Checkbox
                                checked={allVisibleSelected ? true : someVisibleSelected ? 'indeterminate' : false}
                                disabled={!visibleCharacteristicIds.length}
                                aria-label={messages.selectAll}
                                onCheckedChange={(checked) =>
                                  setSelected((current) => {
                                    const visible = new Set(visibleCharacteristicIds)
                                    return checked
                                      ? Array.from(new Set([...current, ...visibleCharacteristicIds]))
                                      : current.filter((id) => !visible.has(id))
                                  })
                                }
                              />
                            </TableHead>
                          )}
                          {columnsFor(dataTable).map((column) => (
                            <TableHead
                              key={column}
                              className="sticky top-0 z-20 h-10 bg-muted/95 text-xs font-medium whitespace-nowrap backdrop-blur"
                            >
                              {labelFor(column, messages)}
                            </TableHead>
                          ))}
                          <TableHead className="sticky top-0 right-0 z-30 w-[300px] min-w-[300px] bg-muted/95 text-right whitespace-nowrap backdrop-blur">
                            {messages.columns['actions']}
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {table.items.map((item, index) => {
                          const id = readString(item['id']) ?? String(index)
                          const actions = rowActions(dataTable, item, messages)
                          return <TableRow
                            key={id}
                            tabIndex={0}
                            data-state={focusedId === id ? 'selected' : undefined}
                            onClick={() => setFocusedItem(item)}
                            onKeyDown={(event) => event.key === 'Enter' && setFocusedItem(item)}
                            className="group cursor-default border-border/70 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[state=selected]:bg-primary/5"
                          >
                            {dataTable === 'characteristics' && (
                              <TableCell className="align-top">
                                <Checkbox
                                  checked={selected.includes(id)}
                                  aria-label={`${messages.selected}: ${id}`}
                                  onClick={(event) => event.stopPropagation()}
                                  onCheckedChange={() =>
                                    setSelected((current) =>
                                      current.includes(id)
                                        ? current.filter((value) => value !== id)
                                        : [...current, id]
                                    )
                                  }
                                />
                              </TableCell>
                            )}
                            {columnsFor(dataTable).map((column) => {
                              const canPreviewEvidence =
                                dataTable === 'characteristics' &&
                                (column === 'attributeCode' || column === 'evidence')
                              const canPreviewSource =
                                (dataTable === 'characteristics' || dataTable === 'issues') && column === 'fileName'
                              const canPreviewDeliverySource =
                                dataTable === 'deliveries' && column === 'sourceName' && Boolean(readString(item['documentId']))
                              const evidence = canPreviewEvidence ? readEvidencePreview(item) : undefined
                              return (
                                <TableCell
                                  key={column}
                                  className={cn(
                                    'max-w-[280px] align-top [overflow-wrap:anywhere]',
                                    column === 'format' && 'w-20 whitespace-nowrap',
                                    (column === 'status' || column === 'runStatus') && 'w-32 whitespace-nowrap',
                                    column === 'confidence' && 'whitespace-nowrap tabular-nums',
                                    column === 'updatedAt' && 'min-w-44'
                                  )}
                                >
                                  {canPreviewEvidence || canPreviewSource || canPreviewDeliverySource ? (
                                    <button
                                      type="button"
                                      className="block w-full rounded-sm text-left outline-none transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                                      onClick={(event) => {
                                        event.stopPropagation()
                                        void openSourcePreview({
                                          documentId: readString(item['documentId']) ?? reviewScope.documentId,
                                          runId: readString(item['runId']) ?? reviewScope.runId,
                                          fileName: readString(item['fileName']) ?? reviewScope.fileName,
                                          evidence
                                        })
                                      }}
                                    >
                                      {renderCell(item[column], column, messages, item)}
                                    </button>
                                  ) : (
                                    renderCell(item[column], column, messages, item)
                                  )}
                                </TableCell>
                              )
                            })}
                            <TableCell className="sticky right-0 z-10 w-[300px] min-w-[300px] bg-background/95 align-top backdrop-blur-sm group-hover:bg-muted/95 group-data-[state=selected]:bg-primary/10">
                              <TooltipProvider delayDuration={250}>
                                <div className="flex flex-nowrap items-center justify-end gap-1 whitespace-nowrap">
                                  {actions.map((action, actionIndex) => (
                                    <Tooltip key={`${action.key}-${action.label}`}>
                                      <TooltipTrigger asChild>
                                        <span className="inline-flex shrink-0">
                                          <Button
                                            variant={actionIndex === 0 ? 'secondary' : 'ghost'}
                                            size={actionIndex === 0 ? 'xs' : 'icon-xs'}
                                            aria-label={action.label}
                                            onClick={(event) => {
                                              event.stopPropagation()
                                              if (action.key === 'view_drawing_result') {
                                                setReviewScope({
                                                  documentId: readString(item['id']) ?? readString(item['documentId']),
                                                  runId: readString(item['latestRunId']) ?? readString(item['runId']),
                                                  fileName: readString(item['fileName']),
                                                  materialNo: readString(item['materialNo']),
                                                  runStatus: readString(item['status'])
                                                })
                                                setReviewMode('characteristics')
                                                setTab('review')
                                                return
                                              }
                                              if (action.key === 'resolve_drawing_source_file') {
                                                void openSourcePreview({
                                                  documentId: readString(item['id']) ?? readString(item['documentId']),
                                                  runId: readString(item['latestRunId']) ?? readString(item['runId']),
                                                  fileName: readString(item['fileName'])
                                                })
                                                return
                                              }
                                              if (action.key === 'view_drawing_execution') {
                                                void openAssistantConversation(item).catch((reason) =>
                                                  setError(reason instanceof Error ? reason.message : messages.errors.conversationOpen)
                                                )
                                                return
                                              }
                                              const input = prepareActionInput(action, item, runtime.locale)
                                              if (input) void runAction(action.key, input, id)
                                            }}
                                          >
                                            <StudioIcon name={action.icon} />
                                            {actionIndex === 0 && <span>{action.label}</span>}
                                          </Button>
                                        </span>
                                      </TooltipTrigger>
                                      <TooltipContent side="top" sideOffset={6}>{action.label}</TooltipContent>
                                    </Tooltip>
                                  ))}
                                </div>
                              </TooltipProvider>
                            </TableCell>
                          </TableRow>
                        })}
                      </TableBody>
                    </Table>
                  </CardContent>
                )}
              </Card>

              <footer className="flex shrink-0 items-center justify-between gap-3 text-xs text-muted-foreground">
                <span>{formatRemoteMessage(messages.rowsShownText, { count: table.items.length })}</span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={table.page <= 1}
                    onClick={() => void load(table.page - 1)}
                  >
                    {messages.previous}
                  </Button>
                  <span className="min-w-16 text-center tabular-nums">
                    {table.page} / {pageCount}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={table.page * table.pageSize >= table.total}
                    onClick={() => void load(table.page + 1)}
                  >
                    {messages.next}
                  </Button>
                </div>
              </footer>
            </div>
          )}
        </section>

      </div>
    </main>
  )
}

function openableFileToPayload(file: WorkbenchOpenFile, evidence?: WorkbenchOpenFileEvidence): JsonObject {
  const payload: JsonObject = { name: file.name, url: file.url, previewUrl: file.previewUrl ?? file.url }
  setString(payload, 'id', file.id)
  setString(payload, 'fileId', file.fileId)
  setString(payload, 'fileAssetId', file.fileAssetId)
  setString(payload, 'storageFileId', file.storageFileId)
  setString(payload, 'mimeType', file.mimeType)
  if (typeof file.size === 'number' && Number.isFinite(file.size)) payload['size'] = file.size
  const evidencePayload = evidenceToPayload(evidence)
  if (evidencePayload) payload['evidence'] = evidencePayload
  return payload
}

function evidenceToPayload(evidence?: WorkbenchOpenFileEvidence): JsonObject | undefined {
  if (!evidence) return undefined
  const locator: JsonObject = {}
  const page = evidence.locator?.page
  if (page) locator['page'] = page
  setString(locator, 'sourceType', evidence.locator?.sourceType)
  setString(locator, 'coordinateSpace', evidence.locator?.coordinateSpace)
  if (typeof evidence.locator?.recognitionRotation === 'number') {
    locator['recognitionRotation'] = evidence.locator.recognitionRotation
  }
  if (typeof evidence.locator?.orientationConfidence === 'number') {
    locator['orientationConfidence'] = evidence.locator.orientationConfidence
  }
  if (evidence.locator?.box) {
    locator['box'] = {
      x: evidence.locator.box.x,
      y: evidence.locator.box.y,
      width: evidence.locator.box.width,
      height: evidence.locator.box.height
    }
  }
  const payload: JsonObject = {}
  setString(payload, 'observationId', evidence.observationId)
  setString(payload, 'method', evidence.method)
  setString(payload, 'region', evidence.region)
  setString(payload, 'text', evidence.text)
  setString(payload, 'attributeCode', evidence.attributeCode)
  setString(payload, 'displayValue', evidence.displayValue)
  if (typeof evidence.confidence === 'number' && Number.isFinite(evidence.confidence)) payload['confidence'] = evidence.confidence
  if (Object.keys(locator).length) payload['locator'] = locator
  return Object.keys(payload).length ? payload : undefined
}

function readWorkspaceFileDescriptor(value: JsonValue | undefined): WorkspaceFileDescriptor | undefined {
  if (!isObject(value)) return undefined
  const fileKey = readString(value['fileKey']) ?? readString(value['id'])
  if (!fileKey) return undefined
  return {
    id: readString(value['id']),
    fileKey,
    targetId: readString(value['targetId']),
    name: readString(value['name']) ?? readString(value['originalName']) ?? 'source-document',
    mimeType: readString(value['mimeType']) ?? readString(value['mimetype']),
    size: typeof value['size'] === 'number' && Number.isFinite(value['size']) ? value['size'] : undefined
  }
}

function readEvidencePreview(item: JsonObject): WorkbenchOpenFileEvidence | undefined {
  const first = Array.isArray(item['evidence']) ? item['evidence'].find(isObject) : undefined
  if (!first) {
    return {
      attributeCode: readString(item['attributeCode']),
      displayValue: readString(item['displayValue'])
    }
  }
  const locator = readEvidenceLocator(first['locator'])
  const legacyPage = typeof first['page'] === 'number' ? first['page'] : undefined
  const normalizedLocator = legacyPage !== undefined && locator?.page === undefined
    ? { ...locator, page: legacyPage }
    : locator
  return {
    observationId: readString(first['observationId']),
    method: readString(first['method']),
    region: readString(first['region']),
    confidence: typeof first['confidence'] === 'number' ? first['confidence'] : undefined,
    text: readString(first['text']),
    attributeCode: readString(item['attributeCode']),
    displayValue: readString(item['displayValue']),
    locator: normalizedLocator
  }
}

function readEvidenceLocator(value: JsonValue | undefined): WorkbenchOpenFileEvidence['locator'] | undefined {
  return readWorkbenchEvidenceLocator(value)
}

function setString(target: JsonObject, key: string, value?: string): void {
  if (value) target[key] = value
}

interface RowAction {
  key: string
  label: string
  icon: StudioIconName
  input: JsonObject
}

function rowActions(tab: DataTableKey, item: JsonObject, messages: I18nMessages): RowAction[] {
  const documentId = readString(item['documentId']) ?? readString(item['id'])
  const runId = readString(item['runId']) ?? readString(item['latestRunId'])
  if (tab === 'documents') {
    const status = readString(item['status'])
    const taskAction = extractionTaskAction(status, readString(item['queueJobId']))
    const actions: RowAction[] = [
      { key: 'view_drawing_result', label: messages.viewResult, icon: 'review', input: { documentId, runId } },
      { key: 'resolve_drawing_source_file', label: messages.open, icon: 'document', input: { documentId } }
    ]
    if (runId && taskAction === 'start') {
      actions.push({ key: 'start_drawing_extraction', label: messages.start, icon: 'play', input: { documentId, runId } })
    }
    if (readString(item['conversationId'])) {
      actions.push({ key: 'view_drawing_execution', label: messages.viewExecution, icon: 'message', input: {} })
    }
    if (taskAction === 'restart') {
      actions.push({ key: 'retry_drawing_extraction', label: messages.rerun, icon: 'play', input: { documentId } })
    }
    actions.push({ key: 'export_drawing_characteristics_excel', label: messages.export, icon: 'download', input: { documentId, runId } })
    return actions
  }
  if (tab === 'characteristics')
    return [
      {
        key: 'review_drawing_characteristic',
        label: messages.approve,
        icon: 'review',
        input: { characteristicId: item['id'], decision: 'accept' }
      }
    ]
  if (tab === 'issues')
    return [
      {
        key: 'resolve_drawing_review_issue',
        label: messages.resolve,
        icon: 'review',
        input: { issueId: item['id'], decision: 'resolved' }
      }
    ]
  if (tab === 'proposals')
    return [
      {
        key: 'review_drawing_attribute_proposal',
        label: messages.approve,
        icon: 'review',
        input: { proposalId: item['id'], decision: 'approved' }
      },
      {
        key: 'review_drawing_attribute_proposal',
        label: messages.reject,
        icon: 'reject',
        input: { proposalId: item['id'], decision: 'rejected' }
      }
    ]
  return []
}

function prepareActionInput(action: RowAction, item: JsonObject, locale: Locale): JsonObject | undefined {
  void item
  void locale
  return action.input
}

function tableFor(tab: TableKey, reviewMode: ReviewMode): DataTableKey {
  return tab === 'review' ? reviewMode : tab
}

function isDedicatedWorkbenchTab(tab: TableKey): boolean {
  return tab === 'documents' || tab === 'registry' || tab === 'batches' || tab === 'drawing_library'
}

function columnsFor(tab: DataTableKey): string[] {
  if (tab === 'documents') return ['fileName', 'materialNo', 'format', 'status', 'latestRunId', 'updatedAt']
  if (tab === 'drawing_library') return ['fileName', 'materialNo', 'categoryCode', 'runStatus', 'updatedAt']
  if (tab === 'characteristics')
    return ['fileName', 'documentMaterialNo', 'runStatus', 'attributeCode', 'componentPath', 'displayValue', 'unit', 'status', 'confidence', 'evidence']
  if (tab === 'issues') return ['fileName', 'documentMaterialNo', 'runStatus', 'type', 'attributeCode', 'componentPath', 'severity', 'status', 'message']
  if (tab === 'batches') return ['name', 'status', 'documentCount', 'updatedAt']
  if (tab === 'registry') return ['code', 'name', 'activeVersion', 'status', 'ontologySyncedAt', 'syncWarnings']
  if (tab === 'proposals') return ['candidateCode', 'candidateLabel', 'source', 'status', 'sampleRawValue']
  return ['sourceName', 'target', 'materialNo', 'status', 'targetReference', 'errorMessage', 'publishedAt']
}

function isTableKey(value: string): value is TableKey {
  return TABLE_KEYS.some((key) => key === value)
}

function labelFor(key: string, messages: I18nMessages): string {
  return messages.columns[key] ?? key
}

function renderCell(
  value: JsonValue | undefined,
  key: string,
  messages: I18nMessages,
  item?: JsonObject
): React.ReactNode {
  if (value === undefined || value === null || value === '') return <span className="text-muted-foreground">—</span>
  if (key === 'attributeCode') {
    const attributeLabel = item ? readString(item['attributeLabel']) : undefined
    return (
      <div className="min-w-36">
        <div className="font-medium text-foreground">{attributeLabel ?? String(value)}</div>
        {attributeLabel && attributeLabel !== value && (
          <div className="mt-0.5 whitespace-nowrap font-mono text-xs text-muted-foreground">{String(value)}</div>
        )}
      </div>
    )
  }
  if (key === 'status' || key === 'runStatus') {
    const displayStatus = extractionDisplayStatus(String(value), item ? readString(item['runErrorCode']) : undefined)
    return (
      <Badge variant="outline" className={statusBadgeClass(displayStatus)} title={String(value)}>
        {messages.statuses[displayStatus] ?? displayStatus}
      </Badge>
    )
  }
  if (key === 'severity' || key === 'method')
    return (
      <Badge variant="outline" className={statusBadgeClass(String(value))}>
        {String(value)}
      </Badge>
    )
  if (typeof value === 'number' && key === 'confidence') return value.toFixed(3)
  if (key === 'evidence' && Array.isArray(value)) {
    const first = value.find(isObject)
    if (!first) return <span className="text-muted-foreground">—</span>
    const page = typeof first['page'] === 'number' ? first['page'] : undefined
    const method = typeof first['method'] === 'string' ? first['method'] : undefined
    const text = typeof first['text'] === 'string' ? first['text'] : undefined
    return (
      <div className="space-y-1">
        <div className="text-xs text-muted-foreground">
          {page ? `P${page}` : 'P—'} {method ? `· ${method}` : ''}
        </div>
        <div className="line-clamp-2">{text ?? JSON.stringify(first)}</div>
      </div>
    )
  }
  if (Array.isArray(value))
    return value.map((item) => (typeof item === 'object' ? JSON.stringify(item) : String(item))).join(', ')
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function statusBadgeClass(status: string): string {
  if (['confirmed', 'validated', 'succeeded', 'active'].includes(status)) {
    return 'xui-status-success'
  }
  if (['needs_review', 'warning', 'pending'].includes(status)) {
    return 'xui-status-warning'
  }
  if (['failed', 'dispatch_failed', 'extraction_failed', 'error', 'unsupported', 'rejected'].includes(status)) {
    return 'border-destructive/30 bg-destructive/10 text-destructive'
  }
  return cn('border-border bg-muted text-muted-foreground')
}

function readString(value: JsonValue | undefined): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}

installDrawingMaterialThemeBridge()
installShadcnThemeVars({ density: 'compact' })
const rootElement = document.getElementById('root') ?? document.body.appendChild(document.createElement('div'))
rootElement.id = 'root'
createRoot(rootElement).render(<App />)
