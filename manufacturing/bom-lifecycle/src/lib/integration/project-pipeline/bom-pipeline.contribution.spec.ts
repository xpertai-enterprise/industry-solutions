import { checkProjectPipelineConfiguration, projectPipelineContributionSchema } from '@xpert-ai/contracts'
import { BomPipelineContribution } from './bom-pipeline.contribution'
import { FlowTemplateRegistry } from '../../domain/flow-template.registry'
import { CREATABLE_FLOW_TEMPLATES } from '../../domain/flow/templates'
import { BOM_CASE_PROJECT_TYPE } from '../../project-type'
import { bomPipelineDefinition } from './bom-pipeline.mapping'

describe('BOM provider-owned template catalog', () => {
  const registry = new FlowTemplateRegistry()
  const contribution = new BomPipelineContribution(registry)

  it('registers versions available for new projects from the canonical flow registry without a platform editing form', () => {
    const parsed = projectPipelineContributionSchema.parse(contribution)
    expect(parsed.configurations).toHaveLength(CREATABLE_FLOW_TEMPLATES.length)
    expect(parsed.forms).toBeUndefined()
    for (const source of CREATABLE_FLOW_TEMPLATES) {
      const definition = bomPipelineDefinition(registry, { templateKey: source.templateKey, templateVersion: source.version })
      const item = parsed.configurations.find(item => item.binding.templateRef === `${definition.key}@${definition.version}`)!
      expect(item.template).toEqual(definition)
      expect(item.template.projectTypes).toEqual([BOM_CASE_PROJECT_TYPE])
      expect(item.template.executionAuthority).toBe('provider')
      expect(item.binding.executorBindings).toBeUndefined()
      expect(checkProjectPipelineConfiguration(item, parsed.descriptors)).toMatchObject({ valid: true, issues: [] })
    }
  })
})
