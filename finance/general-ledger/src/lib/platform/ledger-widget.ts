import type { TMessageContentWidget } from '@xpert-ai/contracts'
import { roles, type FinanceRole } from '../roles.js'
import type { LedgerSelection } from '../turn-selection.js'
import { PLUGIN } from '../workbench.js'

export const provider = PLUGIN + ':ledger-picker'
export type Option = {
  ref: string
  company: string
  name: string
  revision: number
  months: { period: string; state: string }[]
}
export type Choice = {
  toolCallId?: string
  requested?: string
  search: string
  page: number
  choice?: LedgerSelection
  status: 'pending' | 'submitted' | 'cancelled'
}
import { formWidget } from './form-widget.js'

/**
 * The host applies this through the existing widget.css entry as a scoped
 * stylesheet. A2UI components keep their normal tree and behavior.
 */
export const ledgerWidgetCss = `
& [data-slot="card"] {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  border: 1px solid transparent;
  border-radius: 22px;
  background: linear-gradient(145deg, color-mix(in srgb, var(--card) 98%, var(--primary) 2%), color-mix(in srgb, var(--card) 94%, var(--primary) 6%)) padding-box,
    linear-gradient(110deg, color-mix(in srgb, var(--primary) 58%, var(--border) 42%), color-mix(in srgb, var(--accent-foreground) 45%, var(--border) 55%)) border-box;
  box-shadow: 0 16px 38px color-mix(in srgb, var(--foreground) 11%, transparent);
  transition: transform 200ms ease, box-shadow 200ms ease;
}
& [data-slot="card"]:hover {
  transform: translateY(-2px);
  box-shadow: 0 22px 46px color-mix(in srgb, var(--foreground) 15%, transparent);
}
& [data-slot="card"]::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background: radial-gradient(circle at 0 0, color-mix(in srgb, var(--primary) 13%, transparent), transparent 34%),
    linear-gradient(90deg, color-mix(in srgb, var(--primary) 8%, transparent), transparent 32%);
}
& [data-slot="card"] > div { position: relative; z-index: 1; }
& [data-slot="card"] > div > div:first-child {
  padding: 4px 4px .8rem;
  border-bottom: 1px solid color-mix(in srgb, var(--border) 78%, transparent);
}
& [data-slot="card"] h2 {
  color: var(--foreground);
  font-size: 1.3rem;
  font-weight: 700;
  letter-spacing: -.02em;
}
& [data-slot="card"] h2::before {
  content: "";
  display: inline-block;
  width: .48rem;
  height: .48rem;
  margin: 0 .52rem .12rem 0;
  border-radius: 999px;
  background: var(--primary);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--primary) 14%, transparent);
}
& [data-slot="card"] > div > div:first-child > span {
  border: 1px solid color-mix(in srgb, var(--primary) 18%, transparent);
  background: var(--accent);
  color: var(--accent-foreground);
  box-shadow: none;
}
& [data-slot="card"] > div > div:nth-child(2) {
  gap: .65rem;
  margin: .15rem .25rem 0;
  padding: .65rem .7rem .25rem;
  border: 1px solid color-mix(in srgb, var(--border) 70%, transparent);
  border-radius: 14px;
  background: color-mix(in srgb, var(--accent) 38%, transparent);
}
& [data-slot="card"] .ck-field { gap: .38rem; }
& [data-slot="card"] .ck-field label {
  color: var(--foreground);
  font-size: .78rem;
  font-weight: 650;
}
& [data-slot="card"] [data-slot="input"] {
  min-height: 2.7rem;
  border: 1px solid var(--input);
  border-radius: 12px;
  background: var(--background);
  color: var(--foreground);
  box-shadow: inset 0 1px 2px color-mix(in srgb, var(--foreground) 5%, transparent);
  transition: border-color 160ms ease, box-shadow 160ms ease, background 160ms ease;
}
& [data-slot="card"] [data-slot="input"]:focus {
  border-color: var(--ring);
  background: var(--card);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ring) 22%, transparent);
}
& [data-slot="card"] > div > div[style*="grid-template-columns"] {
  gap: .75rem;
  padding: .2rem .25rem;
}
& [data-slot="card"] > div > div[style*="grid-template-columns"] > div,
& [data-slot="card"] > div > div[style^="padding: var(--density-padding)"] {
  position: relative;
  overflow: hidden;
  min-height: 9.25rem;
  border: 1px solid color-mix(in srgb, var(--border) 72%, var(--primary) 28%) !important;
  border-radius: 16px !important;
  background: linear-gradient(160deg, var(--card), color-mix(in srgb, var(--card) 94%, var(--primary) 6%)) !important;
  box-shadow: 0 7px 18px color-mix(in srgb, var(--foreground) 7%, transparent);
  transition: transform 180ms ease, border-color 180ms ease, box-shadow 180ms ease, background 180ms ease;
}
& [data-slot="card"] > div > div[style*="grid-template-columns"] > div::before,
& [data-slot="card"] > div > div[style^="padding: var(--density-padding)"]::before {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(circle at 100% 0, color-mix(in srgb, var(--primary) 10%, transparent), transparent 42%);
}
& [data-slot="card"] > div > div[style*="grid-template-columns"] > div > *,
& [data-slot="card"] > div > div[style^="padding: var(--density-padding)"] > * {
  position: relative;
  z-index: 1;
}
& [data-slot="card"] > div > div[style*="grid-template-columns"] > div:hover,
& [data-slot="card"] > div > div[style^="padding: var(--density-padding)"]:hover {
  transform: translateY(-2px);
  border-color: var(--primary) !important;
  background: linear-gradient(160deg, var(--card), color-mix(in srgb, var(--accent) 72%, var(--card))) !important;
  box-shadow: 0 13px 26px color-mix(in srgb, var(--primary) 17%, transparent);
}
& [data-slot="card"] > div > div[style*="grid-template-columns"] > div > span:first-child,
& [data-slot="card"] > div > div[style^="padding: var(--density-padding)"] > span:first-child {
  color: var(--muted-foreground);
  font-size: .78rem;
}
& [data-slot="card"] h3 {
  color: var(--foreground);
  font-size: 1.05rem;
  font-weight: 700;
  letter-spacing: -.01em;
}
& [data-slot="card"] > div > div[style*="grid-template-columns"] > div > div[style*="margin-top"] > span,
& [data-slot="card"] > div > div[style^="padding: var(--density-padding)"] > div[style*="margin-top"] > span {
  border: 1px solid color-mix(in srgb, var(--primary) 16%, transparent);
  background: var(--accent);
  color: var(--accent-foreground);
  box-shadow: none;
}
& [data-slot="card"] > div > div:nth-last-child(2) {
  padding: .15rem .25rem;
}
& [data-slot="card"] > div > div:nth-last-child(2) > span,
& [data-slot="card"] > div > div[style*="border-top"] > span {
  color: var(--muted-foreground);
  font-size: .78rem;
}
& [data-slot="card"] [data-slot="button"] {
  min-height: 2.5rem;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--card);
  color: var(--foreground);
  box-shadow: 0 3px 8px color-mix(in srgb, var(--foreground) 7%, transparent);
  transition: transform 140ms ease, border-color 140ms ease, box-shadow 140ms ease, background 140ms ease;
}
& [data-slot="card"] [data-slot="button"]:hover {
  transform: translateY(-1px);
  border-color: var(--primary);
  box-shadow: 0 7px 14px color-mix(in srgb, var(--primary) 17%, transparent);
}
& [data-slot="card"] [data-slot="button"]:focus-visible {
  outline: 3px solid color-mix(in srgb, var(--ring) 28%, transparent);
  outline-offset: 2px;
}
& [data-slot="card"] > div > div:nth-child(2) > [data-slot="button"],
& [data-slot="card"] > div > div[style*="grid-template-columns"] [data-slot="button"] {
  border-color: transparent;
  background: var(--primary);
  color: var(--primary-foreground);
  box-shadow: 0 7px 14px color-mix(in srgb, var(--primary) 20%, transparent);
}
& [data-slot="card"] > div > div[style*="border-top"] {
  margin: .15rem .25rem 0;
  padding-top: .8rem !important;
  border-top-color: color-mix(in srgb, var(--border) 78%, transparent) !important;
}
@media (max-width: 560px) {
  & [data-slot="card"] { border-radius: 18px; }
  & [data-slot="card"] > div > div:nth-child(2) { padding-inline: .55rem; }
}
@media (prefers-reduced-motion: reduce) {
  & [data-slot="card"],
  & [data-slot="card"] *,
  & [data-slot="card"]::before { transition: none !important; animation: none !important; }
  & [data-slot="card"]:hover,
  & [data-slot="card"] > div > div[style*="grid-template-columns"] > div:hover,
  & [data-slot="card"] > div > div[style^="padding: var(--density-padding)"]:hover { transform: none; }
}
`
export function visible(items: Option[], value: Choice) {
  const filtered = items.filter((item) =>
    (item.company + ' ' + item.name).toLowerCase().includes(value.search.toLowerCase())
  )
  const pages = Math.max(1, Math.ceil(filtered.length / 4))
  const page = Math.min(value.page, pages)
  return { rows: filtered.slice((page - 1) * 4, page * 4), page, pages, count: filtered.length }
}
export function renderLedger(
  id: string,
  version: number,
  role: FinanceRole,
  value: Choice,
  options: Option[]
): TMessageContentWidget {
  const { content, text, badge, button, column, row, field, tile, edge, render } = formWidget(provider, id, version)
  const { rows, page, pages, count } = visible(options, value)
  const picked = options.find((o) => o.ref === value.choice?.book)
  if (value.status !== 'pending') {
    content.push(
      row([text(value.status === 'submitted' ? '已选择账簿' : '已取消选择', 'h3'), badge(roles[role].title)])
    )
    if (value.status === 'submitted')
      content.push(
        text(picked ? [picked.company, picked.name, value.choice?.period].join(' · ') : '原账簿不可用', 'caption')
      )
  } else {
    content.push(row([text('选择账簿与期间', 'h2'), badge(roles[role].name + ' · ' + roles[role].title)]))
    if (!picked) {
      const search = field('搜索企业或账簿', 'search', value.search)
      content.push(
        row(
          [
            column([search], { flex: '1 1 10rem' }),
            button('搜索', 'search', {}, false, ['search']),
            ...(value.search ? [button('重置', 'reset')] : [])
          ],
          { alignItems: 'flex-end' }
        )
      )
      if (!rows.length) content.push(text('没有匹配的可用账簿，请调整关键词。', 'caption'))
      const cards = rows.map((item) => {
        const month = item.months.find((m) => m.period === value.requested) ?? item.months.at(-1)
        return column(
          [
            text(item.company, 'caption'),
            text(item.name, 'h3'),
            row(
              [
                badge(month ? month.period + ' · ' + month.state : '待启用'),
                ...(month ? [button('选择 →', 'pick', { book: item.ref, revision: String(item.revision) })] : [])
              ],
              { marginTop: 'auto' }
            )
          ],
          tile
        )
      })
      if (cards.length)
        content.push(
          column(cards, {
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, max(16rem, 34%)), 1fr))',
            gap: 'var(--density-padding)'
          })
        )
      content.push(
        row([
          text('共 ' + count + ' 本 · 第 ' + page + ' / ' + pages + ' 页', 'caption'),
          row([...(page > 1 ? [button('上一页', 'prev')] : []), ...(page < pages ? [button('下一页', 'next')] : [])], {
            justifyContent: 'flex-end'
          })
        ])
      )
    } else {
      const current = value.choice
      const month = picked.months.find((m) => m.period === current?.period)
      const fresh = !!month && current?.revision === picked.revision
      content.push(
        column(
          [
            text(picked.company, 'caption'),
            text(picked.name, 'h3'),
            badge(fresh ? month.period + ' · ' + month.state : '账簿版本已更新，请重新选择期间。')
          ],
          tile
        )
      )
      if (value.requested && !picked.months.some((m) => m.period === value.requested))
        content.push(text('该账簿没有所请求的期间，请另选期间或更换账簿。', 'caption'))
      content.push(text('会计期间', 'caption'))
      content.push(
        row(
          picked.months.map((m) =>
            button(
              m.period,
              'month',
              { period: m.period, revision: String(picked.revision) },
              fresh && m.period === month.period
            )
          ),
          { justifyContent: 'flex-start' }
        )
      )
      content.push(row([button('更换账簿', 'back'), ...(fresh ? [button('确认并继续', 'confirm', {}, true)] : [])]))
    }
    content.push(
      row([text('仅查询已授权账簿', 'caption'), button('取消', 'cancel')], {
        borderTop: edge,
        paddingTop: 'var(--density-padding)'
      })
    )
  }
  return render(value.status, {}, ledgerWidgetCss)
}
