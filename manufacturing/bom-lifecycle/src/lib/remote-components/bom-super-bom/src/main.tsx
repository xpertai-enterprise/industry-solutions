import { WORKBENCH_NAVIGATION_OPEN_COMMAND } from '@xpert-ai/contracts'
import { publicationNavigation } from './publication-navigation'
import { TerminologyView } from './terminology-view'
import { createTerminologyI18n } from './terminology-i18n'
import { ModuleIdentityIcon } from '../../shared/module-identity-icon'
import { SUPER_BOM_ICON } from '../../../ui/module-icons'
import { createTreeI18n } from './tree-i18n'
import { ImportErrorAlert } from './import-error-alert'
import { FeatureWorkspace } from './feature-workspace'
import { FamilyVersionSelector, type FamilyCommand, type VersionCommand } from './family-version-selector'
import { actionResponseMessage } from './extraction-rule-view'
import { SourceDatasetBrowser } from './source-dataset-browser'
import { resolvedFeatures } from './model-editor'
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  BoxesIcon,
  CheckmarkCircle02Icon,
  CopyPlusIcon,
  Download01Icon,
  FileSpreadsheetIcon,
  Loading02Icon,
  RefreshCwIcon,
  SaveIcon,
  Upload01Icon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, Badge, Button, Card, CardContent,
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
  Input, ScrollArea, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Tabs, TabsContent, TabsList, TabsTrigger, Textarea
} from '@xpert-ai/plugin-shadcn-ui'
import '../../shared/workbench.css'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { DrawingRuleEditor } from './drawing-rule-editor'
import { emptyModel, ModelSectionEditor, modelFromDetail, stableModel, type ModelSection } from './model-editor'
import { SelectionConfiguration } from './selection-configuration'
import { FeatureDerivationEditor } from './feature-derivation-editor'
import './app.css'

interface FamilyForm { familyCode?: string; familyName?: string; description?: string; upgrade?: 'minor' | 'major'; changeSummary?: string; baseVersionId?: string }
const sections: Array<{ key: ModelSection; label: string; help: string }> = [
  { key: 'sourceEvidence', label: '来源证据', help: '追溯模型依据：来源文件、文档定位及人工说明。导入时自动建立来源引用。' },
  { key: 'requirementCategories', label: '需求分类', help: '组织本产品族的需求展示分组，例如电气性能、机械与接口。同一语义可分为来源字段组与描述提取组；这不是物料分类。' },
  { key: 'featureDefinitions', label: '特征定义', help: '定义“有什么属性”，如功率、材料牌号。语义分类说明属性的内容（电气、材料等）；归属说明属性用于哪个对象；用途说明属性用于展示、配置还是检验。' },
  { key: 'featureAssignments', label: '归属绑定', help: '指定“谁使用这个属性”：整机、对象类别、组件角色、配置节点、具体物料或某个 BOM 使用实例，并维护适用条件与取值约束。' },
  { key: 'objectClasses', label: '对象分类', help: '按“是什么”给物料分组，如紧固件、轴承、壳体，并复用类别特征。“来源对象”仅保留来源，工程分类尚待确认。' },
  { key: 'componentRoles', label: '组件角色', help: '按“用在哪里、承担什么作用”定义角色，如驱动端轴承。角色可限定允许使用的对象类别。' },
  { key: 'featureBindings', label: '提取规则', help: '配置从后续 Excel、文档或图纸中查找特征值的规则。来源报表已直接导入时，不必为每个字段另建规则。' },
  { key: 'nodes', label: '配置结构', help: '设计可复用的超级 BOM 配置结构。这里的数量不含已导入的实际 BOM；实际节点请在“来源数据与复核 → 节点实例”查看。' },
  { key: 'rules', label: '选配规则', help: '根据特征条件包含、排除、替换或调整配置节点。历史 BOM 样本不会自动成为合法选配规则。' }
]

function App() {
  const [ready, setReady] = React.useState(false)
  const [locale, setLocale] = React.useState('zh-Hans')
  const tt = createTerminologyI18n(locale)
  const i18n=React.useMemo(()=>createTreeI18n(locale),[locale])
  const {t}=i18n
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const [families, setFamilies] = React.useState<JsonObject[]>([])
  const [familyId, setFamilyId] = React.useState('')
  const [versionId, setVersionId] = React.useState('')
  const [detail, setDetail] = React.useState<JsonObject>()
  const [page, setPage] = React.useState('features')
  const [panelDirty, setPanelDirty] = React.useState(false)
  const [discardOpen, setDiscardOpen] = React.useState(false)
  const pendingNavigation = React.useRef<() => void>(() => undefined)
  const requestSequence = React.useRef(0)
  const [managedFamily, setManagedFamily] = React.useState<JsonObject>()
  const [managedVersion, setManagedVersion] = React.useState<JsonObject>()
  const [renumberVersion, setRenumberVersion] = React.useState(false)
  const [classificationType, setClassificationType] = React.useState<ModelSection>('requirementCategories')
  const [ruleType, setRuleType] = React.useState<ModelSection>('nodes')
  const [sourceTab, setSourceTab] = React.useState('data')
  const [section, setSection] = React.useState<ModelSection | 'source'>('featureDefinitions')
  const [drawingBindingIndex, setDrawingBindingIndex] = React.useState<number>()
  const [model, setModel] = React.useState<JsonObject>(emptyModel())
  const [baseline, setBaseline] = React.useState('')
  const [familyDialog, setFamilyDialog] = React.useState<'create' | 'edit'>()
  const [versionDialog, setVersionDialog] = React.useState(false)
  const [importDialog, setImportDialog] = React.useState(false)
  const [importFile, setImportFile] = React.useState<File>()
  const [importInspection, setImportInspection] = React.useState<JsonObject>()
  const [inspecting, setInspecting] = React.useState(false)
  const [importError, setImportError] = React.useState('')
  const importSequence = React.useRef(0)
  const [confirm, setConfirm] = React.useState<'publish' | 'delete' | 'archive' | 'delete-family'>()
  const [form, setForm] = React.useState<FamilyForm>({})
  const [navigationSequence, setNavigationSequence] = React.useState(0)
  const appRef = React.useRef<HTMLElement>(null)
  const pageHeaderRef = React.useRef<HTMLDivElement>(null)
  const requestedSelectionRef = React.useRef('')
  const refreshRef = React.useRef<() => Promise<void>>(async () => undefined)
  const family = families.find((item) => stringValue(item['id']) === familyId)
  const versions = objectArray(family?.['versions'])
  const version = versions.find((item) => stringValue(item['id']) === versionId)
  const editable = stringValue(version?.['status']) === 'draft'
  const publication = publicationNavigation(version, objectValue(detail?.['version']))
  const dirty = stableModel(model) !== baseline
  const drawingBinding = drawingBindingIndex === undefined ? undefined : objectArray(model['featureBindings'])[drawingBindingIndex]
  const drawingFeature = drawingBinding ? resolvedFeatures(model).find((item) => stringValue(item['key']) === stringValue(drawingBinding['featureKey'])) : undefined

  const loadLibrary = React.useCallback(async (preserve = true, requestedVersionId = '', requestedFamilyId = '') => {
    const sequence = ++requestSequence.current
    setBusy(true); setError('')
    try {
      const response = await remoteBridge.requestData({ parameters: { table: 'library' } })
      if (sequence !== requestSequence.current) return
      const next = objectArray(response['items'])
      setFamilies(next)
      const requestedFamily = requestedVersionId
        ? next.find((item) => objectArray(item['versions']).some((versionItem) => stringValue(versionItem['id']) === requestedVersionId))
        : undefined
      const nextFamilyId = requestedFamilyId && next.some(item => item['id'] === requestedFamilyId) ? requestedFamilyId : requestedFamily
        ? stringValue(requestedFamily['id'])
        : preserve && familyId && next.some((item) => stringValue(item['id']) === familyId)
          ? familyId
          : stringValue((next.find(item => item['status'] === 'active' && objectArray(item['versions']).length) || next.find(item => objectArray(item['versions']).length) || next.find(item => item['status'] === 'active') || next[0])?.['id'])
      setFamilyId(nextFamilyId)
      const nextVersions = objectArray(next.find((item) => stringValue(item['id']) === nextFamilyId)?.['versions'])
      const nextVersionId = requestedVersionId && nextVersions.some((item) => stringValue(item['id']) === requestedVersionId)
        ? requestedVersionId
        : preserve && versionId && nextVersions.some((item) => stringValue(item['id']) === versionId)
          ? versionId
          : stringValue(nextVersions[0]?.['id'])
      setVersionId(nextVersionId)
      if (nextVersionId) await loadVersion(nextVersionId, sequence); else { setDetail(undefined); setModel(emptyModel()); setBaseline(stableModel(emptyModel())); setPanelDirty(false) }
    } catch (cause) { setError(message(cause)) } finally { if (sequence === requestSequence.current) setBusy(false); remoteBridge.resize() }
  }, [familyId, versionId])

  const loadVersion = React.useCallback(async (id: string, sequence = ++requestSequence.current) => {
    if (!id) return
    setBusy(true)
    try {
    const response = await remoteBridge.requestData({ parameters: { table: 'version', versionId: id } })
    if (sequence !== requestSequence.current) return
    const next = objectValue(response['item'])
    setDetail(next)
    setDrawingBindingIndex(undefined)
    const nextModel = modelFromDetail(next)
    setModel(nextModel); setBaseline(stableModel(nextModel)); setPanelDirty(false)
    } catch (cause) { if(sequence === requestSequence.current) setError(message(cause)) } finally { if(sequence === requestSequence.current) setBusy(false) }
  }, [])
  refreshRef.current = async () => { if (dirty || panelDirty) return; await loadLibrary(true) }
  const guard = (action: () => void, includeModel = false) => { if (panelDirty || includeModel && dirty) { pendingNavigation.current = action; setDiscardOpen(true) } else action() }
  const guardPanel = (action: () => void) => guard(action)
  const manageFamily = (command: FamilyCommand, item?: JsonObject) => guard(() => { setManagedFamily(item); if (command === 'create') { setForm({}); setFamilyDialog('create') } else if (command === 'rename') { setForm({familyName: stringValue(item?.['name']), description: stringValue(item?.['description'])}); setFamilyDialog('edit') } else setConfirm(command === 'delete' ? 'delete-family' : 'archive') }, true)
  const manageVersion = (command: VersionCommand, item: JsonObject, chosen?: JsonObject) => guard(() => { setManagedFamily(item); setManagedVersion(chosen); setRenumberVersion(command === 'renumber'); if(command === 'delete') setConfirm('delete'); else { setForm({upgrade:'minor', baseVersionId:command === 'copy' ? stringValue(chosen?.['id']) : '', changeSummary:''}); setVersionDialog(true) } }, true)

  React.useEffect(() => { const a = remoteBridge.onInit((init) => { setLocale(init.locale); const requestedId = stringValue(init.initialQuery['selectionId']); if (requestedId) { requestedSelectionRef.current = requestedId; setNavigationSequence((value) => value + 1) } setReady(true) }); const b = remoteBridge.onHostEvent(() => void refreshRef.current()); remoteBridge.ready(); return () => { a(); b() } }, [])
  React.useEffect(() => { if (ready) { const requestedId = requestedSelectionRef.current; requestedSelectionRef.current = ''; void loadLibrary(false, requestedId) } }, [ready, navigationSequence])
  React.useLayoutEffect(() => {
    const app = appRef.current
    const pageHeader = pageHeaderRef.current
    if (!app || !pageHeader) return
    const updateStickyOffset = () => app.style.setProperty('--super-bom-sticky-top', `${Math.ceil(pageHeader.getBoundingClientRect().height)}px`)
    updateStickyOffset()
    const observer = new ResizeObserver(updateStickyOffset)
    observer.observe(pageHeader)
    window.addEventListener('resize', updateStickyOffset)
    return () => { observer.disconnect(); window.removeEventListener('resize', updateStickyOffset) }
  }, [ready])

  const act = async (key: string, input: JsonObject) => {
    setBusy(true); setError('')
    try {
      const response = await remoteBridge.executeAction(key, input)
      if (response['success'] !== true) throw new Error(actionResponseMessage(response, '操作失败'))
      remoteBridge.notify('success', actionResponseMessage(response, '操作成功'))
      const data = objectValue(response['data'])
      const createdVersion = objectValue(data?.['version'])
      await loadLibrary(true, stringValue(createdVersion?.['id']) || stringValue(data?.['versionId']), key === 'create_super_bom_family' ? stringValue(data?.['id']) : '')
      return true
    } catch (cause) { const text = message(cause); setError(text); remoteBridge.notify('error', text); return false } finally { setBusy(false) }
  }

  const openReview = async () => {
    if (publication.kind !== 'reviewed') return
    setBusy(true); setError('')
    try {
      const result = await remoteBridge.invokeClientCommand(WORKBENCH_NAVIGATION_OPEN_COMMAND, { ...publication.payload })
      if (result['success'] === false) throw new Error(stringValue(result['message']) || t('evolutionOpenFailed'))
    } catch (cause) { setError(message(cause)) } finally { setBusy(false) }
  }

  const selectContext = (nextFamilyId: string, nextVersionId: string) => guard(() => { setFamilyId(nextFamilyId); setVersionId(nextVersionId); setDetail(undefined); setPanelDirty(false); if(nextVersionId) void loadVersion(nextVersionId); else { ++requestSequence.current; const next = emptyModel(); setModel(next); setBaseline(stableModel(next)) } }, true)
  const saveModel = async () => {
    await act('save_super_bom_model', { versionId, model: { ...model, expectedRevision: numberValue(objectValue(detail?.['version'])?.['revision']) } })
  }

  const inspectWorkbook = async (file?: File) => {
    const sequence = ++importSequence.current
    setImportFile(file); setImportInspection(undefined); setImportError(''); setInspecting(Boolean(file))
    if (!file) return
    try {
      const response = await remoteBridge.executeFileAction('inspect_super_bom_package', file, {})
      if (sequence !== importSequence.current) return
      if (response['success'] !== true) throw new Error(actionResponseMessage(response, '导入包读取失败'))
      setImportInspection(objectValue(response['data']))
    } catch (cause) {
      if (sequence === importSequence.current) setImportError(message(cause))
    } finally { if (sequence === importSequence.current) setInspecting(false) }
  }

  const openImport = async () => {
    if (!familyId) { setForm({}); setFamilyDialog('create'); return }
    if (!versionId && !await act('ensure_super_bom_initial_draft', { familyId })) return
    ++importSequence.current
    setImportFile(undefined); setImportInspection(undefined); setImportError(''); setInspecting(false); setImportDialog(true)
  }

  const downloadTemplate = async () => {
    setBusy(true); setError('')
    try {
      const response = await remoteBridge.executeAction('export_super_bom_package', { versionId, locale })
      if (response['success'] !== true) throw new Error(actionResponseMessage(response, '数据包生成失败'))
      const file = objectValue(objectValue(response['data'])?.['file'])
      const fileKey = stringValue(file?.['fileKey']) || stringValue(file?.['id'])
      const targetId = stringValue(file?.['targetId']) || versionId || 'blank-template'
      if (!fileKey) throw new Error('数据包文件标识不可用')
      const grant = await remoteBridge.requestFileAccess(fileKey, targetId, 'download')
      const url = stringValue(grant['url'])
      if (!url) throw new Error('数据包下载地址不可用')
      await downloadWorkspaceFile(url, stringValue(grant['fileName']) || stringValue(file?.['name']) || '超级BOM.sbom.zip')
      remoteBridge.notify('success', t('exportComplete'))
    } catch (cause) { const text = message(cause); setError(text); remoteBridge.notify('error', text) } finally { setBusy(false) }
  }

  const importWorkbook = async () => {
    if (!importFile || !importInspection || inspecting || busy) return
    if (!versionId || !editable) { setImportError(t('importDraftRequired')); return }
    if (dirty || panelDirty) { setImportError(t('importSaveFirst')); return }
    setBusy(true); setImportError('')
    try {
      const response = await remoteBridge.executeFileAction('import_super_bom_package', importFile, {
        targetVersionId: versionId,
        expectedRevision: numberValue(objectValue(detail?.['version'])?.['revision'])
      })
      if (response['success'] !== true) throw new Error(actionResponseMessage(response, '导入失败'))
      setImportDialog(false); setImportFile(undefined); setImportInspection(undefined)
      remoteBridge.notify('success', '超级 BOM 数据已导入')
      await loadLibrary(false, stringValue(objectValue(response['data'])?.['versionId']))
    } catch (cause) { setImportError(message(cause)) } finally { setBusy(false) }
  }

  if (!ready) return <State text="正在加载超级 BOM…"/>
  return <main ref={appRef} className="super-bom-app min-h-screen bg-background text-foreground">
    <div ref={pageHeaderRef} className="super-bom-page-header">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b p-4 md:px-6" data-testid="super-bom-header">
        <div><div className="flex items-center gap-2"><ModuleIdentityIcon icon={SUPER_BOM_ICON} /><h1 className="text-2xl font-semibold tracking-tight">超级 BOM</h1></div><p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p></div>
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
          <FamilyVersionSelector families={families} familyId={familyId} versionId={versionId} busy={busy} onSelect={selectContext} onFamily={manageFamily} onVersion={manageVersion}/>
          <Button size="sm" className="h-8" variant="outline" onClick={() => guard(() => void loadLibrary(true), true)} disabled={busy}><Icon icon={RefreshCwIcon} className="size-4"/>刷新</Button>
          <Button size="sm" className="h-8" variant="outline" title={dirty || panelDirty ? t('exportSaveFirst') : t('exportScope')} onClick={() => void downloadTemplate()} disabled={busy || !versionId || dirty || panelDirty}><Icon icon={Download01Icon} className="size-4"/>{t('exportVersion')}</Button>
        </div>
      </header>
      {error && <div className="m-4 mb-0 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive md:mx-6">{error}</div>}
    </div>
    {busy&&<p className="flex shrink-0 items-center gap-2 border-b px-6 py-2 text-xs text-muted-foreground"><Icon icon={Loading02Icon} size={14} className="animate-spin"/>正在加载…</p>}
    <Tabs key={versionId} value={page} onValueChange={next => guardPanel(() => { setPage(next); setPanelDirty(false) })} className="bom-page-content">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-4 py-2 md:px-6" data-testid="super-bom-version-bar">
        <TabsList className="min-w-0"><TabsTrigger value="features">{tt('features')}</TabsTrigger><TabsTrigger value="derivations">{locale.startsWith('en') ? 'Feature rules' : '特征规则'}</TabsTrigger><TabsTrigger value="selection">{locale.startsWith('en') ? 'Component selection' : '组件选型'}</TabsTrigger><TabsTrigger value="terminology">{tt('title')}</TabsTrigger><TabsTrigger value="source">{t('importSource')}</TabsTrigger></TabsList>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {version&&<Status value={stringValue(version['status'])}/>}{dirty&&<Badge variant="outline">未保存</Badge>}
          {editable?<><Button size="sm" className="h-8" variant="outline" disabled={busy||!dirty||panelDirty} onClick={()=>void saveModel()}><Icon icon={SaveIcon} size={16}/>保存模型</Button>{publication.kind === 'ordinary' ? <Button size="sm" className="h-8" disabled={busy||dirty||panelDirty} onClick={()=>setConfirm('publish')}><Icon icon={CheckmarkCircle02Icon} size={16}/>发布</Button> : <Button size="sm" className="h-8" disabled={busy||dirty||panelDirty||publication.kind === 'unlinked'} onClick={()=>void openReview()}><Icon icon={CheckmarkCircle02Icon} size={16}/>{t('evolutionReview')}</Button>}</>:family&&<Button size="sm" className="h-8" variant="outline" onClick={()=>manageVersion('copy',family,version)} disabled={busy||!version}><Icon icon={CopyPlusIcon} size={16}/>新建修订</Button>}
        </div>
      </div>
      {editable && publication.kind !== 'ordinary' && <p className="border-b bg-muted/30 px-6 py-2 text-xs text-muted-foreground">{t(publication.kind === 'unlinked' ? 'evolutionUnlinked' : 'evolutionReviewHelp')}</p>}
      {version&&!editable&&<p className="border-b bg-muted/30 px-6 py-2 text-xs text-muted-foreground">当前版本已冻结。创建修订后可继续编辑。</p>}
      <TabsContent value="features" className="m-0 min-h-0 flex-1 overflow-hidden">{detail?<FeatureWorkspace model={model} editable={editable&&!busy} reviewEditable={editable&&!dirty&&!busy} onChange={setModel} onDirty={setPanelDirty} guard={guardPanel} versionId={versionId} revision={numberValue(version?.['revision'])} onChanged={()=>loadLibrary(true)} locale={locale}/>:<Empty text={families.length?'从产品族 / 版本中选择或新建版本，新建草稿后可通过导入与来源上传数据包。':'从产品族选择器新建产品族及草稿版本，再通过导入与来源上传数据。'}/>}</TabsContent>
      <TabsContent value="terminology" className="m-0 min-h-0 flex-1 overflow-hidden">{detail?<TerminologyView model={model} editable={editable&&!busy} onChange={setModel} locale={locale}/>:<Empty text="从产品族 / 版本中选择或新建版本，新建草稿后可通过导入与来源上传数据包。"/>}</TabsContent>
      <TabsContent value="selection" className="m-0 min-h-0 flex-1 overflow-hidden">{detail && <SelectionConfiguration model={model} editable={editable&&!busy} onChange={setModel} locale={locale}/>}</TabsContent>
      <TabsContent value="derivations" className="m-0 min-h-0 flex-1 overflow-hidden">{detail && <FeatureDerivationEditor versionId={versionId} revision={numberValue(objectValue(detail?.['version'])?.['revision'])} model={model} editable={editable&&!busy} onChange={setModel} onDirty={setPanelDirty} locale={locale}/>}</TabsContent>
      <TabsContent value="source" className="m-0 min-h-0 flex-1 overflow-hidden">
        <section className="flex h-full min-h-0 flex-col">
          <header className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-3 md:px-6" data-testid="super-bom-source-toolbar">
            <Button size="sm" className="h-8" variant={sourceTab==='data'?'secondary':'outline'} onClick={()=>setSourceTab('data')}>来源数据与复核</Button>
            <Button size="sm" className="h-8" variant={sourceTab==='evidence'?'secondary':'outline'} onClick={()=>setSourceTab('evidence')}>来源证据 · {objectArray(model['sourceEvidence']).length}</Button>
            <Button size="sm" className="ml-auto h-8" onClick={()=>guard(() => void openImport(), true)} disabled={busy || Boolean(versionId && !editable)}><Icon icon={Upload01Icon} size={16}/>{t('upload')}</Button>
          </header>
          <div className="min-h-0 flex-1 overflow-auto p-4 md:p-6">
            {sourceTab==='evidence'?<ModelSectionEditor section="sourceEvidence" model={model} editable={editable&&!busy} onChange={setModel}/>:detail?<><p className="mb-4 text-sm text-muted-foreground">查看实际 BOM 节点、取值和描述片段。完整导入与工程语义复核分别验收。</p><SourceDatasetBrowser versionId={versionId} revision={numberValue(objectValue(detail?.['version'])?.['revision'])} model={model} editable={editable&&!dirty&&!busy} onChanged={()=>loadLibrary(true)}/></>:<Empty text="上传超级 BOM 数据包，系统会自动准备首版草稿。"/>}
          </div>
        </section>
      </TabsContent>
    </Tabs>
    <FamilyDialog codePlaceholder={t('familyCodePlaceholder')} mode={familyDialog} form={form} setForm={setForm} onClose={() => setFamilyDialog(undefined)} onSubmit={async () => { const ok = await act(familyDialog === 'edit' ? 'update_super_bom_family' : 'create_super_bom_family', familyDialog === 'edit' ? { familyId: stringValue(managedFamily?.['id']) || familyId, familyName: form.familyName, description: form.description } : { familyCode: form.familyCode, familyName: form.familyName, description: form.description }); if (ok) { setFamilyDialog(undefined); if (familyDialog === 'create') { setPage('source'); setSourceTab('data') } } }}/>
    <Dialog open={importDialog} onOpenChange={setImportDialog}><DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"><DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle className="flex items-center gap-2"><Icon icon={FileSpreadsheetIcon} className="size-5"/>上传超级 BOM 数据</DialogTitle><DialogDescription>{t('packageImportHelp')}</DialogDescription></DialogHeader><div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><div className="grid min-w-0 max-w-full gap-4 px-4 pb-4 pt-1">
      <Field label="导入包"><Input type="file" accept=".sbom.zip,.zip" onChange={(event) => void inspectWorkbook(event.target.files?.[0])}/></Field>
      {inspecting && <div className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-sm text-muted-foreground"><Icon icon={Loading02Icon} className="size-4 animate-spin"/>正在校验字段、来源字节和结构…</div>}
      {importInspection && <WorkbookInspection value={importInspection}/>}
      <div className="rounded-lg border bg-muted/30 p-3 text-sm" data-testid="super-bom-import-target">
        <p className="font-medium">{t('importTarget')}：{stringValue(family?.['name'])} · {stringValue(family?.['code'])} / {stringValue(version?.['version'])}</p>
        <p className="mt-1 text-muted-foreground">{t('importTargetHelp')}</p>
      </div>
      {(!versionId || !editable) && <p className="text-sm text-muted-foreground">{t('importDraftRequired')}</p>}
      {(dirty || panelDirty) && <p className="text-sm text-muted-foreground">{t('importSaveFirst')}</p>}
      {importError && <ImportErrorAlert message={importError} onDismiss={() => setImportError('')} i18n={i18n}/>}
      <p className="text-sm text-muted-foreground">来源数据完整性校验与工程语义复核分开显示。完成复核后可发布。</p>
    </div></div><DialogFooter className="m-0 shrink-0 px-4 pb-4 pt-2"><Button variant="outline" onClick={() => setImportDialog(false)}>取消</Button><Button disabled={!importFile || !importInspection || inspecting || !versionId || !editable || dirty || panelDirty || busy} onClick={() => void importWorkbook()}>{busy && <Icon icon={Loading02Icon} className="size-4 animate-spin"/>}上传并导入</Button></DialogFooter></DialogContent></Dialog>
    <Dialog open={versionDialog} onOpenChange={setVersionDialog}>
      <DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{renumberVersion ? '调整版本号' : '新建超级 BOM 修订'}</DialogTitle><DialogDescription>{stringValue(managedFamily?.['name'])} · 版本号由系统分配。</DialogDescription></DialogHeader>
        <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><div className="grid min-w-0 max-w-full gap-4 px-4 pb-4 pt-1">
          <Field label="修订方式"><Select value={form.upgrade ?? 'minor'} onValueChange={upgrade => setForm({...form, upgrade: upgrade as 'minor' | 'major'})}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="minor">常规修订</SelectItem><SelectItem value="major">大版本升级</SelectItem></SelectContent></Select></Field>
          <div className="rounded-md border bg-muted/30 p-3 text-sm"><p>预计版本号：<strong>{stringValue(objectValue(managedFamily?.['numbering'])?.[form.upgrade ?? 'minor']) || '1.0'}</strong></p><p className="mt-1 text-muted-foreground">历史最高已发布版本：{stringValue(objectValue(managedFamily?.['numbering'])?.['highestPublished']) || '暂无'}。保存时自动分配可用编号。</p></div>
          {renumberVersion ? <p className="text-sm text-muted-foreground">当前草稿 {stringValue(managedVersion?.['version'])} 将使用新的编号，发布前仍需完成基线和内容校验。</p> : <>
            <Field label="变更说明"><Textarea value={form.changeSummary ?? ''} onChange={e => setForm({...form, changeSummary:e.target.value})}/></Field>
            <Field label="基准版本"><Select value={form.baseVersionId || '__empty__'} onValueChange={v => setForm({...form, baseVersionId:v === '__empty__' ? '' : v})}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="__empty__">空白模型</SelectItem>{objectArray(managedFamily?.['versions']).map(v => <SelectItem key={stringValue(v['id'])} value={stringValue(v['id'])}>{stringValue(v['version'])} · {statusText(stringValue(v['status']))}</SelectItem>)}</SelectContent></Select></Field>
          </>}
        </div></div>
        <DialogFooter className="m-0 shrink-0 px-4 pb-4 pt-2"><Button variant="outline" onClick={() => setVersionDialog(false)}>取消</Button><Button disabled={busy} onClick={() => void act(renumberVersion ? 'renumber_super_bom_draft' : 'create_super_bom_draft', renumberVersion ? {versionId:stringValue(managedVersion?.['id']), upgrade:form.upgrade ?? 'minor', expectedRevision:numberValue(managedVersion?.['revision'])} : {familyId:stringValue(managedFamily?.['id']), upgrade:form.upgrade ?? 'minor', baseVersionId:form.baseVersionId, changeSummary:form.changeSummary}).then(ok => ok && setVersionDialog(false))}>{renumberVersion ? '分配新编号' : '创建草稿'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
    <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>放弃尚未保存的修改？</AlertDialogTitle><AlertDialogDescription>当前编辑内容尚未保存，切换后会丢失。可以取消并先保存。</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>继续编辑</AlertDialogCancel><AlertDialogAction onClick={()=>{setPanelDirty(false);setDiscardOpen(false);pendingNavigation.current()}}>放弃并继续</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    <AlertDialog open={Boolean(confirm)} onOpenChange={open=>!open&&setConfirm(undefined)}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{confirm==='publish'?'发布当前版本？':confirm==='delete'?'删除草稿？':confirm==='delete-family'?'删除空产品族？':managedFamily?.['status']==='active'?'停用产品族？':'启用产品族？'}</AlertDialogTitle><AlertDialogDescription>{confirm==='publish'?`${family?.['name']} / ${version?.['version']}：发布后模型冻结，并成为当前生效版本；原生效版本将被替代。`:confirm==='delete'?`${managedFamily?.['name']} / ${managedVersion?.['version']}：删除草稿及其内容，来源版本和被引用的版本受保护。`:confirm==='delete-family'?`${managedFamily?.['name']}：仅在没有任何版本或来源数据时允许删除。`:`${managedFamily?.['name']}：状态变化保留全部历史版本。`}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>取消</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={()=>{const action=confirm;setConfirm(undefined);if(action==='publish')void act('publish_super_bom_version',{versionId,expectedRevision:numberValue(version?.['revision'])});else if(action==='delete')void act('delete_super_bom_draft',{versionId:stringValue(managedVersion?.['id']),expectedRevision:numberValue(managedVersion?.['revision'])});else if(action==='delete-family')void act('delete_super_bom_family',{familyId:stringValue(managedFamily?.['id'])});else void act('set_super_bom_family_status',{familyId:stringValue(managedFamily?.['id']),familyStatus:managedFamily?.['status']==='active'?'inactive':'active'})}}>确认</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </main>
}

function FamilyDialog({ mode, form, setForm, onClose, onSubmit, codePlaceholder }: { codePlaceholder: string; mode?: 'create'|'edit'; form: FamilyForm; setForm: (value: FamilyForm) => void; onClose: () => void; onSubmit: () => void }) { return <Dialog open={Boolean(mode)} onOpenChange={(open) => !open && onClose()}><DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl"><DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{mode === 'edit' ? '编辑产品族' : '新建产品族'}</DialogTitle><DialogDescription>产品族承载一组可版本化的超级 BOM 模型。</DialogDescription></DialogHeader><div className="min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><div className="grid min-w-0 gap-4 px-4 pb-4 pt-1">{mode === 'create' && <Field label="产品族编码"><Input aria-label="产品族编码" value={form.familyCode ?? ''} onChange={(e) => setForm({ ...form, familyCode: e.target.value })} placeholder={codePlaceholder}/></Field>}<Field label="产品族名称"><Input aria-label="产品族名称" value={form.familyName ?? ''} onChange={(e) => setForm({ ...form, familyName: e.target.value })}/></Field><Field label="说明"><Textarea aria-label="产品族说明" value={form.description ?? ''} onChange={(e) => setForm({ ...form, description: e.target.value })}/></Field></div></div><DialogFooter className="m-0 shrink-0 px-4 pb-4 pt-2"><Button variant="outline" onClick={onClose}>取消</Button><Button onClick={onSubmit}>保存</Button></DialogFooter></DialogContent></Dialog> }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <div className="grid gap-1.5"><Label>{label}</Label>{children}</div> }
function Label({ children }: { children: React.ReactNode }) { return <label className="text-sm font-medium leading-none">{children}</label> }
function Status({ value }: { value: string }) { const ok = value === 'active' || value === 'published'; return <Badge variant="outline" className={ok ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/20' : ''}>{statusText(value)}</Badge> }
function statusText(value: string) { return ({ active: '启用', inactive: '停用', draft: '草稿', published: '已发布', superseded: '已被替代（冻结执行可用）', retired: '已退役' } as Record<string,string>)[value] ?? value }
function WorkbookInspection({ value }: { value: JsonObject }) { const counts = objectValue(value['counts']); return <div className="rounded-lg border border-emerald-300/60 bg-emerald-50/70 p-3 text-sm dark:bg-emerald-950/20"><div className="flex items-center justify-between gap-3"><strong className="text-emerald-800 dark:text-emerald-300">已读取导入包说明</strong><Badge variant="outline">{stringValue(value['sourceFileName'])}</Badge></div><div className="mt-2 grid grid-cols-5 gap-2 text-center text-xs"><span>字段 <b>{numberValue(counts?.['sourceFields'])}</b></span><span>特征 <b>{numberValue(counts?.['featureDefinitions'])}</b></span><span>配置 <b>{numberValue(counts?.['configurations'])}</b></span><span>节点 <b>{numberValue(counts?.['nodes'])}</b></span><span>物料 <b>{numberValue(counts?.['componentMaterials'])}</b></span></div></div> }
function Empty({ text }: { text: string }) { return <div className="grid min-h-[320px] place-items-center text-sm text-muted-foreground"><div className="text-center"><Icon icon={BoxesIcon} className="mx-auto mb-3 size-8"/><p>{text}</p></div></div> }
function State({ text }: { text: string }) { return <div className="grid min-h-[720px] place-items-center bg-background text-muted-foreground"><div className="flex items-center gap-2"><Icon icon={Loading02Icon} className="size-5 animate-spin"/>{text}</div></div> }
function message(value: unknown) { return value instanceof Error ? value.message : '操作失败' }
async function downloadWorkspaceFile(url: string, fileName: string) { let downloadUrl = url; let objectUrl = ''; try { const response = await fetch(url, { credentials: 'include' }); if (response.ok) { objectUrl = URL.createObjectURL(await response.blob()); downloadUrl = objectUrl } } catch { /* 顶层导航仍可携带宿主授权 cookie。 */ } const link = document.createElement('a'); link.href = downloadUrl; link.download = fileName; link.rel = 'noopener noreferrer'; link.target = '_blank'; document.body.appendChild(link); link.click(); link.remove(); if (objectUrl) window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000) }

const root = document.getElementById('root')
if (!root) throw new Error('Remote view root element is missing')
createRoot(root).render(<App/>)
