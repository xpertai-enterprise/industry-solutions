import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildQuickQuotationOntologyTemplate } from '../dist/lib/quick-quotation/quick-quotation-ontology-rdf.js'
import { buildMaterialOntologyArtifacts } from '../dist/lib/material-ontology/catalog/material-ontology-rdf.js'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const outputFolder = join(packageRoot, 'docs', 'quick-quotation', 'ontology')
const materialOutputFolder = join(packageRoot, 'docs', 'material-ontology', 'generated')

await mkdir(outputFolder, { recursive: true })
await mkdir(materialOutputFolder, { recursive: true })

for (const format of ['rdfxml', 'turtle']) {
  const artifact = buildQuickQuotationOntologyTemplate(format)
  await writeFile(join(outputFolder, artifact.fileName), artifact.content, 'utf8')
}

for (const artifact of buildMaterialOntologyArtifacts()) {
  await writeFile(join(materialOutputFolder, artifact.fileName), artifact.content, 'utf8')
}

console.log('[plugin-bom] exported Quick Quotation and Material Ontology OWL, Turtle and SHACL templates')
