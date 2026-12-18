import type { SuperBomVersionModelInput } from './super-bom.service'
import { validateSuperBomModelInput } from './super-bom.service'

describe('Super BOM model contract validation', () => {
  it('accepts arbitrary Features, source bindings and ordered derived facts', () => {
    expect(() => validateSuperBomModelInput(model({
      rules: [
        {
          code: 'derive_selection',
          name: 'Derive selection',
          priority: 10,
          targetNodeKey: 'custom_role',
          action: 'derive',
          condition: { factKey: 'arbitrary_feature', operator: 'eq', value: 'A' },
          payload: { derivedFacts: [{ key: 'derived_selection', value: 'selected' }] }
        },
        {
          code: 'include_custom',
          name: 'Include custom role',
          priority: 20,
          targetNodeKey: 'custom_role',
          action: 'include',
          condition: { factKey: 'derived_selection', operator: 'eq', value: 'selected' }
        }
      ]
    }))).not.toThrow()
  })

  it('rejects parent cycles before a draft can be saved or published', () => {
    expect(() => validateSuperBomModelInput(model({
      nodes: [
        { nodeKey: 'role_a', parentNodeKey: 'role_b', description: 'A' },
        { nodeKey: 'role_b', parentNodeKey: 'role_a', description: 'B' }
      ]
    }))).toThrow('parent cycle')
  })

  it('rejects unknown, future-derived and feature-overwriting rule facts', () => {
    expect(() => validateSuperBomModelInput(model({
      rules: [{
        code: 'unknown_fact', name: 'Unknown fact', targetNodeKey: 'custom_role', action: 'include',
        condition: { factKey: 'not_defined', operator: 'eq', value: true }
      }]
    }))).toThrow('unknown or not-yet-derived fact')

    expect(() => validateSuperBomModelInput(model({
      rules: [
        {
          code: 'consume_future', name: 'Consume future', priority: 10, targetNodeKey: 'custom_role', action: 'include',
          condition: { factKey: 'future_fact', operator: 'eq', value: true }
        },
        {
          code: 'produce_future', name: 'Produce future', priority: 20, targetNodeKey: 'custom_role', action: 'derive',
          condition: { factKey: 'arbitrary_feature', operator: 'exists' },
          payload: { derivedFacts: [{ key: 'future_fact', value: true }] }
        }
      ]
    }))).toThrow('not-yet-derived')

    expect(() => validateSuperBomModelInput(model({
      rules: [{
        code: 'overwrite_feature', name: 'Overwrite feature', targetNodeKey: 'custom_role', action: 'derive',
        condition: { factKey: 'arbitrary_feature', operator: 'exists' },
        payload: { derivedFacts: [{ key: 'arbitrary_feature', value: 'B' }] }
      }]
    }))).toThrow('cannot overwrite configured feature')
  })

  it('rejects ambiguous structural actions with the same target and priority', () => {
    expect(() => validateSuperBomModelInput(model({
      rules: [
        {
          code: 'include_role', name: 'Include', priority: 10, targetNodeKey: 'custom_role', action: 'include',
          condition: { factKey: 'arbitrary_feature', operator: 'eq', value: 'A' }
        },
        {
          code: 'exclude_role', name: 'Exclude', priority: 10, targetNodeKey: 'custom_role', action: 'exclude',
          condition: { factKey: 'arbitrary_feature', operator: 'eq', value: 'B' }
        }
      ]
    }))).toThrow('conflicting actions')
  })
})

function model(overrides: Partial<SuperBomVersionModelInput> = {}): SuperBomVersionModelInput {
  return {
    features: [{
      key: 'arbitrary_feature',
      name: 'Arbitrary feature',
      valueType: 'string',
      required: true,
      matchPolicy: { mode: 'exact', requiredForMatch: true, weight: 1, missingPolicy: 'block' }
    }],
    featureBindings: [{
      featureKey: 'arbitrary_feature',
      sourceKind: 'document_attribute',
      sourceAttributeCode: 'external.arbitrary',
      confirmationPolicy: 'manual'
    }],
    nodes: [
      { nodeKey: 'root', nodeType: 'assembly', description: 'Root role' },
      { nodeKey: 'custom_role', parentNodeKey: 'root', description: 'Custom role' }
    ],
    rules: [],
    ...overrides
  }
}
