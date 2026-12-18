import { sourceParserConfig } from './source-processing'
import type { KnowledgebaseProcessingOptionsResult } from '@xpert-ai/plugin-sdk'
import { sourceStatusLabel, studioI18n } from '../../remote-components/document-bom-studio/i18n'

const options: KnowledgebaseProcessingOptionsResult = { fileType: 'pdf', processor: 'ocr-provider', defaultProcessor: 'ocr-provider', defaultSource: 'knowledgebase', integrationRequired: true, providers: [], integrations: [], selectedIntegrationId: 'connection', parserConfig: { transformerType: 'ocr-provider', transformerIntegration: 'connection', transformer: { preserveRawOutput: true }, textSplitter: { chunkSize: 600 } } }

describe('Document Studio source settings', () => {
  it('preserves the host-resolved engine, integration and configured extraction settings', () => {
    expect(sourceParserConfig(options)).toEqual(options.parserConfig)
  })
  it('preserves spreadsheet evidence configuration and does not apply it to OCR engines', () => {
    const sheet = sourceParserConfig({ ...options, processor: 'default', fileType: 'xlsx', parserConfig: { spreadsheet: { includeHiddenSheets: true } } })
    expect(sheet).toMatchObject({ spreadsheet: { interpretation: 'form_document', emitCellAnchors: true, includeHiddenSheets: true } })
    expect(sourceParserConfig({ ...options, fileType: 'xlsx' })).toEqual(options.parserConfig)
  })
  it('translates every persisted source status and has a localized unknown fallback', () => {
    const cn = studioI18n('zh-Hans'); const en = studioI18n('en-US')
    expect(sourceStatusLabel(cn, 'recognized')).toBe('已识别')
    expect(sourceStatusLabel(en, 'recognized')).toBe('Recognized')
    for (const status of ['registered', 'recognizing', 'processing', 'reviewed', 'failed', 'unknown']) {
      expect(sourceStatusLabel(cn, status)).not.toBe(status)
      expect(sourceStatusLabel(en, status)).not.toBe(sourceStatusLabel(cn, status))
    }
  })
})
