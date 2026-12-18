# Xpert Solutions

Enterprise solutions are managed as a pnpm workspace. Project packages may live at any depth under the declared domain roots, so a domain can organize code by industry, product, service, or shared package without updating the workspace for every new level.

## Layout

```text
apps/**             deployable applications
packages/**         shared internal packages
plugins/**          cross-domain plugins
solutions/**        general solution projects
manufacturing/**    manufacturing domain projects
finance/**          finance domain projects
sales/**             sales domain projects
```

Every directory below these roots that contains a `package.json` is discovered as a workspace project. Generated directories such as `node_modules`, `dist`, and `coverage` are excluded.

See [INDUSTRY_APPS.md](INDUSTRY_APPS.md) for the categorized community apps migrated into this workspace.

## Commands

Run all commands from the repository root with Corepack so the pinned pnpm version is used:

```bash
corepack pnpm install
corepack pnpm projects
corepack pnpm build
corepack pnpm typecheck
corepack pnpm test
corepack pnpm verify
```

Recursive commands use `--if-present`, allowing projects at different maturity levels to expose only the lifecycle scripts they support.

### Build one package

Use the package name from its `package.json` with pnpm's native workspace filter:

```bash
# Build exactly one package
corepack pnpm --filter @xpert-ai/plugin-bom run build

# Build the package and all of its workspace dependencies
corepack pnpm --filter @xpert-ai/plugin-bom... run build

# A relative directory filter is also supported
corepack pnpm --filter ./manufacturing/bom run build
```

The unfiltered root command still builds every workspace package in dependency order:

```bash
corepack pnpm build
```

`@xpert-ai/plugin-bom` treats its Remote Component web applications as required plugin assets. Its `build` command regenerates every Remote Component `app.js`, generates the Drawing Material `app.css`, builds the server entry, copies all runtime assets into `dist`, and fails if the copied Remote assets are missing or differ from the generated files.

### Pack the BOM plugin for platform installation

Use pnpm's standard pack command to create an npm-compatible `.tgz` archive:

```bash
# Start from the repository root
cd manufacturing/bom
mkdir -p ../../artifacts
corepack pnpm pack --pack-destination ../../artifacts
```

The package's `prepack` script runs the complete BOM build before creating the archive. The resulting file is:

```text
artifacts/xpert-ai-plugin-bom-<version>.tgz
```

The archive contains the built `dist` entrypoint, Remote Component assets, assistant YAML files, documentation, `README.md`, and `package.json`. It does not include development sources, test output, temporary files, or `node_modules`.

Inspect the archive before distributing it:

```bash
tar -tzf ../../artifacts/xpert-ai-plugin-bom-<version>.tgz
shasum -a 256 ../../artifacts/xpert-ai-plugin-bom-<version>.tgz
```

Install it in the platform from **Settings → Plugins → Install Plugins → Archive file**. The BOM plugin declares `level: tenant`, so install it from tenant scope and restart the API service when the platform reports that activation requires a restart.

Before packing a new release, keep the version in `manufacturing/bom/package.json` aligned with `plugin.meta.version` in `manufacturing/bom/src/index.ts`. The package's `"private": true` setting prevents registry publication but does not prevent `pnpm pack`.

The archive intentionally excludes `node_modules`. During installation the platform installs the package's runtime dependencies, so the API service must be able to resolve those dependencies from its configured npm registry or cache.

### Xpert Finance general ledger

[General ledger](finance/general-ledger/README.md) is an AGPL-3.0 industry solution for a two-period accounting exercise. Four independent Assistants can investigate entries, review evidence and compare scenarios in a Xpert group. All examples use fictional data.

Use Node.js 22.13 or later and the workspace version of pnpm. Run the accounting tests without a Xpert server:

```bash
corepack pnpm --filter @xpert-ai/plugin-finance test:ledger
node finance/general-ledger/design/verify-case.mjs
```

For full workspace builds and plugin tests, follow the [Finance setup](finance/general-ledger/README.md#本地开发) after installation. The plugin needs a Xpert build with the ResourceCard Action Gateway. The published SDK through 3.43.1 lacks those exports. See the [domain model and ER diagrams](finance/general-ledger/design/05-domain.md) and [integration guide](finance/general-ledger/docs/integration.mdx).

### Sales reconciliation plugin

`finance/sales-reconciliation` is a system-level Agentic App for SAP and Golden
Tax reconciliation. It includes a six-module Workbench Remote Component,
13 Agent middleware tools, Managed Queue processing, Workspace Files imports and
exports, scoped persistence, an Assistant template, four demo workbooks and a
deterministic browser E2E.

```bash
corepack pnpm --filter @xpert-ai/plugin-sales-reconciliation run verify
cd finance/sales-reconciliation
corepack pnpm pack --pack-destination ../../artifacts
```
