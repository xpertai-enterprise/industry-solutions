import { publicWorkbenchOnly } from '../bom-lifecycle-flow/src/bridge'
import { studioReadScopeSchema } from '../../document-bom/runtime/studio-read-contracts'
import { PagedProductSelector } from './PagedProductSelector'
import { FeatureBatchControl } from './FeatureBatchControl'
import { ReferenceMatchStatus } from './ReferenceMatchStatus'
import { pipelineReturnParameters, returnToProjectPipeline } from '../shared/pipeline-return'
import { requirementInbox } from './requirement-inbox'
import { EvolutionExecutionHistory } from './EvolutionExecutionHistory'
import { AnalysisProgressDialog } from './AnalysisProgressDialog'
import { scanGuidance } from './requirement-scan-guidance'
import { evolutionProgress } from '../../document-bom/evolution/requirement-progress'
import { openCaseProject } from '../shared/case-project-navigation'
import { CaseProjectNotice } from '../shared/CaseProjectNotice'
import type { CaseProjectSelection } from '../../domain/case-project'
import { CaseSelector } from '../shared/CaseSelector'
import { DocumentCaseStatus } from './DocumentCaseStatus'
import { documentCaseSelectorTemplate } from './case-selector-template'
import { BomDraftNotice } from './BomDraftNotice'
import { referenceReuse } from './plan-review-state'
import { checkResponse, describeActionFailure } from './action-failure'
import { FeatureHeaderActions } from './FeatureExtractionToolbar'
import { FeatureProgressOverview } from './FeatureProgressOverview'
import { featureProgress, featureNextStep, featureTaskForStep, featureStepLabels, type FeatureFilter } from './feature-progress'
import { activeRequirementGaps } from './feature-evolution-state'
import { FeatureInvestigationPanel } from './FeatureInvestigationPanel'
import { MatchingWorkspace } from './MatchingWorkspace'
import { MatchingFooter } from './MatchingFooter'
import { ManualFeatureHistory } from './ManualFeatureHistory'
import { ManualFeatureEditor } from './ManualFeatureEditor'
import { ConflictReviewPanel } from './ConflictReviewPanel'
import { ProductCoveragePanel } from './ProductCoveragePanel'
import { RequirementDiscoveryProgress } from './RequirementDiscoveryProgress'
import { ExecutionHistory } from './ExecutionHistory'
import { studioExecutionSchema, resolvedFeatureAttempt, selectStudioExecutions, type StudioExecution } from '../../document-bom/execution-history'
import { StudioStatusBadge } from './StudioStatusBadge'
import { SourceUploadPanel, type SourceUploadSelection } from './SourceUploadPanel'
import { sourceUploadReadiness } from './source-upload-state'
import { FeatureEvolutionPanel } from './FeatureEvolutionPanel'
import * as React from 'react'
import { z } from 'zod/v3'
import {
  FileAddIcon,
  Loading02Icon,
  PlayIcon,
  RotateCcwIcon,
  ScanSearchIcon,
  Tick02Icon
} from '@hugeicons/core-free-icons'
import { cn, Icon, Badge, Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Tabs, TabsContent, TabsList, TabsTrigger, Textarea, Dialog, DialogContent, DialogHeader, DialogTitle, AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@xpert-ai/plugin-shadcn-ui'
import { EditForm } from './StudioEditForm'
import type { StudioSnapshot, DocumentBomKind, DocumentBomTab } from '../../document-bom/contracts'
import { documentBomBlueprint, documentStudioViewKey, documentUploadSourceTypes } from '../../document-bom/blueprints'
import { studioRuntimeSchema, documentCaseOptionSchema, type StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import { remoteBridge, objectArray, objectValue, stringValue, type JsonObject } from '../bom-lifecycle-flow/src/bridge'
import { ComboboxSelect } from '../bom-lifecycle-flow/src/shared/combobox-select'
import { resolveCustomSelectionCandidate, type CreateCaseSelectionOption } from '../bom-lifecycle-flow/src/flow/create-case-options'
import { StudioShell } from './StudioShell'
import { SourceDocumentPreview } from './SourceDocumentPreview'
import { ProductLineSelector, StudioStagePanel, EvidencePreviewPane, FeatureReviewPanel } from './panels'
import type { StudioI18n } from './i18n'
import type { DocumentEvidence } from '../../document-bom/runtime/contracts'
import { SOURCE_SCAN_WORKFLOW_KEY, PRODUCT_ANALYSIS_WORKFLOW_KEY } from '../../document-bom/workflow-keys'
import { createLatestNavigation } from './latest-navigation'
import { createCaseAttempt } from '../shared/case-creation-attempt'
import { StageTabTrigger } from './StageTabTrigger'
import { shouldOpenStudioHost, studioStatusNeedsReload, studioStatusResponseSchema, studioWorkInProgress } from './studio-query'
import { StudioActionTooltip } from './StudioActionTooltip'
import { applyDismissalPatch, applyPlanPatch, planReviewSaveFeedback } from './studio-plan-patch'

const catalogSchema = z.array(documentCaseOptionSchema)
export const liveResponseSchema = z.object({ readScope: studioReadScopeSchema.optional(), runtime: studioRuntimeSchema.optional(), catalog: catalogSchema.optional(), executions: z.array(studioExecutionSchema).optional() }).passthrough()
export interface LiveStudioData { snapshot?: StudioSnapshot; response: z.infer<typeof liveResponseSchema> }
const stageLabels: Record<DocumentBomTab, string> = { sources: '来源资料', products: '产品明细', features: '成品特征', matching: 'BOM 匹配', changes: '变更审核', bom: '技术 BOM', materials: '新物料', validation: '校验锁定', history: '版本追溯' }


export function LiveDocumentBomStudio({ data, kind, query, reload, onViewQuery, onExecutions, onData, i18n, projectSelection }: { projectSelection?: CaseProjectSelection; data: LiveStudioData; kind: DocumentBomKind; query: JsonObject; reload: (query: JsonObject) => Promise<void>; onViewQuery: (query: JsonObject) => void; onExecutions: (executions: StudioExecution[]) => void; onData?: (data: LiveStudioData) => void; i18n: StudioI18n }) {
  const [creationAttempt] = React.useState(createCaseAttempt)
  const snapshot = data.snapshot; const runtime = data.response.runtime
  const responseMeta = (data.response as { meta?: { readOnly?: boolean; permissions?: unknown } }).meta
  const metaPermissions = Array.isArray(responseMeta?.permissions)
    ? responseMeta.permissions.filter((item): item is string => typeof item === 'string')
    : []
  const effectivePermissions = runtime?.permissions ?? metaPermissions
  const isReadOnly = publicWorkbenchOnly || projectSelection?.readOnly === true || runtime?.permissions.length === 0 || responseMeta?.readOnly === true
  const parameters = z.object({ productLineId: z.string().optional(), tab: z.string().optional(), nodeKey: z.string().optional(), matchingCandidateId: z.string().optional() }).passthrough().parse(query['parameters'] ?? {})
  const blueprint = snapshot?.blueprint ?? documentBomBlueprint(kind)
  const nodeTab = blueprint.tasks.find((task) => task.nodeKey === parameters.nodeKey)?.tab
  const product = parameters.productLineId ? snapshot?.products.find((item) => item.id === parameters.productLineId)
    : snapshot?.products.find((item) => !['locked', 'reused'].includes(item.outcome)) ?? snapshot?.products[0]
  const liveProduct = runtime?.products.find((item) => item.id === product?.id)
  const sourceStatuses = Object.fromEntries((runtime?.sources ?? []).map((source) => [source.id, source.status]))
  const tab = nodeTab ?? (Object.prototype.hasOwnProperty.call(stageLabels, parameters.tab ?? '') ? parameters.tab as DocumentBomTab : product?.nextTab ?? 'sources')
  const [matchingCandidateId, setMatchingCandidateId] = React.useState<string>()
  React.useEffect(() => setMatchingCandidateId(typeof parameters.matchingCandidateId === 'string' ? parameters.matchingCandidateId : undefined), [product?.id, liveProduct?.artifacts.matchSearch, parameters.matchingCandidateId])
  const [analysisOpen, setAnalysisOpen] = React.useState(false)
  const [busy, setBusy] = React.useState(false); const [error, setError] = React.useState('')
  const [pollingError, setPollingError] = React.useState('')
  const [newVersion, setNewVersion] = React.useState(false)
  const pinnedReview = ['matching', 'changes', 'bom', 'validation'].includes(tab)
  React.useEffect(() => { setNewVersion(false) }, [snapshot])
  React.useEffect(() => { const changed = () => setNewVersion(true); window.addEventListener('studio-data-available', changed); return () => window.removeEventListener('studio-data-available', changed) }, [])
  const [errorFeatures, setErrorFeatures] = React.useState<string[]>([])
  const [surface, setSurface] = React.useState<'editor' | 'preview'>('editor')
  const [inspected, setInspected] = React.useState(''); const [inspectionVersion, setInspectionVersion] = React.useState(0)
  const [onlyChanges, setOnlyChanges] = React.useState(true)
  React.useEffect(() => setOnlyChanges(true), [snapshot?.case.id, product?.id])
  const [dialog, setDialog] = React.useState<'case' | 'product' | 'feature' | 'material' | 'intent' | null>(null)
  const [resetConfirm, setResetConfirm] = React.useState(false)
  const [unknownOpen, setUnknownOpen] = React.useState(false)
  const [unknownReason, setUnknownReason] = React.useState('')
  const [workflowKey, setWorkflowKey] = React.useState<string | null>(null)
  const activeWorkflowKey = workflowKey ?? (runtime?.productWorkflows ?? []).find((entry) => entry.recommended)?.key ?? (runtime?.productWorkflows ?? [])[0]?.key ?? null
  const [caseNo, setCaseNo] = React.useState('')
  const [caseTitle, setCaseTitle] = React.useState('')
  const [caseValidation, setCaseValidation] = React.useState(false)
  const [customerCode, setCustomerCode] = React.useState('')
  const [customerOptions, setCustomerOptions] = React.useState<CreateCaseSelectionOption[] | null>(null)
  const openCaseDialog = () => { setCaseNo(''); setCaseTitle(''); setCustomerCode(''); setCaseValidation(false); setDialog('case') }
  const [editExistingProduct, setEditExistingProduct] = React.useState(false)
  const [manualFeature, setManualFeature] = React.useState<{ key: string; product: StudioRuntime['products'][number] } | null>(null)
  const [featureFilter, setFeatureFilter] = React.useState<FeatureFilter>('all')
  const [featureContentTab, setFeatureContentTab] = React.useState<'fields' | 'conflicts' | 'requirements'>('fields')
  const featureListRef = React.useRef<HTMLDivElement>(null)
  const requirementsRef = React.useRef<HTMLDivElement>(null)
  const progress = product ? featureProgress(product, liveProduct?.featureReviews, liveProduct?.fieldSearchReports) : undefined
  React.useEffect(() => {
    if (featureFilter === 'blocking' && progress?.blocking === 0) setFeatureFilter('all')
  }, [featureFilter, progress?.blocking])
  React.useEffect(() => setFeatureFilter('all'), [product?.id, liveProduct?.artifacts.context])
  const [investigationGap, setInvestigationGap] = React.useState<string | null>(null)
  const [investigationFeature, setInvestigationFeature] = React.useState<string | null>(null)
  const sourceCoverageRef = React.useRef<HTMLElement>(null)
  const navigation = React.useRef(createLatestNavigation())
  React.useEffect(() => () => navigation.current.cancel(), [])
  React.useEffect(() => { setInspected('') }, [snapshot?.case.id, tab])
  React.useEffect(() => { setManualFeature(null); setInvestigationFeature(null); setAnalysisOpen(false) }, [snapshot?.case.id, product?.id])
  React.useEffect(() => {
    if (dialog !== 'case' || customerOptions !== null) return
    let cancelled = false
    void remoteBridge.requestData({ parameters: { table: 'customer_options' } }).then((response) => {
      if (cancelled) return
      const options = objectArray(objectValue(response['item'])?.['customerProjectCodes']).map((option): CreateCaseSelectionOption => ({
        value: stringValue(option['value']),
        label: stringValue(option['label']) || stringValue(option['value']),
        description: `${Number(option['caseCount'] ?? 0)} 个相关 Case${option['hasKnowledgeFolder'] === true ? ' · 知识库已治理' : ''}`
      })).filter((option) => option.value)
      setCustomerOptions(options)
    }).catch(() => { if (!cancelled) setCustomerOptions([]) })
    return () => { cancelled = true }
  }, [dialog, customerOptions])
  const running = (data.response.executions ?? []).filter((item) => item.nodeKey !== 'feature-model-draft' && ['queued', 'running', 'unknown'].includes(item.status))
  const active = runtime?.productIntake?.status === 'running' || running.some((item) => !item.productLineId || item.productLineId === product?.id)
  const intakeRecovery = runtime?.productIntake?.status === 'paused' && runtime.productIntake.reason === 'product_intake_recovery_failed'
  const navigate = async (caseId: string, productLineId?: string, targetTab: DocumentBomTab = 'sources') => {
    const next = { selectionId: caseId, parameters: { ...pipelineReturnParameters(caseId), ...(productLineId ? { productLineId } : {}), tab: targetTab } }
    setError('')
    if (!shouldOpenStudioHost(snapshot?.case.id, caseId)) {
      await reload(next)
      return
    }
    try {
      await navigation.current.run(async (isCurrent) => {
        if (projectSelection && (projectSelection.case?.id !== caseId || !projectSelection.projectId || projectSelection.status !== 'ready')) {
          setBusy(true)
          await openCaseProject(caseId, documentStudioViewKey(blueprint.kind), next.parameters, isCurrent)
          return
        }
        const response = await remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'workbench.view', viewKey: documentStudioViewKey(blueprint.kind), ...next })
        if (!isCurrent()) return
        checkResponse(response)
        await reload(next)
      })
    } catch (reason) { setError(reason instanceof Error ? reason.message : i18n.t('error')) } finally { setBusy(false) }
  }
  const [submitted, setSubmitted] = React.useState<{ caseId: string; id: string; expires: number } | null>(null)
  const statusInFlight = React.useRef(false)
  React.useEffect(() => { setPollingError('') }, [snapshot?.case.id])
  React.useEffect(() => {
    if (isReadOnly || !snapshot || !runtime || (submitted?.caseId !== snapshot.case.id && !studioWorkInProgress({ evolution: evolutionProgress(runtime.evolution), productIntake: runtime.productIntake, sources: runtime.sources, executions: data.response.executions ?? [] }))) return
    let cancelled = false
    const tick = async () => {
      if (cancelled || statusInFlight.current) return
      statusInFlight.current = true
      try {
        const response = await remoteBridge.requestData({ selectionId: snapshot.case.id, parameters: { table: 'studio_status', ...(['features', 'history'].includes(tab) && product ? { productLineId: product.id } : {}) } })
        if (cancelled) return
        checkResponse(response)
        const status = studioStatusResponseSchema.parse(response)
        setPollingError('')
        if (submitted?.caseId === snapshot.case.id &&
            (status.executions.some(row => row.operationId === submitted.id) || Date.now() >= submitted.expires)) setSubmitted(null)
        const productCountChanged = data.response.readScope && status.products.length !== data.response.readScope.total
        status.products = status.products.filter(item => runtime.products.some(loaded => loaded.id === item.id))
        const loaded: Parameters<typeof studioStatusNeedsReload>[0] = { evolution: evolutionProgress(runtime.evolution), products: runtime.products.map((item) => ({ id: item.id, phase: item.phase, revision: item.revision })), sources: runtime.sources.map((item) => ({ id: item.id, status: item.status, processMessage: item.processMessage })), productIntake: runtime.productIntake, executions: data.response.executions ?? [] }
        if (productCountChanged || studioStatusNeedsReload(loaded, status)) {
          if (pinnedReview) { setNewVersion(true); onExecutions(status.executions) }
          else await reload(query)
        } else onExecutions(status.executions)
      } catch (reason) {
        if (!cancelled) setPollingError(reason instanceof Error ? reason.message.slice(0, 500) : '状态请求失败')
      }
      finally { statusInFlight.current = false }
    }
    const timer = window.setInterval(() => { void tick() }, 4000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [isReadOnly, snapshot?.case.id, runtime?.productIntake?.status, runtime?.sources, runtime?.evolution, running.length, query, reload, onExecutions, submitted])
  React.useEffect(() => {
    if (isReadOnly || !snapshot || (parameters.productLineId && !product)) return
    void remoteBridge.invokeClientCommand('assistant.context.set', { key: 'bomLifecycleDocument', context: { mode: 'live', caseId: snapshot.case.id, productLineId: product?.id ?? null, revision: product?.revision ?? snapshot.case.revision, viewKey: documentStudioViewKey(blueprint.kind), tab } }).catch(() => undefined)
    return () => { void remoteBridge.invokeClientCommand('assistant.context.set', { key: 'bomLifecycleDocument', clear: true }).catch(() => undefined) }
  }, [isReadOnly, snapshot?.case.id, product?.id, product?.revision, tab])
  const currentView = React.useRef<{ data: LiveStudioData; query: JsonObject }>()
  React.useLayoutEffect(() => {
    currentView.current = { data, query }
    return () => { currentView.current = undefined }
  }, [data, query])
  const action = async (key: string, extra: JsonObject = {}, caseAction = false) => {
    if (!snapshot) return false
    if (newVersion && pinnedReview && !['cancel_feature_batch', 'cancel_product_intake'].includes(key)) { setError('已有新版本，请先更新当前页面再提交审核。'); return false }
    setBusy(true); setError(''); setErrorFeatures([])
    try {
      const roundId = ['run_document_node', 'adopt_feature_model_and_analyze'].includes(key) ? pipelineReturnParameters(snapshot.case.id, query)['pipelineRoundId'] : undefined
      const response = await remoteBridge.executeAction(key, { ...(roundId ? { pipelineRoundId: roundId } : {}), caseId: snapshot.case.id, ...(!caseAction && product ? { productLineId: product.id } : {}), expectedRevision: caseAction ? snapshot.case.revision : product?.revision ?? snapshot.case.revision, operationId: crypto.randomUUID(), ...extra })
      checkResponse(response)
      const queued = z.object({ data: z.object({ operation: z.object({ id: z.string() }) }) }).safeParse(response)
      if (queued.success) {
        setSubmitted({ caseId: snapshot.case.id, id: queued.data.data.operation.id, expires: Date.now() + 60000 })
        remoteBridge.notify('info', '助手任务已提交流水线，可在当前轮次查看执行进度。')
      }
      // A late receipt must not navigate back to a product the operator left.
      const view = currentView.current
      if (key === 'dismiss_requirement_gap' && view?.query !== query) return true
      setDialog(null)
      const patched = key === 'dismiss_requirement_gap' && product && view
        ? applyDismissalPatch(view.data, response, product.id, extra)
        : (key === 'review_plan_difference' || key === 'accept_unknown_references') ? applyPlanPatch(data, response) : undefined
      if (patched && onData) onData(patched)
      else if (key === 'confirm_reuse' && product) await navigate(snapshot.case.id, product.id, 'history')
      else await reload(query)
      if (key === 'review_plan_difference') {
        const review = extra['review']
        const featureKey = review && typeof review === 'object' && !Array.isArray(review) ? review['featureKey'] : undefined
        const feedback = typeof featureKey === 'string' ? planReviewSaveFeedback(response, featureKey) : undefined
        if (feedback) remoteBridge.notify(feedback.level, i18n.t(feedback.message))
      }
      const followUp = z.object({ data: z.object({ followUp: z.object({ status: z.literal('needs_extraction'), error: z.string() }).optional() }).optional() }).passthrough().parse(response).data?.followUp
      if (followUp) setError(i18n.t('analysisAdoptDispatchFailed', { reason: followUp.error }))
      return true
    }
    catch (reason) { const failure = describeActionFailure(reason instanceof Error ? reason : new Error(i18n.t('error')), liveProduct, i18n); setError(failure.message); setErrorFeatures(failure.featureKeys); return false }
    finally { setBusy(false) }
  }
  const create = async (values: { caseNo: string; title: string; customerCode: string }) => {
    setBusy(true); setError(''); setErrorFeatures([])
    try {
      const input = { kind, ...values }
      const response = await remoteBridge.executeAction('create_case', { ...input, operationId: creationAttempt.id(input) }); checkResponse(response)
      const parsed = z.object({ data: z.object({ receipt: z.object({ caseId: z.string() }) }) }).parse(response)
      const caseId = parsed.data.receipt.caseId
      setDialog(null); setCaseNo(''); setCaseTitle(''); setCustomerCode(''); setCaseValidation(false); await navigate(caseId)
      creationAttempt.clear()
    } catch (reason) { setError(reason instanceof Error ? reason.message : '创建失败') } finally { setBusy(false) }
  }
  const upload = async (file: File, selection: SourceUploadSelection): Promise<boolean> => {
    if (!snapshot) return false
    setBusy(true); setError(''); setErrorFeatures([])
    try {
      checkResponse(await remoteBridge.executeAction('ensure_case_scope', { caseId: snapshot.case.id }))
      checkResponse(await remoteBridge.executeFileAction('upload_source', file, { caseId: snapshot.case.id, expectedRevision: snapshot.case.revision, operationId: crypto.randomUUID(), ...selection }))
      await reload(query)
      return true
    } catch (reason) { setError(reason instanceof Error ? reason.message : '上传失败'); return false } finally { setBusy(false) }
  }
  const exportResult = async (productOnly = false) => {
    if (!snapshot) return
    setBusy(true); setError(''); setErrorFeatures([])
    try {
      const result = await remoteBridge.executeAction('export_result', { caseId: snapshot.case.id, ...(productOnly && product ? { productLineId: product.id } : {}) }); checkResponse(result)
      const file = z.object({ data: z.object({ fileName: z.string(), content: z.string() }) }).parse(result).data
      const url = URL.createObjectURL(new Blob([file.content], { type: 'application/json;charset=utf-8' }))
      const link = document.createElement('a'); link.href = url; link.download = file.fileName; link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (reason) { setError(reason instanceof Error ? reason.message : '导出失败') } finally { setBusy(false) }
  }
  const caseOption = React.useCallback((item: z.infer<typeof documentCaseOptionSchema>) => {
    const definition = documentBomBlueprint(item.kind)
    return { ...item, flowTemplateKey: item.flowTemplateKey ?? definition.templateKey,
      flowTemplateVersion: item.flowTemplateVersion ?? definition.version,
      flowTemplateTitle: i18n.localize(item.flowTemplateTitle ?? definition.title) }
  }, [i18n])
  const loadCases = React.useCallback(async () => {
    const response = await remoteBridge.requestData({})
    return catalogSchema.parse(response['catalog']).map(caseOption)
  }, [caseOption])
  const cases = runtime?.cases.length ? runtime.cases : data.response.catalog ?? []
  const currentCase = snapshot?.case
  const requiredCaseField = (id: string, label: string, value: string, onChange: (next: string) => void, placeholder: string) => {
    const invalid = caseValidation && !value.trim()
    return <div className="grid min-w-0 max-w-full gap-2">
      <label htmlFor={id} className="flex gap-1 text-sm font-medium leading-none">{label}<span className="text-destructive" aria-hidden>*</span></label>
      <Input id={id} className="min-w-0 max-w-full" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} aria-invalid={invalid} />
      {invalid && <p className="text-xs text-destructive" role="alert">必填</p>}
    </div>
  }
  const customerInvalid = caseValidation && !customerCode.trim()
  const caseChooser = <div className={cn('flex w-full min-w-0 max-w-[470px] items-center gap-2', snapshot && runtime && 'grow basis-60')}>
    <CaseSelector
      key={currentCase?.id}
      loadCases={data.response.readScope && !isReadOnly ? loadCases : undefined}
      cases={currentCase && !cases.some(item => item.id === currentCase.id)
        ? [{ ...currentCase, title: i18n.localize(currentCase.title), flowTemplateKey: blueprint.templateKey, flowTemplateVersion: blueprint.version }, ...cases.map(caseOption)]
        : cases.map(caseOption)}
      templates={[documentCaseSelectorTemplate(kind, i18n.localize)]}
      selectedCaseId={snapshot?.case.id ?? ''}
      activeTemplate={{ key: blueprint.templateKey, version: blueprint.version, title: i18n.localize(blueprint.title) }}
      i18n={i18n} disabled={busy} className="h-8 flex-1 text-xs" onChange={id => void navigate(id)}
    />
    {isReadOnly && <Badge variant="outline" data-testid="studio-readonly-badge">{i18n.localize({ zh_Hans: '只读模式', en_US: 'Read-only' })}</Badge>}
    {!isReadOnly && effectivePermissions.includes('create_case') && <Button size="icon" variant="ghost" className="size-8 shrink-0" disabled={busy} title={i18n.t('newCase')} aria-label={i18n.t('newCase')} onClick={openCaseDialog}><Icon icon={FileAddIcon} className="size-4" /></Button>}
  </div>
  const projectNotice = <CaseProjectNotice selection={projectSelection} />
  const dialogView = <Dialog open={Boolean(dialog)} onOpenChange={(open) => { if (!open) setDialog(null) }}>
    <DialogContent className="flex min-w-0 max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
      <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12">
        <DialogTitle>{{ case: '新建文档 BOM Case', product: editExistingProduct ? '校正当前产品' : '添加产品明细', feature: '校正特征与证据', material: '登记正式物料', intent: '校正变更条款' }[dialog ?? 'case']}</DialogTitle>
      </DialogHeader>
      <div className="studio-dialog-body min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto">
        <div className="min-w-0 max-w-full space-y-4 px-4 pb-4 pt-1">
          {error && <p role="alert" className="text-sm text-destructive [overflow-wrap:anywhere]">{error}</p>}
          {dialog === 'case' ? <form className="grid min-w-0 max-w-full grid-cols-1 gap-4" onSubmit={(event) => {
            event.preventDefault()
            const no = caseNo.trim(); const title = caseTitle.trim(); const code = customerCode.trim()
            if (!no || !title || !code) { setCaseValidation(true); return }
            void create({ caseNo: no, title, customerCode: code })
          }}>
            {requiredCaseField('create-case-no', 'Case 编号', caseNo, setCaseNo, '例如 CASE-2026-001')}
            {requiredCaseField('create-case-title', 'Case 名称', caseTitle, setCaseTitle, '例如 高效电动机采购合同-BOM 流程测试')}
            <div className="grid min-w-0 max-w-full gap-2">
              <label htmlFor="create-case-customer-code" className="flex gap-1 text-sm font-medium leading-none">客户代码<span className="text-destructive" aria-hidden>*</span></label>
              <ComboboxSelect
                id="create-case-customer-code"
                value={customerCode}
                options={customerOptions ?? []}
                placeholder="选择或输入客户代码"
                searchPlaceholder="搜索客户代码"
                emptyLabel={customerOptions === null ? '正在加载客户代码…' : '没有匹配项，输入后可选择使用新客户代码'}
                disabled={busy}
                modal
                invalid={customerInvalid}
                triggerClassName="w-full font-normal"
                getCustomOption={(query) => { const candidate = resolveCustomSelectionCandidate(query, customerOptions ?? [], true); return candidate ? { value: candidate, label: `使用新客户代码「${candidate}」` } : undefined }}
                onChange={setCustomerCode}
              />
              {customerInvalid && <p className="text-xs text-destructive" role="alert">必填</p>}
            </div>
            <p className="text-sm text-muted-foreground">创建时将同时建立独立项目，并与此 Case 一对一关联。</p>
            <Button disabled={busy}>创建 Case 和项目</Button>
          </form> : runtime && <EditForm caseId={snapshot?.case.id ?? ''} i18n={i18n} kind={dialog ?? 'product'} runtime={runtime} product={dialog === 'product' && !editExistingProduct ? undefined : liveProduct} busy={busy} onSave={(key, values, caseAction) => void action(key, values, caseAction)} />}
        </div>
      </div>
    </DialogContent>
  </Dialog>
  if (!snapshot || !runtime) return <main className="flex h-dvh flex-col items-center justify-center gap-6 bg-background p-8 text-foreground"><Icon icon={FileAddIcon} className="size-12 text-muted-foreground" /><h1 className="text-2xl font-semibold">{i18n.localize(blueprint.title)}</h1><p className="text-muted-foreground">新建 Case，上传来源文件，按产品完成 BOM 匹配与变更。</p>{projectNotice}{caseChooser}{error && <p role="alert" className="text-destructive">{error}</p>}{dialogView}</main>
  if (parameters.productLineId && !product) return <main className="flex h-dvh flex-col items-center justify-center gap-4 bg-background p-8 text-foreground"><p role="alert">指定产品已不可用，请返回项目流水线刷新后重试。</p><Button variant="outline" onClick={() => void returnToProjectPipeline(snapshot.case.id).catch(() => setError(i18n.t('error')))}>返回项目流水线</Button>{error && <p role="alert">{error}</p>}</main>
  const coverage = runtime.productCoverage
  const reviewOnly = coverage && coverage.reviewRows > 0 && coverage.reviewRows === coverage.pendingRows
  const pendingSummary = coverage && !coverage.productCount && coverage.totalRows > 0 ? i18n.t('productRowsPending', { count: coverage.totalRows }) : null
  const permitted = (key: string) => !isReadOnly && runtime.permissions.includes(key)
  const inspect = (key: string) => { setInspected(key); setInspectionVersion((value) => value + 1); if (window.matchMedia('(max-width: 47.99rem)').matches) setSurface('preview') }
  const additionalEvidence = Object.fromEntries(runtime.evolution.gaps.filter((gap) => gap.productLineId === product?.id).flatMap(gap => gap.input.evidence.flatMap((source, index) => { const evidence = { sourceId: source.sourceId, sourceRevision: source.sourceRevision, page: source.page ?? 1, ...(source.page ? { originalPage: source.page } : {}), excerpt: { en_US: source.quote, zh_Hans: source.quote }, anchor: { blockId: source.chunkId, quote: { en_US: source.quote, zh_Hans: source.quote } } }; return [[`gap:${gap.id}:${index}`, evidence], ...(index === 0 ? [[`gap:${gap.id}`, evidence]] : [])] })))
  for (const [index, observation] of (liveProduct?.observations ?? []).entries()) for (const [n, source] of observation.evidence.entries()) additionalEvidence[`conflict:${index}:${n}`] = { sourceId: source.sourceId, sourceRevision: source.sourceRevision, page: source.page ?? 1, ...(source.page ? { originalPage: source.page } : {}), excerpt: { en_US: source.quote, zh_Hans: source.quote }, anchor: { blockId: source.chunkId, quote: { en_US: source.quote, zh_Hans: source.quote } } }
  const requirementCoverage = runtime.coverage.find(c => c.productLineId === product?.id)
  const conflictFeatureKeys = liveProduct ? [...new Set(liveProduct.observations.map(o => o.featureKey))].filter(key => new Set(liveProduct.observations.filter(o => o.featureKey === key).map(o => JSON.stringify([o.value, o.unit ?? '']))).size > 1) : []
  const conflictExperienceCount = runtime.conflictExperiences.filter(r => r.productLineId === product?.id).length
  const conflictTabAvailable = conflictFeatureKeys.length > 0 || conflictExperienceCount > 0
  const activeFeatureTab = featureContentTab === 'conflicts' && !conflictTabAvailable ? 'fields' as const : featureContentTab
  const coverageBlockerCount = product?.blockers.filter(item => i18n.localize(item).startsWith('source_requirement_coverage_missing:')).length ?? 0
  const otherBlockerCount = (product?.blockers.length ?? 0) - coverageBlockerCount
  const blockerSummary = [coverageBlockerCount ? i18n.t('sourceCoveragePending', { count: coverageBlockerCount }) : '', otherBlockerCount ? i18n.t('otherChecksPending', { count: otherBlockerCount }) : ''].filter(Boolean).join(' · ')
  for (const report of liveProduct?.featureInvestigations ?? []) for (const source of [...report.result.requirements.flatMap(r => r.evidence), ...report.result.supportingEvidence, ...report.result.candidates.flatMap(c => [...c.valueEvidence, ...c.scopeEvidence])]) additionalEvidence[`investigation:${source.sourceId}:${source.chunkId}`] = { sourceId: source.sourceId, sourceRevision: source.sourceRevision, page: source.page ?? 1, ...(source.page ? { originalPage: source.page } : {}), excerpt: { en_US: source.quote, zh_Hans: source.quote }, anchor: { blockId: source.chunkId, quote: { en_US: source.quote, zh_Hans: source.quote } } }
  const editFeature = (key: string) => { if (liveProduct) { setError(''); setManualFeature({ key, product: liveProduct }) } }
  const featureStep = liveProduct && progress ? featureNextStep(liveProduct, progress, requirementCoverage) : 'bind'
  const scan = scanGuidance(data.response.executions ?? [], product?.id ?? '')
  const openChange = async (changeId: string) => { try { checkResponse(await remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'agent-evolution.change', changeId })) } catch (reason) { setError(reason instanceof Error ? reason.message : i18n.t('error')) } }
  const requirementTasks = requirementInbox(runtime.evolution, product?.id ?? '')
  const engineeringCount = requirementTasks.ready.length + requirementTasks.input.length
  const filterFeatures = (value: FeatureFilter) => { setFeatureFilter(value); featureListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const checkFeatures = () => liveProduct && action('finish_extraction', { uncoveredRequirements: [], sourceIds: [...new Set(liveProduct.input.sourceReferences.map(s => s.sourceId))] })
  const panelProps = product ? { onlyChanges, onOnlyChanges: setOnlyChanges, featureFilter, sourceStatuses, onComponentEdit: permitted('edit_component_change') ? (edit: import('../../document-bom/runtime/component-change-contracts').ComponentEdit) => action('edit_component_change', { edit }) : undefined, onEditClauses: permitted('put_change_intent') && !busy && !active && !['locked', 'reused'].includes(liveProduct?.phase ?? '') ? () => setDialog('intent') : undefined, planRuntime: liveProduct, onPlanReview: permitted('review_plan_difference') ? (review: import('../../document-bom/runtime/plan-review-contracts').PlanReviewDecision) => action('review_plan_difference', { review }) : undefined, planReviewDisabled: busy || active || !['matched', 'plan_draft', 'bom_draft'].includes(liveProduct?.phase ?? ''), planReviewError: error, onInvestigateFeature: liveProduct?.artifacts.context && permitted('review_feature') ? (key: string) => { setError(''); setInvestigationFeature(key) } : undefined, featureReviews: liveProduct?.featureReviews, fieldSearchReports: liveProduct?.fieldSearchReports, onEditFeature: permitted('review_feature') ? editFeature : undefined, editingDisabled: busy || active || !liveProduct?.artifacts.context || ['locked', 'reused'].includes(liveProduct?.phase ?? ''), additionalEvidence, snapshot, product, i18n, inspected, inspectionVersion, onInspect: inspect, onProduct: (id: string) => { inspect(`product:${id}`); if (id !== product?.id) void navigate(snapshot.case.id, id, tab) } } : undefined
  const run = (nodeKey: string, extra: JsonObject = {}) => void action('run_document_node', { nodeKey, ...extra }, nodeKey === 'document-products')
  const analyze = () => run('product-features', { workflowKey: PRODUCT_ANALYSIS_WORKFLOW_KEY })
  const analysisExecutions = (data.response.executions ?? []).filter(item => item.productLineId === product?.id && item.nodeKey === 'product-features')
  const resolvedAttempts = new Set(analysisExecutions.filter(item => resolvedFeatureAttempt(item, liveProduct)).map(item => item.id))
  const backgroundCount = activeRequirementGaps(runtime.evolution, product?.id ?? '').filter(gap => ['queued', 'running'].includes(gap.taskStatus ?? '') || runtime.evolution.requests.some(request => request.id === gap.requestId && ['pending', 'preparing', 'testing'].includes(request.status))).length
  const isTerminal = liveProduct && ['locked', 'reused'].includes(liveProduct.phase)
  const resetAlert = <AlertDialog open={resetConfirm} onOpenChange={setResetConfirm}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>重试待处理行？</AlertDialogTitle>
        <AlertDialogDescription>只将尚未解决的人工待处理行交回识别队列。其他产品、已有结果和历史版本保留。</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>取消</AlertDialogCancel>
        <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" disabled={busy} onClick={(event) => { event.preventDefault(); void action('reset_products', {}, true).then(() => setResetConfirm(false)) }}>重试待处理行</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
  const primary: React.ReactNode[] = []
  if (tab === 'products' && !runtime.productsConfirmed && permitted('confirm_products')) primary.push(<Button key="confirm" disabled={!coverage?.canConfirm || busy || active} onClick={() => void action('confirm_products', {}, true)}><Icon icon={Tick02Icon} className="size-4" />确认产品清单</Button>)
  const scanPending = Boolean(requirementCoverage && (requirementCoverage.missingChunkIds.length > 0 || requirementCoverage.reviewed < requirementCoverage.total || requirementCoverage.unavailableSourceIds.length > 0))
  const goFeatureStep = () => {
    if (featureStep === 'resolve') { setFeatureContentTab('fields'); filterFeatures('blocking') }
    else if (featureStep === 'check') void checkFeatures()
    else if (featureStep === 'confirm') void action('confirm_features').then(ok => { if (ok) void navigate(snapshot.case.id, product!.id, 'matching') })
    else if (featureStep === 'matching') void navigate(snapshot.case.id, product!.id, 'matching')
    else if (featureStep === 'sources') void navigate(snapshot.case.id, product!.id, 'sources')
  }
  const continueAnalysis = featureTaskForStep(featureStep)
  const featureCta = tab === 'features' && liveProduct?.artifacts.context ? <Button data-testid="feature-extract-all"
    disabled={busy || !runtime.productsConfirmed || (!active && ((continueAnalysis && (!permitted('put_feature') || liveProduct.phase !== 'features_draft')) || (featureStep === 'confirm' && !permitted('confirm_features')) || (featureStep === 'check' && !permitted('finish_extraction'))))}
    onClick={() => active ? setAnalysisOpen(true) : continueAnalysis ? run('product-features', { workflowKey: continueAnalysis }) : goFeatureStep()}
  >{i18n.t(active ? 'analysisProgress' : featureStepLabels[featureStep])}</Button> : null

  const reuse = referenceReuse(product, liveProduct)
  if (['changes', 'bom'].includes(tab) && product && liveProduct?.artifacts.plan && ['plan_draft', 'bom_draft'].includes(liveProduct.phase) && !product.blockers.length && product.operations.length && permitted('approve_change_plan')) {
    primary.push(<Button key="approve-plan" data-testid="approve-change-plan" disabled={busy || active} onClick={() => void action('approve_change_plan', { planId: liveProduct.artifacts.plan })}>{i18n.t('approve')}</Button>)
  }
  const unknownCount = product?.blockers.filter((item) => (item.en_US || item.zh_Hans || '').startsWith('reference_feature_unknown:')).length ?? 0
  if (tab === 'changes' && liveProduct && ['matched', 'plan_draft', 'change_approved'].includes(liveProduct.phase) && permitted('generate_bom_draft')) primary.push(<StudioActionTooltip key="draft" label={i18n.t('generateBomDraft')} description={i18n.t('generateBomDraftHelp')} disabled={busy || active}><Button data-testid="generate-bom-draft" variant={primary.length ? 'outline' : 'default'} disabled={busy || active} onClick={() => { void action('generate_bom_draft').then(ok => { if (ok) void navigate(snapshot.case.id, product!.id, 'bom') }) }}>{i18n.t('generateBomDraft')}</Button></StudioActionTooltip>)
  if (tab === 'changes' && liveProduct?.artifacts.bom) primary.push(<Button key="open-bom" disabled={busy || active} onClick={() => void navigate(snapshot.case.id, product!.id, 'bom')}>{i18n.t('openBomDraft')}</Button>)
  if (tab === 'bom' && liveProduct?.phase === 'change_approved' && permitted('generate_bom_draft')) primary.push(<Button key="bom" disabled={busy || active} onClick={() => void action('generate_bom_draft')}>{i18n.t('generateBomDraft')}</Button>)
  if (tab === 'bom' && product?.technicalBomId && liveProduct && !isTerminal) primary.push(<Button key="open-validation" variant="outline" disabled={busy || active} onClick={() => void navigate(snapshot.case.id, product.id, 'validation')}>{i18n.t('bomDraftValidate')}</Button>)
  if (tab === 'validation' && liveProduct?.artifacts.bom && !isTerminal && permitted('validate_bom')) primary.push(<Button key="validate" variant="outline" disabled={busy || active} onClick={() => void action('validate_bom')}>校验当前 BOM</Button>)
  if (reuse && !isReadOnly && permitted('confirm_reuse') && (['changes', 'bom'].includes(tab) || (tab === 'validation' && liveProduct?.phase === 'validated'))) {
    primary.push(<Button key="confirm-reuse" data-testid="confirm-bom-reuse" disabled={busy || active} onClick={() => void action('confirm_reuse', reuse)}>{i18n.t('reuse')}</Button>)
  }
  if (tab === 'validation' && liveProduct?.phase === 'validated' && !reuse && !isReadOnly && permitted('lock_bom')) primary.push(<Button key="lock" disabled={busy || active} onClick={() => void action('lock_bom', { bomArtifactId: liveProduct.artifacts.bom!, validationId: liveProduct.artifacts.validation! })}>确认锁定技术 BOM</Button>)
  const unknownDialog = <Dialog open={unknownOpen} onOpenChange={setUnknownOpen}><DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"><DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>保留未登记的参考原值</DialogTitle></DialogHeader><div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><div className="min-w-0 max-w-full space-y-3 px-4 pb-4 pt-1"><p className="text-sm leading-6 text-muted-foreground">把当前 {unknownCount} 项没有参考原值的特征记为未知，并按订单目标要求保留。只重新评估一次。</p><Textarea aria-label="判断依据" value={unknownReason} onChange={(event) => setUnknownReason(event.target.value)} placeholder="说明这些参考原值未在参考 BOM 中登记" /><div className="flex justify-end"><Button disabled={busy || !unknownReason.trim()} onClick={() => { void action('accept_unknown_references', { reason: unknownReason.trim() }).then((ok) => { if (ok) setUnknownOpen(false) }) }}>保存并重新评估</Button></div></div></div></DialogContent></Dialog>
  return <><StudioShell fullWidth={tab === 'matching'} changeReview={tab === 'changes'} snapshot={snapshot} i18n={i18n} surface={surface} onSurfaceChange={setSurface} onRefresh={() => void reload(query)} onBack={publicWorkbenchOnly ? undefined : () => { void returnToProjectPipeline(snapshot.case.id).catch(() => setError(i18n.t('error'))) }} flowButton={publicWorkbenchOnly ? <><span>{projectSelection?.projectName}</span><Badge variant="outline">只读模式</Badge></> : caseChooser}
    actions={isReadOnly ? null : tab === 'features' && liveProduct && !isTerminal ? <FeatureHeaderActions caseId={snapshot.case.id} product={liveProduct} runtime={runtime} busy={isReadOnly || busy || active} i18n={i18n} cta={featureCta} onBind={id => void action('bind_context', { superBomVersionId: id })} onReset={() => void action('reopen_product', { resetFeatures: true })} onCheck={() => void checkFeatures()} /> : undefined}
    selection={panelProps ? data.response.readScope ? <PagedProductSelector caseId={snapshot.case.id} product={product!} progress={snapshot.case.progress} i18n={i18n} onProduct={id => void navigate(snapshot.case.id, id, tab)} /> : <ProductLineSelector {...panelProps} /> : <span className="text-sm text-muted-foreground">{pendingSummary ?? '尚未识别产品 · 上传文件后开始识别'}</span>}
    editor={<><Tabs value={tab} onValueChange={(value) => void navigate(snapshot.case.id, product?.id, value as DocumentBomTab)}><div className="overflow-auto pb-2"><TabsList className="w-max">{Object.entries(stageLabels).map(([key, label]) => <StageTabTrigger key={key} value={key} selected={key === tab} onReselect={() => { if (navigation.current.pending) void navigate(snapshot.case.id, product?.id, key as DocumentBomTab) }}>{label}</StageTabTrigger>)}</TabsList></div></Tabs><div className="min-h-0 flex-1 space-y-4 overflow-auto pb-4">
      {newVersion && pinnedReview && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"><span>已有新版本。当前仍显示你正在查看的版本。</span><Button size="sm" onClick={() => void reload(query)}>更新到最新版本</Button></div>}
      {tab === 'features' && runtime.productsConfirmed && permitted('put_feature') && <FeatureBatchControl key={snapshot.case.id} caseId={snapshot.case.id} revision={snapshot.case.revision} pipelineRoundId={pipelineReturnParameters(snapshot.case.id, query)['pipelineRoundId']} onUpdated={() => void reload(query)} />}
      {pollingError && <div role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive [overflow-wrap:anywhere]"><p>{i18n.t('guidancePollingError')}</p><p className="mt-1 whitespace-pre-wrap text-xs">{pollingError}</p></div>}
      {error && <div role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive"><p>{error}</p>{errorFeatures.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{errorFeatures.map(key => <Button key={key} variant="outline" size="sm" disabled={busy || active || !permitted('review_feature')} onClick={() => editFeature(key)}>{i18n.t('progressHandleFeature', { name: liveProduct?.featureContract.find(f => f.key === key)?.name ?? key })}</Button>)}</div>}</div>}
      {tab === 'changes' && unknownCount > 0 && permitted('accept_unknown_references') && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/[0.04] p-3"><span className="min-w-0 text-sm text-amber-800 dark:text-amber-300">{unknownCount} 项参考原值未登记。可以一次保留为未知，订单上的目标要求继续留在草稿里。</span><Button size="sm" disabled={busy || active} onClick={() => { setUnknownReason(''); setUnknownOpen(true) }}>全部保留为未知</Button></div>}
      {tab === 'sources' && <SourceUploadPanel key={snapshot.case.id} caseId={snapshot.case.id} sourceTypes={documentUploadSourceTypes(blueprint.kind)} sources={runtime.sources} products={runtime.products} taskRunning={runtime.productIntake?.status === 'running' || running.length > 0} busy={isReadOnly || busy || active} disabled={runtime.productsConfirmed || !permitted('upload_source')} i18n={i18n} onUpload={upload} onInspect={inspect} onRetry={permitted('retry_source') ? sourceId => action('retry_source', { sourceId }, true) : undefined} onDelete={permitted('delete_source') ? sourceId => action('delete_source', { sourceId }, true) : undefined} sourceActionError={error} frozen={runtime.productsConfirmed} onContinue={() => void navigate(snapshot.case.id, product?.id, 'products')} checkResponse={checkResponse} />}
      {tab === 'products' && !runtime.productsConfirmed && permitted('upsert_product') && <div className="flex min-w-0 items-center gap-2 overflow-x-auto p-1">
        {runtime.productWorkflows.length > 0 && <Select value={activeWorkflowKey} onValueChange={setWorkflowKey}><SelectTrigger className="h-9 w-56 shrink-0 text-xs" aria-label="提取策略"><SelectValue placeholder="提取策略" /></SelectTrigger><SelectContent>{runtime.productWorkflows.map((entry) => <SelectItem key={entry.key} value={entry.key}>{entry.label}{entry.recommended ? '（推荐）' : ''}</SelectItem>)}</SelectContent></Select>}
        <Button className="shrink-0" disabled={busy || (!intakeRecovery && (active || Boolean(reviewOnly))) || !sourceUploadReadiness(runtime.sources).canContinue} onClick={() => run('document-products', activeWorkflowKey ? { workflowKey: activeWorkflowKey } : {})}><Icon icon={PlayIcon} className="size-4" />{runtime.productIntake && runtime.productIntake.status !== 'ready_for_review' ? i18n.t('productIntakeContinue') : '识别全部产品行'}</Button>
        <Button className="shrink-0" variant="outline" disabled={busy || active} onClick={() => { setEditExistingProduct(false); setDialog('product') }}>手动补充产品</Button>
        {liveProduct && <Button className="shrink-0" variant="outline" disabled={busy || active} onClick={() => { setEditExistingProduct(true); setDialog('product') }}>校正当前产品</Button>}
        {(runtime.productCoverage?.reviewRows ?? 0) > 0 && permitted('reset_products') && <Button className="ml-auto shrink-0" variant="destructive" disabled={busy || active} onClick={() => setResetConfirm(true)}><Icon icon={RotateCcwIcon} className="size-4" />重试待处理行</Button>}
      </div>}
      {tab === 'products' && coverage?.totals && coverage.productCount > 0 && <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums" data-testid="saved-product-totals">
        <span>{i18n.t('productCountSummary', { rows: coverage.productCount, models: coverage.totals.modelCount })}</span>
        {coverage.totals.quantities.length > 0 && <strong className="font-medium">{i18n.t('productOrderTotals', { amounts: coverage.totals.quantities.map(item => item.quantity + ' ' + item.unit).join(' / ') })}</strong>}
        {coverage.totals.unquantified > 0 && <span className="text-amber-700">{i18n.t('productMissingQuantity', { count: coverage.totals.unquantified })}</span>}
      </div>}
      {tab === 'products' && !runtime.productsConfirmed && !isReadOnly && <>
        {runtime.productIntake?.status === 'running' && <div className="flex items-center gap-3"><span className="text-sm text-muted-foreground">{i18n.t('productIntakeRunning')}</span><Button variant="outline" disabled={busy} onClick={() => void action('cancel_product_intake', {}, true)}>{i18n.t('productIntakeStop')}</Button></div>}
        {runtime.productIntake && ['paused', 'cancelled'].includes(runtime.productIntake.status) && <p className="text-sm text-muted-foreground">{intakeRecovery ? '执行回执尚未确认，任务已暂停。继续时先核对原请求，保留已完成结果。' : i18n.t('productIntakePaused')}</p>}
        <ProductCoveragePanel canRetry={!busy && !active && !intakeRecovery && permitted('reset_products') && permitted('upsert_product')} onCorrect={async (rowId, expectedRowRevision, product) => action('correct_product_row', { rowId, expectedRowRevision, product }, true)} correctingDisabled={busy} key={snapshot.case.id} caseId={snapshot.case.id} coverage={coverage} i18n={i18n} disabled={busy || active || !permitted('review_product_scope')} onSave={review => action('review_product_scope', { review }, true)} />
      </>}
      {tab === 'features' && liveProduct && <section className="space-y-1 border-b pb-3 text-sm"><strong>{i18n.t('analysisMainline')}</strong><p>{i18n.t('analysisScope', { name: liveProduct.input.name })}</p><p className="text-xs text-muted-foreground">{i18n.t(backgroundCount ? 'analysisBackground' : 'analysisIndependent', { count: backgroundCount })}</p></section>}
      {tab === 'features' && liveProduct && progress && <FeatureProgressOverview progress={progress} step={featureStep} filter={featureFilter} onFilter={filterFeatures} i18n={i18n} engineeringCount={engineeringCount} onRequirements={() => setFeatureContentTab('requirements')} scan={requirementCoverage ? <section ref={sourceCoverageRef} className="flex min-w-0 flex-1 flex-col gap-2 lg:border-l lg:px-4"><RequirementDiscoveryProgress coverage={requirementCoverage} i18n={i18n} /></section> : undefined} />}
      {tab === 'features' && product && liveProduct && <Tabs value={activeFeatureTab} onValueChange={value => setFeatureContentTab(value as 'fields' | 'conflicts' | 'requirements')} className="flex min-h-0 flex-1 flex-col gap-2">
        <TabsList className="w-max">
          <TabsTrigger value="fields" data-testid="feature-tab-fields">{i18n.t('featureTabFields')}</TabsTrigger>
          {conflictTabAvailable && <TabsTrigger value="conflicts" data-testid="feature-tab-conflicts">{i18n.t('featureTabConflicts')}{conflictFeatureKeys.length > 0 && <Badge variant="outline" className="ml-1.5 px-1.5 font-normal tabular-nums">{conflictFeatureKeys.length}</Badge>}</TabsTrigger>}
          <TabsTrigger value="requirements" data-testid="feature-tab-requirements">{i18n.t('featureTabRequirements')}{engineeringCount > 0 && <Badge variant="outline" className="ml-1.5 px-1.5 font-normal tabular-nums">{engineeringCount}</Badge>}</TabsTrigger>
        </TabsList>
        <TabsContent value="fields" className="min-h-0 flex-1">
          <div ref={featureListRef} className="min-w-0 space-y-2">
            {featureFilter !== 'all' && <Button variant="ghost" size="sm" onClick={() => setFeatureFilter('all')}>{i18n.t('progressAll')}</Button>}
            <FeatureReviewPanel {...panelProps!} />
          </div>
        </TabsContent>
        {conflictTabAvailable && <TabsContent value="conflicts" className="min-h-0 flex-1"><ConflictReviewPanel error={error} key={liveProduct.id} runtime={runtime} product={liveProduct} i18n={i18n} onEditFeature={permitted('review_feature') ? editFeature : undefined} busy={busy || active || Boolean(isTerminal)} history={false} onInspect={inspect} onAction={(key, values) => void action(key, values)} /></TabsContent>}
        <TabsContent value="requirements" className="min-h-0 flex-1"><div ref={requirementsRef} className="min-w-0 space-y-3">
          {scanPending && liveProduct && <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/[0.04] p-3" data-testid="requirement-scan-banner">
            <span className="min-w-0 flex-1 text-xs leading-5 text-amber-700 dark:text-amber-400">{i18n.t('requirementScanBanner', { reviewed: requirementCoverage!.reviewed, total: requirementCoverage!.total })}<span className="mt-1 block">{i18n.t(scan.hint)}</span></span>
            <Button size="sm" className="shrink-0" variant="outline" disabled={busy || !permitted('put_feature') || liveProduct.phase !== 'features_draft'} onClick={() => active ? setAnalysisOpen(true) : featureStep === 'sources' ? goFeatureStep() : run('product-features', { workflowKey: SOURCE_SCAN_WORKFLOW_KEY })}><Icon icon={ScanSearchIcon} className="size-4" />{i18n.t(active ? 'analysisProgress' : featureStep === 'sources' ? 'progressSources' : 'progressScan')}</Button>
          </div>}
          <FeatureEvolutionPanel onAnalysisProgress={() => setAnalysisOpen(true)} analysisActive={active} onReextract={analyze} canReview={runtime.canReviewEvolution} onOpenChange={openChange} onEngineering={() => { void navigate(snapshot.case.id, product.id, 'changes') }} features={liveProduct?.modelChangeFeatures} onOpenTarget={async targetId => { try { await remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'agent-evolution.target', targetId }) } catch (reason) { setError(reason instanceof Error ? reason.message : i18n.t('error')) } }} productPhase={liveProduct?.phase} actionError={error} sourceNames={Object.fromEntries(runtime.sources.map(source => [source.id, source.name]))} key={`${snapshot.case.id}:${product.id}:features`} featureNames={Object.fromEntries((liveProduct?.featureContract ?? []).map(f => [f.key, f.name]))} evolution={runtime.evolution} executions={data.response.executions ?? []} i18n={i18n} productLineId={product.id} busy={busy} permissions={runtime.permissions} history={false} onInvestigateGap={setInvestigationGap} onInspect={inspect} onAction={(key, values) => action(key, values)} />
        </div></TabsContent>
      </Tabs>}
      {tab === 'changes' && liveProduct && ['matched', 'plan_draft'].includes(liveProduct.phase) && permitted('compile_plan') && <StudioActionTooltip label={i18n.t('planAnalyze')} description={i18n.t('planAnalyzeHelp')} disabled={busy || active}><Button variant="outline" disabled={busy || active} onClick={() => run('product-change-review')}><Icon icon={PlayIcon} className="size-4" />{i18n.t('planAnalyze')}</Button></StudioActionTooltip>}
      {tab === 'changes' && liveProduct && !isTerminal && permitted('put_change_intent') && <StudioActionTooltip label={i18n.t('planEditClauses')} description={i18n.t('planEditClausesHelp')} disabled={busy || active || !liveProduct.artifacts.context}><Button variant="outline" disabled={busy || active || !liveProduct.artifacts.context} onClick={() => setDialog('intent')}>{i18n.t('planEditClauses')}</Button></StudioActionTooltip>}
      {tab === 'materials'  && liveProduct?.materialRequests.some((item) => item.status !== 'coded') && permitted('resolve_material') && <Button variant="outline" disabled={busy || active} onClick={() => setDialog('material')}>登记正式物料／编码回执</Button>}
      {['bom', 'validation'].includes(tab) && product?.technicalBomId && liveProduct && !isTerminal && <BomDraftNotice tab={tab} product={product} runtime={liveProduct} i18n={i18n} busy={isReadOnly || busy || active} onNavigate={target => void navigate(snapshot.case.id, product.id, target)} />}
      {tab === 'matching' && liveProduct && <ReferenceMatchStatus key={`${snapshot.case.id}:${liveProduct.id}:${liveProduct.artifacts.features ?? ''}`} caseId={snapshot.case.id} productLineId={liveProduct.id} featuresId={liveProduct.artifacts.features} candidateArtifactId={liveProduct.artifacts.matchSearch} revision={liveProduct.revision} onRefresh={() => void reload(query)} />}
      {panelProps ? tab === 'matching' ? <MatchingWorkspace returnViewKey={blueprint.viewKey} key={product!.id} product={product!} i18n={i18n} candidateId={matchingCandidateId} onCandidateChange={setMatchingCandidateId} /> : tab === 'features' ? null : <StudioStagePanel {...panelProps} tab={tab} /> : tab !== 'sources' && !(tab === 'products' && pendingSummary) && <p className="p-8 text-center text-muted-foreground">先上传并识别来源资料中的产品行。</p>}

      {tab === 'products' && data.response.readScope && <div className="flex items-center gap-3"><Button variant="outline" disabled={data.response.readScope.page <= 1} onClick={() => void reload({ ...query, page: data.response.readScope!.page - 1, parameters: { tab: 'products' } })}>上一页</Button><span className="text-sm text-muted-foreground">第 {data.response.readScope.page} 页 · 共 {data.response.readScope.total} 个产品</span><Button variant="outline" disabled={data.response.readScope.page * data.response.readScope.pageSize >= data.response.readScope.total} onClick={() => void reload({ ...query, page: data.response.readScope!.page + 1, parameters: { tab: 'products' } })}>下一页</Button></div>}
      {tab === 'history' && data.response.readScope?.history && <div className="flex items-center gap-3"><Button variant="outline" disabled={data.response.readScope.history.page <= 1} onClick={() => void reload({ ...query, page: data.response.readScope!.history!.page - 1 })}>上一页记录</Button><span className="text-sm text-muted-foreground">第 {data.response.readScope.history.page} 页 · 共 {data.response.readScope.history.total} 条记录（每页 50 条）</span><Button variant="outline" disabled={data.response.readScope.history.page * 50 >= data.response.readScope.history.total} onClick={() => void reload({ ...query, page: data.response.readScope!.history!.page + 1 })}>下一页记录</Button></div>}
      {tab === 'history' && liveProduct && <ManualFeatureHistory product={liveProduct} i18n={i18n} />}
      {tab === 'history' && liveProduct && <ConflictReviewPanel error={error} key={liveProduct.id} runtime={runtime} product={liveProduct} i18n={i18n} onEditFeature={permitted('review_feature') ? editFeature : undefined} busy={busy || active || Boolean(isTerminal)} history onInspect={inspect} onAction={(key, values) => void action(key, values)} />}
      {tab === 'history' && product && <FeatureEvolutionPanel onAnalysisProgress={() => setAnalysisOpen(true)} analysisActive={active} onReextract={analyze} canReview={runtime.canReviewEvolution} onOpenChange={openChange} onEngineering={() => { void navigate(snapshot.case.id, product.id, 'changes') }} features={liveProduct?.modelChangeFeatures} onOpenTarget={async targetId => { try { await remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'agent-evolution.target', targetId }) } catch (reason) { setError(reason instanceof Error ? reason.message : i18n.t('error')) } }} productPhase={liveProduct?.phase} actionError={error} sourceNames={Object.fromEntries(runtime.sources.map(source => [source.id, source.name]))} key={`${snapshot.case.id}:${product.id}:history`} featureNames={Object.fromEntries((liveProduct?.featureContract ?? []).map(f => [f.key, f.name]))} evolution={runtime.evolution} executions={data.response.executions ?? []} i18n={i18n} productLineId={product.id} busy={busy} permissions={runtime.permissions} history onInvestigateGap={setInvestigationGap} onInspect={inspect} onAction={(key, values) => action(key, values)} />}
    </div></>}
    preview={panelProps ? <EvidencePreviewPane {...panelProps} tab={tab} /> : <SourceDocumentPreview sources={snapshot.sources} caseId={snapshot.case.id} sourceId={inspected || undefined} request={inspectionVersion} preview={false} i18n={i18n} sourceStatuses={sourceStatuses} />}
    footer={isReadOnly ? null : tab === 'matching' && product && liveProduct ? <MatchingFooter product={product} runtime={liveProduct} candidateId={matchingCandidateId} busy={isReadOnly || busy || active} permissions={runtime.permissions} i18n={i18n} onMatch={() => void action('match_pbom')} onAdopt={(searchId,rootId) => { void action('adopt_reference',{searchId,rootId}).then(ok => { if (ok) void navigate(snapshot.case.id,product.id,'changes') }) }} onReview={() => void navigate(snapshot.case.id,product.id,'changes')} /> : <><div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-xs"><DocumentCaseStatus snapshot={snapshot} i18n={i18n} showProgress /><ExecutionHistory key={`${snapshot.case.id}:${product?.id ?? ''}:${tab}`} resolvedAttempts={resolvedAttempts} entries={selectStudioExecutions(data.response.executions ?? [], blueprint, tab, product?.id)} i18n={i18n} />{product && ['features', 'history'].includes(tab) && <EvolutionExecutionHistory key={`${snapshot.case.id}:${product.id}:evolution`} evolution={runtime.evolution} productLineId={product.id} executions={data.response.executions ?? []} i18n={i18n} sourceNames={Object.fromEntries(runtime.sources.map(source => [source.id, source.name]))} featureNames={Object.fromEntries((liveProduct?.featureContract ?? []).map(feature => [feature.key, feature.name]))} onInspect={inspect} />}{active && <><Icon icon={Loading02Icon} className="size-4 animate-spin" /><span>Assistant 正在执行，结果会自动更新</span></>}{product?.blockers.length ? <span className="flex min-w-0 max-w-full items-center gap-2" data-testid="studio-blocker-summary"><span className="min-w-0 truncate text-amber-700 dark:text-amber-400" title={blockerSummary}>{blockerSummary}</span>{tab === 'features' && coverageBlockerCount > 0 && <Button variant="link" size="sm" className="h-6 shrink-0 px-0 text-xs" onClick={() => sourceCoverageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{i18n.t('openSourceCoverage')}</Button>}</span> : isTerminal && <span>{liveProduct?.phase === 'reused' ? '已确认复用参考 BOM' : '技术 BOM 已锁定'}</span>}</div><div className="flex gap-2">{busy && <Icon icon={Loading02Icon} className="size-4 animate-spin" />}{primary}{isTerminal && permitted('reopen_product') && <Button variant="outline" disabled={busy} onClick={() => { if (window.confirm('重新处理会使当前产品的下游结果失效，并保留已锁定的历史版本。继续？')) void action('reopen_product') }}>重新处理此产品</Button>}{!isReadOnly && isTerminal && <Button variant="outline" disabled={busy} onClick={() => void exportResult(true)}>下载当前产品 BOM</Button>}{!isReadOnly && runtime.completed && <Button disabled={busy} onClick={() => void exportResult()}>下载完整 BOM 结果</Button>}{product && tab !== product.nextTab && !isTerminal && <Button variant="ghost" onClick={() => void navigate(snapshot.case.id, product.id, product.nextTab)}>前往当前步骤</Button>}</div></>} />{analysisOpen && progress && <AnalysisProgressDialog resolvedAttempts={resolvedAttempts} executions={analysisExecutions} fields={progress} coverage={requirementCoverage} i18n={i18n} onClose={() => setAnalysisOpen(false)} />}{unknownDialog}{dialogView}{resetAlert}{investigationFeature && liveProduct && <FeatureInvestigationPanel key={`${liveProduct.id}:${investigationFeature}`} product={liveProduct} featureKey={investigationFeature} runtime={runtime} executions={data.response.executions ?? []} busy={isReadOnly || busy || active} i18n={i18n} error={error} onClose={() => setInvestigationFeature(null)} onStart={question => action('run_document_node', { nodeKey: 'product-feature-investigation', featureKey: investigationFeature, question })} onAdopt={input => action('review_feature', input)} onManual={() => { editFeature(investigationFeature); setInvestigationFeature(null) }} onInspect={source => { inspect(`investigation:${source.sourceId}:${source.chunkId}`); setSurface('preview'); setInvestigationFeature(null) }} />}{investigationGap && liveProduct && <FeatureInvestigationPanel key={`${liveProduct.id}:${investigationGap}`} product={liveProduct} gapId={investigationGap} runtime={runtime} executions={data.response.executions ?? []} busy={isReadOnly || busy || active} i18n={i18n} error={error} onClose={() => setInvestigationGap(null)} onStart={question => action('run_document_node', { nodeKey: 'product-feature-investigation', gapId: investigationGap, question })} onResolve={input => action('resolve_requirement_gap', input).then(ok => { if (ok) setInvestigationGap(null); return ok })} onAdopt={async () => false} onManual={() => {}} onInspect={source => { inspect(`investigation:${source.sourceId}:${source.chunkId}`); setSurface('preview'); setInvestigationGap(null) }} />}{manualFeature && liveProduct?.id === manualFeature.product.id && <ManualFeatureEditor key={`${manualFeature.product.id}:${manualFeature.key}`} product={manualFeature.product} featureKey={manualFeature.key} i18n={i18n} busy={isReadOnly || busy || active} error={error} onClose={() => setManualFeature(null)} onSave={input => action('review_feature', input)} />}</>
}
