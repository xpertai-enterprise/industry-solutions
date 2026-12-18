import * as React from 'react'
import { Button } from '@xpert-ai/plugin-shadcn-ui'
import type { StudioEvolution } from '../../document-bom/evolution/ui-contracts'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import type { StudioI18n } from './i18n'

export function EvolutionConversationButton({ conversation, i18n }: {
  conversation: Pick<NonNullable<StudioEvolution['requests'][number]['executionConversation']>, 'conversationId'> & { threadId?: string | null; executionId?: string | null }; i18n: StudioI18n
}) {
  const [error, setError] = React.useState(false)
  const [opening, setOpening] = React.useState(false)
  return <div className="space-y-2">
    <Button size="sm" className="w-full" disabled={opening} onClick={async () => {
      setOpening(true); setError(false)
      try {
        const result = await remoteBridge.invokeClientCommand('workbench.navigation.open', { target: 'assistant.conversation', ...conversation })
        if (result['success'] === false) throw new Error('navigation_failed')
      } catch { setError(true) } finally { setOpening(false) }
    }}>{i18n.t('openExecutionConversation')}</Button>
    {error && <p role="alert" className="text-destructive">{i18n.t('executionOpenFailed')}</p>}
  </div>
}
