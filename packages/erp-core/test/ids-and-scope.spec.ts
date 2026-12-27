import { describe, expect, it } from 'vitest'
import {
  erpArtifactNamespaceSchema,
  erpIdSchema,
  erpKindSchema,
  erpScopeSchema,
  assertErpRevision,
  assertErpScopeWithin,
  isErpScopeWithin,
  parseErpId,
  sameErpScope,
} from '../src/index.js'

const baseScope = erpScopeSchema.parse({
  tenantId: 'tenant-a',
  organizationId: 'org-a',
  workspaceId: 'workspace-a',
})

describe('ERP identity and scope contracts', () => {
  it('accepts stable ids and rejects display-like whitespace', () => {
    expect(parseErpId('journal-entry:001')).toBe('journal-entry:001')
    expect(() => erpIdSchema.parse(' journal entry 001 ')).toThrow()
    expect(() => erpArtifactNamespaceSchema.parse('Finance')).toThrow()
    expect(() => erpKindSchema.parse('Quote Decision')).toThrow()
  })

  it('requires tenant and organization scope', () => {
    expect(() => erpScopeSchema.parse({ tenantId: 'tenant-a' })).toThrow()
    expect(sameErpScope(baseScope, erpScopeSchema.parse({ ...baseScope }))).toBe(true)
    expect(
      isErpScopeWithin(baseScope, erpScopeSchema.parse({
        ...baseScope,
        projectId: 'project-a',
      })),
    ).toBe(true)
    expect(
      isErpScopeWithin(baseScope, erpScopeSchema.parse({
        ...baseScope,
        organizationId: 'org-b',
      })),
    ).toBe(false)
  })

  it('returns stable error codes for scope and revision conflicts', () => {
    try {
      assertErpScopeWithin(baseScope, erpScopeSchema.parse({
        ...baseScope,
        organizationId: 'org-b',
      }))
      throw new Error('expected scope mismatch')
    } catch (error) {
      expect(error).toMatchObject({ code: 'scope_mismatch' })
    }

    try {
      assertErpRevision(3, 4)
      throw new Error('expected revision conflict')
    } catch (error) {
      expect(error).toMatchObject({ code: 'revision_conflict' })
    }
  })
})
