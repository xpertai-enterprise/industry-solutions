import { studioSourceTextSchema } from '../../document-bom/runtime/studio-read-contracts'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import { PbomReferenceFields } from './PbomReferenceFields'
import * as React from 'react'
import { Button, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioRuntime } from '../../document-bom/runtime/ui-contracts'
import { documentJsonSchema, type DocumentEvidence, type DocumentChangeIntent } from '../../document-bom/runtime/contracts'
import type { StudioI18n } from './i18n'
import type { JsonObject } from '../bom-lifecycle-flow/src/bridge'

export function Field({ name, title, defaultValue = '', type = 'text', required = true }: { name: string; title: string; defaultValue?: string; type?: string; required?: boolean }) {
  return <Label className="grid min-w-0 max-w-full gap-2 text-sm">{title}<Input className="min-w-0 max-w-full" name={name} type={type} step={type === 'number' ? 'any' : undefined} defaultValue={defaultValue} required={required} /></Label>
}

const intentLabels: Record<DocumentChangeIntent['type'], string> = {
  update_root_attribute: '更新成品属性', update_component_attribute: '更新组件属性', update_quantity: '更新单套用量',
  add_component: '增加组件', replace_component: '替换组件', remove_component: '删除组件', move_component: '移动组件'
}
const optionalTextFields = ['targetNodeKey', 'targetMaterialNo', 'parentNodeKey', 'featureKey', 'materialNo', 'materialName', 'unit'] as const
const displayValue = (value: unknown) => value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value)

export function EditForm({ kind, caseId, runtime, product, busy, onSave, i18n }: {
  kind: 'product' | 'feature' | 'material' | 'intent' | 'case'; caseId: string; runtime: StudioRuntime;
  product?: StudioRuntime['products'][number]; busy: boolean; i18n: StudioI18n;
  onSave: (key: string, values: JsonObject, caseAction?: boolean) => void
}) {
  const [editVersion] = React.useState(() => ({ productRevision: product?.revision, rowRevision: product?.intakeRowRevision }))
  const [sourceId, setSourceId] = React.useState(product?.input.sourceReferences[0]?.sourceId ?? runtime.sources[0]?.id ?? '')
  const sourceMetadata = runtime.sources.find((item) => item.id === sourceId)
  const [sourcePage, setSourcePage] = React.useState(1)
  const [sourceText, setSourceText] = React.useState<ReturnType<typeof studioSourceTextSchema.parse>>()
  const source = sourceMetadata ? { ...sourceMetadata, chunks: sourceMetadata.chunks.length ? sourceMetadata.chunks : sourceText?.sourceId === sourceId && sourceText.revision === sourceMetadata.revision ? sourceText.chunks : [] } : undefined
  const [chunkId, setChunkId] = React.useState(product?.input.sourceReferences[0]?.chunkId ?? '')
  const chunk = source?.chunks.find((item) => item.id === chunkId) ?? source?.chunks[0]
  const [featureKey, setFeatureKey] = React.useState(product?.featureContract[0]?.key ?? '')
  const feature = product?.featureContract.find((item) => item.key === featureKey)
  const [requestId, setRequestId] = React.useState(product?.materialRequests.find((item) => item.status !== 'coded')?.id ?? '')
  const [intentId, setIntentId] = React.useState('new')
  const intent = product?.changeIntents.find((item) => item.id === intentId)
  const [intentType, setIntentType] = React.useState<DocumentChangeIntent['type']>('update_quantity')
  const [localError, setLocalError] = React.useState('')
  const [removeReason, setRemoveReason] = React.useState('')
  React.useEffect(() => {
    if (kind === 'material' || !sourceMetadata?.revision || sourceMetadata.chunks.length) return
    let cancelled = false
    void remoteBridge.requestData({ selectionId: caseId, page: sourcePage, parameters: { table: 'studio_source_text', sourceId, revision: sourceMetadata.revision, ...(sourcePage === 1 && chunkId ? { chunkId } : {}) } }).then(response => { if (!cancelled) setSourceText(studioSourceTextSchema.parse(response['item'])) }).catch(reason => { if (!cancelled) setLocalError(reason instanceof Error ? reason.message : '来源分块加载失败') })
    return () => { cancelled = true }
  }, [caseId, sourceId, sourceMetadata?.revision, sourcePage, kind])
  const readValue = (value: string) => {
    if (!value) return undefined
    try { return documentJsonSchema.parse(JSON.parse(value)) } catch { return value }
  }
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setLocalError('')
    const form = new FormData(event.currentTarget)
    const value = (key: string) => String(form.get(key) ?? '').trim()
    if (kind === 'material') {
      onSave('resolve_material', { requestId, materialNo: value('materialNo'), ...(value('externalReceipt') ? { externalReceipt: value('externalReceipt') } : {}) })
      return
    }
    if (!source?.revision || !chunk || !value('quote') || !chunk.text.includes(value('quote'))) {
      setLocalError('请从所选来源分块复制准确的证据原文。'); return
    }
    const evidence: DocumentEvidence = { sourceId, sourceRevision: source.revision, chunkId: chunk.id, ...(chunk.page ? { page: chunk.page } : {}), quote: value('quote') }
    if (kind === 'product') {
      onSave('upsert_product', {
        ...(product ? { productLineId: product.id, expectedRevision: editVersion.productRevision,
          ...(editVersion.rowRevision !== undefined ? { expectedRowRevision: editVersion.rowRevision } : {}) } : {}),
        product: { lineNo: value('lineNo'), name: value('name'), model: value('model'), orderQuantity: Number(value('quantity')), unit: value('unit'),
          ...(value('equipmentTag') ? { equipmentTag: value('equipmentTag') } : {}),
          ...(product?.input.rawExtraction ? { rawExtraction: product.input.rawExtraction } : {}),
          sourceReferences: [...(product?.input.sourceReferences.filter((item) => item.sourceId !== sourceId || item.chunkId !== chunk.id) ?? []), evidence],
          ...(value('bomNumber') ? { specifiedBom: { itemNumber: value('bomNumber'), ...(value('bomVersion') ? { version: value('bomVersion') } : {}) } } : {})
        }
      }, true)
    } else if (kind === 'intent') {
      const newValue = readValue(value('newValue')); const oldValue = readValue(value('oldValue'))
      const entry: DocumentChangeIntent = {
        id: intent?.id ?? crypto.randomUUID(), type: intentType, evidence: [evidence],
        ...(newValue !== undefined ? { newValue } : {}), ...(oldValue !== undefined ? { oldValue } : {}),
        ...(value('quantity') ? { quantity: Number(value('quantity')) } : {})
      }
      for (const key of optionalTextFields) if (value(key)) entry[key] = value(key)
      onSave('put_change_intent', { intent: entry })
    } else {
      let parsed = readValue(value('value')) ?? ''
      if (feature?.valueType === 'number') parsed = Number(value('value'))
      if (feature?.valueType === 'boolean' && !['true', 'false'].includes(value('value'))) { setLocalError('布尔属性只能填写 true 或 false。'); return }
      if (feature?.valueType === 'multi_enum' && (!Array.isArray(parsed) || parsed.some((item) => typeof item !== 'string'))) { setLocalError('多选属性请填写字符串数组，例如 ["A", "B"]。'); return }
      if (['string', 'enum'].includes(feature?.valueType ?? '')) parsed = value('value')
      onSave('put_feature', { observation: { featureKey, value: parsed, unit: feature?.unit ?? '', confidence: 1, evidence: [evidence] } })
    }
  }
  const selectIntent = (id: string) => {
    setIntentId(id)
    const selected = product?.changeIntents.find((item) => item.id === id)
    setIntentType(selected?.type ?? 'update_quantity')
    if (selected?.evidence[0]) { setSourceId(selected.evidence[0].sourceId); setChunkId(selected.evidence[0].chunkId) }
  }
  return <form className="studio-edit-form grid min-w-0 w-full max-w-full grid-cols-1 gap-4 [&>*]:min-w-0 [&>*]:max-w-full" onSubmit={submit}>
    {kind === 'product' && <>
      <div className="grid grid-cols-2 gap-3"><Label className="grid gap-2">来源产品行号<Input name="lineNo" defaultValue={product?.input.lineNo} readOnly={Boolean(product)} required /></Label><Field name="model" title="产品型号" defaultValue={product?.input.model} /></div>
      <Field name="name" title="产品名称" defaultValue={product?.input.name} />
      <div className="grid grid-cols-2 gap-3"><Field name="quantity" title="订单数量" type="number" defaultValue={product?.input.orderQuantity != null ? String(product.input.orderQuantity) : ''} /><Field name="unit" title="单位" defaultValue={product?.input.unit ?? 'EA'} /></div>
      <Field name="equipmentTag" title={i18n.t('equipmentTag')} required={false} defaultValue={product?.input.equipmentTag} />
      <p className="text-xs text-muted-foreground">{i18n.t('equipmentTagHint')}</p>
      <PbomReferenceFields caseId={caseId} productLineId={product?.id} initial={product?.input.specifiedBom} busy={busy} />
    </>}
    {kind === 'feature' && <>
      <Select value={featureKey} onValueChange={setFeatureKey}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{product?.featureContract.map((item) => <SelectItem key={item.key} value={item.key}>{item.name} · {item.key}</SelectItem>)}</SelectContent></Select>
      <Field key={featureKey} name="value" title={`属性值 · ${feature?.valueType ?? ''} ${feature?.unit ?? ''}`} type={feature?.valueType === 'number' ? 'number' : 'text'} defaultValue={displayValue(product?.observations.find((item) => item.featureKey === featureKey)?.value)} />
    </>}
    {kind === 'intent' && <>
      <Select value={intentId} onValueChange={selectIntent}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="new">补充有来源依据的变更条款</SelectItem>{product?.changeIntents.map((item) => <SelectItem key={item.id} value={item.id}>{intentLabels[item.type]} · {item.targetMaterialNo ?? item.targetNodeKey ?? item.featureKey}</SelectItem>)}</SelectContent></Select>
      <Select value={intentType} onValueChange={(value) => setIntentType(value as DocumentChangeIntent['type'])}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{Object.entries(intentLabels).map(([key, title]) => <SelectItem key={key} value={key}>{title}</SelectItem>)}</SelectContent></Select>
      <div key={intentId} className="grid grid-cols-2 gap-3">
        <Field name="targetMaterialNo" title="目标物料号" required={false} defaultValue={intent?.targetMaterialNo} />
        <Field name="targetNodeKey" title="目标节点键（多处同料时填写）" required={false} defaultValue={intent?.targetNodeKey} />
        <Field name="parentNodeKey" title="父节点键（增加／移动）" required={false} defaultValue={intent?.parentNodeKey} />
        <Field name="featureKey" title="属性键（更新属性）" required={false} defaultValue={intent?.featureKey} />
        <Field name="oldValue" title="原值（可选核验）" required={false} defaultValue={displayValue(intent?.oldValue)} />
        <Field name="newValue" title="新值（属性／用量）" required={false} defaultValue={displayValue(intent?.newValue)} />
        <Field name="materialName" title="新增／替换物料名称" required={false} defaultValue={intent?.materialName} />
        <Field name="materialNo" title="正式物料号（未编码留空）" required={false} defaultValue={intent?.materialNo} />
        <Field name="quantity" title="新增／替换用量" type="number" required={false} defaultValue={displayValue(intent?.quantity)} />
        <Field name="unit" title="单位" required={false} defaultValue={intent?.unit} />
      </div>
      <p className="text-xs text-muted-foreground">只填写当前操作需要的字段。结构目标在匹配后按实际参考树解析；保存后需重新生成并审核变更评估。</p>
      {intent && runtime.permissions.includes('remove_change_intent') && <div className="space-y-2 rounded-lg border p-3"><Input value={removeReason} onChange={(event) => setRemoveReason(event.target.value)} placeholder="撤回误识别条款的原因" /><Button type="button" variant="outline" disabled={busy || !removeReason.trim()} onClick={() => onSave('remove_change_intent', { intentId: intent.id, reason: removeReason.trim() })}>撤回此条款并记录原因</Button></div>}
    </>}
    {kind === 'material' ? <>
      <Select value={requestId} onValueChange={setRequestId}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{product?.materialRequests.filter((item) => item.status !== 'coded').map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select>
      <Field name="materialNo" title="正式物料号" /><Field name="externalReceipt" title="外部编码回执（物料尚未入库时必填）" required={false} />
    </> : <>
      <Select value={sourceId} onValueChange={(id) => { setSourceId(id); setChunkId(''); setSourcePage(1); setSourceText(undefined) }}><SelectTrigger title={source?.name}><SelectValue placeholder="选择证据文件" /></SelectTrigger><SelectContent>{runtime.sources.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select>
      <Select value={chunk?.id ?? ''} onValueChange={setChunkId}><SelectTrigger><SelectValue placeholder="选择证据位置" /></SelectTrigger><SelectContent>{source?.chunks.map((item, index) => <SelectItem key={item.id} value={item.id}>{item.page ? `第 ${item.page} 页` : `分块 ${index + 1}`} · {item.text.slice(0, 45)}</SelectItem>)}</SelectContent></Select>
      {sourceText?.sourceId === sourceId && <div className="flex items-center gap-2"><Button type="button" variant="outline" size="sm" disabled={sourceText.page <= 1} onClick={() => { setChunkId(''); setSourcePage(sourceText.page - 1) }}>上一页分块</Button><span className="text-xs">共 {sourceText.total} 个分块</span><Button type="button" variant="outline" size="sm" disabled={sourceText.page * sourceText.pageSize >= sourceText.total} onClick={() => { setChunkId(''); setSourcePage(sourceText.page + 1) }}>下一页分块</Button></div>}
      <p className="max-h-40 max-w-full overflow-x-hidden overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted p-3 text-xs leading-6 [overflow-wrap:anywhere]">{chunk?.text}</p>
      <Label className="grid min-w-0 max-w-full gap-2">引用原文<Textarea className="min-w-0 max-w-full resize-y whitespace-pre-wrap [overflow-wrap:anywhere]" key={`${intentId}:${sourceId}:${chunk?.id}`} name="quote" required defaultValue={(kind === 'product' ? product?.input.sourceReferences : intent?.evidence)?.find((item) => item.sourceId === sourceId && item.chunkId === chunk?.id)?.quote} placeholder="复制与当前产品、属性或条款对应的准确原文" /></Label>
    </>}
    {localError && <p role="alert" className="text-sm text-destructive">{localError}</p>}
    <Button disabled={busy}>{kind === 'material' ? '确认登记' : '保存证据化草稿'}</Button>
  </form>
}
