import { ConflictException, ForbiddenException, Inject, Injectable } from '@nestjs/common'
import {
  projectPipelineSubjectVersionSchema,
  type ApprovalRule,
  type ProjectPipelineEvidenceRef,
  type ProjectPipelineSubjectVersion
} from '@xpert-ai/contracts'
import {
  ProjectPipelineRuntimeAdapterProvider as Adapter,
  type ProjectPipelineContext,
  type ProjectPipelineOperationContext as Operation,
  type ProjectPipelineAssistantContext as Assistant
} from '@xpert-ai/plugin-sdk'
import {
  allWorkNodes,
  allPolicies,
  inputSchemaRef,
  subjectRef,
  evidenceRef,
  humanRoles,
  soloHumanRoles,
  resultRef
} from './configuration.js'
import { CloseProject } from './project.js'
import { CloseDecisions } from './decisions.js'
import { MonthCloseService } from './service.js'
import { outputSchema } from './facts.js'

@Injectable()
@Adapter('subject', subjectRef)
class BookPeriod {
  readonly kind = 'subject'
  readonly ref = subjectRef
  readonly nodeWorkbenches = [
    { definitionKey: 'finance.month_close', version: '1.0.0', routeToExecutor: true },
    { definitionKey: 'finance.month_close_solo', version: '1.0.0', routeToExecutor: true }
  ]
  constructor(@Inject(CloseProject) private readonly project: CloseProject) {}
  resolve(c: ProjectPipelineContext, input: unknown) {
    return this.project.resolve(c, input)
  }
  checkCurrent(c: ProjectPipelineContext, version: ProjectPipelineSubjectVersion) {
    return this.project.current(c, version)
  }
  resolveEntry(c: ProjectPipelineContext, key: string, host?: string, node?: { executorXpertId?: string }) {
    return this.project.entry(c, key, host, node)
  }
}
@Injectable()
@Adapter('schema', inputSchemaRef)
class BookPeriodIdentity {
  readonly kind = 'schema'
  readonly ref = inputSchemaRef
  parse(value: unknown) {
    return projectPipelineSubjectVersionSchema.parse(value)
  }
}
@Injectable()
@Adapter('evidence', evidenceRef)
class MonthEvidence {
  readonly kind = 'evidence'
  readonly ref = evidenceRef
  constructor(@Inject(MonthCloseService) private readonly service: MonthCloseService) {}
  read(c: ProjectPipelineContext, ref: ProjectPipelineEvidenceRef) {
    return this.service.evidence(c, ref)
  }
}

function schemaAdapter(node: string) {
  const ref = resultRef(node)
  @Injectable()
  @Adapter('schema', ref)
  class Schema {
    readonly kind = 'schema'
    readonly ref = ref
    parse(value: unknown) {
      return outputSchema(node).parse(value)
    }
  }
  return Schema
}
function assistantAdapter(node: string, ref: string) {
  @Injectable()
  @Adapter('assistant_operation', ref)
  class AccountingTask {
    readonly kind = 'assistant_operation'
    readonly ref = ref
    constructor(@Inject(MonthCloseService) readonly service: MonthCloseService) {}
    prepare(c: Assistant) {
      return this.service.prepare(c, node)
    }
    collect(c: Assistant) {
      return this.service.collect(c, node)
    }
  }
  if (node === 'brief') {
    @Injectable()
    @Adapter('assistant_operation', ref)
    class BriefTask extends AccountingTask {
      constructor(@Inject(MonthCloseService) service: MonthCloseService) {
        super(service)
      }
      reconcile(c: Assistant) {
        return this.service.reconcileBrief(c)
      }
    }
    return BriefTask
  }
  return AccountingTask
}
function ledgerAdapter(node: string, ref: string) {
  @Injectable()
  @Adapter('operation', ref)
  class LedgerAction {
    readonly kind = 'operation'
    readonly ref = ref
    constructor(@Inject(CloseDecisions) readonly service: CloseDecisions) {}
    async execute(c: Operation) {
      try {
        return await this.service.operation(c, node, true)
      } catch (e) {
        // Only a known precondition rejection is retryable. Transport and commit errors stay unknown.
        if (e instanceof ForbiddenException || e instanceof ConflictException) {
          const code = /^[A-Z_]+$/.test(e.message) ? e.message : 'FINANCE_COMMAND_REJECTED'
          return { status: 'failed' as const, code, receiptKey: c.work.operationId }
        }
        throw e
      }
    }
    inspect(c: Operation) {
      return this.service.operation(c, node, false)
    }
  }
  return LedgerAction
}
export function recipientRolesForPolicy(role: string | undefined, selection: string, approval?: ApprovalRule) {
  if (!approval || !role) return [] as const
  // Shared and Solo templates reuse policy refs. The runtime registry keeps
  // one adapter per ref, so the active candidate key must select the bounded
  // project roles instead of relying only on the role captured from the first
  // template registered for that ref.
  if (selection === 'owner') return soloHumanRoles
  if (['maker', 'checker', 'poster', 'signer'].includes(selection) && role === selection) return humanRoles
  return [] as const
}
function policyAdapter(node: string, ref: string, role?: string) {
  @Injectable()
  @Adapter('policy', ref)
  class Policy {
    readonly kind = 'policy'
    readonly ref = ref
    constructor(@Inject(CloseDecisions) readonly service: CloseDecisions) {}
    async evaluate(c: Operation) {
      if (role) return { status: 'blocked' as const, code: 'HUMAN_DECISION_REQUIRED' }
      return this.service.route(c, node)
    }
    decisionRecipientRoles(selection: string, approval?: ApprovalRule) {
      return recipientRolesForPolicy(role, selection, approval)
    }
    authorizeDecision(
      c: Operation,
      input: {
        candidateSelectionKey: string
        approval?: ApprovalRule
        outcome: string
        evidence: ProjectPipelineEvidenceRef[]
      }
    ) {
      return this.service.authorize(c, node, input)
    }
  }
  return Policy
}
export const adapters = [
  BookPeriod,
  BookPeriodIdentity,
  MonthEvidence,
  ...allWorkNodes.map((n) => schemaAdapter(n.key)),
  ...allWorkNodes
    .filter((n) => n.executorSlot !== 'ledger_slot')
    .filter((n) => !!n.operationRef)
    .map((n) => assistantAdapter(n.key, n.operationRef!)),
  ...allWorkNodes
    .filter((n) => n.executorSlot === 'ledger_slot')
    .filter((n) => !!n.operationRef)
    .map((n) => ledgerAdapter(n.key, n.operationRef!)),
  ...allPolicies
    .filter((n) => !!n.policyRef)
    .map((n) =>
      policyAdapter(n.key, n.policyRef!, n.kind === 'human_gate' ? n.candidateRoleKey : undefined)
    )
]
