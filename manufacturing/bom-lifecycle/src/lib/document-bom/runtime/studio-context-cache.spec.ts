jest.mock('@xpert-ai/plugin-sdk', () => ({ createRuntimeCapability: (id: string) => ({ id }), pluginArtifactTableName: (namespace: string, key: string) => `plugin_${namespace}_${key}`, XPERT_RUNTIME_CAPABILITIES_TOKEN: { id: 'capabilities' } }))
import { engineeringContextSchema } from './engineering'
import { parsedStudioContext } from './document-query.service'
import { isListedSuperBomModel } from '../../domain/super-bom-model'

it('parses one studio context artifact once and reuses it for later gaps', () => {
  const payload = { versionId: '11111111-1111-4111-8111-111111111111', contentHash: 'hash', familyId: '22222222-2222-4222-8222-222222222222', version: '1', model: { schemaVersion: 1 } }
  const parse = jest.spyOn(engineeringContextSchema, 'parse')
  const cache = new Map()
  const first = parsedStudioContext(payload, cache, 'context-1')
  const second = parsedStudioContext({ ...payload }, cache, 'context-1')
  expect(second).toBe(first)
  expect(first.model).toBeUndefined()
  expect(parse).toHaveBeenCalledTimes(1)
  parse.mockRestore()
})

it('lists a published super BOM from its schema version without parsing the model body', () => {
  expect(isListedSuperBomModel({ schemaVersion: 2, featureDefinitions: 'not-a-model' })).toBe(true)
  expect(isListedSuperBomModel({ schemaVersion: 1 })).toBe(false)
  expect(isListedSuperBomModel(null)).toBe(false)
})
