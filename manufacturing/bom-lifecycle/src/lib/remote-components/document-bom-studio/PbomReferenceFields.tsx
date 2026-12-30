import * as React from 'react'
import { Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@xpert-ai/plugin-shadcn-ui'
import { ReferenceSelect, type ReferenceOption } from '../shared/ReferenceSelect'
import { remoteBridge } from '../bom-lifecycle-flow/src/bridge'

interface PbomOption extends ReferenceOption { versions: string[] }

export function PbomReferenceFields({ caseId, productLineId, initial, busy }: {
  caseId: string; productLineId?: string; initial?: { itemNumber: string; version?: string }; busy: boolean
}) {
  const [number, setNumber] = React.useState(initial?.itemNumber ?? '')
  const [version, setVersion] = React.useState(initial?.version ?? '')
  const [versions, setVersions] = React.useState<string[]>([])
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')
  const parameters = React.useMemo(() => ({ table: 'pbom_reference_options', ...(productLineId ? { productLineId } : {}) }), [productLineId])
  const load = React.useCallback(async (search: string, selected: string): Promise<PbomOption[]> => {
    const [page, exact] = await Promise.all([
      remoteBridge.requestData({ selectionId: caseId, search, parameters }),
      selected ? remoteBridge.requestData({ selectionId: caseId, parameters: { ...parameters, itemNumber: selected } }) : Promise.resolve({ items: [] })
    ]).catch(() => { throw new Error('暂时无法查询 PBOM，请稍后重试。') })
    return [...(page['items'] as unknown as PbomOption[] ?? []), ...(exact['items'] as unknown as PbomOption[] ?? [])]
  }, [caseId, parameters])
  React.useEffect(() => {
    let current = true
    setVersions([]); setError(''); setLoading(Boolean(number))
    if (!number) return
    void remoteBridge.requestData({ selectionId: caseId, parameters: { ...parameters, itemNumber: number } }).then(response => {
      if (current) setVersions((response['items'] as unknown as PbomOption[])?.find(item => item.value === number)?.versions ?? [])
    }).catch(() => { if (current) setError('暂时无法加载 PBOM 版本，请稍后重试') })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [caseId, parameters, number])
  const missingVersion = version && !versions.includes(version)
  return <>
    <div className="min-w-0 space-y-2"><Label htmlFor="specified-bom-number">指定参考 PBOM（可选）</Label>
      <ReferenceSelect id="specified-bom-number" value={number} placeholder="搜索 PBOM 编号或名称" clearLabel="不指定，由后续 BOM 匹配确定" disabled={busy}
        missingHint="合同指定的 PBOM 尚未入库、已停用或不属于当前产品族。原指定内容已保留，请核实后再匹配。" load={load}
        onChange={value => { if (value !== number) { setNumber(value); setVersion(''); setVersions([]) } }}/>
      <input type="hidden" name="bomNumber" value={number}/>
    </div>
    <div className="min-w-0 space-y-2"><Label htmlFor="specified-bom-version">指定 PBOM 来源版本（可选）</Label>
      <Select value={version || '__any__'} disabled={busy || !number || loading || Boolean(error)} onValueChange={value => setVersion(value === '__any__' ? '' : value)}>
        <SelectTrigger id="specified-bom-version" className="w-full min-w-0"><SelectValue placeholder={loading ? '加载版本…' : '不限版本'}/></SelectTrigger>
        <SelectContent><SelectItem value="__any__">不限版本</SelectItem>
          {missingVersion && <SelectItem value={version} disabled>{version}（原指定版本）</SelectItem>}
          {versions.map(value => <SelectItem key={value} value={value}>{value}</SelectItem>)}
        </SelectContent>
      </Select>
      <input type="hidden" name="bomVersion" value={number ? version : ''}/>
      {error && <p role="alert" className="text-xs text-destructive">{error}；原指定内容已保留。</p>}
      {!loading && !error && missingVersion && <p className="text-xs text-destructive">原指定版本当前不可用，已保留。请核实后再匹配。</p>}
      <p className="text-xs text-muted-foreground">仅在合同或订单明确指定时选择。版本来自 PBOM 导入或同步；不指定时交由后续 BOM 匹配确定。</p>
    </div>
  </>
}
