import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { XpertTypeEnum } from '@xpert-ai/contracts'
import type { XpertTemplateContribution } from '@xpert-ai/plugin-sdk'
import {
  BOM_AUTONOMOUS_DRAWING_MATERIAL_FEATURE,
  BOM_AUTONOMOUS_QUICK_QUOTATION_FEATURE,
  BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_FEATURE,
  BOM_CONTRACT_PRODUCT_MATCH_CAPABILITY,
  BOM_DOCUMENT_INTAKE_APP_KEY,
  BOM_DOCUMENT_INTAKE_FEATURE,
  BOM_DOCUMENT_INTAKE_PLUGIN_NAME,
  BOM_DRAWING_MATERIAL_FEATURE,
  BOM_MATERIAL_MASTER_ADMIN_FEATURE,
  BOM_MATERIAL_ONTOLOGY_GOVERNANCE_FEATURE,
  BOM_PBOM_LIBRARY_FEATURE,
  BOM_PRODUCT_PROFILE_USE_FEATURE,
  BOM_QUICK_QUOTATION_FEATURE,
  BOM_QUICK_QUOTATION_SOURCE_FEATURE,
  BOM_REFERENCE_LIBRARY_USE_FEATURE,
  BOM_REVIEW_WORKBENCH_CAPABILITY,
  BOM_SUPER_BOM_LIBRARY_FEATURE,
  bomArtifactSlug
} from './constants'

export const BOM_MATERIAL_ENGINEER_TEMPLATE_KEY = bomArtifactSlug('material-engineer-assistant')
export const BOM_QUOTATION_ENGINEER_TEMPLATE_KEY = bomArtifactSlug('quotation-engineer-assistant')
export const BOM_FULL_PROCESS_QUOTATION_TEMPLATE_KEY = bomArtifactSlug('full-process-quotation-assistant')
export const BOM_MASTER_DATA_GOVERNANCE_TEMPLATE_KEY = bomArtifactSlug('master-data-governance-assistant')
export const BOM_AUTONOMOUS_QUICK_QUOTATION_TEMPLATE_KEY = bomArtifactSlug('autonomous-quick-quotation-assistant')
export const BOM_AUTONOMOUS_DRAWING_MATERIAL_TEMPLATE_KEY = bomArtifactSlug('autonomous-drawing-material-assistant')

// The role templates deliberately reuse the existing source filenames.
// The legacy contract-intake DSL is extended as the full-process quotation template.
const BOM_MATERIAL_ENGINEER_TEMPLATE_FILE = 'xpert-bom-drawing-material-assistant.yaml'
const BOM_QUOTATION_ENGINEER_TEMPLATE_FILE = 'xpert-bom-quick-quotation-assistant.yaml'
const BOM_FULL_PROCESS_QUOTATION_TEMPLATE_FILE = 'xpert-bom-assistant.yaml'
const BOM_MASTER_DATA_GOVERNANCE_TEMPLATE_FILE = 'xpert-bom-admin-assistant.yaml'
const BOM_AUTONOMOUS_QUICK_QUOTATION_TEMPLATE_FILE = 'xpert-bom-autonomous-quick-quotation-assistant.yaml'
const BOM_AUTONOMOUS_DRAWING_MATERIAL_TEMPLATE_FILE = 'xpert-bom-autonomous-drawing-material-assistant.yaml'

function getTemplateCandidates(templateFile: string) {
  const runtimeDir = typeof __dirname === 'string' ? __dirname : process.cwd()

  return [
    join(runtimeDir, '..', templateFile),
    join(runtimeDir, templateFile),
    join(process.cwd(), 'manufacturing/bom/src', templateFile),
    join(process.cwd(), 'dist/manufacturing/bom', templateFile)
  ]
}

function readTemplateDsl(templateFile: string) {
  const candidates = getTemplateCandidates(templateFile)
  const templatePath = candidates.find((candidate) => existsSync(candidate))

  if (!templatePath) {
    throw new Error(`BOM xpert DSL template file not found: ${templateFile}; searched ${candidates.join(', ')}`)
  }

  return readFileSync(templatePath, 'utf8')
}

const roleTemplateDefaults = {
  assistantKind: 'business-assistant',
  managedBy: 'data-xpert'
} as const

type BomAssistantAvatar = NonNullable<XpertTemplateContribution['avatar']>

const BOM_MATERIAL_ENGINEER_AVATAR = {
  emoji: {
    id: 'hammer_and_wrench',
    colons: ':hammer_and_wrench:',
    unified: '1F6E0-FE0F'
  },
  background: 'rgba(219, 234, 254, 0.8)'
} satisfies BomAssistantAvatar

const BOM_QUOTATION_ENGINEER_AVATAR = {
  emoji: {
    id: 'abacus',
    colons: ':abacus:',
    unified: '1F9EE'
  },
  background: 'rgba(220, 252, 231, 0.8)'
} satisfies BomAssistantAvatar

const BOM_FULL_PROCESS_QUOTATION_AVATAR = {
  emoji: {
    id: 'clipboard',
    colons: ':clipboard:',
    unified: '1F4CB'
  },
  background: 'rgba(255, 237, 213, 0.8)'
} satisfies BomAssistantAvatar

const BOM_MASTER_DATA_GOVERNANCE_AVATAR = {
  emoji: {
    id: 'card_file_box',
    colons: ':card_file_box:',
    unified: '1F5C3-FE0F'
  },
  background: 'rgba(237, 233, 254, 0.8)'
} satisfies BomAssistantAvatar

const BOM_AUTONOMOUS_QUICK_QUOTATION_AVATAR = {
  emoji: {
    id: 'zap',
    colons: ':zap:',
    unified: '26A1'
  },
  background: 'rgba(254, 249, 195, 0.8)'
} satisfies BomAssistantAvatar

const BOM_AUTONOMOUS_DRAWING_MATERIAL_AVATAR = {
  emoji: {
    id: 'triangular_ruler',
    colons: ':triangular_ruler:',
    unified: '1F4D0'
  },
  background: 'rgba(226, 232, 240, 0.8)'
} satisfies BomAssistantAvatar

export const bomDocumentIntakeTemplates: XpertTemplateContribution[] = [
  {
    key: BOM_MATERIAL_ENGINEER_TEMPLATE_KEY,
    name: 'BOM Material Engineer Assistant',
    title: '物料工程助手',
    description: '面向图纸物料识别、证据化特性抽取和物料标准化的岗位助手模板。',
    category: 'BOM',
    type: XpertTypeEnum.Agent,
    avatar: BOM_MATERIAL_ENGINEER_AVATAR,
    targetApps: ['data-xpert'],
    targetAppMeta: {
      'data-xpert': {
        types: ['business-assistant'],
        capabilities: [
          BOM_DRAWING_MATERIAL_FEATURE,
          BOM_PRODUCT_PROFILE_USE_FEATURE
        ],
        requiredPlugins: [BOM_DOCUMENT_INTAKE_PLUGIN_NAME],
        defaultConfig: {
          ...roleTemplateDefaults,
          businessDomain: 'material-engineering'
        }
      }
    },
    dslContent: readTemplateDsl(BOM_MATERIAL_ENGINEER_TEMPLATE_FILE),
    order: 10,
    default: false,
    startPrompts: [
      '请解析这些工程图纸，按类别属性清单保存可追溯的物料观察值并完成标准化候选。',
      '请检查这批图纸物料标准化结果中的冲突、缺失属性和待人工复核项。',
      '请核对图纸识别出的物料属性与企业产品画像中的只读上下文是否一致。',
      '请检查图纸物料观察值的证据、单位归一化和本体属性映射是否完整。'
    ],
    releaseNotes: '物料工程师模板专注于图纸物料识别、证据抽取和标准化。',
    xpertName: '物料工程助手'
  },
  {
    key: BOM_QUOTATION_ENGINEER_TEMPLATE_KEY,
    name: 'BOM Quotation Engineer Assistant',
    title: '报价工程助手',
    description: '面向客户合同接入、需求证据复核、产品配置、标准 PBOM 匹配、成本核算和报价版本输出的岗位助手模板。',
    category: 'BOM',
    type: XpertTypeEnum.Agent,
    avatar: BOM_QUOTATION_ENGINEER_AVATAR,
    targetApps: ['data-xpert'],
    targetAppMeta: {
      'data-xpert': {
        types: ['business-assistant'],
        capabilities: [
          BOM_DOCUMENT_INTAKE_FEATURE,
          BOM_CONTRACT_PRODUCT_MATCH_CAPABILITY,
          BOM_REFERENCE_LIBRARY_USE_FEATURE,
          BOM_PRODUCT_PROFILE_USE_FEATURE,
          BOM_QUICK_QUOTATION_FEATURE,
          BOM_QUICK_QUOTATION_SOURCE_FEATURE
        ],
        requiredPlugins: [BOM_DOCUMENT_INTAKE_PLUGIN_NAME],
        defaultConfig: {
          ...roleTemplateDefaults,
          businessDomain: 'quotation-engineering'
        }
      }
    },
    dslContent: readTemplateDsl(BOM_QUOTATION_ENGINEER_TEMPLATE_FILE),
    order: 20,
    default: false,
    startPrompts: [
      '请解析这个客户合同包，保存产品行和技术差异，并说明需要报价确认的事项。',
      '请检查当前快速报价项目的产品配置、来源候选和缺失的必填特征。',
      '请解释标准 PBOM 候选的匹配差异、得分和阻断原因。',
      '请检查技术 BOM、物料价格匹配、相似物料估价和报价版本生成前的阻断项。'
    ],
    releaseNotes: '按报价工程师岗位整合合同接入、快速报价和报价来源抽取能力。',
    xpertName: '报价工程助手'
  },
  {
    key: BOM_FULL_PROCESS_QUOTATION_TEMPLATE_KEY,
    name: 'BOM Full Process Quotation Assistant',
    title: '全流程报价助手',
    description: '继承合同提取流程，串联技术协议比对、合同解析、标准 PBOM 匹配、BOM 复核、成本报价和正式 PBOM 快照生成。',
    category: 'BOM',
    type: XpertTypeEnum.Agent,
    avatar: BOM_FULL_PROCESS_QUOTATION_AVATAR,
    targetApps: ['data-xpert'],
    targetAppMeta: {
      'data-xpert': {
        types: ['business-assistant'],
        capabilities: [
          BOM_DOCUMENT_INTAKE_FEATURE,
          BOM_CONTRACT_PRODUCT_MATCH_CAPABILITY,
          BOM_REFERENCE_LIBRARY_USE_FEATURE,
          BOM_PRODUCT_PROFILE_USE_FEATURE,
          BOM_REVIEW_WORKBENCH_CAPABILITY,
          BOM_QUICK_QUOTATION_FEATURE,
          BOM_QUICK_QUOTATION_SOURCE_FEATURE
        ],
        requiredPlugins: [BOM_DOCUMENT_INTAKE_PLUGIN_NAME],
        defaultConfig: {
          ...roleTemplateDefaults,
          businessDomain: 'full-process-quotation'
        }
      }
    },
    dslContent: readTemplateDsl(BOM_FULL_PROCESS_QUOTATION_TEMPLATE_FILE),
    order: 25,
    default: false,
    startPrompts: [
      '请从这批技术协议、合同和图纸开始，完成合同提取、差异比对和标准 PBOM 匹配。',
      '请检查当前合同每个产品行的技术协议证据、PBOM 候选和待人工确认项。',
      '请在已接受 PBOM 匹配的基础上生成正式 PBOM 快照，并继续准备快速报价。',
      '请检查当前全流程报价在技术 BOM、物料定价、成本或报价阶段的阻断项。'
    ],
    releaseNotes: '新增继承合同提取链路并同时展示 BOM 审核台与快速报价工作台的全流程报价模板。',
    xpertName: '全流程报价助手'
  },
  {
    key: BOM_MASTER_DATA_GOVERNANCE_TEMPLATE_KEY,
    name: 'BOM Master Data Governance Assistant',
    title: '主数据治理助手',
    description: '面向标准 PBOM、超级 BOM、物料主数据和企业物料本体治理的岗位助手模板。',
    category: 'BOM',
    type: XpertTypeEnum.Agent,
    avatar: BOM_MASTER_DATA_GOVERNANCE_AVATAR,
    targetApps: ['data-xpert'],
    targetAppMeta: {
      'data-xpert': {
        types: ['business-assistant'],
        capabilities: [
          BOM_REFERENCE_LIBRARY_USE_FEATURE,
          BOM_PRODUCT_PROFILE_USE_FEATURE,
          BOM_PBOM_LIBRARY_FEATURE,
          BOM_SUPER_BOM_LIBRARY_FEATURE,
          BOM_MATERIAL_MASTER_ADMIN_FEATURE,
          BOM_MATERIAL_ONTOLOGY_GOVERNANCE_FEATURE
        ],
        requiredPlugins: [BOM_DOCUMENT_INTAKE_PLUGIN_NAME],
        defaultConfig: {
          ...roleTemplateDefaults,
          businessDomain: BOM_DOCUMENT_INTAKE_APP_KEY
        }
      }
    },
    dslContent: readTemplateDsl(BOM_MASTER_DATA_GOVERNANCE_TEMPLATE_FILE),
    order: 30,
    default: false,
    startPrompts: [
      '请维护标准 PBOM 或超级 BOM，并检查版本、结构和发布门禁。',
      '请检查标准 PBOM 与超级 BOM 版本之间的绑定和结构角色映射。',
      '请维护物料主数据和企业物料本体，处理分类、属性、同义词、来源映射与重复物料。',
      '请检查物料主数据、本体映射和索引状态中的待治理问题。'
    ],
    releaseNotes: '将原管理助手明确收敛为主数据治理岗位模板。',
    xpertName: '主数据治理助手'
  },
  {
    key: BOM_AUTONOMOUS_QUICK_QUOTATION_TEMPLATE_KEY,
    name: 'BOM Autonomous Quick Quotation Assistant',
    title: '全自动快速报价助手',
    description: '可从助手模板界面初始化，由后台 Worker 独立运行从聊天附件建项到锁定并发送 Excel 报价单的全自动助手。',
    category: 'BOM 自动化',
    type: XpertTypeEnum.Agent,
    avatar: BOM_AUTONOMOUS_QUICK_QUOTATION_AVATAR,
    targetApps: ['data-xpert'],
    targetAppMeta: {
      'data-xpert': {
        types: ['business-assistant'],
        capabilities: [
          BOM_AUTONOMOUS_QUICK_QUOTATION_FEATURE,
          BOM_QUICK_QUOTATION_FEATURE,
          BOM_PRODUCT_PROFILE_USE_FEATURE,
          BOM_DRAWING_MATERIAL_FEATURE,
          BOM_AUTONOMOUS_QUICK_QUOTATION_SOURCE_FEATURE
        ],
        requiredPlugins: [BOM_DOCUMENT_INTAKE_PLUGIN_NAME],
        defaultConfig: {
          ...roleTemplateDefaults,
          businessDomain: 'autonomous-quick-quotation'
        }
      }
    },
    dslContent: readTemplateDsl(BOM_AUTONOMOUS_QUICK_QUOTATION_TEMPLATE_FILE),
    order: 40,
    default: false,
    startPrompts: [
      '请根据这些附件做快速报价，完成后把报价单 Excel 发给我。',
      '请为这个客户需求新建快速报价项目，并自动完成到 Excel 报价单。',
      '请继续这个快速报价项目，处理所有无冲突候选并输出正式报价单 Excel。',
      '请检查这个快速报价为什么被阻断，并列出缺失证据或未定价物料。'
    ],
    releaseNotes: '保留可从界面初始化的全自动后端快速报价 Assistant 模板。',
    xpertName: '全自动快速报价助手'
  },
  {
    key: BOM_AUTONOMOUS_DRAWING_MATERIAL_TEMPLATE_KEY,
    name: 'BOM Autonomous Drawing Material Assistant',
    title: '全自动图纸物料标准化助手',
    description: '可从助手模板界面初始化，由后台 Worker 独立运行附件持久化、图纸分类、证据观察、归一化和规则校验的全自动助手。',
    category: 'BOM 自动化',
    type: XpertTypeEnum.Agent,
    avatar: BOM_AUTONOMOUS_DRAWING_MATERIAL_AVATAR,
    targetApps: ['data-xpert'],
    targetAppMeta: {
      'data-xpert': {
        types: ['business-assistant'],
        capabilities: [BOM_AUTONOMOUS_DRAWING_MATERIAL_FEATURE, BOM_DRAWING_MATERIAL_FEATURE],
        requiredPlugins: [BOM_DOCUMENT_INTAKE_PLUGIN_NAME],
        defaultConfig: {
          ...roleTemplateDefaults,
          businessDomain: 'autonomous-drawing-material'
        }
      }
    },
    dslContent: readTemplateDsl(BOM_AUTONOMOUS_DRAWING_MATERIAL_TEMPLATE_FILE),
    order: 50,
    default: false,
    startPrompts: [
      '请自动标准化这些图纸附件，全部完成后统一告诉我结果。',
      '请提取这些工程图中的物料特性并完成归一化校验。',
      '请预检并导入这个画像 Excel，生成并校验草稿，保留人工发布。',
      '请检查这批图纸标准化中需要人工复核的问题。'
    ],
    releaseNotes: '保留可从界面初始化的全自动图纸标准化 Assistant 模板。',
    xpertName: '全自动图纸物料标准化助手'
  }
]
