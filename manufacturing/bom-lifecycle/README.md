# BOM Lifecycle Domain Plugin

**第一次使用：阅读 [BOM Lifecycle 从零上手](docs/产品操作手册/从零上手.mdx)。** 按顺序完成安装初始化、模型与主数据准备、第一份合同/订单 BOM，再进入报价、履约和运营。完整资料见[文档索引](docs/README.md)。

这是面向制造业 BOM 询价到报产全链路的独立 DDD/NestJS 模块。它不导入 `@xpert-ai/plugin-bom`，也不引用旧 BOM 源码；旧实现将来可以被删除或通过防腐层逐步迁移。

新建合同与销售订单 Case 均采用各自的 v2 领域模板。项目流水线按资料与产品、特征与参考、变更决策、BOM 与物料、校验交付分组。助手执行和人工审批分别显示，工作台发起的助手任务记录在对应产品和轮次下。

正式发布从 `0.1.0` 开始定版。插件运行元数据中的 `version` 和 `level` 分别读取 `package.json.version` 与 `package.json.xpert.plugin.level`，后续发版统一修改包清单。此前文档中的开发版本号保留用于追溯。

## Project Tasks Pipeline 与项目类型

BOM Case 流程通过 `BomPipelineProvider` 投影到平台的 Tasks、Pipeline 和 Agent Timeline。流程定义直接来自插件的 Flow Template Registry，包含合同/订单文档转 BOM、全生命周期和销售征询等流程，不维护第二套节点或依赖配置。

所有新生成的 Pipeline 定义均声明项目类型 `@xpert-ai/plugin-bom-lifecycle:bom-lifecycle / case`，对应应用已注册的实体型 `BOM Case`。流水线定义版本为 `<业务模板版本>.2.0`，用于区分新增项目类型声明的契约版本；已保存的 Case 投影继续保留原有定义，升级历史投影需要显式迁移。

这些流程使用 `executionAuthority: provider`，由 Case 工作台创建与推进，再自动同步至项目流水线。它们不是平台托管的可手动配置模板，因此不注册到仅支持托管流程启动的“选择流水线模板”入口，也不绑定到通用项目类型。助手的默认项目类型和 Case 项目的分类应使用上述 `case` 引用。

## 选择参考 BOM 与变更评估（0.9.62）

在尚未批准的变更草稿阶段，也可返回 **BOM 匹配**，点击 **重新匹配**。系统读取当前标准 PBOM 库并重新排名，保留当前已确认的产品特征。查看候选只改变当前对照；点击 **作为参考并评估变更** 后，才冻结所选参考并生成变更草稿，进入 **变更审核**。

页面区分“特征一致，可评估复用”“存在差异，可评估变更”和“参考结构不可用”。型号等关键特征不同不会单独阻止选为变更参考；它们保持真实差异并带入待审核草稿，处理完成前不能批准或直接复用。参考结构、比较记录缺失，以及过期的特征或 PBOM 快照仍拒绝采用。标准 PBOM 不被改写，不应为了匹配而把参考特征改成合同要求。

页面刷新只重新加载 Case 已保存的结果，不会自动重新匹配。旧匹配、变更草稿和人工处理记录保留追溯；旧决定不会自动应用到新匹配，需要重新复核。已批准或完成的结果不通过此入口回退。

## 变更审核人工处理（0.9.30）

计划被阻断时，工作台仍展示已生成的草稿操作、参考 BOM 树和按特征合并的待处理差异。点击 **处理差异**，选择参考原值的处理方式：沿用原值、补录已核实原值，或确认保留未知状态并按目标要求配置。未知状态不会被当作已核实原值。

选择 **仅更新产品属性** 代表人工确认无需组件变更；涉及组件时，选择新增、替换、删除或更新组件属性，并从当前参考树中指定节点（新增时指定父节点）。新增和替换组件未提供有效正式编码时，继续进入新物料申请流程。填写处理依据后点击 **保存处理并重新评估**，每次只保存当前特征的决定，其余阻断继续显示。

人工决定只影响当前产品的计划，保留处理人、时间、依据和原值，不回写标准 PBOM。记录绑定特征、上下文和匹配制品；重新提取或重新匹配后不自动沿用旧决定。完成所有差异处理后仍需人工批准变更计划，才可生成技术 BOM。重复编译会复用仍有效的人工决定。

## 应用场景配置

### Explore 应用初始化

插件通过 `meta.targetAppMeta.xpert.marketplace.contents` 声明 `bom-lifecycle` App。`appConfig` 绑定同插件的原始模板键 `bom-lifecycle-orchestrator`，由宿主在当前组织创建专用共享工作空间，安装并发布销售征询、技术征询、BOM 工程、询报价和合同履约五个业务 Assistant，以及独立的基础数据管理员，再为 Orchestrator 建立必需的 External Xpert 连接并发布。入口为 Orchestrator 对话，工作台沿用现有业务能力。

在 Explore 选择 **BOM 全生命周期**，检查初始化预检，再应用到当前组织。此功能要求宿主支持 `PluginMarketplaceAppConfig.assistantSuite.standaloneAssistants`，并能安装模板声明的依赖（包括 `@xpert-ai/plugin-loop-guard`）。主模型由正常模板安装流程解析，应用配置不硬编码模型实例、凭据、组织或空间 ID。插件级别为 `tenant`，在所属租户的 tenant 范围安装，支持非 Default 租户；App 初始化范围是当前业务组织。

初始化创建工作空间和七个助手：Orchestrator、五个业务助手和一个基础数据管理员。`assistantSuite.roles` 声明可委派角色，`standaloneAssistants` 声明仅安装发布的独立助手；基础数据管理员不接入 Orchestrator。四层知识库需要专有元数据、私有权限和受限检索连接，因此 `appConfig.knowledgebases` 留空，继续使用已有知识治理流程。管理员直接使用已创建的基础数据管理员助手，初始化四层知识库、配置检索/视觉模型、导入并发布超级 BOM、PBOM 与物料目录，再验证检索和图任务。基础数据管理员保留原有领域权限和人工发布边界；运营助手仍不由此 App 自动创建。

套件版本升级为 `2`，原有六助手安装会被识别为需要修复：复用既有助手及绑定，补建基础数据管理员。若独立助手被手工连入主助手，初始化修复会报告冲突，不会静默改写人工连接。重复初始化与修复由宿主安装记录保证幂等；它不会按名称接管此前人工安装的 Assistant，也不会把现有业务空间迁入新空间。插件更新不会自动升级已安装的助手。`appConfig.presentation` 中的初始化说明只描述实际资源创建，业务数据准备和审批仍走原有流程。

### 应用封面

Explore 的首张封面为 `assets/brand/bom-lifecycle-overview-zh-v1.png`，通过 `appConfig.presentation.screenshots` 引用，并在 `.xpertai-plugin/plugin.json` 的 `assets.screenshots` 中声明。`package.json.files` 包含资源目录与清单，确保封面随插件打包；宿主从已安装包解析本地图片。

封面采用不透明的 16:9 构图，沿用 Meetings 系列的品牌、主文案与工作台预览布局，使用 BOM 应用现有的墨绿配色。重要内容避开边缘，底部约 30% 留给宿主的信息覆盖层。图中汽车驱动电机与 BOM 复核区域均为中性业务示意，不代表真实客户数据或已批准的工程变更。生成提示词保存在同目录的 `.prompt.txt` 文件中。

### 组织规则初始化与更新

进入**基础数据管理员 → 应用管理**，在**知识治理**与**应用规则**两个页签之间切换。应用规则页读取当前组织的规则状态，提供内容比较、初始化、检查更新和发布新版本。发布要求当前账号拥有 `EVOLUTION_MANAGE` 权限；服务端独立校验当前租户、组织和用户，不能通过 iframe 传入其他组织或隐藏按钮绕过权限。只读账号可以查看规则。菜单显示名称已调整，原有 View 标识保持不变，已安装助手的视图绑定无需迁移。

应用管理的源码目录为 `src/lib/remote-components/bom-lifecycle-application-management`，View Provider 为 `BomLifecycleApplicationManagementViewProvider`。构建清单通过 `sourceDirectory` 映射源码位置，保留已发布的 `viewKey`、`providerKey`、远程入口及产物路径，避免破坏已安装助手和已有页面的引用。知识治理子功能的服务、工具与事件名称保持不变。

| 规则 | 初始化来源 | 何时检查更新 |
| --- | --- | --- |
| 特征绑定 | 当前组织各产品族最新发布的超级 BOM，包含绑定与来源版本 | 发布新的超级 BOM 后 |
| 数值标准化 | 插件的布尔值别名、单位换算和枚举匹配配置 | 插件升级修改默认配置后 |
| PBOM 匹配 | 插件的推荐阈值、必填特征策略和算法版本 | 插件升级修改默认配置或算法后 |
| OCR 观测 | 插件的观测字段配置，不改变 OCR 引擎选择 | 插件升级修改观测配置后 |

先发布超级 BOM，再初始化特征绑定；没有已发布来源时页面会阻止空初始化。已发布来源的模型不符合当前格式时，该规则显示需要处理，需检查并重新发布对应产品族；页面不会自动迁移或跳过来源。其他三类规则可以独立查看和初始化。检查更新只读取和比较快照，不发布、不同步合同或订单数据。来源不变时不需要反复初始化；更新时先比较内容，再填写发布原因并确认。

发布会创建不可变版本并更新当前组织的生效指针，同时记录操作者、原因和时间。新执行使用新版本，历史执行保留已固定的版本。重复提交相同快照不会增加版本；确认期间来源或生效版本发生变化会拒绝发布，需要重新检查。当前已启用进化候选版本时，页面禁止使用默认来源覆盖它，需要走已有进化发布流程。

**在平台查看**打开**智能体进化 → 目标详情**，可只读查看当前版本、修订号、更新时间、内容哈希及生效/来源规则 JSON。应用内发布依赖宿主的 `platform.agent-evolution.baselines` 能力，需配套更新平台、contracts 和 plugin-sdk；只有插件更新时，页面会报告读取失败，不能绕过宿主自行写入平台数据。

字段绑定的分阶段发布回归可在本地运行 `corepack pnpm run test:evolution:rollout`。先构建插件并准备 Xpert 源码依赖和本地 Docker 镜像 `postgres:16-alpine`。脚本创建独立的临时 PostgreSQL，验证 Shadow、5%／25%／50% Canary、生产指针切换和回滚，以及两个已批准版本复用相同制品的行为。默认使用汽车电机样例。若要复测授权的历史记录，可将 `BOM_EVOLUTION_ROLLOUT_FIXTURE` 指向仅本地可读的 JSON 文件，字段为 `baseline`（冻结的 BOM 制品内容）、`change`（已审核变更集）、`sample`（含 input、expected 的黄金案例）、`baselineHash` 和 `candidateHash`。两个哈希必须与平台记录一致。

### 特征规则 Excel

超级 BOM → 特征规则提供“下载模板”“导出规则”“导入规则”。模板包括规则、对应值、适用条件、来源证据四张规则表，并附可用特征、证据内容、可用证据和填写说明；引用的缺失特征定义与证据可随规则一起导入。导出包含当前编辑内容，可修改后重新导入；历史单向规则保持原来的方向，不因导入升级成双向。

导入按规则编码更新或追加，保留文件中未出现的规则；同编码规则的可选字段留空表示清空该字段。整个文件通过现有模型校验后才加入当前草稿，仍需“保存模型”和人工发布。已发布版本只允许导出和下载模板。读取文件期间切换版本、修订号变化或编辑内容变化会拒绝这次导入，提示重新操作，避免覆盖后来的修改。

Defaults & Trade-offs：`feature-derivation-excel.ts` 的 `FEATURE_RULE_FILE_BYTES` 为 10 MiB，沿用术语导入大小限制；`FEATURE_RULE_SHEET_ROWS` 为每张数据表 10000 行，覆盖现有 100 条规则 × 每条 100 对值的规模。超过限制直接拒绝，不截断；模型仍遵守 `superBomModelSchema` 的 100 条规则上限。模板空白不会生成示例规则，参考表不写入模型；不支持公式单元格，请先粘贴为值。没有新增自动保存或发布路径。

### 业务场景名称

插件配置项 `applicationScenario` 是所有 BOM 生命周期 Assistant 共用的业务场景名称，默认值为“汽车零部件”。例如把组织范围插件配置改为“人形机器人电驱”后，技术征询、BOM 工程、商务报价、合同履约、Orchestrator 和基础数据管理员模板会统一生成对应场景的提示词。该字段只接受 1–64 个字符的单行文本。

模板由 `bomLifecycleTemplateProvider` 按当前组织的插件配置动态生成。配置变更影响之后读取或新建的模板；已经安装的 Assistant 不会被静默改写，需要按更新后的模板显式更新或重新安装。

## Agent 执行输出与证据引用

插件配置项 `agentOutputInstructions`（界面名称 **Agent 执行结果输出规则**）统一控制主 Agent、证据子助手、PBOM 子助手等的回复。默认不输出分析过程或长篇结论；通过工具保存业务结果，最后仅用 1–3 句报告执行状态、未解决事项和下一步。支持 1–4000 字符的自定义规则。所有模板自动连接不提供业务工具的 `bom_lifecycle_execution_output_policy`；已连接的助手每次模型调用读取最新配置。升级已有助手时需更新并发布提示词与中间件连接，旧会话请重新发起任务。

文档特征提取优先使用 `document_read_source`、`document_evidence_group/search` 返回的 `evidenceRefs`。行单元格提交 `evidence:[{refId}]`；表外条款提交 `evidence:[{refId,applicability,scopeRefId?}]`。服务端恢复原文、版本、页码及产品范围，拒绝过期、其他产品或其他来源的引用。普通文本不再要求 Agent 重抄 `quote/scopeQuote/rationale`；工程要求的 `explanation` 和提取写入的 `changeSummary` 无额外说明时可省略。证据子助手的 observation 不重复外层 `featureKey`。只有无解析文本的纯视觉内容仍需最短可见引文，并验证实际图片查看回执。引用和范围匹配不代表工程结论已确认。

## 业务边界

| 限界上下文 | 聚合/实体 | 关键不变量 |
| --- | --- | --- |
| 技术征询 | `LifecycleCase`、`SourceDocument`、`RequirementBaseline`、`RequirementItem` | OCR/LLM 结果只能成为候选事实；低置信度和高风险事实必须有人工证据；基线锁定后不可原地修改 |
| BOM 工程 | `TechnicalBomRevision`、`TechnicalBomLine`、`MaterialCreationRequest` | BOM 必须基于已锁定需求基线；层级、数量和物料编码必须有效；未解决新物料阻止 BOM 锁定 |
| 商务报价 | `SourcingRequest`、`QuotationRevision` | 报价绑定已锁定技术 BOM；总价和版本锁定后才允许进入合同阶段 |
| 合同与履约 | `ContractPackage`、`ProductionRelease` | Agent 不能确认签署或 ERP/MES 接收；报产要求合同已签、BOM 已锁；新版全生命周期在报产回执确认后完成 |
| 治理与进化 | `LearningEvent`、`OutboxEvent`、`ProcessDispatch` | 旧需求链路的人工复核形成学习事件；新文档 Studio 同事务复核事件与受控资源变更；外部动作使用 Outbox 与幂等键；规则发布不直接篡改在线事实 |

## 分层

- `domain/`：纯领域类型、状态机、聚合、不变量和外部端口，不依赖 NestJS、TypeORM 或旧 BOM。
- `application/`：用例编排、事务、租户/组织隔离、乐观并发、幂等与审计事件。
- `infrastructure/entities/`：独立 TypeORM 模型，物理表统一使用 `plugin_bom_lifecycle_*`。
- `agent/`：严格 Zod v3 契约的 Agent middleware。App UI 应调用同一批应用服务，而不是复制业务规则。
- `BomLifecycleModule`：唯一 NestJS/Xpert 组合根。

Middleware 可配置五种最小权限角色：`inquiry_engineer`、`bom_engineer`、`commercial_engineer`、`fulfillment_coordinator` 与可委派全链路工作的 `orchestrator`。每个专业 Agent 只获得所属上下文的工具，但共同使用同一套领域服务和 Case 修订号。

详细模型与集成设计见 [docs/DOMAIN_MODEL.md](docs/DOMAIN_MODEL.md)。

固定流程模板、Router 及动态泳道规范见 [docs/架构/固定流程模板与动态泳道.md](docs/架构/固定流程模板与动态泳道.md)。

## 验证

```bash
pnpm run verify
```

## 文档 BOM 顺序匹配（0.9.29）

文档工作台按超级 BOM 的稳定产品族查找启用标准 PBOM，不要求模型版本一致；明确指定的标准 BOM 编号和版本仍限制召回范围。

匹配先比较必填或匹配必填特征，同组内按匹配权重降序、模型顺序升序排列。顺序匹配度为首次差异之前连续匹配的权重占比；后续比较保留用于显示差异。排序优先连续匹配项数，再比较必填匹配度和总体匹配度。选填且未提供值的特征不参与比较。

无论是否完全匹配，保留前 10 个候选（不足 10 个显示全部），用户查看对照后明确选择参考。页面显示当前需求、参考值、单位、首次差异与逐项结果。部分匹配可进入变更审核；参考选择不等于确认复用或批准变更。旧记录展示已保存的差异，点击“重新匹配”生成新评分。超级 BOM 产品特征表显示实际匹配顺序和权重，可在草稿中调整后发布、绑定 Case。

## 文档到 BOM Studio（0.7.2）

合同与客户订单统一为“合同/订单BOM工作台”，上传时区分合同、客户采购订单、销售订单和技术协议。工作台通过共享工程服务连接真实文件提取、多产品数据、自动 PBOM 匹配、变更审核、复用、技术 BOM、新物料及锁定。历史订单 View 继续兼容。历史技术通知单 Case 按原模板版本读取。

- [产品功能](docs/产品需求/文档BOM产品功能.md)
- [操作指南](docs/流程模版/文档到BOM-Studio预览.md)
- [架构、权限与部署](docs/架构/文档BOM-Studio工作台.md)
- [三流程完整验收记录](docs/测试与验收/文档BOM三流程验收-2026-09-07.md)
- [合同/订单统一入口与真实资料测试](docs/测试与验收/合同订单统一入口与真实资料测试-2026-09-08.md)
- [自主进化操作与回写边界](docs/运营管理与分析/自主进化操作与回写边界.md)
- [Evolution 自动回写验收（未通过）](docs/测试与验收/Evolution自动回写验收-2026-09-08.md)

0.9.0 使用平台统一策略引擎：反馈学习、证据驱动、人工提案共用候选、评测、审批与发布实体。超级 BOM 特征采用证据驱动策略，完成缺口 → 自动草稿与测试 → 人工发布 → 当前产品显式采用；不设置独立资源通道，不提供旧协议兼容。运行规则仍保留原学习与灰度门槛，历史验收报告原样保留。

- [0.9.0 策略驱动实测与技术 BOM 结果](docs/测试与验收/Evolution策略驱动验收-2026-09-08.md)
- [通用策略、阶段能力与平台契约](docs/架构/Evolution通用变更契约.md)
- [Studio 特征进化操作指南](docs/运营管理与分析/Studio特征进化操作指南.md)
- [平台、SDK、主数据与兼容投影架构](docs/架构/Studio特征主数据进化.md)
- [0.7.0 特征进化与三个入口验收](docs/测试与验收/Studio特征自主进化一期验收-2026-09-08.md)

本地样例预览仍可运行 `corepack pnpm run preview:document-bom`，端口 4421；示例模式与实际平台 Case 分离。

0.7.1 将主数据变更并入平台“候选与评测”和“发布与运行”，提供类型筛选、业务工作台定位与折叠审计详情；0.7.0 的受控发布和人工采用语义保持不变。

0.7.2 移除旧报产后技术通知单工作台及其写入、导出和 Agent 工具。新建全生命周期及销售征询移交采用 `full_lifecycle@4`，在生产接收回执确认后结束；历史 v3 与已存记录不自动迁移。外部通知单 BOM Studio 在该历史版本中仍可用。验收见 [旧技术通知单工作台移除](docs/测试与验收/旧技术通知单工作台移除验收-2026-09-08.md)。

PBOM 总览、Agent 特征提取、原文追溯及本地验收说明见 [PBOM-EXTRACTION.md](PBOM-EXTRACTION.md)。

## 候选特征与结构对照（0.16.0）

BOM 匹配的“查看其他候选”和节点变更详情的“对比候选特征与结构”使用共用 Dialog。目标、原组件和候选逐行比较，按冻结的超级 BOM 定义与工程约束分组；结构图自行绘制，展示真实实例、保存的对应关系和未知项。查看不触发采用或批准。

详见[功能设计](docs/功能设计/候选特征与结构对照.md)、[操作与验收](docs/测试与验收/候选对照016验收.md)。

## Application Project types

Cases keep a one-to-one `workspaceProjectId` and provision a classified `case` Project. Requires the matching host Project type endpoints and `@xpert-ai/contracts` / `@xpert-ai/plugin-sdk` 3.19.0 or newer. Apply the host schema migration followed by this package's `migrations/20260920-project-types.sql` in one maintenance transaction before starting the new version. Update and publish installed Assistant templates to activate their default Project type. Local source builds use the adjacent platform checkout until the SDK release is published.


### 特征规则导入的单端校验

SBOM 模型包和“特征规则”Excel 共用 `prepareFeatureRuleImport`：双向规则在导入前须已有至少一端的整机特征；历史单向规则仍须已有来源端。两端都缺失时整份拒绝，不使用其他规则临时补出的端点绕过校验。缺失端按规则中的单位、对应值类型补建；Excel 可用特征表提供名称、类型和单位，缺少名称时用编码。已有定义不覆盖，类型或单位冲突时报错。

新增特征沿用已有端的分类，定义修订号为 1，用途为 configuration_input / derived_output / display，options 为空、optionValidation 为 warn。绑定到 root，required=false，matchPolicy={mode:exact,requiredForMatch:false,weight:1,missingPolicy:ignore}；不自动添加资料提取绑定，不写入任何产品值。这样补建的换算结果不会新增必填或匹配阻断。原有单位、证据、条件和冲突校验不放宽；计算时至少一端有值才能派生，双端冲突继续待确认。

Excel 导出包含“证据内容”表（证据编码、内容JSON），携带被规则引用的完整证据；旧表仍可使用已有证据编号。缺少证据内容或同编号内容冲突时拒绝整份导入。单独导入只将补齐的定义、证据和规则加入当前草稿，仍由用户保存、发布。原有 10 MiB 文件、每表 10000 行、每模型 100 条规则限制和读取期间版本变化保护保持不变。
