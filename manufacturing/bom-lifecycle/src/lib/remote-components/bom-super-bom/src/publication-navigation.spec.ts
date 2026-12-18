jest.mock('@xpert-ai/contracts', () => ({ WORKBENCH_AGENT_EVOLUTION_CHANGE_TARGET: 'agent-evolution.change' }))
import { publicationNavigation } from './publication-navigation'

it('routes only explicitly linked evolution drafts to their exact request', () => {
  const version = { id: 'draft', evolutionRequestId: 'request' }
  expect(publicationNavigation(version, { ...version, evolutionChangeId: 'change' })).toEqual({ kind: 'reviewed', payload: { target: 'agent-evolution.change', changeId: 'change' } })
  expect(publicationNavigation(version, undefined)).toEqual({ kind: 'unlinked' })
  expect(publicationNavigation(version, { ...version, id: 'other', evolutionChangeId: 'change' })).toEqual({ kind: 'unlinked' })
  expect(publicationNavigation(version, { ...version, evolutionRequestId: 'other', evolutionChangeId: 'change' })).toEqual({ kind: 'unlinked' })
  expect(publicationNavigation({ id: 'ordinary', version: 'evo-looks-like-a-change' }, undefined)).toEqual({ kind: 'ordinary' })
})
