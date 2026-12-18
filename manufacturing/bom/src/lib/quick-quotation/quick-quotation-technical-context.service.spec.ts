import {
  DrawingAttributeObservation,
  DrawingExtractionRun,
  DrawingMaterialCharacteristic,
  DrawingSourceDocument
} from '../drawing-material/drawing-material.entities'
import {
  QuickQuoteFeatureSourceBinding,
  QuickQuotationSourceDocument
} from './quick-quotation.entities'
import {
  buildTechnicalBomComponentContextSnapshot,
  type TechnicalContextSourceInput
} from './quick-quotation-technical-context.service'

describe('QuickQuotationTechnicalContextService', () => {
  it('captures validated component characteristics and unbound root supplements without flattening them', () => {
    const first = sourceInput('source-1', 'drawing-1', 'run-1', [
      characteristic('characteristic-1', 'rated_voltage', undefined, 'validated', ['observation-1']),
      characteristic('characteristic-2', 'effective_terminal_positions', undefined, 'confirmed', ['observation-2']),
      characteristic('characteristic-3', 'terminal.color', 'terminal[10]', 'validated', ['observation-3']),
      characteristic('characteristic-4', 'terminal.position', 'terminal[2]', 'confirmed', ['observation-4']),
      characteristic('characteristic-5', 'terminal.function', 'terminal[2]', 'candidate', ['observation-5']),
      characteristic('characteristic-6', 'terminal.wire_present', 'terminal[2]', 'rejected', ['observation-6'])
    ])
    const snapshot = buildTechnicalBomComponentContextSnapshot([first], [binding('rated_voltage')])

    expect(snapshot.sources).toEqual([expect.objectContaining({
      sourceDocumentId: 'source-1',
      drawingDocumentId: 'drawing-1',
      extractionRunId: 'run-1',
      categoryCode: 'motor_wiring_nameplate',
      registryVersion: '1.0.0'
    })])
    expect(snapshot.components.map((component) => component.componentPath)).toEqual(['terminal[2]', 'terminal[10]'])
    expect(snapshot.components[0]).toEqual(expect.objectContaining({
      sourceDocumentId: 'source-1',
      occurrenceIndex: 2,
      attributes: [expect.objectContaining({
        attributeCode: 'terminal.position',
        status: 'confirmed',
        evidence: [expect.objectContaining({
          observationId: 'observation-4',
          page: 1,
          evidenceText: 'terminal.position evidence',
          locator: expect.objectContaining({ sourceType: 'image' })
        })]
      })]
    }))
    expect(snapshot.supplementalAttributes.map((item) => item.attributeCode)).toEqual([
      'effective_terminal_positions'
    ])
    expect(snapshot.supplementalAttributes).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ attributeCode: 'rated_voltage' })
    ]))
    expect(snapshot.excludedCounts).toEqual({ unvalidated: 1, rejected: 1 })
  })

  it('keeps identical component paths from different sources separate', () => {
    const snapshot = buildTechnicalBomComponentContextSnapshot([
      sourceInput('source-1', 'drawing-1', 'run-1', [
        characteristic('characteristic-1', 'terminal.color', 'terminal[1]', 'validated', ['observation-1'])
      ]),
      sourceInput('source-2', 'drawing-2', 'run-2', [
        characteristic('characteristic-2', 'terminal.color', 'terminal[1]', 'validated', ['observation-2'])
      ])
    ], [])

    expect(snapshot.components).toHaveLength(2)
    expect(snapshot.components.map((component) => `${component.sourceDocumentId}:${component.componentPath}`)).toEqual([
      'source-1:terminal[1]',
      'source-2:terminal[1]'
    ])
  })
})

function sourceInput(
  sourceId: string,
  drawingId: string,
  runId: string,
  characteristics: DrawingMaterialCharacteristic[]
): TechnicalContextSourceInput {
  const observations = new Map<string, DrawingAttributeObservation>()
  for (const item of characteristics) {
    for (const observationId of item.sourceObservationIds) {
      observations.set(observationId, Object.assign(new DrawingAttributeObservation(), {
        id: observationId,
        documentId: drawingId,
        runId,
        rawAttributeName: item.attributeCode,
        rawValue: item.displayValue,
        evidenceText: `${item.attributeCode} evidence`,
        attributeCode: item.attributeCode,
        componentPath: item.componentPath,
        occurrenceIndex: Number(item.componentPath?.match(/\d+/)?.[0] ?? 1),
        region: 'table',
        method: 'vlm_semantic' as const,
        confidence: 0.96,
        polarity: 'positive' as const,
        page: 1,
        locator: {
          sourceType: 'image' as const,
          page: 1 as const,
          coordinateSpace: 'image_normalized_0_1' as const,
          box: { x: 0.1, y: 0.2, width: 0.3, height: 0.1 }
        }
      }))
    }
  }
  return {
    source: Object.assign(new QuickQuotationSourceDocument(), {
      id: sourceId,
      projectId: 'project-1',
      type: 'image' as const,
      name: `${sourceId}.jpg`,
      drawingDocumentId: drawingId,
      status: 'ready' as const
    }),
    drawing: Object.assign(new DrawingSourceDocument(), {
      id: drawingId,
      fileName: `${drawingId}.jpg`,
      sha256: drawingId,
      format: 'image' as const,
      fileRef: { source: 'workspace', filePath: `${drawingId}.jpg` },
      status: 'validated' as const,
      latestRunId: runId
    }),
    run: Object.assign(new DrawingExtractionRun(), {
      id: runId,
      documentId: drawingId,
      sequence: 1,
      current: true,
      status: 'validated' as const,
      categoryCode: 'motor_wiring_nameplate',
      registryVersion: '1.0.0',
      observationCount: observations.size,
      characteristicCount: characteristics.length,
      issueCount: 0,
      cropInspections: {}
    }),
    characteristics,
    observations
  }
}

function characteristic(
  id: string,
  attributeCode: string,
  componentPath: string | undefined,
  status: DrawingMaterialCharacteristic['status'],
  sourceObservationIds: string[]
): DrawingMaterialCharacteristic {
  return Object.assign(new DrawingMaterialCharacteristic(), {
    id,
    documentId: 'drawing',
    runId: 'run',
    categoryCode: 'motor_wiring_nameplate',
    registryVersion: '1.0.0',
    attributeCode,
    componentPath,
    normalizedValue: { kind: 'string' as const, value: attributeCode },
    displayValue: attributeCode,
    status,
    confidence: 0.95,
    origin: 'direct' as const,
    sourceObservationIds
  })
}

function binding(attributeCode: string): QuickQuoteFeatureSourceBinding {
  return Object.assign(new QuickQuoteFeatureSourceBinding(), {
    id: `binding-${attributeCode}`,
    versionId: 'version-1',
    featureKey: attributeCode,
    sourceKind: 'drawing_characteristic' as const,
    sourceCategoryCode: 'motor_wiring_nameplate',
    sourceAttributeCode: attributeCode,
    priority: 1,
    confirmationPolicy: 'manual' as const,
    active: true
  })
}
