# BOM Document Intake 插件

`@xpert-ai/plugin-bom` 是 Xpert 平台的 system-level 插件，使用稳定的 `bom` artifact namespace；所有交易实体继续按 `tenantId + organizationId` 隔离。插件用于把工程通知单、BOM Excel、销售合同等文档转成可审核、可维护、可匹配的结构化数据。插件把 Agent 自动化能力和审核台按钮操作结合起来：Agent 负责识别、抽取和批量执行，界面负责选择、查看、上传、确认和人工复核。

## 主要能力

- BOM 工单解析入库：保存 Agent 从工程通知单中解析出的工单头信息和 BOM 变更明细。
- BOM 人工审核：在审核台逐条确认、修改或驳回 BOM 变更，并提交审核。
- BOM Excel 导入维护：上传 BOM Excel，预览树形结构，确认后导入为成品 BOM 树。
- 统一成品画像：对已导入 PBOM root 生成 `BomProductProfile`，保存匹配摘要、基础技术属性、BOM 组件层级行和可比对组件事实；`BomMaterialItem.aiProfile` 仅保留画像理解任务状态。
- 人工基础画像：第一阶段支持把 Bom Product 基础属性画像作为 `profileSource=manual` 的 string 存入 `BomProductProfile.manualProfileText`，Assistant 可通过工具读取为合同/技术协议识别和差异比对上下文。
- 合同识别数据管理：保存合同头信息、多文档来源、每一行成品产品、技术属性和来源证据，界面提供合同数据 tab 查询、分页和明细查看。
- 合同技术差异审核：保存 Agent/LLM 对合同备注与技术协议/图纸的理解比较结果，记录冲突、缺失和来源不确定项，供人工确认、忽略或标记需修正。
- 合同资料库复用：把完整合同/项目资料包长期入库，保存资料包、文件清单、结构化要求、证据、适用范围和合同对照结果，供后续多次会话复用。
- 合同成品 BOM 匹配：把合同成品行与已导入 BOM root 进行相似匹配，输出推荐 BOM、相似度、置信度、差异和候选列表。
- 多路召回：支持插件内结构化匹配、平台 Knowledgebase 的 vector / graph / hybrid 检索召回，以及通过通用 data-xpert 业务本体资源进行 PBOM 领域实体召回。
- 知识库索引：把每棵已导入 BOM 树物化为一个规范 root chunk，供后续合同匹配使用；重复索引会先清理同一 BOM root 的旧 chunk。
- 可追溯匹配：保存知识库 query、filter、召回源、命中文档、映射方式、多路合并和最终候选决策 trace。
- 知识库清理：删除 BOM root 时同步按 `writeKeyPrefix` 清理对应知识库 chunk，避免已删除 BOM 继续被召回。

## 企业物料本体与相似报价

插件内置 `BomMaterialOntologyModule`，统一 ERP / SAP / PLM / Excel 来源记录、Canonical Material、版本化分类属性、三视图 Knowledgebase 索引、相似物料匹配、Agent 判断、本体校验和人工类比价格确认。研发入口、ER 图、系统架构、数据字典、配置、全新系统初始化、测试和上线步骤见[物料本体落地指南](./docs/material-ontology/00-implementation-guide.md)。

## 图纸物料特性设计文档

图纸识别、图纸处理、物料画像、物料库批次聚合、报价快照等设计集中在
[`docs/drawing-material`](./docs/drawing-material/00-overview.md)。其中物料库内部的
`materialKey -> subjectKey -> cellKey -> 来源特性` 数据结构、组件实例拆分、冲突
语义、Univer 工作簿映射及封版流程，详见
[物料库批次属性聚合与工作簿架构](./docs/drawing-material/06-batch-material-aggregation-architecture.md)。

## 快速报价 / 可配置 BOM

插件内新增独立 `BomQuickQuotationModule`，把客户配置事实、图纸识别证据、版本化超级 BOM、可追溯技术 BOM、成本核算和报价版本串成严格的分阶段锁定流程。它不复用图纸批次矩阵作为报价业务表，也不覆盖原始图纸识别数据。

产品定位、核心概念、来源资料/来源候选/产品特征的协作规则、六阶段操作流程、状态阻断、追溯方式和当前功能边界详见
[快速报价产品说明与使用手册](./docs/quick-quotation/04-product-guide.md)。

领域实体、规则 DSL、版本与锁定不变量、Excel 导入合同、Workbench 映射及验收基线详见
[快速报价 / 可配置 BOM 领域架构](./docs/quick-quotation/00-domain-architecture.md)。

图纸证据、配置事实、标准 PBOM、技术 BOM、成本与报价如何由 BOM 插件投影到通用 UOSE 资源，以及后续统一语义 Assistant 的查询方式，见
[快速报价 × 本体工作室集成](./docs/quick-quotation/06-ontology-studio-integration.md)。

快速报价 P0 的已确认范围、通用特征契约、标准 PBOM 匹配与结构投影方案、实施结果和验收记录详见
[快速报价 P0 升级方案](./docs/quick-quotation/03-p0-upgrade-plan.md)。该阶段已完成；不包含成本与售价公式、正式报价模板和版本审批流升级。

### 聊天内全自动快速报价

新增的 `全自动快速报价助手`、`BomAutonomousQuickQuotationMiddleware` 和 `BomAutonomousQuickQuotationSourceMiddleware` 构成独立后端链路。用户可以在钉钉等聊天入口发送“快速报价”请求并附带 Workspace 文件；Assistant 会依次完成活动产品族/已发布 Super BOM 选择、项目创建、全部附件登记与解析、证据候选审核、标准 PBOM 匹配与选择、技术 BOM 校验锁定、成本预览与锁定、报价生成锁定，以及正式 Excel 导出。19 个主流程工具和 5 个来源工具统一使用 `bom_auto_quick_quotation_*` 命名空间，不注册到原 `快速报价助手`。旧 `BomQuickQuotationMiddleware`、`BomQuickQuotationSourceMiddleware` 及其工具 schema 保持原契约。

独立边界仅限 Assistant 模板、中间件和工具适配层。项目、来源上传、图纸关联、PBOM 匹配、技术 BOM、成本、报价及 Excel 生成继续调用快速报价模块的统一 service；自主链路不复制公式或领域状态转换。

自主工具输入均为严格、扁平对象：主流程最多 5 个顶层字段，来源抽取最多 6 个顶层字段，不接收嵌套对象。读取结果分页或截断，只保留总数、状态、必要业务标识、阻断项和下一步。导出工具把 `.xlsx` 写入当前 Agent Workspace，并返回可直接交给聊天连接器发送文件工具的 portable file reference。

图片和 PDF 图纸使用托管后台解析任务，并沿用原聊天 `conversationId`。最后一个来源完成后会携带 `projectId` 自动续跑剩余报价步骤；不会要求用户打开 Remote View 点击中间动作。来源失败、必填特征缺失/冲突、没有合格 PBOM、技术 BOM 校验错误或存在未定价物料都会停止自动锁定并返回明确阻断项，Agent 不会猜测事实或价格。

Remote View 仍保留为审计、人工复核、调整和故障恢复入口。下面的界面操作步骤也可用于准备主数据和人工验收。

### 快速报价端到端操作步骤（含截图）

以下截图使用测试数据演示，具体物料、价格和特征值应以当前业务资料为准。全部原图集中保存在
[`docs/quick-quotation/screenshots`](./docs/quick-quotation/screenshots/README.md)。

#### 1. 发布超级 BOM

进入“超级 BOM 库”，选择产品族和待使用版本，检查产品特征、来源绑定、结构节点和规则后发布。已发布版本不可修改；需要调整时创建新修订。报价项目创建后会固定引用所选版本，不会自动切换到后续版本。

![超级 BOM 产品特征与版本](./docs/quick-quotation/screenshots/01-super-bom-features-and-version.jpg)

#### 2. 导入并检查标准 PBOM

进入“标准 PBOM 库”，导入正式生产 BOM，选择 PBOM 根节点并检查层级、物料号、数量、单位和版本。超级 BOM 只定义结构角色，实际生产物料必须来自这里的标准 PBOM。

![标准 PBOM 结构](./docs/quick-quotation/screenshots/02-standard-pbom-structure.jpg)

#### 3. 解析并映射标准 PBOM

在标准 PBOM 的“产品画像”页点击“解析并映射”，选择一个已发布的目标超级 BOM 版本。系统只能使用该版本定义的特征键和结构角色。

![选择目标超级 BOM 并开始解析映射](./docs/quick-quotation/screenshots/03-select-super-bom-for-pbom-mapping.jpg)

解析期间，Assistant 会根据 PBOM 根节点、子件描述、备注和层级证据逐项写入基础属性与结构角色。证据不足的属性应保持缺失或待确认，不能为了通过匹配而猜测。

![PBOM 产品画像解析过程](./docs/quick-quotation/screenshots/04-pbom-profile-mapping-in-progress.jpg)

解析完成后检查“快速报价配置”：产品画像应包含匹配所需的同名 FeatureKey，结构角色应映射到真实 PBOM 行。截图中的示例已形成 9 项匹配属性和 7 个结构角色映射。

![PBOM 快速报价属性和结构角色配置](./docs/quick-quotation/screenshots/05-pbom-features-and-role-mappings.jpg)

#### 4. 新建报价项目并上传来源资料

进入“快速报价”，点击“新建项目”，填写项目、客户、币种等信息并选择已发布的超级 BOM。进入产品配置后上传图纸、铭牌或接线资料，等待来源解析完成。“查看执行”会显示运行状态和累计耗时；处理中的任务可使用“停止”。

![来源资料解析运行状态](./docs/quick-quotation/screenshots/06-source-extraction-running.jpg)

#### 5. 审核来源候选并补充产品配置

来源解析完成后，先核对原件、观察值、证据文本和审核问题。只有命中 FeatureBinding 的根级特性才会形成来源候选；接受候选后才写入有效产品配置。对可信候选点击“接受”，错误候选点击“拒绝”；必要时先到“图纸特性提取”完成审核，再执行“同步产品特征”。

![来源资料与来源候选审核](./docs/quick-quotation/screenshots/07-source-candidate-review.jpg)

最后补充来源资料无法可靠识别的必填项，例如平台、整机类型和轴承品牌，并确认全部必填产品特征均已配置。端子颜色、功能、位置等重复组件特性只进入技术上下文，不应扁平化为产品特征。

#### 6. 匹配并选择标准 PBOM

点击“匹配标准 PBOM”。核心特征缺失或不一致时，候选显示“已阻断”；可选特征差异只产生告警。核对匹配分、逐项差异和结构角色覆盖率后，选择“可采用”的 PBOM，再点击“生成技术 BOM”。

![匹配并选择标准 PBOM](./docs/quick-quotation/screenshots/08-pbom-match-and-selection.jpg)

#### 7. 审核并锁定技术 BOM

技术 BOM 会保留标准 PBOM 的真实层级和物料号，并记录结构角色、来源和规则轨迹。检查映射行、安全保留的未映射行以及“技术上下文 / 组件特性”中的资料数、组件数、组件属性和补充属性；组件上下文当前只供技术审核参考，不自动修改 BOM 物料行。

完成必要调整后先校验，再点击“锁定并进入成本核算”。技术 BOM 一旦锁定，其配置事实和组件上下文快照不再随后续来源重新识别而变化。

![技术 BOM 校验、上下文和锁定](./docs/quick-quotation/screenshots/09-technical-bom-review-and-lock.jpg)

#### 8. 生成并锁定成本版本

在成本核算配置中填写币种、税率、损耗率和制造费用等参数。系统优先使用价格表匹配结果；对“未匹配”的物料填写手工覆盖单价，确保每条有效物料都有最终采用价，然后生成成本版本。

![成本参数和缺失价格补录](./docs/quick-quotation/screenshots/10-costing-configuration.jpg)

核对材料成本、损耗成本、制造成本、税额和合计。所有物料定价完成后锁定成本；如需调整，创建调整修订并重新核算。

![成本版本核对与锁定](./docs/quick-quotation/screenshots/11-costing-review-and-lock.jpg)

#### 9. 生成、审核并锁定报价

锁定成本后进入“报价版本”，点击“生成报价”。

![生成报价版本](./docs/quick-quotation/screenshots/12-generate-quotation.jpg)

核对报价编号、客户、有效期、币种、明细价格和总额。锁定前仍可创建或审核修订；确认无误后点击“锁定为正式输出”。

![报价版本审核](./docs/quick-quotation/screenshots/13-quotation-review-and-lock.jpg)

#### 10. 下载正式 Excel

报价锁定后进入“锁定输出”，确认报价修订、成本版本、正式含税合计和锁定时间，点击“下载正式 Excel”。导出后检查快速报价单、摘要、配置事实、技术 BOM、组件特性快照和成本核算工作表。

![正式锁定输出和 Excel 下载](./docs/quick-quotation/screenshots/14-locked-output-and-excel-download.jpg)

使用案例图执行整机特征与组件技术上下文专项验收时，参见
[整机特征与组件上下文测试指南](./docs/quick-quotation/05-whole-machine-feature-component-context-test-guide.md)。

## 使用入口

插件将正式 BOM 主数据维护拆为独立 `标准 PBOM 库` Workbench；`数据维护` 只负责成品画像和物料主数据，避免把正式 PBOM、画像和主数据混在同一权限与交互边界内。

`BOM 审核台` 视图内包含两个 tab：

| Tab | 用途 |
| --- | --- |
| 合同数据 | 查看已识别并保存的合同结构化数据，支持搜索、分页、合同头和成品行查看 |
| BOM 匹配 | 选择已识别合同和知识库，执行合同成品到参考 BOM 的匹配 |

`数据维护` 视图内包含两个 tab：

| Tab | 用途 |
| --- | --- |
| 成品画像 | 查看标准 PBOM root 派生的 `BomProductProfile` 和人工维护的基础画像文本，核对画像状态、摘要、基础属性、协议特征和组件事实 |
| 物料主数据 | 维护受控物料主数据、标准物料和物料归并关系 |

`标准 PBOM 库` 是独立 Remote View，统一提供 Excel 预览与确认导入、版本列表、完整树查看、AI 理解、知识库索引和物理删除。原 `数据维护 / BOM 维护` tab 已移除，既有 `BomMaterialItem` 数据无需迁移。

`合同资料库` 是独立 remote component view，用于上传登记资料包、管理文件清单、结构化要求、证据、索引状态和合同对照。这样后续可以把资料上传/审核/索引权限授予管理人员，把合同处理和资料库检索/比对权限授予普通业务用户。

## Agent middleware 划分

插件按权限边界拆成多个 middleware provider，而不是在一个 middleware 中混合全部工具：

| Middleware | 面向角色 | 工具范围 |
| --- | --- | --- |
| `BomDocumentIntakeMiddleware` | 合同处理/BOM 匹配用户 | 合同头保存、合同行保存、合同完成、BOM 匹配和匹配复核 |
| `BomPbomLibraryMiddleware` | 标准 PBOM 管理人员，以及需要复用标准 PBOM 的报价 Agent | 挂载独立标准 PBOM 库；分阶段维护导入 PBOM 产品画像并完成知识库索引。导入、版本树、AI 理解入口与删除仍由对应 Workbench Actions 完成 |
| `BomProductProfileAdminMiddleware` | BOM/画像管理人员 | 保存不绑定导入 PBOM root 的人工基础画像 |
| `BomProductProfileUseMiddleware` | 普通业务用户或合同处理 Agent | 读取 active/confirmed 产品画像作为合同、技术协议和差异识别上下文 |
| `BomReferenceLibraryAdminMiddleware` | 资料库管理人员 | 创建资料包、保存来源文件、保存结构化要求、完成/启用资料包、重建资料库知识库索引、记录入库失败 |
| `BomReferenceLibraryUseMiddleware` | 普通业务用户或合同处理 Agent | 检索 active/confirmed 资料库要求、将合同行与资料包要求比对 |

这样平台可以按 middleware provider 或 feature 做权限控制：PBOM 管理人员启用 `BomPbomLibraryMiddleware`，画像管理人员启用 `BomProductProfileAdminMiddleware`，资料库管理人员启用 `BomReferenceLibraryAdminMiddleware`；合同处理或快速报价 Agent 在需要更新、索引标准 PBOM 时也必须启用 `BomPbomLibraryMiddleware`，只读使用画像时则启用 `BomProductProfileUseMiddleware`。

## 统一成品画像（BomProductProfile）

`BomProductProfile` 是长期、可复用、可索引的产品画像层，用于支撑后续合同成品行识别、BOM 匹配、BOM 差异解释和知识库召回。它不是合同技术协议要求，也不替代 SAP BOM 原始结构；原始 BOM 行仍保存在 `BomMaterialItem` 树中。第一阶段也支持 `profileSource=manual` 的人工基础画像：把一段人工维护的产品基础属性画像 string 保存为 `manualProfileText`，供 Assistant 在解析合同和技术协议时读取为上下文。

核心边界：

- `BomMaterialItem`：保存 Excel 原始导入的 BOM 树和行字段，是原始来源数据。
- `BomProductProfile`：保存统一成品画像，是合同/BOM 匹配使用的权威画像层；人工画像可不绑定 `rootId`。
- `BomMaterialItem.aiProfile`：只保留 AI 理解任务状态，如 `requested / dispatched / completed / failed`、消息 ID、模型信息和错误信息。
- `BomReferenceRequirement`：保存合同资料库中的长期技术协议要求，不能用来保存 BOM 结构、候选 SAP 物料或组件层级画像。
- Knowledgebase `bom-product-profile` chunk：由 BOM 树和 `BomProductProfile` 物化生成，是可重建检索索引，不是权威业务表。

`BomProductProfile` 的主要字段：

| 字段 | 用途 |
| --- | --- |
| `rootId` | 关联已导入 PBOM root；人工画像可为空。 |
| `profileKey / title` | 人工或业务画像键和标题，用于 Assistant 按产品线索读取上下文。 |
| `itemNumber / version / productCode` | 根物料编码、版本和产品代码，用于匹配和知识库 metadata。 |
| `profileSource` | 画像来源，常见值为 `imported_bom` 或 `manual`。 |
| `fields` | 根级匹配摘要，如型号、机座号、功率、极数、电压、频率、防护、安装、接线盒位置。 |
| `manualProfileText` | 第一阶段人工维护的基础属性画像 string，Assistant 读取后作为合同/技术协议识别和差异比对上下文。 |
| `protocolFeatures` | 简洁配置特征，如 SKF、RAL7035、防雨罩、不锈钢格兰、顶右接线盒。 |
| `basicAttributes` | 基础技术属性画像，保存 `key / label / value / normalizedValue / unit / evidenceText / confidence`。 |
| `componentRows` | BOM 组件层级表格画像，保存层级路径、父节点、组件系统、装配节点、物料角色、候选 SAP 物料和行证据。 |
| `componentFacts` | 可比对组件事实，如 `bearingBrand=SKF`、`paintColor=RAL7035`、`terminalBoxPosition=顶右`。 |
| `componentHierarchy` | 可选的组件层级关系画像，适合保存树状或图状结构摘要。 |
| `summary / evidence / confidence` | 画像摘要、证据片段和整体置信度。 |
| `status / profileVersion / profiledAt / indexedAt` | 审核状态、画像版本、生成时间和索引时间。 |

Agent 写入导入 PBOM 的画像采用分阶段协议，不再一次提交巨大的 `productProfile` 对象：先用 `bom_update_imported_bom_profile` 写概要，再分别通过 field、basic attribute、component row、component fact 工具一次写入一个小对象，最后调用 `bom_finalize_imported_bom_profile`。同一 `rootId` 的调用必须串行；每个标准 PBOM 工具输入都必须提供 `changeSummary`，用于向用户展示本次变更。要让属性或组件事实参与后续匹配，仍必须把它写入结构化字段，不能只依赖自然语言摘要。

人工基础画像的第一阶段规则：

- 保存人工画像文本时调用 `bom_upsert_manual_product_profile`，固定写入 `profileSource=manual` 和 `manualProfileText`。
- `manualProfileText` 是产品基础属性画像上下文，不在这一步处理 BOM 结构、组件层级、候选 SAP 物料或组件事实。
- Assistant 处理合同产品行、技术协议和技术差异前，可调用 `bom_get_product_profile_context`，按 `profileKey / productCode / itemNumber / query` 读取 active/confirmed 画像。
- 读取到的 `contextText` 用于帮助识别字段、归一化术语和发现疑似差异；最终保存的合同产品信息、技术属性和技术差异仍必须引用合同、技术协议、图纸或知识库检索到的原文证据。
- 后续阶段如果需要结构化能力，可在人工文本基础上追加 `fields/basicAttributes/componentFacts` 的审核流程，但不影响第一阶段 string 存储和上下文读取。

提取要求：

- 只根据导入 PBOM root、名称、中文描述、BOM 备注、BOM 描述和关键子件证据判断，不覆盖 Excel 原始字段。
- `fields` 用于根级匹配摘要，字段少而准；证据不足时留空。
- `basicAttributes` 保存成品基础属性；`componentRows` 和 `componentFacts` 保存 BOM 结构和组件事实。
- 轴承、涂装、风扇、格兰、防雨罩、注油嘴、润滑脂、接线盒方向等影响匹配的内容优先写入 `componentFacts`。
- 每个关键属性或组件事实尽量带 `evidenceText` 和 `confidence`。
- 不确定的内容可以低置信度保存，或留空等待人工复核；不要把整段 BOM 摘要当作结构化画像。
- BOM 组件层级、候选 SAP 物料和 SAP BOM 事实属于 `BomProductProfile`，不是 `BomReferenceRequirement`。

### 数据流图

```mermaid
flowchart LR
  User["用户上传 BOM Excel"] --> Preview["预览导入"]
  Preview --> Import["确认导入"]
  Import --> BomTree["BomMaterialItem 树\n原始 BOM 行字段"]
  BomTree --> Understand["AI理解BOM"]
  Understand --> Prompt["发送 root + keyChildren 给 Agent"]
  Prompt --> Tool["标准 PBOM 分阶段画像工具\n概要 → 单项属性/映射/事实 → 完成"]
  Tool --> TaskState["BomMaterialItem.aiProfile\n任务状态"]
  Tool --> ProductProfile["BomProductProfile\n权威成品画像"]
  ProductProfile --> Matcher["合同/BOM 匹配服务"]
  BomTree --> Matcher
  Contract["合同成品行\ntechnicalAttributes / technicalDifferences"] --> Matcher
  ProductProfile --> Index["索引BOM知识库"]
  BomTree --> Index
  Index --> KB["Knowledgebase chunk\ndocumentType=bom-product-profile"]
  KB --> Recall["知识库召回"]
  Recall --> Matcher
  Matcher --> Result["BomContractProductMatch\n候选、差异、trace、复核结论"]
```

### 技术架构图

```mermaid
flowchart TB
  subgraph Workbench["Workbench remote components"]
    BomReview["BOM 审核台\n合同数据 / BOM匹配"]
    PbomLibrary["标准 PBOM 库\n导入 / 版本树 / AI理解 / 索引"]
    BomProfile["数据维护\n成品画像 / 物料主数据"]
    RefLibrary["合同资料库\n资料包 / 文件清单 / 结构化要求 / 证据"]
  end

  subgraph Middleware["Agent middleware"]
    IntakeMW["BomDocumentIntakeMiddleware\n合同解析 / BOM匹配"]
    PbomMW["BomPbomLibraryMiddleware\n标准 PBOM Workbench / 分阶段画像 / 索引"]
    ProfileAdminMW["BomProductProfileAdminMiddleware\n人工画像维护"]
    ProfileUseMW["BomProductProfileUseMiddleware\n画像上下文读取"]
    AdminMW["BomReferenceLibraryAdminMiddleware\n资料包入库 / 要求审核 / 索引"]
    UseMW["BomReferenceLibraryUseMiddleware\n要求检索 / 合同对照"]
  end

  subgraph Services["Plugin services"]
    MaterialSvc["BomMaterialItemService\nBOM树 / 产品画像任务 / 删除联动"]
    MatcherSvc["BomContractProductMatcherService\n多路召回 / 评分 / 差异"]
    ReferenceSvc["BomReferenceLibraryService\n资料包 / 要求 / 证据 / 对照"]
  end

  subgraph BusinessTables["TypeORM 业务表"]
    MaterialItem["plugin_bom_material_item\n原始BOM树"]
    ProductProfile["plugin_bom_product_profile\n统一成品画像"]
    ContractTables["plugin_bom_contract_document\n产品行 / 技术属性 / 技术差异"]
    MatchTable["plugin_bom_contract_product_match\n匹配结果"]
    ReferenceTables["BomReferencePackage\nSourceDocument / Requirement / Evidence"]
  end

  subgraph Platform["Platform runtime"]
    KB["platform.knowledgebase\nsearch / writeChunk / deleteChunks"]
    KBDocs["platform.knowledgebase.documents\nupload / importArchive / processing"]
    Assistant["Assistant ChatKit\nAgent 调用 middleware tools"]
  end

  BomReview --> IntakeMW
  PbomLibrary --> PbomMW
  PbomMW --> MaterialSvc
  BomProfile --> ProfileAdminMW
  BomProfile --> ProfileUseMW
  RefLibrary --> AdminMW
  RefLibrary --> UseMW
  Assistant --> IntakeMW
  Assistant --> ProfileAdminMW
  Assistant --> ProfileUseMW
  Assistant --> AdminMW
  Assistant --> UseMW
  IntakeMW --> MaterialSvc
  IntakeMW --> MatcherSvc
  ProfileAdminMW --> MaterialSvc
  ProfileUseMW --> MaterialSvc
  AdminMW --> ReferenceSvc
  UseMW --> ReferenceSvc
  MaterialSvc --> MaterialItem
  MaterialSvc --> ProductProfile
  MatcherSvc --> MaterialItem
  MatcherSvc --> ProductProfile
  MatcherSvc --> ContractTables
  MatcherSvc --> MatchTable
  MatcherSvc --> KB
  ReferenceSvc --> ReferenceTables
  ReferenceSvc --> KBDocs
  ReferenceSvc --> KB
```

### 操作步骤图

```mermaid
flowchart TD
  Start["开始"] --> Upload["标准 PBOM 库：上传 Excel"]
  Upload --> Preview["预览导入"]
  Preview --> Valid{"预览是否通过"}
  Valid -->|否| FixExcel["修正 Excel 或导入配置"]
  FixExcel --> Upload
  Valid -->|是| Commit["确认替换导入"]
  Commit --> TreeReady["生成 BomMaterialItem 树"]
  TreeReady --> NeedProfile{"是否需要长期匹配复用"}
  NeedProfile -->|否| LocalMatch["可直接用原始 BOM 树参与基础匹配"]
  NeedProfile -->|是| AiUnderstand["点击 AI理解BOM"]
  AiUnderstand --> AgentProfile["Agent 抽取 productProfile"]
  AgentProfile --> SaveProfile["分阶段写入 BomProductProfile\n概要 → 属性/映射/事实 → finalize"]
  SaveProfile --> ReviewProfile["人工查看画像状态和关键证据"]
  ReviewProfile --> IndexKb{"是否需要知识库召回"}
  IndexKb -->|是| Reindex["索引BOM知识库\n写入 bom-product-profile chunk"]
  IndexKb -->|否| ContractMatch["进入合同成品匹配"]
  Reindex --> ContractMatch
  LocalMatch --> ContractMatch
  ContractMatch --> SelectContract["选择合同和召回方式"]
  SelectContract --> RunMatch["执行匹配"]
  RunMatch --> ReviewMatch["查看候选、差异、trace"]
  ReviewMatch --> Decision{"匹配结论"}
  Decision -->|采纳| Accept["采纳匹配"]
  Decision -->|驳回| Reject["驳回并补充原因"]
  Decision -->|需复核| AiReview["发送 Agent 复核"]
  AiReview --> ReviewMatch
  Accept --> End["结束"]
  Reject --> End
```

## Assistant 工具完成事件刷新

`BOM 审核台`、`标准 PBOM 库`、`数据维护` 和 `合同资料库` 都是 `remote_component + iframe` 视图，但监听的工具事件按业务入口分开声明。标准 PBOM 的画像维护和索引工具由 `BomPbomLibraryMiddleware` 提供，并由标准 PBOM 库视图订阅；合同处理视图可以同时订阅这些事件，以便快速报价流程复用同一套 PBOM 能力。

`BOM 审核台` 订阅合同处理工具，并在需要快速报价复用标准 PBOM 时同时订阅 PBOM 工具：

```ts
hostEvents: {
  subscriptions: [
    {
      key: 'bom-document-intake-tool-completed',
      event: 'assistant.tool.completed',
      filter: {
        sources: ['chatkit'],
        toolNames: [
          ...BOM_CONTRACT_PROCESSING_TOOL_NAMES,
          ...BOM_PBOM_LIBRARY_TOOL_NAMES
        ]
      },
      action: {
        type: 'forward',
        debounceMs: 1000
      }
    }
  ]
}
```

`标准 PBOM 库` 独立声明 host event subscription，只监听 `BomPbomLibraryMiddleware` 暴露的标准 PBOM 工具；关键行为如下：

```ts
hostEvents: {
  subscriptions: [
    {
      key: 'bom-pbom-library-tool-completed',
      event: 'assistant.tool.completed',
      filter: {
        sources: ['chatkit'],
        toolNames: [
          'bom_update_imported_bom_profile',
          'bom_upsert_imported_bom_profile_field',
          'bom_upsert_imported_bom_profile_basic_attribute',
          'bom_upsert_imported_bom_profile_component_row',
          'bom_upsert_imported_bom_profile_component_fact',
          'bom_finalize_imported_bom_profile',
          'bom_index_imported_boms_to_knowledgebase'
        ]
      },
      action: {
        type: 'forward',
        debounceMs: 1000
      }
    }
  ]
}
```

`合同资料库` 独立订阅资料库管理和资料库使用工具：

```ts
hostEvents: {
  subscriptions: [
    {
      key: 'bom-reference-library-tool-completed',
      event: 'assistant.tool.completed',
      filter: {
        sources: ['chatkit'],
        toolNames: [
          'bom_create_reference_package',
          'bom_upsert_reference_source_document',
          'bom_upsert_reference_requirement',
          'bom_finalize_reference_package',
          'bom_reindex_reference_package_to_knowledgebase',
          'bom_search_reference_requirements',
          'bom_compare_contract_line_with_reference_package',
          'bom_report_reference_package_failure'
        ]
      },
      action: {
        type: 'forward',
        debounceMs: 1000
      }
    }
  ]
}
```

这里的 `forward` 表示宿主只把脱敏后的 `hostEvent` 转发给 iframe，不在 data-xpert Workbench extension 代码中写 BOM view key 或 BOM tool name。各 view page 收到事件后自行决定如何切 tab、更新 query 和刷新局部数据。

当前事件处理逻辑：

| Tool event | View behavior |
| --- | --- |
| `bom_upsert_parsed_contract` / `bom_upsert_contract_product_line` / `bom_finalize_parsed_contract` | 切到 `合同数据` tab；如果 output 有 `contractId` 则选中该合同；刷新合同列表/明细，并刷新匹配 tab 可用的合同和匹配数据。 |
| `bom_match_contract_products` | 切到 `BOM 匹配` tab；从 output 写入 `runId/contractNo`；只刷新匹配数据。 |
| `bom_index_imported_boms_to_knowledgebase` | 标准 PBOM 库保持当前 tab 并刷新；合同处理视图刷新匹配数据，使知识库召回状态和候选数据可见。 |
| `bom_upsert_manual_product_profile` | 在独立 `数据维护` view 中切到 `成品画像` tab，并刷新人工画像列表。 |
| `bom_update_imported_bom_profile` / `bom_upsert_imported_bom_profile_*` / `bom_finalize_imported_bom_profile` | 在独立 `标准 PBOM 库` view 中刷新当前 root 的产品画像与快速报价静态配置状态。 |
| `bom_report_contract_reparse_failure` | 切到 `合同数据` tab；刷新合同数据，展示重新解析失败状态。 |
| `bom_create_reference_package` / `bom_upsert_reference_source_document` / `bom_upsert_reference_requirement` / `bom_finalize_reference_package` / `bom_reindex_reference_package_to_knowledgebase` / `bom_search_reference_requirements` / `bom_compare_contract_line_with_reference_package` / `bom_report_reference_package_failure` | 在独立 `合同资料库` view 中刷新资料包、文件清单、要求、证据、索引和合同对照数据。 |

宿主转发的 `hostEvent` 不包含 token、API URL、assistantId、hostId、tenantId、organizationId 或宿主内部的 assistant routing 字段。插件页面只依赖事件类型、`toolName` 和 `data.output`；工具结果不再返回 `_meta` 来触发对话内可视化。

## 典型流程

### 1. BOM 通知单审核流程

该流程当前暂停，保存解析后工单的 Agent tool 暂时隐藏。

### 2. BOM Excel 导入流程

1. 用户进入独立 `标准 PBOM 库` view。
2. 上传 `.xlsx` 或 `.xls` BOM 清单。
3. 点击预览导入，查看根物料、树结构、错误和提示。
4. 确认无误后点击确认替换导入。
5. 插件将 Excel 保存为树形 `plugin_bom_material_item` 数据。
6. 对需要长期匹配复用的 PBOM root，可点击 `AI 理解 PBOM`，让 Agent 依次写入画像概要、单项基础属性、结构角色映射和组件事实，再 finalize。每次调用携带 `changeSummary`。
7. 用户可在 `数据维护 / 成品画像` 查看派生画像，但 PBOM 树、导入、AI 理解、索引和删除只能在 `标准 PBOM 库` 操作。`BomProductProfile` 是权威产品画像层，其中 `fields` 是匹配摘要，`basicAttributes` 是基础属性画像，`componentRows/componentFacts` 是 BOM 组件画像。

### 3. 合同成品匹配流程

1. Agent 识别销售合同、技术协议、图纸等合同包文档，抽取合同头信息、每一行成品产品和技术属性。
2. Agent/LLM 全面理解适用的技术协议和图纸内容，对每行合同备注与协议/图纸条款进行比较，输出结构化 `technicalDifferences`。
3. Agent 先调用 `bom_upsert_parsed_contract` 保存合同头，再逐行调用 `bom_upsert_contract_product_line` 保存单个成品行、技术属性和技术差异，最后调用 `bom_finalize_parsed_contract` 完成合同解析。
4. 插件只做轻量规范化、适用行展开、审核状态保留和落库，不用程序规则替代 LLM 做协议理解。
5. 用户进入 `合同数据` tab，查询并核对合同头、来源文档、成品行、技术属性和技术差异。
6. 用户可要求 Agent 重新分析后再次保存，或对差异执行确认、忽略、标记需修正。
7. 用户进入 `BOM 匹配` tab，选择合同编号、召回方式、知识库和候选数。工作台不再暴露“知识库模式”选择，默认使用知识库自身保存的检索设置。
8. 如使用知识库召回，先点击 `索引BOM知识库`，把已导入 BOM 写入所选知识库；当前每棵 BOM 树只写入一个 root chunk。
9. 点击 `执行匹配`，生成每个合同行的推荐参考 BOM、相似度、置信度和差异说明。
10. 用户可在候选详情的 `召回过程` tab 查看 query、filter、知识库命中文档、映射结果和多路合并过程，再对匹配结果进行采纳或驳回。

### 4. 合同资料库复用流程

1. 管理人员先在独立 `合同资料库` view 选择或创建长期 Knowledgebase，再上传一个资料包文件，通常是 zip，也可以是单个 PDF、Word、Excel、图片或图纸文件。RAR/7z 通过可选 extractor adapter 扩展；未配置时上传会返回明确 unsupported 状态。
2. 上传动作先调用平台 `platform.knowledgebase.documents`：zip 走 `importArchive` 递归展开并为包内文件创建 `KnowledgeDocument`，zip 内再次出现 zip 会继续展开处理；单文件走 `uploadFile + createDocuments`，然后启动 KB 标准解析、分块、embedding 和可选 GraphRAG 入队。
3. 插件随后登记 `BomReferencePackage` 和 `BomReferenceSourceDocument` 映射，保存 `knowledgebaseId`、`knowledgeDocumentId`、文件角色、archive entry path、hash、mime、大小和解析状态。角色包括 `contract`、`purchase_order`、`production_order`、`technical_spec`、`datasheet`、`drawing`、`inspection`、`certificate` 和 `other`。
4. Agent 从 Knowledgebase 原文 chunk 检索证据后，逐条调用 `bom_upsert_reference_requirement` 保存技术协议、项目规范、数据表、图纸、检查表、证书、包装/检验/交付等结构化要求。每条要求必须带来源文件、页码或 chunk、原文证据和置信度。
5. 管理人员在独立 `合同资料库` view 审核要求，确认后调用 `bom_finalize_reference_package` 将资料包设为 `active`。
6. 调用 `bom_reindex_reference_package_to_knowledgebase` 将 `confirmed/active` 要求按稳定 `writeKeyPrefix` 写入知识库；该索引可重建，不替代业务表。
7. 后续合同处理时，Agent 使用 `bom_search_reference_requirements` 召回适用要求，再用 `bom_compare_contract_line_with_reference_package` 保存每个合同行与资料包要求的满足、冲突、缺失或需确认结论。

注意：原始文件、解析 chunk、embedding 和 GraphRAG 结果以 Knowledgebase 为长期主存储；插件业务表只保存资料包业务结构、审核状态、证据映射和比对结果。File Understanding 仍可用于会话内即时理解或按页视觉补充，但不作为合同资料库长期文件主存储。

技术协议处理策略：

- 默认采用“结构化要求为主，知识库检索兜底”。长期复用的技术协议、项目规范、图纸、数据表先抽取为可审核的 `BomReferenceRequirement`，后续合同处理先用这些结构化要求做稳定、快速、可审计的比对。
- Knowledgebase 保存完整原文和解析结果，负责运行时补证据、补漏、图纸/表格/截图/扫描页细节追溯，以及新资料尚未完全结构化时的临时召回。
- 入库阶段不要追求一次性抽干净所有文档。Agent 应优先抽取高价值、稳定、可复用、可比对的要求，默认保存为 `pending`；只有管理员审核后的 `confirmed` 或 `active` 要求参与默认比对和索引。
- 结构化要求分三层：核心强约束，如电压、频率、防爆、防护、绝缘、安装、冷却、材质、标准、证书、试验、交付；条件/适用范围要求，如客户、项目、型号、功率范围、机座号、图纸号、区域或产品系列；弱结构/说明性要求，如长段描述、例外说明、图纸备注、特殊包装说明。
- 合同处理阶段若结构化要求覆盖不足、比对低置信度、合同出现新型号/新图纸号/新技术关键词，或用户追问原文依据、表格、图纸和页图细节，Agent 应回到 Knowledgebase 检索原文和 requirement chunk。若发现重要长期要求，只能保存为带证据的 `pending` requirement，进入管理员审核闭环，不能直接当作已确认规则使用。

资料库删除行为：

- 删除 `BomReferenceSourceDocument` 时，插件会先调用 `platform.knowledgebase.documents.deleteDocuments` 删除对应 `KnowledgeDocument`，由平台知识库负责清理该文档的解析 chunk、embedding 和 GraphRAG 文档关系；随后删除该来源文件关联的结构化要求、证据、适用范围和合同对照记录。
- 删除 `BomReferencePackage` 时，会批量删除包内所有来源文件对应的 `KnowledgeDocument`，并调用 `platform.knowledgebase.deleteChunks({ writeKeyPrefix })` 清理该资料包已物化回知识库的结构化 requirement chunks，最后删除插件业务表中的资料包、文件清单、要求、证据、适用范围和对照结果。
- 删除单条结构化要求时，只清理该要求的业务子记录和稳定 `writeKey` 对应的 requirement chunk，不会删除原始来源文件。
- 删除已导入 BOM root 时，会删除对应 `plugin_bom_material_item` 树、同步清理 `BomProductProfile`，并按 `bom-product-profile:v2:{rootId}:` 清理已经写入知识库的 BOM profile chunks。

## Agent 工具

### 暂时隐藏：`bom_save_parsed_work_order`

保存 Agent 已解析的 BOM 工单和变更明细。该 tool 当前没有暴露给 Agent，下面仅保留历史输入说明，便于后续恢复。

常用输入：

- `workOrder.workOrderNo`：工作号，必填。
- `workOrder.motorModel`：电机型号。
- `workOrder.documentText`：原始文档文本。
- `workOrder.sourceHighlights`：原文高亮证据。
- `changes[]`：BOM 变更明细。
- `replaceExistingDetails`：是否替换同工单未提交明细。

### 产品画像工具

产品画像工具由独立 middleware 暴露，便于后续按管理/使用权限控制。

| Tool | Middleware | 用途 |
| --- | --- | --- |
| `bom_upsert_manual_product_profile` | `BomProductProfileAdminMiddleware` | 保存或更新 `profileSource=manual` 的人工基础画像文本。 |
| `bom_update_imported_bom_profile` | `BomPbomLibraryMiddleware` | 初始化或更新导入 PBOM 画像概要；不接收属性和组件数组。 |
| `bom_upsert_imported_bom_profile_field` | `BomPbomLibraryMiddleware` | 一次写入一个兼容的根级匹配字段。 |
| `bom_upsert_imported_bom_profile_basic_attribute` | `BomPbomLibraryMiddleware` | 一次写入或更新一个企业基础属性。 |
| `bom_upsert_imported_bom_profile_component_row` | `BomPbomLibraryMiddleware` | 一次把一个 PBOM 行映射到一个超级 BOM `roleKey`。 |
| `bom_upsert_imported_bom_profile_component_fact` | `BomPbomLibraryMiddleware` | 一次写入一个有证据的可比组件事实。 |
| `bom_finalize_imported_bom_profile` | `BomPbomLibraryMiddleware` | 在分阶段内容写完后完成画像任务。 |
| `bom_index_imported_boms_to_knowledgebase` | `BomPbomLibraryMiddleware` | 将标准 PBOM 画像物化到选定知识库。 |
| `bom_get_product_profile_context` | `BomProductProfileUseMiddleware` | 读取 active/confirmed 画像作为合同、技术协议和差异识别上下文。 |

上述 `BomPbomLibraryMiddleware` 工具均要求输入 `changeSummary`；同一 `rootId` 的分阶段写入应串行执行，避免并发更新覆盖。

### `bom_upsert_parsed_contract`

创建或重置 Agent 已识别的合同头。调用后合同进入 `parsing` 状态，等待逐行保存成品行。

常用输入：

- `contract.contractNo`：合同编号，必填。
- `contract.seller` / `contract.buyer`：出卖人、买受人。
- `contract.projectName` / `contract.endCustomer`：项目和最终用户。
- `contract.documentText`：合同原文文本。
- `contract.sourceDocuments[]`：合同包来源文档，可记录合同正文、技术协议、图纸等文档的 `role / name / hash / pages / textDigest`。
- `replaceContractId`：重新解析时传入已有合同 ID，用于覆盖旧合同。

### `bom_upsert_contract_product_line`

为已保存的合同创建或更新一个成品行。Agent 应每次调用只传一个 `product`。

常用输入：

- `contractId`：`bom_upsert_parsed_contract` 返回的合同 ID，推荐必传。
- `contractNo`：找不到 `contractId` 时的备用合同编号。
- `product`：单个成品行，`lineNo`、`technicalAttributes[]`、`technicalDifferences[]` 必填。

成品行字段包括：

- `model`：型号。
- `frameSize`：机座号。
- `capacityKw` / `power`：功率。
- `poles`：极数。
- `voltage` / `frequency`：电压、频率。
- `insulationClass` / `explosionProofGrade`：绝缘等级、防爆等级。
- `coolingMethod` / `environment` / `protectionGrade`：冷却方式、环境条件、防护等级。
- `mountingMode` / `rotationDirection`：安装方式、旋转方向。
- `terminalBoxInletMode` / `terminalBoxPosition`：接线盒进线方式、位置及方向。
- `remark` / `technicalAgreement` / `protocolFeatures`：备注、技术协议和协议特征。
- `technicalAttributes[]`：必填。结构化技术属性，字段包括 `key / label / value / normalizedValue / category / sourceRole / sourceDocumentName / page / evidenceText / confidence / appliesToLineNos`；分析后确无技术属性时传 `[]`。
- `technicalDifferences[]`：必填。该成品行下的 Agent/LLM 技术差异判断；分析后无差异时传 `[]`。

分批保存规则：

- 每次工具调用只创建/更新一个 `product`，调用前必须完成该行技术属性抽取和技术差异判断。
- 重复调用同一个 `lineNo` 会覆盖/补充该行；其他行会保留。
- 普通字段未提供时保留旧值；`technicalAttributes[]` 和 `technicalDifferences[]` 必须显式提供，传空数组表示清空/确认无对应技术数据。

### `bom_finalize_parsed_contract`

所有成品行保存完成后调用。保存后，合同会出现在 `合同数据` 和 `BOM 匹配` tab 的合同选择中。

常用输入：

- `contractId`：待完成的合同 ID，推荐必传。
- `contractNo`：找不到 `contractId` 时的备用合同编号。
- `reparseJobId`：重新解析任务 ID，传入后会标记任务成功。
- `parseConfidence` / `modelName` / `modelRationale`：可选解析元数据。

保存后插件会自动生成：

- `plugin_bom_contract_product_attribute`：按合同行保存规范化技术属性。
- `plugin_bom_contract_technical_difference`：保存 Agent/LLM 输出的备注与技术协议/图纸差异，状态默认为 `pending`。

差异类型包括：

- `value_conflict`：同一属性在备注和技术协议/图纸中取值冲突，例如备注为 `SKF轴承`，技术协议为 `NSK轴承`。
- `missing_in_remark`：技术协议/图纸有条款，但备注未体现。
- `missing_in_agreement`：备注有要求，但技术协议/图纸未找到对应条款。
- `scope_ambiguous`：适用合同行范围不清。
- `source_uncertain`：识别来源或置信度不足，需要人工核查。

### `bom_match_contract_products`

将合同成品行匹配到最相似的已导入 BOM root。

常用输入：

- `contractId`：已保存合同 ID，推荐由界面选择合同后传入。
- `retrievalProvider`：`internal`、`knowledgebase`、`ontology`、`dual` 或 `multi`。
- `knowledgebaseIds`：知识库 ID 列表。
- `ontologyResourceId`：可选。指定 data-xpert `business_ontology` 项目资源；未传时使用插件配置中的 `defaultOntologyResourceId`，仍未配置时按当前组织和统一 BOM 定义发现可用本体资源。
- `retrievalMode`：可选覆盖值，支持 `vector`、`graph` 或 `hybrid`。未传时使用知识库自身保存的检索设置；工作台默认不传该字段。
- `topK`：每个合同行返回的候选 BOM 数量。
- `persist`：是否保存匹配结果供审核台查看。

输出包括：

- 推荐 BOM root、物料编号、版本、名称。
- 相似度和置信度。
- Top 候选 BOM 列表。
- 基础规格差异、协议特征缺失、BOM 子件缺失、冲突项和证据。
- 合同内部待审核技术差异，例如备注与技术协议/图纸冲突。
- 召回过程 trace，包括实际召回源、知识库 query/filter、知识库命中文档、映射方式、多路合并和推荐结论。
- 人工复核建议。

置信度解释：

- `>= 0.85`：自动推荐。
- `0.70 - 0.85`：建议人工复核。
- `< 0.70`：不自动指定参考 BOM。

### `bom_index_imported_boms_to_knowledgebase`

把已导入 BOM root 写入平台知识库，用于知识库召回或双路召回。

常用输入：

- `knowledgebaseId`：目标知识库 ID。
- `rootIds`：指定 BOM root，省略时索引当前范围内导入的 BOM。
- `limit`：最大索引数量。
- `indexVersion`：当前固定为 `2`。
- `chunkMode`：当前仅支持 `root`，即每棵 BOM 树写入一个规范 root chunk。
- `changeSummary`：必填的用户可读变更摘要，例如“索引 3 个标准 PBOM 到报价知识库”。

索引行为：

- `writeKey` 前缀固定为 `bom-product-profile:v2:{rootId}:`。
- 写入前会先调用平台知识库 `deleteChunks({ writeKeyPrefix })` 清理同一 BOM root 的历史 chunk，再写入新的 root chunk。
- 重复执行索引不会累积重复 chunk；结果中的 `deletedChunkCount / chunkCount / createdCount / skippedCount` 可用于核对清理和写入数量。
- root chunk 的 metadata 包含 `documentType=bom-product-profile`、`rootId`、`itemNumber`、`version`、`productCode`、基础规格字段、特征词、组件组和 `itemCount`。
- root chunk 的 text 包含 BOM 根节点信息、基础规格、别名、协议/组件特征摘要、组件事实摘要和 BOM 摘要。

## BOM 删除与知识库清理

用户在 `标准 PBOM 库` view 删除已导入 PBOM root 时，插件会同步清理当前 assistant workspace 可见知识库中的相关 chunk：

1. 通过 `platform.knowledgebase.list({ workspaceId })` 获取知识库列表。
2. 对每个知识库调用 `deleteChunks`，`writeKeyPrefix` 使用 `bom-product-profile:v2:{rootId}:`。
3. 删除结果会返回 `deletedKnowledgebaseChunkCount` 和清理 warning；如果平台 runtime 不支持 `deleteChunks`，BOM 数据仍会删除，但会返回清理 warning。

该清理只删除插件按稳定前缀写入的 Agent-managed chunk，不会删除用户手工上传的其他知识库文档。

## 匹配策略

插件当前采用可解释的混合匹配策略：

1. 规则候选召回：根据型号、机座号、功率、极数、电压、安装方式、接线盒方向等字段召回候选。
2. 结构化评分：对关键电机属性、协议特征覆盖率、BOM 子件命中率、版本和状态进行综合评分。
3. 知识库召回：可通过平台 `platform.knowledgebase` 能力进行 vector / graph / hybrid 检索。
4. 本体召回：`ontology` 模式通过 data-xpert 通用 Agent 本体查询协议读取业务本体资源，只使用其中的 `pbom_root` 候选进行相似匹配。
5. 多路合并：`dual` 模式合并内部召回和知识库召回；`multi` 模式合并内部召回、知识库召回和本体召回，再给出统一候选和差异说明。

## 相似度和置信度计算

合同成品和推荐 BOM 的 `similarity` 不是大模型直接生成的分数，而是插件根据结构化字段、协议特征、BOM 子件和召回来源计算出的可解释分数。推荐结论使用 `confidence`，它是在相似度基础上结合候选差距和差异惩罚校准后的置信度。

### 1. 基础规格字段评分

插件会先从合同成品行和 BOM root/profile 中抽取以下字段，并按权重计算基础规格分：

| 字段 | 权重 | 说明 |
| --- | ---: | --- |
| 型号 `model` | 0.14 | 如 YBX4、YE3、WE5 |
| 机座号 `frameSize` | 0.11 | 如 180M、315L1 |
| 功率 `powerKw` | 0.12 | 数值近似比较 |
| 极数 `poles` | 0.08 | 数值比较 |
| 电压 `voltage` | 0.08 | 支持 380/660 这类多电压交集比较 |
| 频率 `frequency` | 0.05 | 数值比较 |
| 绝缘等级 `insulationClass` | 0.05 | 如 F、H |
| 防爆等级 `explosionProofGrade` | 0.06 | 如 CT4 |
| 冷却方式 `coolingMethod` | 0.06 | 如 IC411 |
| 环境条件 `environment` | 0.06 | 如 WF2、THWF2 |
| 防护等级 `protectionGrade` | 0.05 | 如 IP55 |
| 安装方式 `mountingMode` | 0.08 | 如 B3、B5、B35 |
| 旋转方向 `rotationDirection` | 0.03 | 如 双向 |
| 主接线盒 `terminalBox` | 0.08 | 如 顶右、格兰、接线盒 |

字段分数规则：

- 完全一致：`1.0`
- 一方包含另一方：`0.92`
- BOM 结构化字段缺失，但 BOM 全文包含合同字段：`0.86`
- 数值字段误差 `<= 3%`：`0.9`
- 数值字段误差 `<= 10%`：`0.5`
- 电压字段全部匹配：`1.0`
- 电压字段有交集但不完全一致：`0.72`
- 文本字段不完全匹配时，取 token overlap 分；如果 BOM 全文包含合同字段，最低可到 `0.72`
- 合同有值但 BOM 缺失：`0`

只对“合同中有值”的字段参与加权。基础规格分公式：

```text
structuredScore =
  sum(fieldScore_i * fieldWeight_i) / sum(fieldWeight_i)
```

如果合同没有可识别的基础规格字段，则退化为合同成品文本和 BOM 文本的 token overlap 分。

### 2. 协议特征和 BOM 子件覆盖率

协议特征来自 Agent/LLM 输出的 `protocolFeatures`、`technicalAttributes`，以及合同备注/技术协议/图纸中的明确文本特征，例如：

- `SKF`
- `NSK`
- `RAL7035`
- `不锈钢格兰`
- `防雨罩`
- `铸铝风扇`
- `注油嘴`
- `接地螺栓孔`
- `顶右`、`顶左`、`右下` 等接线盒方向

BOM 子件特征来自合同文本和 BOM 子树中的关键组件词，例如：

- 接线盒
- 轴承
- 风扇
- 格兰
- 防雨罩
- 注油嘴
- 定子
- 转子
- 绕组
- 法兰

覆盖率公式：

```text
protocolScore = matchedProtocolFeatures / requestedProtocolFeatures
componentScore = matchedComponents / requestedComponents
```

如果合同没有提出协议特征或关键组件要求，对应分数按 `1.0` 处理，避免无要求项拉低相似度。

如果某个技术属性存在待审核的 `value_conflict`，该属性不会作为正向协议特征参与匹配。例如备注提到 `SKF轴承`、技术协议提到 `NSK轴承` 且差异仍为 `pending` 时，`SKF` 和 `NSK` 都不会被当作已确认的正向命中特征。

### 3. 统一候选相似度

插件对本地 BOM profile 候选使用统一相似度公式。内部召回的 `retrievalScore = 0`；知识库召回映射回本地 BOM 后，会把知识库原始分作为 `retrievalScore` 低权重纳入同一公式。

```text
similarity =
  structuredScore * 0.72
  + protocolScore * 0.08
  + componentScore * 0.15
  + retrievalScore * 0.05
  + latestBonus
  - penalty
```

其中：

- `retrievalScore` 来自知识库 metadata 的 `relevanceScore / score / similarity`，内部召回为 `0`。
- `latestBonus = 0.02`
- 仅当 BOM root 的 `latest` 或 `status` 表示最新、有效、已发布等正向状态时加分
- `penalty` 来自硬规格冲突、协议/组件缺失、不确定项、组件冲突和待处理技术差异，封顶 `0.14`
- 最终结果会限制在 `0 ~ 1`，并保留 4 位小数

### 4. 知识库召回相似度

当使用 `knowledgebase`、`dual` 或 `multi` 召回时，插件先用平台知识库检索 BOM root chunk，再把命中文档映射回本地已导入 BOM：

- 优先按 `rootId` 映射本地 BOM profile。
- 其次按 `itemNumber + version` 映射。
- 再按 `productCode` 映射。
- 如果无法映射，只生成外部 metadata 候选，`detailAvailable=false`，不会自动推荐。

映射成功后，知识库原始分不会直接成为候选 BOM 分，而是作为上面统一公式中的 `retrievalScore * 0.05`。因此知识库检索测试页看到的 `0.58 / 0.60` 只是召回层分数，最终候选仍会被型号、机座号、容量、电压、协议特征和组件差异重新评分。

`knowledgeScore` 的来源：

- 优先读取知识库 metadata 中的 `relevanceScore`、`score` 或 `similarity`
- 如果是 `1 ~ 100`，会除以 100
- 如果是 `-1 ~ 0`，会换算为 `1 + rawScore`
- 如果没有分数，则按排名回退：第 1 条约 `0.78`，之后每名递减 `0.035`，最低不低于 `0.35`

知识库检索请求固定使用：

- `query`：合同成品基础规格字段拼接文本，包括型号、机座号、容量、极数、电压、频率、绝缘、防爆、冷却、环境、防护、安装、旋向、接线盒进线和接线盒位置。
- `filter`：`{ documentType: 'bom-product-profile' }`。
- `k`：按 `topK` 扩展，默认至少召回 `12` 条。
- `retrieval`：工作台默认不传，交由知识库自身设置决定；Agent tool 可显式传 `vector / graph / hybrid` 覆盖。

平台知识库检索会同时匹配文档 metadata 和 chunk metadata。BOM 索引写入的是 Agent-managed chunk，因此 `documentType=bom-product-profile` 位于 chunk metadata 上。

### 5. 本体召回相似度

当 `retrievalProvider = ontology` 时，插件不使用本地 `plugin_bom_material_item` 树，也不使用知识库，而是由插件内 `OntologyQueryService` 调用 data-xpert 通用本体查询接口：

```text
POST /api/uose/agent-tools/query-entities
POST /api/uose/agent-tools/list-ontology-resources
```

请求内容包括：

- `resourceId`：来自请求入参 `ontologyResourceId`，或插件配置 `defaultOntologyResourceId`；未指定时在当前组织中发现绑定统一 BOM 定义的健康资源。
- `product`：合同成品行完整结构。
- `features`：插件从合同行中抽取的基础规格字段，如 `model / frameSize / powerKw / poles / voltage / mountingMode / terminalBox`。
- `componentGroups`：插件从合同文本中识别的组件组，如 `terminal_box / bearing / fan / gland / rain_cover / oil_nozzle`。
- `topK`：插件会查询扩展数量的 `pbom_root` 与 `product_feature` 实体，再在插件侧评分、重排和截断。

data-xpert 只负责按租户、组织、资源和实体类型查询本体快照。PBOM 领域特征、组件与文本相似度均由 BOM 插件计算：

```text
ontologyCandidateScore =
  featureScore * 0.65
  + componentScore * 0.20
  + textScore * 0.15
```

其中：

- `featureScore`：合同特征与 PBOM root `product_features` 的平均匹配分。完全一致为 `1.0`，包含关系为 `0.78`，数值误差 `<= 3%` 为 `0.9`。
- `componentScore = matchedComponentGroups / requestedComponentGroups`。例如合同要求 `[terminal_box, bearing, fan]`，PBOM root 命中 `[terminal_box, fan]`，则 `componentScore = 2 / 3`。如果合同没有识别出组件组，分母按 `1` 处理，因此该项为 `0`。
- `textScore`：合同成品文本和 PBOM root 文本的包含关系或 token overlap。
- `structureScore`：PBOM root 有组件组时给少量结构信号，当前为 `0.1 * 0.04`。
- `hardConflictPenalty`：电压、极数、防爆等级、防护等级、安装方式等硬字段冲突时每项扣 `0.22`。

data-xpert 返回候选后，插件会把候选转成 `BomReferenceCandidate`，并做二次重排。插件侧 ontology 相似度公式：

```text
ontologySimilarity =
  dataXpertScore * 0.88
  + textOverlapScore(contractProductText, ontologyCandidateText) * 0.12
```

`ontologyCandidateText` 由候选的 `itemNumber / name / chineseDescription / productCode / matchedComponentGroups / evidence.text` 拼接而成。插件还会基于 data-xpert 返回的 `matchedFeatures` 重建基础规格差异、协议特征缺失、组件缺失和 evidence。

### 6. topCandidates 生成

`topCandidates` 是每一行合同成品最终展示的候选列表。它不是任一召回源的原始返回值，而是插件统一处理后的结果：

1. 按 `retrievalProvider` 决定召回源：`internal`、`knowledgebase`、`ontology`、`dual` 或 `multi`。
2. 每个召回源返回 `MatchCandidateDraft`。
3. `mergeRecallCandidates` 按本地 `rootId`、`itemNumber + version`、`productCode` 或候选 key 去重；多路命中时合并 `providers / evidence / retrievalScores`，并按配置小幅加分。
4. 如果请求传了 `scoreThreshold`，过滤低于阈值的候选。
5. 按 `confidence` 倒序排序；置信度相同时再按 `score` 排序。
6. 截断 `topK`，并设置 `rank = index + 1`。
7. 对每个候选计算 `confidence` 和 `decision`。

`topCandidates[*]` 主要包含：

- `rank`
- `rootId`
- `itemNumber`
- `name`
- `version`
- `score`
- `confidence`
- `decision`
- `differences`
- `evidence`
- `provider`
- `providers`
- `retrievalScores`

在纯 `ontology` 模式下，`providers = ['ontology']`。如果 `topCandidates` 为空，说明本体没有召回到有效候选，或候选被 `scoreThreshold` 过滤掉。

### 7. 多路召回合并

`dual` 模式会同时跑内部召回和知识库召回。同一个 BOM root 如果两路都命中，会合并证据，并给一个小幅双路命中奖励：

```text
mergedSimilarity = max(internalSimilarity, knowledgebaseSimilarity) + 0.035
```

`multi` 模式会同时跑内部召回、知识库召回和本体召回：

```text
mergedSimilarity =
  max(internalSimilarity, knowledgebaseSimilarity, ontologySimilarity)
  + providerMergeBonus
```

`providerMergeBonus` 规则：

- 两路命中：`+0.035`
- 三路命中：`+0.055`

最终仍限制在 `0 ~ 1`。

### 8. 置信度校准

界面中的“相似度”就是最佳候选的 `similarity`。是否自动推荐不是只看相似度，而是看校准后的 `confidence`。

置信度公式：

```text
confidence =
  similarity * 0.86
  + min(candidateMargin, 0.2) * 0.7
  + 0.06
  - conflictPenalty
  - technicalConflictPenalty
  - missingPenalty
```

其中：

- `candidateMargin`：第一候选和第二候选的相似度差距；没有第二候选时默认 `0.08`
- `conflictPenalty = min(0.18, 规格冲突数 * 0.04)`
- `technicalConflictPenalty`：合同内部待审核技术差异惩罚，`value_conflict` 每项扣 `0.06`，其他待审核技术差异每项扣 `0.02`，最多扣 `0.18`
- `missingPenalty = min(0.16, 缺失项数量 * 0.025)`
- 缺失项数量包括协议特征缺失、BOM 子件缺失和 BOM 未识别到的字段

规格冲突指合同和 BOM 两边都有值，但字段分数 `< 0.35` 的基础规格项。

### 9. 推荐结论

推荐结论按 `confidence` 判断：

| 置信度 | 结论 | 含义 |
| ---: | --- | --- |
| `>= 0.85` | `auto_recommended` | 自动推荐，可作为参考成品 BOM |
| `0.70 - 0.85` | `needs_review` | 建议采用候选，但需要人工复核 |
| `< 0.70` | `no_recommendation` | 不自动指定参考 BOM |

因此，一个候选的 `similarity` 较高，但如果规格冲突多、协议特征缺失多，或第二候选分数非常接近，`confidence` 会下降，最终可能变成“需复核”或“不推荐”。

### 10. 匹配结果展示

`match_contract_products` action 返回的是任务摘要，只说明匹配任务完成、实际使用的 `retrievalProvider / recallProviders`、生成了多少条 match 记录和 warning 数量；它不直接返回候选明细。

候选明细保存在 `plugin_bom_contract_product_match` 表：

- `candidates`：对应前端展示的 `topCandidates`。
- `similarity`：第一候选的 `score`。
- `confidence`：第一候选经过候选差距和差异惩罚校准后的置信度。
- `decision`：`auto_recommended / needs_review / no_recommendation`。
- `evidence`：字段命中、组件命中和本体召回证据。
- `trace`：召回和合并过程，包括请求/实际召回源、知识库 ID、query、filter、k、scoreThreshold、GraphRAG 状态、每个 provider 的召回数量、知识库命中文档摘要、文档分数、映射方式、候选去重 key、合并加分和最终候选原因。
- `recommendedItemNumber / recommendedVersion / recommendedName`：推荐候选的展示字段。

`BOM 匹配` tab 通过 `viewMode=matches` 调 `getMatchViewData` 重新拉取保存后的 match 记录，并展示推荐 BOM、相似度、置信度、差异摘要和候选 BOM 列表。

注意：当前 `recommendedRootId` 字段只保存 UUID。本体资源返回的 `pbom_root` external key 可能不是 UUID，因此 ontology 候选即使有 `recommendedItemNumber`，`recommendedRootId` 也可能为空；此时候选仍会出现在 `topCandidates`，但推荐 BOM 列的展示逻辑需要优先兼容 `recommendedItemNumber`。

## 插件配置

业务本体查询需要配置 data-xpert API 地址：

```json
{
  "apiBaseUrl": "https://data-xpert.example.com/api",
  "defaultOntologyResourceId": "bom-quotation-qq-2026-0008",
  "timeoutMs": 15000
}
```

说明：

- `apiBaseUrl`：data-xpert API 基础地址。支持填写 `https://host` 或 `https://host/api`。
- `defaultOntologyResourceId`：可选。匹配请求未传 `ontologyResourceId` 时使用；通常可省略，让插件在当前组织中发现统一 BOM 定义下的健康项目资源。
- `timeoutMs`：本体查询请求超时，默认 `15000`。

匹配策略参数集中放在 `matching` 中。配置页将 `matching` 渲染为一个 JSON 文本框，可直接填写 JSON 对象；后端同时兼容保存为对象或 JSON 字符串的形式。未填写的字段会使用内置默认值。

最小示例：

```json
{
  "matching": {
    "defaultTopK": 5,
    "maxTopK": 10,
    "defaultRetrievalProvider": "dual",
    "fieldWeights": {
      "model": 0.14,
      "frameSize": 0.11,
      "powerKw": 0.12
    },
    "confidence": {
      "autoRecommendThreshold": 0.85,
      "reviewThreshold": 0.7
    }
  }
}
```

可配置的 `matching` 分组：

| 分组 | 用途 |
| --- | --- |
| `defaultTopK` / `maxTopK` | 默认候选数量和服务端最大候选数量。请求显式传 `topK` 时优先使用请求值，再按 `maxTopK` 截断。 |
| `defaultRetrievalProvider` | 请求未传召回方式时使用的默认值。 |
| `defaultRetrievalMode` | 保留兼容的历史字段。工作台默认不使用它；知识库检索模式优先使用知识库自身保存的设置，只有 tool 入参显式传 `retrievalMode` 时才覆盖。 |
| `fieldWeights` | BOM 字段 key 到权重的映射。内置默认值只覆盖电机常见字段，配置中可按不同 BOM 类型追加任意字段 key。 |
| `scoring` | 结构化规格、协议特征、BOM 组件、知识库召回和本体召回的融合权重。 |
| `recall` | 召回扩展倍数、最小召回数量、本地 BOM profile 数量、知识库 graph weight 和无分数排名回退参数。 |
| `fieldScoring` | 字段包含关系、数值误差、电压部分命中、字段命中阈值和规格冲突阈值。 |
| `merge` | 双路或三路召回命中同一候选时的合并奖励。 |
| `confidence` | 自动推荐、人工复核阈值，以及冲突、待审核技术差异、缺失项惩罚。 |
| `protocolKeywords` / `componentKeywords` | 协议特征关键词和组件关键词词典。 |

配置优先级：plugin config 优先，环境变量兜底。兼容的环境变量包括：

- `DATA_XPERT_API_BASE_URL`
- `DATA_XPERT_API_URL`
- `DATAXPERT_API_BASE_URL`
- `DATA_XPERT_ONTOLOGY_RESOURCE_ID`
- `DATA_XPERT_DEFAULT_ONTOLOGY_RESOURCE_ID`
- `DATA_XPERT_API_TIMEOUT_MS`

后台任务（例如钉钉机器人、队列或定时任务）没有浏览器请求中的用户 OIDC Token。此类执行路径还需要在
Xpert API 服务中配置：

- `DATA_XPERT_SERVICE_TOKEN`：访问 Data Xpert 的后台服务凭证。交互式调用仍优先使用当前用户的 OIDC
  Token；只有当前请求没有用户 Token 时才使用该凭证。值可以带或不带 `Bearer ` 前缀。

Data Xpert API 需要开启对应的 Xpert 平台凭证兼容验证：

- `XPERT_PLATFORM_TOKEN_AUTH_ENABLED=true`

`DATA_XPERT_SERVICE_TOKEN` 必须仅保存在服务端环境变量或密钥管理系统中，不得写入插件配置表、前端
Remote View 或日志。建议使用专用服务账号并仅授予目标租户/组织所需的最小权限。

## 数据表

| 表 | 用途 |
| --- | --- |
| `plugin_bom_work_order` | BOM 工单头信息 |
| `plugin_bom_change_detail` | BOM 工单变更明细 |
| `plugin_bom_material_item` | 已导入 BOM Excel 的树形物料清单 |
| `plugin_bom_product_profile` | 导入 PBOM root 的统一成品画像 |
| `plugin_bom_contract_document` | 已识别合同头信息和合同成品行 |
| `plugin_bom_contract_product_attribute` | 合同成品技术属性，来自备注、技术协议和图纸 |
| `plugin_bom_contract_technical_difference` | 合同备注与技术协议/图纸的技术差异及人工审核状态 |
| `plugin_bom_contract_product_match` | 合同成品与参考 BOM 的匹配结果 |
| `plugin_bom_contract_reparse_job` | 合同重新解析任务状态 |
| `plugin_bom_reference_package` | 可复用合同/项目资料包 |
| `plugin_bom_reference_source_document` | 资料包内来源文件清单 |
| `plugin_bom_reference_requirement` | 资料包结构化要求 |
| `plugin_bom_reference_evidence` | 结构化要求的来源证据 |
| `plugin_bom_reference_applicability` | 结构化要求适用范围 |
| `plugin_bom_contract_reference_comparison` | 合同成品行与资料包要求的比对结果 |
| `plugin_bom_document_intake_config` | 插件匹配和解析配置 |

合同数据保存逻辑会按 `tenantId + organizationId + assistantId + contractNo` 查找已有记录；存在则更新，不存在则创建。

## 知识库选择逻辑

`BOM 匹配` tab 中的知识库下拉框来自当前 xpert assistant 所属 workspace 的知识库列表，而不是手动输入，也不是只读取 Agent 连接态。插件通过 SDK 的 `platform.knowledgebase.list({ workspaceId })` 能力获取列表，宿主侧由平台 runtime 负责实现实际查询。

工作台不会额外选择知识库检索模式。匹配时如果没有 tool 级 `retrievalMode` 覆盖，插件不传 `retrieval` 参数，让平台知识库按自身配置执行 `vector / graph / hybrid`。候选详情的 `召回过程` 会展示知识库 ID、GraphRAG enabled/status、请求模式和实际模式，便于排查图谱未 ready、hybrid fallback 或 metadata filter 导致的空召回。

## 使用建议

- 先导入一批历史 BOM Excel，形成参考 BOM 树。
- 再识别合同并保存合同数据。
- 首次使用知识库召回前，先执行 `索引BOM知识库`。
- 对低置信度或协议差异较多的匹配结果进行人工复核。
- 采纳/驳回结果可作为后续优化字段权重、协议词典和 rerank 策略的反馈数据。

## 开发命令

从 `solutions` 仓库根目录构建 BOM 子包：

```bash
corepack pnpm --filter @xpert-ai/plugin-bom run build
```

完整构建顺序为：清理 `dist` → 构建所有 Remote Component WebApp → 构建插件服务端代码 → 复制 YAML、文档和 Remote 资产 → 校验 `dist`。其中 Drawing Material 会同时生成 `app.js` 和 `app.css`；任一 Remote 资产缺失或与生成结果不一致都会使构建失败。

只重新生成 Remote Component：

```bash
corepack pnpm --filter @xpert-ai/plugin-bom run build:remote
```

检查已提交的 Remote Component 产物是否过期（不写文件）：

```bash
corepack pnpm --filter @xpert-ai/plugin-bom run build:remote:check
```

类型检查和测试：

```bash
corepack pnpm --filter @xpert-ai/plugin-bom typecheck
corepack pnpm --filter @xpert-ai/plugin-bom test
```
