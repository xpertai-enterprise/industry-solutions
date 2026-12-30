import * as React from 'react'
import { Badge, Button, Tabs, TabsList, TabsTrigger } from '@xpert-ai/plugin-shadcn-ui'
import type { CaseProjectSelection } from '../../domain/case-project'
import { documentBomBlueprint } from '../../document-bom/blueprints'
import { text, type DocumentBomKind } from '../../document-bom/contracts'
import { PUBLIC_STUDIO_TABLE, publicStudioSchema, type PublicStudio } from '../../document-bom/runtime/public-studio-contract'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'
import type { StudioI18n } from './i18n'
import { StudioShell } from './StudioShell'

type Cursor = { page: number; productLineId?: string; bomPage: number }
const initialPage: Cursor = { page: 1, bomPage: 1 }

function Pager({ page, pageSize, total, onPage, i18n }: {
  page: number; pageSize: number; total: number; onPage: (page: number) => void; i18n: StudioI18n
}) {
  const count = Math.ceil(total / pageSize)
  if (count <= 1) return null
  return <nav className="flex shrink-0 items-center justify-center gap-2 py-2 text-xs">
    <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>{i18n.t('previousPage')}</Button>
    <span>{page} / {count}</span>
    <Button size="sm" variant="ghost" disabled={page >= count} onClick={() => onPage(page + 1)}>{i18n.t('nextPage')}</Button>
  </nav>
}

export function PublicDocumentStudio({ selection, kind, i18n }: {
  selection: CaseProjectSelection; kind: DocumentBomKind; i18n: StudioI18n
}) {
  const [cursor, setCursor] = React.useState<Cursor>(initialPage)
  const [result, setResult] = React.useState<PublicStudio>()
  const [failed, setFailed] = React.useState(false)
  const [loading, setLoading] = React.useState(true)
  const [tab, setTab] = React.useState('features')
  const caseId = selection.case?.id
  const label = (zh: string, en: string) => i18n.localize(text(zh, en))
  const refresh = () => setCursor(current => ({ ...current }))
  React.useEffect(() => {
    if (!caseId) return
    let current = true
    setLoading(true)
    setFailed(false)
    const { page, productLineId, bomPage } = cursor
    void remoteBridge.requestData({ selectionId: caseId, page, parameters: {
      table: PUBLIC_STUDIO_TABLE, bomPage, ...(productLineId ? { productLineId } : {})
    } }).then(response => {
      if (!current) return
      const snapshot = publicStudioSchema.parse(response['item'])
      if (snapshot.case.id !== caseId || (productLineId && productLineId !== snapshot.selectedId)) throw new Error('public_studio_mismatch')
      setResult(snapshot)
    }).catch(() => { if (current) { setResult(undefined); setFailed(true) } })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [caseId, cursor])

  if (!caseId || selection.status !== 'ready') return <main className="grid h-dvh place-items-center bg-background text-muted-foreground">
    {label('此项目尚未关联可展示的合同或订单。', 'There is no contract or order to display in this project.')}
  </main>
  if (!result || result.case.id !== caseId) return <main className="grid h-dvh place-items-center bg-background text-foreground">
    {failed ? <div role="alert" className="space-y-3 text-center"><p>{i18n.t('error')}</p>
      <Button onClick={() => setCursor({ ...initialPage })}>{i18n.t('refresh')}</Button></div> : <p role="status">{i18n.t('loading')}</p>}
  </main>

  const selected = result.products.find(item => item.id === result.selectedId)
  const { bom, features } = result
  const details = <div className="grid min-h-0 min-w-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] gap-4 md:grid-cols-[minmax(14rem,24%)_minmax(0,1fr)] md:grid-rows-1" aria-busy={loading}>
    <section className="flex min-h-0 min-w-0 flex-col gap-3 border-b pb-3 md:border-b-0 md:border-r md:pr-4">
      <h2 className="text-sm font-semibold">{label('产品明细', 'Products')} · {result.total}</h2>
      <div className="flex min-h-0 gap-1 overflow-auto md:flex-col">
        {result.products.map(product => <Button key={product.id} variant={product.id === result.selectedId ? 'secondary' : 'ghost'}
          className="h-auto shrink-0 justify-start gap-3 py-3 text-left" aria-pressed={product.id === result.selectedId}
          onClick={() => setCursor({ page: result.page, productLineId: product.id, bomPage: 1 })}>
          <span className="text-xs tabular-nums text-muted-foreground">{product.lineNo}</span>
          <span className="truncate">{product.model || i18n.localize(product.name)}</span>
        </Button>)}
      </div>
      <Pager {...result} i18n={i18n} onPage={page => setCursor({ page, bomPage: 1 })} />
    </section>
    <section className="flex min-h-0 min-w-0 flex-col gap-3 overflow-hidden">
      {!selected ? <p className="text-muted-foreground">{label('暂无可展示的产品。', 'No products to display.')}</p> : <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="min-w-0 break-words text-lg font-semibold">{i18n.localize(selected.name)}</h2>
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList>
              <TabsTrigger value="features">{label('成品特征', 'Specifications')} · {features.length}</TabsTrigger>
              <TabsTrigger value="bom">{label('技术 BOM', 'Technical BOM')} · {bom?.total ?? 0}</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        {loading ? <p role="status">{i18n.t('loading')}</p> : tab === 'features' ?
          features.length ? <dl className="grid min-h-0 grid-cols-1 content-start gap-x-8 overflow-auto lg:grid-cols-2">
            {features.map(({ name, value, unit }, index) => <div className="flex items-baseline justify-between gap-4 border-b py-3 text-sm" key={index}>
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="min-w-0 break-words text-right font-medium tabular-nums">
                {typeof value === 'boolean' ? (value ? label('是', 'Yes') : label('否', 'No')) : String(value)}
                {unit && !String(value).toLowerCase().endsWith(unit.toLowerCase()) ? ' ' + unit : ''}
              </dd>
            </div>)}
          </dl> : <p className="text-sm text-muted-foreground">{label('此产品暂无可展示的成品特征。', 'No specifications to display for this product.')}</p>
          : bom?.total ? <>
            <div className="min-h-0 overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 whitespace-nowrap bg-muted text-xs text-muted-foreground"><tr>
                  {[label('层级', 'Level'), label('物料名称', 'Material'), label('物料编码', 'Code'), label('用量', 'Quantity')].map(title =>
                    <th className="px-3 py-2 font-medium" key={title}>{title}</th>)}
                </tr></thead>
                <tbody>{bom.lines.map((line, index) => <tr key={index} className="border-b">
                  <td className="px-3 py-2 text-muted-foreground">{line.level}</td>
                  <td className="px-3 py-2">{line.materialName || '—'}</td>
                  <td className="px-3 py-2 font-mono text-xs">{line.materialNo || '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{line.quantity} {line.unit}</td>
                </tr>)}</tbody>
              </table>
            </div>
            <Pager {...bom} i18n={i18n} onPage={bomPage => setCursor({ page: result.page, productLineId: selected.id, bomPage })} />
          </> : <p className="text-sm text-muted-foreground">{label('此产品暂无可展示的技术 BOM。', 'No technical BOM to display for this product.')}</p>}
      </>}
    </section>
  </div>
  return <StudioShell snapshot={{ ...result, mode: 'live', blueprint: documentBomBlueprint(kind) }} i18n={i18n}
    selection={<span className="truncate text-sm">{result.case.caseNo} · {i18n.localize(result.case.title)}</span>}
    actions={<Badge variant="outline" data-testid="studio-readonly-badge">{label('只读模式', 'Read-only')}</Badge>}
    fullWidth editor={details} preview={null} flowButton={null} surface="editor" onSurfaceChange={() => undefined} onRefresh={refresh}
    footer={<span className="text-xs text-muted-foreground">{selected?.phase === 'bom_draft'
      ? label('技术 BOM 草稿 · 尚未锁定', 'Technical BOM draft · Not locked')
      : label('公开工作台 · 仅供查看', 'Public workbench · Read-only')}</span>} />
}
