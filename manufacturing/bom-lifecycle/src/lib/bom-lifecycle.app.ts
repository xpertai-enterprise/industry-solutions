import type { PluginMarketplaceContribution } from '@xpert-ai/contracts'
import { BOM_LIFECYCLE_APP_ROLES } from './app-roles'
import { BOM_LIFECYCLE_AGENT_KEYS, BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS } from './assistant/assistant-role.constants'
import {
  salesInquiryCoordinatorRole,
  inquiryEngineerRole,
  bomEngineerRole,
  commercialEngineerRole,
  fulfillmentCoordinatorRole
} from './assistant/roles'
import { BOM_PROJECT_TYPES } from './project-type'
import { BOM_LIFECYCLE_PROJECT_PIPELINES } from './sop-pipeline/directory'
import { LIFECYCLE_FLOW_ICON } from './ui/module-icons'

/** Portable App identity; installed resource IDs belong to the host. */
export const BOM_LIFECYCLE_APP_KEY = 'bom-lifecycle'

const businessRoleDefinitions = [
  salesInquiryCoordinatorRole,
  inquiryEngineerRole,
  bomEngineerRole,
  commercialEngineerRole,
  fulfillmentCoordinatorRole
]

export const bomLifecycleApp = {
  type: 'app',
  name: BOM_LIFECYCLE_APP_KEY,
  displayName: { en_US: 'BOM Lifecycle', zh_Hans: 'BOM 全生命周期' },
  description: {
    en_US: 'Coordinate requirements, BOM engineering, quotations, fulfillment and native platform SOPs through nine governed role Assistants and workbenches.',
    zh_Hans: '通过九套受控角色助手、工作台与平台原生 SOP，协同处理需求、BOM 工程、报价和合同履约。'
  },
  icon: LIFECYCLE_FLOW_ICON,
  color: '#0F766E',
  tags: ['manufacturing', 'bom', 'contract', 'engineering'],
  projectTypes: [...BOM_PROJECT_TYPES],
  projectPipelines: BOM_LIFECYCLE_PROJECT_PIPELINES,
  appRoles: BOM_LIFECYCLE_APP_ROLES,
  appConfig: {
    scope: 'organization',
    pluginDependencies: [{ pluginName: '@xpert-ai/plugin-loop-guard' }],
    systemIntegrations: [
      {
        kind: 'integration',
        key: 'baiduOcr',
        provider: 'baidu-ocr',
        optional: true,
        label: { en_US: 'Baidu OCR Integration', zh_Hans: 'Baidu OCR 文档识别' },
        description: {
          en_US: 'Optional OCR connection for scanned contracts and complex drawings; falls back to platform default parsing.',
          zh_Hans: '用于扫描合同与复杂图纸的增强 OCR 解析；未配置时自动使用平台默认解析。'
        }
      }
    ],
    organizationSetup: [
      {
        kind: 'approvers',
        key: 'approve_bom_change',
        label: { en_US: 'BOM Change Approvers', zh_Hans: 'BOM 变更审批人' },
        projectRoles: ['owner', 'manager'],
        defaultProjectRoles: ['owner', 'manager']
      },
      {
        kind: 'approvers',
        key: 'approve_technical_bom',
        label: { en_US: 'Technical BOM Approvers', zh_Hans: '技术 BOM 基线审批人' },
        projectRoles: ['owner', 'manager'],
        defaultProjectRoles: ['owner', 'manager']
      },
      {
        kind: 'approvers',
        key: 'approve_quotation_and_release',
        label: { en_US: 'Quotation & Release Approvers', zh_Hans: '报价与报产放行审批人' },
        projectRoles: ['owner', 'manager'],
        defaultProjectRoles: ['owner', 'manager']
      },
      {
        kind: 'approvers',
        key: 'approve_inquiry_agreement',
        label: { en_US: 'Inquiry Agreement Approvers', zh_Hans: '技术协议审批人' },
        projectRoles: ['owner', 'manager'],
        defaultProjectRoles: ['owner', 'manager']
      },
      {
        kind: 'approvers',
        key: 'approve_notice_change',
        label: { en_US: 'Technical Notice Approvers', zh_Hans: '技术通知单变更审批人' },
        projectRoles: ['owner', 'manager'],
        defaultProjectRoles: ['owner', 'manager']
      },
      {
        kind: 'members',
        key: 'rule_publishers',
        label: { en_US: 'Rule Publishers (Optional)', zh_Hans: '应用规则发布人（可选）' },
        optional: true
      }
    ],
    assistantTemplateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.orchestrator,
    assistantSuite: {
      version: '3',
      coordinatorAgentKey: BOM_LIFECYCLE_AGENT_KEYS.orchestrator,
      coordinatorRoleKeys: businessRoleDefinitions.map((role) => role.role),
      roles: businessRoleDefinitions.map((role) => ({
        key: role.role,
        templateKey: role.key,
        primaryAgentKey: role.agentKey,
        title: { en_US: role.name, zh_Hans: role.title }
      })),
      standaloneAssistants: [
        {
          key: 'base_data_administrator',
          templateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.baseDataAdministrator,
          primaryAgentKey: BOM_LIFECYCLE_AGENT_KEYS.baseDataAdministrator,
          title: { en_US: 'Base Data Administrator', zh_Hans: '基础数据管理员' }
        },
        {
          key: 'case_operations_manager',
          templateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.caseOperationsManager,
          primaryAgentKey: BOM_LIFECYCLE_AGENT_KEYS.caseOperationsManager,
          title: { en_US: 'Case Operations Manager', zh_Hans: 'Case 运营主管' }
        },
        {
          key: 'operations_executive_analyst',
          templateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.operationsExecutiveAnalyst,
          primaryAgentKey: BOM_LIFECYCLE_AGENT_KEYS.operationsExecutiveAnalyst,
          title: { en_US: 'Operations Executive Analyst', zh_Hans: '运营分析专员' }
        }
      ]
    },
    workspace: {
      mode: 'dedicated',
      name: { en_US: 'BOM Lifecycle Workspace', zh_Hans: 'BOM 全生命周期工作空间' },
      description: {
        en_US: 'Dedicated private application workspace hosting the coordinator, five business role Assistants and three standalone governance and operations Assistants.',
        zh_Hans: '专用的私有应用工作空间，承载全流程协同助手、五个专业业务助手及三个独立治理与运营助手。'
      },
      sharing: 'private'
    },
    // The domain provisioner owns private four-layer KBs, metadata and restricted
    // retrieval bindings. Generic App KB creation cannot reproduce that contract.
    knowledgebases: [],
    modelRequirements: { primary: true },
    presentation: {
      tagline: {
        en_US: 'From source requirements to a reviewed BOM, governed fulfillment and native SOP delivery',
        zh_Hans: '从原始需求到可复核 BOM，贯通原生 SOP 与合同履约'
      },
      longDescription: {
        en_US: 'Extract product requirements, compare standard BOMs and material candidates, review component changes, and coordinate quotations and fulfillment. Setup creates a dedicated private workspace and nine governed Assistants: a coordinator connected to five business roles, plus independent base data administration, Case operations management, and operations analytics Assistants. Four native platform SOP pipelines run on sop_delivery projects alongside existing BOM Case projects.',
        zh_Hans: '提取产品需求，对比标准 BOM 与候选物料，复核组件变更，协同报价与合同履约。应用初始化创建专用私有工作空间及九个受控助手：全流程协同助手连接五个专业业务助手，另设独立的基础数据管理员、Case 运营主管与运营分析专员。平台原生四套 SOP 流水线运行在 sop_delivery 项目类型中，与现有 BOM Case 项目并行。'
      },
      developer: 'XpertAI Team',
      features: [
        {
          key: 'document-bom',
          title: { en_US: 'Contract and order BOM workbench', zh_Hans: '合同/订单 BOM 工作台' },
          description: {
            en_US: 'Extract product features with source evidence and review each product independently.',
            zh_Hans: '带原文证据提取产品特征，按产品独立复核与推进。'
          }
        },
        {
          key: 'candidate-comparison',
          title: { en_US: 'BOM and material comparison', zh_Hans: 'BOM 与物料候选对照' },
          description: {
            en_US: 'Compare features, structural evidence and constraints before adopting a reference or replacement.',
            zh_Hans: '对比特征、结构证据和工程约束，再采用参考 BOM 或替代物料。'
          }
        },
        {
          key: 'role-coordination',
          title: { en_US: 'Independent business role Assistants', zh_Hans: '专业角色协同与权限矩阵' },
          description: {
            en_US: 'Connect sales intake, technical intake, BOM engineering, commercial engineering and fulfillment to one read-only coordinator with nine explicit app roles.',
            zh_Hans: '由只读全流程助手协调销售征询、技术征询、BOM 工程、询报价和合同履约五个专业助手，九套角色均执行显式权限矩阵。'
          }
        },
        {
          key: 'native-sops',
          title: { en_US: 'Native platform SOP delivery', zh_Hans: '平台原生 SOP 编排' },
          description: {
            en_US: 'Run four platform-authored SOP pipelines with human approval gates and folded receipts on sop_delivery projects.',
            zh_Hans: '在 sop_delivery 项目中运行四套平台原生 SOP 流水线，内置人工审批门禁与折叠回执。'
          }
        },
        {
          key: 'master-data-administration',
          title: { en_US: 'Independent governance and operations Assistants', zh_Hans: '独立治理与运营助手' },
          description: {
            en_US: 'Prepare knowledge, Super BOMs, PBOMs, catalogs, prices and substitution rules alongside isolated Case operations and analytics Assistants.',
            zh_Hans: '通过独立的基础数据管理员维护主数据与知识库，并通过隔离的运营主管与分析专员管理队列、SLA 与指标。'
          }
        },
        {
          key: 'governed-review',
          title: { en_US: 'Reviewable decisions', zh_Hans: '可追溯的审核决策' },
          description: {
            en_US: 'Preserve evidence, revisions, in-app reminders and human review boundaries for changes and new-material requests.',
            zh_Hans: '保留变更与新物料申请的证据、版本、站内提醒和人工审核边界。'
          }
        }
      ],
      useCases: [
        { en_US: 'Automotive component contracts and orders', zh_Hans: '汽车零部件合同与订单处理' },
        { en_US: 'Component replacement and engineering change review', zh_Hans: '替代选型与工程变更复核' },
        { en_US: 'Cross-role quotation, SOP delivery and fulfillment coordination', zh_Hans: '跨角色报价、SOP 交付与履约协同' }
      ],
      dataScope: {
        en_US: 'New application workspaces default to private scope. Business roles, Case document scope, runtime capability ceilings and domain review permissions remain enforced.',
        zh_Hans: '新应用工作空间默认私有。业务角色、Case 资料范围、运行时能力上限与领域审核权限持续生效。'
      },
      initializationSummary: {
        en_US: 'Create the dedicated private workspace, publish five business role Assistants and three standalone governance and operations Assistants, then publish the read-only coordinator connected to the five business roles.',
        zh_Hans: '创建专用私有工作空间，发布五个业务助手及三个独立治理与运营助手，再发布连接五个业务角色的只读全流程协同助手。'
      },
      initializationSteps: [
        { en_US: 'Check the organization LLM prerequisite and plugin dependencies', zh_Hans: '检查组织可用大模型与插件依赖' },
        { en_US: 'Create the dedicated private workspace', zh_Hans: '创建专用私有工作空间' },
        { en_US: 'Configure approvers and optional Baidu OCR connection', zh_Hans: '配置审批人及可选 Baidu OCR 连接' },
        { en_US: 'Install and publish five business role Assistants', zh_Hans: '安装并发布五个专业业务助手' },
        { en_US: 'Install and publish three standalone governance and operations Assistants', zh_Hans: '安装并发布三个独立治理与运营助手' },
        { en_US: 'Connect the five business roles and publish the coordinator', zh_Hans: '连接五个业务角色并发布全流程协同助手' }
      ]
    },
    entry: { type: 'assistant-chat' }
  }
} satisfies PluginMarketplaceContribution
