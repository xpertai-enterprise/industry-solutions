import { describe, expect, it } from 'vitest'
import { erpCanonicalJson, erpDigest } from '../src/index.js'

describe('ERP evidence digest', () => {
  it('normalizes object key order while preserving array order', () => {
    expect(erpCanonicalJson({ b: 2, a: 1 })).toBe('{"a":1,"b":2}')
    expect(erpDigest({ a: 1, b: 2 })).toBe(erpDigest({ b: 2, a: 1 }))
    expect(erpDigest([1, 2])).not.toBe(erpDigest([2, 1]))
  })
})
