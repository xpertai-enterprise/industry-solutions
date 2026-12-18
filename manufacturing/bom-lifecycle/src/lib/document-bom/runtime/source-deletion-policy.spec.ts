import { productsReferenceSource, sourceDeletionBlocker } from './source-deletion-policy'

it.each(['recognized', 'reviewed', 'failed'])('allows removing an idle, unreferenced %s source', status => {
  expect(sourceDeletionBlocker({ status, referenced: false })).toBeUndefined()
})

it.each([
  { productsConfirmed: true, code: 'source_package_frozen' },
  { taskRunning: true, code: 'source_task_running' },
  { referenced: true, code: 'source_in_use' },
  { status: 'processing', code: 'source_processing' },
  { status: 'unexpected', code: 'source_status_unconfirmed' }
])('explains why the Studio must disable deletion: $code', ({ code, ...state }) => {
  expect(sourceDeletionBlocker({ status: 'recognized', referenced: false, ...state })).toMatchObject({ code, zh_Hans: expect.any(String), en_US: expect.any(String) })
})

it('checks references across all products and raw table rows', () => {
  const products = [
    { input: { sourceReferences: [{ sourceId: 'automotive-contract' }] } },
    { input: { sourceReferences: [], rawExtraction: { rows: [{ sourceId: 'automotive-order' }] } } }
  ]
  expect(productsReferenceSource(products, 'automotive-contract')).toBe(true)
  expect(productsReferenceSource(products, 'automotive-order')).toBe(true)
  expect(productsReferenceSource(products, 'unused-contract')).toBe(false)
})
