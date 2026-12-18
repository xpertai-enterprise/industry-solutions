import { technicalContextViewModel } from './technical-context-model'

describe('technicalContextViewModel', () => {
  it('sorts component paths naturally and exposes evidence targets', () => {
    const model = technicalContextViewModel({
      sources: [{ sourceDocumentId: 'source-1' }],
      components: [{ sourceDocumentId: 'source-1', componentPath: 'terminal[10]', attributes: [attribute('c-10', 'terminal.color')] },
        { sourceDocumentId: 'source-1', componentPath: 'terminal[2]', attributes: [attribute('c-2', 'terminal.position')] }],
      supplementalAttributes: [attribute('supplemental', 'effective_terminal_positions')],
      excludedCounts: { unvalidated: 3, rejected: 1 }
    })

    expect(model).toEqual(expect.objectContaining({
      sourceCount: 1,
      componentCount: 2,
      componentAttributeCount: 2,
      supplementalAttributeCount: 1,
      excludedUnvalidatedCount: 3,
      excludedRejectedCount: 1
    }))
    expect(model.components.map((component) => component.componentPath)).toEqual(['terminal[2]', 'terminal[10]'])
    expect(model.components[0].attributes[0].evidence).toEqual(expect.objectContaining({
      sourceDocumentId: 'source-1',
      key: 'terminal.position',
      evidence: expect.objectContaining({
        page: 1,
        evidenceText: 'table row',
        box: { x: 0.1, y: 0.2, width: 0.3, height: 0.1 }
      })
    }))
  })

  it('returns a stable empty state for old revisions without a snapshot', () => {
    expect(technicalContextViewModel(undefined)).toEqual({
      sourceCount: 0,
      componentCount: 0,
      componentAttributeCount: 0,
      supplementalAttributeCount: 0,
      excludedUnvalidatedCount: 0,
      excludedRejectedCount: 0,
      components: [],
      supplementalAttributes: []
    })
  })
})

function attribute(characteristicId: string, attributeCode: string) {
  return {
    sourceDocumentId: 'source-1',
    characteristicId,
    attributeCode,
    displayValue: 'value',
    status: 'validated',
    confidence: 0.96,
    evidence: [{
      page: 1,
      evidenceText: 'table row',
      locator: { box: { x: 0.1, y: 0.2, width: 0.3, height: 0.1 } }
    }]
  }
}
