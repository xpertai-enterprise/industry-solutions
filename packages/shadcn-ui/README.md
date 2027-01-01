# Shared UI icons

Use the shared `Icon` component with named exports from `@hugeicons/core-free-icons`. Declare the free icon package in each consuming workspace project. The shared components use `@hugeicons/react` to render SVG elements and forward refs.

```tsx
import { Add01Icon } from '@hugeicons/core-free-icons'
import { Button, Icon } from '@xpert-ai/shadcn-ui'

export function CreateButton({ label }: { label: string }) {
  return (
    <Button>
      <Icon icon={Add01Icon} />
      {label}
    </Button>
  )
}
```

Icons are decorative by default. Give icon-only controls a localized accessible name. Use `IconSvgElement` for icon data in navigation or menu definitions. Import individual icons by name so bundlers can exclude unused graphics.

## Host theme bridge

Remote App Views must inherit the Xpert host theme instead of defining a local
palette. Import `applyRemoteComponentTheme` from `@xpert-ai/shadcn-ui/theme` in
the remote-component initialization callback and pass the host locale and
`theme` object received from the platform.

```ts
import { applyRemoteComponentTheme } from '@xpert-ai/shadcn-ui/theme'

applyRemoteComponentTheme(locale, theme)
```

The bridge maps host `theme.tokens` to `--xui-*` variables, applies light or
dark mode, sets the document language, and installs the Shadcn semantic
variables. `installShadcnThemeVars` remains available for Views that already
receive and apply the host tokens themselves. Use semantic variables such as
`--background`, `--foreground`, `--primary`, `--success`, `--warning`,
`--info`, `--border`, `--ring`, and `--radius-*` in shared and App UI.
