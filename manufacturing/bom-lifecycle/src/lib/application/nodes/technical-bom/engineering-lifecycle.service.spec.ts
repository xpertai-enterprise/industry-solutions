jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import { technicalBomAppliedAttributes } from './engineering-lifecycle.service'

describe('Technical BOM materialization', () => {
  it('retains every accepted attribute update that targets the same PBOM node', () => {
    expect(technicalBomAppliedAttributes([
      { resolution: { attributeKey: 'fastener_material', attributeValue: 'stainless_steel' } },
      { resolution: { attributeKey: 'bearing_brand', attributeValue: 'SKF' } },
      { resolution: { action: 'update' } }
    ])).toEqual({
      fastener_material: 'stainless_steel',
      bearing_brand: 'SKF'
    })
  })
})
