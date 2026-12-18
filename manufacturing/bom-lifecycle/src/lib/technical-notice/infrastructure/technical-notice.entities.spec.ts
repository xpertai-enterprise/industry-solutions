import 'reflect-metadata'
import { getMetadataArgsStorage } from 'typeorm'
import { TechnicalNoticeInterpretationEntity } from './technical-notice.entities'

jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (_namespace: string, key: string) => `test_${key}`
}))

describe('technical-notice interpretation persistence schema', () => {
  it('separates immutable artifact generation from mutable server edit revision', () => {
    const metadata = getMetadataArgsStorage()
    const artifactRevision = metadata.columns.find(
      (item) => item.target === TechnicalNoticeInterpretationEntity && item.propertyName === 'artifactRevision'
    )
    const revisionIndexes = metadata.indices.filter((item) => item.target === TechnicalNoticeInterpretationEntity)

    expect(artifactRevision?.options).toMatchObject({ type: 'integer', nullable: true })
    expect(revisionIndexes).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ columns: ['scopeKey', 'caseId', 'revision'], options: expect.objectContaining({ unique: true }) })
    ]))
    expect(revisionIndexes).toEqual(expect.arrayContaining([
      expect.objectContaining({ columns: ['scopeKey', 'caseId', 'artifactRevision'] })
    ]))
  })
})
