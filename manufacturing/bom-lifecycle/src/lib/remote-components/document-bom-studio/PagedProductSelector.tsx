import * as React from 'react'
import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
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
  return <div className="flex min-w-0 flex-wrap items-center gap-2">
    <Select value={product.id} onValueChange={onProduct}><SelectTrigger className="h-8 w-56 min-w-0 text-xs" aria-label={i18n.t('product')}><SelectValue /></SelectTrigger><SelectContent>
      {!items.some(item => item.id === product.id) && <SelectItem value={product.id}>{product.lineNo} · {i18n.localize(product.name)}</SelectItem>}
      {items.map(item => <SelectItem value={item.id} key={item.id}>{item.lineNo} · {i18n.localize(item.name)}</SelectItem>)}
    </SelectContent></Select>
    <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => setPage(value => value - 1)} aria-label="上一页产品">上一页</Button>
    <span className="text-xs text-muted-foreground">{page} / {Math.max(1, Math.ceil((data?.total ?? 0) / 20))}</span>
    <Button variant="ghost" size="sm" disabled={!data || page * data.pageSize >= data.total} onClick={() => setPage(value => value + 1)} aria-label="下一页产品">下一页</Button>
    <span className="text-xs text-muted-foreground">已完成 {progress?.completedProductCount ?? 0}/{progress?.productCount ?? data?.total ?? 0}</span>
    {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
  </div>
}
