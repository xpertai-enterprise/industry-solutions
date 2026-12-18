# 销售对账 Agentic App

面向企业销售发票场景的 Xpert 系统级插件。它以 SAP 销售发票为业务底稿，
与金税发票明细样例逐票核对，并把客户/物料主数据补全、异常复核、规则版本、封账、
Workspace Excel 导出和审计轨迹收敛到同一个工作台。工作台实现总览、发票明细、
客户汇总、异常复核、规则配置和运行记录六个模块；Xpert 系统 sidebar 按要求不在
插件内重复实现。

## 业务闭环

1. 创建公司、会计年度和期间对应的对账批次。
2. 导入 SAP 发票、金税明细、客户主数据样例、物料/开票用户主数据四类 `.xlsx`。
3. 校验四类源文件，通过 Managed Queue 执行后台对账。
4. 在 UniverJS 工作簿查看逐票结果，在右侧保存物料组、开票用户、收入类型受控草稿。
5. 根据证据、AI 建议和人工决定复核异常；规则修改始终生成新版本。
6. 解决全部高风险阻断项后封账；封账批次不可变，只能创建新修订。
7. 导出发票明细、客户汇总、异常复核和审计轨迹四张工作表。

全部实体按租户/组织作用域隔离，物理表名由稳定的
`sales_reconciliation` artifact namespace 派生。源文件和导出物使用
Workspace Files portable reference；队列消息只携带 ID、作用域和可移植引用。

## Agent 能力

插件提供 13 个严格 Zod v3 输入契约的工具：

- 批次：创建、列表、读取总览、校验源文件、创建修订、封账。
- 运行：启动托管对账任务、查询运行状态。
- 明细与复核：查询发票、保存受控字段草稿、查询异常、提交人工复核。
- 规则与产出：创建规则版本、导出对账工作簿。

同时贡献销售对账 Assistant 模板以及系统级 Workbench Remote Component。

## Demo 验收基线

`demo-data/` 包含四份脱敏 Excel。导入 `DEMO / 2026-06` 后，确定性结果为：

- SAP 含税金额 `644,100.00`，金税含税金额 `417,600.00`，差异 `226,500.00`。
- 8 张 SAP 发票，4 张无差异匹配，4 个客户。
- 5 个异常，其中 2 个高风险封账阻断项。
- 异常类型：价税合计差异、税额差异、金税缺票、主数据映射缺失、购方税号不一致。

完整期望值见 `demo-data/expected-result.json`。单元测试会直接读取四份真实
Excel 并断言以上结果；浏览器 E2E 还会验证导入、UniverJS 渲染、草稿保存、
异常复核、规则版本、任务运行、导出和刷新后持久化。

## Explore 应用初始化

插件在 Xpert Explore 提供“销售对账”应用，保留 DataXpert 能力入口。
`appConfig` 由支持私有应用空间的宿主按当前组织创建专用私有工作空间，安装并发布同一插件贡献的
`sales-reconciliation-assistant` 模板。管理员须先配置组织可用的主语言模型。
本应用直接处理工作簿，不创建知识库，也不要求嵌入或视觉模型。

工作空间由初始化者和显式添加的维护成员访问；业务员工应加入获授权的组织用户组，
通过已发布助手使用应用，无需获得空间维护或用户组管理权限。初始化不会自动创建
用户组或分配运行授权。现有空间的共享设置不随重复初始化或修复自动改变。

应用配置显式使用 `sharing: private`。宿主须包含最新私有应用空间及 Project Type 功能；
仅版本号相同不足以证明这些功能已部署。

应用详情采用图标与双语说明展示业务能力、使用场景和数据范围。源工作簿在
初始化后由用户导入，安装不会自动导入演示数据。重复初始化和资源修复使用
平台的受控流程；插件升级不会自动覆盖已安装的助手，应通过模板更新流程升级。

运行时声明是权威来源，构建时生成 `.xpertai-plugin/plugin.json`，并校验其与
实际加载的应用配置一致。宿主须提供 contracts >=3.18.6、plugin-sdk >=3.18.7。

## 开发与验证

```bash
corepack pnpm install
corepack pnpm --filter @xpert-ai/plugin-sales-reconciliation run verify
```

本地 Remote Component 预览：

```bash
corepack pnpm remote-view:preview \
  --config finance/sales-reconciliation/src/lib/remote-components/sales-reconciliation/preview.config.mjs
```

打包安装归档：

```bash
cd finance/sales-reconciliation
mkdir -p ../../artifacts
corepack pnpm pack --pack-destination ../../artifacts
```

安装前应检查归档内容与 SHA-256；该插件声明为 `level: system`，因此需要从
Xpert 系统级插件管理入口安装，并在平台提示时重启 API 服务。

生产或测试宿主关闭 TypeORM 自动同步时，首次启用工作台前须执行包内
`migrations/20260922-initial-schema.sql`，例如由部署管理员使用
`psql -v ON_ERROR_STOP=1 -1 -f migrations/20260922-initial-schema.sql`。
迁移只为本插件创建 10 张表及对应索引，使用 PostgreSQL 13+ 内置的 `gen_random_uuid()`，
可重复执行，不修改已有业务行。应用 `appConfig` 初始化只管理工作空间和助手，
不会替代数据库迁移。

### 执行记录与阅读字号

工作台导航、对账进度、最近活动与运行列表提供执行圆点。点击有对话关联的圆点，通过宿主 `workbench.navigation.open` 命令在 ChatKit 打开对应的 conversation/thread/execution。句柄来自 Agent 调用上下文并随运行、审计及队列任务持久化，不接受模型或浏览器伪造的身份输入。先保存当前 View 的批次与标签页参数，再打开对话；宿主回传 `initialQuery` 时恢复页面状态。

人工发起及旧版未记录对话句柄的任务显示为灰色圆点，明确提示“未关联对话记录”，不会打开无关对话。升级前执行 `migrations/20260922-execution-navigation.sql`；此迁移仅新增两个可空 JSON 列。

工作台根字号固定为 14px；正文、表格、控件和时间标签采用 Tailwind `text-base`，发票画布从正文读取同一字号基准，并同步调整行高和列宽。Tooltip 保留 shadcn 的前景色背景与反色文字，支持明暗主题。


### 销售对账项目与 ChatKit Project

在同一租户、组织内，**公司代码＋会计年度＋会计期间**唯一标识一个销售对账项目。
数据库保留独立业务项目 ID，并与一个平台 `workspaceProjectId` 一对一绑定。
R1/R2 等批次修订归属于同一个项目，共用文件与对话范围；Assistant 工具默认操作最新修订。
公司或期间不同必须新建项目；跨组织不共享映射。项目绑定创建时的 Assistant。

应用贡献 `reconciliation` Project Type，绑定插件的实体 Provider。助手模板声明
`project-required` 及该类型。ChatKit 中选择此项目会打开工作台并定位最新修订；
选择“新建项目”进入公司与期间表单。工作台合并显示批次、公司、期间和状态，
项目对话直接使用右侧 ChatKit，不重复展示项目名称或对话入口。
新建或重试绑定成功后通过宿主 `workbench.navigation.open` / `assistant.project`
原子携带项目与 View 选择，不拼接 URL。

使用助手的授权与项目成员权限分别检查。项目不会自动向组织全员开放；项目所有者通过平台
项目成员管理添加需要协作的员工。读取需要项目可读权限，写入需要 owner/manager/editor；
项目还必须显式连接当前助手。维护应用的私有工作空间成员不等于业务项目成员。
规则仍是组织范围的公共规则，编辑入口要求当前已绑定项目具有编辑权限。

源工作簿、导出和 Agent 文件均使用 `projects` 文件目录。源文件注册平台 FileAsset 后才保存业务引用。
模型工具不接收项目或批次选择参数；从可信运行时 `projectId` 推导最新批次，拒绝跨项目引用。
后台任务保留原有用户、组织、Assistant 与项目上下文，并重新校验项目权限。
项目同步状态为 pending/ready/failed；失败阻止导入和运行，重试复用已持久化的项目 ID。
本应用暂不提供项目重命名、归档入口，项目展示名称来自公司名称与期间。

升级顺序：

1. 确认宿主提供 `ProjectTypeProvider`、Project Type 目录/创建/打开 API、
   `ProjectProvisioningRuntimeCapability`、`ProjectAccessRuntimeCapability`，以及 ChatKit 项目导航。
   本地开发 SDK/contracts 链接到相邻 `xpert` checkout 的构建产物，需先构建最新 contracts/SDK。
2. 执行 `migrations/20260922-project-binding.sql`（首次部署还需 initial-schema 和 execution-navigation）。
   该迁移新增本插件项目表、批次外键、源文件 FileAsset 字段，不改平台项目或成员表。
3. 安装插件并验证各 API 副本加载；在现有 Assistant 的设置中“从模板更新”，保存并发布。
   保留原 Assistant ID、授权和对话；旧无项目对话不会被改写为项目对话。
4. 原批次创建者在工作台点击“关联 / 重试项目”。同期间历史修订一起绑定，旧源文件及导出经平台 API
   复制到新项目，再持久化真实引用及迁移审计。任何文件失败保留原文件和失败状态供重试。
   未关联历史数据仅供查看；不得将旧 `xperts` 引用直接改名为 `projects`。
5. 使用被授权的项目成员在 ChatKit 选择项目、导入工作簿并执行对账，核对项目文件与执行对话。

首次创建若平台同步失败，可使用相同公司与期间再次提交创建表单，复用原映射。
新老项目间切换时工作台清空旧数据，丢弃旧请求的响应；接口仍独立校验项目边界。
