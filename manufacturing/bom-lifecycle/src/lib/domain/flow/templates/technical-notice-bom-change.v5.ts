import { edge, template } from '../flow-template.builder'

/**
 * Technical-notice flow with a single governed review task for interpretation,
 * automatic PBOM selection and deterministic BOM-change approval. The underlying
 * interpretation, selection and plan artifacts remain independently versioned.
 */
export const TECHNICAL_NOTICE_BOM_CHANGE_V5 = template(
  'technical_notice_bom_change',
  5,
  'Technical notice to BOM',
  '技术通知单到 BOM',
  'Interpret the notice, automatically freeze its best exact reference PBOM and approve BOM changes in one workbench before materializing a Technical BOM.',
  '在一个工作台中解析通知单、自动冻结最优精确参考 PBOM 并审核 BOM 变更，随后物化技术 BOM。',
  [
    'external-technical-notice',
    'master-data-context',
    'technical-notice-bom-review',
    'technical-bom-draft',
    'new-material-router',
    'new-material',
    'technical-bom-lock',
    'flow-complete'
  ],
  [
    edge('external-technical-notice', 'master-data-context'),
    edge('master-data-context', 'technical-notice-bom-review'),
    edge('technical-notice-bom-review', 'technical-bom-draft'),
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
          'technical-notice-bom-review',
          'technical-bom-draft',
          'new-material',
          'technical-bom-lock'
        ]
      }
    ]
  }
)
