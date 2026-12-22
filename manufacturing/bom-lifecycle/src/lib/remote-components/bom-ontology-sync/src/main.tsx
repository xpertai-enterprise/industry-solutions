import { ModuleIdentityIcon } from '../../shared/module-identity-icon'
import { ONTOLOGY_SYNC_ICON } from '../../../ui/module-icons'
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  Alert02Icon,
  CheckmarkCircle02Icon,
  CloudOffIcon,
  CloudUploadIcon,
  Download01Icon,
  FileCodeIcon,
  HistoryIcon,
  Loading02Icon,
  RefreshCwIcon,
  ShieldCheckIcon
} from '@hugeicons/core-free-icons'
import {
  Icon,
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, Badge, Button, Card, CardContent,
  CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow
} from '@xpert-ai/plugin-shadcn-ui'
import '../../shared/workbench.css'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'

function App() {
  const [ready, setReady] = React.useState(false)
  const [busy, setBusy] = React.useState('')
  const [error, setError] = React.useState('')
  const [data, setData] = React.useState<JsonObject>()
  const [syncOpen, setSyncOpen] = React.useState(false)
  const refreshRef = React.useRef<() => Promise<void>>(async () => undefined)
  const definition = objectValue(data?.['definition'])
  const target = objectValue(data?.['target'])
  const status = objectValue(target?.['status'])
  const counts = objectValue(data?.['counts'])
  const runs = objectArray(data?.['syncRuns'])
  const state = stringValue(status?.['state']) || 'unconfigured'
  const isCurrent = state === 'current'
  const requiresOverwrite = Boolean(status?.['definitionId']) && !isCurrent

  const load = React.useCallback(async () => {
    setBusy('refresh'); setError('')
    try {
      const response = await remoteBridge.requestData({ parameters: { table: 'ontology_sync' } })
      setData(objectValue(response['item']))
    } catch (cause) { setError(message(cause)) } finally { setBusy(''); remoteBridge.resize() }
  }, [])
  refreshRef.current = load

  React.useEffect(() => {
    const offInit = remoteBridge.onInit(() => setReady(true))
    const offEvent = remoteBridge.onHostEvent(() => void refreshRef.current())
    remoteBridge.ready()
    return () => { offInit(); offEvent() }
  }, [])
  React.useEffect(() => { if (ready) void load() }, [ready, load])

  const sync = async () => {
    setSyncOpen(false); setBusy('sync'); setError('')
    try {
      const response = await remoteBridge.executeAction('sync_bom_ontology_definition', { confirmOverwrite: requiresOverwrite })
      if (response['success'] !== true) throw new Error(stringValue(response['message']) || '同步失败')
      remoteBridge.notify('success', stringValue(response['message']) || 'BOM 本体已同步')
      await load()
    } catch (cause) { const text = message(cause); setError(text); remoteBridge.notify('error', text) } finally { setBusy('') }
  }

  const download = async (format: 'rdfxml' | 'turtle') => {
    setBusy(format); setError('')
    try {
      const response = await remoteBridge.executeAction('export_bom_ontology_template', { format })
      if (response['success'] !== true) throw new Error(stringValue(response['message']) || '模板生成失败')
      const artifact = objectValue(objectValue(response['data'])?.['artifact'])
      const content = stringValue(artifact?.['content'])
      const fileName = stringValue(artifact?.['fileName'])
      const mediaType = stringValue(artifact?.['mediaType'])
      if (!content || !fileName || !mediaType) throw new Error('本体模板制品不可用')
      try {
        const result = await remoteBridge.invokeClientCommand('workbench.file.download', { content, fileName, mediaType })
        if (result['success'] === false && stringValue(result['code']) !== 'unsupported') throw new Error(stringValue(result['message']) || '下载失败')
        if (result['success'] === false) downloadText(content, fileName, mediaType)
      } catch { downloadText(content, fileName, mediaType) }
      remoteBridge.notify('success', `${fileName} 已下载`)
    } catch (cause) { const text = message(cause); setError(text); remoteBridge.notify('error', text) } finally { setBusy('') }
  }

  if (!ready || !data) return <State text="正在加载 BOM 本体定义…" />
  return <main className="min-h-screen bg-background p-4 text-foreground md:p-6">
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div><div className="flex items-center gap-2"><ModuleIdentityIcon icon={ONTOLOGY_SYNC_ICON} /><h1 className="text-2xl font-semibold tracking-tight">BOM 本体管理</h1><Status state={state}/></div><p className="mt-1 text-sm text-muted-foreground">复用原 BOM 插件的固定语义清单；不在界面中任意编辑本体 JSON。</p></div>
      <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => void load()} disabled={Boolean(busy)}><Icon icon={RefreshCwIcon} className={`size-4 ${busy === 'refresh' ? 'animate-spin' : ''}`}/>刷新</Button><Button onClick={() => requiresOverwrite ? setSyncOpen(true) : void sync()} disabled={Boolean(busy) || isCurrent || state === 'disabled' || state === 'unconfigured' || state === 'publishing'}>{busy === 'sync' ? <Icon icon={Loading02Icon} className="size-4 animate-spin"/> : isCurrent ? <Icon icon={CheckmarkCircle02Icon} className="size-4"/> : <Icon icon={CloudUploadIcon} className="size-4"/>}{isCurrent ? '已是最新版本' : status?.['definitionId'] ? '同步到 Data-Xpert' : '导入到 Data-Xpert'}</Button></div>
    </header>
    {error && <div className="mb-4 flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"><Icon icon={Alert02Icon} className="size-4"/>{error}</div>}
    <section className="mb-4 grid gap-3 md:grid-cols-4">
      <Metric label="模板状态" value={statusLabel(state)} hint={`本地 R${numberValue(definition?.['revision'])} · ${stringValue(status?.['semanticVersion'])}`} ok={isCurrent}/>
      <Metric label="Data-Xpert 连接" value={target?.['enabled'] === false ? '未启用' : target?.['configured'] === true ? '已配置' : '待配置'} hint={target?.['enabled'] === false ? '插件配置 ontologySystemEnabled=false' : stringValue(target?.['apiBaseUrl']) || '请配置 dataXpertApiBaseUrl'} ok={target?.['enabled'] === false ? false : target?.['configured'] === true}/>
      <Metric label="实体 / 关系 / 动作" value={`${numberValue(counts?.['entityTypes'])} / ${numberValue(counts?.['relationTypes'])} / ${numberValue(counts?.['actionTypes'])}`} hint="与原 BOM 插件 1.1.1 清单一致" ok/>
      <Metric label="最近同步" value={runs.length ? runStatusLabel(stringValue(runs[0]?.['status'])) : '尚未执行'} hint={runs.length ? stringValue(runs[0]?.['semanticVersion']) : '—'} ok={stringValue(runs[0]?.['status']) === 'succeeded'}/>
    </section>
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(380px,.7fr)]">
      <div className="grid gap-4">
        <Card><CardHeader><CardTitle className="flex items-center gap-2"><Icon icon={ShieldCheckIcon} className="size-4"/>受控语义定义</CardTitle><CardDescription>定义由插件代码清单维护；每次升级必须提升语义版本，运行时只负责同步和发布。</CardDescription></CardHeader><CardContent>
          <dl className="grid gap-4 md:grid-cols-2"><Detail label="Resource ID" value={stringValue(status?.['resourceId'])}/><Detail label="语义版本" value={stringValue(status?.['semanticVersion'])}/><Detail label="当前已发布版本" value={stringValue(status?.['currentSemanticVersion']) || '—'}/><Detail label="Base IRI" value={stringValue(status?.['baseIri'])}/></dl>
          <div className="mt-5 rounded-lg border bg-muted/30 p-4 text-sm text-muted-foreground"><strong className="text-foreground">同步顺序：</strong> resolve-reference → 查询/创建 definition → 覆盖 draft → validate → publish。已存在同一语义版本时不会重复发布。</div>
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="flex items-center gap-2"><Icon icon={FileCodeIcon} className="size-4"/>可移植本体模板</CardTitle><CardDescription>与 Data-Xpert 同步使用同一份清单，可用于评审、审计与迁移。</CardDescription></CardHeader><CardContent className="flex flex-wrap gap-2"><Button variant="outline" disabled={Boolean(busy)} onClick={() => void download('rdfxml')}><Icon icon={Download01Icon} className="size-4"/>下载 OWL（RDF/XML）</Button><Button variant="outline" disabled={Boolean(busy)} onClick={() => void download('turtle')}><Icon icon={Download01Icon} className="size-4"/>下载 Turtle</Button></CardContent></Card>
      </div>
      <Card><CardHeader><CardTitle className="flex items-center gap-2"><Icon icon={HistoryIcon} className="size-4"/>同步记录</CardTitle><CardDescription>保留来源 revision、目标版本和错误信息。</CardDescription></CardHeader><CardContent><div className="max-h-[610px] overflow-auto"><Table><TableHeader><TableRow><TableHead>时间</TableHead><TableHead>版本</TableHead><TableHead>状态</TableHead></TableRow></TableHeader><TableBody>{runs.map((run) => <React.Fragment key={stringValue(run['id'])}><TableRow><TableCell className="whitespace-nowrap text-xs">{dateText(stringValue(run['createdAt']))}</TableCell><TableCell><code className="text-xs">{stringValue(run['semanticVersion'])}</code><div className="text-xs text-muted-foreground">R{numberValue(run['sourceRevision'])}</div></TableCell><TableCell><Badge variant="outline">{runStatusLabel(stringValue(run['status']))}</Badge></TableCell></TableRow>{stringValue(run['errorMessage']) && <TableRow><TableCell colSpan={3} className="bg-muted/40 text-xs text-muted-foreground">{stringValue(run['errorMessage'])}</TableCell></TableRow>}</React.Fragment>)}</TableBody></Table>{!runs.length && <p className="py-12 text-center text-sm text-muted-foreground">尚无同步记录</p>}</div></CardContent></Card>
    </div>
    <AlertDialog open={syncOpen} onOpenChange={setSyncOpen}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>覆盖当前未发布草稿并发布？</AlertDialogTitle><AlertDialogDescription>历史已发布版本会保留；系统将以代码内的固定清单覆盖 Data-Xpert 当前草稿，校验后发布 {stringValue(status?.['semanticVersion'])}。</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>取消</AlertDialogCancel><AlertDialogAction onClick={() => void sync()}>覆盖并发布</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
  </main>
}

function Metric({ label, value, hint, ok }: { label: string; value: string; hint: string; ok?: boolean }) { return <Card><CardContent className="pt-5"><div className="flex items-center justify-between text-xs text-muted-foreground"><span>{label}</span>{ok ? <Icon icon={CheckmarkCircle02Icon} className="size-4 text-emerald-600"/> : <Icon icon={CloudOffIcon} className="size-4 text-amber-600"/>}</div><div className="mt-2 text-lg font-semibold">{value}</div><p className="mt-1 truncate text-xs text-muted-foreground" title={hint}>{hint}</p></CardContent></Card> }
function Detail({ label, value }: { label: string; value: string }) { return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 truncate font-mono text-sm" title={value}>{value || '—'}</dd></div> }
function Status({ state }: { state: string }) { return <Badge variant="outline">{statusLabel(state)}</Badge> }
function State({ text }: { text: string }) { return <div className="grid min-h-[720px] place-items-center bg-background text-muted-foreground"><div className="flex items-center gap-2"><Icon icon={Loading02Icon} className="size-5 animate-spin"/>{text}</div></div> }
function statusLabel(value: string) { return ({ current: '已是最新', missing: '尚未导入', draft: '仅有草稿', outdated: '有版本可更新', publishing: '发布中', failed: '发布失败', unconfigured: '未配置 Data-Xpert', disabled: '本体系统未启用' } as Record<string,string>)[value] ?? value }
function runStatusLabel(value: string) { return ({ succeeded: '成功', failed: '失败', pending: '执行中', configuration_required: '待配置', disabled: '未启用' } as Record<string,string>)[value] ?? value }
function dateText(value: string) { return value ? new Date(value).toLocaleString('zh-CN') : '—' }
function message(value: unknown) { return value instanceof Error ? value.message : '操作失败' }
function downloadText(content: string, fileName: string, mediaType: string) { const url = URL.createObjectURL(new Blob([content], { type: mediaType })); const link = document.createElement('a'); link.href = url; link.download = fileName; link.click(); URL.revokeObjectURL(url) }

const root = document.getElementById('root')
if (!root) throw new Error('Remote view root element is missing')
createRoot(root).render(<App/>)
