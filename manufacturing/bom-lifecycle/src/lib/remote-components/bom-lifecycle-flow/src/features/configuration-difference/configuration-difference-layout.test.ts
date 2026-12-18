import { readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('Configuration Difference workspace layout contract', () => {
  const source = readFileSync(join(__dirname, 'ConfigurationDifferenceWorkspace.tsx'), 'utf8')
  const i18nSource = readFileSync(join(__dirname, '../../i18n.ts'), 'utf8')

  it('separates the full-height queue from the focused detail view', () => {
    expect(source).toContain('value={reviewPane}')
    expect(source).toContain('data-testid="difference-queue-tab"')
    expect(source).toContain('data-testid="difference-detail-tab"')
    expect(source).toContain('data-testid="difference-queue-panel"')
    expect(source).toContain('data-testid="difference-detail-panel"')
    expect(source).toContain('className="min-h-0 flex-1 overflow-auto"')
  })

  it('preserves the nested decision, structure, evidence and Agent tabs', () => {
    expect(source).toContain('value={detailTab}')
    for (const value of ['decision', 'structure', 'evidence', 'agent']) {
      expect(source).toContain(`<TabsTrigger value="${value}"`)
    }
  })

  it('supports returning to the queue and moving between selected differences', () => {
    expect(source).toContain('data-testid="difference-back-to-queue"')
    expect(source).toContain('data-testid="difference-previous"')
    expect(source).toContain('data-testid="difference-next"')
    expect(source).toContain("setReviewPane('detail')")
    expect(i18nSource).toContain("'configurationDifference.backToQueue': '返回队列'")
  })
})
