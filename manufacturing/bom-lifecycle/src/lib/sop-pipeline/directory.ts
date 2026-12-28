import type { ProjectPipelineDirectory } from '@xpert-ai/contracts'
import { BOM_SOP_CONTRIBUTION_KEY, BOM_SOP_SPECS } from './definition'

export const BOM_LIFECYCLE_PROJECT_PIPELINES: ProjectPipelineDirectory = {
  scenarios: BOM_SOP_SPECS.map((spec) => ({
    sopKey: spec.sopKey,
    title: {
      en_US: spec.title.en_US,
      zh_Hans: spec.title.zh_Hans
    },
    launchAssistant: { primary: true },
    targets: [
      {
        contributionKey: BOM_SOP_CONTRIBUTION_KEY,
        templateRef: spec.templateRef
      }
    ]
  })),
  entrypoints: [
    {
      assistant: { primary: true },
      projectTypeKey: 'sop_delivery',
      sopKeys: [
        'bom_sop.contract_to_bom@1',
        'bom_sop.full_lifecycle@1',
        'bom_sop.sales_inquiry@1',
        'bom_sop.technical_notice@1'
      ]
    },
    {
      assistant: { memberKey: 'sales_inquiry_coordinator' },
      projectTypeKey: 'sop_delivery',
      sopKeys: ['bom_sop.sales_inquiry@1']
    },
    {
      assistant: { memberKey: 'inquiry_engineer' },
      projectTypeKey: 'sop_delivery',
      sopKeys: ['bom_sop.contract_to_bom@1', 'bom_sop.technical_notice@1']
    },
    {
      assistant: { memberKey: 'bom_engineer' },
      projectTypeKey: 'sop_delivery',
      sopKeys: [
        'bom_sop.contract_to_bom@1',
        'bom_sop.full_lifecycle@1',
        'bom_sop.technical_notice@1'
      ]
    }
  ]
}
