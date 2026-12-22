import * as React from 'react'
import { Add01Icon, Delete02Icon, Download01Icon, PencilIcon, Upload01Icon } from '@hugeicons/core-free-icons'
import { Icon, Button, Input, Textarea, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@xpert-ai/plugin-shadcn-ui'
import type { JsonObject } from '../../bom-lifecycle-flow/src/bridge'
import { superBomTerminologySchema, type SuperBomTerm } from '../../../domain/super-bom-terminology'
import { exportTerminologyExcel, importTerminologyExcel } from './terminology-excel'
import { createTerminologyI18n } from './terminology-i18n'

export function TerminologyView({ model, editable, onChange, locale }: {
  model: JsonObject; editable: boolean; onChange: (model: JsonObject) => void; locale: string
}) {
  const t = createTerminologyI18n(locale), terms = superBomTerminologySchema.parse(model['terminology'])
  const [search, setSearch] = React.useState(''), [page, setPage] = React.useState(1)
  const [editor, setEditor] = React.useState<{index?: number; canonicalTerm: string; aliases: string}>()
  const [error, setError] = React.useState(false), [busy, setBusy] = React.useState(false)
  const fileInput = React.useRef<HTMLInputElement>(null)
  const currentModel = React.useRef(model), mounted = React.useRef(true)
  currentModel.current = model
  React.useEffect(() => () => { mounted.current = false }, [])
  const filtered = terms.map((term, index) => ({term, index})).filter(({term}) => [term.canonicalTerm, ...term.aliases].some(value => value.toLocaleLowerCase().includes(search.toLocaleLowerCase())))
  const pages = Math.max(1, Math.ceil(filtered.length / 50)), currentPage = Math.min(page, pages)
  const apply = (next: SuperBomTerm[]) => {
    try { const terminology = superBomTerminologySchema.parse(next); onChange({...model, terminology}); setError(false); return true }
    catch { setError(true); return false }
  }
  const download = (template: boolean) => {
    const bytes = exportTerminologyExcel(template ? [] : terms, [t('canonical'), t('aliases')])
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}))
    const link = document.createElement('a'); link.href = url; link.download = t('file'); link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <section className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
    <header className="flex flex-wrap items-center gap-3 border-b px-6 py-3">
      <Input className="mr-auto h-8 w-64 max-w-full" aria-label={t('search')} placeholder={t('search')} value={search} onChange={event => {setSearch(event.target.value); setPage(1)}}/>
      <Button size="sm" className="h-8" variant="outline" onClick={() => download(true)}><Icon icon={Download01Icon} size={16}/>{t('template')}</Button>
      <Button size="sm" className="h-8" variant="outline" onClick={() => download(false)}><Icon icon={Download01Icon} size={16}/>{t('export')}</Button>
      {editable && <><Button size="sm" className="h-8" variant="outline" disabled={busy} onClick={() => fileInput.current?.click()}><Icon icon={Upload01Icon} size={16}/>{t('import')}</Button>
      <Button size="sm" className="h-8" variant="outline" onClick={() => {setError(false); setEditor({canonicalTerm: '', aliases: ''})}}><Icon icon={Add01Icon} size={16}/>{t('add')}</Button></>}
      <input ref={fileInput} type="file" accept=".xlsx,.xls" hidden onChange={async event => {
        const file = event.target.files?.[0]; event.target.value = ''; if (!file) return
        setBusy(true); setError(false)
        try {
          if (file.size > 10 * 1024 * 1024) throw Error('size')
          const next = importTerminologyExcel(await file.arrayBuffer(), terms)
          if (mounted.current && currentModel.current === model) apply(next)
        }
        catch {setError(true)} finally {setBusy(false)}
      }}/>
    </header>
    <p className="border-b px-6 py-3 text-xs text-muted-foreground">{t('importHelp')}</p>
    {error && !editor && <p role="alert" className="px-6 py-2 text-sm text-destructive">{t('invalid')}</p>}
    <div className="min-h-0 flex-1 overflow-auto">
      <Table><TableHeader><TableRow><TableHead className="w-1/4">{t('canonical')}</TableHead><TableHead>{t('aliases')}</TableHead><TableHead className="w-24"><span className="sr-only">{t('edit')}</span></TableHead></TableRow></TableHeader>
      <TableBody>{filtered.slice((currentPage - 1) * 50, currentPage * 50).map(({term, index}) => <TableRow key={term.canonicalTerm}>
        <TableCell className="whitespace-normal break-words font-medium">{term.canonicalTerm}</TableCell><TableCell className="whitespace-normal break-words">{term.aliases.join('， ')}</TableCell>
        <TableCell>{editable && <div className="flex"><Button size="icon-sm" variant="ghost" aria-label={`${t('edit')} ${term.canonicalTerm}`} onClick={() => {setError(false); setEditor({index, canonicalTerm: term.canonicalTerm, aliases: term.aliases.join('\n')})}}><Icon icon={PencilIcon} size={16}/></Button>
        <Button size="icon-sm" variant="ghost" aria-label={`${t('remove')} ${term.canonicalTerm}`} onClick={() => apply(terms.filter((_, i) => i !== index))}><Icon icon={Delete02Icon} size={16}/></Button></div>}</TableCell>
      </TableRow>)}{!filtered.length && <TableRow><TableCell colSpan={3} className="py-12 text-center text-muted-foreground">{t('empty')}</TableCell></TableRow>}</TableBody></Table>
    </div>
    <footer className="flex items-center justify-end gap-3 border-t px-6 py-3 text-sm text-muted-foreground"><span className="mr-auto">{t('count', {count: filtered.length})}</span><Button variant="outline" size="sm" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>{t('prev')}</Button><span>{t('page', {page: currentPage, pages})}</span><Button variant="outline" size="sm" disabled={currentPage >= pages} onClick={() => setPage(currentPage + 1)}>{t('next')}</Button></footer>
    <Dialog open={!!editor} onOpenChange={open => {if (!open) {setEditor(undefined); setError(false)}}}>
      <DialogContent className="flex max-h-[85dvh] min-w-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="shrink-0 px-4 pb-3 pt-4 pr-12"><DialogTitle>{editor?.index === undefined ? t('add') : t('edit')}</DialogTitle><DialogDescription>{t('help')}</DialogDescription></DialogHeader>
        <div className="min-h-0 min-w-0 w-full flex-1 overflow-x-hidden overflow-y-auto"><div className="grid min-w-0 gap-4 px-4 pb-4 pt-1">
          <label className="grid gap-2 text-sm">{t('canonical')}<Input value={editor?.canonicalTerm ?? ''} onChange={event => editor && setEditor({...editor, canonicalTerm: event.target.value})}/></label>
          <label className="grid gap-2 text-sm">{t('aliases')}<Textarea rows={8} value={editor?.aliases ?? ''} onChange={event => editor && setEditor({...editor, aliases: event.target.value})}/></label>
          {error && <p role="alert" className="text-sm text-destructive">{t('invalid')}</p>}
        </div></div>
        <DialogFooter className="m-0 shrink-0 px-4 pb-4 pt-2"><Button variant="outline" onClick={() => {setEditor(undefined); setError(false)}}>{t('cancel')}</Button><Button disabled={!editable || !editor?.canonicalTerm.trim()} onClick={() => {
          if (!editor) return
          const term = {canonicalTerm: editor.canonicalTerm.trim(), aliases: editor.aliases.split(/\r?\n/).map(value => value.trim()).filter(Boolean)}
          if (apply(editor.index === undefined ? [...terms, term] : terms.map((value, index) => index === editor.index ? term : value))) setEditor(undefined)
        }}>{t('save')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </section>
}
