# Agentic ERP · P0 设计与契约

这是 Agentic ERP 的第一个设计切片。P0 的目标是让不同贡献者可以在清晰的业务边界内并行开发，先冻结共享契约和适配方式，再进入 P1 的进销存财务闭环。

## P0 目标

1. 盘点现有插件的业务边界、数据所有权、安装级别、证据和测试方式。
2. 通过 [插件盘点](./plugin-inventory.md) 确认哪些能力可以复用，哪些能力仍属于垂直场景。
3. 通过 [ERP Core RFC](./erp-core-rfc.md) 冻结第一版共享契约，不直接搬迁现有实体。
4. 通过 [第一批 Issue](./issues.md) 组织契约、适配器、测试和文档的认领。
5. 通过 [适配器盘点](./adapter-readiness.md) 记录 Finance 与 Procurement 的模型、测试和跨模块协作边界。

## 当前实现状态

`P0-002` 到 `P0-011` 已有第一版本地实现，位于 [`packages/erp-core`](../../../packages/erp-core)、Finance General Ledger 和 Procurement Quote Comparison。它覆盖共享契约、只读适配器、SOP handoff、契约测试、跨插件 fixture、采购到财务预览验收样例和 App 发布元数据检查。

P0-009 的失败矩阵与本地回执见 [`p0-009-local-acceptance.md`](./p0-009-local-acceptance.md)。
P0-010 的可执行验收样例见 [`procurement-to-ledger-acceptance.md`](./fixtures/procurement-to-ledger-acceptance.md)。

## P0 的交付顺序

```text
插件盘点与边界确认
        ↓
ID / 作用域 / 引用契约
        ↓
文档状态 / 审批 / Agent 动作 / 证据 / 事件契约
        ↓
packages/erp-core 共享契约包
        ↓
Finance General Ledger 与 Procurement Quote Comparison 只读适配器试点
        ↓
跨插件 fixture、契约测试和验收脚本
```

## P0 不做的事情

- 不创建全局 ERP 数据库，不把现有插件的实体迁入一个共享 schema。
- 不替换 Xpert 平台的租户、组织、用户、权限、Assistant 或 Project 模型。
- 不把财务、采购、CRM、制造的业务规则放进一个通用服务。
- 不在 P0 自动过账、付款、发薪、调库存或结账。
- 不为了统一目录而修改现有插件的运行时代码。

## 设计包

| 文档 | 用途 | 读者 |
| --- | --- | --- |
| [插件盘点](./plugin-inventory.md) | 现有 14 个插件的能力、边界、成熟度和 P0 接入建议 | 业务负责人、维护者、认领者 |
| [ERP Core RFC](./erp-core-rfc.md) | `packages/erp-core` 的目标、契约、目录结构、依赖规则和迁移策略 | 领域工程师、Agent 工程师、平台维护者 |
| [第一批 Issue](./issues.md) | 可直接复制到 GitHub 认领的 P0 任务、依赖和验收标准 | 所有社区贡献者 |
| [适配器盘点](./adapter-readiness.md) | Finance 与 Procurement 的模型、测试、适配器和岗位/SOP 交接边界 | 领域工程师、流程负责人、测试工程师 |

## P0 完成条件

- 盘点表每个插件都有明确的业务事实所有权和 P0 接入边界。
- RFC 的开放问题得到维护者和至少一个业务领域贡献者评审。
- `packages/erp-core` 可以独立安装、类型检查和运行契约测试。
- 至少 Finance General Ledger 与 Procurement Quote Comparison 各完成一个只读适配器。
- 一条虚构采购到财务的跨插件样例可以通过引用、事件、证据和审计链回到来源单据。
- PR 能够说明兼容版本、权限边界、失败路径和未做事项。

本目录当前只包含设计和 Issue 草稿。它们没有创建远程 GitHub Issue，也没有改变现有插件实现。
