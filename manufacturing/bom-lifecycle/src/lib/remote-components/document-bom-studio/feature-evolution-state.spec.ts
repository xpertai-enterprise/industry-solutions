import { featureGapPresentation, featureEvolutionEditable } from './feature-evolution-state'
import type { StudioEvolution } from '../../document-bom/evolution/ui-contracts'

const gap = { status: 'proposed', requestId: 'request', taskStatus: 'succeeded', taskError: null } as StudioEvolution['gaps'][number]
const requests = (status: string) => [{ id: 'request', status, failureReasons: status === 'failed' ? ['Draft validation failed'] : [] }] as StudioEvolution['requests']

it.each(['locked', 'reused', undefined])('prevents another attempt for a noneditable product: %s', phase => {
  expect(featureEvolutionEditable(phase)).toBe(false)
})
it('allows draft products to retry without changing the lock policy', () => {
  expect(featureEvolutionEditable('features_draft')).toBe(true)
})

it.each(['failed', 'testing', 'pending_approval', 'published'])('shows candidate %s after the Agent has submitted the proposal', (status) => {
  expect(featureGapPresentation(gap, requests(status)).status).toBe(status)
})
it('shows the actual failure next to the requirement', () => {
  expect(featureGapPresentation(gap, requests('failed')).errors).toEqual(['Draft validation failed'])
})
it.each(['adopted', 'resolved', 'dismissed'])('preserves product completion %s over the shared request state', (status) => {
  expect(featureGapPresentation({ ...gap, status }, requests('published'))).toEqual({ status, errors: [] })
})
it('shows task failures before a request exists', () => {
  expect(featureGapPresentation({ ...gap, requestId: null, taskStatus: 'failed', taskError: 'Tool failed' }, [])).toEqual({ status: 'failed', errors: ['Tool failed'] })
})
it('shows a current-model warning while preserving the failed candidate audit record', () => {
  const failed = requests('failed')
  expect(featureGapPresentation({ ...gap, advisory: true }, failed)).toEqual({ status: 'advisory', errors: [] })
  expect(failed[0]).toMatchObject({ status: 'failed', failureReasons: ['Draft validation failed'] })
})
