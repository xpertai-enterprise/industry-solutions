import type { TMessageContentWidget } from '@xpert-ai/contracts'
type Surface = TMessageContentWidget['data']['widgets'][number]
type Message = NonNullable<Surface['messages']>[number]
type Component = NonNullable<Message['surfaceUpdate']>['components'][number]
type Style = Record<string, number | string>

export function formWidget(provider: string, id: string, version: number) {
  const content: string[] = []
  const values: Record<string, string> = {}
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
  const button = (
    label: string,
    operation: string,
    fields: Record<string, string> = {},
    primary = false,
    keys: string[] = [],
    style: Style = {}
  ) => {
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
        context: [...context, ...keys.map((key) => ({ key, value: { path: '/' + key } }))]
      },
      style: { flex: '0 0 auto', ...style }
    }
    return add({ Button })
  }

  function field(label: string, key: string, value: string) {
    values[key] = value
    return add({ TextField: { label: literal(label), text: { path: '/' + key } } })
  }
  function render(
    status: 'pending' | 'submitted' | 'cancelled',
    style: Style = {},
    css?: string
  ): TMessageContentWidget {
    const Card = {
      child: column(content, { gap: 'var(--density-padding)' }),
      style: { width: '100%', maxWidth: '48rem', ...style }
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
            name: status === 'pending' ? surfaceId : status,
            ...(css ? { css } : {}),
            // The initial list may arrive before the agent has reached the input checkpoint.
            requiresIdleThread: status === 'pending',
            serverActions: [...actions],
            messages: [
              { surfaceUpdate: { surfaceId, components } },
              {
                dataModelUpdate: {
                  surfaceId,
                  contents: Object.entries(values).map(([key, valueString]) => ({ key, valueString }))
                }
              },
              { beginRendering: { surfaceId, root } }
            ]
          }
        ]
      }
    }
  }

  return { content, text, badge, button, column, row, field, tile, edge, render }
}
