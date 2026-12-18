import * as React from 'react'
import { z } from 'zod/v3'
import { Button } from '@xpert-ai/plugin-shadcn-ui'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import { checkResponse } from './action-failure'

const statusSchema = z.object({
  status: z.enum(['idle', 'pending', 'ready', 'failed', 'superseded']),
  featuresId: z.string().optional(), candidateArtifactId: z.string().optional(), message: z.string().optional()
})
const STATUS_REFRESH_MS = 4000

export function ReferenceMatchStatus({ caseId, productLineId, featuresId, candidateArtifactId, revision, onRefresh }: {
  caseId: string; productLineId: string; featuresId?: string; candidateArtifactId?: string; revision: number; onRefresh: () => void
}) {
  const [status, setStatus] = React.useState<z.infer<typeof statusSchema>>()
  const [error, setError] = React.useState('')
  const [retry, setRetry] = React.useState(0)
  React.useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    setStatus(undefined); setError('')
    const read = async () => {
      try {
        const response = await remoteBridge.requestData({ selectionId: caseId,
          parameters: { table: 'reference_match_status', productLineId } })
        checkResponse(response)
        const next = statusSchema.parse(response['item'])
        if (cancelled) return
        setStatus(next); setError('')
        if (next.status === 'pending' && next.featuresId === featuresId) timer = setTimeout(() => void read(), STATUS_REFRESH_MS)
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : '自动匹配状态读取失败')
      }
    }
    if (featuresId) void read()
    return () => { cancelled = true; if (timer) clearTimeout(timer) }
  }, [caseId, productLineId, featuresId, revision, retry])

  if (error) return <div role="alert" className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm text-destructive">
    <span>无法读取自动匹配状态：{error}</span>
    <Button size="sm" variant="outline" onClick={() => setRetry(value => value + 1)}>重新读取状态</Button>
  </div>
  if (!status || status.status === 'idle') return null
  if (status.featuresId !== featuresId || status.status === 'superseded') return <div role="status" className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
    <span>确认版本已变化，刷新后查看当前匹配状态。</span><Button size="sm" variant="outline" onClick={onRefresh}>刷新</Button>
  </div>
  if (status.status === 'ready' && status.candidateArtifactId === candidateArtifactId) return null
  return <div role={status.status === 'failed' ? 'alert' : 'status'} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
    {status.status === 'pending' && <span>特征已确认，正在生成参考 BOM 候选；中断后会自动续跑。</span>}
    {status.status === 'failed' && <span className="text-destructive">自动匹配未完成：{status.message ?? '请检查匹配条件后重试。'} 特征确认已保留，可使用下方匹配按钮重试。</span>}
    {status.status === 'ready' && <><span>参考 BOM 候选已生成，刷新后由你选择参考。</span><Button size="sm" variant="outline" onClick={onRefresh}>查看候选</Button></>}
  </div>
}
