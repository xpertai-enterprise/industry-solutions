import { remoteText } from './remote.locale'
import { useMemo, useState } from 'react'
import { Button, Checkbox, Input, Label, cn } from '@xpert-ai/shadcn-ui'
import type { FinanceProps } from './view-types'
import type { Copy } from './vouchers.locale'
import { voucherText } from './vouchers.locale'
import { ActionDialog, Preview } from './vouchers.ui'
import { applyTemplate, voucherTemplates } from './vouchers.model'
import { tr } from './shared'

export function ShortcutDialog({ t, close }: { t: Copy; close: () => void }) {
  return (
    <ActionDialog title={t.shortcuts} detail={t.keyHint} cancel={t.close} close={close}>
      <dl className="divide-y text-[13px]">
        {[
          ['Ctrl / ⌘ + S', t.keySave],
          ['Enter', t.keyNext],
          ['=  /  ' + t.doubleClick, t.keyBalance],
          [t.space, t.keySwap]
        ].map(([key, title]) => (
          <div key={key} className="flex items-center justify-between gap-4 py-3">
            <dt>
              <kbd className="rounded border bg-muted px-2 py-1 text-xs">{key}</kbd>
            </dt>
            <dd className="max-w-[65%] text-right">{title}</dd>
          </div>
        ))}
      </dl>
    </ActionDialog>
  )
}

export function TemplateDialog({
  context,
  close,
  apply
}: {
  context: FinanceProps
  close: () => void
  apply: (data: ReturnType<typeof applyTemplate>) => void
}) {
  const { book, locale } = context
  const t = voucherText[locale]
  const templates = useMemo(() => voucherTemplates(book, t), [book, t])
  const [key, pick] = useState('')
  const [layoutOnly, toggle] = useState(true)
  const [query, search] = useState('')
  const needle = query.trim().toLowerCase()
  const results = templates.filter((item) => [item.summary, item.origin].join(' ').toLowerCase().includes(needle))
  const current = results.find((item) => item.key === key) ?? results[0]
  const selected = current && applyTemplate(current, layoutOnly)
  return (
    <ActionDialog
      title={t.template}
      detail={t.templateHint}
      cancel={t.cancel}
      close={close}
      action={t.apply}
      disabled={!selected}
      wide
      submit={() => {
        if (!selected) return
        apply(selected)
        close()
      }}
    >
      <Input
        placeholder={t.templateSearch}
        aria-label={t.templateSearch}
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <div className="max-h-[32vh] min-w-0 space-y-1 overflow-auto pr-1">
          {!results.length && <p className="p-2 text-sm text-muted-foreground">{t.empty}</p>}
          {['custom', 'common', 'history'].map((groupId) => {
            const group = results.filter(
              (row) => (row.custom ? 'custom' : row.origin ? 'history' : 'common') === groupId
            )
            if (!group.length) return null
            return (
              <div key={groupId} className="grid min-w-0 gap-1">
                <h3 className="p-1 text-xs font-medium text-muted-foreground">
                  {groupId === 'custom'
                    ? tr(locale)(...remoteText.vouchers.tools.savedTemplates)
                    : groupId === 'history'
                      ? t.reuse
                      : t.quick}
                </h3>
                {group.map((item) => (
                  <Button
                    key={item.key}
                    variant="ghost"
                    aria-pressed={current.key === item.key}
                    onClick={() => pick(item.key)}
                    className={cn(
                      'h-auto w-full min-w-0 flex-col items-start gap-1 whitespace-normal px-2 py-2 text-left text-[13px] [overflow-wrap:anywhere]',
                      current.key === item.key && 'bg-primary/10 text-primary'
                    )}
                  >
                    {item.summary}
                    {item.origin && <span className="text-xs text-muted-foreground">{item.origin}</span>}
                  </Button>
                ))}
              </div>
            )
          })}
        </div>
        {selected && (
          <div className="min-w-0 space-y-3 border-t pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
            <h3 className="text-xs font-medium text-muted-foreground">{t.preview}</h3>
            <div className="max-h-[26vh] overflow-auto">
              <Preview context={context} entries={selected.entries} />
            </div>
            {current.origin && (
              <Label className="flex items-center gap-2 text-xs leading-5">
                <Checkbox checked={layoutOnly} onCheckedChange={(v) => toggle(v === true)} />
                {t.layoutOnly}
              </Label>
            )}
          </div>
        )}
      </div>
    </ActionDialog>
  )
}
