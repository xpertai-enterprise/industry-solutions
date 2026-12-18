import { readDrawingLibraryKnowledgebaseLink } from './drawing-library-workbench'

describe('DrawingLibraryWorkbench helpers', () => {
  it('reads knowledgebase metadata without repeating it in table rows', () => {
    expect(readDrawingLibraryKnowledgebaseLink({
      data: {
        meta: {
          table: { items: [{ id: 'drawing-1' }] },
          knowledgebase: { enabled: true, id: 'knowledgebase-1' }
        }
      }
    })).toEqual({ enabled: true, id: 'knowledgebase-1' })
  })

  it('keeps the link disabled when similarity has no configured knowledgebase', () => {
    expect(readDrawingLibraryKnowledgebaseLink({
      meta: { knowledgebase: { enabled: false } }
    })).toEqual({ enabled: false })
  })
})
