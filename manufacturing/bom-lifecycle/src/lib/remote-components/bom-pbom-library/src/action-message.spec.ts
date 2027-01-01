import { PBOM_DOMAIN_INDEX_TIMEOUT_MS, pickDefaultSuperBomVersionId, readActionMessage } from './action-message'

describe('action-message helpers', () => {
  it('exposes the extended timeout for PBOM domain knowledge indexing', () => {
    expect(PBOM_DOMAIN_INDEX_TIMEOUT_MS).toBe(180_000)
  })

  it('reads plain strings, localized objects, and ignores missing values', () => {
    expect(readActionMessage('导入失败')).toBe('导入失败')
    expect(readActionMessage({ zh_Hans: '中文报错', en_US: 'English error' }, 'zh-Hans')).toBe('中文报错')
    expect(readActionMessage({ zh_Hans: '中文报错', en_US: 'English error' }, 'en-US')).toBe('English error')
    expect(readActionMessage({ en_US: 'Fallback EN' }, 'zh-Hans')).toBe('Fallback EN')
    expect(readActionMessage({ zh_Hans: '回退中文' }, 'en-US')).toBe('回退中文')
    expect(readActionMessage(undefined)).toBe('')
    expect(readActionMessage(123)).toBe('')
  })

  it('picks matching versionId, then contentHash, then most recent option, or empty when unavailable', () => {
    const options = [
      { id: 'ver-latest', contentHash: 'hash-latest' },
      { id: 'ver-hash', contentHash: 'hash-match' },
      { id: 'ver-id', contentHash: 'hash-other' }
    ]

    expect(pickDefaultSuperBomVersionId([], { binding: { versionId: 'ver-id' } })).toBe('')
    expect(
      pickDefaultSuperBomVersionId(options, {
        format: 'pbom-object-features',
        binding: { versionId: 'ver-id', contentHash: 'hash-match' }
      })
    ).toBe('ver-id')
    expect(
      pickDefaultSuperBomVersionId(options, {
        format: 'pbom-object-features-batch',
        packages: [{ binding: { versionId: 'foreign-id', contentHash: 'hash-match' } }]
      })
    ).toBe('ver-hash')
    expect(
      pickDefaultSuperBomVersionId(options, {
        format: 'pbom-object-features-batch',
        packages: [{ binding: { versionId: 'foreign-id', contentHash: 'foreign-hash' } }]
      })
    ).toBe('ver-latest')
    expect(pickDefaultSuperBomVersionId(options)).toBe('ver-latest')
  })
})
