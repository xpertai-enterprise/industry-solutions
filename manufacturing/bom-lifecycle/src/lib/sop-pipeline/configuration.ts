import { Injectable } from '@nestjs/common'
import {
  projectPipelineConfigurationFormSchema,
  projectPipelineConfigurationSchema,
  type ProjectPipelineConfiguration,
  type ProjectPipelineConfigurationForm,
  type ProjectPipelineExtensionDescriptor
} from '@xpert-ai/contracts'
import { ProjectPipelineContributor, type ProjectPipelineContribution } from '@xpert-ai/plugin-sdk'
import {
  BOM_SOP_CONTRIBUTION_KEY,
  BOM_SOP_HUMAN_ROLES,
  BOM_SOP_IDENTITY_SCHEMA_REF,
  BOM_SOP_POLICIES,
  BOM_SOP_SERVICE_ROLE,
  BOM_SOP_SERVICE_SELECTION_KEY,
  BOM_SOP_SERVICE_SLOT,
  BOM_SOP_SPECS,
  BOM_SOP_SUBJECT_REF,
  BOM_SOP_WORK_NODES,
  type BomSopSpec
} from './definition'

function buildConfiguration(spec: BomSopSpec): ProjectPipelineConfiguration {
  const roleBindings = Object.fromEntries(
    spec.humanGates.map((selectionKey) => [
      selectionKey,
      {
        kind: 'human' as const,
        selectionKey,
        approval: { projectRoles: [...BOM_SOP_HUMAN_ROLES] }
      }
    ])
  )

  const executorBindings = {
    ...Object.fromEntries(
      spec.assistantSlots.map((slot) => [
        slot.slot,
        {
          kind: 'assistant' as const,
          roleKey: slot.roleKey,
          selectionKey: null,
          appointmentId: null
        }
      ])
    ),
    [BOM_SOP_SERVICE_SLOT]: {
      kind: 'service' as const,
      roleKey: BOM_SOP_SERVICE_ROLE,
      selectionKey: BOM_SOP_SERVICE_SELECTION_KEY
    }
  }

  const parsed = projectPipelineConfigurationSchema.parse({
    schemaVersion: 1,
    template: spec.definition,
    binding: {
      templateRef: spec.templateRef,
      roleBindings,
      executorBindings,
      parameters: {},
      limits: {
        maxConcurrentExecutions: 1,
        maxTechnicalAttemptsPerNode: 3
      }
    }
  })

  if (parsed.template.executionAuthority !== 'platform') {
    throw new Error(`BOM_SOP_AUTHORITY_REQUIRED:${spec.templateRef}`)
  }
  return parsed
}

function buildForm(spec: BomSopSpec): ProjectPipelineConfigurationForm {
  return projectPipelineConfigurationFormSchema.parse({
    templateRef: spec.templateRef,
    description: {
      en_US: spec.description.en_US,
      zh_Hans: spec.description.zh_Hans
    },
    assistantSlots: spec.assistantSlots.map((slot) => ({
      slot: slot.slot,
      label: {
        en_US: slot.label.en_US,
        zh_Hans: slot.label.zh_Hans
      }
    })),
    parameters: []
  })
}

function buildDescriptors(): ProjectPipelineExtensionDescriptor[] {
  const resultSchemaByWork = new Map(
    BOM_SOP_WORK_NODES.map((node) => [`${node.definitionKey}:${node.nodeKey}`, node.resultSchemaRef])
  )

  const descriptors: ProjectPipelineExtensionDescriptor[] = [
    { kind: 'schema', ref: BOM_SOP_IDENTITY_SCHEMA_REF },
    { kind: 'subject', ref: BOM_SOP_SUBJECT_REF, outputSchemaRef: BOM_SOP_IDENTITY_SCHEMA_REF }
  ]

  for (const work of BOM_SOP_WORK_NODES) {
    const inputs = Object.fromEntries(
      Object.entries(work.inputs).map(([port, input]) => {
        if (input.from === 'subject') {
          return [port, { schemaRef: BOM_SOP_IDENTITY_SCHEMA_REF, cardinality: 'one' as const }]
        }
        const schemaRef = input.port === 'decision'
          ? 'platform.human-decision@1'
          : resultSchemaByWork.get(`${work.definitionKey}:${input.nodeKey}`) ?? BOM_SOP_IDENTITY_SCHEMA_REF
        return [port, { schemaRef, cardinality: 'one' as const }]
      })
    )
    descriptors.push(
      { kind: 'schema', ref: work.resultSchemaRef },
      {
        kind: 'operation',
        ref: work.operationRef,
        effects: 'isolated_write',
        idempotency: 'keyed_receipt',
        retry: 'after_confirmed_failure',
        requiredCapabilities: [],
        inputs,
        outputs: { result: work.resultSchemaRef }
      }
    )
  }

  for (const policy of BOM_SOP_POLICIES) {
    descriptors.push({
      kind: 'policy',
      ref: policy.policyRef,
      outcomes: policy.outcomes
    })
  }

  return descriptors
}

export const BOM_SOP_CONFIGURATIONS: readonly ProjectPipelineConfiguration[] = BOM_SOP_SPECS.map(buildConfiguration)
export const BOM_SOP_FORMS: readonly ProjectPipelineConfigurationForm[] = BOM_SOP_SPECS.map(buildForm)
export const BOM_SOP_DESCRIPTORS: readonly ProjectPipelineExtensionDescriptor[] = buildDescriptors()

@Injectable()
@ProjectPipelineContributor(BOM_SOP_CONTRIBUTION_KEY)
export class BomSopPipelineContribution implements ProjectPipelineContribution {
  readonly key = BOM_SOP_CONTRIBUTION_KEY
  readonly configurations = [...BOM_SOP_CONFIGURATIONS]
  readonly descriptors = [...BOM_SOP_DESCRIPTORS]
  readonly forms = [...BOM_SOP_FORMS]
}
