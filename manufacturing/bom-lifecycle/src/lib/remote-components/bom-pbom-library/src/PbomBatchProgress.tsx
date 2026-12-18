import { Button, Progress } from '@xpert-ai/plugin-shadcn-ui'
import { numberValue, objectArray, objectValue, remoteBridge, stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'

export function PbomBatchProgress({ run, onError }: { run?: JsonObject; onError: (message: string) => void }) {
  const batches = objectArray(run?.['batches'])
  if (!batches.length) return null
  const done = batches.filter(b => b['status'] === 'succeeded').length
  const failed = batches.filter(b => b['status'] === 'failed').length
  const sum = (key: string) => batches.reduce((n, b) => n + numberValue(b[key]), 0)
  const labels: Record<string, string> = { queued: '待执行', running: '提取中', succeeded: '已检查', failed: '待重试' }
  return <div className="mt-3 space-y-3 text-sm" aria-live="polite">
    <p className="font-medium">已检查 {done} / {batches.length} 批{failed > 0 ? ` · ${failed} 批待重试` : ''}</p>
    <Progress value={Math.round(100 * done / batches.length)} aria-label="批次检查进度"/>
    <p className="text-xs text-muted-foreground">候选值 {sum('candidateCount')} · 无证据 {sum('noEvidenceCount')} · 冲突 {sum('conflictCount')} · 分类待确认 {sum('classificationCount') + sum('classificationRequiredCount')}</p>
    <p className="text-xs text-muted-foreground">已检查不代表已确认。候选需复核并保存为新修订；提取不会启动知识索引。</p>
    <div className="max-h-64 space-y-2 overflow-y-auto">{batches.map(b => {
      const task = objectValue(b['task'])
      return <details className="rounded border p-2" key={stringValue(b['id'])}><summary className="cursor-pointer">第 {numberValue(b['sequence'])} 批 · {numberValue(b['objectCount'])} 个对象 · {labels[stringValue(b['status'])] || '未知'} · {numberValue(b['candidateCount'])} 个候选</summary>
        <p className="mt-2 text-xs text-muted-foreground">{Array.isArray(b['objectNames']) ? b['objectNames'].join('、') : ''}</p>
        {b['status'] === 'failed' && <p className="mt-2 text-amber-700">本批未完成，已保存候选保留。可继续失败批次。</p>}
        {stringValue(b['errorMessage']) && <details className="mt-2 text-xs"><summary>失败详情</summary><p className="mt-1 break-all whitespace-pre-wrap">{stringValue(b['errorMessage'])}</p></details>}
        {objectArray(b['attemptHistory']).map(a => <details className="mt-2 text-xs" key={numberValue(a['attempt'])}><summary>历史尝试 {numberValue(a['attempt'])}</summary><p className="break-all">{stringValue(a['errorMessage'])}</p><p className="break-all">执行 {stringValue(objectValue(a['task'])?.['executionId'])}</p></details>)}
        {objectArray(b['outcomes']).map(o => <p className="mt-1 text-xs" key={`${o['nodeKey']}:${o['featureKey']}`}>{stringValue(o['nodeKey'])} / {stringValue(o['featureKey'])}：{stringValue(o['reason'])}</p>)}
        {stringValue(task?.['conversationId']) && <Button variant="ghost" size="sm" className="mt-2" onClick={() => { void remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'assistant.conversation', conversationId: task?.['conversationId'], threadId: task?.['threadId'], executionId: task?.['executionId'] }).then(r => { if (r['success'] === false) onError('无法打开执行会话') }).catch(() => onError('无法打开执行会话')) }}>查看本批执行</Button>}
      </details>
    })}</div>
  </div>
}
