import * as React from 'react'
import { Button, Input } from '@xpert-ai/plugin-shadcn-ui'
import { STUDIO_BOM_SEARCH_LIMIT } from '../../document-bom/runtime/studio-tree-page'
import type { StudioI18n } from './i18n'

export function StudioSearchBar({ i18n, label, search, loading, onSearch }: {
  i18n: StudioI18n; label: string; search: string; loading: boolean; onSearch: (value: string) => void
}) {
  const [value, setValue] = React.useState(search)
  React.useEffect(() => { setValue(search) }, [search])
  const submit = () => { if (!loading) onSearch(value.trim()) }
  // The public iframe allows scripts only. Native form submission is blocked before React sees it.
  return <div role="search" aria-label={label} className="flex min-w-0 shrink-0 gap-2">
    <Input className="min-w-0 flex-1" aria-label={label} placeholder={label} maxLength={STUDIO_BOM_SEARCH_LIMIT}
      value={value} onChange={event => setValue(event.target.value)} onKeyDown={event => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
        event.preventDefault()
        submit()
      }} />
    <Button variant="outline" type="button" disabled={loading} onClick={submit}>{i18n.t('studioSearch')}</Button>
    {search && <Button type="button" variant="ghost" onClick={() => { setValue(''); onSearch('') }}>{i18n.t('studioClear')}</Button>}
  </div>
}
