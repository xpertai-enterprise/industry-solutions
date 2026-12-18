import { edge, template } from '../flow-template.builder'

/**
 * Technical-notice flow whose dynamic interpretation contract is frozen from
 * the Case master-data context and whose BOM operations are human-confirmed
 * before deterministic Technical BOM materialization.
 */
export const TECHNICAL_NOTICE_BOM_CHANGE_V4 = template(
  'technical_notice_bom_change',
  4,
  'Technical notice to BOM',
  '技术通知单到 BOM',
  'Interpret a technical notice with the Case-frozen Super BOM model, compile a governed change plan and materialize a Technical BOM.',
  '使用 Case 锁定的超级 BOM 模型解释技术通知单，编译受控变更计划并物化技术 BOM。',
  [
    'external-technical-notice',
    'master-data-context',
    'technical-notice-interpretation',
    'pbom-selection',
    'bom-change-plan',
    'technical-bom-draft',
    'new-material-router',
    'new-material',
    'technical-bom-lock',
    'flow-complete'
  ],
  [
    edge('external-technical-notice', 'master-data-context'),
    edge('master-data-context', 'technical-notice-interpretation'),
    edge('technical-notice-interpretation', 'pbom-selection'),
    edge('pbom-selection', 'bom-change-plan'),
    edge('bom-change-plan', 'technical-bom-draft'),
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
          'technical-notice-interpretation',
          'pbom-selection',
          'bom-change-plan',
          'technical-bom-draft',
          'new-material',
          'technical-bom-lock'
        ]
      }
    ]
  }
)
