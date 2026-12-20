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
  return render(value.status)
}
