import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icon,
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
  Textarea
} from '@xpert-ai/shadcn-ui'
import { applyRemoteComponentTheme } from '@xpert-ai/shadcn-ui/theme'
import {
  Add01Icon,
  Alert02Icon,
  Agreement01Icon,
  Analytics01Icon,
  ArrowRight01Icon,
  BalanceScaleIcon,
  BookOpen01Icon,
  ChartColumnIcon,
  DashboardSquare01Icon,
  FileAddIcon,
  Folder01Icon,
  Invoice03Icon,
  PackageIcon,
  Refresh01Icon,
  ShoppingBasket01Icon,
  Task01Icon,
  TruckIcon,
  WorkflowCircle06Icon
} from '@hugeicons/core-free-icons'

type ModuleKey =
  | 'overview'
  | 'requests'
  | 'sourcing'
  | 'agreements'
  | 'orders'
  | 'receiving'
  | 'invoicing'
  | 'finance'
  | 'exceptions'
  | 'evidence'
  | 'analytics'

type RemoteContext = {
  payload?: any
  initialQuery?: { selectionId?: string; parameters?: Record<string, unknown> }
  runtimeScope?: {
    projectId?: string | null
    conversationId?: string | null
    project?: { id: string; name: string; status?: string | null } | null
  }
  theme?: any
  locale?: string
}

type RemoteDebugConfig = { enabled: boolean; production?: boolean }

const CHANNEL = 'xpertai.remote_component'
const VERSION = 1
const PURCHASE_VIEW_KEY = 'purchase__workbench'
let instanceId: string | null = null
let requestSequence = 0
const pending = new Map<string, { resolve: (value: any) => void; reject: (reason?: unknown) => void }>()
let debugEnabled = false

function configureRemoteDebug(next?: Partial<RemoteDebugConfig>) {
  debugEnabled = next?.enabled === true
}

function redactDebugData(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !/token|secret|password|credential|tenantId|organizationId/i.test(key))
      .slice(0, 20)
  )
}

function createPluginDebugLogger(namespace: string) {
  return {
    debug(event: string, data?: unknown) {
      if (debugEnabled) console.debug(`[${namespace}] ${event}`, redactDebugData(data))
    },
    warn(event: string, data?: unknown) {
      console.warn(`[${namespace}] ${event}`, redactDebugData(data))
    }
  }
}

const debugLogger = createPluginDebugLogger('purchase.remote')

function post(type: string, body: Record<string, unknown> = {}, transfer?: Transferable[]) {
  if (!instanceId && type !== 'ready') return
  debugLogger.debug('post', { type, hasRequestId: typeof body.requestId === 'string' })
  window.parent.postMessage({ channel: CHANNEL, protocolVersion: VERSION, instanceId, type, ...body }, '*', transfer ?? [])
}

function request(type: string, body: Record<string, unknown> = {}, transfer?: Transferable[]) {
  const requestId = String(++requestSequence)
  return new Promise<any>((resolve, reject) => {
    pending.set(requestId, { resolve, reject })
    post(type, { requestId, ...body }, transfer)
    window.setTimeout(() => {
      const item = pending.get(requestId)
      if (!item) return
      pending.delete(requestId)
      debugLogger.warn('request_timeout', { type, requestId })
      item.reject(new Error('请求超时'))
    }, 30000)
  })
}

function responsePayload(response: any) {
  if (!response || typeof response !== 'object') return response
  return response.data ?? response.result ?? response.payload ?? response
}

function resolveMessage(value: any) {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object') return value.zh_Hans ?? value.zhHans ?? value.en_US ?? value.enUs ?? value.message ?? ''
  return ''
}

function display(value: unknown, fallback = '—') {
  if (value === null || value === undefined || value === '') return fallback
  return String(value)
}

function formatDate(value: unknown) {
  if (!value) return '—'
  const date = new Date(String(value))
  return Number.isNaN(date.getTime()) ? display(value) : new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' }).format(date)
}

function formatMoney(value: unknown) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'number') return `¥${value.toLocaleString('zh-CN')}`
  const text = String(value).trim()
  return text ? (text.includes('¥') || text.includes('￥') ? text : `¥${text}`) : '—'
}

function normalizeCase(item: any) {
  const source = item?.case ?? item ?? {}
  return {
    id: source.id ?? source.caseId ?? item?.id,
    title: source.title ?? source.name ?? '未命名采购申请',
    purchaseNo: source.purchaseNo ?? source.requestNo ?? source.caseNo ?? '待编号',
    status: source.status ?? 'draft',
    applicant: source.applicant ?? source.requesterName ?? '未指定',
    department: source.department ?? '未指定部门',
    budgetAmount: source.budgetAmount ?? source.budget ?? '',
    expectedDeliveryDate: source.expectedDeliveryDate ?? source.requiredBy,
    recommendedSupplier: source.recommendedSupplier ?? source.supplierName ?? '',
    updatedAt: source.updatedAt ?? source.createdAt,
    projectId: source.projectId,
    xpertId: source.xpertId
  }
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    draft: '草稿',
    submitted: '待审核',
    in_review: '审核中',
    approved: '已批准',
    rejected: '已驳回',
    cancelled: '已取消',
    converted_to_rfq: '已转询价',
    pending_approval: '待审批',
    issued: '已发出',
    received: '已收货'
  }
  return (labels[status] ?? status) || '待处理'
}

function statusTone(status: string) {
  if (['approved', 'issued', 'received'].includes(status)) return 'success'
  if (['rejected', 'cancelled'].includes(status)) return 'danger'
  if (['in_review', 'pending_approval', 'converted_to_rfq'].includes(status)) return 'accent'
  return 'warning'
}

const fallbackModules: Array<any> = [
  ['requests', '采购申请', '需求、预算、交期与申请审批', 'file-add', 'available'],
  ['sourcing', '询价与比价', 'RFQ、供应商报价、比较与定标建议', 'scales', 'available'],
  ['agreements', '采购协议', '框架协议、价格表和有效期', 'agreement', 'projection'],
  ['orders', '采购订单', '订单承诺、审批、变更和关闭', 'package', 'available'],
  ['receiving', '收货与质量', '收货、差异、退货和质量检查交接', 'truck', 'projection'],
  ['invoicing', '发票匹配', '二单/三单匹配和发票异常', 'invoice', 'projection'],
  ['finance', 'Finance 交接', 'Posting Preview、审批和总账交接', 'ledger', 'available'],
  ['exceptions', '异常中心', '缺证据、版本冲突、价格和数量差异', 'alert', 'projection'],
  ['evidence', '证据与审计', '源文件、审批、Agent 输出和事件链', 'folder', 'projection'],
  ['analytics', '采购分析', '支出、承诺、交付和供应商绩效', 'chart', 'projection']
].map(([key, zh_Hans, description, icon, status]) => ({ key, title: { zh_Hans }, description: { zh_Hans }, icon, status }))

const fallbackScenarios: Array<any> = [
  ['request-to-rfq', '采购申请转询价', 'requests', 'sourcing', '确认需求、预算和供应商范围', '生成 RFQ 草稿，保留人工发送权'],
  ['rfq-to-award', '询价比价到定标', 'sourcing', 'orders', '接受或退回 Assistant 定标建议', '输出受版本约束的定标建议'],
  ['award-to-order', '定标到采购订单', 'sourcing', 'orders', '批准订单金额、条款和交付地址', '准备订单草稿，不自动发给供应商'],
  ['order-to-receipt', '订单到收货', 'orders', 'receiving', '确认收货数量、质量和差异处理', '向库存与仓储应用发起只读交接'],
  ['order-to-invoice', '订单到发票匹配', 'orders', 'invoicing', '处理价格、数量、税额和容差异常', '准备匹配结果，不自动批准发票'],
  ['invoice-to-finance', '发票匹配到 Finance', 'invoicing', 'finance', 'Finance 审批 Posting Preview 并过账', '生成 Posting Preview，不自动过账或付款']
].map(([key, zh_Hans, from, to, humanDecision, currentBoundary]) => ({
  key,
  title: { zh_Hans },
  from,
  to,
  humanDecision,
  currentBoundary
}))

const iconMap: Record<string, any> = {
  overview: DashboardSquare01Icon,
  'file-add': FileAddIcon,
  scales: BalanceScaleIcon,
  agreement: Agreement01Icon,
  package: PackageIcon,
  truck: TruckIcon,
  invoice: Invoice03Icon,
  ledger: BookOpen01Icon,
  alert: Alert02Icon,
  folder: Folder01Icon,
  chart: ChartColumnIcon,
  workflow: WorkflowCircle06Icon,
  cart: ShoppingBasket01Icon
}

const moduleLabels: Record<ModuleKey, string> = {
  overview: '采购工作台',
  requests: '采购申请',
  sourcing: '询价与比价',
  agreements: '采购协议',
  orders: '采购订单',
  receiving: '收货与质量',
  invoicing: '发票匹配',
  finance: 'Finance 交接',
  exceptions: '异常中心',
  evidence: '证据与审计',
  analytics: '采购分析'
}

const moduleDescriptions: Record<ModuleKey, string> = {
  overview: '采购申请、寻源、订单和跨应用交接的业务入口。',
  requests: '确认采购需求、预算、交期和申请证据。',
  sourcing: '对比供应商报价、条款、交期与风险，准备定标建议。',
  agreements: '查看框架协议、供应商价格和有效期约束。',
  orders: '跟踪已批准定标结果的订单承诺、交付和收货。',
  receiving: '查看收货、质量检查和 Inventory 交接状态。',
  invoicing: '核对订单、收货和发票，保留三单匹配结果。',
  finance: '准备受控的 Finance Posting Preview，最终过账仍由 Finance 负责。',
  exceptions: '集中处理证据缺失、版本冲突和业务差异。',
  evidence: '查看源文件、审批记录、Agent 输出和事件链。',
  analytics: '查看支出、承诺、交付和供应商表现的指标口径。'
}

const sidebarGroups: Array<{ title: string; keys: ModuleKey[] }> = [
  { title: '工作区', keys: ['overview'] },
  { title: '采购流程', keys: ['requests', 'sourcing', 'agreements', 'orders', 'receiving', 'invoicing'] },
  { title: '交接与治理', keys: ['finance', 'exceptions', 'evidence'] },
  { title: '分析', keys: ['analytics'] }
]

function IconGlyph({ name, size = 17 }: { name: string; size?: number }) {
  return <Icon icon={iconMap[name] ?? DashboardSquare01Icon} size={size} aria-hidden="true" />
}

function Section({ title, description, actions, children, className = '' }: { title: string; description?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`pp-section ${className}`}>
      <header className="pp-section-head">
        <div>
          <h3>{title}</h3>
          {description && <p>{description}</p>}
        </div>
        {actions && <div className="pp-section-actions">{actions}</div>}
      </header>
      <div className="pp-divider" />
      <div className="pp-section-content">{children}</div>
    </section>
  )
}

function Metric({ label, value, hint }: { label: string; value: unknown; hint?: string }) {
  return (
    <div className="pp-metric">
      <span>{label}</span>
      <strong>{display(value, '0')}</strong>
      {hint && <small>{hint}</small>}
    </div>
  )
}

function Status({ value }: { value: string }) {
  return <span className={`pp-status pp-status-${statusTone(value)}`}>{statusLabel(value)}</span>
}

function EmptyState({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="pp-empty" role="status">
      <strong>{title}</strong>
      <span>{description}</span>
      {action}
    </div>
  )
}

function PlatformPipelineCard({ pipeline, selected, onOpen }: { pipeline: any; selected: any; onOpen: (projectId?: string) => void }) {
  return (
    <Section
      title="Xpert 项目流水线"
      description="流程执行、等待、重试、取消和运行历史由 Xpert Platform 提供。Purchase App 仅保留业务入口和交接事实。"
      className="pp-platform-section"
      actions={<span className="pp-boundary">平台执行 · 只读入口</span>}
    >
      <div className="pp-platform-row">
        <div className="pp-platform-icon"><IconGlyph name="workflow" size={22} /></div>
        <div className="pp-platform-copy">
          <strong>{pipeline?.sopKey ?? 'purchase.quote_to_ledger@1'}</strong>
          <span>{pipeline?.description?.zh_Hans ?? '从询价比价到 Finance Posting Preview 的平台流水线。'}</span>
          <small>项目类型 · {pipeline?.projectTypeKey ?? 'procurement-case'} · 导航目标 · Xpert 项目流程</small>
        </div>
        <Button variant="outline" size="sm" disabled={!selected?.projectId} onClick={() => onOpen(selected?.projectId)}>
          打开 Xpert 项目流程 <Icon icon={ArrowRight01Icon} />
        </Button>
      </div>
      {!selected?.projectId && <p className="pp-inline-note">选择一条绑定项目的采购申请后，可以打开 Xpert 原生项目流水线。</p>}
    </Section>
  )
}

function ProjectSwitcher({
  projectId,
  projects,
  busy,
  onChange,
  onCreate
}: {
  projectId?: string | null
  projects: Array<{ id: string; label: string }>
  busy: boolean
  onChange: (projectId: string) => void
  onCreate: () => void
}) {
  return (
    <div className="pp-project-controls" aria-label="采购项目上下文">
      <span className="pp-project-label">采购项目</span>
      <Select value={projectId ?? ''} onValueChange={onChange} disabled={busy || projects.length === 0}>
        <SelectTrigger className="pp-project-select" size="sm" aria-label="切换采购项目">
          <SelectValue placeholder="选择采购项目" />
        </SelectTrigger>
        <SelectContent position="popper" align="end">
          {projects.map((project) => <SelectItem key={project.id} value={project.id}>{project.label}</SelectItem>)}
        </SelectContent>
      </Select>
      <Button variant="outline" size="sm" disabled={busy} onClick={onCreate}>
        <Icon icon={Add01Icon} />
        新建项目
      </Button>
    </div>
  )
}

export function PurchaseRemoteApp() {
  const [context, setContext] = useState<RemoteContext | null>(null)
  const [data, setData] = useState<any>(null)
  const [activeNav, setActiveNav] = useState<ModuleKey>('overview')
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [draftOpen, setDraftOpen] = useState(false)
  const [draft, setDraft] = useState({ title: '', purchaseNo: '', applicant: '', department: '', budgetAmount: '', expectedDeliveryDate: '', description: '' })
  const contextRef = useRef<RemoteContext | null>(null)
  const selectedRef = useRef<string | null>(null)

  const applyTheme = (theme: any, locale?: string) => {
    try {
      // Apply the host theme bridge on every init so shared Shadcn primitives,
      // including Dialog and Select, use the platform tokens and mode.
      const resolvedLocale = locale || contextRef.current?.locale || document.documentElement.lang || 'en_US'
      applyRemoteComponentTheme(resolvedLocale, theme)
      try {
        if (window.XpertRemoteUI?.applyTheme) window.XpertRemoteUI.applyTheme(theme)
      } catch {
        // The shared bridge remains authoritative when an optional host callback fails.
      }
    } catch {
      // A degraded host can still render the business View with the local semantic fallback.
    }
  }

  useEffect(() => {
    const setRemoteContext = (next: RemoteContext) => {
      contextRef.current = next
      setContext(next)
      setData(next.payload ?? null)
      applyTheme(next.theme, next.locale)
      const initialCaseId = next.initialQuery?.selectionId ?? null
      selectedRef.current = initialCaseId
      setSelectedCaseId(initialCaseId)
      setActiveNav(initialCaseId ? 'requests' : 'overview')
    }
    ;(window as any).__purchaseSetContext = setRemoteContext
    ;(window as any).__purchaseHandleHostEvent = (event: any) => {
      if (event?.type === 'view.context.changed' && event.data?.runtimeScope) {
        const current = contextRef.current
        if (current) {
          // The host keeps the iframe document alive while switching the Xpert
          // project. Update the effective scope before reloading so the Select
          // value and the provider query move together.
          setRemoteContext({
            ...current,
            initialQuery: { ...current.initialQuery, selectionId: undefined },
            runtimeScope: { ...current.runtimeScope, ...event.data.runtimeScope }
          })
          selectedRef.current = null
          setSelectedCaseId(null)
          setActiveNav('overview')
          void reload(null, true)
        }
        return
      }
      void reload(undefined, true)
    }
    const listener = (event: MessageEvent) => {
      const message = event.data
      if (!message || message.channel !== CHANNEL || message.protocolVersion !== VERSION) return
      if (message.type === 'init') {
        if (event.source !== window.parent || typeof message.instanceId !== 'string') return
        instanceId = message.instanceId
        configureRemoteDebug(message.debug)
        debugLogger.debug('init', { locale: message.locale, hasPayload: Boolean(message.payload) })
        applyTheme(message.theme, message.locale)
        setRemoteContext({
          payload: message.payload,
          initialQuery: message.initialQuery,
          runtimeScope: message.runtimeScope,
          theme: message.theme,
          locale: message.locale
        })
        // The host may reuse a cached payload when the View is mounted inside
        // an already selected Xpert Project. Fetch the current project-scoped
        // data once after initialization so the selector and business facts
        // are rendered from the same authoritative response on first paint.
        window.setTimeout(() => void reload(null, true), 0)
        window.setTimeout(reportResize, 0)
        return
      }
      if (message.instanceId !== instanceId) return
      if (message.type === 'hostEvent') {
        debugLogger.debug('host_event', { eventType: message.event?.type })
        ;(window as any).__purchaseHandleHostEvent?.(message.event)
        return
      }
      if (message.requestId && pending.has(message.requestId)) {
        const item = pending.get(message.requestId)!
        pending.delete(message.requestId)
        if (message.type === 'error') item.reject(new Error(message.message || '远程请求失败'))
        else item.resolve(message)
      }
    }
    window.addEventListener('message', listener)
    post('ready')
    return () => {
      window.removeEventListener('message', listener)
      ;(window as any).__purchaseSetContext = undefined
      ;(window as any).__purchaseHandleHostEvent = undefined
    }
  }, [])

  useEffect(() => {
    selectedRef.current = selectedCaseId
  }, [selectedCaseId])

  useEffect(() => {
    reportResize()
  }, [data, activeNav, selectedCaseId, busy, draftOpen])

  async function reload(nextCaseId?: string | null, silent = false) {
    if (!contextRef.current) return null
    const caseId = nextCaseId === undefined ? selectedRef.current : nextCaseId
    if (!silent) setBusy(true)
    try {
      const response = await request('requestData', { query: { page: 1, pageSize: 50, parameters: caseId ? { caseId } : {} } })
      const nextData = responsePayload(response) ?? null
      setData(nextData)
      return nextData
    } catch (error) {
      if (!silent) post('notify', { level: 'error', message: error instanceof Error ? error.message : '请求失败，请稍后重试' })
      return null
    } finally {
      if (!silent) setBusy(false)
    }
  }

  async function runAction(actionKey: string, input: Record<string, unknown> = {}) {
    if (busy) return null
    setBusy(true)
    try {
      const caseId = selectedRef.current
      const response = await request('executeAction', {
        actionKey,
        targetId: caseId,
        input: { ...input, ...(caseId ? { caseId } : {}) },
        parameters: caseId ? { caseId } : {}
      })
      const result = responsePayload(response)
      if (result?.success === false) throw new Error(resolveMessage(result.message) || '操作失败')
      post('notify', { level: 'success', message: resolveMessage(result?.message) || '操作已完成' })
      await reload(undefined, true)
      return result
    } catch (error) {
      post('notify', { level: 'error', message: resolveMessage(error instanceof Error ? error.message : error) || '操作失败' })
      return null
    } finally {
      setBusy(false)
    }
  }

  async function createRequest(event: FormEvent) {
    event.preventDefault()
    if (!draft.title.trim() || !draft.purchaseNo.trim()) {
      post('notify', { level: 'error', message: '请填写采购申请主题和申请编号' })
      return
    }
    const result = await runAction('create_comparison_case', draft)
    if (result) {
      const created = result.data ?? result
      setDraftOpen(false)
      setDraft({ title: '', purchaseNo: '', applicant: '', department: '', budgetAmount: '', expectedDeliveryDate: '', description: '' })
      setActiveNav('requests')
      if (created.projectId) {
        selectedRef.current = created.id ?? null
        setSelectedCaseId(created.id ?? null)
        await openCreatedProject(created.projectId)
      }
    }
  }

  async function openCase(caseId: string) {
    selectedRef.current = caseId
    setSelectedCaseId(caseId)
    setActiveNav('requests')
    await reload(caseId)
  }

  async function openPipeline(projectId?: string) {
    if (!projectId) {
      post('notify', { level: 'error', message: '当前采购申请还没有绑定 Project' })
      return
    }
    try {
      const response = await request('invokeClientCommand', {
        commandKey: 'workbench.navigation.open',
        payload: { target: 'project.pipelines', projectId }
      })
      const result = responsePayload(response)
      if (result?.success === false) throw new Error(resolveMessage(result.message) || '打开项目流程失败')
    } catch (error) {
      post('notify', { level: 'error', message: resolveMessage(error instanceof Error ? error.message : error) || '打开项目流程失败' })
    }
  }

  async function switchProject(nextProjectId: string) {
    if (!nextProjectId) return
    try {
      const response = await request('invokeClientCommand', {
        commandKey: 'workbench.navigation.open',
        payload: { target: 'assistant.project', projectId: nextProjectId, viewKey: PURCHASE_VIEW_KEY }
      })
      const result = responsePayload(response)
      if (result?.success === false) throw new Error(resolveMessage(result.message) || '切换采购项目失败')
    } catch (error) {
      post('notify', { level: 'error', message: resolveMessage(error instanceof Error ? error.message : error) || '切换采购项目失败' })
    }
  }

  function createProject() {
    setActiveNav('requests')
    setDraftOpen(true)
  }

  async function openCreatedProject(projectId?: string) {
    if (!projectId) return
    try {
      const response = await request('invokeClientCommand', {
        commandKey: 'workbench.project.create_from_app',
        payload: { projectId }
      })
      const result = responsePayload(response)
      if (result?.success === false) throw new Error(resolveMessage(result.message) || '无法打开新建采购项目')
    } catch (error) {
      post('notify', { level: 'error', message: resolveMessage(error instanceof Error ? error.message : error) || '无法打开新建采购项目' })
    }
  }

  const items = Array.isArray(data?.items) ? data.items.map(normalizeCase) : []
  const detail = data?.item ?? null
  const detailCase = detail?.case ? normalizeCase(detail.case) : null
  const selected = detailCase ?? items.find((item: any) => item.id === selectedCaseId) ?? null
  const workbench = data?.meta?.workbench ?? { modules: fallbackModules, scenarios: fallbackScenarios }
  const projectId = data?.meta?.projectId ?? data?.projectId ?? context?.runtimeScope?.projectId ?? context?.initialQuery?.parameters?.projectId ?? context?.payload?.projectId ?? null
  const projectOptions = (Array.isArray(data?.meta?.projectOptions) ? data.meta.projectOptions : []).reduce((result: Array<{ id: string; label: string }>, project: any) => {
    if (!project?.id || result.some((item) => item.id === project.id)) return result
    result.push({ id: project.id, label: project.name ?? project.title ?? '采购项目' })
    return result
  }, [])
  const modules = workbench.modules?.length ? workbench.modules : fallbackModules
  const scenarios = workbench.scenarios?.length ? workbench.scenarios : fallbackScenarios
  const pipeline = workbench.platformPipeline
  const pendingCount = items.filter((item: any) => ['submitted', 'in_review', 'pending_approval'].includes(item.status)).length
  const sourcingCount = items.filter((item: any) => item.status === 'converted_to_rfq' || item.recommendedSupplier).length
  const financeCount = selected && ['approved', 'issued', 'received'].includes(selected.status) ? 1 : 0

  const page = useMemo(() => {
    const props = { items, selected, detail, busy, openCase, runAction, openPipeline, setActiveNav, modules, scenarios, pipeline }
    if (activeNav === 'requests') return <RequestsPage {...props} />
    if (activeNav === 'sourcing') return <SourcingPage {...props} />
    if (activeNav === 'agreements') return <ProjectionPage module="agreements" />
    if (activeNav === 'orders') return <OrdersPage {...props} />
    if (activeNav === 'receiving') return <ProjectionPage module="receiving" selected={selected} />
    if (activeNav === 'invoicing') return <ProjectionPage module="invoicing" selected={selected} />
    if (activeNav === 'finance') return <FinancePage {...props} />
    if (activeNav === 'exceptions') return <ExceptionsPage {...props} />
    if (activeNav === 'evidence') return <EvidencePage {...props} />
    if (activeNav === 'analytics') return <AnalyticsPage {...props} />
    return <OverviewPage {...props} pendingCount={pendingCount} sourcingCount={sourcingCount} financeCount={financeCount} />
  }, [activeNav, data, selectedCaseId, busy, draftOpen, modules.length, scenarios.length])

  if (!context) return <div className="pp-loading" role="status">正在连接 Purchase App…</div>

  return (
    <div className="pp-app">
      <aside className="pp-sidebar" aria-label="Purchase App navigation">
        <div className="pp-sidebar-brand">
          <div className="pp-brand"><IconGlyph name="cart" size={19} /></div>
          <span>Purchase <b>&amp; Procurement</b></span>
        </div>
        <nav className="pp-sidebar-nav" aria-label="Purchase App navigation">
          {sidebarGroups.map((group) => (
            <div className="pp-sidebar-group" key={group.title}>
              <h2>{group.title}</h2>
              {group.keys.map((key) => {
                const module = key === 'overview' ? null : modules.find((item: any) => item.key === key) ?? fallbackModules.find((item: any) => item.key === key)
                const title = module?.title?.zh_Hans ?? moduleLabels[key]
                const icon = module?.icon ?? (key === 'overview' ? 'overview' : key)
                const status = module?.status
                return (
                  <Button
                    variant="ghost"
                    size="sm"
                    key={key}
                    className="pp-sidebar-nav-btn"
                    aria-label={title}
                    title={title}
                    aria-current={activeNav === key ? 'page' : undefined}
                    onClick={() => setActiveNav(key)}
                  >
                    <IconGlyph name={icon} size={17} />
                    <span>{title}</span>
                    {status && status !== 'available' && <small>{status === 'projection' ? '跨应用只读' : '规划中'}</small>}
                  </Button>
                )
              })}
            </div>
          ))}
        </nav>
        <div className="pp-sidebar-end">
          <div className="pp-sidebar-pipeline" title="Xpert 项目流水线">
            <IconGlyph name="workflow" size={17} />
            <span>Xpert 项目流水线</span>
          </div>
        </div>
      </aside>
      <main className="pp-shell">
        <header className="pp-header">
          <div className="pp-app-mark"><IconGlyph name="cart" size={19} /></div>
          <div className="pp-header-copy">
            <span>Purchase &amp; Procurement</span>
          </div>
          <ProjectSwitcher projectId={projectId ?? selected?.projectId} projects={projectOptions} busy={busy} onChange={switchProject} onCreate={createProject} />
          <Button variant="ghost" size="icon-sm" aria-label="刷新采购数据" disabled={busy} onClick={() => void reload()}>
            <Icon icon={Refresh01Icon} className={busy ? 'pp-spin' : ''} />
          </Button>
        </header>
        <div className="pp-content">
          <div className="pp-page-heading">
            <div>
              <h2>{moduleLabels[activeNav]}</h2>
              <p>{moduleDescriptions[activeNav]}</p>
            </div>
            <div className="pp-heading-actions">
              {busy && <span className="pp-busy">同步中…</span>}
              {activeNav === 'requests' && <Button size="sm" onClick={() => setDraftOpen(true)}><Icon icon={Add01Icon} /> 新建采购申请</Button>}
            </div>
          </div>
          <Dialog open={draftOpen} onOpenChange={setDraftOpen}>
            <DialogContent className="pp-request-dialog">
              <RequestForm draft={draft} setDraft={setDraft} onSubmit={createRequest} onCancel={() => setDraftOpen(false)} busy={busy} />
            </DialogContent>
          </Dialog>
          {page}
        </div>
      </main>
    </div>
  )
}

function OverviewPage({ items, selected, openCase, setActiveNav, modules, scenarios, pipeline, openPipeline, pendingCount, sourcingCount, financeCount }: any) {
  return (
    <>
      <div className="pp-metrics">
        <Metric label="采购申请" value={items.length} hint={`${pendingCount} 项需要审核`} />
        <Metric label="询价与比价" value={sourcingCount} hint="已进入供应商协作" />
        <Metric label="待审批金额" value="—" hint="需要预算投影" />
        <Metric label="Finance 交接" value={financeCount} hint={selected ? '当前项目可查看回执' : '选择项目查看回执'} />
      </div>
      <Section title="采购协作队列" description="这里展示 Purchase App 拥有的业务事实。平台任务和流水线状态从 Xpert 原生任务中心查看。" actions={<span className="pp-boundary">Purchase 业务事实</span>}>
        {items.length ? <CaseTable items={items.slice(0, 8)} selected={selected} openCase={openCase} /> : <EmptyState title="采购协作队列为空" description="新建采购申请或上传需求单后，业务记录会出现在这里。" />}
      </Section>
      <PlatformPipelineCard pipeline={pipeline} selected={selected} onOpen={openPipeline} />
      <Section title="业务场景与交接" description="每个场景是业务边界和交接条件。执行图、人工等待、重试和历史由 Xpert 项目流水线展示。">
        <div className="pp-scenario-grid">
          {scenarios.map((scenario: any) => <article className="pp-scenario-card" key={scenario.key}>
            <div className="pp-scenario-route"><strong>{scenario.title?.zh_Hans ?? scenario.key}</strong><span>{scenario.from} → {scenario.to}</span></div>
            <p>{scenario.humanDecision}</p>
            <small>{scenario.currentBoundary}</small>
            <Button variant="link" size="sm" onClick={() => setActiveNav(scenario.from)}>打开业务入口 <Icon icon={ArrowRight01Icon} /></Button>
          </article>)}
        </div>
      </Section>
    </>
  )
}

function CaseTable({ items, selected, openCase }: any) {
  return <div className="pp-table-wrap"><Table className="pp-table"><TableHeader><TableRow><TableHead>采购申请</TableHead><TableHead>申请人</TableHead><TableHead>预算</TableHead><TableHead>状态</TableHead><TableHead>更新</TableHead></TableRow></TableHeader><TableBody>
    {items.map((item: any) => <TableRow key={item.id ?? item.purchaseNo} className={selected?.id === item.id ? 'pp-row-selected' : ''} onClick={() => item.id && openCase(item.id)}>
      <TableCell><strong>{item.title}</strong><small>{item.purchaseNo}</small></TableCell><TableCell>{item.applicant}<small>{item.department}</small></TableCell><TableCell>{formatMoney(item.budgetAmount)}</TableCell><TableCell><Status value={item.status} /></TableCell><TableCell>{formatDate(item.updatedAt)}</TableCell>
    </TableRow>)}
  </TableBody></Table></div>
}

function RequestsPage({ items, selected, detail, openCase, setActiveNav }: any) {
  const requirementItems = Array.isArray(detail?.requirementItems) ? detail.requirementItems : []
  return <>
    <Section title={selected ? `${selected.purchaseNo} · ${selected.title}` : '请选择一个采购申请'} description={selected ? `${selected.applicant} · ${selected.department}` : '从队列打开申请，查看需求明细和来源证据。'} actions={selected ? <Status value={selected.status} /> : undefined}>
      {selected ? <div className="pp-detail-kv"><div><span>预算</span><strong>{formatMoney(selected.budgetAmount)}</strong></div><div><span>期望到货</span><strong>{formatDate(selected.expectedDeliveryDate)}</strong></div><div><span>当前供应商</span><strong>{display(selected.recommendedSupplier, '待比价')}</strong></div><div><span>更新时间</span><strong>{formatDate(selected.updatedAt)}</strong></div></div> : <EmptyState title="没有选中的采购申请" description="选择一条记录后查看采购需求。" />}
    </Section>
    <Section title="采购申请队列" description="采购需求在进入寻源前，先确认范围、预算和交期。">{items.length ? <CaseTable items={items} selected={selected} openCase={openCase} /> : <EmptyState title="还没有采购申请" description="新建申请或上传需求单后，记录会出现在这里。" />}</Section>
    {selected && <Section title="需求明细" description="来源文件和解析结果保留在证据链中，人工修订不会被 Agent 结果覆盖。">
      {requirementItems.length ? <div className="pp-table-wrap"><Table className="pp-table"><TableHeader><TableRow><TableHead>物料或服务</TableHead><TableHead>规格</TableHead><TableHead>数量</TableHead><TableHead>预算</TableHead><TableHead>交期</TableHead></TableRow></TableHeader><TableBody>{requirementItems.map((line: any, index: number) => <TableRow key={line.id ?? index}><TableCell>{line.itemName ?? line.name ?? '未命名'}</TableCell><TableCell>{line.specification ?? line.description ?? '—'}</TableCell><TableCell>{line.quantity?.value ? `${line.quantity.value} ${line.quantity.unitId ?? ''}` : display(line.quantity)}</TableCell><TableCell>{formatMoney(line.budget?.amount ?? line.budget)}</TableCell><TableCell>{formatDate(line.requiredBy)}</TableCell></TableRow>)}</TableBody></Table></div> : <EmptyState title="需求明细尚未解析" description="可通过 Purchase Assistant 解析采购需求文件，解析结果会回到此处供人工确认。" action={<Button variant="outline" size="sm" onClick={() => setActiveNav('sourcing')}>进入询价与比价</Button>} />}
    </Section>}
  </>
}

function SourcingPage({ items, selected, detail, openCase, runAction, busy }: any) {
  const quotes = Array.isArray(detail?.supplierQuotes) ? detail.supplierQuotes : []
  const risks = Array.isArray(detail?.risks) ? detail.risks : []
  const recommendation = detail?.recommendation
  return <>
    <Section title="询价与比价" description="报价、条款、交期和风险由 Purchase App 归集，定标建议需要人工确认。" actions={selected ? <Button size="sm" disabled={busy} onClick={() => runAction('generate_comparison_result')}><Icon icon={BalanceScaleIcon} /> 生成比价结果</Button> : undefined}>
      {selected ? <div className="pp-object-summary"><strong>{selected.purchaseNo} · {selected.title}</strong><span>{quotes.length} 家供应商报价 · 证据和风险保持可见</span></div> : <EmptyState title="请选择采购申请进行比价" description="打开采购申请后，这里会显示供应商报价、比较结果和人工定标入口。" action={items.length ? <Button variant="outline" size="sm" onClick={() => openCase(items[0].id)}>打开第一条申请</Button> : undefined} />}
      {selected && (quotes.length ? <div className="pp-table-wrap"><Table className="pp-table"><TableHeader><TableRow><TableHead>供应商</TableHead><TableHead>报价</TableHead><TableHead>交期</TableHead><TableHead>付款条款</TableHead><TableHead>风险</TableHead></TableRow></TableHeader><TableBody>{quotes.map((quote: any, index: number) => <TableRow key={quote.id ?? index}><TableCell><strong>{quote.supplierName ?? quote.supplier ?? '未命名供应商'}</strong><small>{quote.quoteNo ?? `报价 ${index + 1}`}</small></TableCell><TableCell>{formatMoney(quote.totalAmount ?? quote.amount ?? quote.total)}</TableCell><TableCell>{display(quote.deliveryDays ?? quote.delivery ?? quote.leadTime, '待确认')}</TableCell><TableCell>{display(quote.paymentTerms ?? quote.payment, '待确认')}</TableCell><TableCell>{quote.riskLevel ? <Status value={quote.riskLevel} /> : '未标记'}</TableCell></TableRow>)}</TableBody></Table></div> : <EmptyState title="还没有供应商报价" description="先确认采购需求，再由 Purchase Assistant 协助收集和解析报价。" />)}
      {recommendation && <div className="pp-recommendation"><strong>Assistant 定标建议 · {recommendation.supplierName ?? recommendation.recommendedSupplier ?? '已生成'}</strong><span>{recommendation.rationale ?? recommendation.reason ?? '推荐依据已保存，可在人工审批前复核。'}</span></div>}
      {risks.length > 0 && <div className="pp-risk-list"><strong>待处理风险</strong>{risks.slice(0, 5).map((risk: any, index: number) => <span key={risk.id ?? index}>• {risk.description ?? risk.title ?? risk.message ?? '供应商风险待确认'}</span>)}</div>}
    </Section>
  </>
}

function OrdersPage({ items, selected, detail, openCase }: any) {
  const candidates = items.filter((item: any) => item.recommendedSupplier || ['approved', 'issued', 'received'].includes(item.status))
  const lines = Array.isArray(detail?.quoteItems) ? detail.quoteItems : []
  return <>
    <div className="pp-metrics"><Metric label="执行中订单" value={candidates.length} hint="来自已定标采购申请" /><Metric label="未交付" value={candidates.length} hint="实际收货接入后更新" /><Metric label="本周到货" value="—" hint="等待收货模块接入" /><Metric label="三单匹配率" value="—" hint="等待发票与收货数据" /></div>
    <Section title="采购订单" description="订单承接已批准的定标结果。真实订单写入和供应商发送由后续领域能力负责。">
      {candidates.length ? <CaseTable items={candidates} selected={selected} openCase={openCase} /> : <EmptyState title="还没有可跟踪的采购订单" description="当采购申请完成定标并进入订单阶段，这里会显示供应商、金额和交付进度。" />}
      {selected && lines.length > 0 && <div className="pp-line-list"><strong>当前申请的订单行</strong>{lines.slice(0, 8).map((line: any, index: number) => <div key={line.id ?? index}><span>{line.itemName ?? line.name ?? '未命名物料'}</span><b>{formatMoney(line.lineTotal ?? line.total)}</b></div>)}</div>}
    </Section>
  </>
}

function ProjectionPage({ module, selected }: { module: 'agreements' | 'receiving' | 'invoicing'; selected?: any }) {
  const config: Record<string, { metrics: Array<[string, string, string]>; title: string; description: string; owner: string; empty: string }> = {
    agreements: { metrics: [['生效协议', '—', '供应商协议投影待接入'], ['可用价格表', '—', '由供应商主数据提供'], ['即将到期', '—', '需要有效期数据'], ['框架订单', '—', '由协议创建采购订单']], title: '采购协议与价格控制', description: '查看框架协议、供应商价格、数量和有效期约束。', owner: '供应商管理', empty: '当前没有可见采购协议' },
    receiving: { metrics: [['待收货订单', selected ? '1' : '—', '由已发出的采购订单计算'], ['部分收货', '—', '等待库存投影'], ['质量检查', '—', '由质量应用维护'], ['收货差异', '—', '差异进入异常中心']], title: '收货与质量交接', description: 'Purchase 维护预期收货事实，库存与仓储应用负责实际入库和退货。', owner: '库存与仓储', empty: '暂无收货回执' },
    invoicing: { metrics: [['待匹配发票', selected ? '1' : '—', '等待 Finance 应付投影'], ['二单匹配', '—', '订单 + 发票'], ['三单匹配', '—', '订单 + 收货 + 发票'], ['匹配异常', '—', '差异保留人工判断']], title: '发票匹配', description: '在付款前核对订单、收货、发票、税额和容差政策。', owner: 'Finance 应付', empty: '暂无发票匹配结果' }
  }
  const item = config[module]
  return <><div className="pp-metrics">{item.metrics.map(([label, value, hint]) => <Metric key={label} label={label} value={value} hint={hint} />)}</div><Section title={item.title} description={item.description} actions={<span className="pp-boundary">跨应用只读 · {item.owner}</span>}><div className="pp-feature-grid"><div><IconGlyph name={module === 'agreements' ? 'agreement' : module === 'receiving' ? 'truck' : 'invoice'} size={19} /><strong>{item.title}</strong><span>Purchase 只展示标准交接上下文，不写入 {item.owner} 的业务记录。</span></div><div><IconGlyph name="workflow" size={19} /><strong>交接条件</strong><span>范围、revision、证据和 correlation 需要完整，异常进入 Purchase 异常中心。</span></div></div><EmptyState title={item.empty} description="该模块已提供业务入口和数据所有权边界，真实投影将在对应 App 接入后出现。" /></Section></>
}

function FinancePage({ selected, erp, detail, runAction, openPipeline, busy }: any) {
  const registry = erp?.registry
  const adapters = Array.isArray(registry?.adapters) ? registry.adapters : []
  const receipt = erp?.latestReceipt
  return <>
    <Section title="Finance 交接" description="只把已批准、证据完整的采购事实交接给 Finance。此页面准备 Posting Preview，不自动过账或付款。" actions={<span className="pp-boundary">Finance 所有 · 受控过账</span>}>
      {selected ? <div className="pp-handoff-card"><div><strong>{selected.purchaseNo} · {selected.title}</strong><span>来源状态 {statusLabel(selected.status)} · {display(selected.recommendedSupplier, '供应商待定')}</span></div><Button disabled={busy} onClick={() => runAction('initiate_finance_handoff')}>创建交接预览</Button></div> : <EmptyState title="请选择采购申请" description="Finance 交接以采购申请为上下文，先打开一条申请才能查看证据和回执。" />}
    </Section>
    {selected && <Section title="交接回执" description="Xpert Platform 负责流程运行，Finance 负责最终审批和过账。">
      <div className="pp-handoff-steps"><div className="pp-handoff-step done"><b>1</b><span>读取采购事实</span><small>Purchase App</small></div><div className={`pp-handoff-step ${receipt ? 'done' : ''}`}><b>2</b><span>生成 Posting Preview</span><small>{receipt ? '已生成' : '等待推荐和审批证据'}</small></div><div className="pp-handoff-step"><b>3</b><span>Finance 审批</span><small>由 Finance App 完成</small></div></div>
      {adapters.length > 0 && <div className="pp-adapter-list"><strong>可用 Provider</strong>{adapters.map((adapter: any, index: number) => <span key={adapter.key ?? index}>{adapter.displayName ?? adapter.key ?? adapter.providerKey}</span>)}</div>}
      {receipt && <div className="pp-receipt"><strong>执行回执</strong><span>correlationId · {display(receipt.correlationId)}</span><span>status · {display(receipt.status, 'preview')}</span></div>}
      <Button variant="outline" disabled={!selected.projectId} onClick={() => openPipeline(selected.projectId)}>打开 Xpert 项目流程 <Icon icon={ArrowRight01Icon} /></Button>
    </Section>}
  </>
}

function ExceptionsPage({ selected, detail, setActiveNav }: any) {
  const risks = Array.isArray(detail?.risks) ? detail.risks : []
  const blockers = []
  if (selected && !detail?.requirementItems?.length) blockers.push(['采购需求明细缺失', '需求文件尚未解析，不能安全进入正式询价。'])
  if (selected && !detail?.supplierQuotes?.length) blockers.push(['供应商报价缺失', '没有报价证据，Assistant 只能准备询价草稿。'])
  if (selected && !detail?.recommendation) blockers.push(['定标建议缺失', '需要比较结果和人工确认后才能准备采购订单。'])
  const rows = [...blockers, ...risks.slice(0, 8).map((risk: any) => [risk.title ?? risk.type ?? '业务风险', risk.description ?? risk.message ?? '需要人工复核。'])]
  return <><div className="pp-metrics"><Metric label="当前异常" value={rows.length} hint={selected ? '当前采购上下文' : '选择申请查看'} /><Metric label="缺少证据" value={blockers.length} hint="补齐后才可继续" /><Metric label="版本冲突" value="—" hint="Revision check" /><Metric label="待人工决定" value={rows.length} hint="系统不绕过审批" /></div><Section title="异常中心" description="异常必须有负责人、证据和恢复路径，不能通过提示词跳过。" actions={<span className="pp-boundary">受控队列</span>}>{rows.length ? <div className="pp-exception-list">{rows.map(([title, description], index) => <div key={`${title}-${index}`}><IconGlyph name="alert" size={18} /><span><strong>{title}</strong><small>{description}</small></span><Status value="rejected" /></div>)}</div> : <EmptyState title="没有待处理异常" description="当前采购上下文的证据和版本检查均未发现阻塞。" />}{selected && <Button variant="outline" size="sm" onClick={() => setActiveNav('evidence')}>查看证据与审计</Button>}</Section></>
}

function EvidencePage({ selected, detail }: any) {
  const documents = Array.isArray(detail?.documents) ? detail.documents : []
  const parseJobs = Array.isArray(detail?.parseJobs) ? detail.parseJobs : []
  const evidence = [...documents.map((doc: any) => ({ label: doc.name ?? '采购源文件', status: doc.status ?? 'uploaded', time: doc.createdAt })), ...parseJobs.map((job: any) => ({ label: `解析任务 · ${job.type ?? 'document'}`, status: job.status ?? 'queued', time: job.updatedAt ?? job.createdAt }))]
  return <><div className="pp-metrics"><Metric label="源文件" value={documents.length} hint="采购申请和供应商报价" /><Metric label="解析任务" value={parseJobs.length} hint="Agent 输出有状态" /><Metric label="审批记录" value={selected ? '—' : '0'} hint="项目流水线保留回执" /><Metric label="证据完整性" value={selected ? (documents.length ? '可复核' : '待补齐') : '—'} hint="不代表已经批准" /></div><Section title="证据与审计" description="所有 Agent 结论、人工决定和跨模块交接都要能回到来源。" actions={<span className="pp-boundary">证据索引</span>}>{selected ? evidence.length ? <div className="pp-evidence-list">{evidence.map((entry, index) => <div key={`${entry.label}-${index}`}><IconGlyph name={entry.status === 'failed' ? 'alert' : 'folder'} size={18} /><span><strong>{entry.label}</strong><small>状态 {entry.status} · {formatDate(entry.time)}</small></span><Button variant="link" size="sm">查看</Button></div>)}</div> : <EmptyState title="当前没有证据记录" description="上传采购需求或供应商报价后，源文件和解析结果会出现在这里。" /> : <EmptyState title="请选择采购申请" description="选择记录后查看源文件、审批回执、事件链和 Agent 输出。" />}</Section></>
}

function AnalyticsPage({ items, detail }: any) {
  const quotes = Array.isArray(detail?.supplierQuotes) ? detail.supplierQuotes.length : 0
  const risks = Array.isArray(detail?.risks) ? detail.risks.length : 0
  return <><div className="pp-metrics"><Metric label="采购项目" value={items.length} hint="当前作用域内的申请" /><Metric label="供应商报价" value={quotes || '—'} hint="选择申请查看明细" /><Metric label="风险项" value={risks || '—'} hint="证据与异常汇总" /><Metric label="开放承诺" value="—" hint="订单投影接入后计算" /></div><Section title="采购分析" description="从采购申请、报价、订单、收货和发票交接汇总运营指标。" actions={<span className="pp-boundary">跨应用只读 · 指标汇总</span>}><div className="pp-feature-grid"><div><strong>支出趋势</strong><span>按供应商、类别、项目和部门聚合</span></div><div><strong>供应商表现</strong><span>响应率、交期、价格和质量</span></div><div><strong>三单匹配</strong><span>订单、收货和发票一致性</span></div></div><EmptyState title="分析投影尚未形成" description="当前页面先展示完整分析模块和指标口径，真实聚合数据由 Purchase、Inventory 和 Finance 投影共同提供。" /></Section></>
}

function RequestForm({ draft, setDraft, onSubmit, onCancel, busy }: any) {
  const field = (key: string, label: string, placeholder: string, type = 'text') => (
    <div className="pp-field" key={key}>
      <Label htmlFor={`purchase-${key}`}>{label}</Label>
      <Input id={`purchase-${key}`} type={type} value={draft[key]} placeholder={placeholder} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
    </div>
  )
  return <form className="pp-request-form" onSubmit={onSubmit}>
    <DialogHeader>
      <DialogTitle>新建采购申请</DialogTitle>
      <DialogDescription>创建后可以进入询价比价和人工审批。</DialogDescription>
    </DialogHeader>
    <div className="pp-form-grid">{field('title', '申请主题', '例如：办公区网络设备升级')}{field('purchaseNo', '申请编号', '例如：PR-2027-0016')}{field('applicant', '申请人', '姓名')}{field('department', '部门', '部门名称')}{field('budgetAmount', '预算金额', '例如：120000')}{field('expectedDeliveryDate', '期望到货日期', '', 'date')}<div className="pp-field pp-field-wide"><Label htmlFor="purchase-description">需求描述</Label><Textarea id="purchase-description" rows={3} value={draft.description} placeholder="描述采购目的、规格和交付要求" onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></div></div>
    <DialogFooter className="pp-form-actions">
      <Button type="button" variant="ghost" onClick={onCancel}>取消</Button>
      <Button type="submit" disabled={busy}>{busy ? '创建中…' : '创建采购申请'}</Button>
    </DialogFooter>
  </form>
}

function reportResize() {
  const height = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight, 640)
  post('resize', { height })
}

declare global {
  interface Window {
    XpertRemoteUI?: { applyTheme?: (theme: unknown) => void }
  }
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing purchase workbench root.')
import('react-dom').then(({ default: ReactDOM }) => {
  ReactDOM.render(<PurchaseRemoteApp />, root)
})
