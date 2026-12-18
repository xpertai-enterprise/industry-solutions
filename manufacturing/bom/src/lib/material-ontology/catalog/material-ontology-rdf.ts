import { MATERIAL_ONTOLOGY_MANIFEST } from './material-ontology.manifest'

const BASE = 'https://data-xpert.ai/ontology/bom/material#'

export type MaterialOntologyArtifact = {
  fileName: string
  mediaType: 'text/turtle' | 'application/rdf+xml'
  content: string
}

export function buildMaterialOntologyArtifacts(): MaterialOntologyArtifact[] {
  return [
    {
      fileName: `bom-material-ontology-${MATERIAL_ONTOLOGY_MANIFEST.version}.ttl`,
      mediaType: 'text/turtle',
      content: serializeMaterialOntologyTurtle()
    },
    {
      fileName: `bom-material-ontology-${MATERIAL_ONTOLOGY_MANIFEST.version}.owl`,
      mediaType: 'application/rdf+xml',
      content: serializeMaterialOntologyRdfXml()
    },
    {
      fileName: `bom-material-ontology-${MATERIAL_ONTOLOGY_MANIFEST.version}.shacl.ttl`,
      mediaType: 'text/turtle',
      content: serializeMaterialOntologyShacl()
    }
  ]
}

export function serializeMaterialOntologyTurtle() {
  const lines = [
    '@prefix bom: <https://data-xpert.ai/ontology/bom/material#> .',
    '@prefix owl: <http://www.w3.org/2002/07/owl#> .',
    '@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .',
    '@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .',
    '@prefix skos: <http://www.w3.org/2004/02/skos/core#> .',
    '@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .',
    '',
    `<${BASE.slice(0, -1)}> a owl:Ontology ; owl:versionInfo "${MATERIAL_ONTOLOGY_MANIFEST.version}" ; rdfs:label "Enterprise Material Ontology"@en, "企业物料本体"@zh .`,
    '',
    'bom:CanonicalMaterial a owl:Class .',
    'bom:MaterialCategory a owl:Class .',
    'bom:AttributeDefinition a owl:Class .',
    'bom:SourceMaterialRecord a owl:Class .',
    'bom:MaterialIdentityDecision a owl:Class .',
    'bom:represents a owl:ObjectProperty ; rdfs:domain bom:SourceMaterialRecord ; rdfs:range bom:CanonicalMaterial .',
    'bom:hasIdentityDecision a owl:ObjectProperty ; rdfs:domain bom:SourceMaterialRecord ; rdfs:range bom:MaterialIdentityDecision .',
    'bom:resolvesIdentityAs a owl:ObjectProperty ; rdfs:domain bom:MaterialIdentityDecision ; rdfs:range bom:CanonicalMaterial .',
    'bom:substitutableBy a owl:ObjectProperty ; rdfs:domain bom:CanonicalMaterial ; rdfs:range bom:CanonicalMaterial .',
    'bom:quoteAnalogOf a owl:ObjectProperty ; rdfs:domain bom:CanonicalMaterial ; rdfs:range bom:CanonicalMaterial .',
    'bom:variantOf a owl:ObjectProperty ; rdfs:domain bom:CanonicalMaterial ; rdfs:range bom:CanonicalMaterial .',
    'bom:supersedes a owl:ObjectProperty ; rdfs:domain bom:CanonicalMaterial ; rdfs:range bom:CanonicalMaterial .',
    ''
  ]
  for (const category of MATERIAL_ONTOLOGY_MANIFEST.categories) {
    lines.push(
      `bom:${term(category.code)} a skos:Concept, bom:MaterialCategory ;`,
      `  skos:notation "${escape(category.code)}" ;`,
      `  skos:prefLabel "${escape(category.nameZh)}"@zh, "${escape(category.nameEn)}"@en${category.parentCode ? ` ;\n  skos:broader bom:${term(category.parentCode)}` : ''} .`,
      ''
    )
  }
  for (const codeSet of MATERIAL_ONTOLOGY_MANIFEST.codeSets) {
    lines.push(
      `bom:${term(codeSet.code)} a skos:ConceptScheme ; skos:prefLabel "${escape(codeSet.nameZh)}"@zh, "${escape(codeSet.nameEn)}"@en .`,
      ...codeSet.values.map((value) => `bom:${term(`${codeSet.code}_${value.code}`)} a skos:Concept ; skos:inScheme bom:${term(codeSet.code)} ; skos:notation "${escape(value.code)}" ; skos:prefLabel "${escape(value.labelZh)}"@zh, "${escape(value.labelEn)}"@en .`),
      ''
    )
  }
  for (const attribute of MATERIAL_ONTOLOGY_MANIFEST.attributes) {
    lines.push(
      `bom:${term(attribute.code)} a owl:DatatypeProperty, bom:AttributeDefinition ;`,
      `  rdfs:label "${escape(attribute.nameZh)}"@zh, "${escape(attribute.nameEn)}"@en ;`,
      `  bom:attributeCode "${escape(attribute.code)}" ;`,
      `  bom:dataType "${attribute.dataType}"${attribute.standardUnitCode ? ` ;\n  bom:standardUnitCode "${escape(attribute.standardUnitCode)}"` : ''} .`,
      ''
    )
  }
  return `${lines.join('\n')}\n`
}

export function serializeMaterialOntologyShacl() {
  const lines = [
    '@prefix bom: <https://data-xpert.ai/ontology/bom/material#> .',
    '@prefix sh: <http://www.w3.org/ns/shacl#> .',
    '@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .',
    ''
  ]
  for (const category of MATERIAL_ONTOLOGY_MANIFEST.categories.filter((item) => item.leaf)) {
    const policies = MATERIAL_ONTOLOGY_MANIFEST.policies.filter((item) => item.categoryCode === category.code)
    lines.push(`bom:${term(category.code)}Shape a sh:NodeShape ;`, `  sh:targetClass bom:CanonicalMaterial ;`)
    if (!policies.length) {
      lines.push('  sh:closed false .', '')
      continue
    }
    policies.forEach((policy, index) => {
      lines.push(
        '  sh:property [',
        `    sh:path bom:${term(policy.attributeCode)} ;`,
        ...(policy.required ? ['    sh:minCount 1 ;'] : []),
        `    sh:severity ${policy.matchRole === 'hard_filter' ? 'sh:Violation' : 'sh:Warning'} ;`,
        `    sh:message "${escape(policy.categoryCode)} requires policy ${escape(policy.operator)} for ${escape(policy.attributeCode)}"`,
        `  ]${index === policies.length - 1 ? ' .' : ' ;'}`
      )
    })
    lines.push('')
  }
  return `${lines.join('\n')}\n`
}

export function serializeMaterialOntologyRdfXml() {
  const categories = MATERIAL_ONTOLOGY_MANIFEST.categories.map((category) => [
    `  <owl:NamedIndividual rdf:about="${BASE}${term(category.code)}">`,
    '    <rdf:type rdf:resource="https://data-xpert.ai/ontology/bom/material#MaterialCategory"/>',
    `    <skos:notation>${xml(category.code)}</skos:notation>`,
    `    <skos:prefLabel xml:lang="zh">${xml(category.nameZh)}</skos:prefLabel>`,
    `    <skos:prefLabel xml:lang="en">${xml(category.nameEn)}</skos:prefLabel>`,
    ...(category.parentCode ? [`    <skos:broader rdf:resource="${BASE}${term(category.parentCode)}"/>`] : []),
    '  </owl:NamedIndividual>'
  ].join('\n')).join('\n')
  const attributes = MATERIAL_ONTOLOGY_MANIFEST.attributes.map((attribute) => [
    `  <owl:DatatypeProperty rdf:about="${BASE}${term(attribute.code)}">`,
    `    <rdfs:label xml:lang="zh">${xml(attribute.nameZh)}</rdfs:label>`,
    `    <rdfs:label xml:lang="en">${xml(attribute.nameEn)}</rdfs:label>`,
    `    <bom:attributeCode>${xml(attribute.code)}</bom:attributeCode>`,
    `    <bom:dataType>${xml(attribute.dataType)}</bom:dataType>`,
    ...(attribute.standardUnitCode ? [`    <bom:standardUnitCode>${xml(attribute.standardUnitCode)}</bom:standardUnitCode>`] : []),
    ...(attribute.codeSetCode ? [`    <bom:usesCodeSet rdf:resource="${BASE}${term(attribute.codeSetCode)}"/>`] : []),
    '  </owl:DatatypeProperty>'
  ].join('\n')).join('\n')
  const codeSets = MATERIAL_ONTOLOGY_MANIFEST.codeSets.flatMap((codeSet) => [
    [
      `  <owl:NamedIndividual rdf:about="${BASE}${term(codeSet.code)}">`,
      '    <rdf:type rdf:resource="http://www.w3.org/2004/02/skos/core#ConceptScheme"/>',
      `    <skos:prefLabel xml:lang="zh">${xml(codeSet.nameZh)}</skos:prefLabel>`,
      `    <skos:prefLabel xml:lang="en">${xml(codeSet.nameEn)}</skos:prefLabel>`,
      '  </owl:NamedIndividual>'
    ].join('\n'),
    ...codeSet.values.map((value) => [
      `  <owl:NamedIndividual rdf:about="${BASE}${term(`${codeSet.code}_${value.code}`)}">`,
      '    <rdf:type rdf:resource="http://www.w3.org/2004/02/skos/core#Concept"/>',
      `    <skos:inScheme rdf:resource="${BASE}${term(codeSet.code)}"/>`,
      `    <skos:notation>${xml(value.code)}</skos:notation>`,
      `    <skos:prefLabel xml:lang="zh">${xml(value.labelZh)}</skos:prefLabel>`,
      `    <skos:prefLabel xml:lang="en">${xml(value.labelEn)}</skos:prefLabel>`,
      '  </owl:NamedIndividual>'
    ].join('\n'))
  ]).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#" xmlns:owl="http://www.w3.org/2002/07/owl#" xmlns:skos="http://www.w3.org/2004/02/skos/core#" xmlns:bom="${BASE}">
  <owl:Ontology rdf:about="${BASE.slice(0, -1)}"><owl:versionInfo>${xml(MATERIAL_ONTOLOGY_MANIFEST.version)}</owl:versionInfo></owl:Ontology>
  <owl:Class rdf:about="${BASE}CanonicalMaterial"/>
  <owl:Class rdf:about="${BASE}MaterialCategory"/>
  <owl:Class rdf:about="${BASE}AttributeDefinition"/>
  <owl:Class rdf:about="${BASE}SourceMaterialRecord"/>
  <owl:Class rdf:about="${BASE}MaterialIdentityDecision"/>
  <owl:ObjectProperty rdf:about="${BASE}represents"/>
  <owl:ObjectProperty rdf:about="${BASE}hasIdentityDecision"/>
  <owl:ObjectProperty rdf:about="${BASE}resolvesIdentityAs"/>
  <owl:ObjectProperty rdf:about="${BASE}substitutableBy"/>
  <owl:ObjectProperty rdf:about="${BASE}quoteAnalogOf"/>
  <owl:ObjectProperty rdf:about="${BASE}variantOf"/>
  <owl:ObjectProperty rdf:about="${BASE}supersedes"/>
${categories}
${attributes}
${codeSets}
</rdf:RDF>
`
}

function term(value: string) { return value.replace(/[^A-Za-z0-9_]/g, '_') }
function escape(value: string) { return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ') }
function xml(value: string) { return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') }
