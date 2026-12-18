/// <reference types="jest" />

import {
  allowedUploadSourceTypesFromOverview,
  defaultUploadSourceTypeFromOverview
} from './upload-source-types'

describe('Case upload source type projection', () => {
  it('uses the server-projected allowed list and default', () => {
    const overview = {
      flowTemplateKey: 'technical_notice_bom_change',
      allowedUploadSourceTypes: ['technical_notice', 'contract', 'bom'],
      defaultUploadSourceType: 'technical_notice'
    }
    const allowed = allowedUploadSourceTypesFromOverview(overview)

    expect(allowed).toEqual(['technical_notice', 'contract', 'bom'])
    expect(defaultUploadSourceTypeFromOverview(overview, allowed)).toBe('technical_notice')
  })

  it('falls back to the full upload catalog without exposing non-document evidence types', () => {
    const allowed = allowedUploadSourceTypesFromOverview({ flowTemplateKey: 'full_lifecycle' })

    expect(allowed).toEqual(expect.arrayContaining(['quotation', 'technical_notice', 'bom', 'drawing']))
    expect(allowed).not.toEqual(expect.arrayContaining(['plm', 'sap', 'human']))
    expect(defaultUploadSourceTypeFromOverview({ flowTemplateKey: 'full_lifecycle' }, allowed)).toBe('inquiry_form')
  })
})
