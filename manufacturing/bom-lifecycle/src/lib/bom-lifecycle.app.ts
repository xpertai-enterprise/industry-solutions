import { BOM_CASE_PROJECT_PROVIDER } from './project-type'
import type { PluginMarketplaceContribution } from '@xpert-ai/contracts'
import { BOM_LIFECYCLE_AGENT_KEYS, BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS } from './assistant/assistant-role.constants'
import {
  salesInquiryCoordinatorRole,
  inquiryEngineerRole,
  bomEngineerRole,
  commercialEngineerRole,
  fulfillmentCoordinatorRole
} from './assistant/roles'
import { LIFECYCLE_FLOW_ICON } from './ui/module-icons'

/** Portable App identity; installed resource IDs belong to the host. */
export const BOM_LIFECYCLE_APP_KEY = 'bom-lifecycle'

export const bomLifecycleApp = {
  type: 'app',
  name: BOM_LIFECYCLE_APP_KEY,
  displayName: { en_US: 'BOM Lifecycle', zh_Hans: 'BOM 全生命周期' },
  description: {
    en_US: 'Coordinate requirements, BOM engineering, quotations and fulfillment through governed role Assistants and workbenches.',
    zh_Hans: '通过专业角色助手与受控工作台，协同处理需求、BOM 工程、报价和合同履约。'
  },
  icon: LIFECYCLE_FLOW_ICON,
  color: '#0F766E',
  tags: ['manufacturing', 'bom', 'contract', 'engineering'],
  projectTypes: [{ key: 'case', title: { en_US: 'BOM Case', zh_Hans: 'BOM Case' },
    binding: { kind: 'entity', providerKey: BOM_CASE_PROJECT_PROVIDER } }],
  appConfig: {
    scope: 'organization',
    assistantTemplateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.orchestrator,
    assistantSuite: {
      version: '2',
      coordinatorAgentKey: BOM_LIFECYCLE_AGENT_KEYS.orchestrator,
      roles: [
        salesInquiryCoordinatorRole,
        inquiryEngineerRole,
        bomEngineerRole,
        commercialEngineerRole,
        fulfillmentCoordinatorRole
      ].map((role) => ({
        key: role.role,
        templateKey: role.key,
        primaryAgentKey: role.agentKey,
        title: { en_US: role.name, zh_Hans: role.title }
      })),
      standaloneAssistants: [{
        key: 'base_data_administrator',
        templateKey: BOM_LIFECYCLE_ASSISTANT_TEMPLATE_KEYS.baseDataAdministrator,
        primaryAgentKey: BOM_LIFECYCLE_AGENT_KEYS.baseDataAdministrator,
        title: { en_US: 'Base Data Administrator', zh_Hans: '基础数据管理员' }
      }]
    },
    workspace: {
      mode: 'dedicated',
      name: { en_US: 'BOM Lifecycle Workspace', zh_Hans: 'BOM 全生命周期工作空间' },
      description: {
        en_US: 'Organization workspace for the BOM coordinator, five business role Assistants and an independent base data administrator.',
        zh_Hans: '组织内共享的 BOM 工作空间，承载全流程协同助手、五个专业业务助手和独立的基础数据管理员。'
      },
      sharing: 'organization'
    },
    // The domain provisioner owns private four-layer KBs, metadata and restricted
    // retrieval bindings. Generic App KB creation cannot reproduce that contract.
    knowledgebases: [],
    modelRequirements: { primary: true },
    presentation: {
      tagline: {
        en_US: 'From source requirements to a reviewed BOM and governed fulfillment',
        zh_Hans: '从原始需求到可复核 BOM，协同推进合同履约'
      },
      longDescription: {
        en_US: 'Extract product requirements, compare standard BOMs and material candidates, review component changes, and coordinate quotations and fulfillment. Setup creates a dedicated workspace and seven Assistants: a coordinator connected to five business roles, plus an independent base data administrator. Missing knowledge and built-in rules are prepared on first use. Administrators prepare business master data and external connections.',
        zh_Hans: '提取产品需求，对比标准 BOM 与候选物料，复核组件变更，协同报价与合同履约。应用初始化创建专用工作空间及七个助手：全流程协同助手连接五个专业业务助手，基础数据管理员独立使用。首次使用时自动补齐缺失的知识库和内置规则；业务基础数据与外部连接由管理员准备。'
      },
      developer: 'XpertAI Team',
      screenshots: ['./assets/brand/bom-lifecycle-overview-zh-v1.png'],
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
          title: { en_US: 'Independent business role Assistants', zh_Hans: '专业角色协同' },
          description: {
            en_US: 'Connect sales intake, technical intake, BOM engineering, commercial engineering and fulfillment to one coordinator.',
            zh_Hans: '由全流程助手协调销售征询、技术征询、BOM 工程、询报价和合同履约五个专业助手。'
          }
        },
        {
          key: 'master-data-administration',
          title: { en_US: 'Independent base data administrator', zh_Hans: '独立的基础数据管理员' },
          description: {
            en_US: 'Prepare knowledge, Super BOMs, PBOMs, material catalogs, prices and substitution rules through the administrator Assistant.',
            zh_Hans: '通过基础数据管理员准备知识库、超级 BOM、PBOM、物料目录、价格和替代规则。'
          }
        },
        {
          key: 'governed-review',
          title: { en_US: 'Reviewable decisions', zh_Hans: '可追溯的审核决策' },
          description: {
            en_US: 'Preserve evidence, revisions and human review boundaries for changes and new-material requests.',
            zh_Hans: '保留变更与新物料申请的证据、版本和人工审核边界。'
          }
        }
      ],
      useCases: [
        { en_US: 'Automotive component contracts and orders', zh_Hans: '汽车零部件合同与订单处理' },
        { en_US: 'Component replacement and engineering change review', zh_Hans: '替代选型与工程变更复核' },
        { en_US: 'Cross-role quotation and fulfillment coordination', zh_Hans: '跨角色报价与履约协同' }
      ],
      dataScope: {
        en_US: 'The workspace is shared within the current organization. Business roles, Case document scope and domain review permissions remain enforced.',
        zh_Hans: '工作空间在当前组织内共享；业务角色、Case 资料范围与领域审核权限继续生效。'
      },
      initializationSummary: {
        en_US: 'Create the workspace, publish five business role Assistants and an independent base data administrator, then publish the coordinator connected to the five business roles. Missing domain knowledge setup runs on first use; business master data remains administrator-managed.',
        zh_Hans: '创建工作空间，发布五个业务助手和独立的基础数据管理员，再发布连接五个业务角色的全流程协同助手。首次使用时自动补齐缺失的知识配置；业务基础数据由管理员准备。'
      },
      initializationSteps: [
        { en_US: 'Check the organization LLM prerequisite', zh_Hans: '检查组织可用大模型' },
        { en_US: 'Create the dedicated shared workspace', zh_Hans: '创建组织共享的专用工作空间' },
        { en_US: 'Install and publish five business role Assistants', zh_Hans: '安装并发布五个专业业务助手' },
        { en_US: 'Install and publish the independent base data administrator', zh_Hans: '安装并发布独立的基础数据管理员' },
        { en_US: 'Connect the roles and publish the coordinator', zh_Hans: '连接专业角色并发布全流程协同助手' }
      ]
    },
    entry: { type: 'assistant-chat' }
  }
} satisfies PluginMarketplaceContribution
