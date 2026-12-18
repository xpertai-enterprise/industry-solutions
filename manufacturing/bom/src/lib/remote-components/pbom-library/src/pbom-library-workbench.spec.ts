import { readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('Standard PBOM library workbench source contracts', () => {
  const source = readFileSync(join(__dirname, 'main.tsx'), 'utf8')
  const profileReviewSource = readFileSync(join(__dirname, 'product-profile-review.tsx'), 'utf8')

  it('keeps every product-profile basic-attribute cell on one line', () => {
    expect(profileReviewSource).toContain('<TableHead className="w-56 whitespace-nowrap">{t.attribute}</TableHead>')
    expect(profileReviewSource).toContain('<TableHead className="min-w-64 whitespace-nowrap">{t.evidence}</TableHead>')
    expect(profileReviewSource).toContain('<TableCell className="whitespace-nowrap font-medium">')
    expect(profileReviewSource).toContain('<TableCell className="whitespace-nowrap font-mono text-xs">')
    expect(profileReviewSource).toContain('<TableCell className="max-w-96 whitespace-nowrap">')
  })

  it('keeps the Quick Quotation product-profile attribute table on one line per cell', () => {
    expect(source).toContain(
      '<TableHead className="whitespace-nowrap">{t.attribute}</TableHead><TableHead className="whitespace-nowrap">{t.attributeKey}</TableHead><TableHead className="whitespace-nowrap">{t.normalizedValue}</TableHead>'
    )
    expect(source).toContain(
      '<TableCell className="whitespace-nowrap font-medium">{stringValue(attribute[\'label\']) || key || \'—\'}</TableCell>'
    )
  })

  it('presents static Quick Quotation readiness without implying that runtime matching has run', () => {
    expect(source).toContain("quickQuotationConfig: '快速报价配置'")
    expect(source).toContain("staticReadiness: '静态配置检查'")
    expect(source).toContain("runtimeNotRun: '此处尚未执行运行时匹配'")
    expect(source).not.toContain("superBomRelationship: '超级 BOM 关联'")
    expect(source).not.toContain("matchReady: '候选匹配已就绪'")
    expect(source).not.toContain("relationshipReady: '关联契约完整'")
  })

  it('selects a published Super BOM before mapping from the product-profile panel', () => {
    expect(source).not.toContain('onClick={() => void understandRoot(root)}')
    expect(source).toContain('onUnderstand={openUnderstandingTarget}')
    expect(source).toContain("{ rootId, superBomVersionId, limit: 80 }")
    expect(source).toContain('<UnderstandingTargetDialog')
    expect(profileReviewSource).toContain('{t.understand}')
  })

  it('provides explicit attribute review and profile activation actions with AlertDialog confirmation', () => {
    expect(source).toContain("run('review_imported_bom_profile_attributes'")
    expect(source).toContain("run('activate_imported_bom_profile'")
    expect(profileReviewSource).toContain('批量确认')
    expect(profileReviewSource).toContain('退回待确认')
    expect(profileReviewSource).toContain('确认并启用画像')
    expect(profileReviewSource).toContain('<AlertDialog')
    expect(profileReviewSource).not.toContain('window.confirm')
  })

  it('downloads generated templates through a host-issued file access grant', () => {
    expect(source).toContain("request('requestFileAccess', { fileKey, purpose: 'download' })")
    expect(source).toContain('responseRoot(await requestFileAccess(fileKey))')
    expect(source).not.toContain("stringValue(file?.['fileUrl'])")
  })
})
