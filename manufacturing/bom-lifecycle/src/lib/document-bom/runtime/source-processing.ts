import type { KnowledgebaseProcessingOptionsResult } from '@xpert-ai/plugin-sdk'
import { z } from 'zod/v3'
import { documentJsonSchema } from './contracts'


/** Preserve configured parser options; only supply BOM-specific spreadsheet evidence defaults. */
export function sourceParserConfig(options: KnowledgebaseProcessingOptionsResult) {
  const config = z.record(documentJsonSchema).parse(options.parserConfig)
  if (options.processor === 'default' && ['xlsx', 'xls', 'csv', 'tsv', 'ods'].includes(options.fileType)) {
    return { ...config, spreadsheet: { interpretation: 'form_document', contextUnit: 'workbook', oversizePolicy: 'sheet',
      maxChunkTokens: 5000, includeHiddenSheets: false, preserveMergedCells: true, emitCellAnchors: true,
      outputFormat: 'anchored_markdown', ...options.parserConfig.spreadsheet } }
  }
  return config
}
