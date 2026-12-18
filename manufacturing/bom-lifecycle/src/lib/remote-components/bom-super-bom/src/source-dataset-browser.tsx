import { superBomFieldLabel } from '../../../domain/super-bom-labels'
import { ownerReferenceLabel } from './model-labels'
import { actionResponseMessage } from './extraction-rule-view'
import { DescriptionReviewEditor } from './description-review-editor'
import * as React from 'react'
import { Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@xpert-ai/plugin-shadcn-ui'
import { remoteBridge, numberValue, objectArray, objectValue, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
const kinds = { configuration: '来源配置', node: '节点实例', material: '物料引用', value: '实际特征值', record: '原始记录', description: '描述复核', atomic_value: '描述原子特征', field: '字段映射' }
export function SourceDatasetBrowser({ versionId, revision, model, editable, onChanged }: { versionId: string; revision: number; model: JsonObject; editable: boolean; onChanged: () => Promise<void> }) {
  const [datasets, setDatasets] = React.useState<JsonObject[]>([])
  const [datasetId, setDatasetId] = React.useState('')
  const [kind, setKind] = React.useState<keyof typeof kinds>('configuration')
  const [configurationId, setConfigurationId] = React.useState('')
  const [state, setState] = React.useState('all')
  const [page, setPage] = React.useState(1)
  const [rows, setRows] = React.useState<JsonObject[]>([])
  const [total, setTotal] = React.useState(0)
  const [selected, setSelected] = React.useState<JsonObject>()
  const [error, setError] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  React.useEffect(() => { let active = true; setDatasetId(''); setSelected(undefined); setError('')
    void remoteBridge.requestData({ parameters: { table: 'source', versionId } }).then(data => { if (!active) return; const items = objectArray(data['items']); setDatasets(items); setDatasetId(stringValue(items[0]?.['id'])) }).catch(cause => active && setError(String(cause)))
    return () => { active = false }
  }, [versionId, revision])
  React.useEffect(() => { if (!datasetId) return; let active = true; setLoading(true); setError(''); setSelected(undefined)
    void remoteBridge.requestData({ parameters: { table: 'source', versionId, datasetId, kind, configurationId, state: state === 'all' ? '' : state, page: String(page), pageSize: '30' } }).then(data => { if (active) { setRows(objectArray(data['items'])); setTotal(numberValue(data['total'])) } }).catch(cause => active && setError(String(cause))).finally(() => active && setLoading(false))
    return () => { active = false }
  }, [versionId, datasetId, kind, configurationId, page, revision, state])
  const stateOptions = kind === 'node' ? [['negative_source_quantity','负数量'],['zero_source_quantity','零数量'],['positive','正数量']] : kind === 'description' ? [['review_required','待复核'],['reviewed','已复核']] : kind === 'value' || kind === 'atomic_value' ? [['missing','缺失'],['observed','来源实际值'],['derived','识别候选'],['confirmed','已确认']] : []
  const dataset = datasets.find(item => item['id'] === datasetId), summary = objectValue(dataset?.['summary']), counts = objectValue(summary?.['counts'])
  return <div className="grid gap-4">
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {!datasets.length ? <p className="py-10 text-center text-muted-foreground">当前版本尚未导入来源数据集。</p> : <>
      <div className="flex flex-wrap items-center gap-3"><label className="grid gap-1 text-sm">来源数据集<Select value={datasetId} onValueChange={id => { setDatasetId(id); setPage(1) }}><SelectTrigger className="w-64"><SelectValue/></SelectTrigger><SelectContent>{datasets.map(item => <SelectItem key={stringValue(item['id'])} value={stringValue(item['id'])}>{stringValue(item['sourceFileName'])}</SelectItem>)}</SelectContent></Select></label>
        <label className="grid gap-1 text-sm">数据类型<Select value={kind} onValueChange={value => { setKind(value as keyof typeof kinds); setState('all'); setPage(1); if (['material','description','field'].includes(value)) setConfigurationId('') }}><SelectTrigger className="w-44"><SelectValue/></SelectTrigger><SelectContent>{Object.entries(kinds).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select></label>
        <label className="grid gap-1 text-sm">配置 ID 筛选<Input disabled={['material','description','field'].includes(kind)} value={configurationId} onChange={event => { setConfigurationId(event.target.value); setPage(1) }} placeholder="全部配置"/></label>
        {stateOptions.length > 0 && <label className="grid gap-1 text-sm">状态<Select value={state} onValueChange={value => { setState(value); setPage(1) }}><SelectTrigger className="w-40"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">全部状态</SelectItem>{stateOptions.map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectContent></Select></label>}
      </div>
      {editable && summary?.['semanticInitialized'] === false && <Button disabled={loading} onClick={async () => { setLoading(true); try { const response = await remoteBridge.executeAction('prepare_super_bom_semantics', { versionId, datasetId, expectedRevision: revision }); if (response['success'] !== true) throw new Error(actionResponseMessage(response, '操作失败')); await onChanged() } catch (cause) { setError(String(cause)) } finally { setLoading(false) } }}>识别描述片段</Button>}
      <p className="text-sm">来源字节与字段校验：{summary?.['sourceIntegrity'] === 'verified' ? '通过' : '未通过'} · {numberValue(counts?.['sourceFields'])} 个字段 · {numberValue(counts?.['records'])} 条记录 · {numberValue(counts?.['configurations'])} 个配置 · 工程描述待复核 {numberValue(summary?.['pendingDescriptionTexts'])} 项</p>
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]"><div className="min-w-0 overflow-x-auto" aria-busy={loading}>
        <Table className="min-w-[480px]"><TableHeader><TableRow><TableHead>标识</TableHead><TableHead>对象 / 归属</TableHead><TableHead>取值 / 状态</TableHead><TableHead>查看</TableHead></TableRow></TableHeader><TableBody>{rows.map((row, index) => <TableRow key={stringValue(row['key']) || index}>
          <TableCell className="min-w-28 max-w-48 break-all"><span title={stringValue(row['key']) || stringValue(row['id'])} style={{ paddingLeft: kind === 'node' ? `${Math.max(0, numberValue(row['level']) - 1) * 12}px` : undefined }}>{kind === 'description' ? stringValue(row['textHash']).slice(0, 12) : stringValue(row['key']) || stringValue(row['id'])}</span></TableCell>
          <TableCell className="min-w-28 max-w-48 break-words">{kind === 'description' ? row['definitionRef'] === 'parent_specification_text' ? '父项描述' : '组件描述' : superBomFieldLabel('ownerKind', stringValue(row['ownerKind'])) || stringValue(row['materialNumber']) || stringValue(row['definitionRef']) || stringValue(objectValue(row['sourceIdentity'])?.['rootMaterial'])}<br/><span className="text-muted-foreground">{ownerReferenceLabel(row, model) || stringValue(row['description'])}</span></TableCell>
          <TableCell className="min-w-32 max-w-72 break-words">{kind === 'description' ? <><span className="line-clamp-3">{stringValue(row['text'])}</span><span className="text-xs text-muted-foreground">{row['status'] === 'reviewed' ? '已复核' : '待复核'}</span></> : row['value'] === null ? '缺失' : row['value'] !== undefined ? String(row['value']) : stringValue(row['quantityDecimal']) || stringValue(row['status']) || stringValue(row['text'])}</TableCell>
          <TableCell><Button size="sm" variant="ghost" onClick={() => setSelected(row)}>详情</Button>{kind === 'configuration' && <Button size="sm" variant="ghost" onClick={() => { setConfigurationId(stringValue(row['id'])); setKind('node'); setPage(1) }}>查看结构</Button>}</TableCell>
        </TableRow>)}</TableBody></Table>{!rows.length && !loading && <p className="p-8 text-center text-muted-foreground">没有匹配记录。</p>}
        <div className="mt-3 flex items-center gap-3"><Button size="sm" variant="outline" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>上一页</Button><span className="text-sm">{page} / {Math.max(1, Math.ceil(total / 30))} · {total} 条</span><Button size="sm" variant="outline" disabled={page * 30 >= total || loading} onClick={() => setPage(page + 1)}>下一页</Button></div>
      </div><aside className="min-w-0"><h3 className="mb-3 text-sm font-medium">来源与归属详情</h3>{selected && kind === 'description' ? <DescriptionReviewEditor key={stringValue(selected['key'])} row={selected} versionId={versionId} datasetId={datasetId} revision={revision} model={model} editable={editable} onChanged={onChanged}/> : selected ? <dl className="grid max-h-[65vh] gap-3 overflow-auto">{Object.entries(selected).map(([key, value]) => <div key={key}><dt className="text-xs text-muted-foreground">{key}</dt><dd className="whitespace-pre-wrap break-all text-sm">{typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value ?? '缺失')}</dd></div>)}</dl> : <p className="text-sm text-muted-foreground">选择记录查看完整来源字段、原始值与证据引用。</p>}</aside></div>
    </>}
  </div>
}
