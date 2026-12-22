import { useState } from 'react'
import { ArrowLeft02Icon } from '@hugeicons/core-free-icons'
import { Icon, Button } from '@xpert-ai/plugin-shadcn-ui'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import { returnToProjectPipeline } from './pipeline-return'

export function PipelineReturnButton({ caseId, locale = 'zh-Hans' }: { caseId: string; locale?: string }) {
  const [busy, setBusy] = useState(false)
  return <Button variant="outline" size="sm" disabled={!caseId || busy} onClick={() => {
    setBusy(true)
    void returnToProjectPipeline(caseId).catch(() => remoteBridge.notify('error', locale.startsWith('zh') ? '无法返回项目流水线，请刷新后重试。' : 'Unable to return to the Project pipeline.')).finally(() => setBusy(false))
  }}><Icon icon={ArrowLeft02Icon} className="size-4" />{locale.startsWith('zh') ? '返回项目流水线' : 'Back to Project pipeline'}</Button>
}
