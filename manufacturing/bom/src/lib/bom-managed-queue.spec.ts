jest.mock('@xpert-ai/plugin-sdk', () => ({
  resolveTenantGlobalScopeKey: jest.fn((tenantId?: string | null) => tenantId ? `tenant-scope:${tenantId}` : 'global')
}))

import { resolveTenantGlobalScopeKey } from '@xpert-ai/plugin-sdk'
import { resolveBomManagedQueueScopeKey } from './bom-managed-queue'

describe('BOM managed queue scope', () => {
  it('uses the host tenant-global scope resolver', () => {
    expect(resolveBomManagedQueueScopeKey({ tenantId: 'tenant-1' })).toBe('tenant-scope:tenant-1')
    expect(resolveTenantGlobalScopeKey).toHaveBeenCalledWith('tenant-1')
  })
})
