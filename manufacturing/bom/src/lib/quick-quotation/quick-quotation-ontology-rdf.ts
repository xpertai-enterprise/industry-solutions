import {
  BOM_QUICK_QUOTATION_ONTOLOGY_BASE_IRI,
  BOM_QUICK_QUOTATION_ONTOLOGY_DEFINITION_ID,
  BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST,
} from './quick-quotation-ontology.manifest';
import type {
  BomOntologyAttributeDefinition,
  BomOntologyAttributeType,
  BomOntologyManifest,
} from './quick-quotation-ontology.types';

export type QuickQuotationOntologyTemplateFormat = 'rdfxml' | 'turtle';

export interface QuickQuotationOntologyTemplateArtifact {
  definitionId: string;
  semanticVersion: string;
  format: QuickQuotationOntologyTemplateFormat;
  fileName: string;
  mediaType: 'application/rdf+xml' | 'text/turtle';
  content: string;
}

const DX_NAMESPACE = 'https://data-xpert.ai/ontology/schema#';
const RDF_NAMESPACE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const RDFS_NAMESPACE = 'http://www.w3.org/2000/01/rdf-schema#';
const OWL_NAMESPACE = 'http://www.w3.org/2002/07/owl#';
const XSD_NAMESPACE = 'http://www.w3.org/2001/XMLSchema#';
const SHACL_NAMESPACE = 'http://www.w3.org/ns/shacl#';

export function buildQuickQuotationOntologyTemplate(
  format: QuickQuotationOntologyTemplateFormat,
): QuickQuotationOntologyTemplateArtifact {
  const version = BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST.version.semanticVersion;
  return {
    definitionId: BOM_QUICK_QUOTATION_ONTOLOGY_DEFINITION_ID,
    semanticVersion: version,
    format,
    fileName: `bom-quick-quotation-ontology-${version}.${format === 'rdfxml' ? 'owl' : 'ttl'}`,
    mediaType: format === 'rdfxml' ? 'application/rdf+xml' : 'text/turtle',
    content:
      format === 'rdfxml'
        ? serializeQuickQuotationOntologyRdfXml(
            BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST,
          )
        : serializeQuickQuotationOntologyTurtle(
            BOM_QUICK_QUOTATION_ONTOLOGY_MANIFEST,
          ),
  };
}

export function serializeQuickQuotationOntologyRdfXml(
  manifest: BomOntologyManifest,
  baseIri = BOM_QUICK_QUOTATION_ONTOLOGY_BASE_IRI,
): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<rdf:RDF xmlns:rdf="${RDF_NAMESPACE}"`,
    `  xmlns:rdfs="${RDFS_NAMESPACE}"`,
    `  xmlns:owl="${OWL_NAMESPACE}"`,
    `  xmlns:xsd="${XSD_NAMESPACE}"`,
    `  xmlns:sh="${SHACL_NAMESPACE}"`,
    `  xmlns:dx="${DX_NAMESPACE}"`,
    `  xml:base="${xml(baseIri)}">`,
    `  <owl:Ontology rdf:about="${xml(baseIri.slice(0, -1))}">`,
    '    <rdfs:label xml:lang="zh-CN">BOM 快速报价本体</rdfs:label>',
    '    <rdfs:label xml:lang="en">BOM Quick Quotation Ontology</rdfs:label>',
    `    <rdfs:comment>${xml(manifest.version.notes ?? '')}</rdfs:comment>`,
    `    <owl:versionInfo>${xml(manifest.version.semanticVersion)}</owl:versionInfo>`,
    `    <dx:definitionId>${xml(BOM_QUICK_QUOTATION_ONTOLOGY_DEFINITION_ID)}</dx:definitionId>`,
    '  </owl:Ontology>',
  ];

  for (const entity of manifest.entityTypes) {
    lines.push(
      '',
      `  <owl:Class rdf:about="${xml(termIri(baseIri, entity.code))}">`,
      `    <rdfs:label>${xml(entity.name)}</rdfs:label>`,
      ...(entity.description
        ? [`    <rdfs:comment>${xml(entity.description)}</rdfs:comment>`]
        : []),
      `    <dx:code>${xml(entity.code)}</dx:code>`,
      ...(entity.icon ? [`    <dx:icon>${xml(entity.icon)}</dx:icon>`] : []),
      ...(entity.color
        ? [`    <dx:color>${xml(entity.color)}</dx:color>`]
        : []),
      '  </owl:Class>',
    );
    for (const attribute of entity.attributes) {
      lines.push(...rdfXmlDatatypeProperty(baseIri, entity.code, attribute));
    }
    lines.push(...rdfXmlNodeShape(baseIri, entity.code, entity.attributes));
  }

  for (const relation of manifest.relationTypes) {
    lines.push(
      '',
      `  <owl:ObjectProperty rdf:about="${xml(termIri(baseIri, relation.code))}">`,
      `    <rdfs:label>${xml(relation.name)}</rdfs:label>`,
      ...(relation.description
        ? [`    <rdfs:comment>${xml(relation.description)}</rdfs:comment>`]
        : []),
      `    <dx:code>${xml(relation.code)}</dx:code>`,
      `    <rdfs:domain rdf:resource="${xml(termIri(baseIri, relation.sourceEntityTypeCode))}"/>`,
      `    <rdfs:range rdf:resource="${xml(termIri(baseIri, relation.targetEntityTypeCode))}"/>`,
      `    <dx:cardinality>${relation.cardinality}</dx:cardinality>`,
      '  </owl:ObjectProperty>',
    );
    for (const attribute of relation.attributes) {
      lines.push(
        ...rdfXmlRelationshipAttribute(baseIri, relation.code, attribute),
      );
    }
  }

  lines.push('', '</rdf:RDF>', '');
  return lines.join('\n');
}

export function serializeQuickQuotationOntologyTurtle(
  manifest: BomOntologyManifest,
  baseIri = BOM_QUICK_QUOTATION_ONTOLOGY_BASE_IRI,
): string {
  const lines = [
    `@prefix bom: <${baseIri}> .`,
    `@prefix dx: <${DX_NAMESPACE}> .`,
    `@prefix rdf: <${RDF_NAMESPACE}> .`,
    `@prefix rdfs: <${RDFS_NAMESPACE}> .`,
    `@prefix owl: <${OWL_NAMESPACE}> .`,
    `@prefix xsd: <${XSD_NAMESPACE}> .`,
    `@prefix sh: <${SHACL_NAMESPACE}> .`,
    '',
    `<${baseIri.slice(0, -1)}> a owl:Ontology ;`,
    '  rdfs:label "BOM 快速报价本体"@zh-CN, "BOM Quick Quotation Ontology"@en ;',
    `  rdfs:comment ${ttl(manifest.version.notes ?? '')} ;`,
    `  owl:versionInfo ${ttl(manifest.version.semanticVersion)} ;`,
    `  dx:definitionId ${ttl(BOM_QUICK_QUOTATION_ONTOLOGY_DEFINITION_ID)} .`,
  ];

  for (const entity of manifest.entityTypes) {
    lines.push(
      '',
      `<${termIri(baseIri, entity.code)}> a owl:Class ;`,
      `  rdfs:label ${ttl(entity.name)} ;`,
      ...(entity.description
        ? [`  rdfs:comment ${ttl(entity.description)} ;`]
        : []),
      `  dx:code ${ttl(entity.code)}${entity.icon || entity.color ? ' ;' : ' .'}`,
      ...(entity.icon
        ? [`  dx:icon ${ttl(entity.icon)}${entity.color ? ' ;' : ' .'}`]
        : []),
      ...(entity.color ? [`  dx:color ${ttl(entity.color)} .`] : []),
    );
    for (const attribute of entity.attributes) {
      lines.push(...turtleDatatypeProperty(baseIri, entity.code, attribute));
    }
    lines.push(...turtleNodeShape(baseIri, entity.code, entity.attributes));
  }

  for (const relation of manifest.relationTypes) {
    lines.push(
      '',
      `<${termIri(baseIri, relation.code)}> a owl:ObjectProperty ;`,
      `  rdfs:label ${ttl(relation.name)} ;`,
      ...(relation.description
        ? [`  rdfs:comment ${ttl(relation.description)} ;`]
        : []),
      `  dx:code ${ttl(relation.code)} ;`,
      `  rdfs:domain <${termIri(baseIri, relation.sourceEntityTypeCode)}> ;`,
      `  rdfs:range <${termIri(baseIri, relation.targetEntityTypeCode)}> ;`,
      `  dx:cardinality ${ttl(relation.cardinality)} .`,
    );
    for (const attribute of relation.attributes) {
      lines.push(
        ...turtleRelationshipAttribute(baseIri, relation.code, attribute),
      );
    }
  }

  lines.push('');
  return lines.join('\n');
}

function rdfXmlDatatypeProperty(
  baseIri: string,
  entityCode: string,
  attribute: BomOntologyAttributeDefinition,
): string[] {
  return [
    '',
    `  <owl:DatatypeProperty rdf:about="${xml(attributeIri(baseIri, entityCode, attribute.code))}">`,
    `    <rdfs:label>${xml(attribute.code)}</rdfs:label>`,
    ...(attribute.description
      ? [`    <rdfs:comment>${xml(attribute.description)}</rdfs:comment>`]
      : []),
    `    <dx:displayName>${xml(attribute.name)}</dx:displayName>`,
    `    <dx:attributeCode>${xml(attribute.code)}</dx:attributeCode>`,
    `    <rdfs:domain rdf:resource="${xml(termIri(baseIri, entityCode))}"/>`,
    `    <rdfs:range rdf:resource="${xsdIri(attribute.valueType)}"/>`,
    `    <dx:propertyType>${attribute.valueType}</dx:propertyType>`,
    `    <dx:required>${attribute.required}</dx:required>`,
    `    <dx:repeated>${attribute.repeated}</dx:repeated>`,
    `    <dx:isIdentifier>${attribute.required}</dx:isIdentifier>`,
    '  </owl:DatatypeProperty>',
  ];
}

function rdfXmlNodeShape(
  baseIri: string,
  entityCode: string,
  attributes: BomOntologyAttributeDefinition[],
): string[] {
  const lines = [
    '',
    `  <sh:NodeShape rdf:about="${xml(shapeIri(baseIri, entityCode))}">`,
    `    <sh:targetClass rdf:resource="${xml(termIri(baseIri, entityCode))}"/>`,
  ];
  for (const attribute of attributes) {
    lines.push(
      '    <sh:property>',
      '      <sh:PropertyShape>',
      `        <sh:path rdf:resource="${xml(attributeIri(baseIri, entityCode, attribute.code))}"/>`,
      `        <sh:name>${xml(attribute.name)}</sh:name>`,
      `        <sh:datatype rdf:resource="${xsdIri(attribute.valueType)}"/>`,
      ...(attribute.required
        ? [
            '        <sh:minCount rdf:datatype="http://www.w3.org/2001/XMLSchema#integer">1</sh:minCount>',
          ]
        : []),
      ...(!attribute.repeated
        ? [
            '        <sh:maxCount rdf:datatype="http://www.w3.org/2001/XMLSchema#integer">1</sh:maxCount>',
          ]
        : []),
      '      </sh:PropertyShape>',
      '    </sh:property>',
    );
  }
  lines.push('  </sh:NodeShape>');
  return lines;
}

function rdfXmlRelationshipAttribute(
  baseIri: string,
  relationCode: string,
  attribute: BomOntologyAttributeDefinition,
): string[] {
  return [
    '',
    `  <owl:DatatypeProperty rdf:about="${xml(relationAttributeIri(baseIri, relationCode, attribute.code))}">`,
    `    <rdfs:label>${xml(attribute.code)}</rdfs:label>`,
    ...(attribute.description
      ? [`    <rdfs:comment>${xml(attribute.description)}</rdfs:comment>`]
      : []),
    `    <dx:displayName>${xml(attribute.name)}</dx:displayName>`,
    `    <dx:attributeCode>${xml(attribute.code)}</dx:attributeCode>`,
    `    <rdfs:range rdf:resource="${xsdIri(attribute.valueType)}"/>`,
    `    <dx:relationshipAttributeOf>${xml(relationCode)}</dx:relationshipAttributeOf>`,
    `    <dx:attributeType>${attribute.valueType}</dx:attributeType>`,
    `    <dx:propertyType>${attribute.valueType}</dx:propertyType>`,
    `    <dx:required>${attribute.required}</dx:required>`,
    `    <dx:repeated>${attribute.repeated}</dx:repeated>`,
    '  </owl:DatatypeProperty>',
  ];
}

function turtleDatatypeProperty(
  baseIri: string,
  entityCode: string,
  attribute: BomOntologyAttributeDefinition,
): string[] {
  return [
    '',
    `<${attributeIri(baseIri, entityCode, attribute.code)}> a owl:DatatypeProperty ;`,
    `  rdfs:label ${ttl(attribute.code)} ;`,
    ...(attribute.description
      ? [`  rdfs:comment ${ttl(attribute.description)} ;`]
      : []),
    `  dx:displayName ${ttl(attribute.name)} ;`,
    `  dx:attributeCode ${ttl(attribute.code)} ;`,
    `  rdfs:domain <${termIri(baseIri, entityCode)}> ;`,
    `  rdfs:range <${xsdIri(attribute.valueType)}> ;`,
    `  dx:propertyType ${ttl(attribute.valueType)} ;`,
    `  dx:required ${attribute.required} ;`,
    `  dx:repeated ${attribute.repeated} ;`,
    `  dx:isIdentifier ${attribute.required} .`,
  ];
}

function turtleNodeShape(
  baseIri: string,
  entityCode: string,
  attributes: BomOntologyAttributeDefinition[],
): string[] {
  const lines = [
    '',
    `<${shapeIri(baseIri, entityCode)}> a sh:NodeShape ;`,
    `  sh:targetClass <${termIri(baseIri, entityCode)}> ;`,
  ];
  attributes.forEach((attribute, index) => {
    const constraints = [
      `sh:path <${attributeIri(baseIri, entityCode, attribute.code)}>`,
      `sh:name ${ttl(attribute.name)}`,
      `sh:datatype <${xsdIri(attribute.valueType)}>`,
      ...(attribute.required ? ['sh:minCount 1'] : []),
      ...(!attribute.repeated ? ['sh:maxCount 1'] : []),
    ];
    lines.push(
      `  sh:property [ ${constraints.join(' ; ')} ]${index === attributes.length - 1 ? ' .' : ' ;'}`,
    );
  });
  return lines;
}

function turtleRelationshipAttribute(
  baseIri: string,
  relationCode: string,
  attribute: BomOntologyAttributeDefinition,
): string[] {
  return [
    '',
    `<${relationAttributeIri(baseIri, relationCode, attribute.code)}> a owl:DatatypeProperty ;`,
    `  rdfs:label ${ttl(attribute.code)} ;`,
    ...(attribute.description
      ? [`  rdfs:comment ${ttl(attribute.description)} ;`]
      : []),
    `  dx:displayName ${ttl(attribute.name)} ;`,
    `  dx:attributeCode ${ttl(attribute.code)} ;`,
    `  rdfs:range <${xsdIri(attribute.valueType)}> ;`,
    `  dx:relationshipAttributeOf ${ttl(relationCode)} ;`,
    `  dx:attributeType ${ttl(attribute.valueType)} ;`,
    `  dx:propertyType ${ttl(attribute.valueType)} ;`,
    `  dx:required ${attribute.required} ;`,
    `  dx:repeated ${attribute.repeated} .`,
  ];
}

function xsdIri(valueType: BomOntologyAttributeType): string {
  const localName: Record<BomOntologyAttributeType, string> = {
    string: 'string',
    number: 'decimal',
    integer: 'integer',
    boolean: 'boolean',
    datetime: 'dateTime',
    json: 'string',
  };
  return `${XSD_NAMESPACE}${localName[valueType]}`;
}

function termIri(baseIri: string, code: string): string {
  return `${baseIri}${encodeURIComponent(code)}`;
}

function attributeIri(
  baseIri: string,
  entityCode: string,
  attributeCode: string,
): string {
  return `${baseIri}attribute/${encodeURIComponent(entityCode)}/${encodeURIComponent(attributeCode)}`;
}

function relationAttributeIri(
  baseIri: string,
  relationCode: string,
  attributeCode: string,
): string {
  return `${baseIri}relation-attribute/${encodeURIComponent(relationCode)}/${encodeURIComponent(attributeCode)}`;
}

function shapeIri(baseIri: string, entityCode: string): string {
  return `${baseIri}shape/${encodeURIComponent(entityCode)}`;
}

function xml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function ttl(value: string): string {
  return `"${value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')}"`;
}
