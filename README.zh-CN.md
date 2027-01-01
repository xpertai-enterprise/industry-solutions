# XpertAI 企业应用

[English](README.md) · **简体中文**

**在 XpertAI 的[软件开发项目（Coding Project）](https://github.com/xpert-ai/loop-factory)里，用一句话说清需求，让项目助手帮你安装现有应用，或按公司的流程改好再交付。**

采购想知道哪家供应商漏报了运费，财务想查清月结卡在哪张凭证，售后想从一台报修设备追到当初的装配记录。这里有 **14 个应用项目**，选一个最贴近你们日常工作的场景，从一笔虚构业务开始试用。

[选一个应用](#已有应用) · [产品路线图](#产品路线图) · [Agentic ERP 开源规划](#agentic-erp-开源规划调研后草案) · [行业共建清单](#行业共建清单) · [贡献指南](CONTRIBUTING.md) · [领取任务](docs/community/tasks.md) · [贡献解决方案](#贡献解决方案) · [关注仓库进展](https://github.com/xpertai-enterprise/industry-solutions/commits/main/)

## 在 [Coding Project](https://github.com/xpert-ai/loop-factory) 里提交需求

在 XpertAI 中打开已启用软件交付的 **[Coding Project](https://github.com/xpert-ai/loop-factory)**，把下面任意一句发给项目助手。你可以在同一个项目里查看交付进度和独立验收结果，确认后再安装到已授权的 XpertAI 环境。只想先试用时，选择本地验收即可。

**用现有应用，试一次采购比价**

```text
请从 https://github.com/xpertai-enterprise/industry-solutions
选用「采购比价」，用一张虚构采购单和三份报价验证能否找出漏报运费的供应商，
把验收结果交给我确认后，安装到指定的 XpertAI 环境并配置采购助手，
告诉我从哪里打开应用、怎样查看比价结果。
```

**按公司规则改好，再安装**

```text
请把 https://github.com/xpertai-enterprise/industry-solutions
里的「智能维保」改成我们工厂的报修流程，报修时记录车间、设备编号和停机时长，
停机超过两小时的工单交给车间主任复核，
请分别用停机两小时和三小时的虚构工单验证分工，等我确认后安装到指定的 XpertAI 环境。
```

**先在本地验收，带团队走一遍月结**

```text
请从 https://github.com/xpertai-enterprise/industry-solutions
选用「专业总账」，先在本地验收环境试用，配置四位财务助手，
用一张虚构的待复核凭证演示月结为什么受阻，
再给我们一份分岗位的操作清单，让制单人、复核人和负责人亲自练习整改、复验和报表签发。
```

**还不确定该选哪款**

```text
我们按客户订单生产设备，工程部收到新版图纸后，采购却还在按旧清单询价，
请从 https://github.com/xpertai-enterprise/industry-solutions
选出最合适的应用，说明哪些步骤已有支持、还要改什么，
等我选定方案后，用一张虚构订单验证新版清单能否在询价前交到采购手里。
```

## 已有应用

点击应用名查看说明。请用虚构资料试用，模拟演练只验证流程，真实业务接入需另行确认。

### 财务与经营

| 应用 | 第一次试用，看看它能帮你回答什么 |
| --- | --- |
| [专业总账](finance/general-ledger/) | 月结卡在哪张凭证？用虚构账簿体验四位财务助手协作，由不同人员制单和复核，再跟进整改、签发报表。 |
| [销售对账](finance/sales-reconciliation/) | 销售系统和金税明细哪几张发票对不上？逐票查差异、复核异常并导出对账结果。 |
| [经营偏差跟进](finance/margin-improvement/) | 毛利为什么低于预期？演练财务发现偏差、采购核实成本、负责人批准措施，再按同一口径复查。 |

### 制造、采购与售后

| 应用 | 第一次试用，看看它能帮你回答什么 |
| --- | --- |
| [采购比价](manufacturing/procurement-quote-comparison/) | 三家供应商的报价能直接比吗？逐项对齐需求和报价，找出漏项及风险。 |
| [工程资料与物料清单审核](manufacturing/bom/) | 工程通知改了哪些物料？从通知单、合同和物料清单中提取变更，交给工程师逐项审核。 |
| [订单物料清单全流程](manufacturing/bom-lifecycle/) | 客户改了规格，哪些零件需要重选？从询价和合同出发，跟进选料、变更审批和最终清单交付。 |
| [物料主数据治理](manufacturing/material-identity-governance/) | 同一个零件是不是建了两个编码？核对重复和冲突，演练人工审批及模拟发布。 |
| [订单全流程证据](manufacturing/order-evidence/) | 一张订单为什么还不能交付？用样例订单沿合同、工程、采购、计划、质量和售后六个环节查缺失材料与审批记录。 |
| [驱动电机制造](manufacturing/ev-motor-lifecycle/) | 交付后有一台电机报修，能查到当初装了什么吗？按样例订单的序列号追查实装件、试验和签收记录。 |
| [工厂异常与恢复](manufacturing/factory-operations/) | 磨削中心发生故障，凭什么判断可以复产？在模拟场景中调查原因、审批方案并验证恢复结果。 |
| [智能维保](manufacturing/smart-maintenance/) | 一句报修描述还缺哪些信息？生成待审工单，查找相似记录，交给维保人员核实。 |
| [阀门工程工作台](manufacturing/valve-business-workbench/) | 更换一台阀门会涉及哪些设备？查看关联设备和检修依据，模拟审批后的处置。 |

### 销售与客户管理

| 应用 | 第一次试用，看看它能帮你回答什么 |
| --- | --- |
| [客户关系管理（CRM）](sales/crm/) | 客户资料散落在多张表里？用基础原型体验客户记录的查找、新建和更新。 |
| [销售决策工作台](sales/sales-ontology/) | 哪些客户需要优先跟进？结合客户资料与销售目标识别风险，生成待审批的行动建议。 |

## 产品路线图

XpertAI 的 **[Coding Project](https://github.com/xpert-ai/loop-factory)** 已支持软件开发、独立验收和交付。接下来，我们计划把销售、项目经理和财务的工作也串起来，让团队能从一条客户承诺查到对应的标书和报价、交付责任人、客户验收单和到账记录。

### 近期优先推进

| 顺序 | 计划中的应用 | 第一版想解决的问题 |
| --- | --- | --- |
| 1 | **Xpert Delivery · 客户项目交付** | 客户试点卡在哪一步？从会议纪要提取承诺，关联 [Coding Project](https://github.com/xpert-ai/loop-factory) 的交付成果，标出还缺哪些客户验收材料、由谁补齐。 |
| 2 | **Xpert QA · 智能测试与验收** | 换了环境或升级了助手，哪些结果还可信？保存测试数据、预期答案和执行记录，逐题比较新旧版本，让接手人从上次未通过的步骤继续。 |
| 3 | **Xpert Contract · 合同履约与回款** | 一笔尾款没到账，是还没验收、缺发票，还是客户更改了付款计划？把合同条款、验收单、开票记录和到账凭据放在一起，明确下一步由谁跟进。 |

### 后续重点方向

| 方向 | 已有基础 | 下一步计划 |
| --- | --- | --- |
| **Xpert Quality · 质量管理** | 订单追溯、物料治理、工厂异常演练 | 从来料缺陷开始，追查同一供应商的历史问题，跟进 8D 整改，并用后续批次验证是否有效。 |
| **Xpert Accounting · 多企业代账** | 单家企业的总账与协作月结演练 | 让主管一次看到各家客户的缺件、复核进度和交付期限，按授权分户办理。 |
| **Xpert Purchase & Procurement · 智能采购** | 采购需求与多家报价比对 | 从选定供应商继续到订单、收货和发票核对，找出数量、单价和到货差异。 |

## Agentic ERP 应用目录

我们参考 [Odoo All Apps 应用目录](https://www.odoo.com/page/all-apps) 做完整性检查。Odoo 将产品按 Website、Sales、Finance、Inventory & Manufacturing、Human Resources、Marketing、Services、Productivity、Customization 等域组织，这种覆盖方式适合中型企业套件规划。我们的目录保留这些业务覆盖，同时增加 Xpert 专属的 Agent 角色、SOP、证据、审批、Project Pipeline 执行回执和可审计跨 App 衔接。

下面的目标组合包含九个业务域、55 个 App。“已存在”表示仓库中已有对应 App。“平台能力”表示能力已经落在 `erp-core`、`erp-xpert-runtime` 或 Xpert 主机服务中。“规划中”表示社区共建边界，不代表功能已经实现。新的 App 设计包会先在 [`docs/agentic-erp/app-design`](docs/agentic-erp/app-design/) 中完成评审，再进入实现。

![Agentic ERP 应用全景图](docs/agentic-erp/assets/erp-apps-panorama.svg)

*全景图使用统一图标系列。绿色表示已存在 App，蓝色表示平台能力，灰色表示规划中 App。*

### 业务域目录

#### 基础与治理 · Foundation & governance

**目标阶段：** `P0` · **主色：** `#334155`

- <img src="docs/agentic-erp/assets/icons/erp-control-center.svg" alt="ERP 控制中心" width="28" height="28"> **ERP 控制中心** · `erp-control-center` · **平台能力** · `P0` — 共享契约、注册表、运行健康与安装状态 · [`packages/erp-core`](packages/erp-core/), [`packages/erp-xpert-runtime`](packages/erp-xpert-runtime/)
- <img src="docs/agentic-erp/assets/icons/master-data.svg" alt="主数据" width="28" height="28"> **主数据** · `master-data` · **规划中** · `P0` — 组织、往来方、产品、单位、税率、币种和地点主数据
- <img src="docs/agentic-erp/assets/icons/documents-evidence.svg" alt="文档与证据" width="28" height="28"> **文档与证据** · `documents-evidence` · **规划中** · `P0` — 文档生命周期、证据、版本与来源追溯
- <img src="docs/agentic-erp/assets/icons/approvals-controls.svg" alt="审批与控制" width="28" height="28"> **审批与控制** · `approvals-controls` · **平台能力** · `P0` — 审批策略、职责分离、审计与人工确认
- <img src="docs/agentic-erp/assets/icons/project-pipeline.svg" alt="项目流水线" width="28" height="28"> **项目流水线** · `project-pipeline` · **平台能力** · `P0` — 跨 App SOP 编排、执行回执与恢复 · [`packages/erp-xpert-runtime`](packages/erp-xpert-runtime/)

#### 财务 · Finance

**目标阶段：** `P1` · **主色：** `#0F766E`

- <img src="docs/agentic-erp/assets/icons/general-ledger.svg" alt="总账" width="28" height="28"> **总账** · `general-ledger` · **已存在** · `P1` — 记账凭证、结账、复核与受控过账 · [`finance/general-ledger`](finance/general-ledger/)
- <img src="docs/agentic-erp/assets/icons/margin-improvement.svg" alt="利润改善" width="28" height="28"> **利润改善** · `margin-improvement` · **已存在** · `P1` — 利润差异、证据化原因分析与改进行动 · [`finance/margin-improvement`](finance/margin-improvement/)
- <img src="docs/agentic-erp/assets/icons/accounts-receivable.svg" alt="应收账款" width="28" height="28"> **应收账款** · `accounts-receivable` · **规划中** · `P1` — 发票、应收、催收与账龄
- <img src="docs/agentic-erp/assets/icons/accounts-payable.svg" alt="应付账款" width="28" height="28"> **应付账款** · `accounts-payable` · **规划中** · `P1` — 供应商发票、应付、付款建议与账龄
- <img src="docs/agentic-erp/assets/icons/cash-banking.svg" alt="现金与银行" width="28" height="28"> **现金与银行** · `cash-banking` · **规划中** · `P1` — 银行账户、对账单、匹配与现金头寸
- <img src="docs/agentic-erp/assets/icons/expenses-assets.svg" alt="费用与资产" width="28" height="28"> **费用与资产** · `expenses-assets` · **规划中** · `P2` — 员工费用、固定资产与折旧
- <img src="docs/agentic-erp/assets/icons/budget-management.svg" alt="预算与管理会计" width="28" height="28"> **预算与管理会计** · `budget-management` · **规划中** · `P2` — 预算、成本中心、分摊与经营分析

#### 销售与客户 · Sales & customer

**目标阶段：** `P1` · **主色：** `#2563EB`

- <img src="docs/agentic-erp/assets/icons/crm.svg" alt="客户关系管理" width="28" height="28"> **客户关系管理** · `crm` · **已存在** · `P1` — 往来方、商机、联系人与客户工作台 · [`sales/crm`](sales/crm/)
- <img src="docs/agentic-erp/assets/icons/sales-quotes-orders.svg" alt="销售报价与订单" width="28" height="28"> **销售报价与订单** · `sales-quotes-orders` · **规划中** · `P1` — 报价、订单、承诺与履约衔接
- <img src="docs/agentic-erp/assets/icons/contracts-billing.svg" alt="合同与计费" width="28" height="28"> **合同与计费** · `contracts-billing` · **规划中** · `P1` — 合同条款、里程碑、开票与回款
- <img src="docs/agentic-erp/assets/icons/customer-success.svg" alt="客户成功" width="28" height="28"> **客户成功** · `customer-success` · **规划中** · `P3` — 客户上线、续约、风险与客户承诺
- <img src="docs/agentic-erp/assets/icons/sales-reconciliation.svg" alt="销售对账" width="28" height="28"> **销售对账** · `sales-reconciliation` · **已存在** · `P1` — 发票、税务与外部销售系统对账 · [`finance/sales-reconciliation`](finance/sales-reconciliation/)
- <img src="docs/agentic-erp/assets/icons/sales-ontology.svg" alt="销售本体决策" width="28" height="28"> **销售本体决策** · `sales-ontology` · **已存在** · `P1` — 销售本体、目标、风险与决策工作台 · [`sales/sales-ontology`](sales/sales-ontology/)

#### 采购与供应链 · Procurement & supply

**目标阶段：** `P1` · **主色：** `#D97706`

**模块边界：** Purchase & Procurement 负责从采购申请、询价到供应商选择和采购订单的主流程。Procurement Quote Comparison 是其中已存在的询价比价能力。收货、应付和总账仍由对应 App 负责。

- <img src="docs/agentic-erp/assets/icons/purchase-orders.svg" alt="Purchase & Procurement" width="28" height="28"> **Purchase & Procurement（采购管理与寻源）** · `purchase-orders` · **规划中** · `P1` — 采购主 App，覆盖采购申请、询价、供应商选择、采购订单、收货和发票衔接
- <img src="docs/agentic-erp/assets/icons/procurement-quote-comparison.svg" alt="采购比价" width="28" height="28"> **Procurement Quote Comparison（采购比价）** · `procurement-quote-comparison` · **现有能力** · `P1` — Purchase & Procurement 内的询价与比价能力，负责需求、供应商报价、比价和受控推荐 · [`manufacturing/procurement-quote-comparison`](manufacturing/procurement-quote-comparison/)
- <img src="docs/agentic-erp/assets/icons/supplier-management.svg" alt="供应商管理" width="28" height="28"> **供应商管理** · `supplier-management` · **规划中** · `P1` — 供应商准入、绩效、风险与商务条款
- <img src="docs/agentic-erp/assets/icons/product-catalog.svg" alt="产品目录" width="28" height="28"> **产品目录** · `product-catalog` · **规划中** · `P1` — 产品、变体、单位、价格与寻源数据
- <img src="docs/agentic-erp/assets/icons/inventory-warehouse.svg" alt="库存与仓储" width="28" height="28"> **库存与仓储** · `inventory-warehouse` · **规划中** · `P2` — 库存账、库位、预留、盘点与调拨
- <img src="docs/agentic-erp/assets/icons/logistics-fulfillment.svg" alt="物流与履约" width="28" height="28"> **物流与履约** · `logistics-fulfillment` · **规划中** · `P2` — 拣货、打包、发运、退货与交付异常

#### 制造与质量 · Manufacturing & quality

**目标阶段：** `P2` · **主色：** `#7C3AED`

**模块边界：** 计划与车间负责需求计划、MRP 净需求计算、生产订单、有限产能 APS 排程和车间执行事实。APS 是这个 App 内的核心子模块和计划员工作台，不单独创建顶层 APS App。产品、BOM、库存、采购、质量、维护、工厂运营、财务和 MES 连接器的业务事实仍由各自 App 负责。

- <img src="docs/agentic-erp/assets/icons/bom-document-intake.svg" alt="BOM 文档接收" width="28" height="28"> **BOM 文档接收** · `bom-document-intake` · **已存在** · `P2` — 从源文档提取并复核 BOM 变更 · [`manufacturing/bom`](manufacturing/bom/)
- <img src="docs/agentic-erp/assets/icons/bom-lifecycle.svg" alt="BOM 生命周期" width="28" height="28"> **BOM 生命周期** · `bom-lifecycle` · **已存在** · `P2` — 工程版本、审批、发布与下游影响 · [`manufacturing/bom-lifecycle`](manufacturing/bom-lifecycle/)
- <img src="docs/agentic-erp/assets/icons/mrp-shop-floor.svg" alt="计划与车间" width="28" height="28"> **计划与车间** · `mrp-shop-floor` · **规划中** · `P2` — MRP 需求与物料计划、生产订单、有限产能 APS 排程和车间执行 · [设计评审](docs/agentic-erp/app-design/mrp-shop-floor.md)
- <img src="docs/agentic-erp/assets/icons/quality-management.svg" alt="质量管理" width="28" height="28"> **质量管理** · `quality-management` · **规划中** · `P2` — 检验计划、不合格、CAPA 与放行
- <img src="docs/agentic-erp/assets/icons/smart-maintenance.svg" alt="智能维护" width="28" height="28"> **智能维护** · `smart-maintenance` · **已存在** · `P2` — 维护接报、工单与相似案例证据 · [`manufacturing/smart-maintenance`](manufacturing/smart-maintenance/)
- <img src="docs/agentic-erp/assets/icons/serial-batch-traceability.svg" alt="序列号与批次追溯" width="28" height="28"> **序列号与批次追溯** · `serial-batch-traceability` · **规划中** · `P2` — 序列号、批次、物料身份与召回追溯 · [`manufacturing/ev-motor-lifecycle`](manufacturing/ev-motor-lifecycle/), [`manufacturing/material-identity-governance`](manufacturing/material-identity-governance/)
- <img src="docs/agentic-erp/assets/icons/ev-motor-lifecycle.svg" alt="电驱电机生命周期" width="28" height="28"> **电驱电机生命周期** · `ev-motor-lifecycle` · **已存在** · `P2` — 电驱电机订单、工程、交付与现场质量生命周期 · [`manufacturing/ev-motor-lifecycle`](manufacturing/ev-motor-lifecycle/)
- <img src="docs/agentic-erp/assets/icons/material-identity-governance.svg" alt="物料身份治理" width="28" height="28"> **物料身份治理** · `material-identity-governance` · **已存在** · `P2` — 物料身份、重复编码与受控发布 · [`manufacturing/material-identity-governance`](manufacturing/material-identity-governance/)
- <img src="docs/agentic-erp/assets/icons/valve-business-workbench.svg" alt="阀门业务工作台" width="28" height="28"> **阀门业务工作台** · `valve-business-workbench` · **已存在** · `P2` — 阀门工程对象、受控动作与本体工作台 · [`manufacturing/valve-business-workbench`](manufacturing/valve-business-workbench/)
- <img src="docs/agentic-erp/assets/icons/factory-operations.svg" alt="工厂运营" width="28" height="28"> **工厂运营** · `factory-operations` · **已存在** · `P2` — 工厂异常调查、恢复方案与生产证据 · [`manufacturing/factory-operations`](manufacturing/factory-operations/)
- <img src="docs/agentic-erp/assets/icons/order-evidence.svg" alt="订单证据" width="28" height="28"> **订单证据** · `order-evidence` · **已存在** · `P2` — 跨职能订单文档、审批与交付就绪证据 · [`manufacturing/order-evidence`](manufacturing/order-evidence/)

#### 项目与服务 · Projects & services

**目标阶段：** `P3` · **主色：** `#0891B2`

- <img src="docs/agentic-erp/assets/icons/customer-projects.svg" alt="客户项目" width="28" height="28"> **客户项目** · `customer-projects` · **规划中** · `P3` — 交付承诺、里程碑、风险与客户验收
- <img src="docs/agentic-erp/assets/icons/timesheets.svg" alt="工时" width="28" height="28"> **工时** · `timesheets` · **规划中** · `P3` — 工时记录、项目成本与审批
- <img src="docs/agentic-erp/assets/icons/field-service.svg" alt="现场服务" width="28" height="28"> **现场服务** · `field-service` · **规划中** · `P3` — 派工、现场作业、物料与验收
- <img src="docs/agentic-erp/assets/icons/helpdesk.svg" alt="服务台" width="28" height="28"> **服务台** · `helpdesk` · **规划中** · `P3` — 工单、SLA、升级与解决证据
- <img src="docs/agentic-erp/assets/icons/knowledge.svg" alt="知识库" width="28" height="28"> **知识库** · `knowledge` · **规划中** · `P3` — 受控运营知识、流程与经验复盘
- <img src="docs/agentic-erp/assets/icons/appointments.svg" alt="预约与日程" width="28" height="28"> **预约与日程** · `appointments` · **规划中** · `P3` — 预约、容量与服务衔接

#### 组织与员工 · People & workplace

**目标阶段：** `P3` · **主色：** `#DB2777`

- <img src="docs/agentic-erp/assets/icons/employees-organization.svg" alt="员工与组织" width="28" height="28"> **员工与组织** · `employees-organization` · **规划中** · `P3` — 人员、部门、岗位、访问与任职生命周期
- <img src="docs/agentic-erp/assets/icons/recruitment.svg" alt="招聘" width="28" height="28"> **招聘** · `recruitment` · **规划中** · `P3` — 招聘需求、候选人、面试与 offer
- <img src="docs/agentic-erp/assets/icons/attendance-time-off.svg" alt="考勤与休假" width="28" height="28"> **考勤与休假** · `attendance-time-off` · **规划中** · `P3` — 考勤、休假、审批与工时边界
- <img src="docs/agentic-erp/assets/icons/payroll.svg" alt="薪资" width="28" height="28"> **薪资** · `payroll` · **规划中** · `P3` — 薪资准备、复核、过账预览与确认
- <img src="docs/agentic-erp/assets/icons/performance-learning.svg" alt="绩效与学习" width="28" height="28"> **绩效与学习** · `performance-learning` · **规划中** · `P4` — 目标、评估、技能与学习计划

#### 商业与营销 · Commerce & marketing

**目标阶段：** `P4` · **主色：** `#EA580C`

- <img src="docs/agentic-erp/assets/icons/ecommerce.svg" alt="电子商务" width="28" height="28"> **电子商务** · `ecommerce` · **规划中** · `P4` — 商品目录、订单、支付与履约衔接
- <img src="docs/agentic-erp/assets/icons/point-of-sale.svg" alt="零售收银" width="28" height="28"> **零售收银** · `point-of-sale` · **规划中** · `P4` — 门店销售、班次、支付与库存影响
- <img src="docs/agentic-erp/assets/icons/marketing-automation.svg" alt="营销自动化" width="28" height="28"> **营销自动化** · `marketing-automation` · **规划中** · `P4` — 客群、活动、同意记录与可量化结果
- <img src="docs/agentic-erp/assets/icons/events-surveys.svg" alt="活动与调研" width="28" height="28"> **活动与调研** · `events-surveys` · **规划中** · `P4` — 活动、报名、反馈与后续跟进

#### 分析与生态 · Analytics & ecosystem

**目标阶段：** `P4` · **主色：** `#475569`

- <img src="docs/agentic-erp/assets/icons/dashboards-bi.svg" alt="仪表盘与 BI" width="28" height="28"> **仪表盘与 BI** · `dashboards-bi` · **规划中** · `P4` — 按岗位的指标、下钻与证据链接
- <img src="docs/agentic-erp/assets/icons/tax-e-invoicing.svg" alt="税务与电子发票" width="28" height="28"> **税务与电子发票** · `tax-e-invoicing` · **规划中** · `P4` — 税务规则、电子发票交换与对账
- <img src="docs/agentic-erp/assets/icons/bank-payment-connectors.svg" alt="银行与支付连接器" width="28" height="28"> **银行与支付连接器** · `bank-payment-connectors` · **规划中** · `P4` — 受控连接器、映射、重试与幂等
- <img src="docs/agentic-erp/assets/icons/mes-iot-connectors.svg" alt="MES 与 IoT 连接器" width="28" height="28"> **MES 与 IoT 连接器** · `mes-iot-connectors` · **规划中** · `P4` — 设备信号、生产事件与健康检查
- <img src="docs/agentic-erp/assets/icons/import-migration.svg" alt="导入与迁移" width="28" height="28"> **导入与迁移** · `import-migration` · **规划中** · `P4` — CSV/API 导入、映射、试运行、升级与回滚证据

### 图标系统与目录文件

每个 App 都有一个位于 [`docs/agentic-erp/assets/icons/`](docs/agentic-erp/assets/icons/) 的原创 SVG Logo。图标系列统一使用圆角方形底板、业务域主色、线宽、圆角处理和可访问 SVG 元数据。每个 App 都有自己的语义图形，例如总账、盾牌、卡车、日历、工厂或连接器，不依赖双字母文字也能识别，让 App 启动器、Workbench 标题、Assistant 资料页和文档保持一致。图标总览和全景图会直接内嵌图标内容，不依赖额外的 SVG 网络请求。

- [图标总览](docs/agentic-erp/assets/app-icons-overview.svg)
- [图标索引](docs/agentic-erp/assets/README.md)
- [机器可读 App 目录](docs/agentic-erp/assets/app-catalog.json)
- [ERP 应用全景图 SVG](docs/agentic-erp/assets/erp-apps-panorama.svg)

这份目录是规划文档。每个 App 仍需补齐自己的 appConfig、岗位、Assistants、SOP 流水线、Workbench View、项目类型、契约测试和运行时/UI 验收，才能被标记为已交付。

## Agentic ERP 开源规划（调研后草案）

> 这是面向社区协作的产品规划草案。我们要在 XpertAI 的 Apps / Plugins 体系上，做一套适合中型企业、可自托管、可审计、可逐步安装的开源 Agentic ERP。每一个模块既能独立试用，也能通过统一主数据、业务单据、事件和财务过账连接成完整经营闭环。

### 1. 调研结论和功能地图

#### 轻企 ERPLite 值得借鉴的产品骨架

[轻企 ERPLite 官网](https://www.erplite.cn/) 和其 [Gitee 源码与 README](https://gitee.com/known/ERPLite) 将产品定位为 20–100 人成长型企业的轻量 ERP。它采用 Apache-2.0、.NET 10、Blazor、SQLite，支持切换 PostgreSQL；通过 `ErpModules` 按需启停模块，并把主数据、单据、审批、权限、审计和过账放在同一套基座上。官网的“九个模块”与源码 README 的业务申请等通用能力合在一起，可整理为下面的功能地图：

| 业务层 | ERPLite 已展示的能力 | Agentic ERP 的采纳方向 |
| --- | --- | --- |
| 经营工作台 | 销售、回款、待发货、库存预警、应收和待办指标 | 跨插件工作台、异常队列、证据卡片、自然语言查询和待审批事项 |
| 基础资料与主数据 | 物料、客户、供应商、仓库、货位、CSV 导入、停用而不删除 | 统一 Party、Item、UOM、Location、Organization、Currency、Tax、Project ID，所有插件共用稳定标识 |
| 销售 | 销售订单 → 发货出库 → 销售退货 → 应收，支持状态、筛选、导出和打印 | CRM / 报价 → 订单 → 履约 → 开票 / 收款 → 总账，Agent 只读分析、拟稿和在授权后执行 |
| 采购 | 采购申请、采购订单 → 收货入库 → 采购退货 → 应付暂估 | 需求 → 询价 → 比价 → 订单 → 收货 → 发票 / 付款 → 总账，保留供应商和价格证据 |
| 库存 | 台账、出入库、期初、盘点、调拨、上下限预警、移动加权平均成本 | 库存流水、批次 / 序列号、预留、可用量、成本和来源单据统一可追溯 |
| 生产 | 多级 BOM、缺料分析、工单、领退料、工序报工、完工入库、自制 / 委外和成本归集 | 工程变更 → MRP / 计划 → 工单 → 领料 / 报工 → 完工 → 质量 → 发运，串联库存、成本和交期 |
| 人事与薪资 | 组织、员工、合同、考勤、请假、加班、出差、薪资、绩效、招聘、培训，薪资自动过账 | 将敏感数据隔离，支持申请、审批、核算和凭证生成，执行动作需要真人确认 |
| 财务 | 科目、期初、凭证、收付款、银行回单勾对、账龄、资产折旧、结账、试算平衡表、资产负债表、利润表、红冲 | 以现有 [专业总账](finance/general-ledger/) 为核心，补齐 AR / AP、银行、固定资产、预算、现金流和多企业边界 |
| 业务申请 | 请假、加班、出差、采购申请统一入口，审批后生成对应业务单据 | 把“申请 → 审批 → 业务单据 → 过账 / 追踪”抽象成跨插件工作流和 Agent 工具 |
| 系统与部署 | 菜单 / 按钮权限、单据编号、审批人、操作审计、Excel 导出、打印、SQLite 单文件、健康检查 | 统一身份、租户 / 组织边界、策略、审计、事件、备份、迁移和插件生命周期 |

#### 可借鉴的开源 ERP

| 项目 | 开源与覆盖范围 | 对中型企业的适用判断 | 我们应吸收的经验 |
| --- | --- | --- | --- |
| [ERPNext](https://docs.frappe.io/erpnext) · [GitHub](https://github.com/frappe/erpnext) | GPLv3；会计、销售、采购、库存、制造、资产、CRM、人事、项目、支持等一体化，基于 Frappe | 功能覆盖最完整，适合制造、分销和服务混合企业；部署和定制仍需要专业团队 | 端到端单据链、API 和文档体系、按业务场景组织模块，避免只做孤立聊天工具 |
| [Dolibarr](https://www.dolibarr.org/?lang=en&v=2) · [GitHub](https://github.com/Dolibarr/dolibarr) | GPL-3+；CRM、报价 / 订单 / 发票、采购、库存、发运、制造、会计、HR、项目、POS、API，模块按需启用 | 轻量、易安装、适合先启用少量模块的中小团队；深度制造和本地财税需逐项验证 | 可开关模块、简单安装、REST API、扩展市场和易懂的模块边界 |
| [Tryton](https://www.tryton.org/) · [文档](https://docs.tryton.org/latest/) | GPL-3；会计、分析会计、销售、采购、库存、供应链、制造、项目、订阅和第三方集成，Python / PostgreSQL | 财务和模块化边界严谨，适合需要长期维护与多组织能力的团队；生态和现成连接器相对小 | 强类型业务模型、细粒度权限、可组合模块、历史数据和迁移纪律 |
| [Odoo Community / Apps](https://www.odoo.com/page/all-apps) · [产品说明](https://www.odoo.com/documents/content/1BYI1cxgRgm1ELmEf7MiQwo2dcf7) | 社区版是开源产品，Odoo 官方明确采用 open-core，部分会计、Studio、Timesheet 和服务能力在 Enterprise | 交互和应用目录很成熟，适合做产品体验参考；不能直接当作“全部功能都开源”的基线 | 应用目录、统一导航、报价到发票的连续体验和生态化分发方式 |
| [Axelor ERP](https://axelor.com/erp/) | 开源业务套件，强调 30+ 业务应用、低代码 / 无代码 BPM、门户、BI 和连接器 | 适合参考可配置流程和 Agentic ERP 的产品方向；采用前需单独核对版本、许可证和可用源码 | BPM、可配置字段 / 视图、连接器和跨应用流程编排 |

我们的选择是借鉴这些项目的业务覆盖和交付方法，保持 Xpert 的 Plugin、Assistant、Remote View、权限和 [Coding Project](https://github.com/xpert-ai/loop-factory) 验收边界。不会直接复制其他项目的代码、数据模型或品牌资产。

### 2. 产品定义：什么是 Agentic ERP

Agentic ERP 由四个部分组成：

1. **业务事实层**：主数据、业务单据、状态机、库存流水、会计凭证、项目进度和证据文件，是系统的唯一事实来源。
2. **流程与控制层**：审批、职责分离、权限、幂等、反审核 / 红冲、审计、版本和人工确认点，决定哪些动作可以发生。
3. **Agent 能力层**：每个领域提供可发现的查询、分析、拟稿和执行工具，Assistant 根据授权范围完成任务，并把依据、输入和结果留在业务记录中。
4. **工作台与集成层**：跨模块待办、指标、异常、文件、外部 API、银行 / 税务 / 电商 / MES 等连接器，让人和 Agent 都能沿同一条业务链工作。

每个 ERP App / Plugin 的最小交付单元应包含：

- 领域模型、业务规则、状态机和跨模块引用；
- Remote View 或工作台页面，以及列表、详情、操作和证据展示；
- Assistant 模板、工具 schema、权限声明和人工确认策略；
- 事件 / 订阅契约，说明哪些业务事实会通知其他插件；
- 虚构样例、确定性验收脚本、单元 / 契约 / UI 测试和运行文档；
- `LICENSE`、第三方声明、迁移说明和兼容版本记录。

Agent 的动作分为三档：**查询事实、提出草稿、执行已授权动作**。过账、付款、工资发放、库存调整、结账、红冲、删除和权限变化必须保留真人确认与完整审计。Agent 可以提前收集证据、检查规则、生成草稿和指出风险。

### 3. 目标模块地图与依赖关系

| 阶段 | App / Plugin | 主要边界 | 现有基础 |
| --- | --- | --- | --- |
| P0 基座 | `erp-core`、`erp-workbench` | Party、Item、UOM、Organization、Warehouse、Currency、Tax、Project、Document、Approval、Policy、Audit、Evidence、Event 和跨模块导航 | `packages/shadcn-ui`、现有各插件的 Remote View / Assistant 经验 |
| P1 经营闭环 | CRM、报价 / 销售、Purchase & Procurement、库存、应收应付、银行 | Quote-to-Cash、Procure-to-Pay、库存流水和财务过账 | `sales/crm`、`finance/general-ledger`、`manufacturing/procurement-quote-comparison` |
| P2 制造闭环 | BOM / 工程变更、MRP、有限产能 APS 排程、生产、车间、质量、维保、批次 / 序列号 | Order-to-Production、成本归集、质量放行、设备维护、排程决策和追溯 | `manufacturing/bom`、`bom-lifecycle`、`material-identity-governance`、`smart-maintenance`、`ev-motor-lifecycle`、`factory-operations`、[MRP & Shop Floor 设计评审](docs/agentic-erp/app-design/mrp-shop-floor.md) |
| P3 人与项目 | HR、考勤、薪资、项目、工时、服务 / 工单 | Hire-to-Retire、Project-to-Cash、服务请求与人工确认 | ERPLite 功能地图、`finance/general-ledger` 的协作和权限经验 |
| P4 经营分析与生态 | 预算 / 现金流、BI、税务 / 银行 / 电商 / MES 连接器、POS、多企业与本地化 | 统一指标、外部凭证、数据导入导出、连接器健康和升级 | `finance/sales-reconciliation`、`finance/margin-improvement`、现有行业应用 |

推荐的第一条端到端验收链是：**客户 / 物料主数据 → 报价 → 销售订单 → 采购 / 生产 → 入库 → 发货 → 应收 / 收款 → 总账 → 经营分析**。第二条链是：**采购申请 → 询价 / 比价 → 采购订单 → 收货 → 应付 / 付款 → 总账**。每条链都要能从任意结果反查来源单据、审批、Agent 依据和审计日志。

### 4. 分阶段开发计划

以下每个阶段以一个可安装、可演示、可验收的垂直切片为结束条件，时间按参与者规模调整，不把日期当成承诺。

| 阶段 | 交付目标 | 必须完成的工作 | 阶段验收 |
| --- | --- | --- | --- |
| [P0 设计与契约](docs/agentic-erp/p0/) | 让多人可以并行开发而不争用模型 | 盘点现有插件；确定命名、ID、事件、权限和错误约定；定义 `erp-core` 归属；补充 RFC / ADR、样例数据和验收模板；明确许可证与第三方声明规则 | 一个跨插件的主数据 / 单据 / 证据样例，能通过构建、类型检查和契约测试 |
| P1 进销存财务闭环 | 把已有总账接到真实经营单据 | 主数据、销售、Purchase & Procurement、库存流水、AR / AP、银行和总账接口；实现提交、审核、过账、反审核 / 红冲、幂等和审计；建立跨模块工作台 | 一笔销售和一笔采购都能走完单据链，并在总账、库存和证据卡片中互相跳转 |
| P2 制造与交付 | 覆盖中型制造企业的订单到交付 | BOM、工程变更影响、MRP 缺料计划、生产订单、有限产能 APS 排程、车间派工与报工、领退料、完工、质量放行、批次 / 序列号和维保 | 图纸换版后能列出受影响的库存、工单、采购单和排程约束；完工数量、成本、质量、排程决策和发货可追溯 |
| P3 人员、项目与服务 | 让服务型和项目型企业也能采用 | 组织 / 员工、考勤、薪资沙盒、项目、工时、服务工单、知识和客户回访；细化敏感字段和审批 | 项目成本、人员投入、服务承诺和回款状态能在授权范围内联查，薪资和付款仍要求真人确认 |
| P4 生态与规模化 | 让社区能够持续安装和扩展 | 预算 / 现金流、BI、银行 / 税务 / 电商 / MES 连接器、导入导出、迁移、备份、升级、可观测性、本地化和多企业 | 至少一个外部连接器有凭证映射、失败重试、幂等、健康检查和离线验收；升级后旧样例仍可复验 |

### 5. 社区分工与认领方式

欢迎业务专家、开发者、设计师、测试人员、实施顾问、文档作者和本地化贡献者加入。一个人可以从业务样例或验收题开始，不要求先熟悉所有技术栈。

| 分工 | 可以认领的工作 | 首个可交付物 |
| --- | --- | --- |
| 财务与内控 | AR / AP、银行、资产、预算、结账、凭证映射、职责分离 | 一条虚构业务链、科目和过账规则、异常案例、验收结果 |
| 采购与供应链 | Purchase & Procurement、询价、比价、收货、库存、批次、供应商绩效 | 单据状态图、角色矩阵、样例数据和跨模块引用 |
| 制造与质量 | BOM、工程变更、MRP、有限产能 APS 排程、工单、车间执行、质量、追溯、维保 | 订单到交付场景、排程规则、角色边界、成本 / 数量预期结果 |
| HR、项目与服务 | 组织、员工、考勤、薪资、项目、工时、服务工单 | 脱敏业务流程、敏感字段边界、真人确认点 |
| 领域工程 | 领域模型、服务、事件、迁移、幂等、权限和审计 | 一个边界清晰的 Plugin slice、契约测试和升级说明 |
| Agent 设计 | Assistant 模板、工具 schema、证据引用、风险提示、委派和恢复 | “查询 / 拟稿 / 执行”三档工具和一条可复验对话脚本 |
| UI / Remote View | 工作台、列表、详情、状态操作、证据卡片、响应式和无障碍 | 可运行页面、空态 / 错误态、触屏回退和视觉验收脚本 |
| 测试与发布 | Fixtures、领域 / 契约 / UI 测试、构建、dist、迁移、升级、安装 | `verify:*` 脚本、退出码、测试报告和发布清单 |
| 连接器与本地化 | 银行、税务、电商、MES、导入导出、中文 / 英文和地区规则 | 映射文档、模拟端点、失败重试 / 幂等测试和翻译 |
| 文档与社区 | 产品说明、设计 RFC、示例账套、贡献指南、Issue triage | 可复制的试用教程、社区 Issue 和 PR 模板 |

认领一个切片时，请先查看[社区任务目录](docs/community/tasks.md)，再在对应 [Issue](https://github.com/xpertai-enterprise/industry-solutions/issues/new) 评论 `/claim`，写明个人背景、计划、预计投入和准备提供的审阅证据。维护者确认边界后再开始实现，避免多人同时修改同一领域模型。详细流程见 [CONTRIBUTING.md](CONTRIBUTING.md)，建议分支名使用 `feat/erp-<module>-<slice>`。

每个 PR 至少包含：范围和未做事项、领域规则和状态图、权限与人工确认点、虚构数据、运行步骤、测试与退出码、面向人的变更地图、PR review pack、截图或 Remote View 证据、当前 schema 说明、许可证与第三方声明。涉及真实企业资料时，只提交已获授权的虚构或充分脱敏材料。

### 6. 统一完成标准

- 业务单据有明确状态、来源、目标、版本、幂等键和反向操作；
- Agent 的查询、拟稿、执行工具有严格 schema、授权范围、证据和失败恢复路径；
- 过账、付款、工资、库存调整、结账、红冲和权限变化都能追溯到真人确认；
- UI、Assistant、事件和 API 使用同一业务 ID，跨模块可回到原始单据；
- 有虚构 fixtures、领域测试、契约测试、必要的 UI / 运行验收和明确退出码；
- 能从干净环境构建、打包、安装并同步当前 schema，文档与实际版本保持一致；
- 不把密钥、真实客户数据、个人敏感信息或未获授权的第三方材料放进仓库。

### 7. 调研来源

- [轻企 ERPLite 官网](https://www.erplite.cn/) · [Gitee 源码](https://gitee.com/known/ERPLite)
- [ERPNext 官方文档](https://docs.frappe.io/erpnext) · [ERPNext GitHub](https://github.com/frappe/erpnext)
- [Dolibarr 官方功能页](https://www.dolibarr.org/?lang=en&v=2) · [Dolibarr GitHub](https://github.com/Dolibarr/dolibarr)
- [Tryton 官方网站](https://www.tryton.org/) · [Tryton 文档](https://docs.tryton.org/latest/)
- [Odoo 应用目录](https://www.odoo.com/page/all-apps) · [Odoo 产品说明](https://www.odoo.com/documents/content/1BYI1cxgRgm1ELmEf7MiQwo2dcf7)
- [Axelor ERP](https://axelor.com/erp/)

## 行业共建清单

下面是 **36 个开放共建的应用方向**，还没有排定交付时间。每个方向都给出一个能用虚构资料试验的小场景。你可以挑一项参与，给现有应用补充行业用法，也可以[提出清单之外的新方案](#贡献解决方案)。

[企业经营](#企业经营) · [生产与供应链](#生产与供应链) · [工程与能源](#工程与能源) · [零售与消费](#零售与消费) · [专业服务](#专业服务) · [公共服务与科研](#公共服务与科研)

#### 企业经营

| 谁会用 | 候选应用 | 第一版怎么验收 |
| --- | --- | --- |
| 经营管理团队 | 经营周报与改善跟进 | 从周报里点开毛利下滑的产品，查到相关订单，下周回看改善措施是否奏效。 |
| 战略与产品团队 | 竞争情报 | 比较两期竞品资料，找出调价和套餐变化，每条变化都能回到原文。 |
| 法务与商务团队 | 合同版本审查 | 对比三轮回稿，找出对方改回的付款条款，列出还需谁确认。 |
| 品牌与市场团队 | 品牌与内容运营 | 从一个选题追到各渠道发布稿，比较发布后两天的表现，标明缺失数据。 |
| 人力资源部门 | 员工入职与转岗 | 模拟一次跨部门调岗，列出应交接的设备、资料和权限，双方确认后更新清单。 |
| 客服中心 | 客诉跟进与复盘 | 同一客户从三个渠道反映同一问题，合并跟进并保留原话，回访后记录解决结果。 |

#### 生产与供应链

| 行业 | 候选应用 | 第一版怎么验收 |
| --- | --- | --- |
| 汽车零部件 | 工程变更影响分析 | 图纸换版后，列出受影响的在制订单、库存和未到货采购单，逐项交给责任人确认。 |
| 电子制造 | 缺料与替代料评审 | 关键芯片延期，查出受影响的交期，列出替代料还缺哪些验证和批准。 |
| 服装纺织 | 样衣与大货跟单 | 将客户对样衣的修改意见逐条对应到大货工艺单，找出漏改的尺寸和辅料。 |
| 食品加工 | 批次追溯与召回演练 | 从一批原料追到成品批次、发货门店和剩余库存，标出数量对不上的环节。 |
| 仓储物流 | 签收异常与索赔 | 一票货分三次送达，核对运单、签收单和破损照片，整理缺件及索赔材料。 |
| 外贸出口 | 出运单证核对 | 同一票货的合同、发票和装箱单里有一处数量不一致，找出并定位到原单行。 |

#### 工程与能源

| 行业 | 候选应用 | 第一版怎么验收 |
| --- | --- | --- |
| 建筑施工 | 工程签证与结算 | 把设计变更、现场签证和结算清单逐项对应，找出漏签和重复计量。 |
| 工程设计 | 图纸会审与发放 | 新版图纸发出后，查出哪些施工班组仍持有旧版，追踪签收和问题答复。 |
| 商业地产 | 租约与租金核对 | 根据合同及补充协议，核对免租期、租金调整和当期账单，标明差异出处。 |
| 园区物业 | 巡检与维修验收 | 同一处漏水两次报修，调出上次维修材料，跟踪返修和现场复验。 |
| 光伏发电 | 电站发电偏差排查 | 对比相邻阵列同一时段的发电量、天气和停机记录，列出需要现场排查的设备。 |
| 水务与环保 | 监测异常复查 | 将异常读数与仪表校准、停机和复测记录对齐，区分已解释和仍待调查的异常。 |

#### 零售与消费

| 行业 | 候选应用 | 第一版怎么验收 |
| --- | --- | --- |
| 连锁零售 | 门店补货与调拨 | 同一商品一家店缺货、另一家店积压，结合销量、在途量和调拨时间提出建议。 |
| 电商 | 订单利润与平台结算 | 选一笔跨月退款订单，核对佣金、运费、优惠分摊和实际到账，解释利润差异。 |
| 连锁餐饮 | 菜品成本与损耗 | 对比标准用料、销售份数和实际领料，定位本周损耗异常的门店和食材。 |
| 酒店民宿 | 渠道订单对账 | 核对预订、改期、取消和平台结算记录，找出少结或重复扣费的订单。 |
| 旅游会展 | 团队行程与供应商协同 | 模拟出发前人数变化，列出要重订的车辆、客房和餐位，追踪供应商回执。 |
| 农业合作社 | 农产品收购与分户结算 | 汇总多批次过磅单，按农户、等级和约定单价生成结算草稿，定位重复单据。 |

#### 专业服务

| 行业 | 候选应用 | 第一版怎么验收 |
| --- | --- | --- |
| 软件与咨询 | 客户试点管理 | 将售前承诺拆成可演示的验证项，标出已达标、待客户确认和仍缺证据的部分。 |
| 广告与设计 | 创意审稿与交付 | 将三轮客户批注关联到对应稿件，交付前查出尚未处理的意见和误用的旧稿。 |
| 法律服务 | 案件材料与时间线 | 按日期整理虚构案件材料，逐项关联证据，保留互相矛盾的陈述供律师核对。 |
| 保险服务 | 理赔材料协作 | 对照材料清单整理虚构报案资料，识别缺页和重复提交，生成待人工确认的补件单。 |
| 审计服务 | 审计取证与底稿复核 | 从一笔抽样交易追到合同、发票和付款记录，列出缺失证据和未回复的复核意见。 |
| 设备租赁 | 设备交接与退租 | 对照出库、续租和归还记录，核对计租天数、缺失配件与待双方确认的损坏项。 |

#### 公共服务与科研

| 行业 | 候选应用 | 第一版怎么验收 |
| --- | --- | --- |
| 医疗机构 | 医疗设备维保档案 | 按设备编号查找保养计划、维修记录和验收单，列出临近到期或缺少验收材料的设备。 |
| 养老服务 | 服务交接与回访 | 用虚构服务记录生成换班清单，标出未完成事项、接班人和约定回访时间。 |
| 学校与培训机构 | 课程排期与调课 | 临时更换授课日期，查出教师与教室冲突，给出可选时段和待确认名单。 |
| 科研机构 | 实验记录与成果复现 | 从一张结果图追到数据版本、实验条件和操作记录，列出复现实验还缺的材料。 |
| 公益组织 | 项目资金与成果披露 | 将预算、支出凭据和项目交付物对应起来，生成可追溯的资助方报告草稿。 |
| 政务服务 | 办事材料预审 | 对照指定版本的公开办事指南检查虚构申请材料，列出缺项并逐条引用依据供窗口人员复核。 |

## 贡献解决方案

**懂业务就能参与。** 一张脱敏表单、一条容易遗漏的业务规则，或一个能判断结果对错的案例，都可以成为新应用的起点。

| 你想贡献什么 | 从哪里开始 |
| --- | --- |
| 一个业务难题 | [提出行业需求](https://github.com/xpertai-enterprise/industry-solutions/issues/new?title=%5B%E8%A1%8C%E4%B8%9A%E9%9C%80%E6%B1%82%5D%20%E8%A1%8C%E4%B8%9A%20%C2%B7%20%E6%83%B3%E8%A7%A3%E5%86%B3%E7%9A%84%E9%97%AE%E9%A2%98&body=%23%23%23%20%E8%A1%8C%E4%B8%9A%E5%92%8C%E4%BD%BF%E7%94%A8%E5%B2%97%E4%BD%8D%0A%0A%0A%23%23%23%20%E7%8E%B0%E5%9C%A8%E6%80%8E%E4%B9%88%E5%81%9A%EF%BC%8C%E6%9C%80%E5%AE%B9%E6%98%93%E5%8D%A1%E5%9C%A8%E5%93%AA%E9%87%8C%0A%0A%0A%23%23%23%20%E5%B8%8C%E6%9C%9B%20XpertAI%20%E5%B8%AE%E5%BF%99%E5%81%9A%E4%BB%80%E4%B9%88%0A%0A%0A%23%23%23%20%E4%B8%BE%E4%B8%80%E4%B8%AA%E8%99%9A%E6%9E%84%E4%BE%8B%E5%AD%90%EF%BC%8C%E8%AF%B4%E6%98%8E%E6%80%8E%E6%A0%B7%E7%AE%97%E8%A7%A3%E5%86%B3%0A%0A%0A%E8%AF%B7%E4%BB%85%E4%BD%BF%E7%94%A8%E6%9C%89%E6%9D%83%E5%85%AC%E5%BC%80%E7%9A%84%E8%99%9A%E6%9E%84%E6%88%96%E5%85%85%E5%88%86%E8%84%B1%E6%95%8F%E8%B5%84%E6%96%99%E3%80%82)，告诉大家谁在什么情况下遇到了什么问题，以及怎样才算解决。 |
| 一套流程、样例或验收题 | [分享解决方案](https://github.com/xpertai-enterprise/industry-solutions/issues/new?title=%5B%E6%96%B9%E6%A1%88%E5%85%B1%E5%BB%BA%5D%20%E5%BA%94%E7%94%A8%E5%90%8D%20%C2%B7%20%E4%B8%9A%E5%8A%A1%E5%9C%BA%E6%99%AF&body=%23%23%23%20%E9%80%82%E7%94%A8%E8%A1%8C%E4%B8%9A%E5%92%8C%E5%85%B3%E8%81%94%E5%BA%94%E7%94%A8%0A%0A%0A%23%23%23%20%E4%BD%BF%E7%94%A8%E5%B2%97%E4%BD%8D%E4%B8%8E%E5%88%86%E5%B7%A5%0A%0A%0A%23%23%23%20%E8%99%9A%E6%9E%84%E6%A0%B7%E4%BE%8B%E5%92%8C%E8%BE%93%E5%85%A5%E6%9D%90%E6%96%99%0A%0A%0A%23%23%23%20%E5%8A%9E%E7%90%86%E6%AD%A5%E9%AA%A4%E4%B8%8E%E4%BA%BA%E5%B7%A5%E7%A1%AE%E8%AE%A4%E7%82%B9%0A%0A%0A%23%23%23%20%E9%A2%84%E6%9C%9F%E7%BB%93%E6%9E%9C%E5%92%8C%E9%AA%8C%E6%94%B6%E6%96%B9%E6%B3%95%0A%0A%0A%23%23%23%20%E5%B8%8C%E6%9C%9B%E5%A4%A7%E5%AE%B6%E4%B8%80%E8%B5%B7%E5%AE%8C%E5%96%84%E7%9A%84%E9%83%A8%E5%88%86%0A%0A%0A%E8%AF%B7%E4%BB%85%E4%BD%BF%E7%94%A8%E6%9C%89%E6%9D%83%E5%85%AC%E5%BC%80%E7%9A%84%E8%99%9A%E6%9E%84%E6%88%96%E5%85%85%E5%88%86%E8%84%B1%E6%95%8F%E8%B5%84%E6%96%99%E3%80%82)，写清岗位分工、输入材料和预期结果。可以关联已有应用或上面的候选方向。 |
| 可以试用的应用或改进 | [提交贡献（Pull Request）](https://github.com/xpertai-enterprise/industry-solutions/compare)，附上试用步骤、虚构样例和验证结果，说明哪些环节仍需人工确认。 |

**也可以把你的行业经验直接交给 XpertAI 的 [Coding Project](https://github.com/xpert-ai/loop-factory)，先做出一个大家能试的版本。**

```text
我们经营连锁餐厅，请参考 https://github.com/xpertai-enterprise/industry-solutions
做一个「菜品成本与损耗」应用，用两家门店一周的虚构销量、标准配方和领料单，
演示如何找出用料异常并由店长复核，完成本地验收后整理出可供其他企业试用的样例和说明。
```

公开分享请使用虚构或充分脱敏的资料，保留有权公开的内容。欢迎点 **Star** 收藏仓库，或通过 **Watch** 订阅进展。
