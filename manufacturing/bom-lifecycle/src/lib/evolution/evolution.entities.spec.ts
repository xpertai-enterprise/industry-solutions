import 'reflect-metadata'
import { getMetadataArgsStorage } from 'typeorm'
import { BomEvolutionExecutionBundleEntity } from './evolution.entities'

jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (_namespace: string, key: string) => `test_${key}`
}))

describe('BOM Evolution persistence schema', () => {
  it('stores algorithm-prefixed Capability Bundle hashes without truncation', () => {
    const bundleHash = `sha256:${'a'.repeat(64)}`
    const column = getMetadataArgsStorage().columns.find(
      (item) => item.target === BomEvolutionExecutionBundleEntity && item.propertyName === 'bundleHash'
    )

    expect(bundleHash).toHaveLength(71)
    expect(column?.options).toMatchObject({ type: 'varchar', length: 160 })
  })
})
