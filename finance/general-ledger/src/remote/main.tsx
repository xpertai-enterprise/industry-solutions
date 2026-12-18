import { createRoot } from 'react-dom/client'
import { Button } from '@xpert-ai/shadcn-ui'
import { Member } from './Member'
import { App } from './App'
import { startSession } from './bridge'

const node = document.getElementById('root')
if (!node) throw new Error('Missing finance workbench root.')
const root = createRoot(node)
startSession(({ locale, status, scope, platform, retry }) => {
  root.render(
    status ? (
      <div role="status" className="p-6 text-sm text-muted-foreground">
        {status}
        {retry && (
          <Button className="ml-2" variant="outline" size="sm" onClick={retry}>
            {locale === 'zh-CN' ? '重新读取' : 'Reload'}
          </Button>
        )}
      </div>
    ) : platform?.member !== undefined ? (
      <Member key={scope + JSON.stringify(platform.member)} member={platform.member} locale={locale} />
    ) : (
      <App key={scope} locale={locale} platform={platform} />
    )
  )
})
