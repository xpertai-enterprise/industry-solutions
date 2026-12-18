import { emptySuperBomModel, superBomFeatureSchema, upsertSuperBomFeature, type SuperBomFeature } from '../../src/lib/domain/super-bom-model'

type FixtureFeature = Pick<SuperBomFeature, 'key' | 'name' | 'valueType' | 'requirementCategoryCode'> & Partial<SuperBomFeature>

/** Build current-schema models for regression fixtures written as feature lists. */
export function superBomFixture(input: { features: FixtureFeature[]; [section: string]: unknown }) {
  const { features, ...sections } = input
  const model = emptySuperBomModel()
  for (const feature of features) {
    const revision = feature.revision ?? 1
    upsertSuperBomFeature(model, superBomFeatureSchema.parse({
      revision,
      categoryKey: feature.requirementCategoryCode,
      purposes: ['display'],
      definitionRef: feature.key,
      definitionRevision: revision,
      ownerKind: 'root',
      ownerRef: 'root',
      ...feature
    }))
  }
  Object.assign(model, sections)
  if (!sections.componentRoles) {
    model.componentRoles = [...new Set(features.filter(f => f.ownerKind === 'component_role').map(f => f.ownerRef!))]
      .map(key => ({ key, name: key, allowedClassRefs: [], evidenceIds: [] }))
  }
  // Fixtures may deliberately be invalid; validation belongs to the code under test.
  // Persisted JSON never contains the undefined optional fields created by upsert.
  return JSON.parse(JSON.stringify(model)) as typeof model
}
