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
type Surface = TMessageContentWidget['data']['widgets'][number]
type Message = NonNullable<Surface['messages']>[number]
type Component = NonNullable<Message['surfaceUpdate']>['components'][number]
type Style = Record<string, number | string>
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
  const components: Component[] = []
  const surfaceId = id + '-' + version
  const actions = new Set<string>()
  const literal = (literalString: string) => ({ literalString })
  function add(component: Component['component']) {
    const key = surfaceId + '-' + components.length
    components.push({ id: key, component })
    return key
  }
  const text = (caption: string, usageHint: 'body' | 'caption' | 'h2' | 'h3' = 'body', style?: Style) => {
    const Text = { text: literal(caption), usageHint, ...(style && { style }) }
    return add({ Text })
  }
  const column = (explicitList: string[], style: Style = {}) => {
    const Column = { children: { explicitList }, style }
    return add({ Column })
  }
  const row = (explicitList: string[], style: Style = {}) => {
    const Row = {
      children: { explicitList },
      style: {
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        gap: 'var(--density-gap)',
        ...style
      }
    }
    return add({ Row })
  }
  // Use the host's A2UI text roles, controls and surface tokens, including during a live theme change.
  const edge = 'thin solid var(--border)'
  const tile: Style = {
    border: edge,
    borderRadius: 'var(--chat-item-radius)',
    padding: 'var(--density-padding)',
    backgroundColor: 'var(--background)'
  }
  const badge = (label: string) =>
    text(label, 'caption', {
      width: 'fit-content',
      fontWeight: 500,
      borderRadius: 'var(--chat-item-radius)',
      color: 'var(--accent-foreground)',
      backgroundColor: 'var(--accent)',
      padding: 'calc(var(--density-gap) / 2) var(--density-gap)'
    })
  const button = (label: string, operation: string, fields: Record<string, string> = {}, primary = false) => {
    const name = provider + '.' + operation
    actions.add(name)
    const context = [
      { key: 'version', value: literal(String(version)) },
      ...Object.entries(fields).map(([key, v]) => ({ key, value: literal(v) }))
    ]
    const Button = {
      child: text(label),
      primary,
      action: {
        name,
        context: operation === 'search' ? [...context, { key: 'search', value: { path: '/search' } }] : context
      },
      style: { flex: '0 0 auto' }
    }
    return add({ Button })
  }
  const { rows, page, pages, count } = visible(options, value)
  const picked = options.find((o) => o.ref === value.choice?.book)
  const content: string[] = []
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
      const search = add({ TextField: { label: literal('搜索企业或账簿'), text: { path: '/search' } } })
      content.push(
        row(
          [
            column([search], { flex: '1 1 10rem' }),
            button('搜索', 'search'),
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
  const Card = {
    child: column(content, { gap: 'var(--density-padding)' }),
    style: { width: '100%', maxWidth: '48rem' }
  }
  const root = add({ Card })
  return {
    id,
    type: 'component',
    data: {
      category: 'Dashboard',
      type: 'Widget',
      widgets: [
        {
          name: value.status === 'pending' ? surfaceId : value.status,
          // The initial list may arrive before the agent has reached the input checkpoint.
          requiresIdleThread: value.status === 'pending',
          serverActions: [...actions],
          messages: [
            { surfaceUpdate: { surfaceId, components } },
            { dataModelUpdate: { surfaceId, contents: [{ key: 'search', valueString: value.search }] } },
            { beginRendering: { surfaceId, root } }
          ]
        }
      ]
    }
  }
}
