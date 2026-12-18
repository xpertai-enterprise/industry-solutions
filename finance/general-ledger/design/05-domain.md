# 五　Xpert Finance 的领域模型与实体关系

[产品总览](README.md) · [账务核心与宿主](02-core.md) · [两期验算](03-case.md) · [平台验收](06-platform.md)

## 1　用一笔赊销界定系统

宁松设计 10 月分两次完成青禾文化项目，分别验收 7,000 元和 5,000 元。按本产品样例的核算政策，验收时各确认一笔应收和收入。11 月收到一笔 12,000 元款项，核销两笔旧应收。补到的发票关联这两笔业务，不再确认收入。领航信息当月另有 9,000 元验收和 3,500 元回款。期末应收 **5,500 元** 全部属于领航信息。

这条链贯穿四张 ER 图。**凭证记录会计判断，已过账分录构成总账事实，往来分配说明钱清了哪笔债，报表说明在什么口径和截止点看这些事实。** 任意一步都能找到前一步的依据。一个角色可以提出判断，签署要绑定有权限的经办人和确切版本。

### 核算语言

| 名词 | 精确定义与边界 |
|---|---|
| 会计主体、账簿、期间 | 主体承担核算责任，账簿选择政策和本位币，期间规定允许写入的会计日期。企业名称可改。主体 ID 与账簿 ID 独立于平台组织、工作空间、项目和会话 |
| 科目、账户、辅助核算 | 科目定义经济性质和记账规则。一个具体账户余额按账簿、科目、辅助组合、币种及截止点识别。收款单位名称不能作为跨企业客商主键 |
| 原始凭据、业务事件、记账凭证 | 前二者回答有什么依据、发生了什么。凭证回答何时按何口径入哪几笔账。一份原件可支持多个事实，一个事实可有多份原件 |
| 审核、过账、结账、签发 | 审核确认某一内容版本。过账分配正式号并将该版本纳入账簿。结账锁住一个期间。签发冻结一次报表口径和结果 |
| 未清项、核销、对账 | 未清项保留每笔应收或应付。核销分配把清偿额指向债权债务。对账把外部流水与已记资金分录勾对。三者各有标识和撤销轨迹 |
| 借贷、金额、方向 | 记账行用方向和正整数分表示。兼容界面将借贷分两列，恰好一列为正。余额计算统一借正贷负，信用方向展示时转换。禁止无声舍入和超过精度上限的聚合 |
| 总账、明细账、试算、报表 | 都是对同一组事实的查询或已签发快照。总账按科目汇总，明细账按来源行展开，试算核对期初、发生与期末，报表行使用版本化公式 |

经典六要素按资产、负债、所有者权益、收入、费用、利润理解。资产类通常借增，负债和权益类通常贷增，备抵科目按自身方向展示。成本归集与损益列报分开设计。样例把已耗用的主营成本列为费用。利润由收入与费用等损益计算，结转后归入权益，不能把本期利润再加一次。初期单一人民币主账，后续外币原币额、汇率和折算差额单独建模。

- `科目期末净额 = 已批准启用期初 + 截至指定过账序号的累计借方 − 累计贷方`。次月期初取上期锁定结果。
- `资产 = 负债 + 所有者权益`。未结转利润在试算报表中归入权益。本样例结转前后总额不变。
- `资金期末 − 资金期初 = 经营净流量 + 投资净流量 + 筹资净流量`。内部划转净额为零。分类更正按有效重制计算，保留冲回链。
- 一个簿有一套凭证事实。期初只计一次，结转凭证进入账簿，利润表排除结转。账面总额相等仍需核对每一客户和来源。

## 2　限界上下文、聚合和事务

首期在同一插件内按模块组织，先保证会计事务完整。每个上下文明确词汇、写入权和公开的结果。表的数量与聚合数量相互独立。

| 上下文 | 聚合根与内部对象 | 负责的命令和事件 | 不能做的事 |
|---|---|---|---|
| 主体与账务设置 | AccountingEntity、Book、FiscalPeriod、Chart，含科目与维度定义 | 建账、开放期间、维护政策和科目 → BookOpened、PeriodOpened | 从页面上传的平台 ID 推断权限 |
| 期初接账 | OpeningBatch，含期初行、辅助明细 | 暂存、审核启用 → OpeningActivated | 把暂存算进余额，或每月重复滚入 |
| 业务与凭据 | BusinessEvent、Evidence，含分配和证据链接 | 确认事实、补件 → EventRecognized、EvidenceLinked | 仅凭一张票重复确认收入 |
| **总账** | Voucher，含不可分割的分录行及版本审签。PostingBatch 协调多个凭证和编号 | 拟稿、送审、退回、审核、过账、更正 → VoucherApproved、VoucherPosted | 分录脱离凭证单独提交，或改写已过账记录 |
| 往来与资金 | OpenItem、Settlement、BankStatement、Reconciliation | 分配、反向分配、勾对 → ItemSettled、BankMatched | 用净余额替代逐笔债权或自动再做一次收款 |
| 月结与报告 | CloseRun、ReportRun，含检查项、行值、口径和来源 | 检查、结转、锁期、签发 → PeriodClosed、ReportsPublished | 让新模板或新科目重写历史报告 |
| 经营协作 | FinanceCase，含角色意见、引用、假设、主管决定 | 交办、分析、采纳、暂缓 → DecisionRecorded | 把预测当收款，把 Assistant 署名当会计签名 |

事件名是领域词汇。第一批实现本地事务和回执，后续才将跨模块通知写入同事务的 Outbox。**过账、编号、受控科目的核销和审签核验必须同时成功。** 搜索、提醒和 Assistant 解读可消费提交后的事实。异步通知失败不应重复生成会计分录。

## 3　实体关系图

四图为目标逻辑模型，重复出现的同名对象是同一实体。下方每张图都附可编辑的 Mermaid 定义。竖线表示一个，圆圈表示可空，分叉表示多个。PK 为主键，FK 为外键，UK 为唯一约束。图内省略重复范围列和次要属性。实现时同簿对象均携带授权范围与账簿键，关联需验证同一范围。主体层和平台层使用各自的上级键。实体名是产品语言，物理库可使用前缀 `plugin_finance_`。


### 图一　主体、账簿、期间与期初

一家公司可有多本账。每本账的会计日历、科目版本、启用日和币种互相独立。每簿只允许一份已生效的启用批次。科目编码在科目表版本内唯一，科目更名保留原 ID 和历史版本。

![图一　主体、账簿、期间与期初](diagrams/01-books.svg)

<details>
<summary>展开 ER 图源代码</summary>

```mermaid
erDiagram
    AccountingEntity["核算主体"] {
      id entity_id PK
      text legal_name
    }
    Book["账簿"] {
      id book_id PK
      id entity_id FK
      text base_currency
      int revision
    }
    FiscalPeriod["会计期间"] {
      id period_id PK
      id book_id FK
      date start_date
      date end_date
      enum status
    }
    Chart["科目表版本"] {
      id chart_id PK
      id book_id FK
      date effective_from
    }
    Account["会计科目"] {
      id account_id PK
      id chart_id FK
      id parent_id FK
      text code
      enum normal_side
    }
    OpeningBatch["启用期初"] {
      id batch_id PK
      id book_id FK
      id period_id FK
      enum state
    }
    OpeningLine["期初行"] {
      id line_id PK
      id batch_id FK
      id account_id FK
      int signed_cents
    }
    Dimension["辅助核算类型"] {
      id dimension_id PK
      id book_id FK
      text kind
    }
    DimensionMember["辅助对象"] {
      id member_id PK
      id dimension_id FK
      text name
    }
    AccountingEntity ||--o{ Book : 拥有
    Book ||--|{ FiscalPeriod : 划分
    Book ||--|{ Chart : 配置
    Chart ||--|{ Account : 包含
    Account o|--o{ Account : 上下级
    Book ||--o{ OpeningBatch : 接账
    FiscalPeriod ||--o{ OpeningBatch : 启用
    OpeningBatch ||--o{ OpeningLine : 持有
    Account ||--o{ OpeningLine : 归集
    Book ||--o{ Dimension : 定义
    Dimension ||--o{ DimensionMember : 细分
```

</details>

### 图二　复式记账、审签与更正

一张有效凭证至少两行，借贷平衡由凭证整体校验。草稿可不完整。审签绑定凭证版本，过账批次只接收复核通过的确切版本。一张已过账凭证归属一个批次，草稿尚无批次。凭证通过分配表关联一个或多个业务事件。

![图二　复式记账、审签与更正](diagrams/02-journal.svg)

<details>
<summary>展开 ER 图源代码</summary>

```mermaid
erDiagram
    FiscalPeriod["会计期间"] {
      id period_id PK
      id book_id FK
      enum status
    }
    PostingBatch["过账批次"] {
      id posting_id PK
      id period_id FK
      int posting_seq
      id request_id
    }
    Voucher["记账凭证"] {
      id voucher_id PK
      id period_id FK
      id posting_id FK
      int revision
      text number
      enum state
    }
    JournalLine["分录行"] {
      id line_id PK
      id voucher_id FK
      id account_id FK
      enum side
      int cents
    }
    Account["会计科目"] {
      id account_id PK
      text code
    }
    LineDimension["分录辅助项"] {
      id line_id PK,FK
      id member_id PK,FK
    }
    Approval["版本审签"] {
      id approval_id PK
      id voucher_id FK
      int revision
      text content_key
      id signer_id
    }
    Correction["凭证更正"] {
      id original_id PK,FK
      id reversal_id FK
      id replacement_id FK
    }
    Recognition["业务确认分配"] {
      id event_id PK,FK
      id voucher_id PK,FK
      text purpose
      int cents
    }
    FiscalPeriod ||--o{ Voucher : 限定日期
    FiscalPeriod ||--o{ PostingBatch : 管理序号
    PostingBatch o|--|{ Voucher : 统一入账
    Voucher ||--|{ JournalLine : 至少两行
    Account ||--o{ JournalLine : 归属
    JournalLine ||--o{ LineDimension : 细分
    Voucher ||--o{ Approval : 按版本审签
    Voucher ||--o| Correction : 原凭证
    Voucher ||--o{ Recognition : 记录来源
```

</details>

### 图三　从业务、凭据到核销和银行对账

一笔青禾回款可对两笔验收分别分配 7,000 和 5,000。分配的两端要同簿、同客商、同币种。每一端累计有效分配不得超过可用额。银行匹配另有自己的金额和外部行号。冲回用反向事件保留原链。

![图三　从业务、凭据到核销和银行对账](diagrams/03-settlement.svg)

<details>
<summary>展开 ER 图源代码</summary>

```mermaid
erDiagram
    Evidence["原始凭据"] {
      id evidence_id PK
      text digest
    }
    EvidenceLink["凭据链接"] {
      id evidence_id PK,FK
      id event_id PK,FK
    }
    BusinessEvent["业务事件"] {
      id event_id PK
      text source_key
      date recognized_on
    }
    Recognition["业务确认分配"] {
      id event_id PK,FK
      id voucher_id PK,FK
      int cents
    }
    Voucher["记账凭证"] {
      id voucher_id PK
      text number
    }
    JournalLine["已过账分录"] {
      id line_id PK
      id voucher_id FK
      int cents
    }
    OpenItem["往来未清项"] {
      id item_id PK
      id origin_line_id FK
      id party_id FK
      int original_cents
      date due_date
    }
    Allocation["核销分配"] {
      id allocation_id PK
      id item_id FK
      id clearing_line_id FK
      int allocated_cents
    }
    BankLine["外部流水"] {
      id bank_line_id PK
      id cash_account_id FK
      text external_ref
    }
    BankMatch["银行勾对"] {
      id match_id PK
      id bank_line_id FK
      id cash_line_id FK
      int matched_cents
    }
    Evidence ||--o{ EvidenceLink : 补件
    BusinessEvent ||--o{ EvidenceLink : 依据
    BusinessEvent ||--o{ Recognition : 确认
    Voucher ||--o{ Recognition : 制证
    Voucher ||--|{ JournalLine : 过账
    JournalLine ||--o{ OpenItem : 债权债务
    OpenItem ||--o{ Allocation : 分次结清
    JournalLine ||--o{ Allocation : 清偿行
    JournalLine ||--o{ BankMatch : 资金行
    BankLine ||--o{ BankMatch : 匹配
```

</details>

### 图四　锁期、报告版本与 Assistant 决策

报表签发保留关账批次、科目和公式版本、截止过账序号及行级依据。协作引用取数版本，经营观点与会计事实分别存放。主管采纳一条建议只改变议题状态。需要制证时另起受控命令。

![图四　锁期、报告版本与 Assistant 决策](diagrams/04-reporting.svg)

<details>
<summary>展开 ER 图源代码</summary>

```mermaid
erDiagram
    FiscalPeriod["会计期间"] {
      id period_id PK
      id book_id FK
    }
    CloseRun["结账批次"] {
      id close_id PK
      id period_id FK
      int cutoff_seq
      id chart_id FK
    }
    ReportDefinition["报表定义"] {
      id definition_id PK
      int version
    }
    ReportRun["已签发报告"] {
      id run_id PK
      id close_id FK
      id definition_id FK
      id published_by
    }
    ReportRow["报表行快照"] {
      id row_id PK
      id run_id FK
      int cents
    }
    ReportSource["行级取数"] {
      id row_id FK
      id line_id FK
      id opening_line_id FK
      int contribution
    }
    FinanceCase["经营议题"] {
      id case_id PK
      id period_id FK
      text basis_key
    }
    Opinion["岗位意见"] {
      id opinion_id PK
      id case_id FK
      id assistant_id
      text assumption
    }
    Decision["人类决定"] {
      id decision_id PK
      id case_id FK
      id actor_id
      text reason
    }
    FiscalPeriod ||--o{ CloseRun : 锁期
    CloseRun ||--o{ ReportRun : 签发
    ReportDefinition ||--o{ ReportRun : 定义口径
    ReportRun ||--|{ ReportRow : 保存
    ReportRow ||--o{ ReportSource : 追溯
    FiscalPeriod ||--o{ FinanceCase : 发起
    FinanceCase ||--o{ Opinion : 独立判断
    FinanceCase ||--o{ Decision : 采纳或暂缓
```

</details>

### 读图补充

- 图一的维度成员通过图二的 LineDimension 关联分录，同一行同一维度只可取一个值。期初辅助项遵循相同规则。历史凭证固定科目、对象和期间引用。
- 图二的 Correction 有三个不同角色的外键，都指向本簿凭证。原凭证、冲回、重制互异，各指向可唯一追踪的记录。一组更正成批过账，同一原凭证不得重复冲回。
- 图三展示普通业务路径。接账时未清项也可来自期初明细，此时以期初行替代来源分录，两者互斥。真实收款冲减应收，预收或退款要单独分类。收入确认按事件、确认用途、版本和可确认金额去重。
- 图四的取数行选取分录或期初行两者之一，聚合公式要能解释每项贡献。每一已签发结果可独立复现。授权撤回仍须阻止重新访问原件。
- 业务唯一键至少覆盖同一范围内的账簿和期间。正式凭证号按账簿、期间、凭证字及号唯一，过账序号按簿单调递增。外部单据键含来源系统。命令回执的键含授权范围、账簿和请求号。

## 4　第一条落地链路

选择 **总账凭证从送审到过账和重算**。第一批是可以被原型实际调用的领域代码。关系模型从该链涉及的对象逐步实现，避免把全部未来模块一次建成空表。

| 环节 | 设计约束 | 验收反例 |
|---|---|---|
| 建账 | 以稳定主体 ID 管理账簿，记录本位币、启用日、财务期间及账簿修订号。期初先暂存，再由不同岗位复核启用 | 另一主体使用相同凭证号不能读写本账 |
| 凭证聚合 | 编辑仅限草稿及退回稿，每次更改递增版本。复核人独立于制单人。批准冻结该版分录、摘要、证据、作者及来源 | 100 元退回改为 900 元，旧审核页面不能核准新稿。已批准后改辅助项或把借贷两边同增 1 元均不能过账 |
| 记账应用服务 | 校验主体账簿范围及操作岗位，核对预期版本。按请求号先查回执。同键同参数回原结果，同键异参拒绝，整个批次成败一致 | 记账回包丢失后原请求重试不得重编凭证号。两个窗口使用同一基线时后写者必须重新读取 |
| 账页 | 期初和正式分录是可重建余额的依据。逐行保留原始维度。跨期续接不重算发生额 | 查回 10 月 R01、R02 再核对 11 月收款。重载后两期余额、凭证号、审签依据一致 |
| 关账与签发 | 结转经复核过账，核对利润与现金勾稽，按截止版本固化历史 | 11 月增加科目，10 月已签发报告的口径和联查对象仍保持不变 |
| 经营协作 | 沈知衡统筹，林溪核账，顾言独立查证，程澄估算情景。建议保留账期、依据版本和假设。只有人类岗位能执行审签动作 | 无付款期限不能认定逾期。5,500 元预计回款不增加当前现金。不能把 Assistant 身份作为过账人 |

**凭证生命周期**　草稿 → 待审核 → 已审核 → 已过账。退回回到可修订状态，经改稿再审。更正使用新凭证。结账后的历史凭证不开放编辑。凭证正式号与草稿 ID、过账序号、请求号分离。

**一致性边界**　一次批量过账先检查全部凭证，之后一次提交凭证版本、编号、审签、账簿版本和命令回执。检查失败不消耗正式号。原型的存储单位暂为整本账的版本快照，凭证和批次仍各自负责业务规则。后续关系库按期间、编号和业务源行加锁，按需拆分存储，不把一个企业的全部历史常驻内存。

**分层**　页面与 Xpert 入口负责把已授权调用翻译成应用命令。应用层拥有用例、仓储接口、并发控制和幂等回执。领域层只处理金额、账期、凭证和会计规则。基础设施层实现内存仓储与可重启的本地验证适配器。独立演练保持刷新复位。正式部署另按宿主提供的上下文授权并接入事务数据库，不新增 App 环境维度。

## 5　下一批的准入测试

1. 验收和补票属于同一经济事实。11 月重放 10 月两笔验收时，只允许增加证据，阻止重复确认 12,000 元收入。
2. 把青禾 12,000 元来款错配给领航，即使应收总额仍为 5,500 元，也必须因清偿对象错误或额度不足拦截。分期回款、部分核销、撤销和历史时点重建一起验收。
3. 接入银行后，回单与流水即使重复导入也只允许一次有效勾对。未达账项可解释，真实退款与更正分别统计。
4. 后续增加固定资产、费用、存货、薪酬和税务等子域时，子域提交业务事实或制证建议，经同一总账入口确认。独立岗位可跟踪处理结果，无权直接更新余额。
5. 生产端补齐真实用户授权、跨会话持久化、恢复演练和会计人员对报表口径的签认。未经这些验证，模拟数据和本地数据库均不承担正式账簿职责。

图源保留在本文各图之后。安装 Mermaid 11 与 Playwright 的工具环境可运行 `node render-erd.mjs` 重新生成五幅 SVG。
## 6　首批实现记录

[可运行插件](../README.md) 已使用分层的总账内核。上面四张是完整产品的逻辑图。下面第五张图对照本轮真正落地的存储结构，便于开发和评审时核对差距。

| 责任 | 代码入口 | 已可验证 |
|---|---|---|
| 账簿和金额 | [book.ts](../src/domain/book.ts) · [amount.ts](../src/domain/amount.ts) | 主体与账簿分键，同一主体可建多账簿。自动核对连续月份、闰月月末、科目编码、本年利润专用科目和分值精度 |
| 凭证与审签 | [journal.ts](../src/domain/journal.ts) · [actions.ts](../src/domain/actions.ts) | 先验全部再处理。批准时保存有序业务内容，过账重验。退回或编辑使原批准失效。正式号按期，过账序号按簿 |
| 关账与签发 | [report-run.ts](../src/domain/report-run.ts) | 关闭时截取当期科目、期初、截至当期的凭证及截止序号。签发时固化每张表的比较列、行值及来源。11 月增科目不改变 10 月历史联查 |
| 应用与仓储端口 | [ledger-service.ts](../src/application/ledger-service.ts) · [repository.ts](../src/application/repository.ts) | 传入明确范围和执行身份，检查岗位与预期版本，去重、回执查询和版本冲突处理。未确认写入结果可查回执，无自动重试 |
| 离线预览与验算 | [会话内存](../src/infrastructure/memory-ledger.ts) · [SQLite 文件](../src/infrastructure/sqlite-ledger.ts) | 交互原型用内存。独立 Node 验证进程使用临时 SQLite 文件，检查事务、重启、历史查询及独立重算。两者共用应用命令 |
| 模拟与平台隔离 | [模拟岗位](../src/simulation/session.ts) · [平台模板](../src/lib/template.ts) | 模拟入口选择人类岗位，四位 Assistant 提供建议。业务命令拒绝 Assistant 身份。已发布助手只读平台当前用户的演练账。离线页不对接模型，真实多人审批待实现 |

**四种编号的区别**　宁松设计样本中，11 月第一张正式凭证是“记-001”，与 10 月第一张同号。其账簿过账序号为 7，衔接 10 月的 6 张凭证。一份凭证的审签版本仅在该凭证内有意义。命令回执中的账簿版本记录整本账发生的第几次有效变更，包含未过账的工作。重复请求不增加任何序号。

### 图五　本地验证仓储的九张表

表名省略统一前缀 plugin_finance_。各表主键和关联键都以 entity_id、book_id 开头。为避免重复，以下仅在 book_snapshot 展开这两列。凭证、分录和有效批准仅在过账事务中写入对应事实表。原型的草稿、经营议题、结账及已签发报表保留在版本快照内。

![图五　本地验证仓储的九张表](diagrams/05-sqlite.svg)

<details>
<summary>展开 ER 图源代码</summary>

```mermaid
erDiagram
    book_snapshot {
      TEXT entity_id PK
      TEXT book_id PK
      INTEGER revision PK
      JSON payload
    }
    period {
      TEXT period_id PK
      INTEGER revision FK
    }
    account {
      TEXT code PK
      INTEGER revision FK
      TEXT category
    }
    receipt {
      TEXT request_id PK
      TEXT period_id FK
      INTEGER revision FK,UK
      TEXT actor_id
    }
    closed_account {
      TEXT period_id PK,FK
      TEXT code PK,FK
      INTEGER revision FK
    }
    opening_line {
      INTEGER line_no PK
      TEXT code FK
      INTEGER revision FK
      INTEGER cents
    }
    voucher {
      TEXT voucher_id PK
      TEXT period_id FK
      INTEGER revision FK
      TEXT number
      INTEGER posting_seq UK
      TEXT corrects FK
    }
    approval {
      TEXT voucher_id PK,FK
      INTEGER approved_revision
      TEXT reviewer
      TEXT content_key
    }
    journal_line {
      TEXT voucher_id PK,FK
      INTEGER line_no PK
      TEXT code FK
      TEXT side
      INTEGER cents
    }
    book_snapshot ||--o{ period : 建立
    book_snapshot ||--o{ account : 注册
    book_snapshot ||--o| receipt : 回执
    book_snapshot ||--o{ voucher : 过账
    book_snapshot ||--o{ opening_line : 启用
    book_snapshot ||--o{ closed_account : 冻结
    period ||--o{ receipt : 所属
    period ||--o{ voucher : 编号
    period ||--o{ closed_account : 截止
    account ||--o{ closed_account : 纳入
    account ||--o{ opening_line : 期初
    account ||--o{ journal_line : 发生
    voucher ||--|| approval : 审签
    voucher ||--|{ journal_line : 分录
    voucher o|--o{ voucher : 更正
```

</details>

### 复现方式和未完成事项

物理约束在 [sqlite-schema.ts](../src/infrastructure/sqlite-schema.ts)，两进程验收在 [verify-ledger.mjs](../scripts/verify-ledger.mjs)。在 `finance/general-ledger` 执行 `corepack pnpm build` 后运行 `corepack pnpm run verify:ledger`。写进程从空白簿开始，以 20 次应用命令完成期初暂存、复核启用、两月过账、锁期及签发。读进程重新打开文件，独立 SQL 只取规范化的期初和分录，并按期间与科目范围重算，不读取快照中的汇总值。逐科目核对通过后清理本次临时文件。

| 账期 | 已记账凭证 | 截止序号 | 核对科目 | 含结转的借贷各方发生额 | 期末资金 | 本月利润 |
|---|---:|---:|---:|---:|---:|---:|
| 2026-10 | 6 | 6 | 22 | 41,000 | 47,000 | 5,000 |
| 2026-11 | 11 | 17 | 22 | 55,700 | 55,900 | 3,000 |

当前模式在本地保存全簿版本，适合验算和排查，历史数据增长时需要拆成行级事实和增量投影。SQLite 以文件隔离受信任的安装范围。正式数据库仍需按宿主身份、租户和组织限定行级范围。审签内容键用于比较，不提供数字签名。科目在本地版以同簿唯一编码关联，辅助项暂存文本。稳定的跨期客商 ID、逐笔核销、对账、证据分配和生产权限映射仍在后续范围。

## 7　Xpert 上的个人演练账

平台适配器复用第 6 节的金额、凭证、会计期间、签发快照和命令服务。[FinanceLedgerEntity](../src/lib/platform/finance-ledger.entity.ts) 在宿主 TypeORM 数据源内保存一个聚合，物理表为 `plugin_finance_practice_ledger`。逻辑 ER 中的科目、期间、凭证、报表仍有独立身份。当前它们随聚合一起保存，独立 SQLite 验算表不导入宿主。

| 约束 | 领域落点 |
|---|---|
| 身份与归属 | 宿主提供租户、组织、当前用户。三者组成个人演练范围，所有唯一索引都以该范围为前缀。账簿与核算主体由服务端分配身份。主体的首本账占用企业名称，同一主体的账簿名唯一 |
| 建账 | 范围内的建账请求编号唯一。相同输入的重试可取回原账，不同输入复用同一编号会被拒绝 |
| 账务命令 | [FinanceStore](../src/lib/platform/finance-store.ts) 加载聚合和回执，在请求内执行领域命令。写回要求归属、账簿与预期版本一致，账簿、命令回执和新版本在同一行更新。冲突时须重读，有疑义时先核对状态 |
| 团队协作 | [四个 Agent](../src/lib/template.ts) 拥有独立人格、岗位及查证工具。每次取数都核对执行上下文。工具按账簿、期间、版本查询，不开放记账、审批或签发能力。群消息只用于业务沟通 |
| 演练限制 | 同一用户切换模拟的人类岗位，不能证明多人职责分离。增加真实成员时须单独建立主体授权、岗位任期、审批权限和审计归属，不能简单删除用户过滤条件 |

当前数据量适合用整本账验证命令一致性。多用户实账阶段需先定义分录流水的唯一性、过账顺序、权限与可重建投影，再进行迁移和并行核账。[平台验收](06-platform.md)给出了核对步骤。

