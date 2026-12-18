import * as React from 'react'
import { z } from 'zod/v3'
import { Button } from '@xpert-ai/plugin-shadcn-ui'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import { checkResponse } from './action-failure'

const batchSchema = z.object({ status: z.enum(['idle', 'running', 'completed', 'cancelled', 'paused']), eligible: z.number().default(0), total: z.number(), pending: z.number(), running: z.number(), completed: z.number(), failed: z.number(), skipped: z.number(), page: z.number(), totalPages: z.number(), reason: z.string().nullish(), items: z.array(z.object({ productLineId: z.string(), lineNo: z.string().optional(), name: z.string().optional(), status: z.string(), reason: z.string().nullish() })).default([]) })

export function FeatureBatchControl({ caseId, revision, pipelineRoundId, onUpdated }: { caseId: string; revision: number; pipelineRoundId?: unknown; onUpdated: () => void }) {
  const [batch, setBatch] = React.useState<z.infer<typeof batchSchema>>()
  const [busy, setBusy] = React.useState(false), [error, setError] = React.useState('')
  const [page, setPage] = React.useState(1)
  const refresh = React.useCallback(async () => {
    const response = await remoteBridge.requestData({ selectionId: caseId, parameters: { table: 'feature_batch_status', page } })
    checkResponse(response)
    setBatch(batchSchema.parse(response['item']))
  }, [caseId, page])
  React.useEffect(() => { void refresh().catch(reason => setError(reason instanceof Error ? reason.message : '批量任务状态读取失败')) }, [refresh, revision])
  React.useEffect(() => {
    if (batch?.status !== 'running' && !(batch?.status === 'cancelled' && batch.running > 0)) return
    let pending = false
    const timer = window.setInterval(() => { if (pending) return; pending = true; void refresh().catch(reason => setError(reason instanceof Error ? reason.message : '状态读取失败')).finally(() => { pending = false }) }, 4000)
    return () => window.clearInterval(timer)
  }, [refresh, batch?.status, batch?.running])
  const submit = async (action: 'extract_all_features' | 'cancel_feature_batch') => {
    setBusy(true); setError('')
    try {
      const response = await remoteBridge.executeAction(action, { caseId, ...(action === 'extract_all_features' ? { expectedRevision: revision, operationId: crypto.randomUUID(), ...(typeof pipelineRoundId === 'string' ? { pipelineRoundId } : {}) } : {}) })
      checkResponse(response); await refresh(); onUpdated()
    } catch (reason) { setError(reason instanceof Error ? reason.message : '批量任务启动失败') }
    finally { setBusy(false) }
  }
  return <section className="flex flex-wrap items-center gap-3 rounded-lg border p-3" aria-label="批量提取特征">
    <Button disabled={busy || !batch || batch.status === 'running' || (batch.status !== 'paused' && batch.eligible === 0)} onClick={() => void submit('extract_all_features')}>{batch?.status === 'paused' ? '恢复提取' : `提取全部${batch ? `（${batch.eligible} 个待提取）` : ''}`}</Button>
    <span className="text-xs text-muted-foreground">按产品依次处理，已有结果保留；提取后由你确认。</span>
    {batch && batch.status !== 'idle' && <span role="status" className="text-xs">完成 {batch.completed}/{batch.total} · 待处理 {batch.pending} · 失败 {batch.failed} · 跳过 {batch.skipped}</span>}
    {batch?.status === 'running' && <Button variant="outline" size="sm" disabled={busy} onClick={() => void submit('cancel_feature_batch')}>停止后续提取</Button>}
    {batch?.reason && <p className="w-full text-xs text-muted-foreground">{batch.reason === 'feature_batch_recovery_failed' ? '通信重试未成功，任务已暂停。恢复时会先核对原请求，已保存结果不会重复写入。' : batch.reason === 'feature_batch_requester_unavailable' ? '原助手当前不可用，任务已暂停。恢复助手后可继续。' : batch.reason === 'remaining_products_cancelled' ? '已停止后续产品，当前产品会完成本次任务。' : batch.reason}</p>}
    {batch?.items.filter(item => item.status === 'failed').map(item => <p key={item.productLineId} className="w-full break-words text-xs text-destructive">{item.lineNo ? `第 ${item.lineNo} 行` : `产品 ${item.productLineId}`}{item.name ? ` · ${item.name}` : ''}：{item.reason ?? '提取失败，请打开产品检查后重试。'}</p>)}
    {batch && batch.totalPages > 1 && <div className="flex w-full items-center gap-2 text-xs"><Button variant="outline" size="sm" disabled={batch.page <= 1} onClick={() => setPage(batch.page - 1)}>上一页失败记录</Button><span>{batch.page}/{batch.totalPages}</span><Button variant="outline" size="sm" disabled={batch.page >= batch.totalPages} onClick={() => setPage(batch.page + 1)}>下一页</Button></div>}
    {error && <p role="alert" className="w-full text-xs text-destructive">{error}</p>}
  </section>
}
