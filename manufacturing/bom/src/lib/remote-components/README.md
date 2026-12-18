# BOM Remote Components

Each remote component keeps TypeScript source under its own `src/` directory and generates a single `app.js` iframe entry for the Xpert remote component provider.

```bash
pnpm --filter @xpert-ai/plugin-bom build:remote
```

Use the check target before committing changes:

```bash
pnpm --filter @xpert-ai/plugin-bom typecheck:remote
```

The check target runs TypeScript with `tsconfig.json`, then verifies the generated `app.js` files are up to date.
