import * as React from 'react'
import { FileClockIcon } from '@hugeicons/core-free-icons'
import { Icon, Button, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@xpert-ai/plugin-shadcn-ui'
import { ExecutionQuickView, type ExecutionStatus } from '../../shared/ExecutionQuickView'
import {
  objectArray,
  objectValue,
  numberValue,
  stringValue,
  remoteBridge,
  type JsonObject
} from '../../bom-lifecycle-flow/src/bridge'
const labels: Record<string, string> = {
  processing: '解析中',
  draft: '处理中',
  blocked: '等待补充',
  completed: '已完成',
  failed: '失败',
  ready: '校验通过'
}
const tone = (value: string): ExecutionStatus =>
  value === 'completed' ? 'succeeded' : value === 'failed' ? 'failed' : value === 'blocked' ? 'interrupted' : 'running'
export function PbomDocumentImports({ onOpen, compact = false, label = '文档导入任务' }: { onOpen: (id: string) => void; compact?: boolean; label?: string }) {
  const [open, setOpen] = React.useState(false),
    [items, setItems] = React.useState<JsonObject[]>([]),
    [detail, setDetail] = React.useState<JsonObject>(),
    [error, setError] = React.useState(''),
    [page, setPage] = React.useState(1),
    [total, setTotal] = React.useState(0),
    [selected, setSelected] = React.useState(''),
    [draftPage, setDraftPage] = React.useState(1),
    [refresh, setRefresh] = React.useState(0)
  React.useEffect(() => {
    if (!open) return
    let disposed = false
    const load = async () => {
      try {
        const response = await remoteBridge.requestData({ page, parameters: { table: 'document_imports' } })
        if (!disposed) {
          setItems(objectArray(response['items']))
          setTotal(numberValue(response['total']))
          setError('')
        }
      } catch (cause) {
        if (!disposed) setError(cause instanceof Error ? cause.message : '导入任务加载失败')
      }
    }
    void load()
    const timer = setInterval(() => void load(), 5000)
    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [open, page, refresh])
  React.useEffect(() => {
    if (!open || !selected) return
    let disposed = false
    const load = async () => {
      try {
        const response = await remoteBridge.requestData({
          page: draftPage,
          parameters: { table: 'document_import', importId: selected }
        })
        if (!disposed) setDetail(objectValue(response['item']))
      } catch (cause) {
        if (!disposed) setError(cause instanceof Error ? cause.message : '草稿读取失败')
      }
    }
    void load()
    const timer = setInterval(() => void load(), 5000)
    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [open, selected, draftPage])
  const choose = (id: string) => {
    setSelected(id)
    setDraftPage(1)
    setDetail(undefined)
  }
  return (
    <>
      <Button variant={compact ? "ghost" : "outline"} className={compact ? "pbom-global-action" : undefined} aria-label={label} title={label} onClick={() => setOpen(true)}>
        {compact && <Icon icon={FileClockIcon} className="size-4" aria-hidden="true"/>}<span className={compact ? "pbom-global-action-label" : undefined}>{label}</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
          <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12">
            <DialogTitle>文档导入任务与草稿</DialogTitle>
            <DialogDescription>
              在基础数据管理员聊天中上传文档并说明导入目标。校验通过后自动启用；页面标准 Excel 上传仍直接导入。
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto">
            <div className="min-w-0 space-y-4 px-4 pb-4 pt-1">
              {error && (
                <p role="alert" className="text-destructive">
                  {error}
                  <Button variant="ghost" onClick={() => setRefresh((v) => v + 1)}>
                    重试
                  </Button>
                </p>
              )}
              <div role="group" aria-label="文档导入执行" className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">{total} 次文档导入</span>
                {items.map((item) => (
                  <ExecutionQuickView
                    key={stringValue(item['id'])}
                    status={tone(stringValue(item['status']))}
                    label={`${objectArray(item['sources'])
                      .map((s) => stringValue(s['name']))
                      .join('、')} · ${labels[stringValue(item['status'])]}`}
                  >
                    <strong>{labels[stringValue(item['status'])]}</strong>
                    <p>{stringValue(item['stage'])}</p>
                    <p>{new Date(stringValue(item['createdAt'])).toLocaleString()}</p>
                    {objectArray(item['sources']).map((s) => (
                      <p key={stringValue(s['id'])}>{stringValue(s['name'])}</p>
                    ))}
                    {stringValue(item['error']) && <p className="text-destructive">{stringValue(item['error'])}</p>}
                    <Button size="sm" onClick={() => choose(stringValue(item['id']))}>
                      查看草稿与结果
                    </Button>
                  </ExecutionQuickView>
                ))}
              </div>
              {!items.length && (
                <p className="text-sm text-muted-foreground">
                  暂无文档导入任务。请在聊天中上传附件并提出创建或更新 PBOM 的请求。
                </p>
              )}
              <div className="divide-y rounded-lg border">
                {items.map((item) => (
                  <button
                    key={stringValue(item['id'])}
                    className="flex w-full min-w-0 items-center justify-between gap-3 p-3 text-left text-sm hover:bg-muted"
                    onClick={() => choose(stringValue(item['id']))}
                  >
                    <span className="min-w-0 break-words">
                      {objectArray(item['sources'])
                        .map((s) => stringValue(s['name']))
                        .join('、')}
                    </span>
                    <span className="shrink-0">{labels[stringValue(item['status'])]}</span>
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-end gap-3">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((v) => v - 1)}>
                  上一页
                </Button>
                <span>
                  {page} / {Math.max(1, Math.ceil(total / 20))}
                </span>
                <Button size="sm" variant="outline" disabled={page * 20 >= total} onClick={() => setPage((v) => v + 1)}>
                  下一页
                </Button>
              </div>
              {detail && (
                <section className="min-w-0 space-y-3 border-t pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="font-semibold">{stringValue(detail['stage'])}</h3>
                    {stringValue(detail['conversationId']) && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void remoteBridge
                            .invokeClientCommand('workbench.navigation.open', {
                              target: 'assistant.conversation',
                              conversationId: stringValue(detail['conversationId'])
                            })
                            .catch(() => setError('无法打开执行会话'))
                        }
                      >
                        打开导入会话
                      </Button>
                    )}
                  </div>
                  {objectArray(detail['sources']).map((source) => (
                    <p className="break-words text-xs text-muted-foreground" key={stringValue(source['id'])}>
                      {stringValue(source['name'])} · 已读取 {numberValue(source['readCount'])} /{' '}
                      {numberValue(source['total'])} 个文本块 {stringValue(source['error'])}
                    </p>
                  ))}
                  {objectArray(detail['drafts']).map((draft) => (
                    <article className="min-w-0 space-y-2 rounded-lg border p-3" key={stringValue(draft['id'])}>
                      <div className="flex flex-wrap justify-between gap-2">
                        <strong>
                          {stringValue(draft['name'])} · {stringValue(draft['itemNumber'])}
                        </strong>
                        <span>
                          {labels[stringValue(draft['status'])]} · 草稿 R{numberValue(draft['revision'])}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {stringValue(draft['mode']) === 'delta'
                          ? '增量变更'
                          : stringValue(draft['mode']) === 'replace'
                            ? '完整替换'
                            : '新建 PBOM'}{' '}
                        · {numberValue(draft['nodeCount'])} 个节点 · {numberValue(draft['featureCount'])} 项特征{' '}
                        {stringValue(draft['baseRootId']) && `· 基于 R${numberValue(draft['baseRevision'])}`}
                      </p>
                      {objectArray(draft['issues']).map((issue, i) => (
                        <p className="break-words text-sm text-destructive" key={i}>
                          {stringValue(issue['message'])} {stringValue(issue['target'])}
                        </p>
                      ))}
                      <details>
                        <summary className="cursor-pointer text-sm">
                          结构差异 · {numberValue(draft['changeCount'])} 项
                        </summary>
                        {objectArray(draft['changes']).map((change, i) => (
                          <p key={i} className="my-1 break-words text-xs">
                            {stringValue(change['op'])} · {stringValue(change['nodeKey'])} ·{' '}
                            {stringValue(change['name'])}
                            <br />
                            {stringValue(change['detail'])}
                          </p>
                        ))}
                      </details>
                      <details>
                        <summary className="cursor-pointer text-sm">结构与来源证据（每页 50 项）</summary>
                        <div className="mt-2 space-y-2">
                          {objectArray(draft['nodes']).map((node) => (
                            <div className="break-words border-l pl-3 text-xs" key={stringValue(node['nodeKey'])}>
                              <strong>
                                {stringValue(node['nodeKey'])} · {stringValue(node['name'])}
                              </strong>
                              <p>
                                {stringValue(node['parentNodeKey']) || '根节点'} → {stringValue(node['itemNumber'])} ×{' '}
                                {numberValue(node['quantity'])} {stringValue(node['unit'])}
                              </p>
                              <p>{stringValue(objectValue(node['evidence'])?.['quote'])}</p>
                            </div>
                          ))}
                        </div>
                      </details>
                      <details>
                        <summary className="cursor-pointer text-sm">整机与组件特征</summary>
                        {objectArray(draft['features']).map((f, i) => (
                          <p className="my-2 break-words text-xs" key={i}>
                            {stringValue(f['nodeKey']) || '整机'} · {stringValue(f['featureKey'])}：
                            {JSON.stringify(f['value'])}
                            <br />
                            {stringValue(objectValue(f['evidence'])?.['quote']) ||
                              (stringValue(draft['mode']) === 'delta'
                                ? `继承自基础修订 R${numberValue(draft['baseRevision'])}`
                                : '')}
                          </p>
                        ))}
                      </details>
                      {stringValue(draft['resultRootId']) && (
                        <Button
                          size="sm"
                          onClick={() => {
                            onOpen(stringValue(draft['resultRootId']))
                            setOpen(false)
                          }}
                        >
                          打开已启用 PBOM
                        </Button>
                      )}
                      {stringValue(draft['indexWarning']) && (
                        <p className="text-amber-700">{stringValue(draft['indexWarning'])}</p>
                      )}
                    </article>
                  ))}
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={draftPage === 1}
                      onClick={() => setDraftPage((v) => v - 1)}
                    >
                      上一页内容
                    </Button>
                    <span>{draftPage}</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={
                        !objectArray(detail['drafts']).some(
                          (d) =>
                            Math.max(
                              numberValue(d['nodeCount']),
                              numberValue(d['featureCount']),
                              numberValue(d['changeCount'])
                            ) >
                            draftPage * 50
                        )
                      }
                      onClick={() => setDraftPage((v) => v + 1)}
                    >
                      下一页内容
                    </Button>
                  </div>
                </section>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
