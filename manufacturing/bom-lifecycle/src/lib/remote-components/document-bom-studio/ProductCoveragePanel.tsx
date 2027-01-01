import * as React from 'react'
import { Button, Checkbox, Input, Label, Textarea } from '@xpert-ai/plugin-shadcn-ui'
import { z } from 'zod/v3'
import { productScopePageSchema, type ProductScopePage, type ProductScopeReview, type ProductCoverageSummary } from '../../document-bom/runtime/product-identification-contracts'
import { remoteBridge, type JsonObject } from '../bom-lifecycle-flow/src/bridge'
import type { StudioI18n } from './i18n'

function reviewReason(reason: string, i18n: StudioI18n) {
  switch (reason) {
    case 'product_columns_ambiguous': return i18n.t('productColumnsAmbiguous')
    case 'product_quantity_ambiguous': return i18n.t('productQuantityAmbiguous')
    case 'product_unit_missing':
    case 'product_unit_invalid': return i18n.t('productUnitUnclear')
    default: return reason
  }
}

export function ProductCoveragePanel({ caseId, coverage, i18n, disabled, onSave, onCorrect, correctingDisabled, canRetry }: {
  caseId: string; coverage: ProductCoverageSummary | null; i18n: StudioI18n; disabled: boolean;
  canRetry?: boolean
  onSave: (review: ProductScopeReview) => Promise<boolean>
  onCorrect?: (rowId: string, revision: number, product: JsonObject) => Promise<boolean>; correctingDisabled?: boolean
}) {
  const [open, setOpen] = React.useState(false), [page, setPage] = React.useState(1)
  const [data, setData] = React.useState<ProductScopePage | null>(null), [review, setReview] = React.useState<ProductScopeReview | null>(null)
  const [error, setError] = React.useState('')
  const [editing, setEditing] = React.useState<ProductScopePage['rows'][number]>()
  const [refresh, setRefresh] = React.useState(0)
  React.useEffect(() => {
    if (!open) return
    let cancelled = false
    void remoteBridge.requestData({ selectionId: caseId, page, pageSize: 20, parameters: { table: 'product_scope' } }).then(raw => {
      const value = z.object({ item: productScopePageSchema }).parse(raw).item
      if (cancelled) return
      setData(value)
      setReview(previous => previous?.fingerprint === value.summary.fingerprint ? previous : value.review ?? { fingerprint: value.summary.fingerprint, excludedRowIds: [], excludedTableIds: [], reviewedSourceIds: [], reason: '' })
      setError('')
    }).catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : i18n.t('error')) })
    return () => { cancelled = true }
  }, [open, page, caseId, coverage?.fingerprint, coverage?.assignedRows, coverage?.reviewRows, refresh])
  const toggle = (key: 'excludedTableIds' | 'excludedRowIds' | 'reviewedSourceIds' | 'excludedFragmentIds', id: string, checked: boolean) => setReview(previous => previous ? { ...previous, [key]: checked ? [...new Set([...(previous[key] ?? []), id])] : (previous[key] ?? []).filter(value => value !== id) } : previous)
  return <section className="space-y-2 border-b pb-3 text-sm" data-testid="product-coverage">
    <p role="status">{coverage?.mode === 'rows' ? i18n.t('productCoverageProgress', { assigned: coverage.assignedRows, total: coverage.totalRows, excluded: coverage.excludedRows, pending: coverage.pendingRows }) : coverage?.canConfirm ? i18n.t('productCoverageReady') : i18n.t('productCoverageUnknown')}</p>
    {coverage && coverage.reviewRows > 0 && <p className="text-amber-700">
      {i18n.t('productRowsInReview', { count: coverage.reviewRows })}{' '}
      {coverage.nextAction === 'read_next_batch' && coverage.automaticRows > 0 && i18n.t('productRowsRemaining', { count: coverage.automaticRows })}
      {canRetry && coverage.pendingRows === coverage.reviewRows && i18n.t('productRetryReview')}
    </p>}
    {coverage?.status === 'needs_attention' && <p className="text-muted-foreground">{i18n.t('productCoverageNeedsReview')}</p>}
    {coverage?.blockers.includes('product_unit_invalid') && <p role="alert" className="text-destructive">{i18n.t('productUnitInvalid')}</p>}
    <Button variant="link" className="h-auto px-0" onClick={() => setOpen(value => !value)} aria-expanded={open}>{i18n.t('productScopeDetails')}</Button>
    {open && <div className="space-y-3">
      <p className="text-xs text-muted-foreground">{i18n.t('productScopeHelp')}</p>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {data && review && <>
        <div className="grid gap-2">{data.tables.map(table => <label key={table.tableId} className="flex items-start gap-2">
          <Checkbox disabled={disabled || table.assigned} checked={review.excludedTableIds.includes(table.tableId)} onCheckedChange={checked => toggle('excludedTableIds', table.tableId, checked === true)} />
          <span>{i18n.t('productScopeExcludeTable', { count: table.rowCount })} · {table.sourceName}<span className="block text-xs text-muted-foreground">{table.headers.join(' / ')}</span></span>
        </label>)}</div>
        {data.sources.map(source => <label className="flex gap-2" key={source.id}><Checkbox disabled={disabled} checked={review.reviewedSourceIds.includes(source.id)} onCheckedChange={checked => toggle('reviewedSourceIds', source.id, checked === true)} />{i18n.t('productScopeReviewedSource', { name: source.name })}</label>)}
        {data.fragments.map(fragment => <div key={fragment.fragmentId} className="min-w-0 space-y-2 border-b pb-3" data-testid="product-scope-fragment">
          <p className="break-words font-medium">{fragment.sourceName}{fragment.page ? ` · ${i18n.t('productScopePage', { page: fragment.page })}` : ''}</p>
          <p className="text-muted-foreground">{i18n.t(fragmentReasonLabels[fragment.reason])}</p>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded border p-2 text-xs">{fragment.excerpt}</pre>
          {fragment.truncated && <p className="text-xs text-muted-foreground">{i18n.t('productScopeExcerptTruncated')}</p>}
          <label className="flex items-start gap-2"><Checkbox disabled={disabled} checked={review.excludedFragmentIds?.includes(fragment.fragmentId) ?? false} onCheckedChange={checked => toggle('excludedFragmentIds', fragment.fragmentId, checked === true)} />{i18n.t('productScopeExcludeFragment')}</label>
        </div>)}
        <div className="grid gap-2">{data.rows.map(row => <div key={row.rowId} className="space-y-2 border-b pb-2">
          <label className="flex items-start gap-2"><Checkbox disabled={disabled || row.assigned || review.excludedTableIds.includes(row.tableId)} checked={review.excludedRowIds.includes(row.rowId)} onCheckedChange={checked => toggle('excludedRowIds', row.rowId, checked === true)} />
          <span className="min-w-0 break-words">{i18n.t('productScopeExcludeRow', { line: row.lineNo })} · {row.cells.join(' / ')}</span></label>
          {row.status === 'review' && <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-amber-700">待人工处理{row.reason ? ` · ${reviewReason(row.reason, i18n)}` : ''}</span>{onCorrect && row.revision && <Button variant="outline" size="sm" disabled={correctingDisabled} onClick={() => setEditing(row)}>校正这一行</Button>}</div>}
          {editing?.rowId === row.rowId && onCorrect && <form className="grid min-w-0 grid-cols-1 gap-3 rounded-lg border p-4 sm:grid-cols-2" onSubmit={event => {
            event.preventDefault()
            const values = new FormData(event.currentTarget), value = (key: string) => String(values.get(key) ?? '').trim()
            void onCorrect(editing.rowId, editing.revision!, { name: value('name'), model: value('model'), orderQuantity: Number(value('quantity')), unit: value('unit'), ...(value('equipmentTag') ? { equipmentTag: value('equipmentTag') } : {}) }).then(ok => { if (ok) { setEditing(undefined); setRefresh(value => value + 1) } })
          }}>
            <p className="text-xs text-muted-foreground sm:col-span-2">只修改这一行。来源依据由系统保留，保存冲突时输入不会清空。</p>
            <Label className="grid gap-2">产品名称<Input name="name" required /></Label><Label className="grid gap-2">产品型号<Input name="model" required /></Label>
            <Label className="grid gap-2">订购数量<Input name="quantity" type="number" step="any" min="0" required /></Label><Label className="grid gap-2">单位<Input name="unit" required /></Label>
            <Label className="grid gap-2">设备位号（可选）<Input name="equipmentTag" /></Label><div className="flex items-end gap-2"><Button disabled={correctingDisabled}>保存这一行</Button><Button type="button" variant="ghost" onClick={() => setEditing(undefined)}>取消</Button></div>
          </form>}
        </div>)}</div>
        <div className="flex gap-2"><Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>{i18n.t('productScopePrevious')}</Button><Button size="sm" variant="outline" disabled={page * data.pageSize >= data.total} onClick={() => setPage(p => p + 1)}>{i18n.t('productScopeNext')}</Button></div>
        <label className="grid gap-1">{i18n.t('productScopeReason')}<Textarea maxLength={1000} disabled={disabled} value={review.reason} onChange={e => setReview({ ...review, reason: e.target.value })} /></label>
        <Button disabled={disabled || review.reason.trim().length < 5} onClick={() => { void onSave(review).then(ok => { if (ok) setOpen(false) }) }}>{i18n.t('productScopeSave')}</Button>
      </>}
    </div>}
  </section>
}

const fragmentReasonLabels = {
  table_fragment_without_header: 'productScopeMissingHeader',
  ordinal_conflict: 'productScopeOrdinalConflict',
  product_row_not_projected: 'productScopeUnprojectedRow',
} as const
