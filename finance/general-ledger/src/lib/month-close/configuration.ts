import { Injectable } from '@nestjs/common'
import { ProjectPipelineContributor, type ProjectPipelineContribution } from '@xpert-ai/plugin-sdk'
import { projectPipelineConfigurationSchema, type ProjectPipelineExtensionDescriptor } from '@xpert-ai/contracts'
import { monthCloseDefinition } from './definition.js'
import { roles, type FinanceRole } from '../roles.js'

export const slots: Record<string, FinanceRole> = {
  director_slot: 'director',
  accounting_slot: 'accountant',
  check_slot: 'reviewer',
  analysis_slot: 'analyst'
}
export const templateRef = 'finance.month_close@1.0.0'
export const subjectRef = 'finance.book_period@1'
export const evidenceRef = 'finance.month_close_evidence@1'
export const inputSchemaRef = 'finance.book_period_identity@1'
export const projectType = monthCloseDefinition.projectTypes[0]
export const humanRoles = ['owner', 'manager', 'editor'] as const
export const resultRef = (node: string) => 'finance.' + node + '_result@1'
export const configuration = projectPipelineConfigurationSchema.parse({
  schemaVersion: 1,
  template: monthCloseDefinition,
  binding: {
    templateRef,
    roleBindings: Object.fromEntries(
      ['maker', 'checker', 'poster', 'signer'].map((selectionKey) => [
        selectionKey,
        {
          kind: 'human',
          selectionKey,
          approval: { projectRoles: humanRoles }
        }
      ])
    ),
    executorBindings: {
      ...Object.fromEntries(
        Object.entries(slots).map(([slot, roleKey]) => [
          slot,
          { kind: 'assistant', roleKey, selectionKey: null, appointmentId: null }
        ])
      ),
      ledger_slot: { kind: 'service', roleKey: 'ledger', selectionKey: 'finance-ledger' }
    },
    parameters: {},
    limits: { maxConcurrentExecutions: 1, maxTechnicalAttemptsPerNode: 3 }
  }
})
if (configuration.template.executionAuthority !== 'platform') throw new Error('FINANCE_AUTHORITY_REQUIRED')
export const nodes = configuration.template.nodes
export const workNodes = nodes.filter((n) => n.kind === 'work')
export const policies = nodes.filter((n) => n.kind === 'human_gate' || n.kind === 'router')
export const assistantNodes = workNodes.filter((n) => n.executorSlot !== 'ledger_slot')
export const services = workNodes.filter((n) => n.executorSlot === 'ledger_slot')
export function nodeSpec(key: string) {
  const node = workNodes.find((n) => n.key === key)
  if (!node) throw new Error('UNKNOWN_FINANCE_WORK')
  return node
}
export function proposalNode(gate: string) {
  const spec = policies.find((n) => n.key === gate)
  const from = spec?.inputBindings?.proposal
  if (!from || from.from !== 'node_output') throw new Error('INVALID_FINANCE_GATE')
  return from.nodeKey
}
const descriptors: ProjectPipelineExtensionDescriptor[] = [
  { kind: 'schema', ref: inputSchemaRef },
  { kind: 'subject', ref: subjectRef, outputSchemaRef: inputSchemaRef }
]
for (const node of workNodes) {
  const inputs = Object.fromEntries(
    Object.entries(node.inputBindings ?? {}).map(([port, input]) => {
      let schemaRef = inputSchemaRef
      if (input.from === 'node_output')
        schemaRef = input.port === 'decision' ? 'platform.human-decision@1' : resultRef(input.nodeKey)
      return [port, { schemaRef, cardinality: 'one' as const }]
    })
  )
  descriptors.push(
    { kind: 'schema', ref: resultRef(node.key) },
    {
      kind: 'operation',
      ref: node.operationRef,
      effects: 'isolated_write',
      idempotency: 'keyed_receipt',
      retry: 'after_confirmed_failure',
      requiredCapabilities: [],
      inputs,
      outputs: { result: resultRef(node.key) }
    }
  )
}
for (const policy of policies) descriptors.push({ kind: 'policy', ref: policy.policyRef, outcomes: policy.outcomes })

@Injectable()
@ProjectPipelineContributor('finance')
export class MonthCloseContribution implements ProjectPipelineContribution {
  readonly key = 'finance'
  readonly configurations = [configuration]
  readonly descriptors = descriptors
  readonly forms = [
    {
      templateRef,
      description: {
        zh_Hans: '一套协作账每月启动一次。选择四位在岗助手，真人决定另查账簿授权。',
        en_US:
          'One shared ledger per project. Select four appointed assistants. Each decision also requires ledger access.'
      },
      assistantSlots: Object.entries(slots).map(([slot, role]) => ({
        slot,
        label: { zh_Hans: roles[role].title, en_US: role }
      })),
      parameters: []
    }
  ]
}
