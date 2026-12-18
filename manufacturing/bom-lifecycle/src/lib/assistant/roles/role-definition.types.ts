export type BomLifecycleBusinessRole =
  | 'sales_inquiry_coordinator'
  | 'inquiry_engineer'
  | 'bom_engineer'
  | 'commercial_engineer'
  | 'fulfillment_coordinator'

export interface RoleTemplateDefinition {
  role: BomLifecycleBusinessRole
  key: string
  name: string
  title: string
  description: string
  agentKey: string
  domain: string
  emoji: { id: string; colons: string; unified: string }
  background: string
  prompt: string
  startPrompts: string[]
}

export interface OrchestratorTemplateDefinition extends Omit<RoleTemplateDefinition, 'role'> {
  role: 'orchestrator'
}
