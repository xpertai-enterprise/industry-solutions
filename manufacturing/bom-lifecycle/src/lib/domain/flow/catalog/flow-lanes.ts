import { lane } from '../flow-template.builder'
import type { FlowLaneDefinition } from '../flow-template.types'

export const FLOW_LANES: readonly FlowLaneDefinition[] = [
  lane('sales-inquiry', 'Sales inquiry', '销售征询', 'Sales engineer', '销售工程师', 'clipboard-pen-line'),
  lane('technical-inquiry', 'Technical inquiry', '技术征询', 'Technical engineer', '技术工程师', 'messages-square'),
  lane('bom-engineering', 'BOM engineering', 'BOM 工程', 'BOM engineer', 'BOM 工程师', 'layers'),
  lane('flow-system', 'Flow routing', '流程路由', 'Deterministic route decision', '确定性路由决策', 'git-branch'),
  lane('commercial', 'Commercial', '商务', 'Commercial engineer', '商务工程师', 'briefcase-business'),
  lane('contract-fulfillment', 'Contract & fulfillment', '合同与履约', 'Contract and production roles', '合同与生产角色', 'factory')
] as const
