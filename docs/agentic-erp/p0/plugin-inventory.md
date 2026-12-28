# Agentic ERP · 现有插件盘点

盘点基于当前 `industry-solutions` 工作区的 `package.json`、`.xpertai-plugin/plugin.json`、源码目录、README、迁移、Blueprint、Remote View 和测试脚本。这里的“成熟度”描述当前可观察到的工程证据，不代表生产 ERP 功能已经完整。

## 盘点结论

当前仓库有 14 个业务插件和 1 个共享 UI 包。

- **事实型业务插件**：`finance/general-ledger`、`sales/crm`、`manufacturing/procurement-quote-comparison`、`manufacturing/smart-maintenance` 等已经维护业务实体、服务或台账。
- **流程型 Agentic App**：`margin-improvement`、`order-evidence`、`factory-operations`、`material-identity-governance`、`ev-motor-lifecycle`、`bom-lifecycle` 重点在 Project Pipeline、Blueprint、Assistant 协作和人工批准。
- **Ontology / Workbench 型插件**：`bom`、`sales-ontology`、`valve-business-workbench`、`crm` 的一部分能力依赖 Ontology、Remote View、Agent 工具和上下文操作。
- **打包方式不一致**：有些插件有 `.xpertai-plugin/plugin.json`，有些只在 `package.json` 声明 `xpert.plugin`。有些包明确声明 `AGPL-3.0`，有些包缺少 `license` 字段或根部许可证文件。
- **共享契约缺口**：没有统一的 Party、Item、UOM、Organization、Location、Document、Approval、Evidence、Event 和 Agent Action 契约。各插件的实体、常量、状态、权限和审计模型仍由自己定义。
- **安装级别不能直接推断业务边界**：`system` / `tenant` 是宿主安装范围，不等于业务数据可以跨组织共享。任何 ERP Core 契约都必须继续携带租户和组织作用域。

## 插件总览

| 插件 | 安装级别 / 命名空间 | 当前业务事实与能力 | 主要工程证据 | P0 接入建议 |
| --- | --- | --- | --- | --- |
| `finance/general-ledger` `@xpert-ai/plugin-finance` | tenant / `finance` | 总账、现金簿、银行、辅助账、工资、资产、结账、报表、四岗 Assistant 团队 | 领域模型、应用服务、Repository、审计、Preview、`verify:*` 脚本，AGPL-3.0 | 作为财务过账的事实拥有者，先实现只读 `DocumentRef` / `PostingPreview` 适配器，不迁移现有实体 |
| `finance/margin-improvement` `@xpert-ai/plugin-margin-improvement` | tenant / `margin_improvement` | 毛利偏差、Ontology 分析、Project Pipeline、人工批准和受控执行 | TypeORM 实体、Blueprint、appConfig、工具、模板、服务测试，AGPL-3.0 | 复用 Evidence、Approval、Action Intent 契约，保留分析数据和项目流程的本地所有权 |
| `finance/sales-reconciliation` `@xpert-ai/plugin-sales-reconciliation` | system / `sales_reconciliation` | SAP 与金税发票对账、规则治理、复核、封账导出和审计 | 3 个迁移、实体、对账引擎、导出、Project Type、Remote build；`package.json` 未声明 license | 做外部凭证引用和审计事件适配器，补齐许可证和清晰的包级边界 |
| `manufacturing/bom` `@xpert-ai/plugin-bom` | tenant / `bom` | BOM 文档接收、物料本体、图纸物料分析、快速报价、多个 Remote View 和 Assistant | 大量领域服务、视图 Provider、Ontology 导出、远程组件和验证脚本；缺少 `.xpertai-plugin/plugin.json` 与包级 license | 作为 Item / BOM / Quote 的垂直事实拥有者，先输出只读 ItemRef、BOMRef 和 EvidenceRef |
| `manufacturing/bom-lifecycle` `@xpert-ai/plugin-bom-lifecycle` | tenant / `bom_lifecycle` | BOM 生命周期、工程变更、特征规则、文档提取、供应和履约协作 | 大型领域目录、21 个迁移、多个 Agent 角色、Project Pipeline、演进测试；包级 license 未声明 | 不共享内部表，先定义 ChangeRequest、Revision 和 ImpactReport 的外部引用 |
| `manufacturing/ev-motor-lifecycle` `@xpert-ai/plugin-ev-motor-lifecycle` | tenant / `ev_motor` | 电机订单、工程、交付、现场质量和经验复用 | 实体、Store、Process、Project、Projection、Blueprint、Remote View、3 组测试，AGPL-3.0 | 作为序列号和订单追溯试点，验证 AggregateRef、EventEnvelope 和 EvidenceRef |
| `manufacturing/factory-operations` `@xpert-ai/plugin-factory-operations` | tenant / `factory_ops` | 工厂异常调查、恢复批准、执行、验证、管理监控和 Assistant Profile | TypeORM 实体、审批策略、Blueprint、Remote / MCP、运行时权限测试，AGPL-3.0 | 验证 ApprovalDecision、AgentActionIntent 和人类确认记录，不共享工厂业务表 |
| `manufacturing/material-identity-governance` `@xpert-ai/plugin-material-identity-governance` | tenant / `material_identity` | 物料编码、重复识别、冲突治理、候选变更、Profile 和 Pipeline | 物料治理域、身份规则、实体、Pipeline、Ontology、Profile、E2E 脚本，AGPL-3.0 | 作为 Item 主数据治理候选拥有者，先定义 ItemRef 和 ChangeRequest 的适配规则 |
| `manufacturing/order-evidence` `@xpert-ai/plugin-order-evidence` | tenant / `order_evidence` | 一张制造订单的合同、工程、采购、计划、质量和售后证据，六个专业 Assistant 与人工批准 | Blueprint、fixtures、appConfig、角色策略、工具、路由测试，AGPL-3.0 | 作为 Evidence / Approval / Cross-document Link 的场景验证者，不取得其他插件的数据所有权 |
| `manufacturing/procurement-quote-comparison` `@xpert-ai/plugin-procurement-quote-comparison` | system / `procurement` | 采购需求、供应商报价、逐项匹配、风险、交期决定和受控复核 | 5 个迁移、TypeORM 实体、事件日志、View Provider、Remote View；缺少 `.xpertai-plugin/plugin.json` | 作为 P0 第一适配器，输出 PurchaseRequestRef、QuoteRef、DecisionRef 和只读事件 |
| `manufacturing/smart-maintenance` `@xpert-ai/plugin-smart-maintenance` | tenant / `smart_maintenance` | 报修资料接收、工单、服务数据和 Agent 辅助补全 | TypeORM 实体、Middleware、Service、View Provider、Remote 组件和测试；缺少 `.xpertai-plugin/plugin.json` | 作为服务工单的垂直试点，验证 ActorScope、ActionIntent 和证据失败原因 |
| `manufacturing/valve-business-workbench` `@xpert-ai/plugin-valve-business-workbench` | system / `valve_business_workbench` | 阀门工程对象 360、Ontology 初始化、治理提案、上下文操作和 Skill | Ontology 定义、Proposal / ActionEvent 实体、Remote View、Skill、契约测试，AGPL-3.0 | 作为跨上下文导航和受控提案的参考，不能把阀门 Ontology 直接升格为 ERP Core |
| `sales/crm` `@xpert-ai/plugin-crm` | tenant / `crm` | 元数据驱动的客户、联系人、活动、关系、View 和 Agent 工具 | 对象 / 字段 / 关系 / 记录实体、seed、View Provider、Remote View、Assistant 模板，AGPL-3.0 | 作为 Party / Contact / Activity 的候选适配器，先保留 CRM 的可配置 schema |
| `sales/sales-ontology` `@xpert-ai/plugin-sales-ontology` | system / `sales_ontology` | 销售感知、建议、决策运行、行动提案、执行日志和提醒 | 多类决策实体、Ontology 客户端、Remote View、演示 seed；AGPL-3.0 | 作为 Agent Action / Decision / ExecutionLog 的分析型参考，暂不作为销售订单事实源 |

## Ownership freeze

P0-001 uses maintainer roles instead of personal usernames so ownership remains
stable when contributors change. The owner role is accountable for business
facts and boundary decisions. The backup role reviews changes when the owner is
unavailable. Neither role grants permission to read another plugin's tables.

| Plugin namespace | Owner role | Backup role | Frozen boundary |
| --- | --- | --- | --- |
| `finance` | Finance domain maintainer | ERP platform maintainer | Ledger, cash, banking, subledger, close, and Finance posting facts |
| `margin_improvement` | Finance analytics maintainer | Finance domain maintainer | Margin observations, causes, recommendations, and corrective-action facts |
| `sales_reconciliation` | Finance integration maintainer | Finance domain maintainer | External sales and tax reconciliation facts and exports |
| `bom` | Manufacturing engineering maintainer | Master data maintainer | BOM document intake, item analysis, and quote facts |
| `bom_lifecycle` | Manufacturing engineering maintainer | Purchase & Procurement maintainer | BOM revisions, engineering changes, and impact facts |
| `ev_motor` | Manufacturing lifecycle maintainer | Quality maintainer | Motor order, serial trace, delivery, and field-quality facts |
| `factory_ops` | Manufacturing operations maintainer | Quality and safety maintainer | Incident investigation, recovery plans, and production evidence |
| `material_identity` | Master data maintainer | Manufacturing engineering maintainer | Material identity, duplicate detection, and governed changes |
| `order_evidence` | Cross-App evidence maintainer | Manufacturing operations maintainer | Order-level source documents, approvals, and delivery evidence |
| `procurement` | Purchase & Procurement maintainer | Finance integration maintainer | Purchase comparison, supplier quotes, recommendations, and procurement decisions |
| `smart_maintenance` | Service and maintenance maintainer | Manufacturing operations maintainer | Repair intake, work orders, service records, and maintenance evidence |
| `valve_business_workbench` | Manufacturing domain maintainer | Ontology and Workbench maintainer | Valve engineering objects, proposals, and governed context actions |
| `crm` | Sales and CRM maintainer | Master data maintainer | Parties, contacts, activities, relationships, and CRM configuration |
| `sales_ontology` | Sales decision maintainer | Agent platform maintainer | Sales observations, decisions, proposals, execution logs, and reminders |

This matrix freezes the P0 implementation boundary. Personal maintainers can be
assigned in GitHub without changing the owner role or moving business facts
into `erp-core`.

## 按 ERP Core 契约的接入矩阵

| 契约 | 第一批来源 | 目前状态 | P0 处理 |
| --- | --- | --- | --- |
| Party / Contact | `sales/crm`、`finance/general-ledger` 的往来单位 | 各自模型，命名未统一 | 先做只读 `PartyRef` 和来源映射，不合并表 |
| Item / BOM / Revision | `material-identity-governance`、`bom`、`bom-lifecycle` | 物料身份、本体、BOM 和特征规则分散 | 由来源插件保留事实，Core 只提供引用、版本和变更影响契约 |
| Organization / Location | 多个插件的项目、工厂、仓库或组织配置 | 作用域和业务位置概念混用风险 | 复用宿主 tenant / organization，补充 ERP 业务位置的引用类型 |
| Document / Lifecycle | Finance、采购、对账、订单证据、工厂流程 | 状态机按场景定义 | 冻结通用生命周期意图和来源 / 目标引用，允许领域状态扩展 |
| Approval / Human decision | Finance、Order Evidence、Factory Operations、Margin Improvement | 角色、批准点、版本校验各自实现 | 统一决策记录、预期 revision、证据和拒绝 / 退回原因 |
| Evidence / Audit | General Ledger、Order Evidence、对账、制造流程 | 多种日志、文件、输出和证据格式 | 统一引用和哈希 / 版本字段，不复制原始文件 |
| Agent Action | 几乎所有 Agentic App | 工具和执行回执名称各异 | 统一 query / draft / execute 意图和确认状态，不改变宿主工具协议 |
| Event / Correlation | 采购事件日志、Finance 订阅、Project Pipeline、执行记录 | 没有跨插件 Envelope | 先做内存 / fixture 级事件契约，P1 再决定 outbox 或平台事件适配 |

## P0 发现的风险

1. **把“主数据”误解成统一数据库**。CRM、物料治理和 BOM 都有自己的事实模型，Core 只能先做引用和契约。
2. **把 system / tenant 当成业务数据共享许可**。任何引用都必须重新验证 tenant、organization 和调用者权限。
3. **把 Agent 工具名称当成业务契约**。工具名可以变，业务引用、动作类型、revision 和证据必须稳定。
4. **把生成的 Remote View 当成源代码**。现有仓库同时存在 TSX 源码和生成资产，P0 只定义契约，不改变构建产物策略。
5. **许可证和发布元数据不完整**。P0 需要先补齐新包的 SPDX、第三方声明和宿主 SDK peer 依赖规则。

## 推荐的第一条验证链

选择 `manufacturing/procurement-quote-comparison` 与 `finance/general-ledger`，原因是两个插件都已有可观察的业务边界和验证脚本，且能形成采购到财务的最小路径。

```text
虚构采购需求
  → 供应商报价比较
  → 人工确认采购决定
  → 只读生成 PurchaseRequestRef / QuoteDecisionRef
  → Finance 读取外部业务引用
  → 生成 PostingPreview，不执行过账
  → 回到来源单据、证据和审计记录
```

这条链先验证引用、权限、revision、证据和失败恢复。真实采购单、付款和过账留到 P1，并在 P1 单独设计执行授权。
