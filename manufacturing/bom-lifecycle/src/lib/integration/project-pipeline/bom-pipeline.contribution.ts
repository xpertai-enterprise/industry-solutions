import { Injectable } from '@nestjs/common'
import { ProjectPipelineContributor, type ProjectPipelineContribution } from '@xpert-ai/plugin-sdk'
import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import { CREATABLE_FLOW_TEMPLATES } from '../../domain/flow/templates'
import { bomPipelineDefinition } from './bom-pipeline.mapping'
import { BOM_PIPELINE_FEATURE_TASK, BOM_PIPELINE_PROVIDER, BOM_PIPELINE_RUN_NODE, BOM_PIPELINE_SUBJECT } from './constants'

/** Discovery only: the Case retains its exact template/version and BOM resolves actual role Assistants. */
@Injectable()
@ProjectPipelineContributor('bom_lifecycle.templates')
export class BomPipelineContribution implements ProjectPipelineContribution {
  readonly key = 'bom_lifecycle.templates'
  readonly configurations: ProjectPipelineContribution['configurations']
  readonly descriptors: ProjectPipelineContribution['descriptors'] = [
    { kind: 'schema', ref: BOM_PIPELINE_SUBJECT },
    { kind: 'subject', ref: BOM_PIPELINE_SUBJECT, outputSchemaRef: BOM_PIPELINE_SUBJECT },
    { kind: 'projection', ref: BOM_PIPELINE_PROVIDER },
    { kind: 'presentation', ref: 'bom_lifecycle.flow@1' },
    { kind: 'action', ref: BOM_PIPELINE_RUN_NODE },
    { kind: 'action', ref: BOM_PIPELINE_FEATURE_TASK }
  ]

  constructor(registry: FlowTemplateRegistry) {
    this.configurations = CREATABLE_FLOW_TEMPLATES.map(source => {
      const template = bomPipelineDefinition(registry, { templateKey: source.templateKey, templateVersion: source.version })
      return {
        schemaVersion: 1,
        template,
        binding: {
          templateRef: `${template.key}@${template.version}`,
          // Portable role selectors are descriptive metadata, not installed Assistant IDs or dispatch authority.
          roleBindings: Object.fromEntries(template.roles.map(role => [role.key, { kind: 'assistant' as const, selectionKey: role.key }])),
          parameters: {}
        }
      }
    })
  }
}
