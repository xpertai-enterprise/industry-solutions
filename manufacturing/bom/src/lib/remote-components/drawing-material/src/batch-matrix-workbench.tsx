import * as React from 'react'
import {
  Badge,
  Button,
  Card,
  CardContent,
  Checkbox,
  Input,
  Label,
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
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
  cn
} from '@xpert-ai/shadcn-ui'
import type {
  BatchCell,
  BatchColumn,
  BatchDraft,
  BatchMatrix,
  BatchObject,
  BatchRecord,
  BatchRow,
  BatchSelection,
  BatchValue
} from './batch-matrix-types'
import { createDraft, draftKey, draftsToChanges, partitionKey } from './batch-matrix-univer-adapter'
import { ConfirmationDialog } from './confirmation-dialog'
import { createRemoteI18n, defineRemoteMessages, type DrawingMaterialLocale } from './i18n'
import { UniverBatchMatrix, type UniverBatchMatrixHandle } from './univer-batch-matrix'

interface DrawingDocument {
  id: string
  fileName: string
  materialNo?: string
  status: string
}

interface BatchMatrixWorkbenchProps {
  locale: DrawingMaterialLocale
  ready: boolean
  refreshToken: number
  requestData: (query: BatchObject) => Promise<BatchObject>
  executeAction: (actionKey: string, input: BatchObject) => Promise<BatchObject>
  executeFileAction: (file: File, input: BatchObject) => Promise<BatchObject>
  openSource: (source: { documentId: string; runId?: string; fileName?: string; evidence?: BatchObject }) => void
  openProcessing?: (target: {
    batchId?: string
    documentId?: string
    runId?: string
    fileName?: string
    materialKey?: string
    materialNo?: string
    tab?: 'characteristics' | 'issues' | 'execution'
  }) => void
  onDeliveryChanged: () => void
  focusBatchId?: string
  onFocusBatchHandled?: () => void
  onError: (message: string) => void
}

type DiscardIntent = { type: 'discard' } | { type: 'changeBatch'; batchId: string }
type ConfirmationBlockerKind = 'review_issues' | 'conflicts' | 'processing' | 'material_number' | 'unknown'
type ConfirmationBlocker = {
  kind: ConfirmationBlockerKind
  message: string
  description: string
  materialKey?: string
  row?: BatchRow
  conflictCell?: BatchCell
}

const TEXT = defineRemoteMessages({
  'zh-Hans': {
    batch: '批次', create: '创建批次', batchName: '批次名称', createHint: '创建后可上传图纸或添加已有任务。',
    addExisting: '添加已有图纸', upload: '批量上传', refresh: '刷新', emptyBatch: '尚未创建图纸批次',
    emptyMatrix: '当前类别与版本暂无物料数据', categoryVersion: '类别 / 注册版本', drawings: '所属图纸',
    structure: '物料结构', materialSubject: '物料主体', componentSubject: '组件主体', internalKey: '内部主体键',
    properties: '项属性', missingRequired: '缺少必填', structureHint: '展示聚合使用的物料主体、组件实例及其属性。不同组件实例不会互相产生值冲突。',
    materialNo: '物料号', state: '状态', issues: '问题', save: '保存修改', discard: '放弃修改',
    dirty: '项未保存', confirm: '确认所选物料', seal: '确认并封版', newRevision: '创建新修订',
    add: '添加所选图纸', searchDrawing: '搜索文件名或物料号', noDrawing: '没有可添加的图纸',
    candidates: '来源候选', candidateHint: '选择一个来源值，或直接在矩阵单元格中输入人工值。',
    useValue: '采用此值', customValue: '人工值', required: '必填', missing: '缺失', conflict: '冲突',
    draft: '草稿', queued: '排队中', classifying: '分类中', extracting: '提取中', finalizing: '收尾中',
    processing: '处理中', review: '待审核', needs_review: '待审核', confirmed: '已确认', validated: '已验证', candidate: '候选',
    succeeded: '成功', failed: '失败', skipped: '已跳过（无物料号）', interrupted: '已中断', superseded: '已替代',
    sourceCount: '个来源', open: '打开', selected: '已选择', documents: '张图纸', materialRows: '个物料',
    leaveWarning: '存在未保存的批次修改，确定放弃吗？', sealed: '已封版', revision: '修订', noBatchSelected: '请先选择批次',
    discardTitle: '放弃未保存修改？', discardDescription: '当前物料库中的未保存编辑会被丢弃，服务器数据不会变化。',
    discardConfirm: '放弃修改', discarding: '正在放弃…', cancel: '取消',
    sealTitle: '确认并封版批次？', sealDescription: '封版后会生成不可变快照。后续如果要更新，需要创建新的批次修订。',
    sealConfirm: '确认封版', sealing: '正在封版…',
    publishMasterTitle: '提交物料标准化？', publishMasterDescription: '将已封版快照及图纸证据送入本体治理。只有完成身份审核后，才会创建或归并标准物料。',
    publishMasterConfirm: '确认提交', publishing: '正在提交…',
    undo: '撤销', redo: '重做', loadingSheet: '正在加载工作表…', loadSheetFailed: '工作表加载失败',
    readonlyCell: '该区域为只读，不能修改', formulaRejected: '物料矩阵不允许输入公式',
    pasteRejected: '粘贴区域包含只读单元格、必填空值或公式，已拒绝整次粘贴', requiredValue: '必填属性不能为空',
    selectedCell: '当前单元格', attributeDefinition: '属性定义', confidence: '置信度', allowedUnits: '允许单位',
    globalSummary: '全批次状态', unconfirmed: '未确认', openIssues: '开放问题',
    materialLibrary: '物料库', more: '更多操作', issueSummary: '问题汇总', openDrawings: '打开原图纸',
    download: '下载 Excel', downloadHint: '下载当前物料库矩阵为 Excel 文件。',
    publishMaster: '提交物料标准化', publishMasterHint: '将已封版快照送入本体映射与身份治理。',
    sealBeforePublish: '请先确认并封版批次，再提交物料标准化。',
    sourceDrawingsHint: '选择该物料关联的原始图纸文件。',
    confirmBlockedTitle: '暂不能确认物料', confirmBlockedDescription: '请处理当前物料的开放问题、冲突或必填缺失后再确认。',
    unresolvedReviewIssues: '物料还有未处理的图纸审核项',
    unresolvedReviewIssuesHint: '请先到图纸处理里确认特性或解决异常，再回到物料库确认物料。',
    unresolvedConflicts: '物料仍有冲突属性',
    unresolvedConflictsHint: '请在物料库选择正确来源值或手工修正冲突单元格，并保存修改。',
    processingBlocked: '关联图纸仍在处理中',
    processingBlockedHint: '请等待图纸处理完成，或进入图纸处理查看执行状态。',
    materialNumberBlocked: '缺少物料号',
    materialNumberBlockedHint: '请先补录物料号，保存后再确认物料。',
    goDrawingProcessing: '去图纸处理',
    resolveConflict: '处理冲突',
    conflictCells: '冲突属性',
    openIssuesAction: '处理开放问题',
    reviewSource: '审核来源',
    noProcessingTarget: '暂无可跳转的图纸处理目标'
  },
  'en-US': {
    batch: 'Batch', create: 'Create batch', batchName: 'Batch name', createHint: 'Upload files or add existing drawing tasks after creation.',
    addExisting: 'Add existing', upload: 'Upload files', refresh: 'Refresh', emptyBatch: 'No drawing batch yet',
    emptyMatrix: 'No material data for this category and registry version', categoryVersion: 'Category / registry version', drawings: 'Drawings',
    structure: 'Material structure', materialSubject: 'Material subject', componentSubject: 'Component subject', internalKey: 'Internal subject key',
    properties: 'properties', missingRequired: 'Required missing', structureHint: 'Shows the material subject, component instances, and properties used by reconciliation. Different component instances never conflict with each other.',
    materialNo: 'Material no.', state: 'Status', issues: 'Problems', save: 'Save changes', discard: 'Discard changes',
    dirty: 'unsaved', confirm: 'Confirm selected', seal: 'Confirm and seal', newRevision: 'Create revision',
    add: 'Add selected drawings', searchDrawing: 'Search file name or material number', noDrawing: 'No drawings available',
    candidates: 'Source candidates', candidateHint: 'Choose a source value, or type a manual value directly in the matrix cell.',
    useValue: 'Use this value', customValue: 'Manual value', required: 'Required', missing: 'Missing', conflict: 'Conflict',
    draft: 'Draft', queued: 'Queued', classifying: 'Classifying', extracting: 'Extracting', finalizing: 'Finalizing',
    processing: 'Processing', review: 'Review', needs_review: 'Review', confirmed: 'Confirmed', validated: 'Validated', candidate: 'Candidate',
    succeeded: 'Succeeded', failed: 'Failed', skipped: 'Skipped (no material no.)', interrupted: 'Interrupted', superseded: 'Superseded',
    sourceCount: 'sources', open: 'Open', selected: 'Selected', documents: 'drawings', materialRows: 'materials',
    leaveWarning: 'There are unsaved batch changes. Discard them?', sealed: 'Sealed', revision: 'Revision', noBatchSelected: 'Select a batch first',
    discardTitle: 'Discard unsaved changes?', discardDescription: 'Unsaved edits in the material library will be discarded. Server data will not change.',
    discardConfirm: 'Discard changes', discarding: 'Discarding…', cancel: 'Cancel',
    sealTitle: 'Confirm and seal batch?', sealDescription: 'Sealing creates an immutable snapshot. Future updates require a new batch revision.',
    sealConfirm: 'Seal batch', sealing: 'Sealing…',
    publishMasterTitle: 'Submit material standardization?', publishMasterDescription: 'This sends the sealed snapshot and its drawing evidence to ontology governance. Canonical material is created or merged only after identity review.',
    publishMasterConfirm: 'Submit', publishing: 'Submitting…',
    undo: 'Undo', redo: 'Redo', loadingSheet: 'Loading worksheet…', loadSheetFailed: 'Failed to load worksheet',
    readonlyCell: 'This area is read-only', formulaRejected: 'Formulas are not allowed in the material matrix',
    pasteRejected: 'The paste contains a formula, required blank, or read-only cell; the entire paste was rejected', requiredValue: 'Required attributes cannot be blank',
    selectedCell: 'Selected cell', attributeDefinition: 'Attribute definition', confidence: 'Confidence', allowedUnits: 'Allowed units',
    globalSummary: 'Whole batch', unconfirmed: 'Unconfirmed', openIssues: 'Open issues',
    materialLibrary: 'Material library', more: 'More actions', issueSummary: 'Issue summary', openDrawings: 'Open original drawings',
    download: 'Download Excel', downloadHint: 'Download the current material library matrix as an Excel file.',
    publishMaster: 'Submit material standardization', publishMasterHint: 'Send the sealed snapshot to ontology mapping and identity governance.',
    sealBeforePublish: 'Seal the batch before submitting material standardization.',
    sourceDrawingsHint: 'Choose an original drawing associated with this material.',
    confirmBlockedTitle: 'Material cannot be confirmed yet', confirmBlockedDescription: 'Resolve open issues, conflicts, or required missing values before confirming.',
    unresolvedReviewIssues: 'The material still has unresolved drawing review items',
    unresolvedReviewIssuesHint: 'Resolve drawing issues or confirm characteristics in Drawing Processing, then return to Material Library.',
    unresolvedConflicts: 'The material still has conflicting attributes',
    unresolvedConflictsHint: 'Choose the correct source value or edit conflicting cells manually, then save changes.',
    processingBlocked: 'Linked drawings are still processing',
    processingBlockedHint: 'Wait for drawing processing to finish, or open Drawing Processing to inspect execution.',
    materialNumberBlocked: 'Material number is missing',
    materialNumberBlockedHint: 'Fill the material number, save it, then confirm the material.',
    goDrawingProcessing: 'Go to Drawing Processing',
    resolveConflict: 'Resolve conflict',
    conflictCells: 'Conflicting attributes',
    openIssuesAction: 'Resolve open issues',
    reviewSource: 'Review source',
    noProcessingTarget: 'No drawing processing target is available'
  }
})

export function BatchMatrixWorkbench(props: BatchMatrixWorkbenchProps): React.ReactElement {
  const text = createRemoteI18n(TEXT, props.locale).messages
  const [batches, setBatches] = React.useState<BatchRecord[]>([])
  const [selectedBatchId, setSelectedBatchId] = React.useState('')
  const [partitionValue, setPartitionValue] = React.useState('')
  const [matrix, setMatrix] = React.useState<BatchMatrix>()
  const [busy, setBusy] = React.useState(false)
  const [createOpen, setCreateOpen] = React.useState(false)
  const [batchName, setBatchName] = React.useState('')
  const [documentsOpen, setDocumentsOpen] = React.useState(false)
  const [documents, setDocuments] = React.useState<DrawingDocument[]>([])
  const [documentSearch, setDocumentSearch] = React.useState('')
  const [selectedDocuments, setSelectedDocuments] = React.useState<string[]>([])
  const [selectedMaterials, setSelectedMaterials] = React.useState<string[]>([])
  const [drafts, setDrafts] = React.useState<Map<string, BatchDraft>>(() => new Map())
  const [selection, setSelection] = React.useState<BatchSelection>()
  const [activeCandidate, setActiveCandidate] = React.useState<{ row: BatchRow; cell: BatchCell }>()
  const [summaryOpen, setSummaryOpen] = React.useState(false)
  const [moreOpen, setMoreOpen] = React.useState(false)
  const [sourceRow, setSourceRow] = React.useState<BatchRow>()
  const [structureRow, setStructureRow] = React.useState<BatchRow>()
  const [confirmBlocker, setConfirmBlocker] = React.useState<ConfirmationBlocker>()
  const [discardIntent, setDiscardIntent] = React.useState<DiscardIntent>()
  const [sealDialogOpen, setSealDialogOpen] = React.useState(false)
  const [publishDialogOpen, setPublishDialogOpen] = React.useState(false)
  const uploadRef = React.useRef<HTMLInputElement>(null)
  const univerRef = React.useRef<UniverBatchMatrixHandle>(null)
  const dirtyCount = drafts.size

  const openRowInProcessing = React.useCallback((row: BatchRow | undefined, tab: 'characteristics' | 'issues' | 'execution' = 'issues') => {
    const source = row?.sourceDocuments[0]
    if (!props.openProcessing) {
      props.onError(text.noProcessingTarget)
      return
    }
    props.openProcessing({
      batchId: selectedBatchId,
      documentId: source?.documentId,
      runId: source?.runId,
      fileName: source?.fileName,
      materialKey: row?.materialKey,
      materialNo: row?.materialNo,
      tab
    })
  }, [props.openProcessing, props.onError, selectedBatchId, text.noProcessingTarget])

  const openCandidateInProcessing = React.useCallback((candidate: { documentId: string; runId?: string; fileName?: string }, tab: 'characteristics' | 'issues' = 'characteristics') => {
    if (!props.openProcessing) {
      props.onError(text.noProcessingTarget)
      return
    }
    props.openProcessing({
      batchId: selectedBatchId,
      documentId: candidate.documentId,
      runId: candidate.runId,
      fileName: candidate.fileName,
      materialKey: activeCandidate?.row.materialKey,
      materialNo: activeCandidate?.row.materialNo,
      tab
    })
  }, [activeCandidate, props.openProcessing, props.onError, selectedBatchId, text.noProcessingTarget])

  const loadBatches = React.useCallback(async () => {
    if (!props.ready) return
    const response = await props.requestData({ table: 'batches', page: 1, pageSize: 100 })
    const next = readBatchList(response)
    setBatches(next)
    const focused = props.focusBatchId && next.some((batch) => batch.id === props.focusBatchId)
      ? props.focusBatchId
      : undefined
    setSelectedBatchId((current) => (focused ?? current) || next[0]?.id || '')
    if (focused) props.onFocusBatchHandled?.()
  }, [props.ready, props.requestData, props.focusBatchId, props.onFocusBatchHandled])

  const loadMatrix = React.useCallback(async (batchId: string, partition = partitionValue) => {
    if (!batchId) {
      setMatrix(undefined)
      return
    }
    const parsed = readPartition(partition)
    const response = await props.requestData({
      table: 'batch_matrix',
      batchId,
      categoryCode: parsed?.categoryCode,
      registryVersion: parsed?.registryVersion
    })
    const next = readMatrix(response)
    setMatrix(next)
    const selected = next.selectedPartition
      ? partitionKey(next.selectedPartition)
      : ''
    setPartitionValue(selected)
    setSelectedMaterials([])
    setSelection(undefined)
    setConfirmBlocker(undefined)
  }, [partitionValue, props.requestData])

  React.useEffect(() => {
    void loadBatches().catch((reason) => props.onError(errorMessage(reason)))
  }, [loadBatches, props.refreshToken])

  React.useEffect(() => {
    if (!selectedBatchId) return
    void loadMatrix(selectedBatchId, '').catch((reason) => props.onError(errorMessage(reason)))
  }, [selectedBatchId, props.refreshToken])

  React.useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirtyCount) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirtyCount])

  const discardLocalDrafts = React.useCallback(() => {
    univerRef.current?.resetDrafts(drafts.values())
    setDrafts(new Map())
  }, [drafts])

  const executeDiscardIntent = React.useCallback(() => {
    if (!discardIntent) return
    if (discardIntent.type === 'discard') {
      discardLocalDrafts()
    } else {
      setDrafts(new Map())
      setPartitionValue('')
      setSelectedBatchId(discardIntent.batchId)
    }
    setDiscardIntent(undefined)
  }, [discardIntent, discardLocalDrafts])

  const changeBatch = (batchId: string) => {
    if (batchId === selectedBatchId) return
    if (dirtyCount) {
      setDiscardIntent({ type: 'changeBatch', batchId })
      return
    }
    setDrafts(new Map())
    setPartitionValue('')
    setSelectedBatchId(batchId)
  }

  React.useEffect(() => {
    if (!props.focusBatchId || !batches.some((batch) => batch.id === props.focusBatchId)) return
    changeBatch(props.focusBatchId)
    props.onFocusBatchHandled?.()
  }, [props.focusBatchId, batches])

  const createBatch = async (): Promise<string | undefined> => {
    setBusy(true)
    try {
      const response = await props.executeAction('create_drawing_batch', { batchName: batchName.trim() || undefined })
      const batchId = readActionString(response, 'batchId')
      await loadBatches()
      if (batchId) setSelectedBatchId(batchId)
      setBatchName('')
      setCreateOpen(false)
      return batchId
    } finally {
      setBusy(false)
    }
  }

  const uploadFiles = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (!files.length) return
    setBusy(true)
    try {
      const batchId = selectedBatchId || (await createBatch())
      if (!batchId) throw new Error(text.noBatchSelected)
      await runWithConcurrency(files, 2, (file) => props.executeFileAction(file, { batchId }))
      await loadBatches()
      await loadMatrix(batchId, '')
    } finally {
      setBusy(false)
    }
  }

  const openExisting = async () => {
    if (!selectedBatchId) {
      props.onError(text.noBatchSelected)
      return
    }
    setDocumentsOpen(true)
    setBusy(true)
    try {
      const response = await props.requestData({ table: 'documents', page: 1, pageSize: 100, search: documentSearch })
      setDocuments(readDocuments(response))
    } finally {
      setBusy(false)
    }
  }

  const addExisting = async () => {
    if (!selectedDocuments.length) return
    setBusy(true)
    try {
      await props.executeAction('add_drawing_batch_documents', {
        batchId: selectedBatchId,
        documentIds: selectedDocuments
      })
      setSelectedDocuments([])
      setDocumentsOpen(false)
      await loadBatches()
      await loadMatrix(selectedBatchId, '')
    } finally {
      setBusy(false)
    }
  }

  const updateDraft = React.useCallback((key: string, draft: BatchDraft | undefined) => {
    setDrafts((current) => {
      const next = new Map(current)
      if (draft) next.set(key, draft)
      else next.delete(key)
      return next
    })
  }, [])

  const loadPartition = React.useCallback(async (partition: { categoryCode: string; registryVersion: string }) => {
    if (!selectedBatchId) throw new Error(text.noBatchSelected)
    const response = await props.requestData({
      table: 'batch_matrix',
      batchId: selectedBatchId,
      categoryCode: partition.categoryCode,
      registryVersion: partition.registryVersion
    })
    return readMatrix(response)
  }, [props.requestData, selectedBatchId, text.noBatchSelected])

  const discardChanges = () => {
    if (!dirtyCount) return
    setDiscardIntent({ type: 'discard' })
  }

  const saveChanges = async () => {
    if (!matrix || !dirtyCount) return
    await univerRef.current?.commitEditing()
    const changes = draftsToChanges(drafts.values())
    setBusy(true)
    try {
      await props.executeAction('save_drawing_batch_edits', {
        batchId: matrix.batch.id,
        expectedBatchRevision: matrix.batch.revision,
        changes
      })
      setDrafts(new Map())
      setConfirmBlocker(undefined)
      await loadMatrix(matrix.batch.id, partitionValue)
      await loadBatches()
    } catch (reason) {
      const conflict = readConflictData(reason)
      if (!conflict) throw reason
      setDrafts((current) => {
        const next = new Map(current)
        conflict.conflicts.forEach((item) => {
          next.forEach((draft, key) => {
            if ((!item.materialKey || draft.materialKey === item.materialKey) && (!item.cellKey || draft.cellKey === item.cellKey)) {
              next.set(key, { ...draft, conflictRevision: item.currentRevision })
            }
          })
        })
        return next
      })
      await loadMatrix(matrix.batch.id, partitionValue)
      props.onError(errorMessage(reason))
    } finally {
      setBusy(false)
    }
  }

  const createConfirmBlocker = React.useCallback((reason: unknown): ConfirmationBlocker => {
    const raw = errorMessage(reason)
    const materialKey = raw.match(/Material '([^']+)'/)?.[1]
    const row = matrix?.rows.find((item) => item.materialKey === materialKey)
      ?? matrix?.rows.find((item) => selectedMaterials.includes(item.materialKey))
    const conflictCell = row ? Object.values(row.cells).find((cell) => cell.status === 'conflict') : undefined
    if (raw.includes('unresolved review issues')) {
      return { kind: 'review_issues', message: text.unresolvedReviewIssues, description: text.unresolvedReviewIssuesHint, materialKey, row, conflictCell }
    }
    if (raw.includes('unresolved conflicts')) {
      return { kind: 'conflicts', message: text.unresolvedConflicts, description: text.unresolvedConflictsHint, materialKey, row, conflictCell }
    }
    if (raw.includes('runs in progress')) {
      return { kind: 'processing', message: text.processingBlocked, description: text.processingBlockedHint, materialKey, row, conflictCell }
    }
    if (raw.includes('material number') || raw.includes('Material number')) {
      return { kind: 'material_number', message: text.materialNumberBlocked, description: text.materialNumberBlockedHint, materialKey, row, conflictCell }
    }
    return {
      kind: 'unknown',
      message: text.confirmBlockedTitle,
      description: text.confirmBlockedDescription,
      materialKey,
      row,
      conflictCell
    }
  }, [matrix, props.locale, selectedMaterials, text])

  const confirmMaterials = async () => {
    if (!matrix || !selectedMaterials.length || dirtyCount) return
    props.onError('')
    setBusy(true)
    try {
      await props.executeAction('confirm_drawing_batch_materials', {
        batchId: matrix.batch.id,
        materialKeys: selectedMaterials
      })
      setConfirmBlocker(undefined)
      await loadMatrix(matrix.batch.id, partitionValue)
    } catch (reason) {
      const blocker = createConfirmBlocker(reason)
      setConfirmBlocker(blocker)
    } finally {
      setBusy(false)
    }
  }

  const sealBatch = async () => {
    if (!matrix || dirtyCount) return
    setBusy(true)
    try {
      await props.executeAction('seal_drawing_batch', { batchId: matrix.batch.id })
      await loadMatrix(matrix.batch.id, partitionValue)
      await loadBatches()
    } finally {
      setBusy(false)
    }
  }

  const createRevision = async () => {
    if (!matrix) return
    setBusy(true)
    try {
      const response = await props.executeAction('create_drawing_batch_revision', { batchId: matrix.batch.id })
      const batchId = readActionString(response, 'batchId')
      await loadBatches()
      if (batchId) setSelectedBatchId(batchId)
    } finally {
      setBusy(false)
    }
  }

  const publishMaterialMaster = async () => {
    if (!matrix?.batch.sealedAt) return
    setBusy(true)
    try {
      await props.executeAction('submit_drawing_batch_standardization', { batchId: matrix.batch.id })
      await loadMatrix(matrix.batch.id, partitionValue)
    } finally {
      props.onDeliveryChanged()
      setBusy(false)
    }
  }

  const downloadMatrix = async () => {
    if (!matrix) return
    const partition = readPartition(partitionValue)
    setBusy(true)
    try {
      await props.executeAction('export_drawing_batch_matrix_excel', {
        batchId: matrix.batch.id,
        categoryCode: partition?.categoryCode,
        registryVersion: partition?.registryVersion,
        locale: props.locale
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <TooltipProvider delayDuration={250}>
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden">
      <Card className="shrink-0 gap-0 py-0 shadow-none">
        <CardContent className="flex h-11 min-w-0 items-center gap-1.5 overflow-hidden px-2 py-1.5">
          <span className="hidden shrink-0 text-sm font-semibold 2xl:inline">{text.materialLibrary}</span>
          <Select value={selectedBatchId} onValueChange={changeBatch}>
            <SelectTrigger className="h-8 min-w-[190px] max-w-[310px] flex-1 shrink">
              <SelectValue placeholder={text.batch} />
            </SelectTrigger>
            <SelectContent>
              {batches.map((batch) => (
                <SelectItem key={batch.id} value={batch.id}>
                  {batch.name} · R{batch.batchRevision} · {batch.documentCount} {text.documents}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button className="hidden h-8 shrink-0 2xl:inline-flex" variant="outline" size="sm" disabled={busy} onClick={() => setCreateOpen(true)}>{text.create}</Button>
          <Button className="hidden h-8 shrink-0 2xl:inline-flex" variant="outline" size="sm" disabled={busy || !selectedBatchId} onClick={() => void openExisting().catch((reason) => props.onError(errorMessage(reason)))}>{text.addExisting}</Button>
          <Button className="hidden h-8 shrink-0 2xl:inline-flex" variant="outline" size="sm" disabled={busy} onClick={() => uploadRef.current?.click()}>{text.upload}</Button>
          <input ref={uploadRef} hidden multiple type="file" accept=".pdf,.dxf,.dwg" onChange={(event) => void uploadFiles(event).catch((reason) => props.onError(errorMessage(reason)))} />
          {matrix && <><Badge variant="outline" className="hidden shrink-0 lg:inline-flex">R{matrix.batch.batchRevision}</Badge><StatusBadge status={matrix.batch.status} text={text} /><Tooltip><TooltipTrigger asChild><span className="inline-flex shrink-0"><Button aria-label={text.issueSummary} className="h-8 shrink-0" variant="outline" size="sm" onClick={() => setSummaryOpen(true)}><BatchIcon name="issues" /><span className="hidden xl:inline">{text.issueSummary}</span><Badge variant="secondary" className="h-4 px-1 text-[9px]">{matrix.summary.conflictCount + matrix.summary.missingRequiredCount + matrix.summary.openIssueCount}</Badge></Button></span></TooltipTrigger><TooltipContent side="bottom" sideOffset={6}>{text.issueSummary}</TooltipContent></Tooltip></>}
          <ActionIcon label={text.more} className="2xl:hidden" onClick={() => setMoreOpen(true)}><BatchIcon name="more" /></ActionIcon>
          <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1">
            {matrix && <>
              <ActionIcon label={text.undo} disabled={busy || Boolean(matrix.batch.sealedAt)} onClick={() => univerRef.current?.undo()}><BatchIcon name="undo" /></ActionIcon>
              <ActionIcon label={text.redo} disabled={busy || Boolean(matrix.batch.sealedAt)} onClick={() => univerRef.current?.redo()}><BatchIcon name="redo" /></ActionIcon>
              <ActionIcon label={text.download} tooltip={text.downloadHint} disabled={busy} onClick={() => void downloadMatrix().catch((reason) => props.onError(errorMessage(reason)))}><BatchIcon name="download" /></ActionIcon>
              <Button className="hidden h-8 shrink-0 xl:inline-flex" variant="secondary" size="sm" disabled={busy || dirtyCount > 0 || !selectedMaterials.length} onClick={() => void confirmMaterials().catch((reason) => props.onError(errorMessage(reason)))}>{text.confirm} · {selectedMaterials.length}</Button>
            </>}
            {dirtyCount > 0 && <Badge variant="outline" className="xui-status-warning hidden shrink-0 lg:inline-flex">{dirtyCount} {text.dirty}</Badge>}
            <Button className="hidden h-8 shrink-0 lg:inline-flex" variant="ghost" size="sm" disabled={!dirtyCount || busy} onClick={discardChanges}>{text.discard}</Button>
            <Button className="h-8 shrink-0" size="sm" disabled={!dirtyCount || busy} onClick={() => void saveChanges().catch((reason) => props.onError(errorMessage(reason)))}>{text.save} · {dirtyCount}</Button>
            {matrix && (matrix.batch.sealedAt ? (
              <Button className="hidden h-8 shrink-0 xl:inline-flex" size="sm" disabled={busy} onClick={() => void createRevision().catch((reason) => props.onError(errorMessage(reason)))}>{text.newRevision}</Button>
            ) : (
              <Button className="hidden h-8 shrink-0 xl:inline-flex" size="sm" disabled={busy || dirtyCount > 0 || !matrix.summary.canSeal} onClick={() => setSealDialogOpen(true)}>{text.seal}</Button>
            ))}
            {matrix && <ActionIcon
              label={text.publishMaster}
              tooltip={matrix.batch.sealedAt ? text.publishMasterHint : text.sealBeforePublish}
              disabled={busy || !matrix.batch.sealedAt}
              onClick={() => setPublishDialogOpen(true)}
            ><BatchIcon name="publish" /></ActionIcon>}
          </div>
        </CardContent>
      </Card>

      {confirmBlocker && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{confirmBlocker.message}</div>
            <div className="mt-0.5 truncate text-xs text-destructive/80">
              {confirmBlocker.row?.materialNo ?? confirmBlocker.materialKey ?? text.materialNo} · {confirmBlocker.description}
            </div>
          </div>
          {confirmBlocker.kind === 'conflicts' && confirmBlocker.row && confirmBlocker.conflictCell && (
            <Button
              type="button"
              size="xs"
              variant="secondary"
              onClick={() => setActiveCandidate({ row: confirmBlocker.row!, cell: confirmBlocker.conflictCell! })}
            >
              {text.resolveConflict}
            </Button>
          )}
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={!confirmBlocker.row || !props.openProcessing}
            onClick={() => openRowInProcessing(
              confirmBlocker.row,
              confirmBlocker.kind === 'processing' ? 'execution' : confirmBlocker.kind === 'conflicts' ? 'characteristics' : 'issues'
            )}
          >
            {confirmBlocker.kind === 'review_issues' ? text.openIssuesAction : text.goDrawingProcessing}
          </Button>
          <Button type="button" size="xs" variant="ghost" onClick={() => setConfirmBlocker(undefined)}>
            {text.cancel}
          </Button>
        </div>
      )}

      {!matrix ? (
        <Card className="grid min-h-0 flex-1 place-items-center shadow-none"><div className="text-sm text-muted-foreground">{text.emptyBatch}</div></Card>
      ) : (
        <>
          <Card className="relative min-h-0 flex-1 gap-0 overflow-hidden py-0 shadow-none">
            {busy && <div className="absolute inset-0 z-50 grid place-items-center bg-background/70 backdrop-blur-[1px]"><span className="text-sm text-muted-foreground">…</span></div>}
            {!matrix.partitions.length ? (
              <div className="grid h-full min-h-[420px] place-items-center text-sm text-muted-foreground">{text.emptyMatrix}</div>
            ) : (
              <CardContent className="h-full min-h-0 p-0">
                <UniverBatchMatrix
                  ref={univerRef}
                  matrix={matrix}
                  locale={props.locale}
                  labels={{
                    materialNo: text.materialNo,
                    drawings: text.drawings,
                    structure: text.structure,
                    materialSubject: text.materialSubject,
                    state: text.state,
                    issues: text.issues,
                    loading: text.loadingSheet,
                    openDrawings: text.openDrawings,
                    readonlyCell: text.readonlyCell,
                    formulaRejected: text.formulaRejected,
                    pasteRejected: text.pasteRejected,
                    required: text.requiredValue,
                    loadFailed: text.loadSheetFailed
                  }}
                  drafts={drafts}
                  onDraftChange={updateDraft}
                  onSelectionChange={(next) => {
                    setSelection(next)
                    setSelectedMaterials(next.materialKeys)
                  }}
                  onOpenSources={(row) => {
                    if (row.sourceDocuments.length === 1) props.openSource(row.sourceDocuments[0])
                    else setSourceRow(row)
                  }}
                  onOpenStructure={setStructureRow}
                  onOpenProcessing={(row) => openRowInProcessing(row, 'characteristics')}
                  onResolveConflict={(row) => {
                    const cell = Object.values(row.cells).find((item) => item.status === 'conflict')
                    if (cell) setActiveCandidate({ row, cell })
                  }}
                  loadPartition={loadPartition}
                  onError={props.onError}
                />
              </CardContent>
            )}
          </Card>

          {selection?.active && (
            <div className="flex h-9 shrink-0 items-center gap-3 overflow-x-auto rounded-md border bg-card px-3 text-[11px] [scrollbar-width:none]">
                <span className="shrink-0 text-muted-foreground">{text.selectedCell}</span>
                <span className="shrink-0 font-mono font-medium">{selection.active.row.materialNo ?? selection.active.materialKey}</span>
                {selection.active.cell ? (
                  <>
                    <div className="shrink-0"><span className="text-muted-foreground">{text.attributeDefinition}: </span><span className="font-medium">{selection.active.cell.attributeLabel}</span> <span className="font-mono text-muted-foreground">{selection.active.cell.attributeCode}</span></div>
                    <Badge variant="outline" className="shrink-0 font-mono text-[10px]">{selection.active.cell.subjectKey}</Badge>
                    <StatusBadge status={selection.active.cell.status} text={text} />
                    <div className="whitespace-nowrap"><span className="text-muted-foreground">{text.confidence}: </span><span className="font-mono">{selection.active.cell.confidence?.toFixed(3) ?? '—'}</span></div>
                    <div className="whitespace-nowrap"><span className="text-muted-foreground">{text.allowedUnits}: </span>{matrix.columns.find((column) => column.cellKey === selection.active?.cellKey)?.allowedUnits.join(', ') || '—'}</div>
                    {selection.active.cell.candidates.length > 0 && <Button variant="outline" size="xs" onClick={() => setActiveCandidate({ row: selection.active!.row, cell: selection.active!.cell! })}>{text.candidates} · {selection.active.cell.candidates.length}</Button>}
                    {selection.active.row.conflictCount > 0 && <Button variant="outline" size="xs" onClick={() => {
                      const cell = Object.values(selection.active!.row.cells).find((item) => item.status === 'conflict')
                      if (cell) setActiveCandidate({ row: selection.active!.row, cell })
                    }}>{text.conflictCells} · {selection.active.row.conflictCount}</Button>}
                    {selection.active.row.issueCount > 0 && <Button variant="outline" size="xs" disabled={!props.openProcessing} onClick={() => openRowInProcessing(selection.active!.row, 'issues')}>{text.openIssuesAction} · {selection.active.row.issueCount}</Button>}
                    <Button variant="ghost" size="xs" disabled={!props.openProcessing} onClick={() => openRowInProcessing(selection.active!.row, selection.active?.cell?.status === 'conflict' ? 'characteristics' : 'issues')}>{text.goDrawingProcessing}</Button>
                  </>
                ) : (
                  <div className="flex shrink-0 gap-2">
                    {selection.active.row.sourceDocuments.map((source) => <Button key={source.itemId} variant="outline" size="xs" onClick={() => props.openSource(source)}>{source.fileName}</Button>)}
                    <Button variant="ghost" size="xs" disabled={!props.openProcessing} onClick={() => openRowInProcessing(selection.active!.row, 'issues')}>{text.goDrawingProcessing}</Button>
                  </div>
                )}
            </div>
          )}
        </>
      )}

      <Sheet open={createOpen} onOpenChange={setCreateOpen}>
        <SheetContent className="w-full sm:max-w-md">
          <SheetHeader><SheetTitle>{text.create}</SheetTitle><SheetDescription>{text.createHint}</SheetDescription></SheetHeader>
          <div className="space-y-2 px-4"><Label htmlFor="batch-name">{text.batchName}</Label><Input id="batch-name" value={batchName} onChange={(event) => setBatchName(event.target.value)} /></div>
          <SheetFooter><Button disabled={busy} onClick={() => void createBatch().catch((reason) => props.onError(errorMessage(reason)))}>{text.create}</Button></SheetFooter>
        </SheetContent>
      </Sheet>

      <Sheet open={documentsOpen} onOpenChange={setDocumentsOpen}>
        <SheetContent className="w-full sm:max-w-xl">
          <SheetHeader><SheetTitle>{text.addExisting}</SheetTitle><SheetDescription>{text.createHint}</SheetDescription></SheetHeader>
          <div className="px-4"><Input value={documentSearch} placeholder={text.searchDrawing} onChange={(event) => setDocumentSearch(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && void openExisting().catch((reason) => props.onError(errorMessage(reason)))} /></div>
          <ScrollArea className="min-h-0 flex-1 px-4">
            <div className="space-y-2 pb-4">
              {documents.length ? documents.map((document) => (
                <label key={document.id} className="flex cursor-pointer items-center gap-3 rounded-md border border-border p-3 hover:bg-muted/50">
                  <Checkbox checked={selectedDocuments.includes(document.id)} onCheckedChange={() => setSelectedDocuments((current) => current.includes(document.id) ? current.filter((id) => id !== document.id) : [...current, document.id])} />
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{document.fileName}</span><span className="text-xs text-muted-foreground">{document.materialNo ?? '—'} · {document.status}</span></span>
                </label>
              )) : <div className="py-10 text-center text-sm text-muted-foreground">{text.noDrawing}</div>}
            </div>
          </ScrollArea>
          <SheetFooter><Button disabled={busy || !selectedDocuments.length} onClick={() => void addExisting().catch((reason) => props.onError(errorMessage(reason)))}>{text.add} · {selectedDocuments.length}</Button></SheetFooter>
        </SheetContent>
      </Sheet>

      <Sheet open={summaryOpen} onOpenChange={setSummaryOpen}>
        <SheetContent className="w-full sm:max-w-md">
          <SheetHeader><SheetTitle>{text.issueSummary}</SheetTitle><SheetDescription>{text.globalSummary}</SheetDescription></SheetHeader>
          {matrix && <div className="grid grid-cols-2 gap-3 px-4">
            <SummaryMetric label={text.processing} value={matrix.summary.processingCount} tone="info" />
            <SummaryMetric label={text.conflict} value={matrix.summary.conflictCount} tone="destructive" />
            <SummaryMetric label={text.missing} value={matrix.summary.missingRequiredCount} tone="warning" />
            <SummaryMetric label={text.unconfirmed} value={matrix.summary.unconfirmedCount} />
            <SummaryMetric label={text.openIssues} value={matrix.summary.openIssueCount} tone="warning" />
            <SummaryMetric label={text.materialRows} value={matrix.rows.length} />
          </div>}
        </SheetContent>
      </Sheet>

      <Sheet open={Boolean(sourceRow)} onOpenChange={(open) => !open && setSourceRow(undefined)}>
        <SheetContent className="w-full sm:max-w-md">
          <SheetHeader>
            <SheetTitle>{text.openDrawings}</SheetTitle>
            <SheetDescription>{text.sourceDrawingsHint}</SheetDescription>
          </SheetHeader>
          <div className="grid gap-2 px-4">
            {sourceRow?.sourceDocuments.map((source) => (
              <div key={source.itemId} className="flex items-center gap-2 rounded-md border border-border p-2">
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => props.openSource(source)}
                >
                  <span className="block truncate text-sm font-medium">{source.fileName}</span>
                  <span className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                    {source.runStatus ? <StatusBadge status={source.runStatus} text={text} /> : null}
                    <span className="truncate font-mono">{source.runId ?? '—'}</span>
                  </span>
                </button>
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  disabled={!props.openProcessing || !sourceRow}
                  onClick={() => props.openProcessing?.({
                    batchId: selectedBatchId,
                    documentId: source.documentId,
                    runId: source.runId,
                    fileName: source.fileName,
                    materialKey: sourceRow?.materialKey,
                    materialNo: sourceRow?.materialNo,
                    tab: 'issues'
                  })}
                >
                  {text.goDrawingProcessing}
                </Button>
              </div>
            ))}
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent className="w-full sm:max-w-sm">
          <SheetHeader><SheetTitle>{text.more}</SheetTitle><SheetDescription>{text.materialLibrary}</SheetDescription></SheetHeader>
          <div className="grid gap-2 px-4">
            <Button variant="outline" className="justify-start" disabled={busy} onClick={() => { setMoreOpen(false); setCreateOpen(true) }}>{text.create}</Button>
            <Button variant="outline" className="justify-start" disabled={busy || !selectedBatchId} onClick={() => { setMoreOpen(false); void openExisting().catch((reason) => props.onError(errorMessage(reason))) }}>{text.addExisting}</Button>
            <Button variant="outline" className="justify-start" disabled={busy} onClick={() => { setMoreOpen(false); uploadRef.current?.click() }}>{text.upload}</Button>
            <Button variant="outline" className="justify-start" disabled={busy || dirtyCount > 0 || !selectedMaterials.length} onClick={() => { setMoreOpen(false); void confirmMaterials().catch((reason) => props.onError(errorMessage(reason))) }}>{text.confirm} · {selectedMaterials.length}</Button>
            <Button variant="outline" className="justify-start" disabled={busy || !matrix} onClick={() => { setMoreOpen(false); void downloadMatrix().catch((reason) => props.onError(errorMessage(reason))) }}>{text.download}</Button>
            <Button variant="outline" className="justify-start" disabled={!dirtyCount || busy} onClick={() => { setMoreOpen(false); discardChanges() }}>{text.discard}</Button>
            {matrix?.batch.sealedAt ? <Button className="justify-start" disabled={busy} onClick={() => { setMoreOpen(false); void createRevision().catch((reason) => props.onError(errorMessage(reason))) }}>{text.newRevision}</Button> : <Button className="justify-start" disabled={busy || dirtyCount > 0 || !matrix?.summary.canSeal} onClick={() => { setMoreOpen(false); setSealDialogOpen(true) }}>{text.seal}</Button>}
            <Button variant="outline" className="justify-start" disabled={busy || !matrix?.batch.sealedAt} onClick={() => { setMoreOpen(false); setPublishDialogOpen(true) }}>{text.publishMaster}</Button>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={Boolean(structureRow)} onOpenChange={(open) => !open && setStructureRow(undefined)}>
        <SheetContent className="w-full sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle>{structureRow?.materialNo ?? structureRow?.materialKey} · {text.structure}</SheetTitle>
            <SheetDescription>{text.structureHint}</SheetDescription>
          </SheetHeader>
          <ScrollArea className="min-h-0 flex-1 px-4">
            <div className="space-y-3 pb-4">
              {structureRow?.subjects.map((subject) => {
                const subjectCells = Object.values(structureRow.cells)
                  .filter((cell) => cell.subjectKey === subject.subjectKey)
                  .sort((left, right) => left.attributeLabel.localeCompare(right.attributeLabel))
                return (
                  <Card key={subject.subjectKey} className="gap-0 py-0 shadow-none">
                    <CardContent className="space-y-3 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={subject.subjectType === 'material' ? 'default' : 'secondary'}>
                              {subject.subjectType === 'material' ? text.materialSubject : text.componentSubject}
                            </Badge>
                            <span className="font-mono text-sm font-semibold">{subject.subjectKey}</span>
                            {subject.componentType && <span className="text-xs text-muted-foreground">{subject.componentType} #{subject.componentOrdinal ?? '—'}</span>}
                          </div>
                          <div className="mt-1 text-[11px] text-muted-foreground">
                            {text.internalKey}: <span className="font-mono">{subject.subjectKey}</span>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <Badge variant="outline">{subject.propertyCount} {text.properties}</Badge>
                          {subject.conflictCount > 0 && <Badge variant="destructive">{text.conflict} · {subject.conflictCount}</Badge>}
                          {subject.missingRequiredCount > 0 && <Badge variant="outline">{text.missingRequired} · {subject.missingRequiredCount}</Badge>}
                        </div>
                      </div>
                      <div className="divide-y rounded-md border">
                        {subjectCells.map((cell) => (
                          <div key={cell.cellKey} className="grid grid-cols-[minmax(140px,0.9fr)_minmax(160px,1.3fr)_auto] items-center gap-3 px-3 py-2 text-xs">
                            <div className="min-w-0">
                              <div className="truncate font-medium">{cell.attributeLabel}</div>
                              <div className="truncate font-mono text-[10px] text-muted-foreground">{cell.attributeCode}</div>
                            </div>
                            <div className="min-w-0 truncate font-mono" title={formatDisplayValue(cell.displayValue, cell.unit)}>{formatDisplayValue(cell.displayValue, cell.unit)}</div>
                            <StatusBadge status={cell.status} text={text} />
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          </ScrollArea>
          <SheetFooter>
            <Button variant="outline" disabled={!props.openProcessing || !structureRow} onClick={() => openRowInProcessing(structureRow, 'characteristics')}>{text.goDrawingProcessing}</Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <Sheet open={Boolean(activeCandidate)} onOpenChange={(open) => !open && setActiveCandidate(undefined)}>
        <SheetContent className="w-full sm:max-w-xl">
          <SheetHeader><SheetTitle>{text.candidates}</SheetTitle><SheetDescription>{text.candidateHint}</SheetDescription></SheetHeader>
          <ScrollArea className="min-h-0 flex-1 px-4">
            <div className="space-y-3 pb-4">
              {activeCandidate?.cell.candidates.map((candidate) => (
                <Card key={candidate.characteristicId} className="gap-0 py-0 shadow-none">
                  <CardContent className="space-y-2 p-3">
                    <div className="flex items-start justify-between gap-3"><div><div className="font-medium">{formatDisplayValue(candidate.displayValue, candidate.unit)}</div><div className="text-xs text-muted-foreground">{candidate.fileName} · {candidate.confidence?.toFixed(3) ?? '—'}</div><Badge variant="outline" className="mt-1 font-mono text-[10px]">{candidate.subjectKey}</Badge></div><Button variant="secondary" size="xs" onClick={() => {
                      if (activeCandidate && selection) {
                        const base = createDraft(selection.sheetId, activeCandidate.row, activeCandidate.cell.cellKey, candidate.displayValue, activeCandidate.cell)
                        if (base) {
                          const draft = { ...base, unit: candidate.unit, selectedSourceCharacteristicId: candidate.characteristicId }
                          updateDraft(draftKey(selection.sheetId, draft.materialKey, draft.cellKey), draft)
                          univerRef.current?.applyDraft(draft)
                        }
                      }
                      setActiveCandidate(undefined)
                    }}>{text.useValue}</Button></div>
                    <div className="flex flex-wrap items-center gap-3">
                      {candidate.evidence && <button type="button" className="text-xs text-primary hover:underline" onClick={() => props.openSource({ documentId: candidate.documentId, runId: candidate.runId, fileName: candidate.fileName, evidence: candidate.evidence })}>{text.open}</button>}
                      <button type="button" className="text-xs text-primary hover:underline disabled:pointer-events-none disabled:opacity-50" disabled={!props.openProcessing} onClick={() => openCandidateInProcessing(candidate)}>
                        {text.reviewSource}
                      </button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </ScrollArea>
        </SheetContent>
      </Sheet>
      <ConfirmationDialog
        open={Boolean(discardIntent)}
        title={text.discardTitle}
        description={text.discardDescription}
        cancelLabel={text.cancel}
        confirmLabel={text.discardConfirm}
        pendingLabel={text.discarding}
        tone="destructive"
        onOpenChange={(open) => {
          if (!open) setDiscardIntent(undefined)
        }}
        onConfirm={executeDiscardIntent}
      >
        <div className="rounded-md border border-border bg-muted/45 px-3 py-2 text-sm">
          <span className="font-mono tabular-nums">{dirtyCount}</span> {text.dirty}
        </div>
      </ConfirmationDialog>
      <ConfirmationDialog
        open={sealDialogOpen}
        title={text.sealTitle}
        description={text.sealDescription}
        cancelLabel={text.cancel}
        confirmLabel={text.sealConfirm}
        pendingLabel={text.sealing}
        confirmDisabled={busy || dirtyCount > 0 || !matrix?.summary.canSeal}
        onOpenChange={setSealDialogOpen}
        onConfirm={sealBatch}
      >
        <div className="rounded-md border border-border bg-muted/45 px-3 py-2 text-sm">
          <span className="font-medium">{matrix?.batch.name ?? '—'}</span>
          {matrix ? <span className="ml-2 text-muted-foreground">R{matrix.batch.batchRevision}</span> : null}
        </div>
      </ConfirmationDialog>
      <ConfirmationDialog
        open={publishDialogOpen}
        title={text.publishMasterTitle}
        description={text.publishMasterDescription}
        cancelLabel={text.cancel}
        confirmLabel={text.publishMasterConfirm}
        pendingLabel={text.publishing}
        confirmDisabled={busy || !matrix?.batch.sealedAt}
        onOpenChange={setPublishDialogOpen}
        onConfirm={publishMaterialMaster}
      >
        <div className="rounded-md border border-border bg-muted/45 px-3 py-2 text-sm">
          <span className="font-medium">{matrix?.batch.name ?? '—'}</span>
          {matrix ? <span className="ml-2 text-muted-foreground">{matrix.rows.length} {text.materialRows}</span> : null}
        </div>
      </ConfirmationDialog>
    </div>
    </TooltipProvider>
  )
}

function ActionIcon({ label, tooltip = label, children, className, ...props }: React.ComponentProps<typeof Button> & { label: string; tooltip?: string }): React.ReactElement {
  return <Tooltip><TooltipTrigger asChild><span className={cn('inline-flex shrink-0', className)}><Button {...props} aria-label={props['aria-label'] ?? label} variant="ghost" size="icon-xs">{children}<span className="sr-only">{label}</span></Button></span></TooltipTrigger><TooltipContent side="bottom" sideOffset={6}>{tooltip}</TooltipContent></Tooltip>
}

function BatchIcon({ name }: { name: 'undo' | 'redo' | 'more' | 'issues' | 'publish' | 'download' }): React.ReactElement {
  const paths = {
    undo: <><path d="M9 7 4 12l5 5"/><path d="M5 12h8a6 6 0 0 1 6 6"/></>,
    redo: <><path d="m15 7 5 5-5 5"/><path d="M19 12h-8a6 6 0 0 0-6 6"/></>,
    more: <><circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/></>,
    issues: <><path d="M12 3 2.5 20h19Z"/><path d="M12 9v4M12 17h.01"/></>,
    publish: <><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></>,
    download: <><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></>
  }
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-4">{paths[name]}</svg>
}

function SummaryMetric({ label, value, tone }: { label: string; value: number; tone?: 'info' | 'warning' | 'destructive' }): React.ReactElement {
  return <div className={cn('rounded-lg border p-3', value > 0 && tone === 'info' && 'xui-status-info', value > 0 && tone === 'warning' && 'xui-status-warning', value > 0 && tone === 'destructive' && 'xui-status-destructive')}><div className="text-xs text-muted-foreground">{label}</div><div className="mt-1 font-mono text-xl font-semibold tabular-nums">{value}</div></div>
}

function StatusBadge({ status, text }: { status: string; text: (typeof TEXT)[keyof typeof TEXT] }): React.ReactElement {
  const label = status in text ? String(text[status as keyof typeof text]) : status
  return <Badge variant="outline" className={cn('whitespace-nowrap text-[10px]', status === 'confirmed' && 'xui-status-success', status === 'conflict' && 'xui-status-destructive', status === 'processing' && 'xui-status-info', status === 'validated' && 'xui-status-success')}>{label}</Badge>
}

function readPartition(value: string): { categoryCode: string; registryVersion: string } | undefined {
  if (!value.includes('\u0000')) return undefined
  const [categoryCode, registryVersion] = value.split('\u0000')
  return categoryCode && registryVersion ? { categoryCode, registryVersion } : undefined
}

function readBatchList(response: BatchObject): BatchRecord[] {
  return readTableItems(response).flatMap((item) => {
    const id = readString(item, 'id')
    const name = readString(item, 'name')
    if (!id || !name) return []
    return [{
      id,
      name,
      status: readString(item, 'status') ?? 'draft',
      revision: readNumber(item, 'revision') ?? 1,
      batchRevision: readNumber(item, 'batchRevision') ?? 1,
      documentCount: readNumber(item, 'documentCount') ?? 0,
      snapshotId: readString(item, 'snapshotId'),
      sealedAt: readString(item, 'sealedAt')
    }]
  })
}

function readDocuments(response: BatchObject): DrawingDocument[] {
  return readTableItems(response).flatMap((item) => {
    const id = readString(item, 'id')
    const fileName = readString(item, 'fileName')
    if (!id || !fileName) return []
    return [{ id, fileName, materialNo: readString(item, 'materialNo'), status: readString(item, 'status') ?? 'unknown' }]
  })
}

function readMatrix(response: BatchObject): BatchMatrix {
  const root = responseRoot(response)
  const meta = readObject(root, 'meta') ?? root
  const matrix = readObject(meta, 'matrix')
  if (!matrix) throw new Error('Batch matrix response is missing matrix metadata')
  const batchValue = readObject(matrix, 'batch')
  if (!batchValue) throw new Error('Batch matrix response is missing batch data')
  const batchId = readString(batchValue, 'id')
  if (!batchId) throw new Error('Batch matrix response is missing batch id')
  const partitions = readObjectArray(matrix, 'partitions').flatMap((item) => {
    const categoryCode = readString(item, 'categoryCode')
    const registryVersion = readString(item, 'registryVersion')
    return categoryCode && registryVersion ? [{ categoryCode, registryVersion, rowCount: readNumber(item, 'rowCount') ?? 0 }] : []
  })
  const selectedValue = readObject(matrix, 'selectedPartition')
  const selectedCategory = selectedValue ? readString(selectedValue, 'categoryCode') : undefined
  const selectedVersion = selectedValue ? readString(selectedValue, 'registryVersion') : undefined
  const columns = readObjectArray(matrix, 'columns').flatMap(readColumn)
  const rows = readObjectArray(matrix, 'rows').flatMap((item) => readRow(item, columns))
  return {
    batch: {
      id: batchId,
      name: readString(batchValue, 'name') ?? batchId,
      status: readString(batchValue, 'status') ?? 'draft',
      revision: readNumber(batchValue, 'revision') ?? 1,
      batchRevision: readNumber(batchValue, 'batchRevision') ?? 1,
      documentCount: readNumber(batchValue, 'documentCount') ?? 0,
      snapshotId: readString(batchValue, 'snapshotId'),
      sealedAt: readString(batchValue, 'sealedAt')
    },
    partitions,
    selectedPartition: selectedCategory && selectedVersion ? { categoryCode: selectedCategory, registryVersion: selectedVersion } : undefined,
    columns,
    rows,
    summary: readMatrixSummary(matrix)
  }
}

function readColumn(item: BatchObject): BatchColumn[] {
  const cellKey = readString(item, 'cellKey')
  const attributeCode = readString(item, 'attributeCode')
  if (!cellKey || !attributeCode) return []
  const componentPath = readString(item, 'componentPath')
  const subjectKey = readString(item, 'subjectKey') ?? componentPath ?? 'root'
  const subjectType = readString(item, 'subjectType') === 'component' ? 'component' : 'material'
  return [{
    cellKey,
    attributeCode,
    label: readString(item, 'label') ?? attributeCode,
    subjectKey,
    subjectType,
    componentType: readString(item, 'componentType'),
    componentOrdinal: readNumber(item, 'componentOrdinal'),
    componentPath,
    valueType: readString(item, 'valueType') ?? 'string',
    unit: readString(item, 'unit'),
    allowedUnits: readStringArray(item, 'allowedUnits'),
    enumValues: readObjectArray(item, 'enumValues').flatMap((value) => {
      const code = readString(value, 'code')
      return code ? [{ code, labels: readStringArray(value, 'labels') }] : []
    }),
    required: readBoolean(item, 'required') ?? false
  }]
}

function readMatrixSummary(matrix: BatchObject): BatchMatrix['summary'] {
  const summary = readObject(matrix, 'summary') ?? {}
  return {
    processingCount: readNumber(summary, 'processingCount') ?? 0,
    conflictCount: readNumber(summary, 'conflictCount') ?? 0,
    missingRequiredCount: readNumber(summary, 'missingRequiredCount') ?? 0,
    unconfirmedCount: readNumber(summary, 'unconfirmedCount') ?? 0,
    openIssueCount: readNumber(summary, 'openIssueCount') ?? 0,
    canSeal: readBoolean(summary, 'canSeal') ?? false
  }
}

function readRow(item: BatchObject, columns: BatchColumn[]): BatchRow[] {
  const materialKey = readString(item, 'materialKey')
  const categoryCode = readString(item, 'categoryCode')
  const registryVersion = readString(item, 'registryVersion')
  if (!materialKey || !categoryCode || !registryVersion) return []
  const rawCells = readObject(item, 'cells') ?? {}
  const cells: { [cellKey: string]: BatchCell } = {}
  columns.forEach((column) => {
    const rawCell = rawCells[column.cellKey]
    const cellValue = isBatchObject(rawCell) ? rawCell : undefined
    cells[column.cellKey] = cellValue ? readCell(cellValue, column) : { ...column, attributeLabel: column.label, status: 'missing', candidates: [] }
  })
  const subjects = readObjectArray(item, 'subjects').flatMap((subject) => {
    const subjectKey = readString(subject, 'subjectKey')
    if (!subjectKey) return []
    return [{
      subjectKey,
      subjectType: readString(subject, 'subjectType') === 'component' ? 'component' as const : 'material' as const,
      componentType: readString(subject, 'componentType'),
      componentOrdinal: readNumber(subject, 'componentOrdinal'),
      label: readString(subject, 'label') ?? subjectKey,
      propertyCount: readNumber(subject, 'propertyCount') ?? 0,
      conflictCount: readNumber(subject, 'conflictCount') ?? 0,
      missingRequiredCount: readNumber(subject, 'missingRequiredCount') ?? 0
    }]
  })
  return [{
    materialKey,
    materialNo: readString(item, 'materialNo'),
    categoryCode,
    registryVersion,
    sourceDocuments: readObjectArray(item, 'sourceDocuments').flatMap((source) => {
      const itemId = readString(source, 'itemId')
      const documentId = readString(source, 'documentId')
      const fileName = readString(source, 'fileName')
      return itemId && documentId && fileName ? [{ itemId, documentId, fileName, runId: readString(source, 'runId'), runStatus: readString(source, 'runStatus') }] : []
    }),
    issueCount: readNumber(item, 'issueCount') ?? 0,
    conflictCount: readNumber(item, 'conflictCount') ?? Object.values(cells).filter((cell) => cell.status === 'conflict').length,
    status: readString(item, 'status') ?? 'review',
    subjects: subjects.length ? subjects : deriveSubjects(cells),
    cells
  }]
}

function readCell(item: BatchObject, column: BatchColumn): BatchCell {
  const componentPath = readString(item, 'componentPath') ?? column.componentPath
  const subjectKey = readString(item, 'subjectKey') ?? column.subjectKey ?? componentPath ?? 'root'
  return {
    id: readString(item, 'id'), cellKey: readString(item, 'cellKey') ?? column.cellKey,
    attributeCode: readString(item, 'attributeCode') ?? column.attributeCode,
    attributeLabel: readString(item, 'attributeLabel') ?? column.label,
    subjectKey,
    subjectType: readString(item, 'subjectType') === 'component' || column.subjectType === 'component' ? 'component' : 'material',
    componentType: readString(item, 'componentType') ?? column.componentType,
    componentOrdinal: readNumber(item, 'componentOrdinal') ?? column.componentOrdinal,
    componentPath, displayValue: readString(item, 'displayValue'),
    unit: readString(item, 'unit'), status: readString(item, 'status') ?? 'missing', confidence: readNumber(item, 'confidence'),
    revision: readNumber(item, 'revision'), required: readBoolean(item, 'required') ?? column.required,
    valueType: readString(item, 'valueType') ?? column.valueType,
    candidates: readObjectArray(item, 'candidates').flatMap((candidate) => {
      const characteristicId = readString(candidate, 'characteristicId')
      const documentId = readString(candidate, 'documentId')
      const runId = readString(candidate, 'runId')
      const fileName = readString(candidate, 'fileName')
      const displayValue = readString(candidate, 'displayValue')
      const candidateSubjectKey = readString(candidate, 'subjectKey') ?? subjectKey
      return characteristicId && documentId && runId && fileName && displayValue ? [{
        characteristicId, documentId, runId, fileName, displayValue,
        unit: readString(candidate, 'unit'), confidence: readNumber(candidate, 'confidence'),
        subjectKey: candidateSubjectKey,
        subjectType: readString(candidate, 'subjectType') === 'component' || candidateSubjectKey !== 'root' ? 'component' as const : 'material' as const,
        componentType: readString(candidate, 'componentType'),
        componentOrdinal: readNumber(candidate, 'componentOrdinal'),
        evidence: readObject(candidate, 'evidence')
      }] : []
    })
  }
}

function deriveSubjects(cells: { [cellKey: string]: BatchCell }): BatchRow['subjects'] {
  const subjects = new Map<string, BatchRow['subjects'][number]>()
  Object.values(cells).forEach((cell) => {
    const subject = subjects.get(cell.subjectKey) ?? {
      subjectKey: cell.subjectKey,
      subjectType: cell.subjectType,
      componentType: cell.componentType,
      componentOrdinal: cell.componentOrdinal,
      label: cell.subjectKey,
      propertyCount: 0,
      conflictCount: 0,
      missingRequiredCount: 0
    }
    subject.propertyCount += 1
    if (cell.status === 'conflict') subject.conflictCount += 1
    if (cell.status === 'missing' && cell.required) subject.missingRequiredCount += 1
    subjects.set(cell.subjectKey, subject)
  })
  return [...subjects.values()]
}

function readTableItems(response: BatchObject): BatchObject[] {
  const root = responseRoot(response)
  const meta = readObject(root, 'meta') ?? root
  const table = readObject(meta, 'table') ?? meta
  return readObjectArray(table, 'items')
}

function responseRoot(response: BatchObject): BatchObject {
  return readObject(response, 'data') ?? readObject(response, 'payload') ?? response
}

function readActionString(response: BatchObject, key: string): string | undefined {
  const root = responseRoot(response)
  const nested = readObject(root, 'data') ?? root
  return readString(nested, key)
}

function isBatchObject(value: BatchValue | undefined): value is BatchObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readObject(value: BatchObject, key: string): BatchObject | undefined {
  const result = value[key]
  return isBatchObject(result) ? result : undefined
}

function readObjectArray(value: BatchObject, key: string): BatchObject[] {
  const result = value[key]
  return Array.isArray(result) ? result.filter(isBatchObject) : []
}

function readStringArray(value: BatchObject, key: string): string[] {
  const result = value[key]
  return Array.isArray(result) ? result.filter((item): item is string => typeof item === 'string') : []
}

function readString(value: BatchObject, key: string): string | undefined {
  const result = value[key]
  return typeof result === 'string' && result.trim() ? result : undefined
}

function readNumber(value: BatchObject, key: string): number | undefined {
  const result = value[key]
  return typeof result === 'number' && Number.isFinite(result) ? result : undefined
}

function readBoolean(value: BatchObject, key: string): boolean | undefined {
  const result = value[key]
  return typeof result === 'boolean' ? result : undefined
}

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : 'Batch matrix operation failed'
}

function formatDisplayValue(value?: string, unit?: string): string {
  const display = value?.trim()
  if (!display) return '—'
  if (!unit) return display
  const normalizedDisplay = display.toLocaleLowerCase()
  const normalizedUnit = unit.trim().toLocaleLowerCase()
  return normalizedDisplay.endsWith(normalizedUnit) ? display : `${display} ${unit}`
}

function readConflictData(reason: unknown): {
  errorCode: string
  currentBatchRevision: number
  conflicts: { materialKey?: string; cellKey?: string; currentRevision: number }[]
} | undefined {
  if (!(reason instanceof Error) || !('data' in reason)) return undefined
  const data = (reason as Error & { data?: BatchObject }).data
  if (!data) return undefined
  const errorCode = readString(data, 'errorCode')
  const currentBatchRevision = readNumber(data, 'currentBatchRevision')
  if (!errorCode?.endsWith('_revision_conflict') || currentBatchRevision === undefined) return undefined
  const conflicts = readObjectArray(data, 'conflicts').flatMap((item) => {
    const currentRevision = readNumber(item, 'currentRevision')
    return currentRevision === undefined ? [] : [{
      materialKey: readString(item, 'materialKey'),
      cellKey: readString(item, 'cellKey'),
      currentRevision
    }]
  })
  return { errorCode, currentBatchRevision, conflicts }
}

async function runWithConcurrency<T>(
  values: T[],
  concurrency: number,
  operation: (value: T) => Promise<BatchObject>
): Promise<void> {
  let cursor = 0
  const worker = async (): Promise<void> => {
    while (cursor < values.length) {
      const index = cursor
      cursor += 1
      await operation(values[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, () => worker()))
}
