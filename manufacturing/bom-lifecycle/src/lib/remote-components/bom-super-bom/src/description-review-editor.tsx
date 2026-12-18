import { superBomFieldLabel } from '../../../domain/super-bom-labels'
import { ownerLabel } from './model-labels'
import { actionResponseMessage } from './extraction-rule-view'
import * as React from 'react'
import { Button, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from '@xpert-ai/plugin-shadcn-ui'
import { objectArray, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
const labels: Record<string, string> = { candidate: '候选特征', unprocessed: '待处理', formatting: '排版字符', structured: '已结构化', identifier: '标识映射', ordinary: '普通说明' }
export function DescriptionReviewEditor({ row, model, versionId, datasetId, revision, editable, onChanged, onDirty }: { row: JsonObject; model: JsonObject; versionId: string; datasetId: string; revision: number; editable: boolean; onChanged: () => Promise<void>; onDirty?: (dirty:boolean)=>void }) {
  const [fragments, setFragments] = React.useState(objectArray(row['fragments']))
  const [objectClassRef, setClass] = React.useState(stringValue(row['objectClassRef']))
  const [componentRoleRef, setRole] = React.useState(stringValue(row['componentRoleRef']))
  const [splitPoints, setSplitPoints] = React.useState<Record<number, string>>({})
  const [note, setNote] = React.useState(''), [error, setError] = React.useState(''), [busy, setBusy] = React.useState(false)
  React.useEffect(()=>{onDirty?.(JSON.stringify(fragments)!==JSON.stringify(objectArray(row['fragments'])) || objectClassRef!==stringValue(row['objectClassRef']) || componentRoleRef!==stringValue(row['componentRoleRef']) || Boolean(note))},[fragments,objectClassRef,componentRoleRef,note,row,onDirty])
  const assignments = objectArray(model["featureAssignments"])
  const definitions = objectArray(model['featureDefinitions'])
  const patch = (index: number, change: JsonObject) => setFragments(items => items.map((item, i) => i === index ? { ...item, ...change } : item))
  const split = (index: number) => {
    const fragment = fragments[index], point = Number(splitPoints[index]), start = Number(fragment['start']), end = Number(fragment['end'])
    if (!Number.isInteger(point) || point <= start || point >= end) return
    const text = stringValue(fragment['text'])
    setFragments(items => [...items.slice(0,index), { start, end: point, text: text.slice(0,point-start), status: 'unprocessed' }, { start: point, end, text: text.slice(point-start), status: 'unprocessed' }, ...items.slice(index+1)])
    setSplitPoints({})
  }
  const save = async (complete: boolean) => {
    setBusy(true); setError('')
    try { const response = await remoteBridge.executeAction('review_super_bom_description', { versionId, datasetId, expectedRevision: revision, descriptionKey: row['key'], fragments: fragments.map(fragment => {
      const definition = definitions.find(d => d['key'] === fragment['definitionRef'])
      return definition?.['valueType'] === 'number' && fragment['value'] !== undefined && String(fragment['value']).trim() ? { ...fragment, value: Number(fragment['value']) } : fragment
    }),
      objectClassRef, ...(componentRoleRef ? { componentRoleRef } : {}), note, complete }); if (response['success'] !== true) throw new Error(actionResponseMessage(response, '操作失败')); onDirty?.(false); await onChanged() }
    catch (cause) { setError(String(cause)) } finally { setBusy(false) }
  }
  return <div className="grid gap-3">
    <p className="break-words rounded-md bg-muted p-3 text-sm">{stringValue(row['text'])}</p>
    <p className="text-xs text-muted-foreground">同文出现 {String(row['occurrenceCount'])} 次。本次复核同时更新所有出现位置。类别候选：{superBomFieldLabel('classCandidate', stringValue(row['classCandidate'])) || '未识别'}；角色候选：{superBomFieldLabel('roleCandidate', stringValue(row['roleCandidate'])) || '未识别'}。</p>
    <Button variant="outline" disabled={!editable} onClick={() => setFragments(items => items.map(item => item['status'] === 'candidate' ? { ...item, status: 'structured' } : item))}>确认本段已识别候选</Button>
    <div className="grid max-h-[50vh] gap-3 overflow-y-auto p-1">{fragments.map((fragment, index) => <div key={index} className="grid gap-2 rounded-md border p-3">
      <p className="break-all text-sm"><span className="mr-2 text-muted-foreground">{String(fragment['start'])}–{String(fragment['end'])}</span>{stringValue(fragment['text'])}</p>
      <Select disabled={!editable} value={stringValue(fragment['status'])} onValueChange={status => patch(index, { status })}><SelectTrigger aria-label="片段处理结果"><SelectValue/></SelectTrigger><SelectContent>{Object.entries(labels).map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}</SelectContent></Select>
      {['candidate', 'structured', 'identifier'].includes(stringValue(fragment['status'])) && <><Select disabled={!editable} value={stringValue(fragment['assignmentRef']) || stringValue(fragment['definitionRef'])} onValueChange={assignmentRef => patch(index, { assignmentRef, definitionRef: assignments.find(a => a['key'] === assignmentRef)?.['definitionRef'] })}><SelectTrigger aria-label="目标特征"><SelectValue placeholder="选择特征定义"/></SelectTrigger><SelectContent>{assignments.map(assignment => <SelectItem key={stringValue(assignment['key'])} value={stringValue(assignment['key'])}>{stringValue(definitions.find(d => d['key'] === assignment['definitionRef'])?.['name'])} · {ownerLabel(assignment, model)}</SelectItem>)}</SelectContent></Select><Input aria-label="规范值" disabled={!editable} value={String(fragment['value'] ?? '')} onChange={event => patch(index, { value: event.target.value })}/><Input aria-label="单位" disabled={!editable} placeholder="单位（未定义时留空）" value={stringValue(fragment['unit'])} onChange={event => patch(index, { unit: event.target.value })}/></>}
      {editable && Number(fragment['end']) - Number(fragment['start']) > 1 && <div className="flex gap-2"><Input aria-label="拆分字符位置" type="number" min={Number(fragment['start']) + 1} max={Number(fragment['end']) - 1} value={splitPoints[index] ?? ''} onChange={event => setSplitPoints(points => ({ ...points, [index]: event.target.value }))} placeholder="拆分位置"/><Button variant="outline" onClick={() => split(index)}>拆分片段</Button></div>}
      {fragment['status'] === 'ordinary' && <Input aria-label="普通说明认定依据" disabled={!editable} value={stringValue(fragment['reason'])} onChange={event => patch(index, { reason: event.target.value })} placeholder="工程师认定依据（必填）"/>}
    </div>)}</div>
    <label className="grid gap-1 text-sm">对象类别<Select disabled={!editable} value={objectClassRef} onValueChange={setClass}><SelectTrigger><SelectValue placeholder="选择已定义的类别"/></SelectTrigger><SelectContent>{objectArray(model['objectClasses']).map(item => <SelectItem key={stringValue(item['key'])} value={stringValue(item['key'])}>{stringValue(item['name'])}</SelectItem>)}</SelectContent></Select></label>
    <label className="grid gap-1 text-sm">组件角色（可选）<Select disabled={!editable} value={componentRoleRef || '__none'} onValueChange={value => setRole(value === '__none' ? '' : value)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="__none">不指定使用角色</SelectItem>{objectArray(model['componentRoles']).map(item => <SelectItem key={stringValue(item['key'])} value={stringValue(item['key'])}>{stringValue(item['name'])}</SelectItem>)}</SelectContent></Select></label>
    <label className="grid gap-1 text-sm">复核依据<Textarea disabled={!editable} value={note} onChange={event => setNote(event.target.value)} placeholder="说明依据、源文本截断或不确定之处"/></label>
    {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap gap-2"><Button disabled={!editable || busy || !objectClassRef || !note.trim()} variant="outline" onClick={() => void save(false)}>保存处理中</Button><Button disabled={!editable || busy || (!objectClassRef || objectClassRef === 'source_object') || !note.trim() || fragments.some(f => ['candidate', 'unprocessed'].includes(stringValue(f['status'])))} onClick={() => void save(true)}>确认完成复核</Button></div>
  </div>
}
