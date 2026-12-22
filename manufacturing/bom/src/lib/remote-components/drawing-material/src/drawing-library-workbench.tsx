import * as React from 'react'
import { BookOpenTextIcon } from '@hugeicons/core-free-icons'
import {
  Icon,
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  ScrollArea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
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
  cn
} from '@xpert-ai/shadcn-ui'
import { createRemoteI18n, defineRemoteMessages, formatRemoteDate, type DrawingMaterialLocale } from './i18n'

type LibraryPrimitive = string | number | boolean | null
type LibraryValue = LibraryPrimitive | LibraryObject | LibraryValue[]
export interface LibraryObject {
  [key: string]: LibraryValue | undefined
}

interface DrawingLibraryWorkbenchProps {
  locale: DrawingMaterialLocale
  ready: boolean
  refreshToken: number
  requestData: (query: LibraryObject) => Promise<LibraryObject>
  executeAction: (actionKey: string, input: LibraryObject) => Promise<LibraryObject>
  executeFileAction: (file: File, input: LibraryObject) => Promise<LibraryObject>
  openSource: (source: { documentId: string; runId?: string; fileName?: string }) => void
  openKnowledgebase: (knowledgebaseId: string) => Promise<void>
  onError: (message: string) => void
}

interface LibraryDocument {
  id: string
  fileName: string
  format: string
  materialNo?: string
  status: string
  latestRunId?: string
  runStatus?: string
  categoryCode?: string
  registryVersion?: string
  characteristicCount: number
  confirmedCount: number
  issueCount: number
  indexStatus: string
  batchCount: number
  updatedAt?: string
}

interface AttributeFilter {
  id: string
  attributeCode: string
  operator: 'eq' | 'contains' | 'gte' | 'lte'
  value: string
  unit: string
}

interface SimilarityCandidate {
  documentId: string
  runId?: string
  fileName: string
  materialNo?: string
  categoryCode?: string
  registryVersion?: string
  status: string
  score: number
  structuredScore: number
  semanticScore: number
  exactDuplicate: boolean
  matches: LibraryObject[]
  differences: LibraryObject[]
  missing: LibraryObject[]
  riskFlags: string[]
}

interface SimilaritySearch {
  id: string
  queryDocumentId: string
  queryRunId?: string
  status: string
  candidates: SimilarityCandidate[]
  warnings: string[]
  errorMessage?: string
}

interface BatchOption {
  id: string
  name: string
  batchRevision: number
}

export interface DrawingLibraryKnowledgebaseLink {
  enabled: boolean
  id?: string
}

const TEXT = defineRemoteMessages({
  'zh-Hans': {
    title: '图纸库', search: '搜索文件名或物料号', uploadMatch: '上传并匹配', refresh: '刷新', filters: '属性筛选',
    batchFilter: '批次筛选', allBatches: '全部批次',
    openKnowledgebase: '打开知识库', knowledgebaseNotConfigured: '请先在插件配置中指定图纸库知识库',
    reindex: '重建语义索引', allStatuses: '全部运行状态', allIndex: '全部索引状态', file: '图纸文件',
    material: '识别物料', category: '类别 / 版本', characteristics: '特性', status: '运行状态', index: '语义索引',
    updated: '更新时间', actions: '操作', details: '查看详情', open: '打开原图', rerun: '重新处理', similar: '查找相似图纸',
    empty: '暂无图纸资产', emptyHint: '上传一张图纸，完成识别后即可进行结构化与语义混合匹配。',
    previous: '上一页', next: '下一页', records: '条图纸', issues: '异常', batches: '所属批次',
    latestRun: '最新识别运行', materials: '关联物料特性', evidence: '证据', searchHistory: '相似检索记录',
    similarityTitle: '相似图纸推荐', similarityHint: '推荐仅供人工判断，不会自动合并物料或修改图纸关联。',
    score: '综合', structured: '特性', semantic: '语义', exact: '完全重复', matches: '匹配', differences: '差异', missing: '缺失',
    risk: '风险', warning: '降级提示', waiting: '等待识别完成', running: '正在计算相似度', failed: '检索失败', noCandidates: '暂无达到阈值的候选图纸',
    addToBatch: '添加到批次', selectBatch: '选择目标批次', added: '已添加', filterHint: '复杂属性筛选会在服务端按租户与组织范围执行。',
    attribute: '属性代码', operator: '操作符', value: '值', unit: '单位', addFilter: '添加筛选', apply: '应用筛选', clear: '清空', remove: '移除',
    confirmed: '已确认', notIndexed: '未索引', indexed: '已索引', indexing: '索引中', notConfigured: '未配置',
    needsReview: '待审核', exactDuplicate: '文件 SHA-256 完全相同，已复用图纸库资产。', categoryFilter: '类别代码'
  },
  'en-US': {
    title: 'Drawing library', search: 'Search file name or material number', uploadMatch: 'Upload & match', refresh: 'Refresh', filters: 'Attribute filters',
    batchFilter: 'Batch filter', allBatches: 'All batches',
    openKnowledgebase: 'Open knowledgebase', knowledgebaseNotConfigured: 'Configure a drawing-library knowledgebase in the plugin settings',
    reindex: 'Rebuild semantic index', allStatuses: 'All run statuses', allIndex: 'All index statuses', file: 'Drawing file',
    material: 'Recognized material', category: 'Category / version', characteristics: 'Characteristics', status: 'Run status', index: 'Semantic index',
    updated: 'Updated', actions: 'Actions', details: 'View details', open: 'Open source', rerun: 'Process again', similar: 'Find similar',
    empty: 'No drawing assets', emptyHint: 'Upload a drawing to extract it and run hybrid structured and semantic matching.',
    previous: 'Previous', next: 'Next', records: 'drawings', issues: 'Issues', batches: 'Batches',
    latestRun: 'Latest extraction run', materials: 'Linked material characteristics', evidence: 'Evidence', searchHistory: 'Similarity history',
    similarityTitle: 'Similar drawing recommendations', similarityHint: 'Recommendations are for review only and never merge materials or alter associations automatically.',
    score: 'Overall', structured: 'Structured', semantic: 'Semantic', exact: 'Exact duplicate', matches: 'Matches', differences: 'Differences', missing: 'Missing',
    risk: 'Risk', warning: 'Fallback warning', waiting: 'Waiting for extraction', running: 'Calculating similarity', failed: 'Search failed', noCandidates: 'No candidate reached the score threshold',
    addToBatch: 'Add to batch', selectBatch: 'Select target batch', added: 'Added', filterHint: 'Complex attribute filters are evaluated server-side within tenant and organization scope.',
    attribute: 'Attribute code', operator: 'Operator', value: 'Value', unit: 'Unit', addFilter: 'Add filter', apply: 'Apply filters', clear: 'Clear', remove: 'Remove',
    confirmed: 'confirmed', notIndexed: 'Not indexed', indexed: 'Indexed', indexing: 'Indexing', notConfigured: 'Not configured',
    needsReview: 'Needs review', exactDuplicate: 'The SHA-256 is identical; the existing drawing library asset was reused.', categoryFilter: 'Category code'
  }
})

const RUN_STATUS_LABELS: Readonly<Record<DrawingMaterialLocale, Readonly<Record<string, string>>>> = {
  'en-US': { needs_review: 'Needs review', skipped: 'Skipped (no material no.)', waiting_for_extraction: 'Waiting for extraction' },
  'zh-Hans': { validated: '已验证', needs_review: '待审核', queued: '排队中', classifying: '分类中', extracting: '提取中', finalizing: '收尾中', failed: '失败', skipped: '已跳过（无物料号）', succeeded: '已完成', running: '运行中', waiting_for_extraction: '等待识别', confirmed: '已确认', unknown: '未知' }
}

const RUN_STATUSES = ['validated', 'needs_review', 'queued', 'classifying', 'extracting', 'finalizing', 'failed', 'skipped']
const INDEX_STATUSES = ['indexed', 'queued', 'indexing', 'failed', 'not_indexed', 'not_configured']

export function DrawingLibraryWorkbench(props: DrawingLibraryWorkbenchProps): React.ReactElement {
  const text = createRemoteI18n(TEXT, props.locale).messages
  const [documents, setDocuments] = React.useState<LibraryDocument[]>([])
  const [total, setTotal] = React.useState(0)
  const [page, setPage] = React.useState(1)
  const [search, setSearch] = React.useState('')
  const [status, setStatus] = React.useState('all')
  const [indexStatus, setIndexStatus] = React.useState('all')
  const [categoryCode, setCategoryCode] = React.useState('')
  const [batchId, setBatchId] = React.useState('all')
  const [filters, setFilters] = React.useState<AttributeFilter[]>([])
  const [filterOpen, setFilterOpen] = React.useState(false)
  const [detailOpen, setDetailOpen] = React.useState(false)
  const [detail, setDetail] = React.useState<LibraryObject>()
  const [similarityOpen, setSimilarityOpen] = React.useState(false)
  const [similarity, setSimilarity] = React.useState<SimilaritySearch>()
  const [batches, setBatches] = React.useState<BatchOption[]>([])
  const [targetBatchId, setTargetBatchId] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [addedDocuments, setAddedDocuments] = React.useState<string[]>([])
  const [knowledgebase, setKnowledgebase] = React.useState<DrawingLibraryKnowledgebaseLink>({ enabled: false })
  const uploadRef = React.useRef<HTMLInputElement>(null)
  const pageSize = 25

  const load = React.useCallback(async (nextPage = page) => {
    if (!props.ready) return
    setBusy(true)
    try {
      const response = await props.requestData({
        table: 'drawing_library',
        page: nextPage,
        pageSize,
        search: search.trim() || undefined,
        status: status === 'all' ? undefined : status,
        indexStatus: indexStatus === 'all' ? undefined : indexStatus,
        categoryCode: categoryCode.trim() || undefined,
        batchId: batchId === 'all' ? undefined : batchId,
        filtersJson: filters.length ? JSON.stringify(filters.map(({ attributeCode, operator, value, unit }) => ({ attributeCode, operator, value, unit: unit || undefined }))) : undefined
      })
      const table = readTable(response)
      setDocuments(table.items.flatMap(readDocument))
      setTotal(table.total)
      setPage(table.page)
      setKnowledgebase(readDrawingLibraryKnowledgebaseLink(response))
    } finally {
      setBusy(false)
    }
  }, [batchId, categoryCode, filters, indexStatus, page, props.ready, props.requestData, search, status])

  React.useEffect(() => {
    void load(1).catch((reason) => props.onError(errorMessage(reason)))
  }, [props.ready, props.refreshToken])

  React.useEffect(() => {
    void loadBatches().catch((reason) => props.onError(errorMessage(reason)))
  }, [props.ready, props.refreshToken])

  React.useEffect(() => {
    if (!props.ready) return
    void load(1).catch((reason) => props.onError(errorMessage(reason)))
  }, [status, indexStatus, batchId])

  React.useEffect(() => {
    if (!similarityOpen || !similarity || !['queued', 'running', 'waiting_for_extraction'].includes(similarity.status)) return
    const timer = window.setInterval(() => {
      void loadSimilarity(similarity.id).catch((reason) => props.onError(errorMessage(reason)))
    }, 5_000)
    return () => window.clearInterval(timer)
  }, [similarity?.id, similarity?.status, similarityOpen])

  const loadBatches = async () => {
    if (batches.length) return
    const response = await props.requestData({ table: 'batches', page: 1, pageSize: 100 })
    const next = readTable(response).items.flatMap((item) => {
      const id = readString(item, 'id')
      const name = readString(item, 'name')
      return id && name ? [{ id, name, batchRevision: readNumber(item, 'batchRevision') ?? 1 }] : []
    })
    setBatches(next)
    setTargetBatchId((current) => current || next[0]?.id || '')
  }

  const openDetail = async (document: LibraryDocument) => {
    setBusy(true)
    setDetailOpen(true)
    try {
      const response = await props.requestData({ table: 'drawing_library_detail', documentId: document.id })
      setDetail(readDetail(response))
    } finally {
      setBusy(false)
    }
  }

  const loadSimilarity = async (searchId: string) => {
    const response = await props.requestData({ table: 'drawing_similarity_search_detail', searchId })
    const next = readSimilarity(readDetail(response))
    if (next) setSimilarity(next)
  }

  const startSimilarity = async (document: LibraryDocument) => {
    setBusy(true)
    setSimilarityOpen(true)
    setAddedDocuments([])
    try {
      await loadBatches()
      const response = await props.executeAction('start_drawing_similarity_search', {
        documentId: document.id,
        runId: document.latestRunId
      })
      const data = readActionData(response)
      const searchId = readString(data, 'searchId')
      if (!searchId) throw new Error('Similarity search id was not returned')
      await loadSimilarity(searchId)
    } finally {
      setBusy(false)
    }
  }

  const uploadAndMatch = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setBusy(true)
    setSimilarityOpen(true)
    setAddedDocuments([])
    try {
      await loadBatches()
      const response = await props.executeFileAction(file, {})
      const data = readActionData(response)
      const searchId = readString(data, 'searchId')
      if (!searchId) throw new Error('Similarity search id was not returned')
      await loadSimilarity(searchId)
      await load(1)
    } finally {
      setBusy(false)
    }
  }

  const rerun = async (document: LibraryDocument) => {
    setBusy(true)
    try {
      await props.executeAction('retry_drawing_extraction', { documentId: document.id })
      await load(page)
    } finally {
      setBusy(false)
    }
  }

  const reindex = async () => {
    setBusy(true)
    try {
      await props.executeAction('reindex_drawing_library', {})
      await load(page)
    } finally {
      setBusy(false)
    }
  }

  const addToBatch = async (candidate: SimilarityCandidate) => {
    if (!targetBatchId) return
    setBusy(true)
    try {
      await props.executeAction('add_drawing_batch_documents', { batchId: targetBatchId, documentIds: [candidate.documentId] })
      setAddedDocuments((current) => [...current, candidate.documentId])
    } finally {
      setBusy(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const detailDocument = readObject(detail, 'document')
  const detailCharacteristics = readArray(detail, 'characteristics').filter(isObject)
  const detailBatches = readArray(detail, 'batches').filter(isObject)
  const detailSearches = readArray(detail, 'searches').filter(isObject)

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden">
        <Card className="shrink-0 gap-0 py-0 shadow-none">
          <CardContent className="flex h-11 items-center gap-2 overflow-x-auto px-2.5 py-1.5 [scrollbar-width:none]">
            <span className="shrink-0 text-sm font-semibold">{text.title}</span>
            <div className="relative min-w-[220px] max-w-[520px] flex-1">
              <LibraryIcon name="search" className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input className="h-8 pl-7" value={search} placeholder={text.search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && void load(1).catch((reason) => props.onError(errorMessage(reason)))} />
            </div>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="hidden h-8 w-[145px] shrink-0 xl:flex"><SelectValue placeholder={text.allStatuses} /></SelectTrigger>
              <SelectContent><SelectItem value="all">{text.allStatuses}</SelectItem>{RUN_STATUSES.map((value) => <SelectItem key={value} value={value}>{statusLabel(value, props.locale)}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={batchId} onValueChange={setBatchId}>
              <SelectTrigger className="hidden h-8 w-[170px] shrink-0 xl:flex"><SelectValue placeholder={text.batchFilter} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{text.allBatches}</SelectItem>
                {batches.map((batch) => (
                  <SelectItem key={batch.id} value={batch.id}>
                    {batch.name} · R{batch.batchRevision}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={indexStatus} onValueChange={setIndexStatus}>
              <SelectTrigger className="hidden h-8 w-[145px] shrink-0 2xl:flex"><SelectValue placeholder={text.allIndex} /></SelectTrigger>
              <SelectContent><SelectItem value="all">{text.allIndex}</SelectItem>{INDEX_STATUSES.map((value) => <SelectItem key={value} value={value}>{indexLabel(value, text)}</SelectItem>)}</SelectContent>
            </Select>
            <ToolbarButton label={text.filters} onClick={() => setFilterOpen(true)} badge={filters.length || undefined}><LibraryIcon name="filter" /></ToolbarButton>
            <ToolbarButton
              label={knowledgebase.enabled && knowledgebase.id ? text.openKnowledgebase : text.knowledgebaseNotConfigured}
              disabled={busy || !knowledgebase.enabled || !knowledgebase.id}
              onClick={() => {
                if (knowledgebase.id) void props.openKnowledgebase(knowledgebase.id).catch((reason) => props.onError(errorMessage(reason)))
              }}
            ><Icon icon={BookOpenTextIcon} aria-hidden="true" className="size-4 shrink-0" /></ToolbarButton>
            <ToolbarButton label={text.reindex} onClick={() => void reindex().catch((reason) => props.onError(errorMessage(reason)))} disabled={busy}><LibraryIcon name="database" /></ToolbarButton>
            <ToolbarButton label={text.refresh} onClick={() => void load(page).catch((reason) => props.onError(errorMessage(reason)))} disabled={busy}><LibraryIcon name="refresh" /></ToolbarButton>
            <Button className="h-8 shrink-0" size="sm" disabled={busy} onClick={() => uploadRef.current?.click()}><LibraryIcon name="upload" />{text.uploadMatch}</Button>
            <input ref={uploadRef} hidden type="file" accept=".pdf,.dxf,.dwg" onChange={(event) => void uploadAndMatch(event).catch((reason) => props.onError(errorMessage(reason)))} />
          </CardContent>
        </Card>

        <Card className="relative min-h-0 flex-1 gap-0 overflow-hidden py-0 shadow-none">
          {busy && <div className="absolute inset-0 z-30 grid place-items-center bg-background/65 backdrop-blur-[1px]"><span className="size-2 animate-pulse rounded-full bg-primary" /></div>}
          {!documents.length && !busy ? (
            <div className="grid min-h-0 flex-1 place-items-center p-6 text-center"><div><div className="mx-auto grid size-11 place-items-center rounded-xl border bg-muted"><LibraryIcon name="drawing" className="size-5" /></div><div className="mt-3 text-sm font-medium">{text.empty}</div><p className="mt-1 max-w-md text-xs text-muted-foreground">{text.emptyHint}</p></div></div>
          ) : (
            <CardContent className="min-h-0 flex-1 overflow-auto p-0">
              <Table variant="sm" className="min-w-[1120px]">
                <TableHeader><TableRow className="bg-muted/70 hover:bg-muted/70">
                  {[text.file, text.material, text.category, text.characteristics, text.status, text.index, text.updated, text.actions].map((label) => <TableHead key={label} className="sticky top-0 z-10 whitespace-nowrap bg-muted/95">{label}</TableHead>)}
                </TableRow></TableHeader>
                <TableBody>{documents.map((document) => (
                  <TableRow key={document.id} className="cursor-pointer" onClick={() => void openDetail(document).catch((reason) => props.onError(errorMessage(reason)))}>
                    <TableCell><div className="max-w-[280px] truncate font-medium" title={document.fileName}>{document.fileName}</div><div className="mt-0.5 text-[10px] uppercase text-muted-foreground">{document.format}</div></TableCell>
                    <TableCell className="font-mono text-xs">{document.materialNo ?? '—'}</TableCell>
                    <TableCell><div>{document.categoryCode ?? '—'}</div><div className="text-[10px] text-muted-foreground">{document.registryVersion ?? '—'}</div></TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums"><span className="font-medium">{document.characteristicCount}</span><span className="text-muted-foreground"> · {document.confirmedCount} {text.confirmed}</span>{document.issueCount > 0 && <Badge variant="outline" className="xui-status-warning ml-2 text-[10px]">{text.issues} {document.issueCount}</Badge>}</TableCell>
                    <TableCell><StatusBadge status={document.runStatus ?? document.status} locale={props.locale} /></TableCell>
                    <TableCell><IndexBadge status={document.indexStatus} text={text} /></TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{formatDate(document.updatedAt, props.locale)}</TableCell>
                    <TableCell onClick={(event) => event.stopPropagation()}><div className="flex items-center gap-1 whitespace-nowrap">
                      <TooltipButton label={text.open} onClick={() => props.openSource({ documentId: document.id, runId: document.latestRunId, fileName: document.fileName })}><LibraryIcon name="open" /></TooltipButton>
                      <TooltipButton label={text.rerun} disabled={busy} onClick={() => void rerun(document).catch((reason) => props.onError(errorMessage(reason)))}><LibraryIcon name="play" /></TooltipButton>
                      <Button size="xs" variant="secondary" onClick={() => void startSimilarity(document).catch((reason) => props.onError(errorMessage(reason)))}><LibraryIcon name="spark" />{text.similar}</Button>
                    </div></TableCell>
                  </TableRow>
                ))}</TableBody>
              </Table>
            </CardContent>
          )}
          <div className="flex h-10 shrink-0 items-center justify-between border-t px-3 text-xs text-muted-foreground"><span>{total} {text.records}</span><div className="flex items-center gap-2"><Button variant="outline" size="xs" disabled={busy || page <= 1} onClick={() => void load(page - 1).catch((reason) => props.onError(errorMessage(reason)))}>{text.previous}</Button><span className="tabular-nums">{page} / {totalPages}</span><Button variant="outline" size="xs" disabled={busy || page >= totalPages} onClick={() => void load(page + 1).catch((reason) => props.onError(errorMessage(reason)))}>{text.next}</Button></div></div>
        </Card>

        <Sheet open={filterOpen} onOpenChange={setFilterOpen}>
          <SheetContent className="w-full sm:max-w-xl"><SheetHeader><SheetTitle>{text.filters}</SheetTitle><SheetDescription>{text.filterHint}</SheetDescription></SheetHeader>
            <div className="grid grid-cols-2 gap-2 px-4">
              <Select value={status} onValueChange={setStatus}><SelectTrigger><SelectValue placeholder={text.allStatuses} /></SelectTrigger><SelectContent><SelectItem value="all">{text.allStatuses}</SelectItem>{RUN_STATUSES.map((value) => <SelectItem key={value} value={value}>{statusLabel(value, props.locale)}</SelectItem>)}</SelectContent></Select>
              <Select value={indexStatus} onValueChange={setIndexStatus}><SelectTrigger><SelectValue placeholder={text.allIndex} /></SelectTrigger><SelectContent><SelectItem value="all">{text.allIndex}</SelectItem>{INDEX_STATUSES.map((value) => <SelectItem key={value} value={value}>{indexLabel(value, text)}</SelectItem>)}</SelectContent></Select>
              <Select value={batchId} onValueChange={setBatchId}><SelectTrigger className="col-span-2"><SelectValue placeholder={text.batchFilter} /></SelectTrigger><SelectContent><SelectItem value="all">{text.allBatches}</SelectItem>{batches.map((batch) => <SelectItem key={batch.id} value={batch.id}>{batch.name} · R{batch.batchRevision}</SelectItem>)}</SelectContent></Select>
              <Input className="col-span-2" value={categoryCode} placeholder={text.categoryFilter} onChange={(event) => setCategoryCode(event.target.value)} />
            </div>
            <ScrollArea className="min-h-0 flex-1 px-4"><div className="space-y-3 pb-4">{filters.map((filter) => <div key={filter.id} className="grid grid-cols-[1fr_110px] gap-2 rounded-lg border p-3">
              <Input value={filter.attributeCode} placeholder={text.attribute} onChange={(event) => updateFilter(setFilters, filter.id, 'attributeCode', event.target.value)} />
              <Select value={filter.operator} onValueChange={(value) => updateFilter(setFilters, filter.id, 'operator', value)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{['eq', 'contains', 'gte', 'lte'].map((operator) => <SelectItem key={operator} value={operator}>{operator}</SelectItem>)}</SelectContent></Select>
              <Input value={filter.value} placeholder={text.value} onChange={(event) => updateFilter(setFilters, filter.id, 'value', event.target.value)} />
              <div className="flex gap-2"><Input value={filter.unit} placeholder={text.unit} onChange={(event) => updateFilter(setFilters, filter.id, 'unit', event.target.value)} /><Button variant="ghost" size="sm" onClick={() => setFilters((current) => current.filter((item) => item.id !== filter.id))}>{text.remove}</Button></div>
            </div>)}</div></ScrollArea>
            <SheetFooter className="flex-row"><Button variant="outline" onClick={() => setFilters((current) => [...current, newFilter()])}>{text.addFilter}</Button><Button variant="ghost" onClick={() => { setFilters([]); setStatus('all'); setIndexStatus('all'); setBatchId('all'); setCategoryCode('') }}>{text.clear}</Button><Button onClick={() => { setFilterOpen(false); void load(1).catch((reason) => props.onError(errorMessage(reason))) }}>{text.apply}</Button></SheetFooter>
          </SheetContent>
        </Sheet>

        <Sheet open={detailOpen} onOpenChange={setDetailOpen}>
          <SheetContent className="w-full sm:max-w-2xl"><SheetHeader><SheetTitle>{readString(detailDocument, 'fileName') ?? text.details}</SheetTitle><SheetDescription>{readString(detailDocument, 'materialNo') ?? '—'} · {readString(detailDocument, 'categoryCode') ?? '—'} · {readString(detailDocument, 'registryVersion') ?? '—'}</SheetDescription></SheetHeader>
            <div className="flex gap-2 px-4"><Button size="sm" variant="outline" disabled={!detailDocument} onClick={() => detailDocument && props.openSource({ documentId: readString(detailDocument, 'id') ?? '', runId: readString(detailDocument, 'latestRunId'), fileName: readString(detailDocument, 'fileName') })}><LibraryIcon name="open" />{text.open}</Button>{detailDocument && <Button size="sm" onClick={() => { const document = readDocument(detailDocument)[0]; if (document) void startSimilarity(document).catch((reason) => props.onError(errorMessage(reason))) }}><LibraryIcon name="spark" />{text.similar}</Button>}</div>
            <ScrollArea className="min-h-0 flex-1 px-4"><div className="space-y-4 pb-6">
              <DetailSection title={text.latestRun}><StatusBadge status={readString(detail, 'run', 'status') ?? readString(detailDocument, 'runStatus') ?? 'unknown'} locale={props.locale} /><span className="ml-2 font-mono text-xs text-muted-foreground">{readString(detail, 'run', 'id') ?? '—'}</span></DetailSection>
              <DetailSection title={`${text.materials} · ${detailCharacteristics.length}`}><div className="divide-y rounded-lg border">{detailCharacteristics.map((item, index) => <div key={readString(item, 'id') ?? index} className="grid grid-cols-[minmax(120px,1fr)_minmax(120px,1fr)_auto] gap-3 px-3 py-2 text-xs"><div><div className="font-medium">{readString(item, 'attributeLabel') ?? readString(item, 'attributeCode') ?? '—'}</div><div className="font-mono text-[10px] text-muted-foreground">{readString(item, 'attributeCode')}</div></div><div>{readString(item, 'displayValue') ?? '—'} {readString(item, 'unit')}</div><StatusBadge status={readString(item, 'status') ?? 'unknown'} locale={props.locale} /></div>)}</div></DetailSection>
              <DetailSection title={`${text.batches} · ${detailBatches.length}`}><div className="flex flex-wrap gap-2">{detailBatches.map((item, index) => <Badge key={readString(item, 'id') ?? index} variant="outline">{readString(item, 'name')} · R{readNumber(item, 'batchRevision') ?? 1}</Badge>)}</div></DetailSection>
              <DetailSection title={`${text.searchHistory} · ${detailSearches.length}`}><div className="space-y-2">{detailSearches.map((item, index) => <button key={readString(item, 'id') ?? index} type="button" className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs hover:bg-muted" onClick={() => { const id = readString(item, 'id'); if (id) { setSimilarityOpen(true); void loadSimilarity(id).catch((reason) => props.onError(errorMessage(reason))) } }}><span className="font-mono">{readString(item, 'id')}</span><StatusBadge status={readString(item, 'status') ?? 'unknown'} locale={props.locale} /></button>)}</div></DetailSection>
            </div></ScrollArea>
          </SheetContent>
        </Sheet>

        <Sheet open={similarityOpen} onOpenChange={setSimilarityOpen}>
          <SheetContent className="w-full sm:max-w-3xl"><SheetHeader><SheetTitle>{text.similarityTitle}</SheetTitle><SheetDescription>{text.similarityHint}</SheetDescription></SheetHeader>
            <div className="flex items-center gap-2 px-4"><StatusBadge status={similarity?.status ?? (busy ? 'running' : 'unknown')} locale={props.locale} />{similarity?.warnings.map((warning) => <Badge key={warning} variant="outline" className="xui-status-warning text-[10px]">{text.warning}: {warning}</Badge>)}<div className="ml-auto min-w-[220px]"><Select value={targetBatchId} onValueChange={setTargetBatchId}><SelectTrigger className="h-8"><SelectValue placeholder={text.selectBatch} /></SelectTrigger><SelectContent>{batches.map((batch) => <SelectItem key={batch.id} value={batch.id}>{batch.name} · R{batch.batchRevision}</SelectItem>)}</SelectContent></Select></div></div>
            <ScrollArea className="min-h-0 flex-1 px-4"><div className="space-y-3 pb-6">
              {similarity?.errorMessage && <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{similarity.errorMessage}</div>}
              {similarity && ['queued', 'running', 'waiting_for_extraction'].includes(similarity.status) && <div className="grid min-h-40 place-items-center text-sm text-muted-foreground">{similarity.status === 'waiting_for_extraction' ? text.waiting : text.running}</div>}
              {similarity?.status === 'succeeded' && !similarity.candidates.length && <div className="grid min-h-40 place-items-center text-sm text-muted-foreground">{text.noCandidates}</div>}
              {similarity?.candidates.map((candidate) => <Card key={candidate.documentId} className="gap-0 py-0 shadow-none"><CardContent className="space-y-3 p-3">
                <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><button type="button" className="truncate text-left text-sm font-semibold hover:underline" onClick={() => props.openSource({ documentId: candidate.documentId, runId: candidate.runId, fileName: candidate.fileName })}>{candidate.fileName}</button>{candidate.exactDuplicate && <Badge className="xui-status-success" variant="outline">{text.exact}</Badge>}{candidate.status === 'needs_review' && <Badge className="xui-status-warning" variant="outline">{text.needsReview}</Badge>}</div><div className="mt-0.5 text-xs text-muted-foreground">{candidate.materialNo ?? '—'} · {candidate.categoryCode ?? '—'} · {candidate.registryVersion ?? '—'}</div></div><div className="grid grid-cols-3 gap-2 text-center"><Score value={candidate.score} label={text.score} primary /><Score value={candidate.structuredScore} label={text.structured} /><Score value={candidate.semanticScore} label={text.semantic} /></div></div>
                {candidate.exactDuplicate && <div className="rounded-md bg-muted px-2 py-1.5 text-xs text-muted-foreground">{text.exactDuplicate}</div>}
                <div className="flex flex-wrap gap-2 text-[10px]"><Badge variant="outline" className="xui-status-success">{text.matches} {candidate.matches.length}</Badge><Badge variant="outline" className="xui-status-warning">{text.differences} {candidate.differences.length}</Badge><Badge variant="outline">{text.missing} {candidate.missing.length}</Badge>{candidate.riskFlags.map((risk) => <Badge key={risk} variant="outline">{text.risk}: {risk}</Badge>)}</div>
                <div className="flex justify-end gap-2"><Button variant="outline" size="xs" onClick={() => props.openSource({ documentId: candidate.documentId, runId: candidate.runId, fileName: candidate.fileName })}>{text.open}</Button><Button size="xs" disabled={busy || !targetBatchId || addedDocuments.includes(candidate.documentId)} onClick={() => void addToBatch(candidate).catch((reason) => props.onError(errorMessage(reason)))}>{addedDocuments.includes(candidate.documentId) ? text.added : text.addToBatch}</Button></div>
              </CardContent></Card>)}
            </div></ScrollArea>
          </SheetContent>
        </Sheet>
      </div>
    </TooltipProvider>
  )
}

function ToolbarButton({ label, badge, className, children, ...props }: React.ComponentProps<typeof Button> & { label: string; badge?: number }): React.ReactElement {
  return <Tooltip><TooltipTrigger asChild><span className="inline-flex shrink-0"><Button {...props} aria-label={props['aria-label'] ?? label} variant="outline" size="sm" className={cn('h-8 shrink-0', className)}>{children}<span className="hidden 2xl:inline">{label}</span>{badge ? <Badge variant="secondary" className="h-4 px-1 text-[9px]">{badge}</Badge> : null}</Button></span></TooltipTrigger><TooltipContent side="bottom" sideOffset={6}>{label}</TooltipContent></Tooltip>
}

function TooltipButton({ label, children, ...props }: React.ComponentProps<typeof Button> & { label: string }): React.ReactElement {
  return <Tooltip><TooltipTrigger asChild><span className="inline-flex shrink-0"><Button {...props} aria-label={props['aria-label'] ?? label} variant="ghost" size="icon-xs">{children}<span className="sr-only">{label}</span></Button></span></TooltipTrigger><TooltipContent side="bottom" sideOffset={6}>{label}</TooltipContent></Tooltip>
}

function StatusBadge({ status, locale }: { status: string; locale: DrawingMaterialLocale }): React.ReactElement {
  return <Badge variant="outline" className={cn('whitespace-nowrap text-[10px]', ['validated', 'succeeded', 'confirmed'].includes(status) && 'xui-status-success', ['needs_review', 'waiting_for_extraction'].includes(status) && 'xui-status-warning', ['failed', 'unsupported'].includes(status) && 'xui-status-destructive', ['queued', 'running', 'classifying', 'extracting', 'finalizing'].includes(status) && 'xui-status-info')}>{statusLabel(status, locale)}</Badge>
}

function IndexBadge({ status, text }: { status: string; text: (typeof TEXT)[keyof typeof TEXT] }): React.ReactElement {
  return <Badge variant="outline" className={cn('whitespace-nowrap text-[10px]', status === 'indexed' && 'xui-status-success', ['queued', 'indexing'].includes(status) && 'xui-status-info', status === 'failed' && 'xui-status-destructive')}>{indexLabel(status, text)}</Badge>
}

function Score({ value, label, primary = false }: { value: number; label: string; primary?: boolean }): React.ReactElement {
  return <div className={cn('min-w-14 rounded-md border px-2 py-1', primary && 'border-primary/30 bg-primary/5')}><div className="font-mono text-sm font-semibold tabular-nums">{Math.round(value * 100)}%</div><div className="text-[9px] text-muted-foreground">{label}</div></div>
}

function DetailSection({ title, children }: { title: string; children: React.ReactNode }): React.ReactElement {
  return <section><h3 className="mb-2 text-xs font-semibold">{title}</h3>{children}</section>
}

function LibraryIcon({ name, className }: { name: 'search' | 'filter' | 'database' | 'refresh' | 'upload' | 'drawing' | 'open' | 'spark' | 'play'; className?: string }): React.ReactElement {
  const paths = {
    search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
    filter: <path d="M4 5h16l-6 7v5l-4 2v-7Z"/>,
    database: <><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></>,
    refresh: <><path d="M20 6v5h-5M4 18v-5h5"/><path d="M18.5 9A7 7 0 0 0 6 6.5L4 11M5.5 15A7 7 0 0 0 18 17.5l2-4.5"/></>,
    play: <path d="m8 5 11 7-11 7z" />,
    upload: <><path d="M12 16V4m-5 5 5-5 5 5M20 16v4H4v-4"/></>,
    drawing: <><path d="M14 2H6a2 2 0 0 0-2 2v16h16V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></>,
    open: <><path d="M14 3h7v7M10 14 21 3"/><path d="M18 13v7H4V6h7"/></>,
    spark: <><path d="m12 3 1.4 4.1L17.5 8.5l-4.1 1.4L12 14l-1.4-4.1-4.1-1.4 4.1-1.4Z"/><path d="m18 14 .8 2.2L21 17l-2.2.8L18 20l-.8-2.2L15 17l2.2-.8Z"/></>
  }
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cn('size-4 shrink-0', className)}>{paths[name]}</svg>
}

function readTable(response: LibraryObject): { items: LibraryObject[]; total: number; page: number } {
  const root = responseRoot(response)
  const meta = readObject(root, 'meta') ?? root
  const table = readObject(meta, 'table') ?? meta
  return { items: readArray(table, 'items').filter(isObject), total: readNumber(table, 'total') ?? 0, page: readNumber(table, 'page') ?? 1 }
}

export function readDrawingLibraryKnowledgebaseLink(response: LibraryObject): DrawingLibraryKnowledgebaseLink {
  const root = responseRoot(response)
  const meta = readObject(root, 'meta') ?? root
  const knowledgebase = readObject(meta, 'knowledgebase')
  return {
    enabled: knowledgebase?.['enabled'] === true,
    ...(readString(knowledgebase, 'id') ? { id: readString(knowledgebase, 'id') } : {})
  }
}

function readDetail(response: LibraryObject): LibraryObject {
  const root = responseRoot(response)
  const meta = readObject(root, 'meta') ?? root
  return readObject(meta, 'detail') ?? readObject(root, 'item') ?? meta
}

function readActionData(response: LibraryObject): LibraryObject {
  const root = readObject(response, 'result') ?? readObject(response, 'data') ?? readObject(response, 'payload') ?? response
  return readObject(root, 'data') ?? root
}

function responseRoot(response: LibraryObject): LibraryObject {
  return readObject(response, 'data') ?? readObject(response, 'payload') ?? response
}

function readDocument(item: LibraryObject): LibraryDocument[] {
  const id = readString(item, 'id')
  const fileName = readString(item, 'fileName')
  if (!id || !fileName) return []
  return [{
    id, fileName, format: readString(item, 'format') ?? 'unknown', materialNo: readString(item, 'materialNo'), status: readString(item, 'status') ?? 'unknown',
    latestRunId: readString(item, 'latestRunId'), runStatus: readString(item, 'runStatus'), categoryCode: readString(item, 'categoryCode'), registryVersion: readString(item, 'registryVersion'),
    characteristicCount: readNumber(item, 'characteristicCount') ?? 0, confirmedCount: readNumber(item, 'confirmedCount') ?? 0, issueCount: readNumber(item, 'issueCount') ?? 0,
    indexStatus: readString(item, 'indexStatus') ?? 'not_indexed', batchCount: readNumber(item, 'batchCount') ?? 0, updatedAt: readString(item, 'updatedAt')
  }]
}

function readSimilarity(item: LibraryObject): SimilaritySearch | undefined {
  const id = readString(item, 'id')
  const queryDocumentId = readString(item, 'queryDocumentId')
  if (!id || !queryDocumentId) return undefined
  return {
    id, queryDocumentId, queryRunId: readString(item, 'queryRunId'), status: readString(item, 'status') ?? 'unknown', errorMessage: readString(item, 'errorMessage'),
    warnings: readArray(item, 'warnings').filter((value): value is string => typeof value === 'string'),
    candidates: readArray(item, 'candidates').filter(isObject).flatMap((candidate) => {
      const documentId = readString(candidate, 'documentId')
      const fileName = readString(candidate, 'fileName')
      if (!documentId || !fileName) return []
      return [{
        documentId, fileName, runId: readString(candidate, 'runId'), materialNo: readString(candidate, 'materialNo'), categoryCode: readString(candidate, 'categoryCode'), registryVersion: readString(candidate, 'registryVersion'), status: readString(candidate, 'status') ?? 'unknown',
        score: readNumber(candidate, 'score') ?? 0, structuredScore: readNumber(candidate, 'structuredScore') ?? 0, semanticScore: readNumber(candidate, 'semanticScore') ?? 0,
        exactDuplicate: candidate['exactDuplicate'] === true, matches: readArray(candidate, 'matches').filter(isObject), differences: readArray(candidate, 'differences').filter(isObject), missing: readArray(candidate, 'missing').filter(isObject),
        riskFlags: readArray(candidate, 'riskFlags').filter((value): value is string => typeof value === 'string')
      }]
    })
  }
}

function readString(value: LibraryObject | undefined, key: string, nestedKey?: string): string | undefined {
  const raw = nestedKey ? readObject(value, key)?.[nestedKey] : value?.[key]
  return typeof raw === 'string' && raw.trim() ? raw : undefined
}

function readNumber(value: LibraryObject | undefined, key: string): number | undefined {
  const raw = value?.[key]
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined
}

function readObject(value: LibraryObject | undefined, key: string): LibraryObject | undefined {
  const raw = value?.[key]
  return isObject(raw) ? raw : undefined
}

function readArray(value: LibraryObject | undefined, key: string): LibraryValue[] {
  const raw = value?.[key]
  return Array.isArray(raw) ? raw : []
}

function isObject(value: LibraryValue | undefined): value is LibraryObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function newFilter(): AttributeFilter {
  return { id: `${Date.now()}-${Math.random().toString(16).slice(2)}`, attributeCode: '', operator: 'eq', value: '', unit: '' }
}

function updateFilter(setFilters: React.Dispatch<React.SetStateAction<AttributeFilter[]>>, id: string, key: keyof AttributeFilter, value: string): void {
  setFilters((current) => current.map((item) => item.id === id ? { ...item, [key]: value } as AttributeFilter : item))
}

function statusLabel(status: string, locale: DrawingMaterialLocale): string {
  return RUN_STATUS_LABELS[locale][status] ?? status.replace(/_/g, ' ')
}

function indexLabel(status: string, text: (typeof TEXT)[keyof typeof TEXT]): string {
  if (status === 'indexed') return text.indexed
  if (status === 'indexing' || status === 'queued') return text.indexing
  if (status === 'not_configured') return text.notConfigured
  if (status === 'not_indexed') return text.notIndexed
  return status.replace(/_/g, ' ')
}

function formatDate(value: string | undefined, locale: DrawingMaterialLocale): string {
  return value ? formatRemoteDate(value, locale, { dateStyle: 'short', timeStyle: 'short' }) : '—'
}

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason)
}
