import { PipelineReturnButton } from '../../shared/PipelineReturnButton'
import { pipelineReturnParameters, returnToProjectPipeline } from '../../shared/pipeline-return'
import { createLatestNavigation } from '../../document-bom-studio/latest-navigation'
import { assertNavigationSuccess, loadCaseProjectSelection, openCaseProject } from '../../shared/case-project-navigation'
import { createCaseAttempt } from '../../shared/case-creation-attempt'
import { CaseProjectNotice } from '../../shared/CaseProjectNotice'
import type { CaseProjectSelection } from '../../../domain/case-project'
import * as React from 'react'
import { Add01Icon, AlertCircleIcon, Loading02Icon, RefreshCwIcon, WorkflowIcon } from '@hugeicons/core-free-icons'
import { Icon, type IconSvgElement, Badge, Button, cn } from '@xpert-ai/plugin-shadcn-ui'
import '../../shared/workbench.css'
import { ASSISTANT_CONTEXT_SET_COMMAND } from '@xpert-ai/contracts'
import { configureDebug, debugLogger } from './debug'
import { objectArray, objectValue, publicWorkbenchOnly, remoteBridge, stringValue, type JsonObject } from './bridge'
import { buildBomLifecycleAssistantContext, clearBomLifecycleAssistantContext } from './assistant-context'
import { createI18n, normalizeLocale, type SupportedLocale } from './i18n'
import { buildFlowProjection, buildLaneAgentExecutions, type AgentExecutionSummary } from './model'
import { FlowOverview } from './flow/FlowOverview'
import type { FlowTemplateOption } from './flow/FlowCaseSelector'
import { LaneDetailDialog } from './flow/LaneDetailDialog'
import { CreateCaseDialog, type CreateCaseInput, type CreateCaseSelectionOption } from './flow/CreateCaseDialog'
import { MasterDataContextDialog } from './flow/MasterDataContextDialog'
import { NodeDetailDialog } from './step-shell/NodeDetailDialog'
import { isImplementedWorkspace, WorkspaceRouter, type ImplementedWorkspaceId } from './features/WorkspaceRouter'
import { actionData, actionSucceeded, uniqueKey, uuidKey } from './shared/data'
import { superBomVersionNavigation } from './navigation'
import { DocumentBomFlowPreview } from '../../document-bom-studio/BlueprintDialog'
import './app.css'

export function BomFlowApp({ workspaceOnly = false }: { workspaceOnly?: boolean }) {
  const [locale, setLocale] = React.useState<SupportedLocale>('zh-Hans')
  const [previewTemplate, setPreviewTemplate] = React.useState('')
  const [previewProduct, setPreviewProduct] = React.useState('')
  const [ready, setReady] = React.useState(false)
  const [developmentMode, setDevelopmentMode] = React.useState(false)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState(false)
  const [cases, setCases] = React.useState<JsonObject[]>([])
  const [flowTemplateData, setFlowTemplateData] = React.useState<JsonObject[]>([])
  const [availableActionKeys, setAvailableActionKeys] = React.useState<Set<string>>(new Set())
  const [availableFeatureKeys, setAvailableFeatureKeys] = React.useState<Set<string>>(new Set())
  const [readOnly, setReadOnly] = React.useState(publicWorkbenchOnly)
  const caseNavigation = React.useRef(createLatestNavigation())
  React.useEffect(() => () => caseNavigation.current.cancel(), [])
  const [projectSelection, setProjectSelection] = React.useState<CaseProjectSelection>()
  const [selectedCaseId, setSelectedCaseId] = React.useState('')
  const [flowData, setFlowData] = React.useState<JsonObject>()
  const [selectedNodeId, setSelectedNodeId] = React.useState('')
  const [selectedLaneKey, setSelectedLaneKey] = React.useState('')
  const [laneDialogKey, setLaneDialogKey] = React.useState('')
  const [activeWorkspaceId, setActiveWorkspaceId] = React.useState<ImplementedWorkspaceId>()
  const [activeWorkspaceNodeKey, setActiveWorkspaceNodeKey] = React.useState('')
  const [onlyBlockers, setOnlyBlockers] = React.useState(false)
  const [zoom, setZoom] = React.useState(1)
  const [createCaseOpen, setCreateCaseOpen] = React.useState(false)
  const [creationAttempt] = React.useState(createCaseAttempt)
  const [creatingCase, setCreatingCase] = React.useState(false)
  const [createCaseOptionsLoading, setCreateCaseOptionsLoading] = React.useState(false)
  const [createCaseOptions, setCreateCaseOptions] = React.useState<JsonObject>()
  const [masterDataOpen, setMasterDataOpen] = React.useState(false)
  const [bindingMasterData, setBindingMasterData] = React.useState(false)
  const [openingSuperBom, setOpeningSuperBom] = React.useState(false)
  const [runningNodeKey, setRunningNodeKey] = React.useState('')
  const caseReadSequence = React.useRef(0)
  const initialNodeRef = React.useRef('')
  const initialCaseRef = React.useRef('')
  const refreshRef = React.useRef<() => Promise<void>>(async () => undefined)
  const i18n = React.useMemo(() => createI18n(locale), [locale])
  const overview = objectValue(flowData?.['overview'])
  const flow = React.useMemo(() => buildFlowProjection(flowData, locale), [flowData, locale])
  const nodes = flow.nodes
  const laneExecutions = React.useMemo(() => buildLaneAgentExecutions(flowData), [flowData])
  const selectedNode = nodes.find((node) => node.id === selectedNodeId && node.canOpenDetails)
  const dialogLane = flow.lanes.find((lane) => lane.key === laneDialogKey)

  const loadCases = React.useCallback(async () => {
    const response = await remoteBridge.requestData({ page: 1, pageSize: 50, parameters: { table: 'cases' } })
    const meta = objectValue(response['meta'])
    const isMetaReadOnly = meta?.['readOnly'] === true
    setAvailableActionKeys(new Set(stringArray(meta?.['availableActionKeys'])))
    setAvailableFeatureKeys(new Set(stringArray(meta?.['availableFeatureKeys'])))
    setFlowTemplateData(objectArray(meta?.['flowTemplates']))
    const selection = await loadCaseProjectSelection()
    setProjectSelection(selection)
    const isReadOnly = publicWorkbenchOnly || isMetaReadOnly || selection.readOnly === true
    setReadOnly(isReadOnly)
    const items = objectArray(response['items'])
    if (selection.case && !items.some(item => item['id'] === selection.case?.id)) items.unshift(selection.case)
    setCases(items)
    const requested = selection.projectId ? selection.case?.id ?? '' : (isReadOnly ? stringValue(items[0]?.['id']) : initialCaseRef.current)
    initialCaseRef.current = ''
    if (!isReadOnly && !selection.projectId && requested) {
      await openCaseProject(requested, 'bom_lifecycle_flow')
      return ''
    }
    setSelectedCaseId(requested)
    if (!requested) setFlowData(undefined)
    return requested
  }, [])

  const loadCase = React.useCallback(async (caseId: string) => {
    if (!caseId) return
    const request = ++caseReadSequence.current
    const response = await remoteBridge.requestData({ parameters: { table: 'flow_case', caseId } })
    if (request !== caseReadSequence.current) return
    const meta = objectValue(response['meta'])
    if (meta?.['readOnly'] === true) setReadOnly(true)
    setAvailableActionKeys(new Set(stringArray(meta?.['availableActionKeys'])))
    setAvailableFeatureKeys(new Set(stringArray(meta?.['availableFeatureKeys'])))
    setFlowData(objectValue(response['item']))
  }, [])

  const refresh = React.useCallback(async () => {
    if (!ready) return
    setLoading(true)
    setError(false)
    try {
      const caseId = await loadCases()
      if (caseId) await loadCase(caseId)
    } catch (cause) {
      setError(true)
      debugLogger.error('flow_refresh_failed', { message: cause instanceof Error ? cause.message : 'unknown' })
    } finally {
      setLoading(false)
      remoteBridge.resize()
    }
  }, [loadCase, loadCases, ready, selectedCaseId])
  refreshRef.current = refresh

  React.useEffect(() => {
    const removeInit = remoteBridge.onInit((init) => {
      caseReadSequence.current++
      setFlowData(undefined)
      setSelectedCaseId('')
      const normalized = normalizeLocale(init.locale)
      document.documentElement.lang = normalized
      configureDebug(init.debug)
      setDevelopmentMode(!init.debug.production)
      const initialParameters = objectValue(init.initialQuery['parameters'])
      initialCaseRef.current = stringValue(init.initialQuery['selectionId']) || stringValue(initialParameters?.['caseId'])
      setPreviewTemplate(stringValue(initialParameters?.['previewTemplate']))
      setPreviewProduct(stringValue(initialParameters?.['previewProduct']))
      initialNodeRef.current = stringValue(initialParameters?.['selectedNodeId'])
      if (!publicWorkbenchOnly && workspaceOnly && initialParameters?.['createScenario'] === true) setCreateCaseOpen(true)
      setLocale(normalized)
      setReady(true)
      void refreshRef.current()
    })
    const removeEvent = remoteBridge.onHostEvent(() => void refreshRef.current())
    remoteBridge.ready()
    return () => { removeInit(); removeEvent() }
  }, [])
  React.useEffect(() => { if (ready) void refreshRef.current() }, [ready])
  React.useEffect(() => {
    if (!ready || readOnly) return
    if (!selectedCaseId) {
      void remoteBridge.invokeClientCommand(ASSISTANT_CONTEXT_SET_COMMAND, clearBomLifecycleAssistantContext()).catch((cause) => {
        debugLogger.warn('assistant_case_context_clear_failed', { message: cause instanceof Error ? cause.message : 'unknown' })
      })
      return
    }

    const selectedCase = cases.find((item) => stringValue(item['id']) === selectedCaseId)
    const payload = buildBomLifecycleAssistantContext(selectedCaseId, selectedCase, overview, {
      selectedNodeId,
      activeWorkspaceId
    })
    void remoteBridge.invokeClientCommand(ASSISTANT_CONTEXT_SET_COMMAND, payload).catch((cause) => {
      debugLogger.warn('assistant_case_context_publish_failed', { message: cause instanceof Error ? cause.message : 'unknown' })
    })
  }, [activeWorkspaceId, cases, overview, readOnly, ready, selectedCaseId, selectedNodeId])
  React.useEffect(() => () => {
    if (!readOnly) {
      void remoteBridge.invokeClientCommand(ASSISTANT_CONTEXT_SET_COMMAND, clearBomLifecycleAssistantContext()).catch(() => undefined)
    }
  }, [readOnly])
  React.useEffect(() => {
    if (!ready || !selectedCaseId) return
    setLoading(true)
    loadCase(selectedCaseId).catch(() => setError(true)).finally(() => { setLoading(false); remoteBridge.resize() })
  }, [loadCase, ready, selectedCaseId])
  React.useEffect(() => {
    if (!nodes.length || !initialNodeRef.current) return
    const initial = initialNodeRef.current
    const initialNode = nodes.find((node) => node.id === initial)
    if (initialNode?.canOpenDetails) {
      setSelectedNodeId(initial)
      if (workspaceOnly && initialNode.canOpenWorkspace && ['quotation', 'contract', 'production-release'].includes(initialNode.workspaceKey)) { void navigateExternal(initialNode.workspaceKey); initialNodeRef.current = ''; return }
      if (initialNode.canOpenWorkspace && isImplementedWorkspace(initialNode.workspaceKey)) {
        setActiveWorkspaceNodeKey(initialNode.id)
        setActiveWorkspaceId(initialNode.workspaceKey)
      }
    }
    initialNodeRef.current = ''
  }, [nodes])

  const openDocumentNode = (nodeKey: string) => {
    const documentFlow = objectValue(overview?.['documentBom'])
    const viewKey = stringValue(documentFlow?.['viewKey'])
    if (!viewKey) return false
    const progress = objectValue(objectValue(documentFlow?.['nodes'])?.[nodeKey])
    const productLineId = stringValue(progress?.['nextProductLineId'])
    void remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'workbench.view', viewKey, selectionId: selectedCaseId, parameters: { ...pipelineReturnParameters(selectedCaseId), ...(productLineId ? { productLineId } : {}), ...(['product-complete', 'case-complete', 'product-change-router', 'product-material-router'].includes(nodeKey) ? { tab: 'history' } : { nodeKey }) } }).catch(() => remoteBridge.notify('error', i18n.t('agentExecution.openFailed')))
    return true
  }

  const openNext = () => {
    const next = flow.executableNodeKeys.map((nodeKey) => nodes.find((node) => node.id === nodeKey)).find(Boolean)
      ?? nodes.find((node) => node.status === 'blocked' && node.canOpenDetails)
    if (next && !openDocumentNode(next.id)) setSelectedNodeId(next.id)
  }

  const navigateWorkspace = (workspaceKey: string) => {
    if (!isImplementedWorkspace(workspaceKey)) return
    setActiveWorkspaceNodeKey(selectedNodeId)
    setSelectedNodeId('')
    setActiveWorkspaceId(workspaceKey)
    remoteBridge.resize()
  }

  const navigateFlowNode = (nodeKey: string) => {
    if (openDocumentNode(nodeKey)) return
    const target = nodes.find((node) => node.id === nodeKey)
    if (!target) return

    setActiveWorkspaceId(undefined)
    setActiveWorkspaceNodeKey('')
    setSelectedNodeId('')
    setSelectedLaneKey(target.presentationLane)

    if (target.id === 'master-data-context' && target.accessLevel === 'manage') {
      setMasterDataOpen(true)
    } else if (target.canOpenWorkspace && isImplementedWorkspace(target.workspaceKey)) {
      setActiveWorkspaceNodeKey(target.id)
      setActiveWorkspaceId(target.workspaceKey)
    } else if (target.canOpenDetails) {
      setSelectedNodeId(target.id)
    }
    remoteBridge.resize()
  }

  const navigateExternal = async (workspaceKey: string) => {
    const viewKey = {
      quotation: 'bom_lifecycle_quotation_workbench',
      contract: 'bom_lifecycle_contract_workbench',
      'production-release': 'bom_lifecycle_production_workbench'
    }[workspaceKey]
    if (!viewKey) return
    try {
      const result = await remoteBridge.invokeClientCommand('workbench.navigation.open', {
        target: 'workbench.view',
        viewKey,
        selectionId: selectedCaseId,
        parameters: { caseId: selectedCaseId, ...pipelineReturnParameters(selectedCaseId) }
      })
      if (result['success'] === false) throw new Error(stringValue(result['message']))
      setSelectedNodeId('')
    } catch (cause) {
      debugLogger.error('external_workbench_navigation_failed', { workspaceKey, message: cause instanceof Error ? cause.message : 'unknown' })
      remoteBridge.notify('error', i18n.t('state.error'))
    }
  }

  const openAgentExecution = async (execution: AgentExecutionSummary) => {
    if (!execution.conversationId) return
    try {
      const result = await remoteBridge.invokeClientCommand('workbench.navigation.open', {
        target: 'assistant.conversation',
        conversationId: execution.conversationId,
        threadId: execution.threadId,
        executionId: execution.executionId
      })
      if (result['success'] === false) throw new Error(stringValue(result['message']))
    } catch (cause) {
      debugLogger.error('agent_execution_navigation_failed', { workflow: execution.workflow, message: cause instanceof Error ? cause.message : 'unknown' })
      remoteBridge.notify('error', i18n.t('agentExecution.openFailed'))
    }
  }

  const runNodeAgent = async (node: import('./model').FlowNode) => {
    if (!overview || runningNodeKey) return
    setRunningNodeKey(node.id)
    try {
      const result = await remoteBridge.executeAction('run_flow_node_agent', {
        caseId: selectedCaseId,
        nodeKey: node.id,
        expectedCaseRevision: Number(overview['revision'] ?? 0),
        flowRouteRevision: flow.routeRevision,
        operationId: uuidKey()
      })
      if (!actionSucceeded(result)) throw new Error(stringValue(objectValue(result['data'])?.['errorCode']) || 'run_flow_node_agent_failed')
      const execution = actionData(result, 'execution')
      remoteBridge.notify('success', stringValue(execution?.['disposition']) === 'human_fallback' ? i18n.t('agentExecution.humanFallback') : i18n.t('agentExecution.started'))
      await loadCase(selectedCaseId)
    } catch (cause) {
      debugLogger.error('run_flow_node_agent_failed', { nodeKey: node.id, message: cause instanceof Error ? cause.message : 'unknown' })
      remoteBridge.notify('error', i18n.t('agentExecution.startFailed'))
    } finally {
      setRunningNodeKey('')
      remoteBridge.resize()
    }
  }

  const createCase = async (input: CreateCaseInput) => {
    setCreatingCase(true)
    try {
      const result = await remoteBridge.executeAction('create_case', { ...input, idempotencyKey: creationAttempt.id(input) })
      if (!actionSucceeded(result)) { assertNavigationSuccess(result); throw new Error(i18n.t('createCase.failed')) }
      const receipt = actionData(result, 'receipt')
      const createdCaseId = stringValue(receipt?.['caseId'])
      await loadCases()
      if (createdCaseId) await openCaseProject(createdCaseId, workspaceOnly ? 'platform.project-tasks__timeline' : 'bom_lifecycle_flow', workspaceOnly ? { initialTab: 'pipeline' } : {})
      creationAttempt.clear()
      remoteBridge.notify('success', i18n.t('createCase.created'))
      remoteBridge.resize()
      return true
    } catch (cause) {
      debugLogger.error('create_case_failed', { message: cause instanceof Error ? cause.message : 'unknown' })
      remoteBridge.notify('error', cause instanceof Error ? cause.message : i18n.t('createCase.failed'))
      return false
    } finally {
      setCreatingCase(false)
    }
  }

  const loadCreateCaseOptions = React.useCallback(async () => {
    setCreateCaseOptionsLoading(true)
    try {
      const response = await remoteBridge.requestData({ parameters: { table: 'create_case_options' } })
      setCreateCaseOptions(objectValue(response['item']))
    } catch (cause) {
      debugLogger.error('create_case_options_failed', { message: cause instanceof Error ? cause.message : 'unknown' })
      setCreateCaseOptions(undefined)
      remoteBridge.notify('error', i18n.t('createCase.optionsFailed'))
    } finally {
      setCreateCaseOptionsLoading(false)
      remoteBridge.resize()
    }
  }, [i18n])

  React.useEffect(() => {
    if (ready && createCaseOpen) void loadCreateCaseOptions()
  }, [createCaseOpen, loadCreateCaseOptions, ready])

  const customerOptions = React.useMemo<CreateCaseSelectionOption[]>(() => objectArray(createCaseOptions?.['customerProjectCodes']).map((option) => ({
    value: stringValue(option['value']),
    label: stringValue(option['label']) || stringValue(option['value']),
    description: i18n.t(option['hasKnowledgeFolder'] === true ? 'createCase.customerOptionGoverned' : 'createCase.customerOptionExistingCase', {
      count: Number(option['caseCount'] ?? 0)
    })
  })).filter((option) => option.value), [createCaseOptions, i18n])
  const productFamilyOptions = React.useMemo<CreateCaseSelectionOption[]>(() => objectArray(createCaseOptions?.['productFamilies']).map((option) => ({
    value: stringValue(option['value']),
    label: stringValue(option['label']) || stringValue(option['value']),
    description: stringValue(option['description'])
  })).filter((option) => option.value), [createCaseOptions])
  const flowTemplateOptions = React.useMemo<CreateCaseSelectionOption[]>(() => objectArray(createCaseOptions?.['flowTemplates']).map((option) => ({
    value: stringValue(option['value']),
    label: localizedOption(option['label'], locale) || stringValue(option['value']),
    description: localizedOption(option['description'], locale),
    caseType: stringValue(option['caseType']) === 'sales_inquiry' ? 'sales_inquiry' as const : 'bom' as const
  })).filter((option) => option.value), [createCaseOptions, locale])
  const flowNavigationTemplates = React.useMemo<FlowTemplateOption[]>(() => flowTemplateData.map((option) => ({
    key: stringValue(option['value']),
    version: Number(option['version'] ?? 0),
    title: localizedOption(option['label'], locale) || stringValue(option['value']),
    description: localizedOption(option['description'], locale)
  })).filter((option) => option.key), [flowTemplateData, locale])

  const createDialog = <CreateCaseDialog
    open={createCaseOpen}
    creating={creatingCase}
    optionsLoading={createCaseOptionsLoading}
    customerOptions={customerOptions}
    productFamilyOptions={productFamilyOptions}
    flowTemplateOptions={flowTemplateOptions}
    i18n={i18n}
    onOpenChange={setCreateCaseOpen}
    onCreate={createCase}
  />

  const bindMasterData = async (superBomVersionId: string) => {
    if (!overview) return false
    setBindingMasterData(true)
    try {
      const result = await remoteBridge.executeAction('bind_master_data_context', {
        caseId: selectedCaseId,
        expectedRevision: Number(overview['revision'] ?? 0),
        superBomVersionId,
        changeSummary: i18n.t('masterData.changeSummary'),
        idempotencyKey: uniqueKey('bind-master-data')
      })
      if (!actionSucceeded(result)) throw new Error('bind_master_data_context_failed')
      await loadCase(selectedCaseId)
      remoteBridge.notify('success', i18n.t('masterData.frozenSuccess'))
      return true
    } catch (cause) {
      debugLogger.error('bind_master_data_context_failed', { message: cause instanceof Error ? cause.message : 'unknown' })
      remoteBridge.notify('error', i18n.t('masterData.freezeFailed'))
      return false
    } finally {
      setBindingMasterData(false)
      remoteBridge.resize()
    }
  }

  const openSuperBomVersion = async (versionId: string) => {
    setOpeningSuperBom(true)
    try {
      const navigation = superBomVersionNavigation(versionId)
      const result = await remoteBridge.invokeClientCommand(navigation.commandKey, navigation.payload)
      if (result['success'] === false) throw new Error(stringValue(result['message']))
      return true
    } catch (cause) {
      debugLogger.error('super_bom_navigation_failed', { message: cause instanceof Error ? cause.message : 'unknown' })
      remoteBridge.notify('error', i18n.t('masterData.openSuperBomFailed'))
      return false
    } finally {
      setOpeningSuperBom(false)
    }
  }

  const selectCase = async (caseId: string) => {
    if (readOnly) {
      if (cases.some((item) => stringValue(item['id']) === caseId)) setSelectedCaseId(caseId)
      return
    }
    if (caseId === selectedCaseId && projectSelection?.status === 'ready') return
    setLoading(true)
    try { await caseNavigation.current.run(isCurrent => openCaseProject(caseId, 'bom_lifecycle_flow', {}, isCurrent)) }
    catch (cause) { remoteBridge.notify('error', cause instanceof Error ? cause.message : i18n.t('state.error')) }
    finally { setLoading(false) }
  }

  const previewTemplates = <DocumentBomFlowPreview locale={locale} initialTemplate={previewTemplate} initialProduct={previewProduct} />
  const masterDataDialog = <MasterDataContextDialog canBind={nodes.some(node => node.id === 'master-data-context' && node.accessLevel === 'manage') && availableActionKeys.has('bind_master_data_context')} open={masterDataOpen} overview={overview} binding={bindingMasterData} openingSuperBom={openingSuperBom} i18n={i18n} onOpenChange={setMasterDataOpen} onBind={bindMasterData} onOpenSuperBom={openSuperBomVersion} />

  if (!ready || (loading && !flowData)) return <State icon={Loading02Icon} spin text={i18n.t('state.loading')} />
  if (error) return <State icon={AlertCircleIcon} text={i18n.t('state.error')}><Button variant="outline" onClick={() => void refresh()}><Icon icon={RefreshCwIcon} className="size-4" />{i18n.t('actions.refresh')}</Button></State>
  const canCreateCase = !readOnly && availableActionKeys.has('create_case')
  const masterDataNode = nodes.find((node) => node.id === 'master-data-context')
  const canManageMasterData = !readOnly && Boolean(masterDataNode?.accessLevel === 'manage')
    && availableActionKeys.has(overview?.['masterDataContext'] ? 'reassign_master_data_context' : 'bind_master_data_context')
  const canRunNodeAgent = !readOnly && availableActionKeys.has('run_flow_node_agent')

  if (!workspaceOnly && !cases.length) return <><State icon={WorkflowIcon} text={i18n.t('state.empty')}><CaseProjectNotice selection={projectSelection} />{readOnly && <Badge variant="outline" data-testid="flow-readonly-badge">{locale.startsWith('zh') ? '只读模式' : 'Read-only'}</Badge>}{previewTemplates}{!readOnly && <Button disabled={!canCreateCase} title={!canCreateCase ? i18n.t('actions.notAvailable') : undefined} onClick={() => setCreateCaseOpen(true)}><Icon icon={Add01Icon} className="size-4" />{i18n.t('actions.createScenario')}</Button>}</State>{createDialog}</>
  if (activeWorkspaceId && overview) return <WorkspaceRouter nodeId={activeWorkspaceId} nodeKey={activeWorkspaceNodeKey} caseId={selectedCaseId} overview={overview} flow={flow} i18n={i18n} developmentMode={developmentMode} readOnly={readOnly} onBack={() => { if (workspaceOnly) { void returnToProjectPipeline(selectedCaseId).catch(() => remoteBridge.notify('error', i18n.t('state.error'))); return }; setActiveWorkspaceId(undefined); setActiveWorkspaceNodeKey('') }} onNavigate={navigateWorkspace} onNavigateNode={navigateFlowNode} onRefreshOverview={() => loadCase(selectedCaseId)} />

  if (workspaceOnly) return <main className="min-h-screen space-y-5 bg-background p-4 text-foreground" data-testid="bom-node-workbench">
    <header className="flex flex-wrap items-center gap-3"><PipelineReturnButton caseId={selectedCaseId} locale={locale} />
      <h1 className="flex-1 text-lg font-semibold">{locale.startsWith('zh') ? 'BOM 业务工作台' : 'BOM workspaces'}</h1>
      {readOnly ? <Badge variant="outline" data-testid="flow-readonly-badge">{locale.startsWith('zh') ? '只读模式' : 'Read-only'}</Badge> : <>
        <Button variant="outline" disabled={!canCreateCase} onClick={() => setCreateCaseOpen(true)}>{i18n.t('actions.createScenario')}</Button>
        <Button variant="outline" disabled={!overview} onClick={() => setMasterDataOpen(true)}>{i18n.t('masterData.title')}</Button>
      </>}
    </header>
    <CaseProjectNotice selection={projectSelection} />
    <p className="text-sm text-muted-foreground">{stringValue(overview?.['caseNo'])} · {stringValue(overview?.['title'])}</p>
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{nodes.filter(node => node.kind === 'task').map(node =>
      <Button key={node.id} variant="outline" className="h-auto justify-start whitespace-normal p-4 text-left" disabled={!node.canOpenWorkspace}
        onClick={() => { if (['quotation', 'contract', 'production-release'].includes(node.workspaceKey)) void navigateExternal(node.workspaceKey); else navigateFlowNode(node.id) }}>{node.title}</Button>)}</div>
    {createDialog}{masterDataDialog}
    <NodeDetailDialog node={selectedNode} i18n={i18n} runningAgent={runningNodeKey === selectedNode?.id} canRunNodeAgent={canRunNodeAgent} readOnly={readOnly} availableFeatureKeys={availableFeatureKeys} onClose={() => setSelectedNodeId('')} onOpenWorkspace={navigateWorkspace} onOpenExternal={(nodeId) => void navigateExternal(nodeId)} onRunAgent={(node) => void runNodeAgent(node)} />
  </main>

  return <main className="min-h-screen bg-background text-foreground" data-testid="bom-lifecycle-flow">
    <CaseProjectNotice selection={projectSelection} />
    <FlowOverview extraActions={previewTemplates} cases={cases} flowTemplates={flowNavigationTemplates} selectedCaseId={selectedCaseId} overview={overview} flow={flow} laneExecutions={laneExecutions} selectedLaneKey={selectedLaneKey} onlyBlockers={onlyBlockers} zoom={zoom} refreshing={loading} canCreateCase={canCreateCase} canManageMasterData={canManageMasterData} readOnly={readOnly} i18n={i18n} onCaseChange={(caseId) => void selectCase(caseId)} onCreateCase={() => setCreateCaseOpen(true)} onOpenMasterData={() => setMasterDataOpen(true)} onRefresh={() => void refresh()} onOnlyBlockers={setOnlyBlockers} onZoom={setZoom} onSelectLane={setSelectedLaneKey} onOpenLane={(laneKey) => { setSelectedLaneKey(laneKey); setLaneDialogKey(laneKey) }} onOpenNode={(nodeId) => { const node = nodes.find((candidate) => candidate.id === nodeId); if (node?.canOpenDetails && !openDocumentNode(nodeId)) setSelectedNodeId(nodeId) }} onOpenExecution={(execution) => void openAgentExecution(execution)} onOpenNext={openNext} />
    <NodeDetailDialog node={selectedNode} i18n={i18n} runningAgent={runningNodeKey === selectedNode?.id} canRunNodeAgent={canRunNodeAgent} readOnly={readOnly} availableFeatureKeys={availableFeatureKeys} onClose={() => setSelectedNodeId('')} onOpenWorkspace={navigateWorkspace} onOpenExternal={(nodeId) => void navigateExternal(nodeId)} onRunAgent={(node) => void runNodeAgent(node)} />
    <LaneDetailDialog lane={dialogLane} flow={flow} execution={dialogLane ? latestExecution(laneExecutions[dialogLane.key]) : undefined} i18n={i18n} onClose={() => setLaneDialogKey('')} />
    {createDialog}
    {masterDataDialog}
  </main>
}

function latestExecution(executions: AgentExecutionSummary[] | undefined) {
  return executions?.[executions.length - 1]
}

function State({ icon, text, spin = false, children }: { icon: IconSvgElement; text: string; spin?: boolean; children?: React.ReactNode }) { return <div className="grid min-h-[760px] place-items-center bg-background"><div className="flex flex-col items-center gap-3 text-center text-muted-foreground"><Icon icon={icon} className={cn('size-7', spin && 'animate-spin')} /><p>{text}</p>{children}</div></div> }

function localizedOption(value: import('./bridge').JsonValue | undefined, locale: SupportedLocale) {
  if (typeof value === 'string') return value
  const record = objectValue(value)
  return locale === 'zh-Hans'
    ? stringValue(record?.['zh_Hans']) || stringValue(record?.['en_US'])
    : stringValue(record?.['en_US']) || stringValue(record?.['zh_Hans'])
}

function stringArray(value: import('./bridge').JsonValue | undefined) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

