import * as React from 'react'
import { FileTextIcon } from '@hugeicons/core-free-icons'
import { Icon, Button } from '@xpert-ai/plugin-shadcn-ui'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import { pbomRootNavigation, type PbomReturnTarget } from '../bom-lifecycle-flow/src/navigation'
import type { StudioI18n } from './i18n'

export function PbomReferenceLink({ rootId, i18n, returnTo }: { rootId: string; i18n: StudioI18n; returnTo?: PbomReturnTarget }) {
  const [busy, setBusy] = React.useState(false), [failed, setFailed] = React.useState(false)
  const open = async () => {
    setBusy(true); setFailed(false)
    try {
      const request = pbomRootNavigation(rootId, 'features', returnTo)
      const result = await remoteBridge.invokeClientCommand(request.commandKey, request.payload)
      if (result['success'] !== true) throw new Error('navigation_failed')
    } catch { setFailed(true) } finally { setBusy(false) }
  }
  return <div><Button variant="outline" size="sm" disabled={busy} onClick={() => void open()}><Icon icon={FileTextIcon} className="size-4" />{i18n.t('matchOpenPbom')}</Button>{failed && <p role="alert" className="mt-2 max-w-sm text-xs text-destructive">{i18n.t('matchOpenPbomFailed')}</p>}</div>
}
