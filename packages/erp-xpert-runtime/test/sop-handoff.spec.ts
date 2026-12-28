import 'reflect-metadata'
import { describe, expect, it } from 'vitest'
import { Reflector } from '@nestjs/core'
import { SopHandoffProvider, SOP_HANDOFF_PROVIDER_METADATA, STRATEGY_METADATA } from '../src/index.js'

describe('SOP Handoff provider compatibility bridge', () => {
  it('writes the metadata keys consumed by Xpert host discovery', () => {
    class Provider {}
    SopHandoffProvider('finance.posting-preview@1')(Provider)
    const reflector = new Reflector()

    expect(reflector.get(SOP_HANDOFF_PROVIDER_METADATA, Provider)).toBe('finance.posting-preview@1')
    expect(reflector.get(STRATEGY_METADATA, Provider)).toBe(SOP_HANDOFF_PROVIDER_METADATA)
  })
})
