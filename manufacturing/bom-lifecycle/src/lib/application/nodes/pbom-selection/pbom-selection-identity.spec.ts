jest.mock('@xpert-ai/plugin-sdk', () => ({
  pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`
}))

import type { PbomRootEntity } from '../../../infrastructure/entities'
import {
  compareAssessedPbomCandidates,
  resolvePbomRecallRootIds,
  selectAutomaticReferenceCandidate,
  technicalNoticeIdentityMatches
} from './pbom-selection.service'

describe('technical-notice PBOM identity gate', () => {
  const root = {
    itemNumber: 'AUTO-MOTOR-001',
    rootExternalKey: 'PBOM-AUTO-MOTOR-001',
    name: 'Automotive traction motor PBOM',
    description: 'Source work order AUTO-WO-2026-001',
    version: '2.2.1',
    productFamily: 'AUTOMOTIVE_MOTOR'
  } as PbomRootEntity

  it('allows human selection only when the required PBOM identity matches exactly', () => {
    expect(technicalNoticeIdentityMatches(root, {
      itemNumbers: ['AUTO-MOTOR-001'], versions: ['2.2.1'], productFamilies: ['AUTOMOTIVE MOTOR']
    })).toBe(true)
    expect(technicalNoticeIdentityMatches(root, {
      itemNumbers: ['AUTO-MOTOR-999'], versions: ['2.2.1'], productFamilies: []
    })).toBe(false)
  })

  it('does not let a free-form product hint veto an exact PBOM item identity', () => {
    expect(technicalNoticeIdentityMatches(root, {
      itemNumbers: ['AUTO-MOTOR-001'],
      versions: [],
      productFamilies: ['YBX5-132S1-2THWF2']
    })).toBe(true)
    expect(technicalNoticeIdentityMatches(root, {
      itemNumbers: ['AUTO-MOTOR-001'],
      versions: ['9.9.9'],
      productFamilies: ['YBX5-132S1-2THWF2']
    })).toBe(false)
  })

  it('does not treat an identity embedded only in descriptive text as an exact PBOM number', () => {
    expect(technicalNoticeIdentityMatches(root, {
      itemNumbers: ['AUTO-WO-2026-001'],
      versions: [],
      productFamilies: []
    })).toBe(false)
    expect(technicalNoticeIdentityMatches(root, {
      itemNumbers: ['AUTO-WO-2026-999'],
      versions: [],
      productFamilies: []
    })).toBe(false)
  })

  it('broadens a zero-result Feature facet only for technical-notice identity recall', () => {
    expect(resolvePbomRecallRootIds(['root-a', 'root-b'], [], true)).toEqual({
      rootIds: ['root-a', 'root-b'],
      expandedForTechnicalNoticeIdentity: true
    })
    expect(resolvePbomRecallRootIds(['root-a', 'root-b'], [], false)).toEqual({
      rootIds: [],
      expandedForTechnicalNoticeIdentity: false
    })
    expect(resolvePbomRecallRootIds(['root-a', 'root-b'], ['root-b'], true)).toEqual({
      rootIds: ['root-b'],
      expandedForTechnicalNoticeIdentity: false
    })
  })

  it('ranks exact eligible PBOM revisions deterministically by score, confidence, revision, time and stable id', () => {
    const candidate = (id: string, revision: number, importedAt: string, score = 0.9, confidence = 0.9) => ({
      root: {
        ...root,
        id,
        revision,
        importedAt: new Date(importedAt),
        updatedAt: new Date(importedAt)
      } as PbomRootEntity,
      assessment: { eligible: true, score, confidence, scoreBreakdown: { identityMatched: true } }
    })
    const candidates = [
      candidate('root-b', 2, '2026-01-02T00:00:00.000Z'),
      candidate('root-c', 3, '2026-01-01T00:00:00.000Z'),
      candidate('root-a', 3, '2026-01-03T00:00:00.000Z')
    ]
    expect([...candidates].sort(compareAssessedPbomCandidates).map((item) => item.root.id)).toEqual(['root-a', 'root-c', 'root-b'])
  })

  it('uses the stable root id for a complete ranking tie', () => {
    const candidate = (id: string) => ({
      root: {
        ...root,
        id,
        revision: 4,
        importedAt: new Date('2026-01-03T00:00:00.000Z'),
        updatedAt: new Date('2026-01-03T00:00:00.000Z')
      } as PbomRootEntity,
      assessment: { eligible: true, score: 0.9, confidence: 0.9, scoreBreakdown: { identityMatched: true } }
    })
    expect([candidate('root-b'), candidate('root-a')].sort(compareAssessedPbomCandidates).map((item) => item.root.id))
      .toEqual(['root-a', 'root-b'])
  })

  it('blocks automatic selection when only a similar non-identity candidate is eligible', () => {
    const similar = {
      root: { ...root, id: 'root-similar', revision: 1, importedAt: new Date(), updatedAt: new Date() } as PbomRootEntity,
      assessment: { eligible: true, score: 0.99, confidence: 0.99, scoreBreakdown: { identityMatched: false } }
    }
    expect(selectAutomaticReferenceCandidate([similar])).toBeUndefined()
  })
})
