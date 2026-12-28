# Agentic ERP · P0 第一批可认领 Issue

下面是 P0 的详细任务草稿。社区贡献者请优先查看 [`docs/community/tasks.md`](../../community/tasks.md)，使用仓库的 GitHub Issue Form 创建或认领任务，再回到本文件阅读完整背景和验收细节。

实现状态：`P0-001` 至 `P0-009` 的第一版所有权矩阵、共享契约、只读适配器和跨插件 fixture 已落地在 [`packages/erp-core`](../../../packages/erp-core)、Finance General Ledger 和 Procurement Quote Comparison。P1-A-001 的 Registry、Xpert runtime bridge 和 receipt 幂等性也已完成第一轮验收，后续 Issue 仍保持为可认领的验收和社区工作草稿。

## 认领规则

- 标题前缀统一使用 `[Agentic ERP][P0]`。
- 认领评论统一使用 `/claim`，并写明个人背景、计划、预计投入和审阅证据。
- 先认领设计和契约，再认领实现和适配器，避免同时修改同一领域实体。
- 每个 PR 都要包含人类可读的变更地图、范围、未做事项、测试命令和实际退出码。AI 辅助开发还要提供 PR review pack、风险关注点和人工已验证行为。
- 业务数据只能使用虚构或已经获授权的脱敏资料。
- 新系统直接使用当前 Entity 和 schema，不添加历史 migration、回填或兼容适配器。

## 依赖关系

```text
P0-001 插件盘点评审
  ├─ P0-002 作用域与 ID
  ├─ P0-003 文档与引用
  ├─ P0-004 审批与 Agent 动作
  └─ P0-005 证据与事件
         ↓
P0-006 packages/erp-core 脚手架
         ├─ P0-007 Finance 只读适配器
         ├─ P0-008 Procurement 只读适配器
         └─ P0-009 契约测试与 fixture
                ↓
          P0-010 跨插件验收样例

P0-011 元数据 / 许可证 / 发布规则
P0-012 社区贡献模板和 RFC 评审流程
```

## P0-001 · 评审并冻结现有插件盘点

- 建议标签：`P0` `docs` `domain-owner`
- 建议认领：ERP 产品负责人、领域维护者
- 依赖：无
- 参考：[插件盘点](./plugin-inventory.md)

### 范围

逐行核对 14 个插件的业务事实拥有者、安装级别、artifact namespace、许可证、测试和打包证据。为每个插件补充一名领域维护者和一个 P1 适配方向。

### 交付物

- 盘点表的审阅意见和修正 PR
- 每个插件的 `owner`、`backup owner` 和 `data boundary`
- 标出需要补齐的 license、manifest、package metadata 和第三方声明

### 验收

- 财务、采购、制造和平台维护者各至少一人确认边界
- 没有插件同时声明同一事实的唯一拥有权
- 未确认的内容标为 `unknown`，没有用推测替代证据

## P0-002 · 定义作用域与稳定 ID 契约

- 建议标签：`P0` `contracts` `security`
- 建议认领：平台工程师、权限 / 数据边界维护者
- 依赖：P0-001

### 范围

实现并评审 `ErpScope`、`ErpActor`、`ErpEntityRef`、ID 生成和解析规则。明确 tenant、organization、workspace、project、user 和 assistant 的使用条件。

### 交付物

- `packages/erp-core/src/scope.ts`
- `packages/erp-core/src/actor.ts`
- `packages/erp-core/src/refs/entity-ref.ts`
- 作用域缺失、越界和 revision 冲突的 schema / unit tests
- 领域插件适配器示例

### 验收

- 所有跨插件引用都有 tenant、organization、plugin、kind 和 id
- display number、标题和自然语言不能通过 schema 校验为主键
- 作用域不匹配返回稳定错误码，测试包含跨组织拒绝场景

## P0-003 · 定义文档生命周期与跨文档引用

- 建议标签：`P0` `contracts` `domain`
- 建议认领：财务或采购领域工程师、业务流程专家
- 依赖：P0-001、P0-002

### 范围

定义 `ErpLifecycleStatus`、`ErpDocumentRef`、来源 / 目标关系、revision 和领域状态扩展。整理 Finance、采购、订单证据和对账中的状态差异。

### 交付物

- `packages/erp-core/src/document/lifecycle.ts`
- `packages/erp-core/src/document/document-envelope.ts`
- `packages/erp-core/src/document/relation.ts`
- 状态转换矩阵和迁移说明

### 验收

- `draft → submitted → in_review → approved / rejected → posted / completed` 的共同语义写清楚
- 采购和财务可以表达来源单据、目标单据和反向单据
- 领域状态可以扩展，但跨插件适配器不依赖未知内部状态

## P0-004 · 定义审批、人工确认和 Agent 动作契约

- 建议标签：`P0` `contracts` `agent`
- 建议认领：Agent 工具工程师、内控 / 财务业务专家
- 依赖：P0-001、P0-002、P0-003

### 范围

定义 `ErpApprovalDecision`、`ErpAgentActionIntent`、确认来源、预期 revision 和拒绝 / 退回原因。明确 query、draft、execute 的权限差异。

### 交付物

- `packages/erp-core/src/approval/`
- `packages/erp-core/src/actions/`
- 一条查询、一条拟稿和一条需真人确认执行的样例
- 失败和重试行为说明

### 验收

- `execute` 不能凭模型文本变成 `human_confirmed`
- 决定记录包含目标、阶段、决定人、revision、证据和时间
- 工具重试、revision 冲突和权限失败均有可识别结果

## P0-005 · 定义证据引用与事件 Envelope

- 建议标签：`P0` `contracts` `audit`
- 建议认领：审计 / 质量专家、平台事件工程师
- 依赖：P0-001、P0-002、P0-003、P0-004

### 范围

定义 `ErpEvidenceRef`、内容完整性字段、`ErpEventEnvelope`、correlation / causation ID 和事件版本。先限定为契约测试和适配器使用。

### 交付物

- `packages/erp-core/src/evidence/`
- `packages/erp-core/src/events/`
- 采购需求 → 报价 → 人工决定 → 财务预览的事件 fixture
- 权限失败时不泄露原文的测试

### 验收

- 证据引用可回到来源插件和 revision
- 事件可以串起同一业务链，但不会把原始敏感文件复制到 Core
- schema 拒绝缺失 scope、aggregate 或 correlationId 的事件

## P0-006 · 创建 `packages/erp-core` 契约包

- 建议标签：`P0` `implementation` `package`
- 建议认领：TypeScript / SDK 工程师
- 依赖：P0-002、P0-003、P0-004、P0-005
- 参考：[ERP Core RFC](./erp-core-rfc.md)

### 范围

按 RFC 创建共享契约包。只包含 Zod schema、纯类型、版本常量、错误码和纯函数，不注册 NestJS、实体、路由或宿主能力。

### 交付物

- `packages/erp-core/package.json`
- RFC 目录中的 `src/`、`test/` 和 README
- package export、peer dependency 和构建脚本
- `LICENSE` / `THIRD_PARTY_NOTICES.md`，当前采用 AGPL-3.0，并记录 Zod 的 MIT 声明

### 验收

- 从干净工作区可完成 install、typecheck、test 和 pack
- Core 不依赖任何业务插件
- 包导出的 schema 和类型有最小使用示例

## P0-007 · Finance General Ledger 只读适配器 · 第一版已实现

- 建议标签：`P0` `adapter` `finance`
- 建议认领：财务领域工程师、插件维护者
- 依赖：P0-006

### 范围

在 `finance/general-ledger` 内新增边界清晰的适配器，将外部业务引用解析为只读账簿摘要和 `PostingPreview`。不执行过账、不改变现有凭证模型。

### 交付物

- `toErpLedgerRef`、`readExternalDocument`、`buildPostingPreview`
- 账户期间、币种、金额精度和权限失败的说明
- 使用虚构采购引用的测试

### 验收

- 预览结果包含来源引用、账簿、期间、借贷行和证据
- 期间关闭、权限不足、revision 冲突和不存在的引用都有稳定失败结果
- 现有 Finance `verify:ledger` 和目标契约测试都通过

本地实现位于 `finance/general-ledger/src/lib/erp-adapter.ts`，当前只生成只读预览，不执行 LedgerService 命令。

## P0-008 · Procurement Quote Comparison 只读适配器 · 第一版已实现

- 建议标签：`P0` `adapter` `procurement`
- 建议认领：采购领域工程师、报价比价插件维护者
- 依赖：P0-006

### 范围

将采购需求、供应商报价、匹配结果、风险和人工决定转换为 Core 的引用、证据和事件。保留比价插件的数据所有权和现有迁移。

### 交付物

- `toErpComparisonCaseRef`、`toErpSupplierQuoteRef`、`toErpRecommendationRef`、`toErpSourceDocumentRef`
- 人工决定的 `ErpApprovalDecision` 适配器
- `procurement.buyer → finance.accountant` 的 `ErpSopHandoff`
- 报价版本和决定 revision 的测试

### 验收

- Finance 可以通过引用读取已批准的比价摘要，不读取采购表
- 报价版本变化会触发 revision 冲突，而不是使用旧决定
- 供应商报价原文仍按原插件权限保护

本地实现位于 `manufacturing/procurement-quote-comparison/src/lib/erp-adapter.ts`，同时提供 `procurement.buyer → finance.accountant` 的 SOP handoff 契约。

## P0-009 · 跨插件 fixture 与契约测试工具 · 第一版已实现

- 建议标签：`P0` `test` `fixtures`
- 建议认领：测试 / 发布工程师
- 依赖：P0-006、P0-007、P0-008

### 范围

建立不依赖平台账号和真实数据库的虚构 fixture，覆盖采购引用、人工决定、证据和财务预览。

### 交付物

- `packages/erp-core/test/fixtures/`
- 采购和财务适配器的契约测试
- 一个可从根目录运行的 `verify:erp-contracts` 脚本
- 明确测试退出码和失败输出

### 验收

- 正常链路、越权、过期 revision、重复 action、缺证据和来源不存在至少各有一个测试
- 测试不读取浏览器状态、真实凭证或本地平台数据库
- 测试失败能定位到契约、适配器或权限层

本地实现包括 `packages/erp-core/test/fixtures/procurement-to-ledger.ts`、`packages/erp-core/test/cross-plugin.spec.ts` 和 `docs/agentic-erp/p0/fixtures/procurement-to-ledger.md`。

## P0-010 · 采购到财务跨插件验收样例

- 建议标签：`P0` `acceptance` `docs`
- 建议认领：业务分析师、测试工程师、文档作者
- 依赖：P0-007、P0-008、P0-009

### 范围

编写一条虚构采购到财务预览的端到端说明。用户可以从采购需求找到报价、人工决定、证据和财务预览，再回到来源单据。

### 交付物

- `docs/agentic-erp/p0/fixtures/procurement-to-ledger.md`
- 预期金额、币种、状态、revision、证据和失败分支
- 可复制的本地运行命令

### 验收

- 不执行真实采购、付款或过账
- 每个结果都能回到来源引用、决定人、证据和审计字段
- 文档步骤与测试 fixture 的输入输出一致

## P0-011 · 插件元数据、许可证和发布规则

- 建议标签：`P0` `packaging` `governance`
- 建议认领：发布工程师、开源社区维护者
- 依赖：P0-001

### 范围

盘点并提出统一规则，覆盖 `package.json`、`.xpertai-plugin/plugin.json`、`license`、`artifactNamespace`、peer dependency、manifest、`THIRD_PARTY_NOTICES.md` 和生成资产。

### 交付物

- 元数据检查脚本或检查清单
- 当前缺失项列表和分批补齐计划
- 新插件模板的最小发布文件

### 验收

- 新增 `packages/erp-core` 的发布字段完整
- 规则明确区分 system / tenant 安装范围和业务数据作用域
- 不强行修改与 P0 无关的现有插件版本和生成资产

## P0-012 · 社区认领模板和 RFC 评审流程

- 建议标签：`P0` `community` `docs`
- 建议认领：社区维护者、中文 / 英文文档贡献者
- 依赖：P0-001、P0-006

### 范围

把本目录的认领方式、RFC 模板、PR 检查项和贡献者行为规范整理成仓库入口。

### 交付物

- Issue 模板或可复制的 Issue 文本
- RFC 状态字段和评审记录格式
- README 中 P0 文档链接和认领入口

### 验收

- 新贡献者可以只提交业务样例或验收题，不必先修改运行时代码
- 设计、实现、测试和发布任务有明确依赖关系
- 文档说明虚构数据、许可证、第三方声明和敏感信息边界
