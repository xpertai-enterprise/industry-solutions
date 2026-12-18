# BOM Review Remote Component Sources

`../app.js` is the single-file iframe entry consumed by the Xpert remote component provider. Edit these TypeScript ES module sources instead, then regenerate the bundled entries:

```bash
pnpm --filter @xpert-ai/plugin-bom build:remote
```

Check that each source module parses correctly and the generated entry is up to date:

```bash
pnpm --filter @xpert-ai/plugin-bom typecheck:remote
```

The shared generator runs `tsc --noEmit` through the Nx check target and uses esbuild to bundle `main.ts` into one browser IIFE, so the runtime contract stays unchanged while the UI code remains split by responsibility.
