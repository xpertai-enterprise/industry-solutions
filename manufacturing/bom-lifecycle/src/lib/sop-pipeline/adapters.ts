import { Inject, Injectable, type Type } from '@nestjs/common'
import {
  projectPipelineSubjectVersionSchema,
  type ApprovalRule,
  type ProjectPipelineEvidenceRef,
  type ProjectPipelineSubjectVersion
} from '@xpert-ai/contracts'
import {
  ProjectPipelineRuntimeAdapterProvider as Adapter,
  type ProjectPipelineAssistantContext,
  type ProjectPipelineContext,
  type ProjectPipelineOperationContext
} from '@xpert-ai/plugin-sdk'
import { BomSopPipelineContribution } from './configuration'
import {
  BOM_SOP_EVIDENCE_REF,
  BOM_SOP_HUMAN_ROLES,
  BOM_SOP_IDENTITY_SCHEMA_REF,
  BOM_SOP_POLICIES,
  BOM_SOP_SPECS,
  BOM_SOP_SUBJECT_REF,
  BOM_SOP_WORK_NODES
} from './definition'
import { BomSopPipelineService, bomSopWorkOutputSchema } from './service'

@Injectable()
@Adapter('subject', BOM_SOP_SUBJECT_REF)
class BomSopSubjectAdapter {
  readonly kind = 'subject' as const
  readonly ref = BOM_SOP_SUBJECT_REF
  readonly nodeWorkbenches = BOM_SOP_SPECS.map((spec) => ({
    definitionKey: spec.definitionKey,
    version: spec.version,
    routeToExecutor: true
  }))

  constructor(@Inject(BomSopPipelineService) private readonly service: BomSopPipelineService) {}

  resolve(context: ProjectPipelineContext, input: unknown) {
    return this.service.resolveSubject(context, input)
  }

  checkCurrent(context: ProjectPipelineContext, version: ProjectPipelineSubjectVersion) {
    return this.service.checkCurrentSubject(context, version)
  }
}

@Injectable()
@Adapter('schema', BOM_SOP_IDENTITY_SCHEMA_REF)
class BomSopIdentitySchemaAdapter {
  readonly kind = 'schema' as const
  readonly ref = BOM_SOP_IDENTITY_SCHEMA_REF

  parse(value: unknown) {
    return projectPipelineSubjectVersionSchema.parse(value)
  }
}

@Injectable()
@Adapter('evidence', BOM_SOP_EVIDENCE_REF)
class BomSopEvidenceAdapter {
  readonly kind = 'evidence' as const
  readonly ref = BOM_SOP_EVIDENCE_REF

  constructor(@Inject(BomSopPipelineService) private readonly service: BomSopPipelineService) {}

  read(context: ProjectPipelineContext, ref: ProjectPipelineEvidenceRef) {
    return this.service.readEvidence(context, ref)
  }
}

function createResultSchemaAdapter(schemaRef: string, nodeKey: string): Type<unknown> {
  @Injectable()
  @Adapter('schema', schemaRef)
  class BomSopResultSchemaAdapter {
    readonly kind = 'schema' as const
    readonly ref = schemaRef

    parse(value: unknown) {
      const parsed = bomSopWorkOutputSchema.parse(value)
      if (parsed.nodeKey !== nodeKey) {
        throw new Error(`Unexpected nodeKey '${parsed.nodeKey}' for schema '${schemaRef}'`)
      }
      return parsed
    }
  }
  return BomSopResultSchemaAdapter
}

function createAssistantOperationAdapter(operationRef: string): Type<unknown> {
  @Injectable()
  @Adapter('assistant_operation', operationRef)
  class BomSopAssistantOperationAdapter {
    readonly kind = 'assistant_operation' as const
    readonly ref = operationRef

    constructor(@Inject(BomSopPipelineService) private readonly service: BomSopPipelineService) {}

    prepare(context: ProjectPipelineAssistantContext) {
      return this.service.prepareAssistantWork(context, operationRef)
    }

    collect(context: ProjectPipelineAssistantContext) {
      return this.service.collectAssistantWork(context, operationRef)
    }

    reconcile(context: ProjectPipelineAssistantContext) {
      return this.service.reconcileAssistantWork(context, operationRef)
    }
  }
  return BomSopAssistantOperationAdapter
}

function createServiceOperationAdapter(operationRef: string): Type<unknown> {
  @Injectable()
  @Adapter('operation', operationRef)
  class BomSopServiceOperationAdapter {
    readonly kind = 'operation' as const
    readonly ref = operationRef

    constructor(@Inject(BomSopPipelineService) private readonly service: BomSopPipelineService) {}

    execute(context: ProjectPipelineOperationContext) {
      return this.service.executeServiceOperation(context, operationRef)
    }

    inspect(context: ProjectPipelineOperationContext, receiptKey?: string) {
      return this.service.inspectServiceOperation(context, operationRef, receiptKey)
    }
  }
  return BomSopServiceOperationAdapter
}

function createPolicyAdapter(policyRef: string, candidateRoleKey?: string): Type<unknown> {
  @Injectable()
  @Adapter('policy', policyRef)
  class BomSopPolicyAdapter {
    readonly kind = 'policy' as const
    readonly ref = policyRef

    constructor(@Inject(BomSopPipelineService) private readonly service: BomSopPipelineService) {}

    evaluate(context: ProjectPipelineOperationContext) {
      return this.service.evaluatePolicy(context, policyRef)
    }

    decisionRecipientRoles(candidateSelectionKey: string, approval?: ApprovalRule) {
      return approval && candidateRoleKey === candidateSelectionKey ? BOM_SOP_HUMAN_ROLES : []
    }

    authorizeDecision(
      context: ProjectPipelineOperationContext,
      input: {
        candidateSelectionKey: string
        approval?: ApprovalRule
        outcome: string
        evidence: ProjectPipelineEvidenceRef[]
      }
    ) {
      return this.service.authorizeDecision(context, policyRef, input)
    }
  }
  return BomSopPolicyAdapter
}

export const BOM_SOP_ADAPTERS: readonly Type<unknown>[] = [
  BomSopSubjectAdapter,
  BomSopIdentitySchemaAdapter,
  BomSopEvidenceAdapter,
  ...BOM_SOP_WORK_NODES.map((node) => createResultSchemaAdapter(node.resultSchemaRef, node.nodeKey)),
  ...BOM_SOP_WORK_NODES
    .filter((node) => node.kind === 'assistant')
    .map((node) => createAssistantOperationAdapter(node.operationRef)),
  ...BOM_SOP_WORK_NODES
    .filter((node) => node.kind === 'service')
    .map((node) => createServiceOperationAdapter(node.operationRef)),
  ...BOM_SOP_POLICIES.map((policy) => createPolicyAdapter(policy.policyRef, policy.candidateRoleKey))
]

export const BOM_SOP_RUNTIME_PROVIDERS: readonly Type<unknown>[] = [
  BomSopPipelineContribution,
  ...BOM_SOP_ADAPTERS
]

export const BOM_SOP_PROVIDERS: readonly Type<unknown>[] = [
  BomSopPipelineService,
  ...BOM_SOP_RUNTIME_PROVIDERS
]
