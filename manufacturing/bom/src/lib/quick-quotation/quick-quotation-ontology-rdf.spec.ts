import { BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST } from './quick-quotation-ontology.manifest';
import {
  buildQuickQuotationOntologyTemplate,
  serializeQuickQuotationOntologyRdfXml,
  serializeQuickQuotationOntologyTurtle,
} from './quick-quotation-ontology-rdf';

describe('Quick quotation ontology portable templates', () => {
  it('exports an RDF/XML OWL template that the Ontology Studio importer can consume', () => {
    const artifact = buildQuickQuotationOntologyTemplate('rdfxml');
    const rdfXml = artifact.content;

    expect(artifact).toMatchObject({
      definitionId: 'bom.quick_quotation',
      semanticVersion: '1.1.1',
      mediaType: 'application/rdf+xml',
      fileName: 'bom-quick-quotation-ontology-1.1.1.owl',
    });
    expect(rdfXml).toContain('<owl:Ontology ');
    expect(rdfXml).toContain(
      '<owl:Class rdf:about="https://xpert.ai/ontology/bom/quick-quotation/1.1#quotation_project">',
    );
    expect(rdfXml).toContain(
      '<owl:ObjectProperty rdf:about="https://xpert.ai/ontology/bom/quick-quotation/1.1#costing_generates_quotation">',
    );
    expect(rdfXml).toContain('<dx:icon>🧾</dx:icon>');
    expect(rdfXml).toContain('<dx:color>#d94841</dx:color>');
    expect(rdfXml).toContain('<dx:attributeCode>project_no</dx:attributeCode>');
    expect(rdfXml).toContain(
      '<dx:relationshipAttributeOf>root_has_feature</dx:relationshipAttributeOf>',
    );
    expect(rdfXml).toContain(
      '<dx:attributeCode>match_status</dx:attributeCode>',
    );
    expect(rdfXml).toContain(
      '<sh:minCount rdf:datatype="http://www.w3.org/2001/XMLSchema#integer">1</sh:minCount>',
    );
    expect(count(rdfXml, '<owl:Class ')).toBe(
      BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.entityTypes.length,
    );
    expect(count(rdfXml, '<owl:ObjectProperty ')).toBe(
      BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.relationTypes.length,
    );
  });

  it('exports an equivalent Turtle template with OWL and SHACL declarations', () => {
    const turtle = serializeQuickQuotationOntologyTurtle(
      BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST,
    );
    const rdfXml = serializeQuickQuotationOntologyRdfXml(
      BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST,
    );

    expect(turtle).toContain('@prefix sh: <http://www.w3.org/ns/shacl#> .');
    expect(turtle).toContain('a owl:Ontology');
    expect(turtle).toContain('a sh:NodeShape');
    expect(turtle).toContain('dx:propertyType "json"');
    expect(turtle).toContain('dx:cardinality "one_to_many"');
    expect(turtle).toContain('dx:relationshipAttributeOf "root_has_feature"');
    for (const entity of BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.entityTypes) {
      expect(turtle).toContain(`#${entity.code}> a owl:Class`);
      expect(rdfXml).toContain(`#${entity.code}">`);
    }
  });
});

function count(input: string, token: string): number {
  return input.split(token).length - 1;
}
