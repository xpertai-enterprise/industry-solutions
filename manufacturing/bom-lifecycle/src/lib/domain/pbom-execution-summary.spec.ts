import { combinedPbomExecutions } from './pbom-execution-summary'
it('combines extraction and document tasks once across all statuses', () => {
  expect(combinedPbomExecutions({ total: 2, succeeded: 2 }, { total: 13, processing: 1, draft: 2, blocked: 1, completed: 6, failed: 3 })).toEqual({total:15,queued:0,running:3,waiting:1,succeeded:8,failed:3})
})
it('handles empty sources without inventing counts', () => {
  expect(combinedPbomExecutions()).toEqual({total:0,queued:0,running:0,waiting:0,succeeded:0,failed:0})
})
