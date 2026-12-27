import { describe, expect, it } from 'vitest'
import { describeXpertToolProvider } from '@xpert-ai/plugin-sdk'
import { FinanceErpTools } from './erp-tools.js'

describe('Finance ERP native read-only tools', () => {
  it('registers the provider and exposes only safe read tools', () => {
    const descriptor = describeXpertToolProvider(new FinanceErpTools(undefined as never))

    expect(descriptor.options).toMatchObject({
      provider: 'finance_erp_tools',
      componentKey: 'finance-erp-tools'
    })
    expect(descriptor.tools.map(({ options }) => options.name)).toEqual([
      'finance_erp_read_reference',
      'finance_erp_build_posting_preview'
    ])
    for (const { options } of descriptor.tools) {
      expect(options.middleware).toBe(false)
      expect(options.mcp).toMatchObject({
        behavior: { risk: 'read', sideEffect: 'none', idempotency: 'safe' },
        requiredContext: ['tenant', 'organization', 'principal', 'execution'],
        visibility: ['model', 'app']
      })
    }
  })
})
