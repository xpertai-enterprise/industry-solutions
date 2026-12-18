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
