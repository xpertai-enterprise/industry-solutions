import * as React from 'react'
import { ComboboxSelect, type ComboboxSelectOption } from '../bom-lifecycle-flow/src/shared/combobox-select'

export interface ReferenceOption extends ComboboxSelectOption { name?: string }

export function ReferenceSelect({ id, value, placeholder, clearLabel, disabled, missingHint, load, onChange }: {
  id: string; value: string; placeholder: string; clearLabel?: string; disabled?: boolean; missingHint?: string
  load: (search: string, selected: string) => Promise<ReferenceOption[]>
  onChange: (value: string, option?: ReferenceOption) => void
}) {
  const [search, setSearch] = React.useState('')
  const [options, setOptions] = React.useState<ReferenceOption[]>([])
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState('')
  React.useEffect(() => {
    let current = true
    setOptions([]); setError(''); setLoading(false)
    if (disabled) return
    setLoading(true)
    const timer = setTimeout(() => void load(search, value).then(items => {
      if (current) setOptions([...new Map(items.map(item => [item.value, item])).values()])
    }).catch(cause => { if (current) setError(cause instanceof Error ? cause.message : '选项加载失败') })
      .finally(() => { if (current) setLoading(false) }), 180)
    return () => { current = false; clearTimeout(timer) }
  }, [load, search, value, disabled])
  return <div className="min-w-0 space-y-1">
    <ComboboxSelect id={id} value={value} options={options} placeholder={placeholder} searchPlaceholder="输入编号或名称搜索"
      emptyLabel={loading ? '正在加载…' : '没有符合条件的数据'} clearLabel={clearLabel} disabled={disabled} modal
      triggerClassName="w-full min-w-0 max-w-full" onSearchChange={setSearch} onChange={next => onChange(next, options.find(item => item.value === next))}/>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {!loading && !error && value && !options.some(item => item.value === value) && <p className="text-xs text-destructive">{missingHint ?? '已选项不再有效，请重新选择。'}</p>}
  </div>
}
