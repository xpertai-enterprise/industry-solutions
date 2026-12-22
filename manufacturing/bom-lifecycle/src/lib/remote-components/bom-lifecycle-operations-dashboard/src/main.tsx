import { ModuleIdentityIcon } from '../../shared/module-identity-icon'
import { OPERATIONS_ANALYTICS_ICON } from '../../../ui/module-icons'
import * as React from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity01Icon,
  Alert02Icon,
  Clock03Icon,
  Download01Icon,
  Loading02Icon,
  RefreshCwIcon,
  SlidersHorizontalIcon,
  TrendingUpIcon
} from '@hugeicons/core-free-icons'
import { Icon, Badge, Button, Card, CardContent, CardHeader, CardTitle, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Input, ScrollArea, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@xpert-ai/plugin-shadcn-ui'
import '../../shared/workbench.css'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import {
  agentExecutionChart,
  backlogChart,
  blockersChart,
  ChartPanel,
  cycleChart,
  externalWaitChart,
  funnelChart,
  highRiskChart,
  laneRiskChart,
  nodeHeatmapChart,
  slaChart,
  trendChart
} from './charts'
import { createI18n, normalizeLocale, type Locale } from './i18n'

function App() {
  const [locale, setLocale] = React.useState<Locale>('zh-Hans')
  const [ready, setReady] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [tab, setTab] = React.useState<'balanced' | 'efficiency' | 'outcome'>('balanced')
  const [from, setFrom] = React.useState(dateInput(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)))
  const [to, setTo] = React.useState(dateInput(new Date()))
  const [caseType, setCaseType] = React.useState('all')
  const [templateKey, setTemplateKey] = React.useState('')
  const [customerCode, setCustomerCode] = React.useState('')
  const [productFamily, setProductFamily] = React.useState('')
  const [priority, setPriority] = React.useState('all')
  const [queue, setQueue] = React.useState('')
  const [dashboard, setDashboard] = React.useState<JsonObject>()
  const [drilldownOpen, setDrilldownOpen] = React.useState(false)
  const [drilldownTitle, setDrilldownTitle] = React.useState('')
  const [drilldown, setDrilldown] = React.useState<JsonObject[]>([])
  const refreshRef = React.useRef<() => Promise<void>>(async () => undefined)
  const i18n = React.useMemo(() => createI18n(locale), [locale])
  const queryRange = React.useMemo(() => ({ from: new Date(`${from}T00:00:00+08:00`).toISOString(), to: new Date(`${to}T23:59:59+08:00`).toISOString() }), [from, to])
  const filters = React.useMemo(() => ({
    ...queryRange,
    ...(caseType !== 'all' ? { caseType } : {}), ...(templateKey.trim() ? { templateKey: templateKey.trim() } : {}),
    ...(customerCode.trim() ? { customerCode: customerCode.trim() } : {}), ...(productFamily.trim() ? { productFamily: productFamily.trim() } : {}),
    ...(priority !== 'all' ? { priority } : {}), ...(queue.trim() ? { queue: queue.trim() } : {})
  }), [caseType, customerCode, priority, productFamily, queryRange, queue, templateKey])

  const load = React.useCallback(async () => {
    setBusy(true)
    try { const response = await remoteBridge.requestData({ parameters: { table: 'dashboard', ...filters } }); setDashboard(objectValue(response['item'])) }
    catch (error) { remoteBridge.notify('error', error instanceof Error ? error.message : 'operations_action_not_available') }
    finally { setBusy(false); remoteBridge.resize() }
  }, [filters])
  refreshRef.current = load
  React.useEffect(() => { const a = remoteBridge.onInit((init) => { const next = normalizeLocale(init.locale); document.documentElement.lang = next; setLocale(next); setReady(true) }); const b = remoteBridge.onHostEvent(() => void refreshRef.current()); remoteBridge.ready(); return () => { a(); b() } }, [])
  React.useEffect(() => { if (ready) void load() }, [ready])
  const refresh = async () => { setBusy(true); try { const response = await remoteBridge.executeAction('refresh_operations_projection', { changeSummary: '管理驾驶舱手动刷新运营投影' }); if (response['success'] !== true) throw new Error(stringValue(response['message'])); await load() } catch (error) { remoteBridge.notify('error', error instanceof Error ? error.message : 'operations_action_not_available') } finally { setBusy(false) } }
  const openDrilldown = async (metricKey: string, title: string) => {
    setDrilldownTitle(title); setDrilldownOpen(true)
    try { const response = await remoteBridge.requestData({ page: 1, pageSize: 100, parameters: { table: 'drilldown', metricKey, ...filters } }); setDrilldown(objectArray(response['items'])) }
    catch { setDrilldown([]) }
  }
  const exportCsv = async () => {
    setBusy(true)
    try {
      const response = await remoteBridge.executeAction('export_case_operations_csv', filters)
      if (response['success'] !== true) throw new Error(stringValue(response['message']))
      const file = objectValue(objectValue(response['data'])?.['file'])
      const grant = await remoteBridge.requestFileAccess(stringValue(file?.['fileKey']), 'operations-dashboard-csv', 'download')
      const link = document.createElement('a'); link.href = stringValue(grant['url']); link.download = stringValue(grant['fileName']) || 'operations-dashboard.csv'; link.target = '_blank'; link.rel = 'noopener noreferrer'; document.body.appendChild(link); link.click(); link.remove()
    } catch (error) { remoteBridge.notify('error', error instanceof Error ? error.message : 'operations_action_not_available') } finally { setBusy(false) }
  }
  if (!ready || (!dashboard && busy)) return <div className="grid min-h-[760px] place-items-center bg-background text-muted-foreground"><div className="flex items-center gap-2"><Icon icon={Loading02Icon} className="size-5 animate-spin"/>{i18n.t('loading')}</div></div>
  const summary = objectValue(dashboard?.['summary']); const projection = objectValue(dashboard?.['projection']); const placeholders = objectValue(dashboard?.['placeholders'])
  return <main className="min-h-screen bg-muted/20 text-foreground" data-testid="operations-dashboard-view">
    <header className="sticky top-0 z-20 border-b bg-background/95 px-4 py-4 backdrop-blur md:px-6"><div className="flex flex-wrap items-start justify-between gap-4"><div><div className="flex items-center gap-2"><ModuleIdentityIcon icon={OPERATIONS_ANALYTICS_ICON} /><h1 className="text-2xl font-semibold tracking-tight">{i18n.t('title')}</h1></div><p className="mt-1 text-sm text-muted-foreground">{i18n.t('subtitle')}</p></div><div className="flex flex-wrap items-end gap-2"><label className="grid gap-1 text-xs text-muted-foreground">{i18n.t('from')}<Input type="date" value={from} onChange={(event) => setFrom(event.target.value)}/></label><label className="grid gap-1 text-xs text-muted-foreground">{i18n.t('to')}<Input type="date" value={to} onChange={(event) => setTo(event.target.value)}/></label><Button variant="outline" disabled={busy} onClick={() => void exportCsv()}><Icon icon={Download01Icon} className="size-4"/>{i18n.t('export')}</Button><Button variant="outline" disabled={busy} onClick={() => void load()}><Icon icon={SlidersHorizontalIcon} className="size-4"/>{i18n.t('applyFilters')}</Button><Button disabled={busy} onClick={() => void refresh()}><Icon icon={RefreshCwIcon} className={busy ? 'size-4 animate-spin' : 'size-4'}/>{i18n.t('refresh')}</Button></div></div><div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><Badge variant="outline">{i18n.t('projection')} {i18n.date(projection?.['lastProjectedAt'])}</Badge><Badge variant={numberValue(projection?.['pendingEventCount']) ? 'secondary' : 'outline'}>{i18n.t('pending')} {numberValue(projection?.['pendingEventCount'])}</Badge></div></header>
    <div className="space-y-5 p-4 md:p-6"><nav className="flex flex-wrap gap-2">{(['balanced', 'efficiency', 'outcome'] as const).map((value) => <Button key={value} variant={tab === value ? 'default' : 'outline'} onClick={() => setTab(value)}>{i18n.t(value)}</Button>)}</nav>
      <section className="grid items-end gap-3 md:grid-cols-2 xl:grid-cols-6"><FilterSelect value={caseType} onChange={setCaseType} label={i18n.t('caseType')} options={['all', 'sales_inquiry', 'bom']} i18n={i18n}/><TextFilter label={i18n.t('template')} value={templateKey} onChange={setTemplateKey}/><TextFilter label={i18n.t('customer')} value={customerCode} onChange={setCustomerCode}/><TextFilter label={i18n.t('product')} value={productFamily} onChange={setProductFamily}/><FilterSelect value={priority} onChange={setPriority} label={i18n.t('priority')} options={['all', 'low', 'normal', 'high', 'critical']} i18n={i18n}/><TextFilter label={i18n.t('queue')} value={queue} onChange={setQueue}/></section>
      {tab === 'balanced' ? <Balanced dashboard={dashboard} summary={summary} i18n={i18n} onDrilldown={(key, title) => void openDrilldown(key, title)}/> : <Placeholder value={objectValue(placeholders?.[tab === 'efficiency' ? 'processEfficiency' : 'businessOutcome'])} i18n={i18n}/>} 
    </div>
    <Dialog open={drilldownOpen} onOpenChange={setDrilldownOpen}><DialogContent className="max-h-[88vh] max-w-5xl"><DialogHeader><DialogTitle>{i18n.t('drilldown')} · {drilldownTitle}</DialogTitle><DialogDescription>{i18n.t('subtitle')}</DialogDescription></DialogHeader><ScrollArea className="max-h-[64vh]"><Table><TableHeader><TableRow><TableHead>{i18n.t('caseNo')}</TableHead><TableHead>{i18n.t('status')}</TableHead><TableHead>{i18n.t('queue')}</TableHead><TableHead>{i18n.t('risk')}</TableHead><TableHead>{i18n.t('age')}</TableHead></TableRow></TableHeader><TableBody>{drilldown.map((row) => <TableRow key={stringValue(row['caseId'])}><TableCell><strong>{stringValue(row['caseNo'])}</strong><span className="block text-xs text-muted-foreground">{stringValue(row['title'])}</span></TableCell><TableCell>{stringValue(row['operationalStatus'])}</TableCell><TableCell className="max-w-64 break-words">{stringValue(row['responsibleAssistantQueue']) || '—'}</TableCell><TableCell><Badge variant={numberValue(row['overdueCount']) ? 'destructive' : 'outline'}>{i18n.t('overdue')} {numberValue(row['overdueCount'])}</Badge></TableCell><TableCell>{i18n.number(numberValue(row['ageMinutes']) / 1440)}d</TableCell></TableRow>)}</TableBody></Table>{!drilldown.length && <p className="py-12 text-center text-sm text-muted-foreground">{i18n.t('empty')}</p>}</ScrollArea></DialogContent></Dialog>
  </main>
}

function TextFilter({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) { return <label className="grid gap-1 text-xs text-muted-foreground"><span>{label}</span><Input className="h-9" value={value} onChange={(event) => onChange(event.target.value)} /></label> }
function FilterSelect({ label, value, onChange, options, i18n }: { label: string; value: string; onChange: (value: string) => void; options: string[]; i18n: ReturnType<typeof createI18n> }) { return <label className="grid gap-1 text-xs text-muted-foreground"><span>{label}</span><Select value={value} onValueChange={onChange}><SelectTrigger className="h-9"><SelectValue/></SelectTrigger><SelectContent>{options.map((option) => <SelectItem key={option} value={option}>{i18n.t(`filter.${option}` as never)}</SelectItem>)}</SelectContent></Select></label> }

function Balanced({ dashboard, summary, i18n, onDrilldown }: { dashboard?: JsonObject; summary?: JsonObject; i18n: ReturnType<typeof createI18n>; onDrilldown: (key: string, title: string) => void }) {
  const metrics = [{ key: 'active', icon: Activity01Icon, tone: 'positive' }, { key: 'paused', icon: Clock03Icon, tone: 'neutral' }, { key: 'blocked', icon: Alert02Icon, tone: 'warning' }, { key: 'externalWaiting', icon: Clock03Icon, tone: 'waiting' }, { key: 'completed', icon: TrendingUpIcon, tone: 'positive' }, { key: 'dueSoon', icon: Alert02Icon, tone: 'warning' }, { key: 'overdue', icon: Alert02Icon, tone: 'danger' }]
  const delta = objectValue(dashboard?.['summaryDelta'])
  const trend = trendChart(objectArray(dashboard?.['caseTrend']), i18n)
  const sla = slaChart(objectArray(dashboard?.['sla']), i18n)
  const cycle = cycleChart(objectValue(dashboard?.['cycleTime']), i18n)
  const backlog = backlogChart(objectArray(dashboard?.['backlogAge']), i18n)
  const laneRisk = laneRiskChart(objectArray(dashboard?.['laneRisk']), i18n)
  const bottleneck = nodeHeatmapChart(objectArray(dashboard?.['nodeHeatmap']), i18n)
  const funnel = funnelChart(objectArray(dashboard?.['funnel']), i18n)
  const blockers = blockersChart(objectArray(dashboard?.['blockerReasons']), i18n)
  const externalWait = externalWaitChart(numberValue(dashboard?.['externalWaitRatio']), i18n)
  const agent = agentExecutionChart(objectValue(dashboard?.['agentExecution']), i18n)
  const highRisk = highRiskChart(objectArray(dashboard?.['highRiskCases']), i18n)
  return <><section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">{metrics.map(({ key, icon, tone }) => <button type="button" key={key} data-tone={tone} className="operations-kpi cursor-pointer rounded-xl border p-4 text-left transition-colors duration-200 hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onDrilldown(key === 'externalWaiting' ? 'external_waiting' : camelMetric(key), i18n.t(key as never))}><div className="relative flex items-center justify-between"><span className="text-sm text-muted-foreground">{i18n.t(key as never)}</span><Icon icon={icon} className="size-4"/></div><strong className={key === 'overdue' ? 'relative mt-3 block text-3xl text-destructive' : 'relative mt-3 block text-3xl'}>{numberValue(summary?.[key])}</strong><span className="relative mt-1 block text-xs text-muted-foreground">{i18n.t('vsPrevious')} {signed(numberValue(delta?.[key]), i18n.locale)}</span></button>)}</section>
    <section className="grid gap-4 xl:grid-cols-2">
      <ChartPanel className="xl:col-span-2" title={i18n.t('trend')} description={i18n.t('trendDescription')} {...trend} i18n={i18n} height={320}/>
      <ChartPanel title={i18n.t('sla')} description={i18n.t('slaDescription')} {...sla} i18n={i18n}/>
      <ChartPanel title={i18n.t('cycle')} description={i18n.t('cycleDescription')} {...cycle} i18n={i18n}/>
      <ChartPanel title={i18n.t('backlog')} description={i18n.t('backlogDescription')} {...backlog} i18n={i18n}/>
      <ChartPanel title={i18n.t('blockers')} description={i18n.t('blockersDescription')} {...blockers} i18n={i18n}/>
      <ChartPanel className="xl:col-span-2" title={i18n.t('laneRisk')} description={i18n.t('laneRiskDescription')} {...laneRisk} i18n={i18n} height={320}/>
      <ChartPanel className="xl:col-span-2" title={i18n.t('bottleneck')} description={i18n.t('bottleneckDescription')} {...bottleneck} i18n={i18n} height={Math.max(320, Math.min(620, objectArray(dashboard?.['nodeHeatmap']).length * 30 + 100))}/>
      <ChartPanel title={i18n.t('funnel')} description={i18n.t('funnelDescription')} {...funnel} i18n={i18n} height={360}/>
      <ChartPanel title={i18n.t('agent')} description={i18n.t('agentDescription')} {...agent} i18n={i18n} height={360}/>
      <ChartPanel title={i18n.t('externalWaitRatio')} description={i18n.t('externalWaitDescription')} {...externalWait} i18n={i18n}/>
      <ChartPanel title={i18n.t('highRisk')} description={i18n.t('highRiskDescription')} {...highRisk} i18n={i18n} height={360}/>
    </section>
    <div className="flex justify-end"><Button variant="outline" onClick={() => onDrilldown('high_risk', i18n.t('highRisk'))}>{i18n.t('drilldown')}</Button></div>
  </>
}
function Placeholder({ value, i18n }: { value?: JsonObject; i18n: ReturnType<typeof createI18n> }) { return <div className="grid gap-4 lg:grid-cols-2"><Card><CardHeader><CardTitle>{i18n.t('plannedMetrics')}</CardTitle></CardHeader><CardContent><ul className="space-y-2 text-sm">{stringArray(value?.['metrics']).map((item) => <li key={item} className="rounded-lg border p-3">{item}</li>)}</ul></CardContent></Card><Card><CardHeader><CardTitle>{i18n.t('dataGaps')}</CardTitle></CardHeader><CardContent><p className="mb-3 text-sm text-muted-foreground">{i18n.t('noSimulation')}</p><ul className="space-y-2 text-sm">{stringArray(value?.['gaps']).map((item) => <li key={item} className="rounded-lg border p-3">{item}</li>)}</ul></CardContent></Card></div> }
function dateInput(value: Date) { return new Date(value.getTime() - value.getTimezoneOffset() * 60_000).toISOString().slice(0, 10) }
function signed(value: number, locale: Locale) { return new Intl.NumberFormat(locale, { signDisplay: 'always', maximumFractionDigits: 0 }).format(value) }
function camelMetric(value: string) { return value === 'dueSoon' ? 'due_soon' : value }
function stringArray(value: unknown) { return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [] }
const root = document.getElementById('root'); if (!root) throw new Error('Remote view root element is missing'); createRoot(root).render(<App />)
