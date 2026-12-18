import { edge, template } from '../flow-template.builder'

export const SALES_INQUIRY_V1 = template(
  'sales_inquiry',
  1,
  'Sales technical inquiry',
  '销售技术征询',
  'Qualify a sales inquiry, compare reference PBOMs and hand off one governed result to BOM engineering or IPD.',
  '完成销售征询、参考 PBOM 比选，并将一个受控结论移交到 BOM 工程或 IPD。',
  [
    'sales-inquiry-intake',
    'sales-inquiry-parameters',
    'sales-inquiry-source-package',
    'sales-inquiry-classification',
    'sales-inquiry-route-router',
    'sales-inquiry-technical-review',
    'sales-inquiry-pbom-selection',
    'sales-inquiry-agreement',
    'sales-inquiry-bom-handoff',
    'sales-inquiry-ipd-handoff',
    'flow-complete'
  ],
  [
    edge('sales-inquiry-intake', 'sales-inquiry-parameters'),
    edge('sales-inquiry-parameters', 'sales-inquiry-source-package'),
    edge('sales-inquiry-source-package', 'sales-inquiry-classification'),
    edge('sales-inquiry-classification', 'sales-inquiry-route-router'),
    edge('sales-inquiry-route-router', 'sales-inquiry-pbom-selection', 'standard_product'),
    edge('sales-inquiry-route-router', 'sales-inquiry-technical-review', 'derivative_product'),
    edge('sales-inquiry-technical-review', 'sales-inquiry-pbom-selection'),
    edge('sales-inquiry-route-router', 'sales-inquiry-ipd-handoff', 'new_product_ipd'),
    edge('sales-inquiry-pbom-selection', 'sales-inquiry-agreement'),
    edge('sales-inquiry-agreement', 'sales-inquiry-bom-handoff'),
    edge('sales-inquiry-bom-handoff', 'flow-complete'),
    edge('sales-inquiry-ipd-handoff', 'flow-complete')
  ],
  {
    caseType: 'sales_inquiry',
    laneBindings: [
      {
        laneKey: 'sales-inquiry',
        accountableRoleKey: 'sales_engineer',
        executionProfileKey: 'sales_inquiry_coordination',
        nodeKeys: ['sales-inquiry-intake', 'sales-inquiry-parameters']
      },
      {
        laneKey: 'technical-inquiry',
        accountableRoleKey: 'technical_engineer',
        executionProfileKey: 'inquiry_engineering',
        nodeKeys: [
          'sales-inquiry-source-package',
          'sales-inquiry-classification',
          'sales-inquiry-technical-review',
          'sales-inquiry-agreement',
          'sales-inquiry-ipd-handoff'
        ]
      },
      {
        laneKey: 'bom-engineering',
        accountableRoleKey: 'bom_engineer',
        executionProfileKey: 'bom_engineering',
        nodeKeys: ['sales-inquiry-pbom-selection', 'sales-inquiry-bom-handoff']
      }
    ]
  }
)
