import { buildMaterialOntologyArtifacts, serializeMaterialOntologyShacl } from './material-ontology-rdf'

describe('material ontology generated artifacts', () => {
  it('generates OWL, Turtle, and SHACL from the executable manifest', () => {
    const artifacts = buildMaterialOntologyArtifacts()
    expect(artifacts.map((item) => item.fileName)).toEqual(expect.arrayContaining([
      expect.stringMatching(/\.ttl$/),
      expect.stringMatching(/\.owl$/),
      expect.stringMatching(/\.shacl\.ttl$/)
    ]))
    expect(artifacts.find((item) => item.fileName.endsWith('.ttl'))?.content).toContain('bom:CanonicalMaterial')
  })

  it('emits hard-filter policies as SHACL violations', () => {
    expect(serializeMaterialOntologyShacl()).toContain('sh:severity sh:Violation')
  })
})
