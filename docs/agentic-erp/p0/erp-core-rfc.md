# RFC-ERP-CORE-001 · `erp-core` 共享契约包

- 状态：Draft，等待 P0 评审
- 范围：`industry-solutions/packages/erp-core`
- 目标版本：`0.1.0` 契约预览版
- 相关阶段：Agentic ERP P0 设计与契约
- 评审人：财务、采购、制造、平台和 Agent 工具维护者

## 摘要

`erp-core` 是一个平台无关的 TypeScript / Zod 共享契约包。它为不同 ERP App / Plugin 提供稳定的业务引用、作用域、文档生命周期、审批决定、证据引用、Agent 动作意图、事件 Envelope 和错误码。

P0 不让 `erp-core` 负责业务数据持久化。每个业务插件继续拥有自己的实体、表、迁移、业务规则、Assistant、Remote View 和安装范围。插件通过 `erp-core` 的契约互相引用，并通过适配器提供只读投影或受控命令。

## 动机

当前插件已经覆盖总账、CRM、报价比价、BOM、订单证据、工厂恢复和销售决策等场景。它们的工程能力丰富，但跨插件协作时会遇到以下问题：

- 同一客户、物料、订单或项目只能靠字符串或场景特定 ID 互相传递。
- `draft`、`submitted`、`approved`、`posted` 等状态在不同插件内有不同含义。
- Agent 输出、人工批准、执行回执和证据引用的字段不统一。
- 事件日志和 Project Pipeline 的上下文无法形成稳定的跨插件关联。
- 直接共享实体会引入 TypeORM、平台版本和安装范围耦合。

## 设计目标

1. 提供可以被 TypeScript、Zod、测试和文档共同使用的严格契约。
2. 在每个引用中携带 tenant / organization 作用域和来源插件。
3. 让任意业务结果可以回到来源单据、审批决定、Agent 运行和证据。
4. 为查询、拟稿和执行提供清晰的动作意图和确认状态。
5. 支持领域插件保留自己的状态扩展，不要求所有单据使用同一套数据库模型。
6. 让契约能在无平台账号、无真实数据的情况下独立测试。
7. 允许未来接入平台事件或 outbox，而不在 P0 锁定基础设施实现。

## 非目标

- 不提供通用 ERP 数据库、ORM、Repository、Controller、NestJS Module 或全局迁移。
- 不替换 Xpert 的 tenant、organization、user、Assistant、Project、permission 或 Tool Contract。
- 不把 Finance、CRM、采购、制造的规则抽象成一个“大而全”的服务。
- 不提供自动付款、自动发薪、自动结账、自动红冲或未经确认的库存调整。
- 不做全局主数据同步、主数据去重和跨系统主数据治理。
- 不承诺 P0 就能把当前 14 个插件统一升级到同一版本。

## 决策

### D1. P0 采用共享契约包，不采用全局 Core 插件

第一版目录放在 `packages/erp-core`，只导出类型、Zod schema、错误码、版本常量和纯函数。它不包含 `.xpertai-plugin/plugin.json`，不注册实体、Controller、View、Tool 或 Assistant。该包当前按仓库现有插件方向采用 AGPL-3.0，并随包发布 `LICENSE` 和第三方声明。

未来若确实需要平台托管的跨插件索引、事件 outbox 或统一工作台，再单独设计 `plugins/erp-core`。这两个包的生命周期和安装范围不能混在一起。

### D2. 业务事实由领域插件拥有

`erp-core` 只定义引用和交互契约。下面的插件继续拥有业务事实：

| 事实 | 首选拥有者 | Core 暴露的内容 |
| --- | --- | --- |
| 财务账簿、凭证、收付款、结账 | `finance/general-ledger` | `LedgerRef`、`PostingPreview`、`PostingResult`、`FinancialPeriodRef` |
| 客户、联系人、活动 | `sales/crm` | `PartyRef`、`ContactRef`、`ActivityRef` |
| 物料、编码、BOM、工程版本 | `material-identity-governance`、`bom`、`bom-lifecycle` | `ItemRef`、`BomRef`、`RevisionRef`、`ChangeRequestRef` |
| 采购需求、报价、比价决定 | `procurement-quote-comparison` | `PurchaseRequestRef`、`QuoteRef`、`QuoteDecisionRef` |
| 订单交付证据 | `order-evidence` | `OrderRef`、`EvidenceRef`、`ApprovalDecisionRef` |
| 工厂异常和恢复 | `factory-operations` | `IncidentRef`、`RecoveryActionRef`、`ExecutionRef` |

拥有者可以变更内部表和服务，只要保持版本化的外部契约和适配测试。

### D3. 作用域必须显式存在

所有跨插件引用至少包含 `tenantId` 和 `organizationId`。`workspaceId`、`projectId`、`userId`、`assistantId` 和 `sessionId` 只在相关业务上下文中出现。Core 不从 URL、环境变量或全局单例推断作用域。

```ts
type ErpScope = {
  tenantId: string;
  organizationId: string;
  workspaceId?: string;
  projectId?: string;
};

type ErpActor = {
  userId: string;
  assistantId?: string;
  sessionId?: string;
};
```

### D4. 引用是跨插件的最小连接单位

```ts
type ErpEntityRef = {
  plugin: string;
  kind: string;
  id: string;
  revision?: number;
  displayNumber?: string;
  scope: ErpScope;
};
```

`plugin` 使用包的稳定 artifact namespace，例如 `finance`、`procurement` 或 `crm`。`kind` 使用领域名词，例如 `journal-entry`、`quote-decision` 或 `party`。Core 不为每个领域预先生成数据库 ID，也不把 `displayNumber` 当成唯一键。

### D5. 文档状态提供共同语义，领域状态保留扩展

```ts
type ErpLifecycleStatus =
  | 'draft'
  | 'submitted'
  | 'in_review'
  | 'approved'
  | 'rejected'
  | 'posted'
  | 'completed'
  | 'cancelled'
  | 'reversed';

type ErpDocumentRef = ErpEntityRef & {
  documentType: string;
  lifecycleStatus: ErpLifecycleStatus;
  domainStatus?: string;
  expectedRevision: number;
};
```

领域插件可以有 `planned`、`production`、`awaiting_receipt` 等 `domainStatus`。跨插件动作只依赖共同生命周期意图和适配器声明的能力，不能猜测某个插件的内部状态。

### D6. 人工批准是事实记录，不是聊天文本

```ts
type ErpApprovalDecision = {
  decisionId: string;
  target: ErpEntityRef;
  stage: string;
  decision: 'approve' | 'reject' | 'request_changes' | 'acknowledge';
  decidedBy: ErpActor;
  expectedRevision: number;
  evidence: ErpEvidenceRef[];
  reason?: string;
  decidedAt: string;
};
```

拒绝、退回和批准都必须带目标引用、revision、决定人和证据。Core 不决定谁有权批准，权限仍由宿主和领域插件共同校验。

### D7. Agent 动作分为查询、拟稿和执行

```ts
type ErpAgentActionIntent = {
  actionId: string;
  mode: 'query' | 'draft' | 'execute';
  operation: string;
  target?: ErpEntityRef;
  requestedBy: ErpActor;
  scope: ErpScope;
  expectedRevision?: number;
  confirmation: {
    state: 'none' | 'human_required' | 'human_confirmed';
    source?: 'platform_confirmation' | 'domain_command' | 'human_action';
    confirmationId?: string;
    confirmedBy?: ErpActor;
    confirmedAt?: string;
  };
  evidence: ErpEvidenceRef[];
};
```

`execute` 不能因为模型输出了确认句就自动变成 `human_confirmed`。确认必须来自平台支持的确认控件或领域命令，并记录操作时的目标、范围和 revision。

### D8. 证据只保存引用、摘要和完整性信息

```ts
type ErpEvidenceRef = {
  evidenceId: string;
  source: ErpEntityRef;
  kind: 'document' | 'attachment' | 'table_row' | 'tool_output' | 'decision';
  label?: string;
  contentHash?: string;
  version?: string;
  excerpt?: string;
};
```

Core 不保存完整文件和敏感业务内容。原文仍由来源插件或平台文件服务保管，引用只能在调用者权限通过后解析。

### D9. 事件 Envelope 先用于契约测试

```ts
type ErpEventEnvelope<TPayload = unknown> = {
  eventId: string;
  eventType: string;
  eventVersion: string;
  occurredAt: string;
  scope: ErpScope;
  actor: ErpActor;
  aggregate: ErpEntityRef;
  correlationId: string;
  causationId?: string;
  payload: TPayload;
  evidence: ErpEvidenceRef[];
};
```

P0 只要求 fixture 和适配器能够创建、校验和消费 Envelope。事件的持久化、重试、顺序、Exactly-once 语义和 outbox 归属留给 P1 RFC。

### D10. 岗位和 SOP 交接由 Core 传递事实，平台负责调度

每个模块可以拥有自己的岗位、业务规则和 SOP。Core 不定义岗位权限矩阵，也不实现第二套调度器。`ErpSopHandoff` 只传递来源模块、目标模块、来源 / 目标岗位、SOP 和步骤、业务引用、scope、expected revision、证据以及 correlation ID。

平台 Project Pipeline 负责调度、重试、取消、人工等待和执行历史。领域插件继续负责业务授权、状态转换、revision 校验和完成事实。这样模块内的岗位流水线和模块间的交接可以使用同一套平台执行边界。

## 第一版目录结构

```text
packages/erp-core/
├── package.json
├── README.md
├── LICENSE
├── THIRD_PARTY_NOTICES.md
├── tsconfig.json
├── tsconfig.lib.json
├── tsconfig.spec.json
├── src/
│   ├── index.ts
│   ├── version.ts
│   ├── ids.ts
│   ├── scope.ts
│   ├── actor.ts
│   ├── money.ts
│   ├── quantity.ts
│   ├── refs/
│   │   ├── entity-ref.ts
│   │   ├── party-ref.ts
│   │   ├── item-ref.ts
│   │   ├── location-ref.ts
│   │   └── index.ts
│   ├── document/
│   │   ├── lifecycle.ts
│   │   ├── document-envelope.ts
│   │   ├── relation.ts
│   │   └── index.ts
│   ├── approval/
│   │   ├── decision.ts
│   │   ├── confirmation.ts
│   │   └── index.ts
│   ├── collaboration/
│   │   ├── sop-handoff.ts
│   │   └── index.ts
│   ├── evidence/
│   │   ├── evidence-ref.ts
│   │   ├── integrity.ts
│   │   └── index.ts
│   ├── actions/
│   │   ├── agent-action-intent.ts
│   │   ├── action-result.ts
│   │   └── index.ts
│   ├── events/
│   │   ├── event-envelope.ts
│   │   ├── event-types.ts
│   │   └── index.ts
│   ├── errors/
│   │   ├── error-codes.ts
│   │   └── index.ts
│   └── adapters/
│       ├── adapter-contract.ts
│       ├── posting-preview.ts
│       └── index.ts
└── test/
    ├── ids-and-scope.spec.ts
    ├── document.spec.ts
    ├── approval-actions.spec.ts
    ├── evidence-events.spec.ts
    ├── collaboration.spec.ts
    ├── cross-plugin.spec.ts
    ├── fixtures/
    │   └── procurement-to-ledger.ts
    └── adapters.spec.ts
```

## 依赖规则

### 允许

- `packages/erp-core` 依赖 `zod` 和必要的 TypeScript 运行时辅助包。
- 业务插件把 `@xpert-ai/erp-core` 作为 peer dependency，并在开发环境使用工作区包。
- 适配器可以依赖 `@xpert-ai/contracts` 和 `@xpert-ai/plugin-sdk`，但 Core 契约本身不依赖 Xpert 宿主实现。
- 领域插件可以导出自己的 `toErp*Ref` 和 `fromErp*Ref` 适配器，并为其提供契约测试。

### 禁止

- Core 依赖任何 `finance/*`、`manufacturing/*`、`sales/*` 插件。
- Core 引入 TypeORM Entity、NestJS Module、宿主 Repository、平台 HTTP Client 或 Remote View。
- 插件直接读取其他插件的数据库表、迁移文件或内部实体。
- 使用 `displayNumber`、标题、自然语言或模型输出作为跨插件主键。
- 通过 `as any`、`as unknown as` 或全局单例绕过作用域和 revision 校验。

## 版本与兼容

- 共享包采用 SemVer，`0.x` 期间每次破坏性契约变更都要增加 RFC 记录和迁移说明。
- 每个 schema 带 `schemaVersion`，事件使用 `eventType` + `eventVersion`。
- 新增字段必须可选或提供默认值，删除 / 改名必须保留适配窗口。
- 领域插件可以在自己的版本内升级内部表，但外部 `EntityRef` 的 `plugin`、`kind` 和 `id` 必须保持可解析。
- `expectedRevision` 冲突返回稳定错误码，调用者重新读取后才能重试。

## 适配器示例

第一批适配器保持只读：

```text
procurement.quote-comparison
  ├─ toErpEntityRef(quoteCase)
  ├─ toErpEvidenceRef(recommendation)
  ├─ toErpApprovalDecision(decision)
  └─ toErpEventEnvelope(quoteDecisionConfirmed)

finance.general-ledger
  ├─ readExternalDocument(ref)
  ├─ buildPostingPreview(ref)
  └─ returnPostingEvidence(preview)
```

`buildPostingPreview` 只生成可审阅的借贷预览和证据引用。P1 再另行设计受控 `post` 命令、账户映射、期间锁定和反向分录。

## 验收标准

1. 新包可从干净目录 `pnpm install --frozen-lockfile`、`pnpm typecheck` 和 `pnpm test`。
2. 所有 schema 对缺失作用域、revision 冲突、无效状态转换和非法确认返回稳定错误。
3. 适配器测试证明采购决定和财务预览可以互相引用，调用者权限失败时不泄露来源数据。
4. 事件 fixture 能使用同一个 `correlationId` 串起需求、比价、批准和财务预览。
5. 文档说明哪些字段来自宿主、哪些字段由领域插件拥有，且没有暗示 Core 已经持久化业务事实。

## 待评审问题

- `tenantId` / `organizationId` 在宿主缺少组织上下文时是否允许只读预览暂存？本 RFC 默认不允许绕过，等待平台维护者确认。
- `kind` 是否采用全局注册表，还是只要求 `plugin` 内唯一？本 RFC 默认 `plugin + kind` 唯一，先避免中心注册表。
- 事件是否最终由 Xpert 平台提供 outbox？P0 不做决定，只保留 Envelope 和适配器接口。
- 如果仓库未来调整共享包的许可证策略，需要为 `packages/erp-core` 单独提交许可证迁移 RFC。当前实现固定为 AGPL-3.0。
