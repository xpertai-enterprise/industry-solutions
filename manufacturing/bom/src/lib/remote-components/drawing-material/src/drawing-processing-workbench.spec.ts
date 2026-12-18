import {
  evidenceSummary,
  extractionDisplayStatus,
  extractionFailureMessage,
  extractionTaskAction,
  extractPaged,
  reviewCellClass,
  reviewColumns
} from './drawing-processing-workbench'

describe('drawing processing workbench view model', () => {
  it.each(['fileName', 'documentMaterialNo', 'displayValue', 'unit', 'evidence'])(
    'keeps %s review values on one line',
    (column) => {
      expect(reviewCellClass(column)).toContain('whitespace-nowrap')
    }
  )

  it('builds a one-line evidence summary with page, method, and text', () => {
    expect(evidenceSummary({
      evidence: [{ page: 2, method: 'vlm_transcription', text: '内径: 20±0.3 mm' }]
    })).toBe('P2 · vlm_transcription · 内径: 20±0.3 mm')
  })

  it('hides redundant drawing and material columns in a selected drawing scope', () => {
    const columns = reviewColumns('characteristics', 'document')
    expect(columns).not.toContain('fileName')
    expect(columns).not.toContain('documentMaterialNo')
  })

  it('keeps drawing and material identity columns for global review', () => {
    const columns = reviewColumns('characteristics', 'global')
    expect(columns).toContain('fileName')
    expect(columns).toContain('documentMaterialNo')
  })

  it('shows start and restart as mutually exclusive status actions', () => {
    expect(extractionTaskAction('queued')).toBe('start')
    expect(extractionTaskAction('queued', 'dispatch-job-1')).toBeUndefined()
    expect(extractionTaskAction('extracting')).toBeUndefined()
    expect(extractionTaskAction('validated')).toBe('restart')
    expect(extractionTaskAction('needs_review')).toBe('restart')
    expect(extractionTaskAction('failed')).toBe('restart')
  })

  it('distinguishes queue dispatch failures from extraction failures', () => {
    expect(extractionDisplayStatus('failed', 'drawing_queue_dispatch_failed')).toBe('dispatch_failed')
    expect(extractionDisplayStatus('failed', 'assistant_dispatch_failed')).toBe('dispatch_failed')
    expect(extractionDisplayStatus('failed', 'assistant_task_failed')).toBe('extraction_failed')
    expect(extractionDisplayStatus('queued', undefined)).toBe('queued')
  })

  it('shows the persisted real failure message only for failed tasks', () => {
    expect(extractionFailureMessage({
      status: 'failed',
      runErrorMessage: 'Membership points limit exceeded.'
    })).toBe('Membership points limit exceeded.')
    expect(extractionFailureMessage({
      status: 'extracting',
      runErrorMessage: 'stale error'
    })).toBeUndefined()
  })

  it('extracts independent paged results from the host response envelope', () => {
    expect(extractPaged({
      data: {
        meta: {
          table: {
            items: [{ id: 'drawing-1' }],
            total: 12,
            page: 2,
            pageSize: 5
          }
        }
      }
    })).toEqual({
      items: [{ id: 'drawing-1' }],
      total: 12,
      page: 2,
      pageSize: 5
    })
  })
})
