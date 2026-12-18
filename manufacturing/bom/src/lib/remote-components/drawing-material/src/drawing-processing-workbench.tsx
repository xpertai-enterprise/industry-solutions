import * as React from 'react'
import {
  Alert02Icon,
  Delete02Icon,
  Download01Icon,
  ExternalLinkIcon,
  FileTextIcon,
  ListChecksIcon,
  MessageSquareTextIcon,
  PlayIcon,
  Search01Icon,
  SquareTerminalIcon,
  Tick02Icon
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
  Label,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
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
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  Textarea,
  cn
} from '@xpert-ai/shadcn-ui'
import { ConfirmationDialog } from './confirmation-dialog'
import { DrawingClassificationReview } from './drawing-classification-review'
import { defineRemoteMessages, formatRemoteDate, getRemoteMessages, type DrawingMaterialLocale } from './i18n'

export type ProcessingPrimitive = string | number | boolean | null
export type ProcessingValue = ProcessingPrimitive | ProcessingObject | ProcessingValue[]
export interface ProcessingObject {
  [key: string]: ProcessingValue | undefined
}

type ProcessingLocale = DrawingMaterialLocale
type ReviewTab = 'characteristics' | 'issues' | 'execution'
export type ReviewTable = Exclude<ReviewTab, 'execution'>
export type ReviewScope = 'document' | 'global'
export interface DrawingProcessingFocusTarget {
  batchId?: string
  documentId?: string
  runId?: string
  fileName?: string
  materialKey?: string
  materialNo?: string
  tab?: ReviewTab
}

interface DrawingProcessingWorkbenchProps {
  locale: ProcessingLocale
  ready: boolean
  refreshToken: number
  requestData: (query: ProcessingObject) => Promise<ProcessingObject>
  executeAction: (actionKey: string, input: ProcessingObject, targetId?: string) => Promise<ProcessingObject>
  openSource: (source: {
    documentId?: string
    runId?: string
    fileName?: string
    evidence?: ProcessingObject
  }) => void
  openConversation: (item: ProcessingObject) => Promise<void>
  onDeliveryChanged: () => void
  focusTarget?: DrawingProcessingFocusTarget
  onFocusTargetHandled?: () => void
  onError: (message: string) => void
}

interface PagedResult {
  items: ProcessingObject[]
  total: number
  page: number
  pageSize: number
}

const EMPTY_PAGE: PagedResult = { items: [], total: 0, page: 1, pageSize: 25 }

interface BatchOption {
  id: string
  name: string
  batchRevision: number
  documentCount: number
}

const TEXT = defineRemoteMessages({
  'zh-Hans': {
    title: '图纸处理', tasks: '图纸任务', allReview: '全部审核项', searchTasks: '搜索图纸或物料号',
    batchFilter: '批次筛选', allBatches: '全部批次', batch: '批次',
    searchReview: '搜索特性或证据', drawing: '所属图纸', materialNo: '物料号', status: '状态',
    runStatus: '图纸状态', reviewStatus: '审核状态', updated: '更新时间',
    characteristics: '特性', issues: '异常', execution: '执行', attribute: '属性', component: '组件', value: '值',
    unit: '单位', confidence: '置信度', evidence: '证据', type: '类型', severity: '级别', description: '说明',
    actions: '操作', openSource: '打开原图', start: '开始处理', rerun: '重新处理', viewExecution: '查看执行',
    rerunConfirmTitle: '重新处理这张图纸？',
    rerunConfirm: '系统将创建一次新的识别执行，并把当前运行标记为已被替代。请仅在识别失败、规则更新或原结果需要重做时使用。',
    rerunConfirmAction: '确认重新处理', rerunning: '正在创建新执行…',
    export: '导出 Excel', approve: '通过', resolve: '解决', batchConfirm: '批量通过审核',
    resolveIssueTitle: '处理图纸异常', resolveIssueHint: '必填项缺失时必须补录值；其他异常必须记录可审计的处理说明。',
    requiredValue: '补录值', requiredValuePlaceholder: '输入该属性的确认值', optionalUnit: '单位（可选）',
    resolutionComment: '处理说明', resolutionCommentPlaceholder: '说明证据、判断依据或豁免原因', saveResolution: '确认处理',
    batchConfirmHint: '批量通过当前页所选特性。如果共有多页，请继续审核其他页；有待处理异常时，需先在“异常”页签解决。',
    selectCurrentPage: '全选当前页可审核特性',
    deleteTask: '删除图纸任务',
    deleteConfirmTitle: '物理删除图纸任务？',
    deleteConfirm: '将删除该图纸任务、源文件、识别运行、审核数据和批次关联。该操作不可恢复。',
    deleteConfirmAction: '确认删除', deleting: '正在删除…', cancel: '取消',
    selected: '已选择', previous: '上一页', next: '下一页', page: '页', emptyTasks: '暂无图纸任务',
    emptyReview: '暂无审核项', loading: '正在加载…', globalScope: '全部图纸的审核项', reviewScope: '当前图纸审核',
    run: '运行', conversation: '会话', thread: '线程', executionId: '执行标识', noExecution: '当前图纸没有可查看的执行会话',
    failureReason: '失败原因',
    taskHint: '选择图纸，在同一工作台审核特性、处理异常并查看执行。', format: '格式',
    statuses: {
      uploaded: '已上传', queued: '排队中', classifying: '分类中', extracting: '提取中', finalizing: '收尾中',
      validated: '已验证', needs_review: '待审核', failed: '失败', dispatch_failed: '任务派发失败', extraction_failed: '提取失败', skipped: '已跳过（无物料号）', unsupported: '不支持', superseded: '已被替代',
      candidate: '候选', rejected: '已拒绝', confirmed: '已确认', open: '待处理', resolved: '已解决',
      pending: '待处理', succeeded: '成功', unknown: '未知'
    }
  },
  'en-US': {
    title: 'Drawing Processing', tasks: 'Drawing tasks', allReview: 'All review items', searchTasks: 'Search drawings or material no.',
    batchFilter: 'Batch filter', allBatches: 'All batches', batch: 'Batch',
    searchReview: 'Search characteristics or evidence', drawing: 'Drawing', materialNo: 'Material no.', status: 'Status',
    runStatus: 'Drawing status', reviewStatus: 'Review status', updated: 'Updated at',
    characteristics: 'Characteristics', issues: 'Issues', execution: 'Execution', attribute: 'Attribute', component: 'Component', value: 'Value',
    unit: 'Unit', confidence: 'Confidence', evidence: 'Evidence', type: 'Type', severity: 'Severity', description: 'Description',
    actions: 'Actions', openSource: 'Open source', start: 'Start processing', rerun: 'Process again', viewExecution: 'View execution',
    rerunConfirmTitle: 'Process this drawing again?',
    rerunConfirm: 'A new extraction execution will be created and the current run will be superseded. Use this only after a failure, a rule update, or when the result must be rebuilt.',
    rerunConfirmAction: 'Process again', rerunning: 'Creating new execution…',
    export: 'Export Excel', approve: 'Approve', resolve: 'Resolve', batchConfirm: 'Approve selected',
    resolveIssueTitle: 'Resolve drawing issue', resolveIssueHint: 'Missing required attributes need a value; every resolution needs an auditable explanation.',
    requiredValue: 'Confirmed value', requiredValuePlaceholder: 'Enter the confirmed attribute value', optionalUnit: 'Unit (optional)',
    resolutionComment: 'Resolution comment', resolutionCommentPlaceholder: 'Describe the evidence, decision, or waiver reason', saveResolution: 'Confirm resolution',
    batchConfirmHint: 'Approve selected characteristics on the current page. Continue with other pages when present, and resolve blocking issues on the Issues tab first.',
    selectCurrentPage: 'Select reviewable characteristics on this page',
    deleteTask: 'Delete drawing task',
    deleteConfirmTitle: 'Permanently delete drawing task?',
    deleteConfirm: 'This removes the drawing task, source file, extraction runs, review data, and batch links. This cannot be undone.',
    deleteConfirmAction: 'Delete permanently', deleting: 'Deleting…', cancel: 'Cancel',
    selected: 'selected', previous: 'Previous', next: 'Next', page: 'Page', emptyTasks: 'No drawing tasks',
    emptyReview: 'No review items', loading: 'Loading…', globalScope: 'Review items across all drawings', reviewScope: 'Drawing review',
    run: 'Run', conversation: 'Conversation', thread: 'Thread', executionId: 'Execution', noExecution: 'This drawing has no execution conversation to open.',
    failureReason: 'Failure reason',
    taskHint: 'Select a drawing to review characteristics, resolve issues, and inspect execution in one workbench.', format: 'Format',
    statuses: {
      uploaded: 'Uploaded', queued: 'Queued', classifying: 'Classifying', extracting: 'Extracting', finalizing: 'Finalizing',
      validated: 'Validated', needs_review: 'Needs review', failed: 'Failed', dispatch_failed: 'Dispatch failed', extraction_failed: 'Extraction failed', skipped: 'Skipped (no material no.)', unsupported: 'Unsupported', superseded: 'Superseded',
      candidate: 'Candidate', rejected: 'Rejected', confirmed: 'Confirmed', open: 'Open', resolved: 'Resolved',
      pending: 'Pending', succeeded: 'Succeeded', unknown: 'Unknown'
    }
  }
})

function processingText(locale: ProcessingLocale) {
  return getRemoteMessages(TEXT, locale)
}

type IconName = 'search' | 'review' | 'issue' | 'execution' | 'file' | 'play' | 'message' | 'download' | 'check' | 'trash'

export type ExtractionTaskAction = 'start' | 'restart'

export function extractionTaskAction(status?: string, queueJobId?: string): ExtractionTaskAction | undefined {
  if (status === 'queued') return queueJobId ? undefined : 'start'
  if (status === 'validated' || status === 'needs_review' || status === 'failed' || status === 'skipped') return 'restart'
  return undefined
}

export function extractionDisplayStatus(status?: string, runErrorCode?: string): string {
  if (status !== 'failed') return status ?? 'unknown'
  if (runErrorCode?.startsWith('drawing_queue_') || runErrorCode === 'assistant_dispatch_failed') return 'dispatch_failed'
  return 'extraction_failed'
}

export function extractionFailureMessage(task?: ProcessingObject): string | undefined {
  if (readString(task?.['status']) !== 'failed') return undefined
  return readString(task?.['runErrorMessage'])
}

export function DrawingProcessingWorkbench(props: DrawingProcessingWorkbenchProps): React.ReactElement {
  const text = processingText(props.locale)
  const [tasks, setTasks] = React.useState<PagedResult>(EMPTY_PAGE)
  const [batches, setBatches] = React.useState<BatchOption[]>([])
  const [batchId, setBatchId] = React.useState('all')
  const [taskSearch, setTaskSearch] = React.useState('')
  const [taskLoading, setTaskLoading] = React.useState(false)
  const [selectedTask, setSelectedTask] = React.useState<ProcessingObject>()
  const [reviewScope, setReviewScope] = React.useState<ReviewScope>('document')
  const [reviewTab, setReviewTab] = React.useState<ReviewTab>('characteristics')
  const [review, setReview] = React.useState<PagedResult>(EMPTY_PAGE)
  const [reviewSearch, setReviewSearch] = React.useState('')
  const [reviewPage, setReviewPage] = React.useState(1)
  const [reviewLoading, setReviewLoading] = React.useState(false)
  const [selectedReviewIds, setSelectedReviewIds] = React.useState<string[]>([])
  const [actionBusy, setActionBusy] = React.useState(false)
  const [mobileDetailOpen, setMobileDetailOpen] = React.useState(false)
  const taskRequest = React.useRef(0)
  const reviewRequest = React.useRef(0)
  const pendingFocusKey = React.useRef<string>()
  const focusTargetKey = props.focusTarget
    ? [
        props.focusTarget.batchId,
        props.focusTarget.documentId,
        props.focusTarget.runId,
        props.focusTarget.fileName,
        props.focusTarget.materialKey,
        props.focusTarget.materialNo,
        props.focusTarget.tab
      ].join('|')
    : ''
  const focusTargetRef = React.useRef(props.focusTarget)
  const focusTargetKeyRef = React.useRef(focusTargetKey)

  React.useEffect(() => {
    focusTargetRef.current = props.focusTarget
    focusTargetKeyRef.current = focusTargetKey
  }, [focusTargetKey, props.focusTarget])

  React.useEffect(() => {
    const target = props.focusTarget
    if (!target || !focusTargetKey) return
    pendingFocusKey.current = focusTargetKey
    setBatchId(target.batchId || 'all')
    setTaskSearch(focusSearchText(target))
    setTasks((current) => ({ ...current, page: 1 }))
    setReviewScope(target.documentId ? 'document' : 'global')
    setReviewTab(target.tab ?? 'issues')
    setReviewPage(1)
    setReviewSearch('')
    setSelectedReviewIds([])
  }, [focusTargetKey, props.focusTarget])

  const loadBatches = React.useCallback(async () => {
    if (!props.ready) return
    try {
      const result = extractPaged(await props.requestData({ table: 'batches', page: 1, pageSize: 100 }))
      setBatches(result.items.flatMap(readBatchOption))
    } catch (reason) {
      props.onError(reason instanceof Error ? reason.message : String(reason))
    }
  }, [props.ready, props.requestData, props.onError])

  const loadTasks = React.useCallback(async () => {
    if (!props.ready) return
    const requestId = ++taskRequest.current
    setTaskLoading(true)
    try {
      const result = extractPaged(await props.requestData({
        table: 'documents',
        page: tasks.page,
        pageSize: tasks.pageSize,
        search: taskSearch,
        batchId: batchId === 'all' ? undefined : batchId
      }))
      if (requestId !== taskRequest.current) return
      setTasks(result)
      const target = focusTargetRef.current
      const focusFiltersReady = target
        ? batchId === (target.batchId || 'all') && taskSearch === focusSearchText(target)
        : false
      if (target && focusFiltersReady && pendingFocusKey.current && pendingFocusKey.current === focusTargetKeyRef.current) {
        const found = result.items.find((item) => {
          const documentId = readString(item['id']) ?? readString(item['documentId'])
          const runId = readString(item['latestRunId']) ?? readString(item['runId'])
          return (target.documentId && documentId === target.documentId) || (target.runId && runId === target.runId)
        })
        setSelectedTask(found)
        setReviewScope(found ? 'document' : 'global')
        setReviewTab(target.tab ?? 'issues')
        if (!window.matchMedia('(min-width: 1280px)').matches) setMobileDetailOpen(true)
        pendingFocusKey.current = undefined
        props.onFocusTargetHandled?.()
      } else {
        setSelectedTask((current) => {
          const currentId = readString(current?.['id'])
          return result.items.find((item) => readString(item['id']) === currentId) ?? result.items[0]
        })
      }
    } catch (reason) {
      props.onError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      if (requestId === taskRequest.current) setTaskLoading(false)
    }
  }, [props.ready, props.requestData, props.onError, props.onFocusTargetHandled, taskSearch, tasks.page, tasks.pageSize, batchId])

  const loadReview = React.useCallback(async () => {
    if (!props.ready || reviewTab === 'execution') return
    const documentId = reviewScope === 'document' ? readString(selectedTask?.['id']) ?? readString(selectedTask?.['documentId']) : undefined
    const runId = reviewScope === 'document' ? readString(selectedTask?.['latestRunId']) ?? readString(selectedTask?.['runId']) : undefined
    if (reviewScope === 'document' && !documentId) {
      setReview(EMPTY_PAGE)
      return
    }
    const requestId = ++reviewRequest.current
    setReviewLoading(true)
    try {
      const result = extractPaged(await props.requestData({
        table: reviewTab,
        page: reviewPage,
        pageSize: review.pageSize,
        search: reviewSearch,
        documentId,
        runId,
        batchId: reviewScope === 'global' && batchId !== 'all' ? batchId : undefined
      }))
      if (requestId !== reviewRequest.current) return
      setReview(result)
      setSelectedReviewIds([])
    } catch (reason) {
      props.onError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      if (requestId === reviewRequest.current) setReviewLoading(false)
    }
  }, [props.ready, props.requestData, props.onError, review.pageSize, reviewPage, reviewScope, reviewSearch, reviewTab, selectedTask, batchId])

  React.useEffect(() => {
    void loadBatches()
  }, [loadBatches, props.refreshToken])

  React.useEffect(() => {
    const timer = window.setTimeout(() => void loadTasks(), taskSearch ? 250 : 0)
    return () => window.clearTimeout(timer)
  }, [loadTasks, props.refreshToken])

  React.useEffect(() => {
    const timer = window.setTimeout(() => void loadReview(), reviewSearch ? 250 : 0)
    return () => window.clearTimeout(timer)
  }, [loadReview, props.refreshToken])

  React.useEffect(() => {
    if (window.matchMedia('(min-width: 1280px)').matches) setMobileDetailOpen(false)
  }, [selectedTask, reviewScope])

  const chooseTask = React.useCallback((item: ProcessingObject) => {
    setSelectedTask(item)
    setReviewScope('document')
    setReviewTab('characteristics')
    setReviewPage(1)
    setReviewSearch('')
    if (!window.matchMedia('(min-width: 1280px)').matches) setMobileDetailOpen(true)
  }, [])

  const chooseGlobalReview = React.useCallback(() => {
    setReviewScope('global')
    setReviewTab('characteristics')
    setReviewPage(1)
    setReviewSearch('')
    if (!window.matchMedia('(min-width: 1280px)').matches) setMobileDetailOpen(true)
  }, [])

  const runAction = React.useCallback(async (actionKey: string, input: ProcessingObject, targetId?: string, rethrow = false) => {
    props.onError('')
    setActionBusy(true)
    try {
      await props.executeAction(actionKey, input, targetId)
      if (actionKey === 'delete_drawing_document') {
        setSelectedTask(undefined)
        setReview(EMPTY_PAGE)
        setSelectedReviewIds([])
      }
      if (actionKey === 'export_drawing_characteristics_excel') {
        props.onDeliveryChanged()
      }
      await Promise.all([loadTasks(), loadReview()])
    } catch (reason) {
      props.onError(reason instanceof Error ? reason.message : String(reason))
      if (rethrow) throw reason
    } finally {
      setActionBusy(false)
    }
  }, [loadReview, loadTasks, props.executeAction, props.onDeliveryChanged, props.onError])

  const taskPane = (
    <Card className="flex min-h-0 min-w-0 flex-1 flex-col gap-0 overflow-hidden py-0 shadow-none xl:rounded-r-none xl:border-r-0">
      <CardContent className="flex h-12 shrink-0 items-center gap-2 border-b border-border p-2">
        <div className="relative min-w-0 flex-1">
          <ProcessingIcon name="search" className="absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label={text.searchTasks}
            className="h-8 pl-8"
            value={taskSearch}
            placeholder={text.searchTasks}
            onChange={(event) => {
              setTaskSearch(event.currentTarget.value)
              setTasks((current) => ({ ...current, page: 1 }))
            }}
          />
        </div>
        <Select
          value={batchId}
          onValueChange={(value) => {
            setBatchId(value)
            setTasks((current) => ({ ...current, page: 1 }))
            setReviewPage(1)
          }}
        >
          <SelectTrigger className="flex h-8 w-[150px] shrink-0" aria-label={text.batchFilter}>
            <SelectValue placeholder={text.batchFilter} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{text.allBatches}</SelectItem>
            {batches.map((batch) => (
              <SelectItem key={batch.id} value={batch.id}>
                {batch.name} · R{batch.batchRevision} · {batch.documentCount}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex shrink-0">
              <Button
                type="button"
                size="icon-sm"
                variant={reviewScope === 'global' ? 'secondary' : 'outline'}
                aria-label={text.allReview}
                onClick={chooseGlobalReview}
              >
                <ProcessingIcon name="review" />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>{text.allReview}</TooltipContent>
        </Tooltip>
      </CardContent>

      <div className="relative min-h-0 flex-1 overflow-auto">
        {taskLoading && <LoadingOverlay label={text.loading} />}
        {!taskLoading && tasks.items.length === 0 ? (
          <EmptyState icon="file" label={text.emptyTasks} hint={text.taskHint} />
        ) : (
          <Table variant="sm">
            <TableHeader>
              <TableRow className="bg-muted/60 hover:bg-muted/60">
                <TableHead className="sticky top-0 z-10 bg-muted/95">{text.drawing}</TableHead>
                <TableHead className="sticky top-0 z-10 w-28 bg-muted/95">{text.status}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tasks.items.map((item, index) => {
                const id = readString(item['id']) ?? String(index)
                const active = reviewScope === 'document' && readString(selectedTask?.['id']) === id
                const batchSummary = readTaskBatchSummary(item)
                return (
                  <TableRow
                    key={id}
                    tabIndex={0}
                    data-state={active ? 'selected' : undefined}
                    className="cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    onClick={() => chooseTask(item)}
                    onKeyDown={(event) => event.key === 'Enter' && chooseTask(item)}
                  >
                    <TableCell className="min-w-0 py-2.5">
                      <TruncatedText value={readString(item['fileName']) ?? id} className="max-w-[220px] font-medium" />
                      <div className="mt-1 flex max-w-[220px] items-center gap-2 overflow-hidden text-[11px] whitespace-nowrap text-muted-foreground">
                        <span className="truncate">{readString(item['materialNo']) ?? '—'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="shrink-0 uppercase">{readString(item['format']) ?? '—'}</span>
                      </div>
                      <div className="mt-0.5 flex max-w-[220px] items-center gap-1.5 overflow-hidden text-[11px] whitespace-nowrap text-muted-foreground">
                        <span className="shrink-0">{text.batch}:</span>
                        <TruncatedText value={batchSummary || '—'} className="max-w-[170px]" />
                      </div>
                    </TableCell>
                    <TableCell className="w-28 py-2.5 align-top">
                      <StatusBadge
                        value={readString(item['status'])}
                        errorCode={readString(item['runErrorCode'])}
                        locale={props.locale}
                      />
                      <div className="mt-1.5 whitespace-nowrap text-[10px] tabular-nums text-muted-foreground">
                        {formatDate(item['updatedAt'], props.locale)}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </div>
      <Pagination
        page={tasks.page}
        total={tasks.total}
        pageSize={tasks.pageSize}
        disabled={taskLoading}
        locale={props.locale}
        onPage={(page) => setTasks((current) => ({ ...current, page }))}
      />
    </Card>
  )

  const detailPane = (
    <ReviewDetail
      locale={props.locale}
      ready={props.ready}
      requestData={props.requestData}
      onError={props.onError}
      scope={reviewScope}
      task={selectedTask}
      tab={reviewTab}
      review={review}
      search={reviewSearch}
      loading={reviewLoading}
      actionBusy={actionBusy}
      selectedIds={selectedReviewIds}
      onTab={(tab) => {
        setReviewTab(tab)
        setReviewPage(1)
        setSelectedReviewIds([])
      }}
      onSearch={(value) => {
        setReviewSearch(value)
        setReviewPage(1)
      }}
      onSelectIds={setSelectedReviewIds}
      onPage={setReviewPage}
      onOpenSource={props.openSource}
      onOpenConversation={() => selectedTask && props.openConversation(selectedTask).catch((reason) => props.onError(reason instanceof Error ? reason.message : String(reason)))}
      onAction={(key, input, targetId) => void runAction(key, input, targetId)}
      onConfirmAction={(key, input, targetId) => runAction(key, input, targetId, true)}
    />
  )

  return (
    <TooltipProvider delayDuration={250}>
      <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden" aria-label={text.title}>
        <div className="hidden min-h-0 min-w-0 flex-1 grid-cols-[340px_minmax(0,1fr)] xl:grid">
          {taskPane}
          {detailPane}
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 xl:hidden">{taskPane}</div>
        <Sheet open={mobileDetailOpen} onOpenChange={setMobileDetailOpen}>
          <SheetContent className="gap-0 p-0 sm:max-w-[94vw]">
            <SheetHeader className="sr-only">
              <SheetTitle>{reviewScope === 'global' ? text.globalScope : readString(selectedTask?.['fileName']) ?? text.reviewScope}</SheetTitle>
              <SheetDescription>{text.taskHint}</SheetDescription>
            </SheetHeader>
            {detailPane}
          </SheetContent>
        </Sheet>
      </section>
    </TooltipProvider>
  )
}

function ReviewDetail(props: {
  locale: ProcessingLocale
  ready: boolean
  requestData: DrawingProcessingWorkbenchProps['requestData']
  onError: DrawingProcessingWorkbenchProps['onError']
  scope: ReviewScope
  task?: ProcessingObject
  tab: ReviewTab
  review: PagedResult
  search: string
  loading: boolean
  actionBusy: boolean
  selectedIds: string[]
  onTab: (tab: ReviewTab) => void
  onSearch: (value: string) => void
  onSelectIds: (ids: string[]) => void
  onPage: (page: number) => void
  onOpenSource: DrawingProcessingWorkbenchProps['openSource']
  onOpenConversation: () => void
  onAction: (key: string, input: ProcessingObject, targetId?: string) => void
  onConfirmAction: (key: string, input: ProcessingObject, targetId?: string) => Promise<void>
}): React.ReactElement {
  const text = processingText(props.locale)
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false)
  const [rerunDialogOpen, setRerunDialogOpen] = React.useState(false)
  const [issueToResolve, setIssueToResolve] = React.useState<ProcessingObject>()
  const [issueValue, setIssueValue] = React.useState('')
  const [issueUnit, setIssueUnit] = React.useState('')
  const [issueComment, setIssueComment] = React.useState('')
  const documentId = readString(props.task?.['id']) ?? readString(props.task?.['documentId'])
  const runId = readString(props.task?.['latestRunId']) ?? readString(props.task?.['runId'])
  const taskStatus = readString(props.task?.['status'])
  const taskAction = extractionTaskAction(taskStatus, readString(props.task?.['queueJobId']))
  const failureMessage = extractionFailureMessage(props.task)
  const characteristicIds = props.tab === 'characteristics'
    ? props.review.items.flatMap((item, index) =>
        isBulkReviewableCharacteristic(item) ? [readString(item['id']) ?? String(index)] : []
      )
    : []
  const allSelected = characteristicIds.length > 0 && characteristicIds.every((id) => props.selectedIds.includes(id))
  const someSelected = characteristicIds.some((id) => props.selectedIds.includes(id)) && !allSelected

  return (
    <>
    <Card className="flex min-h-0 min-w-0 flex-1 flex-col gap-0 overflow-hidden rounded-none py-0 shadow-none xl:rounded-r-lg">
      <div className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-3 py-2 pr-12 xl:pr-3">
        <div className="min-w-0">
          <div className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
            {props.scope === 'global' ? text.allReview : text.reviewScope}
          </div>
          <div className="mt-0.5 flex min-w-0 items-center gap-2">
            <TruncatedText
              value={props.scope === 'global' ? text.globalScope : readString(props.task?.['fileName']) ?? '—'}
              className="max-w-[360px] font-semibold"
            />
            {props.scope === 'document' && (
              <StatusBadge
                value={taskStatus}
                errorCode={readString(props.task?.['runErrorCode'])}
                locale={props.locale}
              />
            )}
          </div>
          {props.scope === 'document' && (
            <>
              <div className="mt-0.5 flex max-w-[560px] gap-2 overflow-hidden text-[11px] whitespace-nowrap text-muted-foreground">
                <span className="truncate">{text.materialNo}: {readString(props.task?.['materialNo']) ?? '—'}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{text.batch}: {readTaskBatchSummary(props.task) || '—'}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate font-mono">{runId ?? '—'}</span>
              </div>
              <DrawingClassificationReview
                locale={props.locale}
                ready={props.ready}
                task={props.task}
                busy={props.actionBusy}
                requestData={props.requestData}
                onError={props.onError}
                onOpenEvidence={(evidence) => props.onOpenSource({
                  documentId,
                  runId,
                  fileName: readString(props.task?.['fileName']),
                  evidence
                })}
                onCorrect={(input) => props.onConfirmAction('correct_drawing_classification', input, input.documentId)}
              />
            </>
          )}
        </div>
        {props.scope === 'document' && props.task && (
          <div className="flex shrink-0 items-center gap-1">
            <IconAction label={text.openSource} icon="file" disabled={!documentId} onClick={() => props.onOpenSource({ documentId, runId, fileName: readString(props.task?.['fileName']) })} />
            {taskAction === 'start' && <Button type="button" size="sm" disabled={!runId || props.actionBusy} onClick={() => props.onAction('start_drawing_extraction', { documentId, runId })}><ProcessingIcon name="play" />{text.start}</Button>}
            {readString(props.task['conversationId']) && <IconAction label={text.viewExecution} icon="message" onClick={props.onOpenConversation} />}
            {taskAction === 'restart' && <Button type="button" size="sm" variant="outline" disabled={!documentId || props.actionBusy} onClick={() => setRerunDialogOpen(true)}><ProcessingIcon name="play" />{text.rerun}</Button>}
            <IconAction label={text.export} icon="download" disabled={!documentId || !runId || props.actionBusy} onClick={() => props.onAction('export_drawing_characteristics_excel', { documentId, runId })} />
            <IconAction
              label={text.deleteTask}
              icon="trash"
              disabled={!documentId || props.actionBusy}
              destructive
              onClick={() => setDeleteDialogOpen(true)}
            />
          </div>
        )}
      </div>

      {props.scope === 'document' && failureMessage && (
        <div role="alert" className="mx-3 mt-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <span className="font-semibold">{text.failureReason}: </span>
          <span className="break-words">{failureMessage}</span>
        </div>
      )}

      <Tabs value={props.tab} onValueChange={(value) => isReviewTab(value) && props.onTab(value)} className="min-h-0 flex-1 gap-0">
        <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-2">
          <TabsList className="h-8" variant="default">
            <TabsTrigger value="characteristics"><ProcessingIcon name="review" />{text.characteristics}</TabsTrigger>
            <TabsTrigger value="issues"><ProcessingIcon name="issue" />{text.issues}</TabsTrigger>
            <TabsTrigger value="execution" disabled={props.scope === 'global'}><ProcessingIcon name="execution" />{text.execution}</TabsTrigger>
          </TabsList>
          {props.tab !== 'execution' && (
            <div className="relative min-w-[180px] flex-1">
              <ProcessingIcon name="search" className="absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label={text.searchReview}
                className="h-8 pl-8"
                value={props.search}
                placeholder={text.searchReview}
                onChange={(event) => props.onSearch(event.currentTarget.value)}
              />
            </div>
          )}
          {props.tab === 'characteristics' && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    aria-label={text.batchConfirm}
                    disabled={!props.selectedIds.length || props.actionBusy}
                    onClick={() => props.onAction('bulk_confirm_drawing_characteristics', { characteristicIds: props.selectedIds })}
                  >
                    <ProcessingIcon name="check" />
                    <span className="hidden 2xl:inline">{text.batchConfirm}</span>
                    <span>· {props.selectedIds.length}/{props.review.total}</span>
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent className="max-w-80" side="bottom" sideOffset={6}>{text.batchConfirmHint}</TooltipContent>
            </Tooltip>
          )}
        </div>

        {props.tab === 'execution' ? (
          <ExecutionPanel task={props.task} locale={props.locale} onOpen={props.onOpenConversation} />
        ) : (
          <div className="relative min-h-0 flex-1 overflow-auto">
            {props.loading && <LoadingOverlay label={text.loading} />}
            {!props.loading && props.review.items.length === 0 ? (
              <EmptyState icon={props.tab === 'issues' ? 'issue' : 'review'} label={text.emptyReview} />
            ) : (
              <ReviewTableView
                locale={props.locale}
                scope={props.scope}
                table={props.tab}
                items={props.review.items}
                selectedIds={props.selectedIds}
                allSelected={allSelected}
                someSelected={someSelected}
                onSelectIds={props.onSelectIds}
                onOpenSource={props.onOpenSource}
                onAction={props.onAction}
                onResolveIssue={(issue) => {
                  setIssueToResolve(issue)
                  setIssueValue('')
                  setIssueUnit('')
                  setIssueComment('')
                }}
              />
            )}
          </div>
        )}
      </Tabs>

      {props.tab !== 'execution' && (
        <Pagination
          page={props.review.page}
          total={props.review.total}
          pageSize={props.review.pageSize}
          disabled={props.loading}
          locale={props.locale}
          onPage={props.onPage}
        />
      )}
    </Card>
    <ConfirmationDialog
      open={rerunDialogOpen}
      title={text.rerunConfirmTitle}
      description={text.rerunConfirm}
      cancelLabel={text.cancel}
      confirmLabel={text.rerunConfirmAction}
      pendingLabel={text.rerunning}
      confirmDisabled={!documentId}
      onOpenChange={setRerunDialogOpen}
      onConfirm={() => props.onConfirmAction('retry_drawing_extraction', { documentId })}
    >
      <div className="rounded-md border border-border bg-muted/45 px-3 py-2 text-sm">
        <div className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
          {text.drawing}
        </div>
        <TruncatedText value={readString(props.task?.['fileName']) ?? '—'} className="mt-1 max-w-full font-medium" />
      </div>
    </ConfirmationDialog>
    <ConfirmationDialog
      open={deleteDialogOpen}
      title={text.deleteConfirmTitle}
      description={text.deleteConfirm}
      cancelLabel={text.cancel}
      confirmLabel={text.deleteConfirmAction}
      pendingLabel={text.deleting}
      tone="destructive"
      confirmDisabled={!documentId}
      onOpenChange={setDeleteDialogOpen}
      onConfirm={() => props.onConfirmAction('delete_drawing_document', { documentId })}
    >
      <div className="rounded-md border border-border bg-muted/45 px-3 py-2 text-sm">
        <div className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
          {text.drawing}
        </div>
        <TruncatedText value={readString(props.task?.['fileName']) ?? '—'} className="mt-1 max-w-full font-medium" />
      </div>
    </ConfirmationDialog>
    <Dialog
      open={Boolean(issueToResolve)}
      onOpenChange={(open) => {
        if (!open && !props.actionBusy) setIssueToResolve(undefined)
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{text.resolveIssueTitle}</DialogTitle>
          <DialogDescription>{text.resolveIssueHint}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="rounded-md border border-border bg-muted/45 px-3 py-2 text-xs">
            <div className="font-medium text-foreground">{readString(issueToResolve?.['attributeCode']) ?? readString(issueToResolve?.['type']) ?? '—'}</div>
            <div className="mt-1 text-muted-foreground">{readString(issueToResolve?.['message']) ?? '—'}</div>
          </div>
          {readString(issueToResolve?.['type']) === 'missing_required' && (
            <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="drawing-issue-value">{text.requiredValue}</Label>
                <Input id="drawing-issue-value" value={issueValue} placeholder={text.requiredValuePlaceholder} onChange={(event) => setIssueValue(event.currentTarget.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="drawing-issue-unit">{text.optionalUnit}</Label>
                <Input id="drawing-issue-unit" value={issueUnit} onChange={(event) => setIssueUnit(event.currentTarget.value)} />
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="drawing-issue-comment">{text.resolutionComment}</Label>
            <Textarea id="drawing-issue-comment" value={issueComment} placeholder={text.resolutionCommentPlaceholder} onChange={(event) => setIssueComment(event.currentTarget.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={props.actionBusy} onClick={() => setIssueToResolve(undefined)}>{text.cancel}</Button>
          <Button
            type="button"
            disabled={props.actionBusy || !issueComment.trim() || (readString(issueToResolve?.['type']) === 'missing_required' && !issueValue.trim())}
            onClick={() => {
              if (!issueToResolve) return
              void props.onConfirmAction('resolve_drawing_review_issue', {
                issueId: issueToResolve['id'],
                decision: 'resolved',
                displayValue: issueValue.trim() || undefined,
                unit: issueUnit.trim() || undefined,
                comment: issueComment.trim()
              }, readString(issueToResolve['id'])).then(() => setIssueToResolve(undefined))
            }}
          >
            <ProcessingIcon name="check" />{text.saveResolution}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  )
}

function ReviewTableView(props: {
  locale: ProcessingLocale
  scope: ReviewScope
  table: ReviewTable
  items: ProcessingObject[]
  selectedIds: string[]
  allSelected: boolean
  someSelected: boolean
  onSelectIds: (ids: string[]) => void
  onOpenSource: DrawingProcessingWorkbenchProps['openSource']
  onAction: (key: string, input: ProcessingObject, targetId?: string) => void
  onResolveIssue: (issue: ProcessingObject) => void
}): React.ReactElement {
  const text = processingText(props.locale)
  const columns = reviewColumns(props.table, props.scope)
  const visibleIds = props.items.flatMap((item, index) =>
    props.table !== 'characteristics' || isBulkReviewableCharacteristic(item)
      ? [readString(item['id']) ?? String(index)]
      : []
  )

  return (
    <Table variant="sm" className={props.table === 'characteristics' ? 'min-w-[1320px]' : 'min-w-[1120px]'}>
      <TableHeader>
        <TableRow className="bg-muted/60 hover:bg-muted/60">
          {props.table === 'characteristics' && (
            <TableHead className="sticky top-0 z-20 w-10 bg-muted/95">
              <Checkbox
                checked={props.allSelected ? true : props.someSelected ? 'indeterminate' : false}
                aria-label={text.selectCurrentPage}
                onCheckedChange={(checked) => props.onSelectIds(checked ? Array.from(new Set([...props.selectedIds, ...visibleIds])) : props.selectedIds.filter((id) => !visibleIds.includes(id)))}
              />
            </TableHead>
          )}
          {columns.map((column) => <TableHead key={column} className="sticky top-0 z-20 bg-muted/95">{columnLabel(column, props.locale)}</TableHead>)}
          <TableHead className="sticky top-0 right-0 z-30 w-20 bg-muted/95 text-right">{text.actions}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {props.items.map((item, index) => {
          const id = readString(item['id']) ?? String(index)
          const reviewable = props.table !== 'characteristics' || isBulkReviewableCharacteristic(item)
          return (
            <TableRow key={id}>
              {props.table === 'characteristics' && (
                <TableCell className="w-10 align-top">
                  <Checkbox
                    checked={props.selectedIds.includes(id)}
                    disabled={!reviewable}
                    aria-label={`${text.selected}: ${id}`}
                    onCheckedChange={() => props.onSelectIds(props.selectedIds.includes(id) ? props.selectedIds.filter((value) => value !== id) : [...props.selectedIds, id])}
                  />
                </TableCell>
              )}
              {columns.map((column) => (
                <ReviewCell key={column} item={item} column={column} locale={props.locale} onOpenSource={props.onOpenSource} />
              ))}
              <TableCell className="sticky right-0 z-10 w-20 bg-background/95 text-right align-top backdrop-blur-sm">
                {props.table === 'characteristics' ? (
                  <Button size="xs" variant="secondary" onClick={() => props.onAction('review_drawing_characteristic', { characteristicId: item['id'], decision: 'accept' }, id)}>
                    <ProcessingIcon name="check" />{text.approve}
                  </Button>
                ) : (
                  <Button size="xs" variant="secondary" onClick={() => props.onResolveIssue(item)}>
                    <ProcessingIcon name="check" />{text.resolve}
                  </Button>
                )}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function isBulkReviewableCharacteristic(item: ProcessingObject): boolean {
  return ['needs_review', 'validated', 'confirmed'].includes(readString(item['status']) ?? '')
}

function ReviewCell(props: {
  item: ProcessingObject
  column: string
  locale: ProcessingLocale
  onOpenSource: DrawingProcessingWorkbenchProps['openSource']
}): React.ReactElement {
  const value = props.item[props.column]
  const documentId = readString(props.item['documentId'])
  const runId = readString(props.item['runId'])
  const fileName = readString(props.item['fileName'])
  const clickable = props.column === 'fileName' || props.column === 'evidence' || props.column === 'attributeCode'
  const content = renderReviewValue(props.item, props.column, props.locale)
  return (
    <TableCell className={reviewCellClass(props.column)}>
      {clickable ? (
        <button
          type="button"
          aria-label={`${processingText(props.locale).openSource}: ${displayValue(value)}`}
          className={cn(
            'block max-w-full cursor-pointer overflow-hidden rounded-sm text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
            props.column === 'attributeCode'
              ? 'text-primary hover:underline hover:decoration-dotted hover:underline-offset-4'
              : 'hover:text-primary'
          )}
          onClick={() => props.onOpenSource({ documentId, runId, fileName, evidence: props.column === 'fileName' ? undefined : props.item })}
        >
          {content}
        </button>
      ) : content}
    </TableCell>
  )
}

function renderReviewValue(item: ProcessingObject, column: string, locale: ProcessingLocale): React.ReactNode {
  const value = item[column]
  if (column === 'status' || column === 'runStatus') return <StatusBadge value={readString(value)} locale={locale} />
  if (column === 'severity' || column === 'type') return <Badge variant="outline" className={statusBadgeClass(readString(value))}>{readString(value) ?? '—'}</Badge>
  if (column === 'confidence') {
    const confidence = readNumber(value)
    return <span className="whitespace-nowrap tabular-nums">{confidence === undefined ? '—' : confidence.toFixed(3)}</span>
  }
  if (column === 'attributeCode') {
    const code = readString(value) ?? '—'
    const label = readString(item['attributeLabel'])
    return (
      <div className="min-w-36 overflow-hidden whitespace-nowrap">
        <span className="flex max-w-[220px] items-center gap-1.5 overflow-hidden font-medium">
          <TruncatedText value={label ?? code} className="max-w-[190px]" />
          <Icon icon={ExternalLinkIcon} aria-hidden="true" className="size-3.5 shrink-0 opacity-65" />
        </span>
        {label && label !== code && <TruncatedText value={code} className="mt-0.5 max-w-[220px] font-mono text-xs text-muted-foreground" />}
      </div>
    )
  }
  if (column === 'evidence') return <TruncatedText value={evidenceSummary(item)} className="max-w-[380px]" />
  if (['fileName', 'documentMaterialNo', 'displayValue', 'unit', 'componentPath'].includes(column)) {
    return <TruncatedText value={displayValue(value)} className={cellTextWidth(column)} />
  }
  return <span>{displayValue(value)}</span>
}

function ExecutionPanel(props: { task?: ProcessingObject; locale: ProcessingLocale; onOpen: () => void }): React.ReactElement {
  const text = processingText(props.locale)
  const conversationId = readString(props.task?.['conversationId'])
  const values = [
    [text.run, readString(props.task?.['latestRunId']) ?? readString(props.task?.['runId'])],
    [text.conversation, conversationId],
    [text.thread, readString(props.task?.['threadId'])],
    [text.executionId, readString(props.task?.['executionId'])]
  ]
  return (
    <div className="min-h-0 flex-1 overflow-auto p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {values.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-border bg-muted/20 p-3">
            <div className="text-xs text-muted-foreground">{label}</div>
            <TruncatedText value={value ?? '—'} className="mt-1 max-w-full font-mono text-xs" />
          </div>
        ))}
      </div>
      <Button className="mt-4" size="sm" disabled={!conversationId} onClick={props.onOpen}>
        <ProcessingIcon name="message" />{text.viewExecution}
      </Button>
      {!conversationId && <p className="mt-2 text-xs text-muted-foreground">{text.noExecution}</p>}
    </div>
  )
}

function IconAction(props: { label: string; icon: IconName; disabled?: boolean; destructive?: boolean; onClick: () => void }): React.ReactElement {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex shrink-0">
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={props.label}
            disabled={props.disabled}
            className={props.destructive ? 'text-destructive hover:text-destructive' : undefined}
            onClick={props.onClick}
          >
            <ProcessingIcon name={props.icon} />
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>{props.label}</TooltipContent>
    </Tooltip>
  )
}

function Pagination(props: {
  page: number
  total: number
  pageSize: number
  disabled: boolean
  locale: ProcessingLocale
  onPage: (page: number) => void
}): React.ReactElement {
  const text = processingText(props.locale)
  const pages = Math.max(1, Math.ceil(props.total / props.pageSize))
  return (
    <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-t border-border px-2 text-xs text-muted-foreground">
      <span className="whitespace-nowrap tabular-nums">{props.total}</span>
      <div className="flex items-center gap-2">
        <Button size="xs" variant="outline" disabled={props.disabled || props.page <= 1} onClick={() => props.onPage(props.page - 1)}>{text.previous}</Button>
        <span className="min-w-14 text-center whitespace-nowrap tabular-nums">{text.page} {props.page}/{pages}</span>
        <Button size="xs" variant="outline" disabled={props.disabled || props.page >= pages} onClick={() => props.onPage(props.page + 1)}>{text.next}</Button>
      </div>
    </div>
  )
}

function TruncatedText(props: { value: string; className?: string }): React.ReactElement {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={cn('block overflow-hidden text-ellipsis whitespace-nowrap', props.className)}>{props.value}</span>
      </TooltipTrigger>
      <TooltipContent className="max-w-[440px] whitespace-pre-wrap break-words">{props.value}</TooltipContent>
    </Tooltip>
  )
}

function StatusBadge(props: { value?: string; errorCode?: string; locale: ProcessingLocale }): React.ReactElement {
  const value = extractionDisplayStatus(props.value, props.errorCode)
  const statuses = processingText(props.locale).statuses
  const label = value in statuses ? statuses[value as keyof typeof statuses] : value
  return <Badge variant="outline" className={cn('whitespace-nowrap', statusBadgeClass(value))}>{label}</Badge>
}

function LoadingOverlay({ label }: { label: string }): React.ReactElement {
  return (
    <div className="absolute inset-0 z-40 grid place-items-center bg-background/75 backdrop-blur-[1px]">
      <div className="flex items-center gap-2 text-sm text-muted-foreground"><span className="size-2 animate-pulse rounded-full bg-primary" />{label}</div>
    </div>
  )
}

function EmptyState({ icon, label, hint }: { icon: IconName; label: string; hint?: string }): React.ReactElement {
  return (
    <div className="grid h-full min-h-48 place-items-center p-6 text-center">
      <div>
        <div className="mx-auto grid size-10 place-items-center rounded-lg border border-border bg-muted text-muted-foreground"><ProcessingIcon name={icon} /></div>
        <div className="mt-3 text-sm font-medium">{label}</div>
        {hint && <p className="mt-1 max-w-sm text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  )
}

function ProcessingIcon({ name, className }: { name: IconName; className?: string }): React.ReactElement {
  const icons: Record<IconName, IconSvgElement> = {
    search: Search01Icon,
    review: ListChecksIcon,
    issue: Alert02Icon,
    execution: SquareTerminalIcon,
    file: FileTextIcon,
    play: PlayIcon,
    message: MessageSquareTextIcon,
    download: Download01Icon,
    check: Tick02Icon,
    trash: Delete02Icon
  }
  const icon = icons[name]
  return <Icon icon={icon} aria-hidden="true" strokeWidth={1.8} className={cn('size-4 shrink-0', className)} />
}

export function reviewColumns(table: ReviewTable, scope: ReviewScope): string[] {
  const sourceColumns = scope === 'global' ? ['fileName', 'documentMaterialNo', 'runStatus'] : []
  return table === 'characteristics'
    ? [...sourceColumns, 'status', 'attributeCode', 'componentPath', 'displayValue', 'unit', 'confidence', 'evidence']
    : [...sourceColumns, 'status', 'type', 'attributeCode', 'componentPath', 'severity', 'message']
}

export function reviewCellClass(column: string): string {
  return cn(
    'align-top',
    column === 'fileName' && 'min-w-48 max-w-60 whitespace-nowrap',
    column === 'documentMaterialNo' && 'min-w-36 max-w-48 whitespace-nowrap',
    column === 'displayValue' && 'min-w-40 max-w-60 whitespace-nowrap tabular-nums',
    column === 'unit' && 'min-w-20 max-w-28 whitespace-nowrap',
    column === 'evidence' && 'min-w-72 max-w-[420px] whitespace-nowrap',
    column === 'confidence' && 'min-w-24 whitespace-nowrap tabular-nums',
    (column === 'status' || column === 'runStatus') && 'min-w-28 whitespace-nowrap',
    column === 'componentPath' && 'min-w-32 max-w-52 whitespace-nowrap'
  )
}

function cellTextWidth(column: string): string {
  if (column === 'fileName') return 'max-w-56'
  if (column === 'documentMaterialNo') return 'max-w-44 font-mono'
  if (column === 'displayValue') return 'max-w-56'
  if (column === 'unit') return 'max-w-24'
  return 'max-w-48 font-mono text-xs'
}

function columnLabel(column: string, locale: ProcessingLocale): string {
  const text = processingText(locale)
  const labels: Record<string, string> = {
    fileName: text.drawing, documentMaterialNo: text.materialNo, runStatus: text.runStatus, attributeCode: text.attribute,
    componentPath: text.component, displayValue: text.value, unit: text.unit, status: text.reviewStatus,
    confidence: text.confidence, evidence: text.evidence, type: text.type, severity: text.severity, message: text.description
  }
  return labels[column] ?? column
}

export function evidenceSummary(item: ProcessingObject): string {
  const evidence = item['evidence']
  const first = Array.isArray(evidence) ? evidence.find(isProcessingObject) : undefined
  if (!first) return '—'
  const page = readNumber(first['page'])
  const method = readString(first['method'])
  const content = readString(first['text']) ?? displayValue(first)
  return [`P${page ?? '—'}`, method, content].filter(Boolean).join(' · ')
}

function displayValue(value: ProcessingValue | undefined): string {
  if (value === undefined || value === null || value === '') return '—'
  if (Array.isArray(value)) return value.map(displayValue).join(', ')
  if (isProcessingObject(value)) return JSON.stringify(value)
  return String(value)
}

function readBatchOption(item: ProcessingObject): BatchOption[] {
  const id = readString(item['id'])
  const name = readString(item['name'])
  if (!id || !name) return []
  return [{
    id,
    name,
    batchRevision: readNumber(item['batchRevision']) ?? 1,
    documentCount: readNumber(item['documentCount']) ?? 0
  }]
}

function readTaskBatchSummary(item?: ProcessingObject): string {
  if (!item) return ''
  const batches = Array.isArray(item['batches']) ? item['batches'].filter(isProcessingObject) : []
  if (batches.length) {
    const first = batches[0]
    const name = readString(first['name']) ?? readString(first['id'])
    const revision = readNumber(first['batchRevision'])
    const suffix = batches.length > 1 ? ` +${batches.length - 1}` : ''
    return [name, revision ? `R${revision}` : undefined].filter(Boolean).join(' · ') + suffix
  }
  const name = readString(item['batchName'])
  if (!name) return ''
  const revision = readNumber(item['batchRevision'])
  return [name, revision ? `R${revision}` : undefined].filter(Boolean).join(' · ')
}

function materialNoFromKey(value?: string): string {
  if (!value?.startsWith('material:')) return ''
  return value.slice('material:'.length)
}

function focusSearchText(target: DrawingProcessingFocusTarget): string {
  return target.fileName || target.materialNo || materialNoFromKey(target.materialKey) || ''
}

function statusBadgeClass(status?: string): string {
  if (status && ['confirmed', 'validated', 'succeeded'].includes(status)) return 'xui-status-success'
  if (status && ['needs_review', 'candidate', 'queued', 'classifying', 'extracting', 'finalizing', 'pending', 'open'].includes(status)) return 'xui-status-warning'
  if (status && ['failed', 'dispatch_failed', 'extraction_failed', 'unsupported', 'rejected'].includes(status)) return 'border-destructive/30 bg-destructive/10 text-destructive'
  return 'border-border bg-muted text-muted-foreground'
}

export function extractPaged(response: ProcessingObject): PagedResult {
  const envelope = readObject(response['data']) ?? readObject(response['payload']) ?? response
  const meta = readObject(envelope['meta']) ?? envelope
  const table = readObject(meta['table']) ?? readObject(envelope['table']) ?? meta
  const items = Array.isArray(table['items']) ? table['items'].filter(isProcessingObject) : []
  return {
    items,
    total: readNumber(table['total']) ?? items.length,
    page: readNumber(table['page']) ?? 1,
    pageSize: readNumber(table['pageSize']) ?? 25
  }
}

function readObject(value: ProcessingValue | undefined): ProcessingObject | undefined {
  return isProcessingObject(value) ? value : undefined
}

function isProcessingObject(value: ProcessingValue | undefined): value is ProcessingObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readString(value: ProcessingValue | undefined): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function readNumber(value: ProcessingValue | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function formatDate(value: ProcessingValue | undefined, locale: ProcessingLocale): string {
  const raw = readString(value)
  if (!raw) return '—'
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) return raw
  return formatRemoteDate(date, locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function isReviewTab(value: string): value is ReviewTab {
  return value === 'characteristics' || value === 'issues' || value === 'execution'
}
