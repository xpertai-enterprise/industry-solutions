import * as React from 'react'
import { stringValue, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'

export function ProjectionStatus({ value, locale }: { value?: JsonObject; locale: string }) {
  const en = locale.startsWith('en')
  const labels: Record<string, string> = en ? { unavailable: 'Unavailable', building: 'Building', indexed: 'Indexed', queued: 'Queued', running: 'Running', success: 'Succeeded', failed: 'Failed', cancelled: 'Cancelled' } : { unavailable: '不可用', building: '构建中', indexed: '已索引', queued: '排队中', running: '执行中', success: '已成功', failed: '失败', cancelled: '已取消' }
  const status = (key: string) => labels[stringValue(value?.[key])] ?? labels['unavailable']
  return <div className="col-span-full rounded border p-3 text-sm" data-testid="pbom-projection-status">
    <p>{en ? 'Vector index' : '向量索引'}: {status('vectorStatus')} · {en ? 'Graph job' : '图谱任务'}: {status('graphStatus')}</p>
    <p className="mt-1 break-all text-xs text-muted-foreground">{en ? 'Graph source version' : '图谱来源版本'}: {stringValue(value?.['graphSourceVersion']) || '—'}</p>
    {value?.['errorMessage'] && <p className="mt-1 text-destructive">{stringValue(value['errorMessage'])}</p>}
  </div>
}
