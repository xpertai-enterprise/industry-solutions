import { edge, template } from '../flow-template.builder'

export const FULL_LIFECYCLE_V4 = template(
  'full_lifecycle',
  4,
  'Full lifecycle',
  '征询到报产全流程',
  'Inquiry through accepted production release with business Assistant lanes and unowned logical graph nodes.',
  '从征询到 ERP/MES 报产回执；业务节点归属 Assistant 泳道，Router 与终点作为无泳道逻辑节点呈现。',
  [
    'source-package',
    'master-data-context',
    'requirement-baseline',
    'pbom-selection',
    'configuration-difference',
    'technical-bom-draft',
    'new-material-router',
    'new-material',
    'technical-bom-lock',
    'quotation',
    'contract',
    'production-release',
    'flow-complete'
  ],
  [
    edge('source-package', 'master-data-context'),
    edge('master-data-context', 'requirement-baseline'),
    edge('requirement-baseline', 'pbom-selection'),
    edge('pbom-selection', 'configuration-difference'),
    edge('configuration-difference', 'technical-bom-draft'),
    edge('technical-bom-draft', 'new-material-router'),
    edge('new-material-router', 'new-material', 'new_material_required'),
    edge('new-material-router', 'technical-bom-lock', 'new_material_not_required'),
    edge('new-material', 'technical-bom-lock'),
    edge('technical-bom-lock', 'quotation'),
    edge('quotation', 'contract'),
    edge('contract', 'production-release'),
    edge('production-release', 'flow-complete')
  ],
  {
    caseType: 'bom',
    laneBindings: [
      {
        laneKey: 'technical-inquiry',
        accountableRoleKey: 'technical_engineer',
        executionProfileKey: 'inquiry_engineering',
        nodeKeys: ['source-package']
      },
      {
        laneKey: 'bom-engineering',
        accountableRoleKey: 'bom_engineer',
        executionProfileKey: 'bom_engineering',
        nodeKeys: [
          'master-data-context',
          'requirement-baseline',
          'pbom-selection',
          'configuration-difference',
          'technical-bom-draft',
          'new-material',
          'technical-bom-lock'
        ]
      },
      {
        laneKey: 'commercial',
        accountableRoleKey: 'commercial_engineer',
        executionProfileKey: 'commercial_engineering',
        nodeKeys: ['quotation']
      },
      {
        laneKey: 'contract-fulfillment',
        accountableRoleKey: 'fulfillment_coordinator',
        executionProfileKey: 'fulfillment_coordination',
        nodeKeys: ['contract', 'production-release']
      }
    ]
  }
)
