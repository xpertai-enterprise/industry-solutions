import type { ProjectPipelineDefinition } from '@xpert-ai/contracts'
import { BOM_SOP_PROJECT_TYPE } from '../project-type'

export const BOM_SOP_CONTRIBUTION_KEY = 'bom_sop' as const
export const BOM_SOP_SUBJECT_REF = 'bom_sop.subject@1' as const
export const BOM_SOP_EVIDENCE_REF = 'bom_sop.evidence@1' as const
export const BOM_SOP_IDENTITY_SCHEMA_REF = 'bom_sop.subject_identity@1' as const
export const BOM_SOP_HUMAN_ROLES = ['owner', 'manager'] as const
export const BOM_SOP_SERVICE_ROLE = 'bom_system' as const
export const BOM_SOP_SERVICE_SLOT = 'bom_system_slot' as const
export const BOM_SOP_SERVICE_SELECTION_KEY = 'bom-sop' as const

export type BomSopRoleKey =
  | 'sales_inquiry_coordinator'
  | 'inquiry_engineer'
  | 'bom_engineer'
  | 'commercial_engineer'
  | 'fulfillment_coordinator'

export interface BomSopText {
  en_US: string
  zh_Hans: string
}

export interface BomSopSlotSpec {
  slot: string
  roleKey: BomSopRoleKey
  label: BomSopText
}

export interface BomSopSpec {
  readonly sopKey: string
  readonly definitionKey: string
  readonly version: '1.0.0'
  readonly templateRef: string
  readonly title: BomSopText
  readonly description: BomSopText
  readonly assistantSlots: readonly BomSopSlotSpec[]
  readonly humanGates: readonly string[]
  readonly entryNodeKey: string
  readonly terminalOutcomes: readonly string[]
  readonly definition: Extract<ProjectPipelineDefinition, { executionAuthority: 'platform' }>
}

const t = (en_US: string, zh_Hans: string): BomSopText => ({ en_US, zh_Hans })

const ROLE_LABELS: Record<BomSopRoleKey, BomSopText> = {
  sales_inquiry_coordinator: t('Sales Inquiry Coordinator', '销售征询助手'),
  inquiry_engineer: t('Inquiry Engineer', '技术征询工程助手'),
  bom_engineer: t('BOM Engineer', 'BOM 工程助手'),
  commercial_engineer: t('Commercial Engineer', '询报价工程助手'),
  fulfillment_coordinator: t('Fulfillment Coordinator', '合同履约协同助手')
}

export const bomSopResultRef = (definitionKey: string, nodeKey: string) =>
  `${definitionKey}.${nodeKey}_result@1`

export const bomSopOperationRef = (definitionKey: string, nodeKey: string) =>
  `${definitionKey}.${nodeKey}@1`

export const bomSopPolicyRef = (definitionKey: string, nodeKey: string) =>
  `${definitionKey}.${nodeKey}@1`

const HOST_REQUIREMENTS = {
  protocol: 1,
  features: { 'pipeline.approval_assignments': 1 }
} as const

type PlatformDefinition = Extract<ProjectPipelineDefinition, { executionAuthority: 'platform' }>
type PlatformNode = PlatformDefinition['nodes'][number]
type PlatformEdge = PlatformDefinition['edges'][number]
type InputBinding =
  | { from: 'subject' }
  | { from: 'node_output'; nodeKey: string; port: string }

function buildWorkNode(
  definitionKey: string,
  opts: {
    key: string
    label: BomSopText
    stageKey: string
    laneKey: string
    executorSlot: string
    inputs: Record<string, InputBinding>
    foldIntoApproval?: string
  }
): PlatformNode {
  return {
    key: opts.key,
    label: opts.label,
    kind: 'work',
    stageKey: opts.stageKey,
    laneKey: opts.laneKey,
    executorSlot: opts.executorSlot,
    operationRef: bomSopOperationRef(definitionKey, opts.key),
    completionRef: 'platform.output-validated@1',
    inputBindings: opts.inputs,
    outputPorts: { result: bomSopResultRef(definitionKey, opts.key) },
    ...(opts.foldIntoApproval ? { presentation: { foldIntoApproval: opts.foldIntoApproval } } : {})
  }
}

function buildRouterNode(
  definitionKey: string,
  opts: {
    key: string
    label: BomSopText
    stageKey: string
    outcomes: string[]
    inputs: Record<string, InputBinding>
  }
): PlatformNode {
  return {
    key: opts.key,
    label: opts.label,
    kind: 'router',
    stageKey: opts.stageKey,
    policyRef: bomSopPolicyRef(definitionKey, opts.key),
    inputBindings: opts.inputs,
    outcomes: opts.outcomes,
    unmatched: 'block'
  }
}

function buildHumanGateNode(
  definitionKey: string,
  opts: {
    key: string
    label: BomSopText
    stageKey: string
    laneKey: string
    proposalNodeKey: string
    approveLabel: BomSopText
    rejectLabel?: BomSopText
  }
): PlatformNode {
  return {
    key: opts.key,
    label: opts.label,
    kind: 'human_gate',
    stageKey: opts.stageKey,
    laneKey: opts.laneKey,
    candidateRoleKey: opts.key,
    policyRef: bomSopPolicyRef(definitionKey, opts.key),
    inputBindings: {
      subject: { from: 'subject' },
      proposal: { from: 'node_output', nodeKey: opts.proposalNodeKey, port: 'result' }
    },
    outputPorts: { decision: 'platform.human-decision@1' },
    outcomes: ['approved', 'rejected'],
    outcomeLabels: {
      approved: opts.approveLabel,
      rejected: opts.rejectLabel ?? t('Reject for rework', '退回修订')
    }
  }
}

function buildFoldedReceiptNode(
  definitionKey: string,
  opts: {
    key: string
    label: BomSopText
    stageKey: string
    gateKey: string
    proposalNodeKey: string
  }
): PlatformNode {
  return buildWorkNode(definitionKey, {
    key: opts.key,
    label: opts.label,
    stageKey: opts.stageKey,
    laneKey: 'system_lane',
    executorSlot: BOM_SOP_SERVICE_SLOT,
    foldIntoApproval: opts.gateKey,
    inputs: {
      subject: { from: 'subject' },
      decision: { from: 'node_output', nodeKey: opts.gateKey, port: 'decision' },
      proposal: { from: 'node_output', nodeKey: opts.proposalNodeKey, port: 'result' }
    }
  })
}

function buildSopDefinition(opts: {
  key: string
  version: '1.0.0'
  title: BomSopText
  assistantSlots: readonly BomSopSlotSpec[]
  humanRoles: Array<{ key: string; label: BomSopText }>
  stages: Array<{ key: string; label: BomSopText; order: number }>
  nodes: PlatformNode[]
  edges: PlatformEdge[]
  entryNodeKey: string
  terminalOutcomes: string[]
}): PlatformDefinition {
  const roles: PlatformDefinition['roles'] = [
    ...opts.assistantSlots.map((slot) => ({ key: slot.roleKey, allowedKinds: ['assistant' as const] })),
    ...opts.humanRoles.map((role) => ({ key: role.key, allowedKinds: ['human' as const] })),
    { key: BOM_SOP_SERVICE_ROLE, allowedKinds: ['service' as const] }
  ]
  const lanes: PlatformDefinition['lanes'] = [
    ...opts.assistantSlots.map((slot, index) => ({
      key: `${slot.roleKey}_lane`,
      roleKey: slot.roleKey,
      label: slot.label,
      order: index
    })),
    ...opts.humanRoles.map((role, index) => ({
      key: `${role.key}_lane`,
      roleKey: role.key,
      label: role.label,
      order: opts.assistantSlots.length + index
    })),
    {
      key: 'system_lane',
      roleKey: BOM_SOP_SERVICE_ROLE,
      label: t('BOM SOP Receipt Service', 'BOM 流程受控回执'),
      order: opts.assistantSlots.length + opts.humanRoles.length
    }
  ]

  return {
    executionAuthority: 'platform',
    hostRequirements: { ...HOST_REQUIREMENTS, features: { ...HOST_REQUIREMENTS.features } },
    key: opts.key,
    version: opts.version,
    title: opts.title,
    projectTypes: [BOM_SOP_PROJECT_TYPE],
    subjectResolverRef: BOM_SOP_SUBJECT_REF,
    topology: { source: 'definition' },
    roles,
    lanes,
    stages: opts.stages,
    nodes: opts.nodes,
    edges: opts.edges,
    roundPolicy: {
      entryNodeKey: opts.entryNodeKey,
      maxRounds: 10,
      onRework: 'await_new_subject_then_next_round',
      onLimit: 'attention',
      newVersionWhileActive: 'supersede_round',
      terminalOutcomes: opts.terminalOutcomes
    },
    failurePolicy: {
      requiredNodeFailure: 'block_and_attention',
      unknownExecution: 'inspect_without_replay'
    }
  }
}

function makeSlot(slot: string, roleKey: BomSopRoleKey): BomSopSlotSpec {
  return { slot, roleKey, label: ROLE_LABELS[roleKey] }
}

const contractToBomKey = 'bom_sop.contract_to_bom'
const contractToBomSlots = [
  makeSlot('inquiry_slot', 'inquiry_engineer'),
  makeSlot('bom_slot', 'bom_engineer')
] as const

const contractToBomSpec: BomSopSpec = {
  sopKey: 'bom_sop.contract_to_bom@1',
  definitionKey: contractToBomKey,
  version: '1.0.0',
  templateRef: `${contractToBomKey}@1.0.0`,
  title: t('Contract to Technical BOM', '合同转技术 BOM'),
  description: t(
    'Identify products from contract files, match features against PBOM candidates, approve changes when required, and lock the technical BOM.',
    '从合同资料识别产品，执行特征与 PBOM 匹配，按路由决定复用或人工变更审批，并锁定技术 BOM。'
  ),
  assistantSlots: contractToBomSlots,
  humanGates: ['approve_bom_change'],
  entryNodeKey: 'intake_sources',
  terminalOutcomes: ['bom_locked'],
  definition: buildSopDefinition({
    key: contractToBomKey,
    version: '1.0.0',
    title: t('Contract to Technical BOM', '合同转技术 BOM'),
    assistantSlots: contractToBomSlots,
    humanRoles: [{ key: 'approve_bom_change', label: t('BOM Change Approver', 'BOM 变更审批人') }],
    stages: [
      { key: 'intake', label: t('Source & Product Identification', '资料与产品识别'), order: 0 },
      { key: 'matching', label: t('Feature & PBOM Matching', '特征与 PBOM 匹配'), order: 1 },
      { key: 'change_approval', label: t('Change Approval', '变更审批'), order: 2 },
      { key: 'bom_lock', label: t('Technical BOM Lock', '技术 BOM 锁定'), order: 3 }
    ],
    nodes: [
      buildWorkNode(contractToBomKey, {
        key: 'intake_sources',
        label: t('Register contract files and identify products', '登记合同资料并识别产品'),
        stageKey: 'intake',
        laneKey: 'inquiry_engineer_lane',
        executorSlot: 'inquiry_slot',
        inputs: { subject: { from: 'subject' } }
      }),
      buildWorkNode(contractToBomKey, {
        key: 'extract_and_match',
        label: t('Extract features and match PBOM candidates', '提取特征并匹配 PBOM 候选'),
        stageKey: 'matching',
        laneKey: 'bom_engineer_lane',
        executorSlot: 'bom_slot',
        inputs: {
          subject: { from: 'subject' },
          intake: { from: 'node_output', nodeKey: 'intake_sources', port: 'result' }
        }
      }),
      buildRouterNode(contractToBomKey, {
        key: 'change_or_reuse_router',
        label: t('Evaluate reuse vs. engineering change', '判定直接复用或变更审批'),
        stageKey: 'matching',
        outcomes: ['reuse_approved', 'change_approved'],
        inputs: {
          subject: { from: 'subject' },
          match: { from: 'node_output', nodeKey: 'extract_and_match', port: 'result' }
        }
      }),
      buildHumanGateNode(contractToBomKey, {
        key: 'approve_bom_change',
        label: t('Approve BOM component change', '审批 BOM 组件变更'),
        stageKey: 'change_approval',
        laneKey: 'approve_bom_change_lane',
        proposalNodeKey: 'extract_and_match',
        approveLabel: t('Approve BOM change', '批准变更')
      }),
      buildFoldedReceiptNode(contractToBomKey, {
        key: 'record_bom_change_approved',
        label: t('Record approved BOM change receipt', '记录变更批准回执'),
        stageKey: 'change_approval',
        gateKey: 'approve_bom_change',
        proposalNodeKey: 'extract_and_match'
      }),
      buildFoldedReceiptNode(contractToBomKey, {
        key: 'record_bom_change_rejected',
        label: t('Record rejected BOM change receipt', '记录变更退回回执'),
        stageKey: 'change_approval',
        gateKey: 'approve_bom_change',
        proposalNodeKey: 'extract_and_match'
      }),
      buildWorkNode(contractToBomKey, {
        key: 'lock_technical_bom',
        label: t('Validate and lock technical BOM', '校验并锁定技术 BOM'),
        stageKey: 'bom_lock',
        laneKey: 'bom_engineer_lane',
        executorSlot: 'bom_slot',
        inputs: {
          subject: { from: 'subject' },
          match: { from: 'node_output', nodeKey: 'extract_and_match', port: 'result' }
        }
      }),
      {
        key: 'bom_locked',
        label: t('Technical BOM locked', '技术 BOM 已锁定'),
        kind: 'terminal',
        stageKey: 'bom_lock',
        outcome: 'bom_locked',
        disposition: 'complete'
      },
      {
        key: 'change_rework',
        label: t('Awaiting revised BOM proposal', '待修订变更方案后重新提交'),
        kind: 'terminal',
        stageKey: 'change_approval',
        outcome: 'rework',
        disposition: 'await_new_subject'
      }
    ],
    edges: [
      { from: 'intake_sources', to: 'extract_and_match' },
      { from: 'extract_and_match', to: 'change_or_reuse_router' },
      { from: 'change_or_reuse_router', to: 'lock_technical_bom', outcome: 'reuse_approved' },
      { from: 'change_or_reuse_router', to: 'approve_bom_change', outcome: 'change_approved' },
      { from: 'approve_bom_change', to: 'record_bom_change_approved', outcome: 'approved' },
      { from: 'approve_bom_change', to: 'record_bom_change_rejected', outcome: 'rejected' },
      { from: 'record_bom_change_approved', to: 'lock_technical_bom' },
      { from: 'record_bom_change_rejected', to: 'change_rework' },
      { from: 'lock_technical_bom', to: 'bom_locked' }
    ],
    entryNodeKey: 'intake_sources',
    terminalOutcomes: ['bom_locked']
  })
}

const fullLifecycleKey = 'bom_sop.full_lifecycle'
const fullLifecycleSlots = [
  makeSlot('inquiry_slot', 'inquiry_engineer'),
  makeSlot('bom_slot', 'bom_engineer'),
  makeSlot('commercial_slot', 'commercial_engineer'),
  makeSlot('fulfillment_slot', 'fulfillment_coordinator')
] as const

const fullLifecycleSpec: BomSopSpec = {
  sopKey: 'bom_sop.full_lifecycle@1',
  definitionKey: fullLifecycleKey,
  version: '1.0.0',
  templateRef: `${fullLifecycleKey}@1.0.0`,
  title: t('BOM Full Lifecycle Delivery', 'BOM 全生命周期端到端交付'),
  description: t(
    'Coordinate technical inquiry, BOM engineering, optional new-material requests, commercial quotation, and contract/production release through two human approval gates.',
    '贯通技术征询、BOM 工程、新物料分支、商务报价与合同报产，包含两道人工审批门禁及受控回执。'
  ),
  assistantSlots: fullLifecycleSlots,
  humanGates: ['approve_technical_bom', 'approve_quotation_and_release'],
  entryNodeKey: 'prepare_inquiry_baseline',
  terminalOutcomes: ['lifecycle_completed'],
  definition: buildSopDefinition({
    key: fullLifecycleKey,
    version: '1.0.0',
    title: t('BOM Full Lifecycle Delivery', 'BOM 全生命周期端到端交付'),
    assistantSlots: fullLifecycleSlots,
    humanRoles: [
      { key: 'approve_technical_bom', label: t('Technical BOM Approver', '技术 BOM 审批人') },
      { key: 'approve_quotation_and_release', label: t('Quotation & Release Approver', '报价与放行审批人') }
    ],
    stages: [
      { key: 'technical_inquiry', label: t('Technical Inquiry', '技术征询'), order: 0 },
      { key: 'bom_engineering', label: t('BOM Engineering', 'BOM 工程'), order: 1 },
      { key: 'commercial_quotation', label: t('Commercial Quotation', '商务报价'), order: 2 },
      { key: 'contract_fulfillment', label: t('Contract & Production', '合同与报产'), order: 3 }
    ],
    nodes: [
      buildWorkNode(fullLifecycleKey, {
        key: 'prepare_inquiry_baseline',
        label: t('Prepare source package and requirement baseline', '准备资料包与需求基线'),
        stageKey: 'technical_inquiry',
        laneKey: 'inquiry_engineer_lane',
        executorSlot: 'inquiry_slot',
        inputs: { subject: { from: 'subject' } }
      }),
      buildWorkNode(fullLifecycleKey, {
        key: 'engineer_bom_draft',
        label: t('Match PBOM and draft technical BOM', '匹配 PBOM 并编制技术 BOM 草稿'),
        stageKey: 'bom_engineering',
        laneKey: 'bom_engineer_lane',
        executorSlot: 'bom_slot',
        inputs: {
          subject: { from: 'subject' },
          baseline: { from: 'node_output', nodeKey: 'prepare_inquiry_baseline', port: 'result' }
        }
      }),
      buildRouterNode(fullLifecycleKey, {
        key: 'new_material_router',
        label: t('Check if new material request is required', '判定是否需要新物料申请'),
        stageKey: 'bom_engineering',
        outcomes: ['new_material_required', 'new_material_not_required'],
        inputs: {
          subject: { from: 'subject' },
          bomDraft: { from: 'node_output', nodeKey: 'engineer_bom_draft', port: 'result' }
        }
      }),
      buildWorkNode(fullLifecycleKey, {
        key: 'prepare_new_material_request',
        label: t('Prepare new material application package', '准备新物料申请包'),
        stageKey: 'bom_engineering',
        laneKey: 'bom_engineer_lane',
        executorSlot: 'bom_slot',
        inputs: {
          subject: { from: 'subject' },
          bomDraft: { from: 'node_output', nodeKey: 'engineer_bom_draft', port: 'result' }
        }
      }),
      buildHumanGateNode(fullLifecycleKey, {
        key: 'approve_technical_bom',
        label: t('Approve technical BOM baseline', '审批技术 BOM 基线'),
        stageKey: 'bom_engineering',
        laneKey: 'approve_technical_bom_lane',
        proposalNodeKey: 'engineer_bom_draft',
        approveLabel: t('Approve technical BOM', '批准技术 BOM')
      }),
      buildFoldedReceiptNode(fullLifecycleKey, {
        key: 'record_technical_bom_approved',
        label: t('Record technical BOM approval receipt', '记录技术 BOM 批准回执'),
        stageKey: 'bom_engineering',
        gateKey: 'approve_technical_bom',
        proposalNodeKey: 'engineer_bom_draft'
      }),
      buildFoldedReceiptNode(fullLifecycleKey, {
        key: 'record_technical_bom_rejected',
        label: t('Record technical BOM rejection receipt', '记录技术 BOM 退回回执'),
        stageKey: 'bom_engineering',
        gateKey: 'approve_technical_bom',
        proposalNodeKey: 'engineer_bom_draft'
      }),
      buildWorkNode(fullLifecycleKey, {
        key: 'prepare_quotation_package',
        label: t('Prepare costing and customer quotation package', '编制成本与客户报价包'),
        stageKey: 'commercial_quotation',
        laneKey: 'commercial_engineer_lane',
        executorSlot: 'commercial_slot',
        inputs: {
          subject: { from: 'subject' },
          bomReceipt: { from: 'node_output', nodeKey: 'record_technical_bom_approved', port: 'result' }
        }
      }),
      buildHumanGateNode(fullLifecycleKey, {
        key: 'approve_quotation_and_release',
        label: t('Approve quotation and production release', '审批商务报价与放行'),
        stageKey: 'commercial_quotation',
        laneKey: 'approve_quotation_and_release_lane',
        proposalNodeKey: 'prepare_quotation_package',
        approveLabel: t('Approve quotation and release', '批准报价并放行')
      }),
      buildFoldedReceiptNode(fullLifecycleKey, {
        key: 'record_quotation_release_approved',
        label: t('Record quotation approval receipt', '记录报价放行批准回执'),
        stageKey: 'commercial_quotation',
        gateKey: 'approve_quotation_and_release',
        proposalNodeKey: 'prepare_quotation_package'
      }),
      buildFoldedReceiptNode(fullLifecycleKey, {
        key: 'record_quotation_release_rejected',
        label: t('Record quotation rejection receipt', '记录报价退回回执'),
        stageKey: 'commercial_quotation',
        gateKey: 'approve_quotation_and_release',
        proposalNodeKey: 'prepare_quotation_package'
      }),
      buildWorkNode(fullLifecycleKey, {
        key: 'prepare_contract_and_production',
        label: t('Prepare contract package and production handoff', '准备合同包与报产移交'),
        stageKey: 'contract_fulfillment',
        laneKey: 'fulfillment_coordinator_lane',
        executorSlot: 'fulfillment_slot',
        inputs: {
          subject: { from: 'subject' },
          quotationReceipt: { from: 'node_output', nodeKey: 'record_quotation_release_approved', port: 'result' }
        }
      }),
      {
        key: 'lifecycle_completed',
        label: t('Lifecycle delivery completed', '全生命周期交付完成'),
        kind: 'terminal',
        stageKey: 'contract_fulfillment',
        outcome: 'lifecycle_completed',
        disposition: 'complete'
      },
      {
        key: 'bom_rework',
        label: t('Awaiting revised technical BOM', '待修订技术 BOM'),
        kind: 'terminal',
        stageKey: 'bom_engineering',
        outcome: 'bom_rework',
        disposition: 'await_new_subject'
      },
      {
        key: 'commercial_rework',
        label: t('Awaiting revised quotation package', '待修订报价方案'),
        kind: 'terminal',
        stageKey: 'commercial_quotation',
        outcome: 'commercial_rework',
        disposition: 'await_new_subject'
      }
    ],
    edges: [
      { from: 'prepare_inquiry_baseline', to: 'engineer_bom_draft' },
      { from: 'engineer_bom_draft', to: 'new_material_router' },
      { from: 'new_material_router', to: 'prepare_new_material_request', outcome: 'new_material_required' },
      { from: 'new_material_router', to: 'approve_technical_bom', outcome: 'new_material_not_required' },
      { from: 'prepare_new_material_request', to: 'approve_technical_bom' },
      { from: 'approve_technical_bom', to: 'record_technical_bom_approved', outcome: 'approved' },
      { from: 'approve_technical_bom', to: 'record_technical_bom_rejected', outcome: 'rejected' },
      { from: 'record_technical_bom_approved', to: 'prepare_quotation_package' },
      { from: 'record_technical_bom_rejected', to: 'bom_rework' },
      { from: 'prepare_quotation_package', to: 'approve_quotation_and_release' },
      { from: 'approve_quotation_and_release', to: 'record_quotation_release_approved', outcome: 'approved' },
      { from: 'approve_quotation_and_release', to: 'record_quotation_release_rejected', outcome: 'rejected' },
      { from: 'record_quotation_release_approved', to: 'prepare_contract_and_production' },
      { from: 'record_quotation_release_rejected', to: 'commercial_rework' },
      { from: 'prepare_contract_and_production', to: 'lifecycle_completed' }
    ],
    entryNodeKey: 'prepare_inquiry_baseline',
    terminalOutcomes: ['lifecycle_completed']
  })
}

const salesInquiryKey = 'bom_sop.sales_inquiry'
const salesInquirySlots = [
  makeSlot('sales_slot', 'sales_inquiry_coordinator'),
  makeSlot('inquiry_slot', 'inquiry_engineer'),
  makeSlot('bom_slot', 'bom_engineer')
] as const

const salesInquirySpec: BomSopSpec = {
  sopKey: 'bom_sop.sales_inquiry@1',
  definitionKey: salesInquiryKey,
  version: '1.0.0',
  templateRef: `${salesInquiryKey}@1.0.0`,
  title: t('Sales Inquiry & Agreement', '销售技术征询与协议批准'),
  description: t(
    'Capture sales inquiry parameters, classify product route (standard, derivative, or new product IPD), compare PBOM references, approve the technical agreement, and hand off.',
    '受理销售征询参数，执行技术分类与路由（标准/衍生/新品 IPD），比选 PBOM 并审批技术协议后完成移交。'
  ),
  assistantSlots: salesInquirySlots,
  humanGates: ['approve_inquiry_agreement'],
  entryNodeKey: 'collect_sales_inquiry',
  terminalOutcomes: ['bom_handed_off', 'ipd_handed_off'],
  definition: buildSopDefinition({
    key: salesInquiryKey,
    version: '1.0.0',
    title: t('Sales Inquiry & Agreement', '销售技术征询与协议批准'),
    assistantSlots: salesInquirySlots,
    humanRoles: [{ key: 'approve_inquiry_agreement', label: t('Agreement Approver', '技术协议审批人') }],
    stages: [
      { key: 'sales_intake', label: t('Sales Inquiry Intake', '销售征询受理'), order: 0 },
      { key: 'technical_review', label: t('Classification & Technical Review', '技术分类与复核'), order: 1 },
      { key: 'pbom_agreement', label: t('PBOM Comparison & Agreement', 'PBOM 比选与协议批准'), order: 2 },
      { key: 'handoff', label: t('Handoff', '移交'), order: 3 }
    ],
    nodes: [
      buildWorkNode(salesInquiryKey, {
        key: 'collect_sales_inquiry',
        label: t('Capture customer context and inquiry parameters', '采集客户上下文与征询参数'),
        stageKey: 'sales_intake',
        laneKey: 'sales_inquiry_coordinator_lane',
        executorSlot: 'sales_slot',
        inputs: { subject: { from: 'subject' } }
      }),
      buildWorkNode(salesInquiryKey, {
        key: 'classify_and_review_inquiry',
        label: t('Classify product type and review deviations', '产品分类与技术偏差复核'),
        stageKey: 'technical_review',
        laneKey: 'inquiry_engineer_lane',
        executorSlot: 'inquiry_slot',
        inputs: {
          subject: { from: 'subject' },
          inquiry: { from: 'node_output', nodeKey: 'collect_sales_inquiry', port: 'result' }
        }
      }),
      buildRouterNode(salesInquiryKey, {
        key: 'product_route_router',
        label: t('Route by product maturity', '按产品成熟度分流'),
        stageKey: 'technical_review',
        outcomes: ['standard', 'derivative', 'new_product_ipd'],
        inputs: {
          subject: { from: 'subject' },
          review: { from: 'node_output', nodeKey: 'classify_and_review_inquiry', port: 'result' }
        }
      }),
      buildWorkNode(salesInquiryKey, {
        key: 'compare_pbom_and_draft_agreement',
        label: t('Compare PBOM candidates and draft agreement', '比选 PBOM 候选并起草技术协议'),
        stageKey: 'pbom_agreement',
        laneKey: 'bom_engineer_lane',
        executorSlot: 'bom_slot',
        inputs: {
          subject: { from: 'subject' },
          review: { from: 'node_output', nodeKey: 'classify_and_review_inquiry', port: 'result' }
        }
      }),
      buildHumanGateNode(salesInquiryKey, {
        key: 'approve_inquiry_agreement',
        label: t('Approve technical agreement', '批准技术协议'),
        stageKey: 'pbom_agreement',
        laneKey: 'approve_inquiry_agreement_lane',
        proposalNodeKey: 'compare_pbom_and_draft_agreement',
        approveLabel: t('Approve agreement', '批准协议')
      }),
      buildFoldedReceiptNode(salesInquiryKey, {
        key: 'record_inquiry_agreement_approved',
        label: t('Record approved agreement receipt', '记录协议批准回执'),
        stageKey: 'pbom_agreement',
        gateKey: 'approve_inquiry_agreement',
        proposalNodeKey: 'compare_pbom_and_draft_agreement'
      }),
      buildFoldedReceiptNode(salesInquiryKey, {
        key: 'record_inquiry_agreement_rejected',
        label: t('Record rejected agreement receipt', '记录协议退回回执'),
        stageKey: 'pbom_agreement',
        gateKey: 'approve_inquiry_agreement',
        proposalNodeKey: 'compare_pbom_and_draft_agreement'
      }),
      buildWorkNode(salesInquiryKey, {
        key: 'handoff_to_bom',
        label: t('Hand off approved inquiry to BOM delivery', '移交至 BOM 工程交付'),
        stageKey: 'handoff',
        laneKey: 'bom_engineer_lane',
        executorSlot: 'bom_slot',
        inputs: {
          subject: { from: 'subject' },
          receipt: { from: 'node_output', nodeKey: 'record_inquiry_agreement_approved', port: 'result' }
        }
      }),
      buildWorkNode(salesInquiryKey, {
        key: 'handoff_to_ipd',
        label: t('Hand off new product inquiry to IPD', '移交新品征询至 IPD'),
        stageKey: 'handoff',
        laneKey: 'inquiry_engineer_lane',
        executorSlot: 'inquiry_slot',
        inputs: {
          subject: { from: 'subject' },
          review: { from: 'node_output', nodeKey: 'classify_and_review_inquiry', port: 'result' }
        }
      }),
      {
        key: 'bom_handed_off',
        label: t('Handed off to BOM delivery', '已移交 BOM 工程'),
        kind: 'terminal',
        stageKey: 'handoff',
        outcome: 'bom_handed_off',
        disposition: 'complete'
      },
      {
        key: 'ipd_handed_off',
        label: t('Handed off to IPD', '已移交 IPD'),
        kind: 'terminal',
        stageKey: 'handoff',
        outcome: 'ipd_handed_off',
        disposition: 'complete'
      },
      {
        key: 'inquiry_rework',
        label: t('Awaiting revised agreement draft', '待修订技术协议后重审'),
        kind: 'terminal',
        stageKey: 'pbom_agreement',
        outcome: 'rework',
        disposition: 'await_new_subject'
      }
    ],
    edges: [
      { from: 'collect_sales_inquiry', to: 'classify_and_review_inquiry' },
      { from: 'classify_and_review_inquiry', to: 'product_route_router' },
      { from: 'product_route_router', to: 'compare_pbom_and_draft_agreement', outcome: 'standard' },
      { from: 'product_route_router', to: 'compare_pbom_and_draft_agreement', outcome: 'derivative' },
      { from: 'product_route_router', to: 'handoff_to_ipd', outcome: 'new_product_ipd' },
      { from: 'compare_pbom_and_draft_agreement', to: 'approve_inquiry_agreement' },
      { from: 'approve_inquiry_agreement', to: 'record_inquiry_agreement_approved', outcome: 'approved' },
      { from: 'approve_inquiry_agreement', to: 'record_inquiry_agreement_rejected', outcome: 'rejected' },
      { from: 'record_inquiry_agreement_approved', to: 'handoff_to_bom' },
      { from: 'record_inquiry_agreement_rejected', to: 'inquiry_rework' },
      { from: 'handoff_to_bom', to: 'bom_handed_off' },
      { from: 'handoff_to_ipd', to: 'ipd_handed_off' }
    ],
    entryNodeKey: 'collect_sales_inquiry',
    terminalOutcomes: ['bom_handed_off', 'ipd_handed_off']
  })
}

const technicalNoticeKey = 'bom_sop.technical_notice'
const technicalNoticeSlots = [
  makeSlot('inquiry_slot', 'inquiry_engineer'),
  makeSlot('bom_slot', 'bom_engineer')
] as const

const technicalNoticeSpec: BomSopSpec = {
  sopKey: 'bom_sop.technical_notice@1',
  definitionKey: technicalNoticeKey,
  version: '1.0.0',
  templateRef: `${technicalNoticeKey}@1.0.0`,
  title: t('Technical Notice Execution', '技术通知单变更执行'),
  description: t(
    'Parse engineering technical notices, freeze reference PBOM versions for change review, approve the change, and materialize the locked technical BOM.',
    '解析技术通知单，冻结参考 PBOM 进行变更审核，经人工审批后物化并锁定技术 BOM。'
  ),
  assistantSlots: technicalNoticeSlots,
  humanGates: ['approve_notice_change'],
  entryNodeKey: 'parse_technical_notice',
  terminalOutcomes: ['notice_bom_locked'],
  definition: buildSopDefinition({
    key: technicalNoticeKey,
    version: '1.0.0',
    title: t('Technical Notice Execution', '技术通知单变更执行'),
    assistantSlots: technicalNoticeSlots,
    humanRoles: [{ key: 'approve_notice_change', label: t('Notice Change Approver', '通知单变更审批人') }],
    stages: [
      { key: 'notice_parse', label: t('Notice Parsing', '通知单解析'), order: 0 },
      { key: 'pbom_change_review', label: t('Reference PBOM Freeze & Change Review', '参考 PBOM 冻结与变更审核'), order: 1 },
      { key: 'notice_bom_lock', label: t('Technical BOM Materialization & Lock', '技术 BOM 物化锁定'), order: 2 }
    ],
    nodes: [
      buildWorkNode(technicalNoticeKey, {
        key: 'parse_technical_notice',
        label: t('Parse technical notice change instructions', '解析技术通知单变更指令'),
        stageKey: 'notice_parse',
        laneKey: 'inquiry_engineer_lane',
        executorSlot: 'inquiry_slot',
        inputs: { subject: { from: 'subject' } }
      }),
      buildWorkNode(technicalNoticeKey, {
        key: 'freeze_pbom_and_propose_change',
        label: t('Freeze reference PBOM and draft change diff', '冻结参考 PBOM 并生成变更差异'),
        stageKey: 'pbom_change_review',
        laneKey: 'bom_engineer_lane',
        executorSlot: 'bom_slot',
        inputs: {
          subject: { from: 'subject' },
          parsed: { from: 'node_output', nodeKey: 'parse_technical_notice', port: 'result' }
        }
      }),
      buildHumanGateNode(technicalNoticeKey, {
        key: 'approve_notice_change',
        label: t('Approve technical notice BOM change', '审批技术通知单变更'),
        stageKey: 'pbom_change_review',
        laneKey: 'approve_notice_change_lane',
        proposalNodeKey: 'freeze_pbom_and_propose_change',
        approveLabel: t('Approve notice change', '批准通知单变更')
      }),
      buildFoldedReceiptNode(technicalNoticeKey, {
        key: 'record_notice_change_approved',
        label: t('Record approved notice receipt', '记录通知单批准回执'),
        stageKey: 'pbom_change_review',
        gateKey: 'approve_notice_change',
        proposalNodeKey: 'freeze_pbom_and_propose_change'
      }),
      buildFoldedReceiptNode(technicalNoticeKey, {
        key: 'record_notice_change_rejected',
        label: t('Record rejected notice receipt', '记录通知单退回回执'),
        stageKey: 'pbom_change_review',
        gateKey: 'approve_notice_change',
        proposalNodeKey: 'freeze_pbom_and_propose_change'
      }),
      buildWorkNode(technicalNoticeKey, {
        key: 'materialize_and_lock_notice_bom',
        label: t('Materialize and lock updated technical BOM', '物化并锁定更新后的技术 BOM'),
        stageKey: 'notice_bom_lock',
        laneKey: 'bom_engineer_lane',
        executorSlot: 'bom_slot',
        inputs: {
          subject: { from: 'subject' },
          receipt: { from: 'node_output', nodeKey: 'record_notice_change_approved', port: 'result' }
        }
      }),
      {
        key: 'notice_bom_locked',
        label: t('Updated technical BOM locked', '更新后技术 BOM 已锁定'),
        kind: 'terminal',
        stageKey: 'notice_bom_lock',
        outcome: 'notice_bom_locked',
        disposition: 'complete'
      },
      {
        key: 'notice_rework',
        label: t('Awaiting revised notice change proposal', '待修订通知单方案后重审'),
        kind: 'terminal',
        stageKey: 'pbom_change_review',
        outcome: 'rework',
        disposition: 'await_new_subject'
      }
    ],
    edges: [
      { from: 'parse_technical_notice', to: 'freeze_pbom_and_propose_change' },
      { from: 'freeze_pbom_and_propose_change', to: 'approve_notice_change' },
      { from: 'approve_notice_change', to: 'record_notice_change_approved', outcome: 'approved' },
      { from: 'approve_notice_change', to: 'record_notice_change_rejected', outcome: 'rejected' },
      { from: 'record_notice_change_approved', to: 'materialize_and_lock_notice_bom' },
      { from: 'record_notice_change_rejected', to: 'notice_rework' },
      { from: 'materialize_and_lock_notice_bom', to: 'notice_bom_locked' }
    ],
    entryNodeKey: 'parse_technical_notice',
    terminalOutcomes: ['notice_bom_locked']
  })
}

export const BOM_SOP_SPECS: readonly BomSopSpec[] = [
  contractToBomSpec,
  fullLifecycleSpec,
  salesInquirySpec,
  technicalNoticeSpec
]

export type BomSopWorkNodeMeta = {
  sopKey: string
  definitionKey: string
  templateRef: string
  nodeKey: string
  label: BomSopText
  stageKey: string
  executorSlot: string
  operationRef: string
  resultSchemaRef: string
  kind: 'assistant' | 'service'
  foldIntoApproval?: string
  downstreamRouterOutcomes?: readonly string[]
  inputs: Record<string, InputBinding>
}

export type BomSopPolicyMeta = {
  sopKey: string
  definitionKey: string
  templateRef: string
  nodeKey: string
  kind: 'router' | 'human_gate'
  policyRef: string
  outcomes: string[]
  candidateRoleKey?: string
  proposalNodeKey?: string
}

export const BOM_SOP_WORK_NODES: readonly BomSopWorkNodeMeta[] = BOM_SOP_SPECS.flatMap((spec) => {
  const nodesByKey = new Map(spec.definition.nodes.map((item) => [item.key, item]))
  return spec.definition.nodes.flatMap((node) => {
    if (node.kind !== 'work') return []
    const label = !node.label
      ? t(node.key, node.key)
      : typeof node.label === 'string'
        ? t(node.label, node.label)
        : { en_US: node.label.en_US, zh_Hans: node.label.zh_Hans ?? node.label.en_US }
    const downstreamRouter = spec.definition.edges
      .filter((edge) => edge.from === node.key)
      .map((edge) => nodesByKey.get(edge.to))
      .find((target): target is Extract<PlatformNode, { kind: 'router' }> => target?.kind === 'router')
    return [{
      sopKey: spec.sopKey,
      definitionKey: spec.definitionKey,
      templateRef: spec.templateRef,
      nodeKey: node.key,
      label,
      stageKey: node.stageKey,
      executorSlot: node.executorSlot,
      operationRef: node.operationRef,
      resultSchemaRef: bomSopResultRef(spec.definitionKey, node.key),
      kind: node.executorSlot === BOM_SOP_SERVICE_SLOT ? 'service' as const : 'assistant' as const,
      ...(node.presentation?.foldIntoApproval ? { foldIntoApproval: node.presentation.foldIntoApproval } : {}),
      ...(downstreamRouter ? { downstreamRouterOutcomes: [...downstreamRouter.outcomes] } : {}),
      inputs: (node.inputBindings ?? {}) as Record<string, InputBinding>
    }]
  })
})

export const BOM_SOP_POLICIES: readonly BomSopPolicyMeta[] = BOM_SOP_SPECS.flatMap((spec) =>
  spec.definition.nodes.flatMap((node) => {
    if (node.kind !== 'router' && node.kind !== 'human_gate') return []
    const proposal = node.inputBindings?.['proposal']
    return [{
      sopKey: spec.sopKey,
      definitionKey: spec.definitionKey,
      templateRef: spec.templateRef,
      nodeKey: node.key,
      kind: node.kind,
      policyRef: node.policyRef,
      outcomes: [...node.outcomes],
      ...(node.kind === 'human_gate' ? { candidateRoleKey: node.candidateRoleKey } : {}),
      ...(proposal && proposal.from === 'node_output' ? { proposalNodeKey: proposal.nodeKey } : {})
    }]
  })
)
