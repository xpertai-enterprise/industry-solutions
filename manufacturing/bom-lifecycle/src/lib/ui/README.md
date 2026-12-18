# BOM Lifecycle 功能图标

View manifest、固定工作台菜单和 middleware 统一引用 `module-icons.ts`。页头通过共享 React 组件渲染同一组路径和配色。

模块身份使用统一的 256 单位画布、浅色圆角底板、双层线条；资料/协同使用蓝色、结构/生产使用青绿色、变更/同步使用紫色、商业/交付使用琥珀色。形状提供主要辨识，颜色只辅助分类。操作按钮继续使用现有单色图标。

| 功能 | 图标键 |
| --- | --- |
| 资料中心 | `DOCUMENT_CENTER_ICON` |
| 全流程泳道 | `LIFECYCLE_FLOW_ICON` |
| 知识治理 | `KNOWLEDGE_GOVERNANCE_ICON` |
| 本体同步 | `ONTOLOGY_SYNC_ICON` |
| 超级 BOM | `SUPER_BOM_ICON` |
| PBOM 库 | `PBOM_LIBRARY_ICON` |
| 物料价格 | `MATERIAL_PRICE_ICON` |
| 组件替代规则 | `COMPONENT_SUBSTITUTION_ICON` |
| 成本报价 | `QUOTATION_ICON` |
| 合同包 | `CONTRACT_PACKAGE_ICON` |
| 报产 | `PRODUCTION_RELEASE_ICON` |
| 合同订单 BOM | `CONTRACT_BOM_ICON` |
| 销售订单 BOM | `SALES_ORDER_BOM_ICON` |
| 通知单 BOM | `TECHNICAL_NOTICE_BOM_ICON` |
| 需求基线 | `REQUIREMENT_BASELINE_ICON` |
| 通知单解读 | `TECHNICAL_NOTICE_INTERPRETATION_ICON` |
| 案例知识检索 | `CASE_KNOWLEDGE_RETRIEVAL_ICON` |
| PBOM 配置 | `PBOM_CONFIGURATION_ICON` |
| 工程 BOM | `ENGINEERING_LIFECYCLE_ICON` |
| 履约交付 | `FULFILLMENT_LIFECYCLE_ICON` |
| 案例协同 | `CASE_COORDINATION_ICON` |
| 流程工作台 | `ORCHESTRATOR_VIEW_CAPABILITIES_ICON` |
| 销售征询 | `SALES_INQUIRY_ICON` |
| 案例运营管理 | `CASE_OPERATIONS_ICON` |
| 运营分析 | `OPERATIONS_ANALYTICS_ICON` |

不使用外部资源、脚本、用户 SVG、字体图标或宿主 CSS 变量。新增模块应扩展共享图标库，禁止复制 SVG 到 provider 或 middleware。

补充文档处理身份：`DOCUMENT_INTAKE_ICON`（产品识别）、`DOCUMENT_EVIDENCE_ICON`（证据提取）、`FEATURE_EVOLUTION_ICON`（特征草稿）。文档工程与工程生命周期共用工程 BOM 身份。
