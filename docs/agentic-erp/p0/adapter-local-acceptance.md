# P0-007 / P0-008 本地验收回执

验收日期为 2026-12-28。本回执只记录可复核的结果，不包含登录凭据、JWT 或数据库内容。

## 自动化验证

| 命令 | 结果 |
| --- | --- |
| `corepack pnpm run verify:erp-adapters` | `VERIFY_ERP_ADAPTERS_EXIT:0`，Finance 3 files / 11 tests，Procurement 2 files / 10 tests |
| `corepack pnpm run verify:erp-contracts` | `VERIFY_ERP_CONTRACTS_EXIT:0`，erp-core 30 tests，Procurement contract 10 tests，Pipeline 6 tests |
| `corepack pnpm --filter @xpert-ai/plugin-finance build` | `FINANCE_BUILD_EXIT:0` |
| `corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison build` | `PROCUREMENT_BUILD_EXIT:0` |

独立适配器入口由各插件 package script 提供。

```sh
corepack pnpm --filter @xpert-ai/plugin-finance test:erp-adapter
corepack pnpm --filter @xpert-ai/plugin-procurement-quote-comparison test:erp-adapter
```

## Xpert 本地运行时

平台检查结果为 `Status: ready`。

- source checkout 为 `/Users/xpertai07/Pro/xpert`
- API readiness 为 `http://localhost:3000/api/health/ready`
- Cloud 为 `http://localhost:4200`
- `industry-solutions` 在 plugin workspace allowlist 内
- 本轮使用 `plugin:deploy:local` source-code refresh Finance `0.13.4` 和 Procurement `0.2.1`
- 最终 Procurement 刷新 manifest 为 `/tmp/erp-p0-008-procurement-deployment-final.json`
- 两次部署回执均为 staged successfully，随后重启 API
- 重启后的 API readiness 返回 `status=ready`

重启后的 descriptor 查询结果如下。

| Plugin | currentVersion | runningVersion | installedVersion | loadStatus | source | effectiveInCurrentScope | loadError |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `@xpert-ai/plugin-finance` | `0.13.4` | `0.13.4` | `0.13.4` | `loaded` | `code` | `true` | `null` |
| `@xpert-ai/plugin-procurement-quote-comparison` | `0.2.1` | `0.2.1` | `0.2.1` | `loaded` | `code` | `true` | `null` |

## 验收层级和限制

- 适配器和 Core 契约由测试直接验证。
- Xpert API readiness 和 descriptor `loaded` 证明本轮产物已进入运行时。
- 本回执没有把 UI 点击或真实业务数据调用伪装成自动化证据。当前环境没有在本轮创建新的持久化采购项目或账簿，因此 Workbench 中的真实 handoff 点击仍需用已有业务数据由验收者执行。
- UI 验收应按 [`adapter-readiness.md`](./adapter-readiness.md) 的步骤操作，重点检查 projection、人工批准、Finance handoff、posting preview、receipt、scope、revision 和 evidence digest。
