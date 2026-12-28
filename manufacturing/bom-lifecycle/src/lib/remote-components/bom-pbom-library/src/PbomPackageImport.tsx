import * as React from 'react'
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
import { objectArray, objectValue, stringValue, remoteBridge, type JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { pickDefaultSuperBomVersionId, readActionMessage } from './action-message'

function packageItems(value: JsonObject): JsonObject[] {
  if (value['format'] === 'pbom-object-features' && value['schemaVersion'] === 2) return [value]
  if (value['format'] === 'pbom-object-features-batch' && value['schemaVersion'] === 1 && Array.isArray(value['packages']) && value['packages'].length) {
    return value['packages'].map(item => {
      const pkg = objectValue(item)
      if (pkg?.['format'] !== 'pbom-object-features' || pkg?.['schemaVersion'] !== 2) throw new Error('批量包内必须是完整对象特征数据包')
      return pkg
    })
  }
  throw new Error('请选择 PBOM 完整对象特征数据包（单产品或批量 JSON）')
}
const count = (pkg: JsonObject, key: string) => Array.isArray(pkg[key]) ? pkg[key].length : 0

export function PbomPackageImport({ open, locale = 'zh-Hans', onClose, onSaved }: { open: boolean; locale?: 'zh-Hans' | 'en-US'; onClose: () => void; onSaved: (id: string, importedRootIds?: string[]) => Promise<void> }) {
  const [pkg, setPkg] = React.useState<JsonObject>(), [name, setName] = React.useState('')
  const [options, setOptions] = React.useState<JsonObject[]>([])
  const [optionsLoading, setOptionsLoading] = React.useState(false)
  const [optionsError, setOptionsError] = React.useState('')
  const [optionsRevision, setOptionsRevision] = React.useState(0)
  const [targetSuperBomVersionId, setTargetSuperBomVersionId] = React.useState('')
  const [busy, setBusy] = React.useState(false), [error, setError] = React.useState('')
  const pkgRef = React.useRef<JsonObject>()
  const requestId = React.useRef(crypto.randomUUID()), readSequence = React.useRef(0)
  React.useEffect(() => {
    readSequence.current++
    pkgRef.current = undefined
    setPkg(undefined); setError(''); setName('')
    setOptions([]); setOptionsError(''); setTargetSuperBomVersionId('')
    setOptionsLoading(open)
    return () => { readSequence.current++ }
  }, [open])
  React.useEffect(() => {
    if (!open) return
    let cancelled = false
    setOptionsLoading(true); setOptionsError('')
    void remoteBridge.requestData({ page: 1, pageSize: 1, parameters: { table: 'library', status: 'active' } }).then(response => {
      if (cancelled) return
      const rawOptions = objectValue(response['meta'])?.['superBomOptions']
      if (response['success'] === false || !Array.isArray(rawOptions)) throw new Error(readActionMessage(response['message'], locale) || '已发布超级 BOM 列表加载失败')
      const nextOptions = objectArray(rawOptions)
      setOptions(nextOptions)
      setTargetSuperBomVersionId(current =>
        nextOptions.some(option => stringValue(option['id']) === current)
          ? current
          : pickDefaultSuperBomVersionId(nextOptions, pkgRef.current)
      )
    }).catch(cause => {
      if (!cancelled) setOptionsError(cause instanceof Error ? cause.message : '已发布超级 BOM 列表加载失败')
    }).finally(() => {
      if (!cancelled) setOptionsLoading(false)
    })
    return () => { cancelled = true }
  }, [locale, open, optionsRevision])
  const choose = async (file?: File) => {
    const sequence = ++readSequence.current
    pkgRef.current = undefined
    setPkg(undefined); setError(''); setName(file?.name ?? ''); requestId.current = crypto.randomUUID()
    if (!file) return
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('数据包不能超过 20 MB')
      const value = objectValue(JSON.parse(await file.text()))
      if (!value) throw new Error('数据包必须是 JSON 对象')
      const parsedItems = packageItems(value)
      if (sequence === readSequence.current) {
        pkgRef.current = value
        setPkg(value)
        if (options.length) {
          const binding = objectValue(parsedItems[0]?.['binding'])
          const bindingVersionId = stringValue(binding?.['versionId'])
          const bindingHash = stringValue(binding?.['contentHash'])
          const hasExactMatch = options.some(option =>
            (bindingVersionId && stringValue(option['id']) === bindingVersionId) ||
            (bindingHash && stringValue(option['contentHash']) === bindingHash)
          )
          if (!options.some(option => stringValue(option['id']) === targetSuperBomVersionId) || hasExactMatch) {
            setTargetSuperBomVersionId(pickDefaultSuperBomVersionId(options, value))
          }
        }
      }
    } catch (e) { if (sequence === readSequence.current) setError(e instanceof Error ? e.message : '数据包无法读取') }
  }
  const submit = async () => {
    if (!pkg || !targetSuperBomVersionId || busy || optionsLoading) return
    setBusy(true); setError('')
    try {
      const r = await remoteBridge.executeAction('import_pbom_object_package', {
        requestId: requestId.current,
        targetSuperBomVersionId,
        package: pkg
      })
      if (r['success'] !== true) throw new Error(readActionMessage(r['message'], locale) || '导入失败')
      const data = objectValue(r['data']), roots = data?.['roots']
      const first = Array.isArray(roots) ? roots[0] : data?.['root']
      const id = stringValue(objectValue(first)?.['id'])
      if (!id) throw new Error('导入响应缺少修订')
      const importedRootIds = Array.isArray(data?.['importedRootIds'])
        ? data['importedRootIds'].map((item) => stringValue(item)).filter(Boolean)
        : Array.isArray(roots)
          ? roots.map((item) => stringValue(objectValue(item)?.['id'])).filter(Boolean)
          : [id]
      remoteBridge.notify('success', readActionMessage(r['message'], locale) || '完整对象特征数据包已导入')
      onClose(); await onSaved(id, importedRootIds)
    } catch (e) { setError(e instanceof Error ? e.message : '导入失败') } finally { setBusy(false) }
  }
  const items = pkg ? packageItems(pkg) : []
  return <Dialog open={open} onOpenChange={v => { if (!busy && !v) onClose() }}>
    <DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
      <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12">
        <DialogTitle>导入完整对象特征数据包</DialogTitle>
        <DialogDescription>支持单产品和多产品数据包。保留结构、节点分类、整机与组件取值、候选和来源，并按所选已发布超级 BOM 校验模型特征契约。</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto">
        <div className="min-w-0 max-w-full space-y-4 px-4 py-3">
          <div className="grid gap-1.5">
            <label className="text-sm font-medium">目标 Super BOM</label>
            <Select
              value={targetSuperBomVersionId}
              disabled={optionsLoading || busy || !options.length}
              onValueChange={next => {
                setTargetSuperBomVersionId(next)
                requestId.current = crypto.randomUUID()
                setError('')
              }}
            >
              <SelectTrigger className="min-w-0 w-full max-w-full">
                <SelectValue className="min-w-0 truncate" placeholder={optionsLoading ? '正在加载已发布版本…' : '选择已发布版本'} />
              </SelectTrigger>
              <SelectContent>
                {options.map(item => (
                  <SelectItem key={stringValue(item['id'])} value={stringValue(item['id'])}>
                    {stringValue(item['label'])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {optionsLoading && <p role="status" className="text-sm text-muted-foreground">正在加载已发布超级 BOM…</p>}
          {optionsError && (
            <div role="alert" className="min-w-0 text-sm text-destructive [overflow-wrap:anywhere]">
              {optionsError}
              {!options.length && !optionsLoading && (
                <Button variant="link" onClick={() => setOptionsRevision(value => value + 1)}>重新加载版本</Button>
              )}
            </div>
          )}
          {!optionsLoading && !optionsError && !options.length && (
            <p className="text-sm text-muted-foreground">暂无可用的已发布版本，请先到超级 BOM 发布一个版本。</p>
          )}
          <Input aria-label="完整 PBOM 数据包" type="file" accept=".json" disabled={busy} onChange={e => void choose(e.target.files?.[0])}/>
          {pkg && <div className="min-w-0 rounded-md border bg-muted/20 p-3 text-sm [overflow-wrap:anywhere]">
            <p className="font-medium">{name}</p>
            <p className="mt-2">{items.length} 个独立 PBOM · {items.reduce((total, item) => total + count(item, 'nodes'), 0)} 个节点 · {items.reduce((total, item) => total + count(item, 'features'), 0)} 条特征值</p>
            <ul className="mt-3 divide-y">
              {items.map((item, index) => <li key={index} className="py-2">
                <p>{index + 1}. {stringValue(objectValue(item['root'])?.['name'])}</p>
                <p className="text-muted-foreground">{stringValue(objectValue(item['root'])?.['itemNumber'])} · {count(item, 'nodes')} 个节点 · {count(item, 'features')} 条特征值</p>
              </li>)}
            </ul>
            <p className="mt-3">每个 PBOM 分别创建新修订，相同 PBOM 的当前修订转为历史记录。整批成功才保存；任何一份失败均不保存。</p>
          </div>}
          {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
        </div>
      </div>
      <DialogFooter className="m-0 shrink-0 border-t p-4">
        <Button variant="outline" disabled={busy} onClick={onClose}>取消</Button>
        <Button disabled={busy || optionsLoading || !pkg || !targetSuperBomVersionId} onClick={() => void submit()}>{busy ? '正在导入…' : items.length > 1 ? `导入 ${items.length} 个 PBOM` : '导入为新修订'}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
