import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  Add01Icon,
  Alert02Icon,
  BotIcon,
  CheckmarkCircle02Icon,
  DatabaseIcon,
  Delete02Icon,
  Download01Icon,
  FileSpreadsheetIcon,
  GitBranchIcon,
  InfoIcon,
  Link02Icon,
  ListTreeIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PencilLineIcon,
  RefreshCwIcon,
  Search01Icon,
  TagsIcon,
  Upload01Icon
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  ScrollArea,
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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  installShadcnThemeVars
} from '@xpert-ai/shadcn-ui'
import { downloadFileDirectly } from './direct-file-download'
import { PbomTable, type PbomTableItem } from './pbom-table'
import { ProductProfileReviewView } from './product-profile-review'
import { createRemoteI18n, defineRemoteMessages, formatRemoteDate, normalizeRemoteLocale, pickLocalizedText, type RemoteLocale } from '../../i18n'
import { createSandboxMemoryStorage } from '../../sandbox-memory-storage'

const CHANNEL = 'xpertai.remote_component'
const VERSION = 1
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
interface Pending { resolve: (message: HostMessage) => void; reject: (error: Error) => void }
type DetailSection = 'structure' | 'profile' | 'quickQuotationConfig'

let instanceId: string | null = null
let sequence = 0
const pending = new Map<string, Pending>()
let initialize: ((locale: Locale) => void) | undefined
let refreshFromHost: (() => void) | undefined

const PBOM_LIBRARY_SIDEBAR_STORAGE_KEY = 'xpert.plugin-bom.pbom-library.sidebar.collapsed'

const HOST_THEME_TOKEN_MAP = {
  fontFamily: '--xui-font-family',
  colorBackground: '--xui-color-background',
  colorForeground: '--xui-color-foreground',
  colorCard: '--xui-color-card',
  colorCardForeground: '--xui-color-card-foreground',
  colorMuted: '--xui-color-muted',
  colorMutedForeground: '--xui-color-muted-foreground',
  colorBorder: '--xui-color-border',
  colorPrimary: '--xui-color-primary',
  colorPrimaryForeground: '--xui-color-primary-foreground',
  colorAccent: '--xui-color-accent',
  colorAccentForeground: '--xui-color-accent-foreground',
  colorRing: '--xui-color-ring',
  radiusMd: '--xui-radius-md',
  fontSizeSm: '--xui-font-size-sm',
  fontSizeButton: '--xui-font-size-button',
  buttonHeight: '--xui-button-height',
  buttonHeightSm: '--xui-button-height-sm'
} as const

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
  const pendingRequest = pending.get(message.requestId)
  if (!pendingRequest) return
  pending.delete(message.requestId)
  if (message.type === 'error') pendingRequest.reject(new Error(message.message ?? 'Remote request failed'))
  else pendingRequest.resolve(message)
})

function post(type: string, body: BridgeObject = {}, transfer: Transferable[] = []): void {
  if (!instanceId && type !== 'ready') return
  parent.postMessage({ channel: CHANNEL, protocolVersion: VERSION, instanceId, type, ...body }, '*', transfer)
}

function request(type: string, body: BridgeObject, transfer: Transferable[] = []): Promise<HostMessage> {
  const requestId = String(++sequence)
  return new Promise((resolve, reject) => {
    pending.set(requestId, { resolve, reject })
    post(type, { requestId, ...body }, transfer)
  })
}

function requestData(rootId?: string): Promise<HostMessage> {
  return request('requestData', {
    query: { page: 1, pageSize: 500, parameters: { viewMode: 'pbomLibrary', ...(rootId ? { rootId } : {}) } }
  })
}

function executeAction(actionKey: string, input: JsonObject = {}, targetId?: string): Promise<HostMessage> {
  return request('executeAction', { actionKey, input, ...(targetId ? { targetId } : {}) })
}

function requestFileAccess(fileKey: string): Promise<HostMessage> {
  return request('requestFileAccess', { fileKey, purpose: 'download' })
}

function invokeClientCommand(commandKey: string, payload: JsonObject): Promise<HostMessage> {
  return request('invokeClientCommand', { commandKey, payload })
}

async function executeFileAction(actionKey: string, file: File): Promise<HostMessage> {
  const buffer = await file.arrayBuffer()
  return request('executeFileAction', {
    actionKey,
    input: {},
    file: { name: file.name, type: file.type, size: file.size, lastModified: file.lastModified, buffer }
  }, [buffer])
}

const COPY = defineRemoteMessages({
  'en-US': {
    title: 'Standard PBOM Library', description: 'Maintain customer-imported or ERP-synchronized production BOM trees. Quick Quotation uses these records as matching candidates.',
    search: 'Search PBOMs', searchMaterials: 'Filter by material no. or description', import: 'Import PBOM', downloadTemplate: 'Download import template', index: 'Index selected PBOM', refresh: 'Refresh', delete: 'Delete PBOM', understand: 'Select Super BOM and map',
    source: 'Source', version: 'Version', status: 'Status', importedAt: 'Imported at', structure: 'PBOM structure', libraryList: 'PBOM list', collapseList: 'Collapse PBOM list', expandList: 'Expand PBOM list', empty: 'No standard PBOM has been imported.', aiStatus: 'AI profile',
    productProfile: 'Product profile', quickQuotationConfig: 'Quick Quotation setup', basicAttributes: 'Basic attributes', roleMappings: 'Structure role mappings',
    profileSummary: 'Profile summary', profileSource: 'Profile source', profileVersion: 'Profile revision', attribute: 'Attribute', attributeKey: 'Attribute key', attributeValue: 'Value', normalizedValue: 'Normalized value', evidence: 'Evidence',
    noRootSelected: 'Select a Standard PBOM to view its details.', noProductProfile: 'This Standard PBOM has no associated product profile.', noProductProfileHint: 'Select a published Super BOM version, then parse and map this PBOM against its dynamic contract.', noBasicAttributes: 'No basic attributes are available for candidate matching.', maintainProfile: 'Maintain base profile',
    selectTargetTitle: 'Parse and map Standard PBOM', selectTargetDescription: 'Choose the published Super BOM version that defines the allowed features, structure roles, cardinality, and rules for this run.', targetSuperBom: 'Target Super BOM', noPublishedTarget: 'No published Super BOM version is available. Publish a version in the Super BOM Library first.', startMapping: 'Parse and map', remap: 'Change target / remap', mappingStatus: 'Mapping status', mappingComplete: 'Contract complete', mappingIncomplete: 'Contract incomplete', missingFeatures: 'Missing features', missingRoles: 'Missing roles',
    maintainProfileTitle: 'Maintain PBOM product profile', maintainProfileDescription: 'Add root-level basic attributes used to recall and compare this Standard PBOM. Attribute keys must follow the enterprise feature contract.', currentPbom: 'Current Standard PBOM', addAttribute: 'Add attribute', saveProfile: 'Save profile', savingProfile: 'Saving…', attributeLabel: 'Attribute name', optional: 'Optional', required: 'Required', profileSummaryPlaceholder: 'Optional short description of this product profile', attributeKeyPlaceholder: 'e.g. platform', attributeValuePlaceholder: 'Enter a value', attributeRequired: 'Attribute key and value are required. Keys must follow the product feature contract.', duplicateAttributeKeys: 'Attribute keys must be unique.', attributesReady: 'Complete basic attributes ready to save',
    configurationOverview: 'Quick Quotation setup', configurationDescription: 'This page checks only whether the Standard PBOM has the static data required to participate in Quick Quotation. It does not mean that candidate matching has already run.',
    staticReadiness: 'Static readiness', canParticipate: 'Can participate in matching', configurationIncomplete: 'Setup incomplete', configured: 'Configured', notConfigured: 'Not configured', mapped: 'Mapped', notMapped: 'Not mapped',
    productProfileConfiguration: 'Product profile', matchingAttributePurpose: 'Provides attributes for candidate recall and comparison.', structureRoleConfiguration: 'Structure roles', roleMappingPurpose: 'Provides roleKey mappings for deterministic Technical BOM projection.',
    runtimeNotRun: 'No runtime matching has been run here', runtimeResultLocation: 'Candidate eligibility and role coverage are produced only after product configuration is confirmed and “Match Standard PBOM” is run in Quick Quotation.',
    matchContract: 'Product profile matching attributes', projectionContract: 'Structure role mappings', noRoleMappings: 'No componentRows.roleKey mappings are available. This PBOM can be recalled by profile attributes, but its structure roles cannot yet be deterministically projected to material rows.',
    roleKey: 'Role key', assemblyOrRole: 'Assembly / material role', mappedMaterial: 'Mapped PBOM material', cardinality: 'Cardinality', single: 'Single', repeatable: 'Repeatable', attributeConfigurationReady: 'Attributes configured', roleConfigurationReady: 'Roles mapped', missing: 'Missing',
    level: 'Level', itemNo: 'Material No.', name: 'Name / description', quantity: 'Quantity', unit: 'Unit', material: 'Material / specification', noMatchingItems: 'No PBOM rows match this filter.', resizeColumn: 'Resize column', sortAscending: 'Sort ascending', sortDescending: 'Sort descending',
    importTitle: 'Import Standard PBOM workbook', importDescription: 'Preview the customer or ERP PBOM workbook first. Confirming the import replaces an existing tree with the same root material and version.',
    workbook: 'Workbook', cancel: 'Cancel', previewImport: 'Preview import', previewing: 'Previewing…', confirmImport: 'Confirm import', importing: 'Importing…', previewSummary: 'Import preview', worksheet: 'Worksheet', rowCount: 'Rows', rootMaterial: 'Root material', duplicateDetected: 'Existing PBOM will be replaced', errors: 'Errors', warnings: 'Warnings', treePreview: 'Tree preview',
    deleteTitle: 'Delete this Standard PBOM?', deleteDescription: 'The complete imported tree and its semantic index will be permanently deleted.',
    confirmDelete: 'Delete permanently', operationFailed: 'Standard PBOM operation failed', noKnowledgebase: 'No Knowledgebase is configured for PBOM indexing.',
    aiRequested: 'Requested', aiDispatched: 'Processing', aiCompleted: 'Completed', aiFailed: 'Failed', aiNotStarted: 'Not analyzed', aiSendFailed: 'Could not send the PBOM understanding request to the Assistant.', manualProfileSourceNote: 'Maintained manually in the Standard PBOM Library'
  },
  'zh-Hans': {
    title: '标准 PBOM 库', description: '维护客户导入或 ERP 同步的正式生产 BOM 树；快速报价仅从这里召回和匹配候选 BOM。',
    search: '搜索标准 PBOM', searchMaterials: '按物料号或描述筛选', import: '导入标准 PBOM', downloadTemplate: '下载导入模板', index: '索引所选 PBOM', refresh: '刷新', delete: '删除 PBOM', understand: '选择超级 BOM 并映射',
    source: '来源', version: '版本', status: '状态', importedAt: '导入时间', structure: 'PBOM 结构', libraryList: 'PBOM 列表', collapseList: '收起 PBOM 列表', expandList: '展开 PBOM 列表', empty: '尚未导入标准 PBOM。', aiStatus: 'AI 画像',
    productProfile: '产品画像', quickQuotationConfig: '快速报价配置', basicAttributes: '基础属性', roleMappings: '结构角色映射',
    profileSummary: '画像摘要', profileSource: '画像来源', profileVersion: '画像修订号', attribute: '属性', attributeKey: '属性键', attributeValue: '属性值', normalizedValue: '归一值', evidence: '证据',
    noRootSelected: '请选择一套标准 PBOM 查看详情。', noProductProfile: '当前标准 PBOM 尚未关联产品画像。', noProductProfileHint: '请先选择已发布的超级 BOM 版本，再按该版本的动态契约解析和映射标准 PBOM。', noBasicAttributes: '当前产品画像没有可用于候选匹配的基础属性。', maintainProfile: '维护基础画像',
    selectTargetTitle: '解析并映射标准 PBOM', selectTargetDescription: '选择一个已发布的超级 BOM 版本；本次理解只允许使用该版本定义的特征、结构角色、基数和规则。', targetSuperBom: '目标超级 BOM', noPublishedTarget: '当前没有可用的已发布超级 BOM 版本，请先到超级 BOM 库发布版本。', startMapping: '解析并映射', remap: '更换目标 / 重新映射', mappingStatus: '映射状态', mappingComplete: '契约完整', mappingIncomplete: '契约未完整', missingFeatures: '缺失特征', missingRoles: '缺失角色',
    maintainProfileTitle: '维护 PBOM 产品画像', maintainProfileDescription: '维护用于召回和比对当前标准 PBOM 的根级基础属性；属性键应遵循企业产品特征契约。', currentPbom: '当前标准 PBOM', addAttribute: '添加属性', saveProfile: '保存画像', savingProfile: '正在保存…', attributeLabel: '属性名称', optional: '选填', required: '必填', profileSummaryPlaceholder: '可填写该产品画像的简要说明', attributeKeyPlaceholder: '例如 platform', attributeValuePlaceholder: '请输入属性值', attributeRequired: '属性键和属性值为必填项；属性键须遵循产品特征契约。', duplicateAttributeKeys: '属性键不能重复。', attributesReady: '条完整基础属性可以保存',
    configurationOverview: '快速报价配置', configurationDescription: '此处只检查标准 PBOM 是否具备参与快速报价所需的静态数据，不表示已经执行过候选匹配。',
    staticReadiness: '静态配置检查', canParticipate: '可参与匹配', configurationIncomplete: '配置待完善', configured: '已配置', notConfigured: '未配置', mapped: '已映射', notMapped: '未映射',
    productProfileConfiguration: '产品画像', matchingAttributePurpose: '提供候选召回和属性比对所需的数据。', structureRoleConfiguration: '结构角色', roleMappingPurpose: '提供技术 BOM 确定性投影所需的 roleKey 映射。',
    runtimeNotRun: '此处尚未执行运行时匹配', runtimeResultLocation: '确认产品配置并在快速报价中执行“匹配标准 PBOM”后，才会产生候选是否入选、角色是否覆盖等实际匹配结果。',
    matchContract: '产品画像匹配属性', projectionContract: '结构角色映射', noRoleMappings: '当前产品画像没有 componentRows.roleKey 映射。该 PBOM 可以按产品画像召回，但还不能把结构角色确定性投影到具体物料行。',
    roleKey: '角色键', assemblyOrRole: '装配节点 / 物料角色', mappedMaterial: 'PBOM 映射物料', cardinality: '基数', single: '单值', repeatable: '可重复', attributeConfigurationReady: '属性已配置', roleConfigurationReady: '角色已映射', missing: '缺失',
    level: '层级', itemNo: '物料号', name: '名称 / 描述', quantity: '数量', unit: '单位', material: '材质 / 规格', noMatchingItems: '没有匹配当前筛选条件的 PBOM 行。', resizeColumn: '调整列宽', sortAscending: '升序排列', sortDescending: '降序排列',
    importTitle: '导入标准 PBOM 工作簿', importDescription: '先预览客户或 ERP 提供的 PBOM 工作簿；确认导入时，同根物料号和版本的已有 PBOM 将被替换。',
    workbook: '工作簿', cancel: '取消', previewImport: '预览导入', previewing: '正在预览…', confirmImport: '确认导入', importing: '正在导入…', previewSummary: '导入预览', worksheet: '工作表', rowCount: '数据行', rootMaterial: '根物料', duplicateDetected: '将替换已有 PBOM', errors: '错误', warnings: '警告', treePreview: '树结构预览',
    deleteTitle: '删除此标准 PBOM？', deleteDescription: '完整导入树及其语义索引将被永久删除。',
    confirmDelete: '永久删除', operationFailed: '标准 PBOM 操作失败', noKnowledgebase: '尚未配置可用于 PBOM 索引的知识库。',
    aiRequested: '已请求', aiDispatched: '处理中', aiCompleted: '已完成', aiFailed: '失败', aiNotStarted: '未理解', aiSendFailed: '无法将 PBOM 理解请求发送到 Assistant。', manualProfileSourceNote: '在标准 PBOM 库中人工维护'
  }
})

function App() {
  const [locale, setLocale] = React.useState<Locale>('en-US')
  const [ready, setReady] = React.useState(false)
  const [roots, setRoots] = React.useState<JsonObject[]>([])
  const [items, setItems] = React.useState<JsonObject[]>([])
  const [selectedRootId, setSelectedRootId] = React.useState('')
  const [knowledgebaseIds, setKnowledgebaseIds] = React.useState<string[]>([])
  const [superBomTargets, setSuperBomTargets] = React.useState<JsonObject[]>([])
  const [rootSearch, setRootSearch] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [busyAction, setBusyAction] = React.useState('')
  const [error, setError] = React.useState('')
  const [importOpen, setImportOpen] = React.useState(false)
  const [importFile, setImportFile] = React.useState<File>()
  const [importPreview, setImportPreview] = React.useState<JsonObject>()
  const [deleteOpen, setDeleteOpen] = React.useState(false)
  const [profileMaintenanceOpen, setProfileMaintenanceOpen] = React.useState(false)
  const [understandingTargetOpen, setUnderstandingTargetOpen] = React.useState(false)
  const [understandingTargetId, setUnderstandingTargetId] = React.useState('')
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(readStoredSidebarCollapsed)
  const [detailSection, setDetailSection] = React.useState<DetailSection>('structure')
  const t = createRemoteI18n(COPY, locale).messages

  React.useEffect(() => {
    initialize = (nextLocale) => { setLocale(nextLocale); setReady(true) }
    post('ready')
    return () => { initialize = undefined }
  }, [])

  const load = React.useCallback(async (rootId?: string) => {
    const response = await requestData(rootId)
    const result = responseRoot(response)
    const meta = objectValue(result['meta']) ?? {}
    const nextRoots = arrayObjects(meta['recentImports'])
    setRoots(nextRoots)
    setItems(flattenPreviewTree(arrayObjects(result['items'])))
    setSelectedRootId(stringValue(meta['selectedRootId']))
    setKnowledgebaseIds(arrayObjects(meta['knowledgebaseOptions']).map((entry) => stringValue(entry['id'])).filter(Boolean))
    setSuperBomTargets(arrayObjects(meta['superBomTargets']))
  }, [])

  React.useEffect(() => {
    refreshFromHost = () => { void load(selectedRootId || undefined) }
    return () => { refreshFromHost = undefined }
  }, [load, selectedRootId])

  React.useEffect(() => {
    if (!ready) return
    setBusy(true)
    load().catch((cause) => setError(errorText(cause))).finally(() => setBusy(false))
  }, [load, ready])

  const run = React.useCallback(async (key: string, input: JsonObject = {}, targetId?: string) => {
    setBusy(true); setBusyAction(key); setError('')
    try {
      const response = await executeAction(key, input, targetId)
      const result = responseRoot(response)
      if (result['success'] === false) throw new Error(actionErrorMessage(result, locale, t.operationFailed))
      await load(key === 'delete_material_tree' ? undefined : selectedRootId)
    } catch (cause) { setError(errorText(cause)) } finally { setBusy(false); setBusyAction('') }
  }, [load, locale, selectedRootId, t.operationFailed])

  const previewImport = React.useCallback(async () => {
    if (!importFile) return
    setBusy(true); setBusyAction('preview_material_excel'); setError(''); setImportPreview(undefined)
    try {
      const response = await executeFileAction('preview_material_excel', importFile)
      const result = responseRoot(response)
      if (result['success'] === false) throw new Error(actionErrorMessage(result, locale, t.operationFailed))
      setImportPreview(objectValue(result['data']))
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false); setBusyAction('')
    }
  }, [importFile, locale, t.operationFailed])

  const commitImport = React.useCallback(async () => {
    if (!importFile || importPreview?.['canCommit'] !== true) return
    setBusy(true); setBusyAction('commit_material_excel'); setError('')
    try {
      const response = await executeFileAction('commit_material_excel', importFile)
      const result = responseRoot(response)
      if (result['success'] === false) throw new Error(actionErrorMessage(result, locale, t.operationFailed))
      const data = objectValue(result['data'])
      const rootId = stringValue(data?.['rootId'])
      setImportOpen(false); setImportFile(undefined); setImportPreview(undefined)
      await load(rootId || undefined)
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false); setBusyAction('')
    }
  }, [importFile, importPreview, load, locale, t.operationFailed])

  const understandRoot = React.useCallback(async (root: JsonObject, superBomVersionId: string) => {
    const rootId = stringValue(root['id'])
    if (!rootId || !superBomVersionId) return
    const action = `understand:${rootId}`
    setBusy(true); setBusyAction(action); setError('')
    let clientMessageId = ''
    try {
      const preparedResponse = await executeAction(
        'prepare_imported_bom_profile_ai_understanding_chat_message',
        { rootId, superBomVersionId, limit: 80 },
        rootId
      )
      const preparedResult = responseRoot(preparedResponse)
      if (preparedResult['success'] === false) {
        throw new Error(actionErrorMessage(preparedResult, locale, t.operationFailed))
      }
      const prepared = objectValue(preparedResult['data']) ?? {}
      const payload = objectValue(prepared['payload']) ?? {}
      clientMessageId = stringValue(payload['clientMessageId'])
      const commandResponse = await invokeClientCommand(
        stringValue(prepared['commandKey']) || 'assistant.chat.send_message',
        payload
      )
      const commandResult = responseRoot(commandResponse)
      if (commandResult['success'] === false) throw new Error(actionErrorMessage(commandResult, locale, t.aiSendFailed))
      const commandData = objectValue(commandResult['data']) ?? commandResult
      await executeAction('mark_imported_bom_profile_understanding_dispatched', {
        rootId,
        clientMessageId: stringValue(commandData['clientMessageId']) || clientMessageId,
        conversationId: stringValue(commandData['conversationId']),
        threadId: stringValue(commandData['threadId'])
      }, rootId)
      await load(rootId)
      setUnderstandingTargetOpen(false)
    } catch (cause) {
      if (clientMessageId) {
        await executeAction('mark_imported_bom_profile_understanding_failed', {
          rootId,
          clientMessageId,
          errorMessage: errorText(cause)
        }, rootId).catch(() => undefined)
      }
      setError(errorText(cause))
    } finally {
      setBusy(false); setBusyAction('')
    }
  }, [load, locale, t.aiSendFailed, t.operationFailed])

  const downloadTemplate = React.useCallback(async () => {
    setBusy(true); setBusyAction('download_material_excel_template'); setError('')
    try {
      const response = await executeAction('download_material_excel_template')
      const result = responseRoot(response)
      if (result['success'] === false) throw new Error(actionErrorMessage(result, locale, t.operationFailed))
      const file = objectValue(objectValue(result['data'])?.['file'])
      const fileKey = stringValue(file?.['fileKey']) || stringValue(file?.['id'])
      if (!fileKey) throw new Error(t.operationFailed)
      const grant = responseRoot(await requestFileAccess(fileKey))
      const url = stringValue(grant['url'])
      if (!url) throw new Error(t.operationFailed)
      await downloadFileDirectly({
        name: stringValue(grant['fileName']) || stringValue(file?.['name']) || 'standard-pbom-import-template.xlsx',
        url
      })
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false); setBusyAction('')
    }
  }, [locale, t.operationFailed])

  const visibleRoots = roots.filter((root) => {
    const needle = rootSearch.trim().toLowerCase()
    return !needle || [root['itemNumber'], root['name'], root['chineseDescription'], root['sourceFileName']]
      .some((value) => stringValue(value).toLowerCase().includes(needle))
  })
  const selectedRoot = roots.find((root) => stringValue(root['id']) === selectedRootId)
  const selectedProfile = objectValue(selectedRoot?.['productProfile'])
  const basicAttributes = arrayObjects(selectedProfile?.['basicAttributes'])

  const saveProductProfile = React.useCallback(async (summary: string, attributes: JsonObject[]) => {
    const rootId = stringValue(selectedRoot?.['id'])
    if (!rootId) return
    const action = `maintain-profile:${rootId}`
    setBusy(true); setBusyAction(action); setError('')
    try {
      const itemNumber = stringValue(selectedRoot?.['itemNumber'])
      const rootName = stringValue(selectedRoot?.['chineseDescription']) || stringValue(selectedRoot?.['name']) || itemNumber
      const response = await executeAction('upsert_manual_product_profile', {
        rootId,
        profileKey: `pbom-root:${rootId}`,
        title: `${rootName || itemNumber || 'PBOM'} ${t.productProfile}`,
        itemNumber,
        version: stringValue(selectedRoot?.['version']),
        productCode: stringValue(selectedRoot?.['productCode']),
        status: 'active',
        summary,
        sourceNote: t.manualProfileSourceNote,
        basicAttributes: attributes
      }, rootId)
      const result = responseRoot(response)
      if (result['success'] === false) throw new Error(actionErrorMessage(result, locale, t.operationFailed))
      setProfileMaintenanceOpen(false)
      await load(rootId)
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setBusy(false); setBusyAction('')
    }
  }, [load, locale, selectedRoot, t.operationFailed, t.productProfile])

  const openUnderstandingTarget = React.useCallback(() => {
    const currentVersionId = stringValue(selectedProfile?.['superBomVersionId'])
    setUnderstandingTargetId(currentVersionId || (superBomTargets.length === 1 ? stringValue(superBomTargets[0]['versionId']) : ''))
    setUnderstandingTargetOpen(true)
  }, [selectedProfile, superBomTargets])

  const toggleSidebar = React.useCallback(() => {
    setSidebarCollapsed((current) => {
      const next = !current
      storeSidebarCollapsed(next)
      return next
    })
  }, [])

  return <TooltipProvider><div className="flex h-full min-h-0 flex-col bg-background text-foreground">
    <div className="flex min-h-12 shrink-0 items-center gap-2 border-b px-3 whitespace-nowrap">
      <div className="mr-2 min-w-0"><strong className="block truncate text-sm">{t.title}</strong><span className="block max-w-[520px] truncate text-xs text-muted-foreground">{t.description}</span></div>
      <div className="relative ml-auto w-64"><Icon icon={Search01Icon} className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground"/><Input className="pl-8" value={rootSearch} onChange={(event) => setRootSearch(event.target.value)} placeholder={t.search} aria-label={t.search}/></div>
      <TextAction label={t.downloadTemplate} variant="outline" size="sm" disabled={busy} onClick={() => void downloadTemplate()}>{busyAction === 'download_material_excel_template' ? <Icon icon={RefreshCwIcon} className="size-4 animate-spin"/> : <Icon icon={Download01Icon} className="size-4"/>}{t.downloadTemplate}</TextAction>
      <TextAction label={t.import} size="sm" onClick={() => { setError(''); setImportFile(undefined); setImportPreview(undefined); setImportOpen(true) }} disabled={busy}><Icon icon={Upload01Icon} className="size-4"/>{t.import}</TextAction>
      <IconAction label={t.index} disabled={busy || !selectedRootId} onClick={() => {
        if (!knowledgebaseIds[0]) { setError(t.noKnowledgebase); return }
        void run('index_imported_boms_to_knowledgebase', { knowledgebaseId: knowledgebaseIds[0], rootIds: [selectedRootId] })
      }}><Icon icon={DatabaseIcon} className="size-4"/></IconAction>
      <IconAction label={t.refresh} disabled={busy} onClick={() => void run('refresh')}><Icon icon={RefreshCwIcon} className={`size-4 ${busy ? 'animate-spin' : ''}`}/></IconAction>
    </div>
    {error && <div className="mx-3 mt-2 flex shrink-0 items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert"><Icon icon={Alert02Icon} className="size-4"/>{error}</div>}
    <div className={`grid min-h-0 flex-1 transition-[grid-template-columns] duration-200 ${sidebarCollapsed ? 'grid-cols-[56px_minmax(0,1fr)]' : 'grid-cols-[320px_minmax(0,1fr)]'}`}>
      <aside className="flex min-h-0 min-w-0 flex-col overflow-hidden border-r bg-card/30">
        <div className={`flex h-11 shrink-0 items-center border-b ${sidebarCollapsed ? 'justify-center px-1' : 'gap-2 px-3'}`}>
          {!sidebarCollapsed && <><strong className="min-w-0 flex-1 truncate text-sm">{t.libraryList}</strong><Badge variant="secondary" className="shrink-0">{visibleRoots.length}</Badge></>}
          <IconAction label={sidebarCollapsed ? t.expandList : t.collapseList} onClick={toggleSidebar}>
            {sidebarCollapsed ? <Icon icon={PanelLeftOpenIcon} className="size-4"/> : <Icon icon={PanelLeftCloseIcon} className="size-4"/>}
          </IconAction>
        </div>
        <ScrollArea className="min-h-0 flex-1"><div className={sidebarCollapsed ? 'p-1' : 'p-2'}>
        {visibleRoots.length ? visibleRoots.map((root) => {
          const id = stringValue(root['id'])
          const aiProfile = objectValue(root['aiProfile'])
          const aiStatus = stringValue(aiProfile?.['status'])
          const rootLabel = [stringValue(root['itemNumber']), stringValue(root['chineseDescription']) || stringValue(root['name'])].filter(Boolean).join(' · ')
          const selectRoot = () => { setBusy(true); setBusyAction(`load:${id}`); setError(''); load(id).catch((cause) => setError(errorText(cause))).finally(() => { setBusy(false); setBusyAction('') }) }
          if (sidebarCollapsed) return <Tooltip key={id}><TooltipTrigger asChild><Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={rootLabel}
            aria-pressed={id === selectedRootId}
            onClick={selectRoot}
            className="pbom-root-icon mx-auto mb-1 text-foreground hover:text-foreground"
            data-selected={id === selectedRootId}
          ><Icon icon={FileSpreadsheetIcon} className="size-4"/></Button></TooltipTrigger><TooltipContent side="right" className="max-w-sm">{rootLabel}</TooltipContent></Tooltip>
          return <div key={id} className="pbom-root-item mb-1 flex min-w-0 items-stretch overflow-hidden rounded-md border border-transparent transition-colors" data-selected={id === selectedRootId}>
            <Tooltip><TooltipTrigger asChild><Button
              type="button"
              variant="ghost"
              aria-label={rootLabel}
              aria-pressed={id === selectedRootId}
              onClick={selectRoot}
              className="h-auto w-0 min-w-0 flex-1 flex-col items-stretch justify-start overflow-hidden whitespace-normal rounded-md px-3 py-2 text-left font-normal text-foreground hover:bg-transparent hover:text-foreground"
            >
              <span className="flex w-full min-w-0 items-center gap-2"><Icon icon={FileSpreadsheetIcon} className="size-4 shrink-0"/><strong className="min-w-0 flex-1 truncate text-sm">{stringValue(root['itemNumber']) || stringValue(root['name']) || '—'}</strong><Badge className="shrink-0" variant="outline">{stringValue(root['version']) || '—'}</Badge></span>
              <span className="mt-1 block w-full min-w-0 truncate text-xs text-muted-foreground">{stringValue(root['chineseDescription']) || stringValue(root['name']) || '—'}</span>
              <span className="mt-1 flex w-full min-w-0 items-center gap-2 text-[11px] text-muted-foreground"><span className="min-w-0 flex-1 truncate">{stringValue(root['sourceFileName']) || 'ERP'}</span><AiStatusBadge status={aiStatus} locale={locale}/><span className="shrink-0">{dateText(root['importedAt'], locale)}</span></span>
            </Button></TooltipTrigger><TooltipContent className="max-w-sm break-words">{rootLabel}</TooltipContent></Tooltip>
          </div>
        }) : <div className="p-6 text-center text-sm text-muted-foreground">{t.empty}</div>}
      </div></ScrollArea></aside>
      <main className="flex min-h-0 min-w-0 flex-col">
        <Tabs value={detailSection} onValueChange={(value) => setDetailSection(value as DetailSection)} className="flex min-h-0 flex-1 flex-col gap-0">
          <div className="flex h-11 shrink-0 items-center border-b px-3">
            <TabsList variant="line" className="h-10 min-w-0 flex-1 justify-start bg-transparent p-0">
              <TabsTrigger value="structure" className="shrink-0 gap-1.5 rounded-none px-4"><Icon icon={ListTreeIcon} className="size-4"/>{t.structure}<Badge variant="secondary" className="ml-1">{items.length}</Badge></TabsTrigger>
              <TabsTrigger value="profile" className="shrink-0 gap-1.5 rounded-none px-4"><Icon icon={TagsIcon} className="size-4"/>{t.productProfile}<Badge variant="secondary" className="ml-1">{basicAttributes.length}</Badge></TabsTrigger>
              <TabsTrigger value="quickQuotationConfig" className="shrink-0 gap-1.5 rounded-none px-4"><Icon icon={Link02Icon} className="size-4"/>{t.quickQuotationConfig}</TabsTrigger>
            </TabsList>
            <div className="ml-2 shrink-0"><IconAction label={t.delete} disabled={busy || !selectedRootId} destructive onClick={() => setDeleteOpen(true)}><Icon icon={Delete02Icon} className="size-4"/></IconAction></div>
          </div>
          <TabsContent value="structure" className="m-0 min-h-0 flex-1 overflow-hidden"><div className="flex h-full min-h-0 flex-col"><PbomTable items={items.map(toPbomTableItem)} labels={{
            structureLevel: t.level,
            itemNumber: t.itemNo,
            description: t.name,
            quantity: t.quantity,
            unit: t.unit,
            version: t.version,
            material: t.material,
            search: t.searchMaterials,
            empty: t.noMatchingItems,
            resizeColumn: t.resizeColumn,
            sortAscending: t.sortAscending,
            sortDescending: t.sortDescending
          }}/></div></TabsContent>
          <TabsContent value="profile" className="m-0 min-h-0 flex-1 overflow-hidden"><ProductProfileReviewView
            root={selectedRoot}
            profile={selectedProfile}
            locale={locale}
            busy={busy}
            busyAction={busyAction}
            onUnderstand={openUnderstandingTarget}
            onMaintain={() => setProfileMaintenanceOpen(true)}
            onReview={(attributeKeys, decision) => void run('review_imported_bom_profile_attributes', { rootId: selectedRootId, attributeKeys, decision }, selectedRootId)}
            onActivate={() => void run('activate_imported_bom_profile', { rootId: selectedRootId }, selectedRootId)}
          /></TabsContent>
          <TabsContent value="quickQuotationConfig" className="m-0 min-h-0 flex-1 overflow-hidden"><QuickQuotationConfigurationView root={selectedRoot} profile={selectedProfile} locale={locale}/></TabsContent>
        </Tabs>
      </main>
    </div>
    <ImportDialog
      open={importOpen}
      locale={locale}
      busy={busy}
      busyAction={busyAction}
      file={importFile}
      preview={importPreview}
      error={error}
      onOpenChange={(open) => { setImportOpen(open); if (!open) { setImportFile(undefined); setImportPreview(undefined) } }}
      onFileChange={(file) => { setImportFile(file); setImportPreview(undefined) }}
      onPreview={previewImport}
      onImport={commitImport}
    />
    <ProductProfileMaintenanceDialog
      open={profileMaintenanceOpen}
      root={selectedRoot}
      locale={locale}
      busy={busy}
      busyAction={busyAction}
      onOpenChange={setProfileMaintenanceOpen}
      onSave={saveProductProfile}
    />
    <UnderstandingTargetDialog
      open={understandingTargetOpen}
      locale={locale}
      targets={superBomTargets}
      value={understandingTargetId}
      busy={busy}
      onOpenChange={setUnderstandingTargetOpen}
      onValueChange={setUnderstandingTargetId}
      onConfirm={() => { if (selectedRoot) void understandRoot(selectedRoot, understandingTargetId) }}
    />
    <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{t.deleteTitle}</AlertDialogTitle><AlertDialogDescription>{t.deleteDescription}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><Tooltip><TooltipTrigger asChild><AlertDialogCancel aria-label={t.cancel}>{t.cancel}</AlertDialogCancel></TooltipTrigger><TooltipContent>{t.cancel}</TooltipContent></Tooltip><Tooltip><TooltipTrigger asChild><AlertDialogAction aria-label={t.confirmDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { setDeleteOpen(false); void run('delete_material_tree', {}, selectedRootId) }}>{t.confirmDelete}</AlertDialogAction></TooltipTrigger><TooltipContent>{t.confirmDelete}</TooltipContent></Tooltip></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </div></TooltipProvider>
}

function QuickQuotationConfigurationView({ root, profile, locale }: { root?: JsonObject; profile?: JsonObject; locale: Locale }) {
  const t = createRemoteI18n(COPY, locale).messages
  if (!root) return <DetailEmpty icon={<Icon icon={FileSpreadsheetIcon} className="size-8"/>} title={t.noRootSelected}/>
  const attributes = arrayObjects(profile?.['basicAttributes'])
  const roleMappings = arrayObjects(profile?.['componentRows']).filter((row) => stringValue(row['roleKey']))
  const contract = objectValue(profile?.['superBomContract'])
  const target = objectValue(contract?.['target'])
  const validation = objectValue(profile?.['mappingValidation'])
  const missingFeatureKeys = arrayStrings(validation?.['missingFeatureKeys'])
  const missingRoleKeys = arrayStrings(validation?.['missingRoleKeys'])
  const attributesConfigured = numberValue(validation?.['requiredFeatureCount']) > 0 && missingFeatureKeys.length === 0
  const rolesMapped = numberValue(validation?.['requiredRoleCount']) > 0 && missingRoleKeys.length === 0
  const canParticipate = validation?.['complete'] === true
  return <div className="h-full min-h-0 overflow-auto">
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <section className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-start gap-3 border-b p-4">
          <div className={`grid size-9 shrink-0 place-content-center rounded-md ${canParticipate ? 'bg-success/10 text-success' : 'bg-warning/10 text-warning-foreground'}`}>{canParticipate ? <Icon icon={CheckmarkCircle02Icon} className="size-5"/> : <Icon icon={Alert02Icon} className="size-5"/>}</div>
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><strong className="text-sm">{t.configurationOverview}</strong><Badge variant="outline">{t.staticReadiness}</Badge><Badge variant={canParticipate ? 'default' : 'secondary'}>{canParticipate ? t.canParticipate : t.configurationIncomplete}</Badge></div><p className="mt-1 text-xs leading-5 text-muted-foreground">{t.configurationDescription}</p><p className="mt-1 text-xs font-medium">{t.targetSuperBom}: {stringValue(target?.['label']) || '—'}</p></div>
        </div>
        <div className="grid gap-3 p-4 md:grid-cols-2">
          <ReadinessSummary icon={<Icon icon={TagsIcon} className="size-4"/>} title={t.productProfileConfiguration} count={attributes.length} description={t.matchingAttributePurpose} ready={attributesConfigured} readyLabel={t.configured} missingLabel={t.notConfigured}/>
          <ReadinessSummary icon={<Icon icon={GitBranchIcon} className="size-4"/>} title={t.structureRoleConfiguration} count={roleMappings.length} description={t.roleMappingPurpose} ready={rolesMapped} readyLabel={t.mapped} missingLabel={t.notMapped}/>
          {!canParticipate && (missingFeatureKeys.length > 0 || missingRoleKeys.length > 0) && <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-xs leading-5 md:col-span-2">
            {missingFeatureKeys.length > 0 && <div><strong>{t.missingFeatures}:</strong> <span className="font-mono">{missingFeatureKeys.join(', ')}</span></div>}
            {missingRoleKeys.length > 0 && <div><strong>{t.missingRoles}:</strong> <span className="font-mono">{missingRoleKeys.join(', ')}</span></div>}
          </div>}
          <div className="flex items-start gap-3 rounded-md border bg-muted/30 p-3 md:col-span-2" role="note">
            <Icon icon={InfoIcon} className="mt-0.5 size-4 shrink-0 text-muted-foreground"/>
            <div><strong className="block text-xs">{t.runtimeNotRun}</strong><p className="mt-1 text-xs leading-5 text-muted-foreground">{t.runtimeResultLocation}</p></div>
          </div>
        </div>
      </section>

      <RelationshipTableSection title={t.matchContract} count={attributes.length} readyLabel={t.attributeConfigurationReady} missingLabel={t.noBasicAttributes} ready={attributesConfigured}>
        {attributes.length > 0 && <Table variant="sm"><TableHeader><TableRow><TableHead className="whitespace-nowrap">{t.attribute}</TableHead><TableHead className="whitespace-nowrap">{t.attributeKey}</TableHead><TableHead className="whitespace-nowrap">{t.normalizedValue}</TableHead></TableRow></TableHeader><TableBody>{attributes.map((attribute, index) => {
          const key = stringValue(attribute['key'])
          return <TableRow key={`${key}:${index}`}><TableCell className="whitespace-nowrap font-medium">{stringValue(attribute['label']) || key || '—'}</TableCell><TableCell className="whitespace-nowrap font-mono text-xs">{key || '—'}</TableCell><TableCell className="whitespace-nowrap font-mono text-xs">{jsonDisplayValue(attribute['normalizedValue']) || jsonDisplayValue(attribute['value']) || '—'}</TableCell></TableRow>
        })}</TableBody></Table>}
      </RelationshipTableSection>

      <RelationshipTableSection title={t.projectionContract} count={roleMappings.length} readyLabel={t.roleConfigurationReady} missingLabel={t.noRoleMappings} ready={rolesMapped}>
        {roleMappings.length > 0 && <Table variant="sm"><TableHeader><TableRow><TableHead>{t.roleKey}</TableHead><TableHead>{t.assemblyOrRole}</TableHead><TableHead>{t.mappedMaterial}</TableHead><TableHead>{t.cardinality}</TableHead></TableRow></TableHeader><TableBody>{roleMappings.map((row, index) => {
          const roleKey = stringValue(row['roleKey'])
          const role = stringValue(row['materialRole']) || stringValue(row['assemblyNode']) || stringValue(row['partDescription'])
          const material = [stringValue(row['itemNumber']), stringValue(row['partDescription'])].filter(Boolean).join(' · ')
          const repeatable = stringValue(row['roleCardinality']) === 'repeatable'
          return <TableRow key={`${roleKey}:${index}`}><TableCell className="font-mono text-xs">{roleKey}</TableCell><TableCell>{role || '—'}</TableCell><TableCell><span className="font-mono text-xs">{material || '—'}</span></TableCell><TableCell><Badge variant="outline">{repeatable ? t.repeatable : t.single}</Badge></TableCell></TableRow>
        })}</TableBody></Table>}
      </RelationshipTableSection>
    </div>
  </div>
}

function ReadinessSummary({ icon, title, count, description, ready, readyLabel, missingLabel }: { icon: React.ReactNode; title: string; count: number; description: string; ready: boolean; readyLabel: string; missingLabel: string }) {
  return <div className="flex min-w-0 items-start gap-3 rounded-md border bg-background p-3">
    <div className={`grid size-8 shrink-0 place-content-center rounded-md ${ready ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground'}`}>{icon}</div>
    <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><strong className="text-xs">{title}</strong><Badge variant="secondary">{count}</Badge><Badge variant="outline" className="ml-auto gap-1">{ready ? <Icon icon={CheckmarkCircle02Icon} className="size-3"/> : <Icon icon={Alert02Icon} className="size-3"/>}{ready ? readyLabel : missingLabel}</Badge></div><p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p></div>
  </div>
}

function RelationshipTableSection({ title, count, readyLabel, missingLabel, ready, children }: { title: string; count: number; readyLabel: string; missingLabel: string; ready: boolean; children: React.ReactNode }) {
  return <section className="overflow-hidden rounded-lg border bg-card">
    <div className="flex min-h-11 items-center gap-2 border-b px-3"><strong className="text-sm">{title}</strong><Badge variant="secondary">{count}</Badge><Badge variant="outline" className="ml-auto">{ready ? readyLabel : missingLabel}</Badge></div>
    {ready ? <div className="overflow-auto">{children}</div> : <div className="flex items-start gap-2 p-4 text-sm text-muted-foreground"><Icon icon={Alert02Icon} className="mt-0.5 size-4 shrink-0 text-warning-foreground"/><span>{missingLabel}</span></div>}
  </section>
}

function DetailEmpty({ icon, title, description, actions }: { icon: React.ReactNode; title: string; description?: string; actions?: React.ReactNode }) {
  return <div className="flex h-full min-h-64 flex-col items-center justify-center gap-3 p-8 text-center text-muted-foreground"><div className="text-muted-foreground">{icon}</div><strong className="text-sm text-foreground">{title}</strong>{description && <p className="max-w-md text-xs leading-5">{description}</p>}{actions && <div className="mt-1 flex flex-wrap items-center justify-center gap-2">{actions}</div>}</div>
}

function IconAction({ label, children, onClick, disabled, destructive }: { label: string; children: React.ReactNode; onClick: () => void; disabled?: boolean; destructive?: boolean }) {
  return <Tooltip><TooltipTrigger asChild><span className="inline-flex"><Button size="icon-sm" variant={destructive ? 'destructive' : 'outline'} aria-label={label} disabled={disabled} onClick={onClick}>{children}</Button></span></TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>
}

function TextAction({ label, children, ...props }: React.ComponentProps<typeof Button> & { label: string }) {
  return <Tooltip><TooltipTrigger asChild><span className="inline-flex"><Button aria-label={label} {...props}>{children}</Button></span></TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>
}

function AiStatusBadge({ status, locale }: { status: string; locale: Locale }) {
  const t = createRemoteI18n(COPY, locale).messages
  const label = status === 'completed'
    ? t.aiCompleted
    : status === 'failed'
      ? t.aiFailed
      : status === 'dispatched'
        ? t.aiDispatched
        : status === 'requested'
          ? t.aiRequested
          : t.aiNotStarted
  const className = status === 'completed'
    ? 'border-success/40 bg-success/10 text-success'
    : status === 'failed'
      ? 'border-destructive/40 bg-destructive/10 text-destructive'
      : status === 'dispatched' || status === 'requested'
        ? 'border-warning/40 bg-warning/10 text-warning-foreground'
        : ''
  return <Badge variant="outline" className={`max-w-24 truncate text-[10px] ${className}`}>{label}</Badge>
}

function UnderstandingTargetDialog({ open, locale, targets, value, busy, onOpenChange, onValueChange, onConfirm }: {
  open: boolean
  locale: Locale
  targets: JsonObject[]
  value: string
  busy: boolean
  onOpenChange: (open: boolean) => void
  onValueChange: (value: string) => void
  onConfirm: () => void
}) {
  const t = createRemoteI18n(COPY, locale).messages
  return <Dialog open={open} onOpenChange={(nextOpen) => { if (!busy) onOpenChange(nextOpen) }}><DialogContent className="max-w-lg">
    <DialogHeader><DialogTitle>{t.selectTargetTitle}</DialogTitle><DialogDescription>{t.selectTargetDescription}</DialogDescription></DialogHeader>
    {targets.length > 0 ? <div className="space-y-2 py-2"><Label htmlFor="pbom-understanding-target">{t.targetSuperBom}</Label><Select value={value} onValueChange={onValueChange} disabled={busy}>
      <SelectTrigger id="pbom-understanding-target"><SelectValue placeholder={t.targetSuperBom}/></SelectTrigger>
      <SelectContent>{targets.map((target) => {
        const versionId = stringValue(target['versionId'])
        return <SelectItem key={versionId} value={versionId}>{stringValue(target['label']) || versionId}</SelectItem>
      })}</SelectContent>
    </Select></div> : <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm"><Icon icon={Alert02Icon} className="mt-0.5 size-4 shrink-0"/><span>{t.noPublishedTarget}</span></div>}
    <DialogFooter><Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>{t.cancel}</Button><Button className="gap-2" disabled={busy || !value || targets.length === 0} onClick={onConfirm}>{busy ? <Icon icon={RefreshCwIcon} className="size-4 animate-spin"/> : <Icon icon={BotIcon} className="size-4"/>}{t.startMapping}</Button></DialogFooter>
  </DialogContent></Dialog>
}

interface ProfileAttributeDraft {
  id: number
  label: string
  key: string
  value: string
  unit: string
}

function ProductProfileMaintenanceDialog({ open, root, locale, busy, busyAction, onOpenChange, onSave }: {
  open: boolean
  root?: JsonObject
  locale: Locale
  busy: boolean
  busyAction: string
  onOpenChange: (open: boolean) => void
  onSave: (summary: string, attributes: JsonObject[]) => Promise<void>
}) {
  const t = createRemoteI18n(COPY, locale).messages
  const nextId = React.useRef(1)
  const [summary, setSummary] = React.useState('')
  const [attributes, setAttributes] = React.useState<ProfileAttributeDraft[]>([])

  const createAttribute = React.useCallback((): ProfileAttributeDraft => ({
    id: nextId.current++,
    label: '',
    key: '',
    value: '',
    unit: ''
  }), [])

  React.useEffect(() => {
    if (!open) return
    nextId.current = 1
    setSummary('')
    setAttributes([createAttribute()])
  }, [createAttribute, open, root])

  const completeAttributes = attributes.filter((attribute) => attribute.key.trim() && attribute.value.trim())
  const hasIncompleteAttributes = attributes.some((attribute) => {
    const hasAnyValue = Boolean(attribute.label.trim() || attribute.key.trim() || attribute.value.trim() || attribute.unit.trim())
    return hasAnyValue && !(attribute.key.trim() && attribute.value.trim())
  })
  const normalizedKeys = completeAttributes.map((attribute) => attribute.key.trim().toLowerCase())
  const hasDuplicateKeys = new Set(normalizedKeys).size !== normalizedKeys.length
  const isSaving = busyAction === `maintain-profile:${stringValue(root?.['id'])}`
  const canSave = completeAttributes.length > 0 && !hasIncompleteAttributes && !hasDuplicateKeys && !busy
  const rootItemNumber = stringValue(root?.['itemNumber'])
  const rootDescription = stringValue(root?.['chineseDescription']) || stringValue(root?.['name'])
  const rootVersion = stringValue(root?.['version'])

  const updateAttribute = (id: number, field: keyof Omit<ProfileAttributeDraft, 'id'>, value: string) => {
    setAttributes((current) => current.map((attribute) => attribute.id === id ? { ...attribute, [field]: value } : attribute))
  }

  return <Dialog open={open} onOpenChange={(nextOpen) => { if (!busy) onOpenChange(nextOpen) }}><DialogContent className="flex max-h-[min(88vh,760px)] w-[calc(100vw-2rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
    <DialogHeader className="shrink-0 border-b px-4 py-4 pr-12 text-left sm:px-6 sm:py-5 sm:pr-12">
      <DialogTitle>{t.maintainProfileTitle}</DialogTitle>
      <DialogDescription className="max-w-2xl leading-5">{t.maintainProfileDescription}</DialogDescription>
    </DialogHeader>
    <div className="min-h-0 flex-1 space-y-5 overflow-x-hidden overflow-y-auto px-4 py-4 sm:px-6">
      <section className="grid min-w-0 grid-cols-[36px_minmax(0,1fr)] gap-3 rounded-lg border bg-muted/20 p-3">
        <div className="grid size-9 place-content-center rounded-md border bg-background text-muted-foreground"><Icon icon={FileSpreadsheetIcon} className="size-4"/></div>
        <div className="min-w-0">
          <span className="block text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{t.currentPbom}</span>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2"><strong className="min-w-0 truncate text-sm">{rootItemNumber || '—'}</strong><Badge variant="outline" className="shrink-0">{rootVersion || '—'}</Badge></div>
          {rootDescription && <Tooltip><TooltipTrigger asChild><span className="mt-1 block truncate text-xs text-muted-foreground">{rootDescription}</span></TooltipTrigger><TooltipContent className="max-w-md break-words">{rootDescription}</TooltipContent></Tooltip>}
        </div>
      </section>

      <section className="space-y-2">
        <div className="flex items-center gap-2"><Label htmlFor="pbom-profile-summary">{t.profileSummary}</Label><span className="text-[11px] text-muted-foreground">{t.optional}</span></div>
        <Input id="pbom-profile-summary" value={summary} onChange={(event) => setSummary(event.target.value)} placeholder={t.profileSummaryPlaceholder} disabled={busy}/>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2"><Label>{t.basicAttributes}</Label><Badge variant="secondary">{completeAttributes.length}</Badge><Button type="button" size="sm" variant="outline" className="ml-auto gap-1.5" disabled={busy} onClick={() => setAttributes((current) => [...current, createAttribute()])}><Icon icon={Add01Icon} className="size-4"/>{t.addAttribute}</Button></div>
        <div className="space-y-3">
          {attributes.map((attribute, index) => {
            const hasAnyValue = Boolean(attribute.label.trim() || attribute.key.trim() || attribute.value.trim() || attribute.unit.trim())
            const keyInvalid = hasAnyValue && !attribute.key.trim()
            const valueInvalid = hasAnyValue && !attribute.value.trim()
            const keyDuplicated = Boolean(attribute.key.trim()) && normalizedKeys.filter((key) => key === attribute.key.trim().toLowerCase()).length > 1
            return <article key={attribute.id} className="min-w-0 overflow-hidden rounded-lg border bg-card">
              <div className="flex min-h-10 items-center gap-2 border-b bg-muted/20 px-3"><strong className="text-xs">{t.attribute} {index + 1}</strong><Badge variant="outline" className="text-[10px]">{t.required}</Badge><div className="ml-auto"><IconAction label={`${t.delete} ${index + 1}`} disabled={busy || attributes.length === 1} onClick={() => setAttributes((current) => current.filter((item) => item.id !== attribute.id))}><Icon icon={Delete02Icon} className="size-4"/></IconAction></div></div>
              <div className="grid min-w-0 grid-cols-1 gap-3 p-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,.9fr)_minmax(0,.9fr)_minmax(0,1.25fr)_minmax(88px,.55fr)]">
                <div className="min-w-0 space-y-1.5"><Label htmlFor={`pbom-attribute-label-${attribute.id}`} className="text-xs">{t.attributeLabel} <span className="font-normal text-muted-foreground">· {t.optional}</span></Label><Input id={`pbom-attribute-label-${attribute.id}`} className="min-w-0" value={attribute.label} onChange={(event) => updateAttribute(attribute.id, 'label', event.target.value)} placeholder={t.attributeLabel} disabled={busy}/></div>
                <div className="min-w-0 space-y-1.5"><Label htmlFor={`pbom-attribute-key-${attribute.id}`} className="text-xs">{t.attributeKey} <span className="text-destructive">*</span></Label><Input id={`pbom-attribute-key-${attribute.id}`} aria-invalid={keyInvalid || keyDuplicated} className="min-w-0 font-mono" value={attribute.key} onChange={(event) => updateAttribute(attribute.id, 'key', event.target.value)} placeholder={t.attributeKeyPlaceholder} disabled={busy}/></div>
                <div className="min-w-0 space-y-1.5"><Label htmlFor={`pbom-attribute-value-${attribute.id}`} className="text-xs">{t.attributeValue} <span className="text-destructive">*</span></Label><Input id={`pbom-attribute-value-${attribute.id}`} aria-invalid={valueInvalid} className="min-w-0" value={attribute.value} onChange={(event) => updateAttribute(attribute.id, 'value', event.target.value)} placeholder={t.attributeValuePlaceholder} disabled={busy}/></div>
                <div className="min-w-0 space-y-1.5"><Label htmlFor={`pbom-attribute-unit-${attribute.id}`} className="text-xs">{t.unit} <span className="font-normal text-muted-foreground">· {t.optional}</span></Label><Input id={`pbom-attribute-unit-${attribute.id}`} className="min-w-0" value={attribute.unit} onChange={(event) => updateAttribute(attribute.id, 'unit', event.target.value)} placeholder={t.unit} disabled={busy}/></div>
              </div>
            </article>
          })}
        </div>
        <p className={`text-xs leading-5 ${hasDuplicateKeys || hasIncompleteAttributes ? 'text-destructive' : 'text-muted-foreground'}`}>{hasDuplicateKeys ? t.duplicateAttributeKeys : hasIncompleteAttributes || completeAttributes.length === 0 ? t.attributeRequired : `${completeAttributes.length} ${t.attributesReady}`}</p>
      </section>
    </div>
    <DialogFooter className="shrink-0 border-t bg-muted/20 px-4 py-4 sm:px-6"><Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>{t.cancel}</Button><Button type="button" className="gap-2" disabled={!canSave} onClick={() => void onSave(summary.trim(), completeAttributes.map((attribute) => ({
      key: attribute.key.trim(),
      label: attribute.label.trim() || attribute.key.trim(),
      value: attribute.value.trim(),
      normalizedValue: attribute.value.trim(),
      unit: attribute.unit.trim() || undefined,
      source: 'manual',
      status: 'confirmed'
    })))}>{isSaving ? <Icon icon={RefreshCwIcon} className="size-4 animate-spin"/> : <Icon icon={PencilLineIcon} className="size-4"/>}{isSaving ? t.savingProfile : t.saveProfile}</Button></DialogFooter>
  </DialogContent></Dialog>
}

function ImportDialog({
  open,
  locale,
  busy,
  busyAction,
  file,
  preview,
  error,
  onOpenChange,
  onFileChange,
  onPreview,
  onImport
}: {
  open: boolean
  locale: Locale
  busy: boolean
  busyAction: string
  file?: File
  preview?: JsonObject
  error: string
  onOpenChange: (open: boolean) => void
  onFileChange: (file?: File) => void
  onPreview: () => Promise<void>
  onImport: () => Promise<void>
}) {
  const t = createRemoteI18n(COPY, locale).messages
  const root = objectValue(preview?.['root'])
  const duplicate = objectValue(preview?.['duplicate'])
  const errors = arrayStrings(preview?.['errors'])
  const warnings = arrayStrings(preview?.['warnings'])
  const rows = flattenPreviewTree(arrayObjects(preview?.['treePreview'])).slice(0, 50)
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="flex max-h-[88vh] max-w-5xl flex-col overflow-hidden"><DialogHeader><DialogTitle>{t.importTitle}</DialogTitle><DialogDescription>{t.importDescription}</DialogDescription></DialogHeader>
    <div className="flex shrink-0 items-end gap-2"><div className="min-w-0 flex-1 space-y-2"><Label htmlFor="standard-pbom-workbook">{t.workbook}</Label><Input id="standard-pbom-workbook" type="file" accept=".xlsx,.xls" disabled={busy} onChange={(event) => onFileChange(event.target.files?.[0])}/></div><TextAction label={busyAction === 'preview_material_excel' ? t.previewing : t.previewImport} variant="outline" disabled={busy || !file} onClick={() => void onPreview()}>{busyAction === 'preview_material_excel' ? <Icon icon={RefreshCwIcon} className="size-4 animate-spin"/> : <Icon icon={FileSpreadsheetIcon} className="size-4"/>}{busyAction === 'preview_material_excel' ? t.previewing : t.previewImport}</TextAction></div>
    {error && <div className="flex shrink-0 items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert"><Icon icon={Alert02Icon} className="mt-0.5 size-4 shrink-0"/><span>{error}</span></div>}
    {preview && <div className="min-h-0 flex-1 space-y-3 overflow-auto rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2"><strong className="text-sm">{t.previewSummary}</strong><Badge variant="secondary">{t.worksheet}: {stringValue(preview['worksheetName']) || '—'}</Badge><Badge variant="secondary">{t.rowCount}: {numberValue(preview['rowCount'])}</Badge><Badge variant="outline">{t.rootMaterial}: {[stringValue(root?.['itemNumber']), stringValue(root?.['name'])].filter(Boolean).join(' · ') || '—'}</Badge>{duplicate?.['exists'] === true && <Badge variant="destructive">{t.duplicateDetected} · {numberValue(duplicate['replacedItemCount'])}</Badge>}{preview['canCommit'] === true && <Badge className="gap-1"><Icon icon={CheckmarkCircle02Icon} className="size-3"/>{t.confirmImport}</Badge>}</div>
      {errors.length > 0 && <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-sm text-destructive"><strong>{t.errors}</strong><ul className="mt-1 list-disc pl-5">{errors.map((message, index) => <li key={`${message}:${index}`}>{message}</li>)}</ul></div>}
      {warnings.length > 0 && <div className="rounded-md border border-warning/40 bg-warning/10 p-2 text-sm"><strong>{t.warnings}</strong><ul className="mt-1 list-disc pl-5">{warnings.map((message, index) => <li key={`${message}:${index}`}>{message}</li>)}</ul></div>}
      <div><div className="mb-2 text-sm font-medium">{t.treePreview}</div><div className="max-h-80 overflow-auto rounded-md border"><Table variant="sm"><TableHeader className="sticky top-0 z-10 bg-background"><TableRow><TableHead className="whitespace-nowrap">{t.level}</TableHead><TableHead className="whitespace-nowrap">{t.itemNo}</TableHead><TableHead className="whitespace-nowrap">{t.name}</TableHead><TableHead className="whitespace-nowrap">{t.quantity}</TableHead><TableHead className="whitespace-nowrap">{t.unit}</TableHead><TableHead className="whitespace-nowrap">{t.version}</TableHead></TableRow></TableHeader><TableBody>{rows.map((item, index) => { const description = stringValue(item['chineseDescription']) || stringValue(item['name']) || '—'; return <TableRow key={`${numberValue(item['rowIndex'])}:${index}`}><TableCell className="whitespace-nowrap tabular-nums">{numberValue(item['structureLevel'])}</TableCell><TableCell className="whitespace-nowrap font-mono"><span style={{ paddingLeft: `${Math.max(0, numberValue(item['structureLevel']) - 1) * 12}px` }}>{stringValue(item['itemNumber']) || '—'}</span></TableCell><TableCell className="max-w-96 whitespace-nowrap"><Tooltip><TooltipTrigger asChild><span className="block truncate">{description}</span></TooltipTrigger><TooltipContent className="max-w-md">{description}</TooltipContent></Tooltip></TableCell><TableCell className="whitespace-nowrap">{stringValue(item['quantity']) || '—'}</TableCell><TableCell className="whitespace-nowrap">{stringValue(item['unit']) || '—'}</TableCell><TableCell className="whitespace-nowrap">{stringValue(item['version']) || '—'}</TableCell></TableRow> })}</TableBody></Table></div></div>
    </div>}
    <DialogFooter className="shrink-0"><TextAction label={t.cancel} variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>{t.cancel}</TextAction><TextAction label={busyAction === 'commit_material_excel' ? t.importing : t.confirmImport} disabled={busy || !file || preview?.['canCommit'] !== true} onClick={() => void onImport()}>{busyAction === 'commit_material_excel' ? <Icon icon={RefreshCwIcon} className="size-4 animate-spin"/> : <Icon icon={Upload01Icon} className="size-4"/>}{busyAction === 'commit_material_excel' ? t.importing : t.confirmImport}</TextAction></DialogFooter>
  </DialogContent></Dialog>
}

function responseRoot(response: HostMessage): JsonObject { return objectValue(response['result']) ?? objectValue(response['data']) ?? objectValue(response['payload']) ?? response }
function actionErrorMessage(result: JsonObject, locale: Locale, fallback: string): string { const data = objectValue(result['data']); return localizedValue(data?.['errorMessage'], locale) || localizedValue(result['message'], locale) || stringValue(data?.['error']) || fallback }
function objectValue(value: JsonValue | undefined): JsonObject | undefined { return isObject(value) ? value : undefined }
function arrayObjects(value: JsonValue | undefined): JsonObject[] { return Array.isArray(value) ? value.filter(isObject) : [] }
function arrayStrings(value: JsonValue | undefined): string[] { return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [] }
function flattenPreviewTree(nodes: JsonObject[]): JsonObject[] { return nodes.flatMap((node) => [node, ...flattenPreviewTree(arrayObjects(node['children']))]) }
function toPbomTableItem(item: JsonObject): PbomTableItem { return { id: stringValue(item['id']), structureLevel: numberValue(item['structureLevel']), itemNumber: stringValue(item['itemNumber']), name: stringValue(item['name']), chineseDescription: stringValue(item['chineseDescription']), quantity: stringValue(item['quantity']), unit: stringValue(item['unit']), version: stringValue(item['version']), material: stringValue(item['material']), sizeOrDimension: stringValue(item['sizeOrDimension']) } }
function stringValue(value: JsonValue | undefined): string { return typeof value === 'string' ? value : '' }
function numberValue(value: JsonValue | undefined): number { return typeof value === 'number' && Number.isFinite(value) ? value : Number(value) || 0 }
function errorText(error: unknown): string { return error instanceof Error ? error.message : 'Unknown error' }
const normalizeLocale = normalizeRemoteLocale
function localizedMessage(value: JsonValue | undefined, locale: Locale): string { return pickLocalizedText(value, locale) }
function localizedValue(value: JsonValue | undefined, locale: Locale): string { return stringValue(value) || localizedMessage(value, locale) }
function dateText(value: JsonValue | undefined, locale: Locale): string { const text = stringValue(value); return text ? formatRemoteDate(text, locale) : '—' }
function jsonDisplayValue(value: JsonValue | undefined): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map((item) => jsonDisplayValue(item)).filter(Boolean).join(', ')
  return value ? JSON.stringify(value) : ''
}
const pbomLibraryPreferences = createSandboxMemoryStorage()

function readStoredSidebarCollapsed(): boolean {
  return pbomLibraryPreferences.getItem<string>(PBOM_LIBRARY_SIDEBAR_STORAGE_KEY) === '1'
}

function storeSidebarCollapsed(collapsed: boolean): void {
  pbomLibraryPreferences.setItem(PBOM_LIBRARY_SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0')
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
  applyHostThemeTokenFallback(object)
  installShadcnThemeVars({ density: stringValue(object?.['density']) === 'compact' ? 'compact' : 'default' })
}

function applyHostThemeTokenFallback(theme: JsonObject | undefined): void {
  const tokens = objectValue(theme?.['tokens'])
  if (!tokens) return
  Object.entries(HOST_THEME_TOKEN_MAP).forEach(([token, cssVariable]) => {
    const value = tokens[token]
    if (typeof value === 'string' && value.trim()) {
      document.documentElement.style.setProperty(cssVariable, value.trim())
    }
  })
}

createRoot(document.getElementById('root')!).render(<App/>)
