/// <reference types="jest" />

import {
  DEFAULT_PROFILE_ACTIVE_TAB,
  PROFILE_ACTIVE_TABS
} from './preamble'

describe('data maintenance navigation', () => {
  it('keeps Standard PBOM maintenance outside the data maintenance tabs', () => {
    expect(PROFILE_ACTIVE_TABS).toEqual(['productProfiles', 'materialMaster'])
    expect(PROFILE_ACTIVE_TABS).not.toContain('maintenance')
    expect(DEFAULT_PROFILE_ACTIVE_TAB).toBe('productProfiles')
  })
})
