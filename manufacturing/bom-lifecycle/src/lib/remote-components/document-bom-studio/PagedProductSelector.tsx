import * as React from 'react'
import { ArrowLeft01Icon, ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { Button, Icon, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
import { studioBootstrapSchema, type StudioBootstrap } from '../../document-bom/runtime/studio-bootstrap-contract'
import type { StudioProduct, StudioSnapshot } from '../../document-bom/contracts'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import type { StudioI18n } from './i18n'

export function PagedProductSelector({ caseId, product, progress, i18n, onProduct }: { caseId: string; product: StudioProduct; progress: StudioSnapshot['case']['progress']; i18n: StudioI18n; onProduct: (id: string) => void }) {
  const [page, setPage] = React.useState(1)
  const [data, setData] = React.useState<StudioBootstrap>()
  const [error, setError] = React.useState('')
  React.useEffect(() => {
    let cancelled = false
    void remoteBridge.requestData({ selectionId: caseId, page, parameters: { table: 'studio_products' } }).then(response => {
      if (!cancelled) { setData(studioBootstrapSchema.parse(response['bootstrap'])); setError('') }
    }).catch(reason => { if (!cancelled) setError(reason instanceof Error ? reason.message : '产品列表加载失败') })
    return () => { cancelled = true }
  }, [caseId, page, progress?.productCount])
  const items = data?.products ?? []
  const pageCount = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const selected = items.find(item => item.id === product.id)
  const current = selected ?? product
  const label = `${current.lineNo} · ${i18n.localize(current.name)}`
  return <>
    <div className="flex min-w-0 max-w-full flex-auto items-center gap-2">
      <Select value={product.id} onValueChange={onProduct}>
        <SelectTrigger size="sm" className="w-40 min-w-0 max-w-56 grow text-xs" aria-label={i18n.t('product')} title={label}>
          <SelectValue><span className="truncate">{label}</span></SelectValue>
        </SelectTrigger>
        <SelectContent>
          {!selected && <SelectItem value={product.id}>{label}</SelectItem>}
          {items.map(item => <SelectItem value={item.id} key={item.id}>{item.lineNo} · {i18n.localize(item.name)}</SelectItem>)}
        </SelectContent>
      </Select>
      {(pageCount > 1 || page > 1) && <div className="flex shrink-0 items-center whitespace-nowrap text-xs tabular-nums text-muted-foreground">
        <Button variant="ghost" size="icon" className="size-7" disabled={page <= 1} onClick={() => setPage(value => value - 1)} aria-label="上一页产品" title={i18n.t('previousPage')}><Icon icon={ArrowLeft01Icon} className="size-4" /></Button>
        <span>{page} / {pageCount}</span>
        <Button variant="ghost" size="icon" className="size-7" disabled={page >= pageCount} onClick={() => setPage(value => value + 1)} aria-label="下一页产品" title={i18n.t('nextPage')}><Icon icon={ArrowRight01Icon} className="size-4" /></Button>
      </div>}
      <span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground">{i18n.t('completed')} {progress?.completedProductCount ?? 0}/{progress?.productCount ?? data?.total ?? 0}</span>
    </div>
    {error && <span role="alert" className="break-words text-xs text-destructive">{error}</span>}
  </>
}
