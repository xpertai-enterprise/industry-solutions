import { edge, template } from '../flow-template.builder'

export const TECHNICAL_NOTICE_BOM_CHANGE_V3 = template(
  'technical_notice_bom_change',
  3,
  'Technical notice to PBOM',
  '技术通知单到 PBOM',
  'Create an independent Case with business Assistant lanes and unowned logical graph nodes.',
  '创建独立 Case；业务节点归属 Assistant 泳道，Router 与终点作为无泳道逻辑节点呈现。',
  [
    'external-technical-notice',
    'master-data-context',
    'technical-notice-baseline',
    'pbom-selection',
    'technical-notice-change-projection',
    'technical-bom-draft',
    'new-material-router',
    'new-material',
    'technical-bom-lock',
    'flow-complete'
  ],
  [
    edge('external-technical-notice', 'master-data-context'),
    edge('master-data-context', 'technical-notice-baseline'),
    edge('technical-notice-baseline', 'pbom-selection'),
    edge('pbom-selection', 'technical-notice-change-projection'),
    edge('technical-notice-change-projection', 'technical-bom-draft'),
    edge('technical-bom-draft', 'new-material-router'),
    edge('new-material-router', 'new-material', 'new_material_required'),
    edge('new-material-router', 'technical-bom-lock', 'new_material_not_required'),
    edge('new-material', 'technical-bom-lock'),
    edge('technical-bom-lock', 'flow-complete')
  ],
  {
    caseType: 'bom',
    laneBindings: [
      {
        laneKey: 'technical-inquiry',
        accountableRoleKey: 'technical_engineer',
        executionProfileKey: 'inquiry_engineering',
        nodeKeys: ['external-technical-notice']
      },
      {
        laneKey: 'bom-engineering',
        accountableRoleKey: 'bom_engineer',
        executionProfileKey: 'bom_engineering',
        nodeKeys: [
          'master-data-context',
          'technical-notice-baseline',
          'pbom-selection',
          'technical-notice-change-projection',
          'technical-bom-draft',
          'new-material',
          'technical-bom-lock'
        ]
      }
    ]
  }
)
