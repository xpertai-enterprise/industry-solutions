import { readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('sales reconciliation assistant template', () => {
  it('contributes the required plugin capabilities and a discoverable workflow middleware edge', () => {
    const dsl = readFileSync(
      join(process.cwd(), 'src', 'xpert-sales-reconciliation-assistant.yaml'),
      'utf8'
    )
    const contribution = readFileSync(
      join(process.cwd(), 'src', 'lib', 'reconciliation.templates.ts'),
      'utf8'
    )

    expect(contribution).toContain('requiredPlugins: [SALES_RECONCILIATION_PLUGIN_NAME]')
    expect(contribution).toContain('capabilities: [SALES_RECONCILIATION_FEATURE, SALES_RECONCILIATION_AUTOMATION_FEATURE]')
    expect(dsl).toMatch(
      /connections:\s+- type: workflow\s+key: Connection_SalesReconciliation\s+from: Agent_SalesReconciliation\s+to: Middleware_SalesReconciliation/
    )
  })
})
