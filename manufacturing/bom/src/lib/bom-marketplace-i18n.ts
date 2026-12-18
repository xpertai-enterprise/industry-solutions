import type { I18nObject, PluginMarketplaceContribution } from '@xpert-ai/contracts'
import {
  BOM_ALGORITHM_CONFIG_ADMIN_FEATURE,
  BOM_AUTONOMOUS_DRAWING_MATERIAL_FEATURE,
  BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME,
  BOM_AUTONOMOUS_QUICK_QUOTATION_FEATURE,
  BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME,
  BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_FEATURE,
  BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
  BOM_DOCUMENT_INTAKE_APP_KEY,
  BOM_DOCUMENT_INTAKE_CONFIG_VIEW_KEY,
  BOM_DOCUMENT_INTAKE_MIDDLEWARE_NAME,
  BOM_DOCUMENT_INTAKE_VIEW_KEY,
  BOM_DRAWING_MATERIAL_FEATURE,
  BOM_DRAWING_MATERIAL_MIDDLEWARE_NAME,
  BOM_DRAWING_MATERIAL_VIEW_KEY,
  BOM_MATERIAL_MASTER_ADMIN_MIDDLEWARE_NAME,
  BOM_MATERIAL_GOVERNANCE_VIEW_KEY,
  BOM_MATERIAL_ONTOLOGY_GOVERNANCE_MIDDLEWARE_NAME,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_PBOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_PBOM_LIBRARY_VIEW_KEY,
  BOM_PRODUCT_PROFILE_ADMIN_FEATURE,
  BOM_PRODUCT_PROFILE_ADMIN_MIDDLEWARE_NAME,
  BOM_PRODUCT_PROFILE_USE_FEATURE,
  BOM_PRODUCT_PROFILE_USE_MIDDLEWARE_NAME,
  BOM_PRODUCT_PROFILE_VIEW_KEY,
  BOM_QUICK_QUOTATION_FEATURE,
  BOM_QUICK_QUOTATION_MIDDLEWARE_NAME,
  BOM_QUICK_QUOTATION_SOURCE_FEATURE,
  BOM_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME,
  BOM_QUICK_QUOTATION_VIEW_KEY,
  BOM_REFERENCE_LIBRARY_ADMIN_FEATURE,
  BOM_REFERENCE_LIBRARY_ADMIN_MIDDLEWARE_NAME,
  BOM_REFERENCE_LIBRARY_USE_FEATURE,
  BOM_REFERENCE_LIBRARY_USE_MIDDLEWARE_NAME,
  BOM_REFERENCE_LIBRARY_VIEW_KEY,
  BOM_SUPER_BOM_LIBRARY_FEATURE,
  BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME,
  BOM_SUPER_BOM_LIBRARY_VIEW_KEY,
  BOM_TECHNICAL_NOTICE_FEATURE,
  BOM_TECHNICAL_NOTICE_MIDDLEWARE_NAME,
  BOM_TECHNICAL_NOTICE_VIEW_KEY
} from './constants'
import {
  BOM_AUTONOMOUS_DRAWING_MATERIAL_TEMPLATE_KEY,
  BOM_AUTONOMOUS_QUICK_QUOTATION_TEMPLATE_KEY,
  BOM_FULL_PROCESS_QUOTATION_TEMPLATE_KEY,
  BOM_MASTER_DATA_GOVERNANCE_TEMPLATE_KEY,
  BOM_MATERIAL_ENGINEER_TEMPLATE_KEY,
  BOM_QUOTATION_ENGINEER_TEMPLATE_KEY
} from './bom-document-intake.templates'

type LocalizedMarketplaceContent = {
  displayName: I18nObject
  description: I18nObject
}

export function bomMarketplaceText(en_US: string, zh_Hans: string): I18nObject {
  return { en_US, zh_Hans }
}

const BOM_MARKETPLACE_CONTENT_I18N: Readonly<Record<string, LocalizedMarketplaceContent>> = {
  [BOM_DOCUMENT_INTAKE_APP_KEY]: {
    displayName: bomMarketplaceText('BOM Document Intake App', 'BOM 文档接入应用'),
    description: bomMarketplaceText(
      'Parse sales contracts and BOM documents, match product rows to imported BOM roots, and review changes in Workbench.',
      '解析销售合同和 BOM 文档，将产品行匹配到导入的 BOM 根节点，并在工作台中复核变更。'
    )
  },
  [BOM_DOCUMENT_INTAKE_VIEW_KEY]: {
    displayName: bomMarketplaceText('BOM Review Workbench', 'BOM 复核工作台'),
    description: bomMarketplaceText(
      'Workbench view for imported BOMs, parsed contracts, match review, and change governance.',
      '用于导入 BOM、解析合同、匹配复核和变更治理的工作台视图。'
    )
  },
  [BOM_PRODUCT_PROFILE_VIEW_KEY]: {
    displayName: bomMarketplaceText('Data Maintenance', '数据维护'),
    description: bomMarketplaceText(
      'Workbench view for imported BOM maintenance, reusable production profile review, and material master maintenance.',
      '用于维护导入 BOM、复用型产品画像和物料主数据的工作台视图。'
    )
  },
  [BOM_PBOM_LIBRARY_VIEW_KEY]: {
    displayName: bomMarketplaceText('Standard PBOM Library', '标准 PBOM 库'),
    description: bomMarketplaceText(
      'Independent maintenance view for customer-imported or ERP-synchronized standard production BOM trees used by quotation matching.',
      '独立维护客户导入或 ERP 同步的标准生产 BOM 树，供报价匹配使用。'
    )
  },
  [BOM_TECHNICAL_NOTICE_VIEW_KEY]: {
    displayName: bomMarketplaceText('Technical Notice', '技术通知单'),
    description: bomMarketplaceText(
      'Workbench view for parsed technical notices and BOM material replacement confirmation.',
      '用于解析技术通知单和确认 BOM 物料替换的工作台视图。'
    )
  },
  [BOM_REFERENCE_LIBRARY_VIEW_KEY]: {
    displayName: bomMarketplaceText('Technical Agreement Library Admin', '技术协议资料库管理'),
    description: bomMarketplaceText(
      'Administration workbench for reusable technical agreement packages, requirement review, and knowledgebase indexing.',
      '用于管理可复用技术协议资料包、要求复核和知识库索引的工作台。'
    )
  },
  [BOM_DOCUMENT_INTAKE_CONFIG_VIEW_KEY]: {
    displayName: bomMarketplaceText('BOM Matching Configuration', 'BOM 匹配配置'),
    description: bomMarketplaceText(
      'Workbench configuration view for matching rules, recall providers, and scoring weights.',
      '用于配置匹配规则、召回提供方和评分权重的工作台视图。'
    )
  },
  [BOM_DRAWING_MATERIAL_VIEW_KEY]: {
    displayName: bomMarketplaceText('Drawing Material', '图纸物料'),
    description: bomMarketplaceText(
      'Workbench for PDF drawing extraction, evidence review, ontology registry, and confirmed-value delivery.',
      '用于 PDF 图纸抽取、证据复核、本体注册和确认值交付的工作台。'
    )
  },
  [BOM_QUICK_QUOTATION_VIEW_KEY]: {
    displayName: bomMarketplaceText('Quick Quotation', '快速报价'),
    description: bomMarketplaceText(
      'Independent Workbench for product configuration, technical BOM review, costing, and quotation output.',
      '用于产品配置、技术 BOM 复核、成本核算和报价输出的独立工作台。'
    )
  },
  [BOM_MATERIAL_GOVERNANCE_VIEW_KEY]: {
    displayName: bomMarketplaceText('Material Governance', '物料治理'),
    description: bomMarketplaceText(
      'Review source-field mappings, canonical material publication, and evidence-bounded similar-material price analogies.',
      '审核来源字段映射、标准物料发布和有证据边界的相似物料类比报价。'
    )
  },
  [BOM_SUPER_BOM_LIBRARY_VIEW_KEY]: {
    displayName: bomMarketplaceText('Super BOM Library', '超级 BOM 库'),
    description: bomMarketplaceText(
      'Independent ERP-style Workbench for product families, Super BOM versions, Features, nodes, and configuration rules.',
      '用于管理产品族、超级 BOM 版本、特征、节点和配置规则的独立 ERP 风格工作台。'
    )
  },
  [BOM_DOCUMENT_INTAKE_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('BOM Contract Processing Tools', 'BOM 合同处理工具'),
    description: bomMarketplaceText(
      'Assistant middleware tools for contract parsing, PBOM matching, AI review persistence, and generated PBOM snapshots.',
      '用于合同解析、PBOM 匹配、AI 复核结果保存和 PBOM 快照生成的助手中间件工具。'
    )
  },
  [BOM_PRODUCT_PROFILE_ADMIN_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('BOM Product Profile Admin Tools', 'BOM 产品画像管理工具'),
    description: bomMarketplaceText(
      'Assistant middleware tools for creating and updating reusable BOM product profiles.',
      '用于创建和更新可复用 BOM 产品画像的助手中间件工具。'
    )
  },
  [BOM_PBOM_LIBRARY_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('Standard PBOM Library Tools', '标准 PBOM 库工具'),
    description: bomMarketplaceText(
      'Assistant middleware tools paired with the Standard PBOM Workbench for PBOM product-profile maintenance and knowledgebase indexing.',
      '与标准 PBOM 工作台配套，用于维护 PBOM 产品画像和知识库索引的助手中间件工具。'
    )
  },
  [BOM_PRODUCT_PROFILE_USE_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('BOM Product Profile Use Tools', 'BOM 产品画像使用工具'),
    description: bomMarketplaceText(
      'Assistant middleware tools for reading reusable BOM product profiles as context.',
      '用于将可复用 BOM 产品画像读取为上下文的助手中间件工具。'
    )
  },
  [BOM_REFERENCE_LIBRARY_ADMIN_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('BOM Technical Agreement Library Admin Tools', 'BOM 技术协议资料库管理工具'),
    description: bomMarketplaceText(
      'Assistant middleware tools for reusable technical agreement package intake, source document persistence, requirement review, and Knowledgebase indexing.',
      '用于可复用技术协议资料包接入、源文档保存、要求复核和知识库索引的助手中间件工具。'
    )
  },
  [BOM_REFERENCE_LIBRARY_USE_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('BOM Technical Agreement Library Use Tools', 'BOM 技术协议资料库使用工具'),
    description: bomMarketplaceText(
      'Assistant middleware tools for searching active reusable technical agreement requirements and comparing contract lines with reference packages.',
      '用于搜索有效的可复用技术协议要求，并将合同产品行与参考资料包比较的助手中间件工具。'
    )
  },
  [BOM_MATERIAL_MASTER_ADMIN_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('BOM Material Master Admin Tools', 'BOM 物料主数据管理工具'),
    description: bomMarketplaceText(
      'Assistant middleware tools for creating material master records and rebuilding their knowledgebase index.',
      '用于创建物料主数据记录并重建知识库索引的助手中间件工具。'
    )
  },
  [BOM_MATERIAL_ONTOLOGY_GOVERNANCE_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('Material Ontology Governance Tools', '物料本体治理工具'),
    description: bomMarketplaceText(
      'Bounded Agent tools for source mapping proposals, canonical matching, ontology-validated judgements, import status, and reindexing.',
      '用于来源映射提议、标准物料匹配、本体校验判断、导入状态和重建索引的有界 Agent 工具。'
    )
  },
  [BOM_TECHNICAL_NOTICE_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('BOM Technical Notice Tools', 'BOM 技术通知单工具'),
    description: bomMarketplaceText(
      'Assistant middleware tools for technical notice parsing, original BOM binding, target-material matching, and line review.',
      '用于技术通知单解析、原始 BOM 绑定、目标物料匹配和变更行复核的助手中间件工具。'
    )
  },
  [BOM_DRAWING_MATERIAL_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('Drawing Material Characteristic Tools', '图纸物料特性工具'),
    description: bomMarketplaceText(
      'Ordered Assistant tools for drawing run creation, classification, evidence observations, finalization, and failure recovery.',
      '用于按顺序完成图纸任务创建、分类、证据观察、结果确认和失败恢复的助手工具。'
    )
  },
  [BOM_AUTONOMOUS_DRAWING_MATERIAL_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('Autonomous Drawing Material Tools', '全自动图纸物料标准化工具'),
    description: bomMarketplaceText(
      'Independent compact tools for fully backend-executed drawing material standardization.',
      '用于完全由后端执行图纸物料标准化的独立紧凑工具。'
    )
  },
  [BOM_SUPER_BOM_LIBRARY_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('Super BOM Library Tools', '超级 BOM 库工具'),
    description: bomMarketplaceText(
      'Staged Assistant tools for governed Super BOM families, versions, Features, source bindings, structure roles, rules, validation, and publication.',
      '用于分阶段治理超级 BOM 产品族、版本、特征、来源绑定、结构角色、规则、校验和发布的助手工具。'
    )
  },
  [BOM_QUICK_QUOTATION_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('Quick Quotation Workbench', '快速报价工作台'),
    description: bomMarketplaceText(
      'Assistant middleware capability that activates the Quick Quotation Workbench for product configuration, Standard PBOM matching, and technical BOM review.',
      '用于启用快速报价工作台，完成产品配置、标准 PBOM 匹配和技术 BOM 复核的助手中间件能力。'
    )
  },
  [BOM_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('Quick Quotation Source Extraction Tools', '快速报价来源抽取工具'),
    description: bomMarketplaceText(
      'Assistant tools for registry-driven image material observations with a version-bound Quick Quotation projection.',
      '用于基于注册表完成图像物料观察，并投影到指定版本快速报价项目的助手工具。'
    )
  },
  [BOM_AUTONOMOUS_QUICK_QUOTATION_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('Autonomous Quick Quotation Backend Tools', '全自动快速报价后端工具'),
    description: bomMarketplaceText(
      'Independent backend Agent tools from customer attachments to locked quotation Excel export.',
      '从客户附件到锁定并导出 Excel 报价单的独立后端 Agent 工具。'
    )
  },
  [BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_MIDDLEWARE_NAME]: {
    displayName: bomMarketplaceText('Autonomous Quick Quotation Source Tools', '全自动快速报价来源工具'),
    description: bomMarketplaceText(
      'Independent compact source-extraction tools used only by the autonomous quotation Assistant.',
      '仅供全自动快速报价助手使用的独立紧凑来源抽取工具。'
    )
  },
  [BOM_PRODUCT_PROFILE_ADMIN_FEATURE]: {
    displayName: bomMarketplaceText('BOM Product Profile Admin', 'BOM 产品画像管理'),
    description: bomMarketplaceText(
      'Admin capability for creating and updating reusable BOM product profiles.',
      '用于创建和更新可复用 BOM 产品画像的管理能力。'
    )
  },
  [BOM_PRODUCT_PROFILE_USE_FEATURE]: {
    displayName: bomMarketplaceText('BOM Product Profile Use', 'BOM 产品画像使用'),
    description: bomMarketplaceText(
      'User capability for reading active reusable BOM product profiles as Assistant context.',
      '用于将有效的可复用 BOM 产品画像读取为助手上下文的用户能力。'
    )
  },
  [BOM_PBOM_LIBRARY_FEATURE]: {
    displayName: bomMarketplaceText('Standard PBOM Library', '标准 PBOM 库'),
    description: bomMarketplaceText(
      'Capability that attaches the governed Standard PBOM library Workbench to an Assistant.',
      '将受治理的标准 PBOM 库工作台接入助手的能力。'
    )
  },
  [BOM_REFERENCE_LIBRARY_ADMIN_FEATURE]: {
    displayName: bomMarketplaceText('Reusable Technical Agreement Library Admin', '可复用技术协议资料库管理'),
    description: bomMarketplaceText(
      'Admin capability for long-lived technical agreement packages, structured requirements, evidence, and Knowledgebase indexing.',
      '用于长期维护技术协议资料包、结构化要求、证据和知识库索引的管理能力。'
    )
  },
  [BOM_REFERENCE_LIBRARY_USE_FEATURE]: {
    displayName: bomMarketplaceText('Reusable Technical Agreement Library Use', '可复用技术协议资料库使用'),
    description: bomMarketplaceText(
      'User capability for searching active reference requirements and comparing contract product lines with reusable package requirements.',
      '用于搜索有效参考要求，并将合同产品行与可复用资料包要求比较的用户能力。'
    )
  },
  [BOM_TECHNICAL_NOTICE_FEATURE]: {
    displayName: bomMarketplaceText('BOM Technical Notice', 'BOM 技术通知单'),
    description: bomMarketplaceText(
      'Capability for parsing technical notices, matching target materials, reviewing material replacement rows, and maintaining material master data.',
      '用于解析技术通知单、匹配目标物料、复核物料替换行和维护物料主数据的能力。'
    )
  },
  [BOM_ALGORITHM_CONFIG_ADMIN_FEATURE]: {
    displayName: bomMarketplaceText('BOM Algorithm Config Admin', 'BOM 算法配置管理'),
    description: bomMarketplaceText(
      'Admin capability for BOM matching algorithm configuration.',
      '用于配置 BOM 匹配算法的管理能力。'
    )
  },
  [BOM_DRAWING_MATERIAL_FEATURE]: {
    displayName: bomMarketplaceText('Drawing Material', '图纸物料'),
    description: bomMarketplaceText(
      'Capability for evidence-backed PDF drawing extraction, review, confirmation, and delivery.',
      '用于基于证据完成 PDF 图纸抽取、复核、确认和交付的能力。'
    )
  },
  [BOM_QUICK_QUOTATION_FEATURE]: {
    displayName: bomMarketplaceText('Quick Quotation', '快速报价'),
    description: bomMarketplaceText(
      'Capability for versioned Super BOM configuration, traceable technical BOM generation, costing, and quotation output.',
      '用于版本化超级 BOM 配置、可追溯技术 BOM 生成、成本核算和报价输出的能力。'
    )
  },
  [BOM_QUICK_QUOTATION_SOURCE_FEATURE]: {
    displayName: bomMarketplaceText('Quick Quotation Source Extraction', '快速报价来源抽取'),
    description: bomMarketplaceText(
      'Internal capability for registry-driven image observations and source-candidate projection into Quick Quotation.',
      '用于基于注册表完成图像观察，并将来源候选投影到快速报价的内部能力。'
    )
  },
  [BOM_AUTONOMOUS_QUICK_QUOTATION_FEATURE]: {
    displayName: bomMarketplaceText('Autonomous Quick Quotation', '全自动快速报价'),
    description: bomMarketplaceText(
      'Independent capability for fully backend-executed Quick Quotation workflows.',
      '用于完全由后端 Agent 执行快速报价流程的独立能力。'
    )
  },
  [BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_FEATURE]: {
    displayName: bomMarketplaceText('Autonomous Quick Quotation Source Extraction', '全自动快速报价来源抽取'),
    description: bomMarketplaceText(
      'Independent compact source-extraction capability for autonomous quotation.',
      '供全自动快速报价使用的独立紧凑来源抽取能力。'
    )
  },
  [BOM_AUTONOMOUS_DRAWING_MATERIAL_FEATURE]: {
    displayName: bomMarketplaceText('Autonomous Drawing Material', '全自动图纸物料标准化'),
    description: bomMarketplaceText(
      'Independent capability for fully backend-executed drawing standardization workflows.',
      '用于完全由后端 Agent 执行图纸标准化流程的独立能力。'
    )
  },
  [BOM_SUPER_BOM_LIBRARY_FEATURE]: {
    displayName: bomMarketplaceText('Super BOM Library', '超级 BOM 库'),
    description: bomMarketplaceText(
      'Capability for governed Agent and Workbench maintenance of versioned Super BOM configuration models.',
      '用于通过助手和工作台治理并维护版本化超级 BOM 配置模型的能力。'
    )
  },
  [BOM_MATERIAL_ENGINEER_TEMPLATE_KEY]: {
    displayName: bomMarketplaceText('Material Engineer Assistant Template', '物料工程助手模板'),
    description: bomMarketplaceText(
      'Role template for evidence-backed drawing material standardization.',
      '用于证据化图纸物料标准化的岗位助手模板。'
    )
  },
  [BOM_QUOTATION_ENGINEER_TEMPLATE_KEY]: {
    displayName: bomMarketplaceText('Quotation Engineer Assistant Template', '报价工程助手模板'),
    description: bomMarketplaceText(
      'Role template for customer contract intake, product configuration, costing, and quotation output.',
      '用于客户合同接入、产品配置、成本核算和报价输出的岗位助手模板。'
    )
  },
  [BOM_FULL_PROCESS_QUOTATION_TEMPLATE_KEY]: {
    displayName: bomMarketplaceText('Full Process Quotation Assistant Template', '全流程报价助手模板'),
    description: bomMarketplaceText(
      'End-to-end template from technical agreement and contract extraction through PBOM review, quotation, and formal PBOM snapshot generation.',
      '从技术协议和合同提取开始，串联 PBOM 复核、报价与正式 PBOM 快照生成的全流程模板。'
    )
  },
  [BOM_MASTER_DATA_GOVERNANCE_TEMPLATE_KEY]: {
    displayName: bomMarketplaceText('Master Data Governance Assistant Template', '主数据治理助手模板'),
    description: bomMarketplaceText(
      'Role template for governed maintenance of standard PBOM, Super BOM, material master, and material ontology.',
      '用于治理标准 PBOM、超级 BOM、物料主数据和物料本体的岗位助手模板。'
    )
  },
  [BOM_AUTONOMOUS_QUICK_QUOTATION_TEMPLATE_KEY]: {
    displayName: bomMarketplaceText('Autonomous Quick Quotation Assistant Template', '全自动快速报价助手模板'),
    description: bomMarketplaceText(
      'Independent backend Agent template from customer attachments to delivered quotation Excel.',
      '从客户附件到交付 Excel 报价单的独立后端 Agent 模板。'
    )
  },
  [BOM_AUTONOMOUS_DRAWING_MATERIAL_TEMPLATE_KEY]: {
    displayName: bomMarketplaceText('Autonomous Drawing Material Assistant Template', '全自动图纸物料标准化助手模板'),
    description: bomMarketplaceText(
      'Independent backend Agent template for evidence-backed multi-drawing standardization.',
      '用于多图纸证据化标准化的独立后端 Agent 模板。'
    )
  },
}

export function localizeBomMarketplaceContents(
  contents: PluginMarketplaceContribution[]
): PluginMarketplaceContribution[] {
  return contents.map((content) => {
    const localized = BOM_MARKETPLACE_CONTENT_I18N[content.name]
    return localized ? { ...content, ...localized } : content
  })
}
