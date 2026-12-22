import { combinedPbomExecutions } from '../../../domain/pbom-execution-summary'
import { type createPbomLibraryI18n } from './i18n'
import * as React from 'react'
import {
  Alert02Icon,
  ArrowRight02Icon,
  DatabaseIcon,
  InfoIcon,
  ListChecksIcon,
  Loading02Icon,
  PieChart01Icon,
  RefreshCwIcon,
  Search01Icon
} from '@hugeicons/core-free-icons'
import { Icon, type IconSvgElement, Button, Badge, Select, SelectTrigger, SelectValue, SelectContent, SelectItem, Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from '@xpert-ai/plugin-shadcn-ui'
import { remoteBridge, objectValue, objectArray, numberValue, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'

const origins = [
  { key: 'imported', title: '来源系统已有值', description: '同步或工作簿导入的结构化值', color: 'var(--pbom-imported)' },
  { key: 'agent', title: 'Agent 识别', description: '明确标记为 Agent 提取的已保存值', color: 'var(--pbom-agent)' },
  { key: 'manual', title: '人工补充', description: '用户补充并保存的特征值', color: 'var(--pbom-manual)' },
  { key: 'missing', title: '待补齐', description: '清单中尚无有效值的特征', color: 'var(--pbom-missing)' }
]
const count = (value: JsonObject | undefined, key: string) => numberValue(value?.[key])
const format = (value: number) => value.toLocaleString('zh-CN')
const percent = (value: number, total: number) => total ? `${(value / total * 100).toFixed(1)}%` : '—'
const strings = (value: JsonObject | undefined, key: string): string[] => Array.isArray(value?.[key]) ? value[key].filter((item): item is string => typeof item === 'string') : []

export interface OverviewViewState { source: string; family: string; showRows: boolean; missingOnly: boolean; page: number }
export function PbomOverviewPanel({ i18n, onLibrary, onOpen, initialState, onStateChange, refreshRevision = 0 }: { i18n: ReturnType<typeof createPbomLibraryI18n>; onLibrary: () => void; onOpen: (id: string) => void; initialState?: OverviewViewState; onStateChange: (state: OverviewViewState) => void; refreshRevision?: number }) {
  const [data, setData] = React.useState<JsonObject>()
  const [source, setSource] = React.useState(initialState?.source ?? ''), [family, setFamily] = React.useState(initialState?.family ?? '')
  const [showRows, setShowRows] = React.useState(initialState?.showRows ?? false), [missingOnly, setMissingOnly] = React.useState(initialState?.missingOnly ?? true)
  const [page, setPage] = React.useState(initialState?.page ?? 1), [refresh, setRefresh] = React.useState(0)
  const [loading, setLoading] = React.useState(true), [error, setError] = React.useState('')
  React.useEffect(() => { onStateChange({ source, family, showRows, missingOnly, page }) }, [source, family, showRows, missingOnly, page, onStateChange])
  const rowsRef = React.useRef<HTMLElement>(null)
  React.useEffect(() => { const unsubscribe = remoteBridge.onHostEvent(() => setRefresh(value => value + 1)); return () => { unsubscribe() } }, [])
  React.useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    void remoteBridge.requestData({ page, pageSize: 10, parameters: { table: 'overview', sourceSystem: source, productFamily: family, missingOnly: String(missingOnly) } }).then(response => {
      if (cancelled) return
      const item = objectValue(response['item'])
      if (!item || !objectValue(item['summary']) || !Array.isArray(item['families'])) throw new Error('总览数据暂不可用，请刷新重试')
      setData(item)
    }).catch(cause => { if (!cancelled) { setError(cause instanceof Error ? cause.message : '加载总览失败'); setData(undefined) } }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [source, family, page, missingOnly, refresh, refreshRevision])
  React.useEffect(() => { if (showRows && !loading) rowsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [showRows])
  const summary = objectValue(data?.['summary']), expected = count(summary, 'expected'), missing = count(summary, 'missing'), covered = expected - missing
  const segments = count(summary, 'other') ? [...origins.slice(0, 3), { key: 'other', title: '其他来源', description: '来源标记暂无法归类', color: 'var(--pbom-other)' }, origins[3]] : origins
  const openRows = (productFamily?: string, onlyMissing = true) => { if (productFamily !== undefined) setFamily(productFamily); setMissingOnly(onlyMissing); setPage(1); setShowRows(true); requestAnimationFrame(() => rowsRef.current?.scrollIntoView({ behavior: 'smooth' })) }
  return <div className="pbom-overview flex min-h-0 min-w-0 flex-1 flex-col" data-testid="pbom-overview">
    <div className="pbom-overview-toolbar" role="region" aria-label={i18n.t('toolbar.overviewFilters')} data-testid="pbom-overview-toolbar">
      <Filter label={i18n.t('toolbar.sourceSystem')} value={source} options={strings(data, 'sources')} placeholder={i18n.t('toolbar.allSystems')} onChange={value => { setSource(value); setPage(1) }}/>
      <Filter label={i18n.t('toolbar.productFamily')} value={family} options={strings(data, 'familyOptions')} placeholder={i18n.t('toolbar.allFamilies')} onChange={value => { setFamily(value); setPage(1) }}/>
      <span className="pbom-overview-timestamp text-xs text-muted-foreground">{data ? i18n.t('toolbar.updatedAt', { time: new Date(stringValue(data['generatedAt'])).toLocaleString(i18n.locale, { hour12: false }) }) : i18n.t('toolbar.currentRevisions')}{data?.['demo'] === true && <Badge variant="outline" className="ml-2">演示数据</Badge>}</span>
      <Button className="pbom-overview-action" disabled={loading || !data} title={i18n.t('toolbar.missingPboms')} aria-label={i18n.t('toolbar.missingPboms')} onClick={() => openRows()}><Icon icon={Search01Icon} className="size-4" aria-hidden="true"/><span className="pbom-overview-action-label">{i18n.t('toolbar.missingPboms')}</span></Button>
      <Button className="pbom-overview-action" variant="outline" disabled={loading} onClick={() => setRefresh(value => value + 1)} title={data ? i18n.t('toolbar.updatedAt', { time: new Date(stringValue(data['generatedAt'])).toLocaleString(i18n.locale, { hour12: false }) }) : i18n.t('toolbar.refreshOverview')} aria-label={i18n.t('toolbar.refreshOverview')}><Icon icon={RefreshCwIcon} className={`size-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true"/><span className="pbom-overview-action-label">{i18n.t('toolbar.refreshOverview')}</span></Button>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto p-4 md:p-6" aria-busy={loading}>
      {error ? <div role="alert" className="rounded-lg border border-destructive/30 p-6 text-sm text-destructive">{error}<Button variant="outline" className="ml-4" onClick={() => setRefresh(value => value + 1)}>重试</Button></div> : loading ? <div role="status" className="flex items-center justify-center gap-2 py-24 text-muted-foreground"><Icon icon={Loading02Icon} className="size-5 animate-spin"/>正在汇总当前组织的 PBOM 特征…</div> : data && <div className="space-y-5">
        <section aria-label="PBOM 指标" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Metric icon={DatabaseIcon} label="有效 PBOM" value={format(count(summary, 'roots'))} description="当前筛选范围内的启用修订"/>
          <Metric icon={ListChecksIcon} label="应有特征" value={format(expected)} description="按每份 PBOM 关联的特征清单累计"/>
          <Metric icon={PieChart01Icon} label="当前覆盖率" value={percent(covered, expected)} description={`已有值 ${format(covered)} / 应有 ${format(expected)}`} />
          <Metric icon={Alert02Icon} label="待补齐特征" value={format(missing)} description="尚无有效值的 PBOM × 特征项" warning/>
        </section>
        {!count(summary, 'roots') && <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{source || family ? '当前筛选下没有启用的 PBOM。请调整筛选条件。' : '尚无启用的 PBOM。前往 PBOM 明细导入或同步数据。'}<Button variant="link" onClick={onLibrary}>前往 PBOM 明细<Icon icon={ArrowRight02Icon} className="size-4"/></Button></div>}
        {(count(summary, 'unassessed') > 0 || count(summary, 'extra') > 0) && <div role="status" className="flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm"><Icon icon={InfoIcon} className="size-4 shrink-0 text-amber-600"/><span>{count(summary, 'unassessed') > 0 && `${count(summary, 'unassessed')} 份 PBOM 的关联定义不可用或特征清单为空，未纳入覆盖率。`}{count(summary, 'extra') > 0 && ` ${count(summary, 'extra')} 个清单外特征未计入应有特征及覆盖率。`}</span></div>}
        <section className="rounded-lg border p-5 md:p-6" aria-labelledby="coverage-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2"><div className="flex flex-wrap items-baseline gap-4"><h2 id="coverage-title" className="text-lg font-semibold">覆盖全景</h2><p className="text-sm text-muted-foreground">PBOM 特征结构化覆盖情况</p></div><p className="text-xs text-muted-foreground">按当前关联的超级 BOM 特征清单统计，包含选填特征。</p></div>
          <div className="my-7 flex flex-col gap-5 lg:flex-row lg:items-center"><div className="flex h-14 min-w-0 flex-1 overflow-hidden rounded-md bg-muted" role="img" aria-label={segments.map(segment => `${segment.title} ${count(summary, segment.key)}，${percent(count(summary, segment.key), expected)}`).join('；')}>
            {expected ? segments.map(segment => { const value = count(summary, segment.key); return value > 0 && <div key={segment.key} style={{ width: `${value / expected * 100}%`, background: segment.color }} className={`flex items-center justify-center overflow-hidden whitespace-nowrap text-sm font-semibold ${segment.key === 'imported' ? 'text-white' : 'text-slate-900'}`} title={`${segment.title}：${format(value)} (${percent(value, expected)})`}>{value / expected >= .065 ? <span className="hidden xl:inline">{format(value)} ({percent(value, expected)})</span> : ''}</div> }) : <span className="m-auto text-sm text-muted-foreground">暂无可评估特征</span>}
          </div><div className="shrink-0 border-l pl-6 lg:w-52"><p className="text-sm text-muted-foreground">当前覆盖率</p><p className="mt-1 text-4xl font-semibold tracking-tight text-teal-700 dark:text-teal-300">{percent(covered, expected)}</p><p className="mt-2 text-xs text-muted-foreground">已有值 {format(covered)} / {format(expected)}</p></div></div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{segments.map(segment => <div key={segment.key} className="flex items-start gap-3"><span className="mt-1 size-3 shrink-0 rounded-full" style={{ background: segment.color }}/><div><p className="text-sm font-semibold">{segment.title}</p><p className="mt-2 text-sm tabular-nums text-muted-foreground">{format(count(summary, segment.key))} ({percent(count(summary, segment.key), expected)})</p><p className="mt-1 text-xs text-muted-foreground">{segment.description}</p></div></div>)}</div>
        </section>
        <ExecutionMetrics data={combinedPbomExecutions(objectValue(data['executions']), objectValue(data['documentImports']))}/>
        <div className="grid items-start gap-5 xl:grid-cols-[1.15fr_1fr]">
          <section className="min-w-0 rounded-lg border p-5"><h2 className="text-lg font-semibold">按产品族对比</h2><p className="mt-1 mb-3 text-sm text-muted-foreground">比较已有值覆盖情况，定位特征缺口。</p><Table><TableHeader><TableRow><TableHead>产品族</TableHead><TableHead>PBOM 数量</TableHead><TableHead>来源覆盖</TableHead><TableHead>当前覆盖</TableHead><TableHead>缺失特征</TableHead><TableHead><span className="sr-only">操作</span></TableHead></TableRow></TableHeader><TableBody>{objectArray(data['families']).map(row => <TableRow key={stringValue(row['name'])}><TableCell className="max-w-48 break-words font-medium">{stringValue(row['name']) || '未标注产品族'}</TableCell><TableCell>{format(count(row, 'roots'))}</TableCell><TableCell>{percent(count(row, 'imported'), count(row, 'expected'))}</TableCell><TableCell>{percent(count(row, 'expected') - count(row, 'missing'), count(row, 'expected'))}</TableCell><TableCell>{format(count(row, 'missing'))}{count(row, 'unassessed') > 0 && <span className="block text-xs text-muted-foreground">{count(row, 'unassessed')} 份未评估</span>}</TableCell><TableCell><Button variant="ghost" size="sm" className="h-7 text-teal-700 dark:text-teal-300" onClick={() => openRows(stringValue(row['name']), false)} aria-label={`查看${stringValue(row['name'])} PBOM`}>查看<Icon icon={ArrowRight02Icon} className="size-3"/></Button></TableCell></TableRow>)}{!objectArray(data['families']).length && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">暂无产品族数据</TableCell></TableRow>}</TableBody></Table></section>
          <section className="rounded-lg border p-5"><div className="flex items-center gap-2"><h2 className="text-lg font-semibold">特征结构化示例</h2><Badge variant="outline">示例</Badge></div><p className="mt-1 text-sm text-muted-foreground">依据超级 BOM 的特征定义，将描述中的信息规范化。</p><div className="my-5 grid items-center gap-3 sm:grid-cols-[1fr_auto_1fr]"><div className="rounded-lg bg-muted/50 p-4"><p className="text-xs font-medium text-muted-foreground">原始描述</p><p className="mt-4 text-sm leading-7">汽车驱动电机，防护 IP54，额定功率 75kW。</p></div><Icon icon={ArrowRight02Icon} className="size-5 text-muted-foreground max-sm:rotate-90"/><div className="rounded-lg bg-teal-500/5 p-4"><p className="text-xs font-medium text-teal-700 dark:text-teal-300">结构化特征</p><dl className="mt-3 text-sm"><div className="flex justify-between gap-3 border-b py-2"><dt>防护等级</dt><dd>IP54</dd></div><div className="flex justify-between gap-3 pt-3"><dt>额定功率</dt><dd>75 kW</dd></div></dl></div></div><div className="flex items-start gap-2 rounded-md bg-amber-500/5 p-3 text-xs leading-6 text-muted-foreground"><Icon icon={InfoIcon} className="mt-1 size-4 shrink-0 text-amber-600"/><p>{count(summary, 'agent') ? 'Agent 数量仅统计带有明确提取来源的已保存值。' : '当前范围没有明确标记的 Agent 提取记录。'}上方示例用于说明结构化方式，不代表本库的提取结果。</p></div></section>
        </div>
        <p className="text-xs leading-6 text-muted-foreground">统计口径：以当前启用修订的已有值为准，0 和 false 均视为有效值；空值不计入覆盖。来源覆盖不是历史快照，覆盖率不代表提取准确率或业务校验通过率。</p>
        {showRows && <section ref={rowsRef} className="scroll-mt-4 rounded-lg border p-5" aria-label="PBOM 覆盖明细"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">{missingOnly ? '待补齐 PBOM' : 'PBOM 覆盖明细'} <span className="text-sm font-normal text-muted-foreground">{format(count(data, 'total'))} 份</span></h2><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={missingOnly} onChange={event => { setMissingOnly(event.target.checked); setPage(1) }}/>仅看待补齐</label></div><Table><TableHeader><TableRow><TableHead>物料号 / 名称</TableHead><TableHead>产品族</TableHead><TableHead>来源系统</TableHead><TableHead>已有 / 应有</TableHead><TableHead>缺失特征</TableHead><TableHead>操作</TableHead></TableRow></TableHeader><TableBody>{objectArray(data['items']).map(row => <TableRow key={stringValue(row['id'])}><TableCell><p className="font-medium">{stringValue(row['name'])}</p><code className="text-xs text-muted-foreground">{stringValue(row['itemNumber'])}</code></TableCell><TableCell>{stringValue(row['productFamily'])}</TableCell><TableCell>{stringValue(row['sourceSystem'])}</TableCell><TableCell>{row['assessed'] === true ? `${count(row, 'covered')} / ${count(row, 'expected')}` : '未评估'}</TableCell><TableCell className="max-w-sm whitespace-normal">{strings(row, 'missingNames').join('、') || '—'}</TableCell><TableCell><Button variant="outline" size="sm" onClick={() => onOpen(stringValue(row['id']))}>查看 PBOM<Icon icon={ArrowRight02Icon} className="size-3"/></Button></TableCell></TableRow>)}{!objectArray(data['items']).length && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">{missingOnly ? '当前范围没有待补齐项。' : '当前范围没有 PBOM。'}</TableCell></TableRow>}</TableBody></Table><div className="mt-4 flex items-center justify-end gap-3 text-sm"><Button variant="outline" size="sm" disabled={count(data, 'page') <= 1} onClick={() => setPage(count(data, 'page') - 1)}>上一页</Button><span>{count(data, 'page')} / {Math.max(1, Math.ceil(count(data, 'total') / (count(data, 'pageSize') || 10)))}</span><Button variant="outline" size="sm" disabled={count(data, 'page') * count(data, 'pageSize') >= count(data, 'total')} onClick={() => setPage(count(data, 'page') + 1)}>下一页</Button></div></section>}
      </div>}
    </div>
  </div>
}
function Filter({ label, value, options, placeholder, onChange }: { label: string; value: string; options: string[]; placeholder: string; onChange: (value: string) => void }) {
  return <div className="pbom-overview-filter" title={label}><Select value={value || '__all__'} onValueChange={next => onChange(next === '__all__' ? '' : next)}><SelectTrigger aria-label={label} className="h-9 w-full"><SelectValue placeholder={placeholder}/></SelectTrigger><SelectContent><SelectItem value="__all__">{placeholder}</SelectItem>{options.filter(Boolean).map(option => <SelectItem key={option} value={option}>{option}</SelectItem>)}</SelectContent></Select></div>
}
function Metric({ icon, label, value, description, warning }: { icon: IconSvgElement; label: string; value: string; description: string; warning?: boolean }) {
  return <div className="flex gap-4 rounded-lg border p-5"><div className={`flex size-11 shrink-0 items-center justify-center rounded-lg ${warning ? 'bg-amber-500/10 text-amber-600' : 'bg-teal-500/5 text-teal-700 dark:text-teal-300'}`}><Icon icon={icon} className="size-6"/></div><div className="min-w-0"><h2 className="text-sm font-semibold">{label}</h2><p className="mt-2 text-4xl font-semibold tracking-tight tabular-nums">{value}</p><p className="mt-3 text-xs leading-5 text-muted-foreground">{description}</p></div></div>
}

function ExecutionMetrics({ data }: { data?: JsonObject }) {
  const states = [{ key: 'queued', label: '排队中', color: 'bg-muted-foreground' }, { key: 'running', label: '运行中', color: 'bg-primary' }, { key: 'waiting', label: '等待补充', color: 'bg-amber-400' }, { key: 'succeeded', label: '已完成', color: 'bg-emerald-600' }, { key: 'failed', label: '失败', color: 'bg-destructive' }]
  const total = count(data, 'total')
  return <section aria-label="Agent 提取执行" className="rounded-lg border p-5"><div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-lg font-semibold">Agent 提取执行</h2><p className="mt-1 text-sm text-muted-foreground">统计当前范围内的提取任务；每个任务计一次，内部工具调用和重试不重复计数</p></div><div className="flex items-baseline gap-2"><strong className="text-3xl tabular-nums">{data ? format(total) : '—'}</strong><span className="text-sm text-muted-foreground">次执行</span></div></div>{data ? <><div className="my-4 flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={states.map(state => `${state.label} ${count(data, state.key)} 次`).join('；')}>{states.map(state => count(data, state.key) > 0 && <div key={state.key} className={state.color} style={{ width: `${count(data, state.key) / total * 100}%` }}/>)}</div><div className="grid grid-cols-2 gap-3 sm:grid-cols-5">{states.map(state => <div key={state.key} className="flex items-center gap-2 text-sm"><span className={`size-2 rounded-full ${state.color}`}/><span>{state.label}</span><strong className="ml-auto tabular-nums">{format(count(data, state.key))}</strong></div>)}</div><p className="mt-4 text-xs text-muted-foreground">{total ? '已完成表示提取结果已提交，可能为 0 项；执行次数不等于新增特征数量或识别准确率。' : '当前范围尚无提取执行记录。可在 PBOM 明细的匹配特征中发起提取。'}</p></> : <p className="mt-4 text-sm text-muted-foreground">执行统计暂不可用</p>}</section>
}
