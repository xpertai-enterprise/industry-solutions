# P1-A-001 Adapter Registry 与 Receipt 幂等性本地验收回执

验收日期为 2026-12-28。本回执覆盖 `erp-core` descriptor contract、
`erp-xpert-runtime` 到 Xpert Project Pipeline registry 的桥接，以及 Procurement
业务 receipt 的重复键和并发竞争行为。

## 本轮实现

- `packages/erp-xpert-runtime/src/erp-xpert-runtime.registry.ts` 为每个
  `scopeKey + kind + adapterRef` 保存 runtime binding。
- 同一作用域、同一 adapter 实例的重复注册是幂等操作。
- 同一作用域、同一 owner 的不同 provider 被稳定拒绝为 `adapter_conflict`。
- 不同组织作用域可以注册同一 contract ref 的不同 provider，并由 Plugin SDK
  按 actor scope 解析；跨 Plugin takeover 仍交给 SDK 的 owner-conflict 规则。
- `ProcurementErpRuntimeService.saveReceipt` 在数据库唯一键竞争后重新读取 scoped
  row，匹配 digest 时返回已有 receipt，digest 不匹配时返回 `receipt_conflict`，
  不暴露数据库驱动特定的 duplicate-key 错误。

## Registry 行为矩阵

| 场景 | 结果 | 测试 |
| --- | --- | --- |
| descriptor 首次注册 | snapshot 可见 | `packages/erp-core/test/registry.spec.ts` |
| 相同 descriptor 重复注册 | 返回同一 descriptor | `registry.spec.ts` |
| 相同 ref 不同 descriptor | `adapter_conflict` | `registry.spec.ts` |
| runtime provider 首次注册 | SDK registry 可按 actor 解析 | `packages/erp-xpert-runtime/test/erp-xpert-runtime.registry.spec.ts` |
| 同 scope 同实例重复注册 | 幂等，不重新替换 provider | `erp-xpert-runtime.registry.spec.ts` |
| 同 scope 同 owner 不同实例 | `adapter_conflict` | `erp-xpert-runtime.registry.spec.ts` |
| 同 ref 不同 organization | 各自解析到本组织 provider | `erp-xpert-runtime.registry.spec.ts` |
| 跨 Plugin takeover | SDK owner conflict | `erp-xpert-runtime.registry.spec.ts` |
| 未注册 ref | `adapter_not_registered` 或 unavailable | `registry.spec.ts`、runtime registry spec |

## Receipt 行为矩阵

| 场景 | 结果 | 测试 |
| --- | --- | --- |
| 首次保存 | `persisted=true` | `procurement-erp-runtime.service.spec.ts` |
| 同 key、同 digest 再保存 | `persisted=false`，返回已有 receipt | 同上 |
| 同 key、不同 digest | `receipt_conflict` | 同上 |
| 唯一键并发竞争后同 digest 回读 | `persisted=false`，返回已提交 receipt | 同上 |
| 唯一键并发竞争后不同 digest | `receipt_conflict` | 同一保存分支保证 |
| evidence digest 不匹配 | `receipt_conflict` | `procurement-erp-runtime.service.spec.ts` |
| 未知 receipt | `receipt_not_found` | 同上 |

## 自动化结果

```text
VERIFY_ERP_P0_P1_EXIT:0
erp-core: 11 files / 34 tests passed
erp-xpert-runtime: 2 files / 6 tests passed
Finance adapter: 3 files / 11 tests passed
Procurement adapter: 2 files / 10 tests passed
Procurement ERP contracts: 3 files / 12 tests passed
Project Pipeline: 1 file / 6 tests passed
Finance build: exit 0
Procurement build: exit 0
```

## Xpert 本地运行时证据

本地环境检查结果为 `Status: ready`。

- Platform：`/Users/xpertai07/Pro/xpert`
- API readiness：`http://localhost:3000/api/health/ready` 返回 `status=ready`
- Cloud：`http://localhost:4200` 可访问
- `industry-solutions` workspace 已在 plugin allowlist
- Procurement 通过 `plugin:deploy:local` refresh 并重启 API
- Finance 与 Procurement descriptor 均为 source `code`、`loadStatus=loaded`、
  `effectiveInCurrentScope=true`、`loadError=null`、`restartRequired=false`
- 运行版本：Procurement `0.2.1`，Finance `0.13.4`

## 尚未宣称的层级

本回执证明了 Core、runtime bridge、Plugin persistence、构建产物和本地 API
admission。它没有伪装成真实业务 UI 验收。要完成 UI 验收，仍需在 Procurement
Workbench 打开一个绑定 Project 的已有比价项目，看到 ERP Runtime registry panel，
执行 review node 后检查 receipt、idempotency key、run ID、digest 和 Project Pipeline
跳转。当前本轮没有创建新的持久化采购项目或账簿。
