import type {
  AssistantComposerAppendReferencesPayload,
  AssistantComposerReference,
  XpertRemoteComponentInvokeClientCommandRequest,
  XpertRemoteViewContextChangedEvent,
  XpertViewQuery,
  XpertViewScalar,
  ASSISTANT_COMPOSER_APPEND_REFERENCES_COMMAND
} from '@xpert-ai/contracts'
import { draftCaption, type QuoteRequest } from '../domain/reference'
import { installShadcnThemeVars } from '@xpert-ai/shadcn-ui/theme'
import type { Book, Command } from '../domain/types.js'
import {
  SIMULATION,
  workbenchLocale,
  type PlatformSession,
  type SessionDescriptor,
  type WorkbenchLocale
} from '../lib/session.js'

// Keep the browser bridge independent from the server-side pipeline configuration
// module. That module imports Nest/runtime capabilities and must never enter the
// remote component bundle.
const protocol = { channel: 'xpertai.remote_component', protocolVersion: 1 } as const
interface HostStyle {
  mode?: 'light' | 'dark'
  density?: 'compact' | 'default'
  tokens?: Record<string, string>
}
interface HostContext {
  locale?: string
  theme?: HostStyle
  debug?: { enabled?: boolean }
  scopeRevision?: number
}
type CreateBookInput = {
  shared?: boolean
  start?: string
  company: string
  name: string
  sample: boolean
  entityId?: string
  preset?: boolean
}
type RunInput = {
  entityId: string
  bookId: string
  expectedRevision: number
  periodId: string
  command: Command
  locale: WorkbenchLocale
}
type WriteRequest = { actionKey: 'createBook'; input: CreateBookInput } | { actionKey: 'runCommand'; input: RunInput }
type CloseItem = { entityId: string; bookId: string; periodId: string }
export type BriefForm = {
  summary: string
  risk: string
  followUp: string
  decision: string
  responsible: string
  dueDate: string
  reason: string
}
type Recovery = import('../domain/month-close').BriefRecovery
type Supplement = BriefForm & { basis: string; expectedRevision: number; requestId: string }
type Ticket = Pick<import('../domain/follow-up-view').FollowUpCard, 'id' | 'version'>
type FollowUpRequest =
  | { actionKey: 'reconcileFollowUps'; input: CloseItem & { retry?: Ticket } }
  | { actionKey: 'claimFollowUp'; input: CloseItem & Ticket }
type Lookup = { bookId: string; entityId: string; revision: number; lookup?: string }
type Inspection = {
  revision: number
  allowExport: boolean
  changes: { action: string; period: string }[]
  saved?: { period: string; revision: number; command: string; numbers: string[] }
}
type Receipt =
  | { ok: true; book: Book; bookRef?: string; message: string }
  | { ok: false; code: string; message: string; check?: Lookup }
export type PolicyForm = {
  bookId: string
  types: string[]
  mode: 'group' | 'inbox' | 'digest' | 'immediate'
  dailyLimit: number
  quietStart: number
  quietEnd: number
  windowMinutes: number
}
export type SubscriptionRow = Omit<PolicyForm, 'bookId'> & {
  sourceBindingRef: string
  generation: number
  enabled: boolean
}
export interface PlatformClient {
  briefRecovery: (book: Book, periodId: string) => Promise<Recovery>
  supplementBrief: (book: Book, periodId: string, input: Supplement) => Promise<void>
  followUp: (book: Book, periodId: string, ticket?: Ticket & { operation: 'claim' | 'retry' }) => Promise<number>
  readInsights: (book: Book) => Promise<import('../lib/insight-model').InsightView[] | null>
  openPipeline: (projectId: string) => Promise<boolean>
  openProject: (projectId: string) => Promise<boolean>
  openProjectCreate: (book: Book) => Promise<boolean>
  currentProject?: PlatformSession['currentProject']
  closeProjects?: PlatformSession['closeProjects']
  closeProjectAccess?: PlatformSession['closeProjectAccess']
  analyze: (book: Book, month: string, label: string, discuss?: string) => Promise<boolean>
  decideInsight: (
    book: Book,
    id: string,
    decision: import('../lib/insight-model').Resolution,
    observed: string
  ) => Promise<boolean>
  homePage?: string
  pageKeys?: string[]
  pageKey?: string
  loadPage: (key: string) => Promise<Book[] | null>
  monthClose: (
    action: 'bindCloseProject' | 'startMonthClose',
    book: Book,
    month: string,
    projectId?: string
  ) => Promise<boolean>
  canExport: (book: Book) => Promise<boolean>
  inspect: (lookup: Lookup) => Promise<Inspection | null>
  collaborationCode?: string
  subscriptions: (bookId: string) => Promise<SubscriptionRow[]>
  manage: (form: PolicyForm | SubscriptionRow, label: string) => Promise<boolean>
  assistantRole?: PlatformSession['assistantRole']
  member?: PlatformSession['member']
  selection?: PlatformSession['selection']
  books: Book[]
  focus?: { bookId: string; month: string; fromNode?: boolean }
  selectContext: (book: Book, period: string) => () => void
  quote: (input: QuoteRequest, current: () => boolean, selected: { company: string; name: string }) => Promise<'added' | 'stale' | 'denied' | 'failed' | 'unavailable' | 'unknown'>
  write: (request: WriteRequest) => Promise<Receipt>
  reload: () => void
}
interface HostMessage extends HostContext {
  initialQuery?: XpertViewQuery
  viewState?: Record<string, XpertViewScalar> | null
  channel: string
  protocolVersion: number
  instanceId: string
  type: 'init' | 'data' | 'actionResult' | 'clientCommandResult' | 'error' | 'hostEvent'
  event?: XpertRemoteViewContextChangedEvent
  requestId?: string
  data?: { item?: PlatformSession }
  result?: {
    success: boolean
    message?: string
    data?:
      | { insights: import('../lib/insight-model').InsightView[] }
      | Recovery
      | { registered: true; replayed: boolean }
      | { updated: boolean }
      | { ok: true; count: number }
      | Receipt
      | { projectId: string; instanceId?: string }
      | { inspection: Inspection | null }
      | { sourceBindingRef: string }
      | { subscriptions: SubscriptionRow[] }
      | { reference: AssistantComposerReference | null }
  }
  message?: string
}

declare global {
  interface Window {
    XpertRemoteUI: { applyTheme(theme: HostStyle): void }
    /** Supplied only by the standalone HTML launcher. */
    financePreview?: HostContext & { item: SessionDescriptor }
  }
}

const labels = {
  'zh-CN': {
    loading: '正在打开 Xpert Finance…',
    error: '无法读取演练账簿，请重新加载。',
    uncertain: '写入结果待核对。请重新读取账簿，核对后再操作。'
  },
  'en-US': {
    loading: 'Opening Xpert Finance…',
    error: 'Unable to load your practice books. Please reload.',
    uncertain: 'Write result unconfirmed. Reload and check the book before continuing.'
  }
} as const

interface SessionRender {
  locale: WorkbenchLocale
  scope: string
  status?: string
  platform?: PlatformClient
  retry?: () => void
}

function installContext(context: HostContext) {
  const locale = workbenchLocale(context.locale)
  document.documentElement.lang = locale
  // Each init can change just the mode. Supply missing colors so the last mode's
  // inline tokens do not leak into this one. The host's explicit values win.
  const theme = context.theme ?? {}
  const palette =
    theme.mode === 'dark'
      ? {
          colorBackground: '#121c24',
          colorCard: '#18252f',
          colorForeground: '#e3edf4',
          colorCardForeground: '#e3edf4',
          colorMuted: '#22323e',
          colorMutedForeground: '#a4bbc9',
          colorBorder: '#334956',
          colorInput: '#3a5361',
          colorPrimary: '#65d9c7',
          colorPrimaryForeground: '#0c2726',
          colorDestructive: '#ff8885'
        }
      : {
          colorBackground: '#ffffff',
          colorCard: '#ffffff',
          colorForeground: '#182c39',
          colorCardForeground: '#182c39',
          colorMuted: '#f3f6f8',
          colorMutedForeground: '#607684',
          colorBorder: '#dce5ea',
          colorInput: '#dce5ea',
          colorPrimary: '#08796f',
          colorPrimaryForeground: '#ffffff',
          colorDestructive: '#c43434'
        }
  window.XpertRemoteUI.applyTheme({ ...theme, tokens: { ...palette, ...theme.tokens } })
  installShadcnThemeVars({ density: context.theme?.density ?? 'default' })
  if (context.debug?.enabled === true) console.debug('[finance] host context initialized', { locale })
  return locale
}

function validSession(item?: SessionDescriptor) {
  return (
    item?.mode === SIMULATION.mode && item.persistence === SIMULATION.persistence && item.version === SIMULATION.version
  )
}

function validBook(book?: Book): book is Book {
  return (
    !!book &&
    !!book.id &&
    !!book.entityId &&
    Number.isSafeInteger(book.revision) &&
    Array.isArray(book.accounts) &&
    Array.isArray(book.opening) &&
    Array.isArray(book.logs) &&
    Array.isArray(book.periods) &&
    book.periods.length > 0 &&
    book.periods.every((p) => !!p?.id && Array.isArray(p.sources) && Array.isArray(p.vouchers))
  )
}

function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('')
}

/** Each frame is bound to one host scope at a time. Never fall back to the offline ledger on host errors. */
export function startSession(render: (state: SessionRender) => void) {
  const preview = window.financePreview
  if (preview) {
    const locale = installContext(preview)
    render({ locale, scope: 'standalone', status: validSession(preview.item) ? undefined : labels[locale].error })
    return
  }

  type Scope = Pick<HostMessage, 'instanceId' | 'scopeRevision'>
  type Request =
    | { type: 'requestData'; query: { selectionId?: string; parameters?: { pageKey: string } } }
    | ({ type: 'executeAction' } & (
        | {
            actionKey: 'bindCloseProject' | 'startMonthClose'
            input: {
              bookId: string
              entityId: string
              expectedRevision?: number
              triggerKey?: string
              periodId?: string
              projectId?: string
            }
          }
        | { actionKey: 'readInsights'; input: { bookId: string; revision: number } }
        | {
            actionKey: 'insightDecision'
            input: {
              bookId: string
              revision: number
              id: string
              decision: import('../lib/insight-model').Resolution
              observed: string
            }
          }
        | { actionKey: 'briefRecovery'; input: CloseItem }
        | { actionKey: 'supplementBrief'; input: CloseItem & Supplement }
        | FollowUpRequest
        | WriteRequest
        | { actionKey: 'inspectBook'; input: Lookup }
        | { actionKey: 'listSubscriptions'; input: { bookId: string } }
        | { actionKey: 'prepareSubscription'; input: PolicyForm }
        | { actionKey: 'quote'; input: QuoteRequest }
      ))
    | Omit<XpertRemoteComponentInvokeClientCommandRequest, 'requestId'>
  let requested: string | undefined
  let current: Scope | undefined
  let locale: WorkbenchLocale = workbenchLocale(document.documentElement.lang)
  let platform: PlatformClient | undefined
  let loading = false
  let restored: HostMessage['viewState']
  let renderScope = ''
  let nodeQuery: XpertViewQuery['parameters']
  let focus: PlatformClient['focus']
  const pending = new Map<string, { expect: HostMessage['type']; resolve: (message?: HostMessage) => void }>()

  function request(scope: Scope, body: Request, sent?: (id: string) => void): Promise<HostMessage | undefined> {
    if (scope !== current) return Promise.resolve(undefined)
    const requestId = newId()
    sent?.(requestId)
    const expect =
      body.type === 'requestData'
        ? 'data'
        : body.type === 'invokeClientCommand'
          ? 'clientCommandResult'
          : 'actionResult'
    return new Promise((resolve) => {
      const done = (reply?: HostMessage) => {
        window.clearTimeout(timer)
        pending.delete(requestId)
        resolve(reply)
      }
      const timer = window.setTimeout(
        done,
        body.type === 'requestData'
          ? 15000
          : body.type === 'invokeClientCommand' && body.commandKey === 'event-subscription.open'
            ? 300000
            : 30000
      )
      pending.set(requestId, { expect, resolve: done })
      const message =
        body.type === 'executeAction' &&
        (body.actionKey === 'createBook' || body.actionKey === 'runCommand' || body.actionKey === 'quote')
          ? { ...body, input: { ...body.input, requestId } }
          : body
      window.parent.postMessage(
        {
          ...protocol,
          ...scope,
          ...message,
          ...(body.type === 'executeAction'
            ? { parameters: { pageKey: body.actionKey === 'createBook' ? 'setup' : platform?.pageKey } }
            : {}),
          requestId
        },
        '*'
      )
    })
  }

  function connect(
    scope: Scope,
    books: Book[],
    refs: PlatformSession['bookRefs'],
    session?: PlatformSession
  ): PlatformClient {
    const selectors = new Map(Object.entries(refs ?? {}))
    return {
      books,
      currentProject: session?.currentProject ?? null,
      closeProjects: session?.closeProjects ?? [],
      closeProjectAccess: session?.closeProjectAccess,
      async briefRecovery(book, periodId) {
        const response = await request(scope, {
          type: 'executeAction',
          actionKey: 'briefRecovery',
          input: { bookId: book.id, entityId: book.entityId, periodId }
        })
        const result = response?.result
        if (result?.success && result.data && 'basis' in result.data) return result.data
        throw new Error('BRIEF_UNCONFIRMED')
      },
      async supplementBrief(book, periodId, input) {
        const result = (await request(scope, {
          type: 'executeAction',
          actionKey: 'supplementBrief',
          input: { ...input, bookId: book.id, entityId: book.entityId, periodId }
        }))?.result
        if (!result?.success || !result.data || !('registered' in result.data) || !result.data.registered)
          throw new Error(labels[locale].uncertain)
      },
      async followUp(book, periodId, ticket) {
        const input = { bookId: book.id, entityId: book.entityId, periodId }
        const action: FollowUpRequest = !ticket
          ? { actionKey: 'reconcileFollowUps', input }
          : ticket.operation === 'retry'
            ? { actionKey: 'reconcileFollowUps', input: { ...input, retry: { id: ticket.id, version: ticket.version } } }
            : { actionKey: 'claimFollowUp', input: { ...input, id: ticket.id, version: ticket.version } }
        const response = await request(scope, { type: 'executeAction', ...action })
        const result = response?.result
        if (!result) throw new Error(labels[locale].uncertain)
        if (result.success && result.data && 'count' in result.data && result.data.ok && Number.isSafeInteger(result.data.count))
          return result.data.count
        throw new Error(
          locale === 'zh-CN'
            ? '未能确认整改任务的处理结果，请刷新并核对当前授权与任务状态。'
            : 'Task update unconfirmed. Refresh to check current access and status.'
        )
      },
      async readInsights(book) {
        const result = (
          await request(scope, {
            type: 'executeAction',
            actionKey: 'readInsights',
            input: { bookId: book.id, revision: book.revision }
          })
        )?.result
        return result?.success && result.data && 'insights' in result.data ? result.data.insights : null
      },
      async openPipeline(projectId) {
        const reply = await request(scope, {
          type: 'invokeClientCommand',
          commandKey: 'workbench.navigation.open',
          // Keep the user in the current Assistant Workbench. The Project
          // Tasks view owns the pipeline tab and preserves the current
          // Assistant context; opening `project.pipelines` leaves that
          // context and jumps to the standalone Project page.
          payload: {
            target: 'assistant.project',
            projectId,
            viewKey: 'platform.project-tasks__timeline',
            parameters: { initialTab: 'pipeline' }
          }
        })
        return reply?.result?.success === true
      },
      async openProject(projectId) {
        const reply = await request(scope, {
          type: 'invokeClientCommand',
          commandKey: 'workbench.navigation.open',
          payload: { target: 'assistant.project', projectId }
        })
        return reply?.result?.success === true
      },
      async openProjectCreate(book) {
        const reply = await request(scope, {
          type: 'invokeClientCommand',
          commandKey: 'project.create.open',
          payload: {
            applicationKey: '@xpert-ai/plugin-finance:finance',
            projectTypeKey: 'general-ledger',
            sopKey: book.workflowMode === 'solo' ? 'finance.month_close_solo@1' : 'finance.month_close@1'
          }
        })
        return reply?.result?.success === true
      },
      async decideInsight(book, id, decision, observed) {
        const reply = await request(scope, {
          type: 'executeAction',
          actionKey: 'insightDecision',
          input: { bookId: book.id, revision: book.revision, id, decision, observed }
        })
        return !!(
          reply?.result?.success &&
          reply.result.data &&
          'updated' in reply.result.data &&
          reply.result.data.updated
        )
      },
      async analyze(book, month, label, discuss) {
        const ref = selectors.get(book.id)
        if (!ref || scope !== current) return false
        const instructions =
          locale === 'zh-CN'
            ? '请以当前财务岗位独立查证 ' +
              month +
              ' 的' +
              label +
              '。核对本期事实和异常，说明依据及信息缺口，给出建议和可执行待办。请用本岗位的提交分析工具保存工作台结论，不做财务写入或对外发送。'
            : 'Independently review ' +
              label +
              ' for ' +
              month +
              ' in your assigned role. Verify facts and gaps, propose actions, and save a supported insight to the workbench. Do not change accounts or contact anyone.'
        const text =
          (discuss ? discuss + ' · ' + month : instructions) + ' [book.ref=' + ref + ', revision=' + book.revision + ']'
        const reply = await request(scope, {
          type: 'invokeClientCommand',
          commandKey: discuss ? 'assistant.composer.insert' : 'assistant.chat.send_message',
          payload: { text }
        })
        return reply?.result?.success === true
      },
      async loadPage(pageKey) {
        if (!this.pageKeys?.includes(pageKey)) return null
        const reply = await request(scope, { type: 'requestData', query: { parameters: { pageKey } } })
        const item = reply?.data?.item
        if (
          scope !== current ||
          item?.mode !== 'platform' ||
          item.assistantRole !== this.assistantRole ||
          item.pageKey !== pageKey ||
          !item.books.every(validBook)
        )
          return null
        this.pageKey = pageKey
        this.pageKeys = item.pageKeys
        this.books = item.books
        this.currentProject = item.currentProject ?? null
        this.closeProjects = item.closeProjects ?? []
        this.closeProjectAccess = item.closeProjectAccess
        for (const [id, ref] of Object.entries(item.bookRefs ?? {})) selectors.set(id, ref)
        return item.books
      },
      async monthClose(actionKey, book, month, projectId) {
        const input = {
          entityId: book.entityId,
          bookId: book.id,
          ...(actionKey === 'bindCloseProject'
            ? { expectedRevision: book.revision, ...(projectId ? { projectId } : {}) }
            : { periodId: month, triggerKey: crypto.randomUUID() })
        }
        const reply = await request(scope, { type: 'executeAction', actionKey, input })
        const data = reply?.result?.data
        if (!reply?.result?.success || !data || !('projectId' in data))
          throw new Error(reply?.message || reply?.result?.message || labels[locale].error)
        return true
      },
      selectContext(book, period) {
        const selector = selectors.get(book.id)
        if (!selector || !/^[a-f0-9]{16}$/.test(selector)) return () => {}
        if (scope !== current) return () => {}
        focus = { bookId: book.id, month: period }
        // The host partitions viewState by user, organization, view and conversation.
        // Save only the opaque selector and month. Never reuse a stored revision or data.
        window.parent.postMessage(
          {
            ...protocol,
            ...scope,
            type: 'saveViewState',
            state: { ledger: selector, month: period }
          },
          '*'
        )
        // The selected book remains visible in this Workbench View and in its view state.
        // ChatKit does not receive a Finance-specific composer scope. A direct chat without
        // a selected book uses the generic A2UI ledger picker provided by the Assistant.
        return () => {}
      },
      reload: () => {
        if (scope === current) void read(scope)
      },
      async inspect(input) {
        const msg = await request(scope, { type: 'executeAction', actionKey: 'inspectBook', input })
        const result = msg?.result?.data
        return msg?.result?.success && result && 'inspection' in result ? result.inspection : null
      },
      async canExport(book) {
        return (
          (await this.inspect({ entityId: book.entityId, bookId: book.id, revision: book.revision }))?.allowExport ===
          true
        )
      },
      async subscriptions(bookId) {
        const msg = await request(scope, { type: 'executeAction', actionKey: 'listSubscriptions', input: { bookId } })
        const result = msg?.result?.data
        if (!msg?.result?.success || !result || !('subscriptions' in result) || !Array.isArray(result.subscriptions))
          throw new Error('list_unavailable')
        return result.subscriptions
      },
      async manage(input, label) {
        let ref: string
        if ('sourceBindingRef' in input) ref = input.sourceBindingRef
        else {
          const msg = await request(scope, { type: 'executeAction', actionKey: 'prepareSubscription', input })
          const result = msg?.result?.data
          if (!msg?.result?.success || !result || !('sourceBindingRef' in result)) throw new Error('source_unavailable')
          ref = result.sourceBindingRef
        }
        const ack = await request(scope, {
          type: 'invokeClientCommand',
          commandKey: 'event-subscription.open',
          payload: {
            sourceBindingRef: ref,
            adapter: 'finance',
            group: input.mode === 'group',
            label
          }
        })
        return ack?.result?.success === true
      },
      async quote(input, stillSelected, selected) {
        const resolved = await request(scope, { type: 'executeAction', actionKey: 'quote', input })
        if (scope !== current || !stillSelected()) return 'stale'
        const data = resolved?.result?.data
        if (resolved?.type === 'error' && 'status' in resolved && (resolved.status === 403 || resolved.status === 401))
          return 'denied'
        if (!resolved?.result?.success || !data || !('reference' in data)) return 'failed'
        if (!data.reference || data.reference.type !== 'quote') return 'stale'
        const payload: AssistantComposerAppendReferencesPayload = {
          references: [{ ...data.reference, label: draftCaption(selected, data.reference.label ?? input.periodId) }]
        }
        const commandKey: typeof ASSISTANT_COMPOSER_APPEND_REFERENCES_COMMAND = 'assistant.composer.append_references'
        const ack = await request(scope, { type: 'invokeClientCommand', commandKey, payload })
        if (ack?.result?.success === true) return 'added'
        // An unavailable composer cannot have inserted anything. A lost acknowledgement is ambiguous.
        const code = ack?.result && 'code' in ack.result ? ack.result.code : undefined
        if (code === 'unsupported' || code === 'inactive') return 'unavailable'
        return code === 'bad_request' ? 'failed' : 'unknown'
      },
      async write(action) {
        let check: Lookup | undefined
        const reply = await request(scope, { ...action, type: 'executeAction' }, (lookup) => {
          if (action.actionKey === 'runCommand')
            check = {
              bookId: action.input.bookId,
              entityId: action.input.entityId,
              revision: action.input.expectedRevision,
              lookup
            }
        })
        const result = reply?.result,
          receipt = result?.data
        if (result?.success === true && receipt && 'ok' in receipt && !('count' in receipt)) {
          if (receipt.ok === false) return { ...receipt, check }
          if (
            receipt.ok === true &&
            validBook(receipt.book) &&
            (action.actionKey === 'createBook'
              ? !action.input.entityId || receipt.book.entityId === action.input.entityId
              : receipt.book.id === action.input.bookId &&
                receipt.book.entityId === action.input.entityId &&
                receipt.book.revision >= action.input.expectedRevision + 1)
          ) {
            if (receipt.bookRef) selectors.set(receipt.book.id, receipt.bookRef)
            return receipt
          }
        }
        return {
          ok: false,
          code: 'unknown',
          check,
          message: [reply?.message ?? result?.message, labels[locale].uncertain].filter(Boolean).join(' ')
        }
      }
    }
  }

  async function read(scope: Scope, previous?: PlatformClient) {
    if (scope !== current || loading) return
    loading = true
    platform = undefined
    const key = JSON.stringify([scope,nodeQuery?.pipelineNodeId,nodeQuery?.pipelineRoundId,nodeQuery?.bookId,nodeQuery?.periodId])
    if (!previous) render({ locale, scope: key, status: labels[locale].loading })
    const response = await request(scope, { type: 'requestData', query: requested ? { selectionId: requested } : {} })
    if (scope !== current) return
    loading = false
    const item = response?.data?.item
    if (
      item?.mode !== 'platform' ||
      item.version !== 1 ||
      item.persistence !== 'database' ||
      !Array.isArray(item.books) ||
      !item.books.every(validBook)
    ) {
      render({ locale, scope: key, status: response?.message || labels[locale].error, retry: () => void read(scope) })
      return
    }
    platform = connect(scope, item.books, item.bookRefs, item)
    platform.selection = item.selection
    platform.collaborationCode = item.collaborationCode
    platform.member = item.member
    platform.assistantRole = item.assistantRole
    platform.pageKey = item.pageKey
    platform.pageKeys = item.pageKeys
    platform.homePage = item.homePage
    // Starting a new conversation changes the host revision in the same frame.
    // Keep editor state only if the newly authorized books have identical versions.
    const sameBooks =
      previous &&
      previous.assistantRole === item.assistantRole &&
      previous.member === undefined &&
      item.member === undefined &&
      previous.books.length === item.books.length &&
      previous.books.every((book, index) => {
        const next = item.books[index]
        return next?.entityId === book.entityId && next.id === book.id && next.revision === book.revision
      })
    if (!sameBooks) renderScope = key
    // Node parameters only locate a period within the books the host actually returned.
    if (nodeQuery && !focus && item.member === undefined) {
      const { entityId, bookId, periodId } = nodeQuery
      const selected = item.books.find(b => b.entityId === entityId && b.id === bookId)
      if (!selected?.active || typeof periodId !== 'string' ||
          !selected.periods.some(p=>p.id===periodId && p.status!=='future')) {
        platform = undefined
        render({ locale, scope:key, status: locale==='zh-CN'
          ? '此月结节点的账簿或期间不可用，请核对当前账号授权。'
          : 'The period or book for this close is unavailable. Check account access.', retry:()=>void read(scope) })
        return
      }
      focus = { bookId:selected.id, month:periodId, fromNode:true }
    }
    if (restored && !focus && item.member === undefined) {
      const { ledger, month } = restored
      const match =
        typeof ledger === 'string' && /^[a-f0-9]{16}$/.test(ledger)
          ? item.books.filter((book) => item.bookRefs?.[book.id] === ledger)
          : []
      if (
        match.length === 1 &&
        typeof month === 'string' &&
        match[0].periods.some((p) => p.id === month && p.status !== 'future')
      ) {
        focus = { bookId: match[0].id, month }
      }
    }
    restored = undefined
    platform.focus = focus
    render({ locale, scope: renderScope, platform })
  }

  window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
    const msg = event.data
    if (
      event.source !== window.parent ||
      !msg ||
      msg.channel !== protocol.channel ||
      msg.protocolVersion !== protocol.protocolVersion ||
      typeof msg.instanceId !== 'string' ||
      !msg.instanceId
    )
      return
    if (msg.type === 'hostEvent') {
      const revision = msg.scopeRevision
      if (
        !current ||
        current.instanceId !== msg.instanceId ||
        msg.event?.type !== 'view.context.changed' ||
        typeof revision !== 'number' ||
        !Number.isSafeInteger(revision) ||
        revision <= (current.scopeRevision ?? -1) ||
        msg.event.data?.revision !== revision
      )
        return
      const previous = platform
      for (const operation of pending.values()) operation.resolve()
      current = { instanceId: msg.instanceId, scopeRevision: revision }
      requested = undefined
      loading = false
      void read(current, previous)
      return
    }
    if (msg.type === 'init') {
      if (
        current &&
        current.instanceId === msg.instanceId &&
        current.scopeRevision !== undefined &&
        msg.scopeRevision !== undefined &&
        msg.scopeRevision < current.scopeRevision
      )
        return
      if (!current || msg.instanceId !== current.instanceId || msg.scopeRevision !== current.scopeRevision) {
        for (const operation of pending.values()) operation.resolve()
        platform = undefined
        focus = undefined
        restored = msg.viewState
        loading = false
        current = { instanceId: msg.instanceId, scopeRevision: msg.scopeRevision }
      }
      const params = msg.initialQuery?.parameters
      const target = params?.pipelineNodeId || params?.pipelineInstanceId ? params : undefined
      if (target?.pipelineNodeId !== nodeQuery?.pipelineNodeId ||
          target?.pipelineRoundId !== nodeQuery?.pipelineRoundId ||
          target?.periodId !== nodeQuery?.periodId || target?.bookId !== nodeQuery?.bookId ||
          target?.entityId !== nodeQuery?.entityId) {
        nodeQuery = target
        platform = undefined
        focus = undefined
      }
      requested = msg.initialQuery?.selectionId
      locale = installContext(msg)
      const envelope = { ...protocol, ...current }
      window.parent.postMessage({ ...envelope, type: 'resize', height: window.innerHeight, viewportBound: true }, '*')
      if (platform) {
        const client = platform
        if (requested) {
          const selectionId = requested
          void request(current, { type: 'requestData', query: { selectionId } }).then((reply) => {
            if (client !== platform || selectionId !== requested) return
            platform = {
              ...client,
              selection: reply?.data?.item?.selection ?? null,
              member: client.member === undefined ? undefined : (reply?.data?.item?.member ?? null)
            }
            render({ locale, scope: renderScope, platform })
          })
        } else {
          if (client.member !== undefined) platform = { ...client, member: null }
          render({ locale, scope: renderScope, platform })
        }
      } else void read(current)
      return
    }
    if (!msg.requestId || !current) return
    if (
      msg.instanceId !== current.instanceId ||
      (msg.scopeRevision !== undefined && msg.scopeRevision !== current.scopeRevision)
    )
      return
    const operation = pending.get(msg.requestId)
    if (operation && (msg.type === 'error' || msg.type === operation.expect)) operation.resolve(msg)
  })
  window.parent.postMessage({ ...protocol, type: 'ready' }, '*')
}
