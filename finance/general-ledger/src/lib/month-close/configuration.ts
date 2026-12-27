import { Injectable } from '@nestjs/common'
import { ProjectPipelineContributor, type ProjectPipelineContribution } from '@xpert-ai/plugin-sdk'
import { projectPipelineConfigurationSchema, type ProjectPipelineExtensionDescriptor } from '@xpert-ai/contracts'
import { monthCloseDefinition, monthCloseSoloDefinition } from './definition.js'
import { roles, type FinanceRole } from '../roles.js'
import type { Book } from '../../domain/types.js'

export const slots: Record<string, FinanceRole> = {
  director_slot: 'director',
  accounting_slot: 'accountant',
  check_slot: 'reviewer',
  analysis_slot: 'analyst'
}
export const soloAssistantSlot = 'solo_assistant_slot'
export const soloSlots: Record<string, FinanceRole> = {
  [soloAssistantSlot]: 'solo'
}
export const templateRef = 'finance.month_close@1.0.0'
export const soloTemplateRef = 'finance.month_close_solo@1.0.0'
export const subjectRef = 'finance.book_period@1'
export const evidenceRef = 'finance.month_close_evidence@1'
export const inputSchemaRef = 'finance.book_period_identity@1'
export const projectType = monthCloseDefinition.projectTypes[0]
export const humanRoles = ['owner', 'manager', 'editor'] as const
export const soloHumanRoles = ['owner'] as const
export const resultRef = (node: string) => 'finance.' + node + '_result@1'
function makeConfiguration(
  template: typeof monthCloseDefinition,
  ref: string,
  assistantSlots: Record<string, FinanceRole>,
  humanSelectionKeys: readonly string[] = ['maker', 'checker', 'poster', 'signer'],
  approvalRoles: readonly string[] = humanRoles
) {
  return projectPipelineConfigurationSchema.parse({
    schemaVersion: 1,
    template,
    binding: {
      templateRef: ref,
      roleBindings: Object.fromEntries(
        humanSelectionKeys.map((selectionKey) => [
          selectionKey,
          {
            kind: 'human',
            selectionKey,
            approval: { projectRoles: approvalRoles }
          }
        ])
      ),
      executorBindings: {
        ...Object.fromEntries(
          Object.entries(assistantSlots).map(([slot, roleKey]) => [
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
}
export const configuration = makeConfiguration(monthCloseDefinition, templateRef, slots)
export const soloConfiguration = makeConfiguration(
  monthCloseSoloDefinition,
  soloTemplateRef,
  soloSlots,
  ['owner'],
  soloHumanRoles
)

const allTemplates = [monthCloseDefinition, monthCloseSoloDefinition] as typeof monthCloseDefinition[]
const uniqueByKey = <T extends { key: string }>(items: T[]) => {
  const unique = new Map<string, T>()
  for (const item of items) if (!unique.has(item.key)) unique.set(item.key, item)
  return [...unique.values()]
}
export const allNodes = uniqueByKey(allTemplates.flatMap((template) => template.nodes))

export function isSoloTemplate(ref: string) {
  return ref === soloTemplateRef
}

export function templateForBook(book: Pick<Book, 'workflowMode'>) {
  return book.workflowMode === 'solo' ? monthCloseSoloDefinition : monthCloseDefinition
}

export function templateRefForBook(book: Pick<Book, 'workflowMode'>) {
  return book.workflowMode === 'solo' ? soloTemplateRef : templateRef
}

export function slotsForBook(book: Pick<Book, 'workflowMode'>) {
  return book.workflowMode === 'solo' ? soloSlots : slots
}
if (configuration.template.executionAuthority !== 'platform') throw new Error('FINANCE_AUTHORITY_REQUIRED')
export const nodes = configuration.template.nodes
export const allWorkNodes = allNodes.filter((n) => n.kind === 'work')
export const allPolicies = allNodes.filter((n) => n.kind === 'human_gate' || n.kind === 'router')
export const workNodes = nodes.filter((n) => n.kind === 'work')
export const policies = nodes.filter((n) => n.kind === 'human_gate' || n.kind === 'router')
export const assistantNodes = workNodes.filter((n) => n.executorSlot !== 'ledger_slot')
export const services = workNodes.filter((n) => n.executorSlot === 'ledger_slot')
export function assistantNodesForBook(book: Pick<Book, 'workflowMode'>) {
  return templateForBook(book).nodes.filter((n) => n.kind === 'work' && n.executorSlot !== 'ledger_slot')
}
export function nodeSpec(key: string, solo = false) {
  const source = solo ? monthCloseSoloDefinition.nodes : allWorkNodes
  const node = source.find((n) => n.key === key)
  if (!node) throw new Error('UNKNOWN_FINANCE_WORK')
  return node
}
export function proposalNode(gate: string) {
  const spec = allPolicies.find((n) => n.key === gate)
  const from = spec?.inputBindings?.proposal
  if (!from || from.from !== 'node_output') throw new Error('INVALID_FINANCE_GATE')
  return from.nodeKey
}
const descriptors: ProjectPipelineExtensionDescriptor[] = [
  { kind: 'schema', ref: inputSchemaRef },
  { kind: 'subject', ref: subjectRef, outputSchemaRef: inputSchemaRef }
]
for (const node of allWorkNodes) {
  if (!node.operationRef) continue
  const inputs = Object.fromEntries(
    Object.entries(node.inputBindings ?? {}).map(([port, input]) => {
      let schemaRef = inputSchemaRef
      if (input.from === 'node_output')
        schemaRef = input.port === 'decision' ? 'platform.human-decision@1' : resultRef(input.nodeKey ?? '')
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
const policyRefs = new Set<string>()
for (const policy of allPolicies) {
  if (!('policyRef' in policy) || !policy.policyRef || policyRefs.has(policy.policyRef)) continue
  policyRefs.add(policy.policyRef)
  descriptors.push({ kind: 'policy', ref: policy.policyRef, outcomes: policy.outcomes })
}

@Injectable()
@ProjectPipelineContributor('finance')
export class MonthCloseContribution implements ProjectPipelineContribution {
  readonly key = 'finance'
  readonly configurations = [configuration, soloConfiguration]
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
    },
    {
      templateRef: soloTemplateRef,
      description: {
        zh_Hans: '小微企业单人月结。一个全能财务助手泳道和一个本人确认泳道，保留自查、异常暂停和审计记录。',
        en_US:
          'Solo monthly close for small businesses. Use one all-in-one finance Assistant lane and one owner confirmation lane while retaining self-checks, pauses and audit records.'
      },
      assistantSlots: Object.keys(soloSlots).map((slot) => ({
        slot,
        label: { zh_Hans: '全能财务助手', en_US: 'All-in-one finance assistant' }
      })),
      parameters: []
    }
  ]
}
