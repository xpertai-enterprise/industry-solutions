/**
 * Remote component entries shipped by this plugin.
 *
 * Both the Vite build and the dist asset copier import this list so a new
 * remote view cannot be built successfully while being omitted from the
 * deployable package.
 */
import { existsSync, readdirSync } from 'node:fs'

export const remoteComponentEntries = Object.freeze([
  { key: 'bom-contract-bom-studio', name: 'BomContractBomStudio', sourcePreview: true },
  { key: 'bom-sales-order-bom-studio', name: 'BomSalesOrderBomStudio', sourcePreview: true },
  { key: 'bom-lifecycle-flow', name: 'BomLifecycleFlow' },
  { key: 'bom-node-workbench', name: 'BomNodeWorkbench' },
  { key: 'bom-lifecycle-document-center', name: 'BomLifecycleDocumentCenter', sourcePreview: true },
  { key: 'bom-lifecycle-knowledge-governance', name: 'BomLifecycleKnowledgeGovernance', sourceDirectory: 'bom-lifecycle-application-management' },
  { key: 'bom-ontology-sync', name: 'BomOntologySync' },
  { key: 'bom-super-bom', name: 'BomSuperBom' },
  { key: 'bom-material-catalog', name: 'BomMaterialCatalog' },
  { key: 'bom-pbom-library', name: 'BomPbomLibrary' },
  { key: 'bom-material-price-list', name: 'BomMaterialPriceList' },
  { key: 'bom-component-substitution-policy', name: 'BomComponentSubstitutionPolicy' },
  { key: 'bom-quotation-workbench', name: 'BomQuotationWorkbench' },
  { key: 'bom-contract-workbench', name: 'BomContractWorkbench' },
  { key: 'bom-production-workbench', name: 'BomProductionWorkbench' }
  ,{ key: 'bom-lifecycle-case-operations', name: 'BomLifecycleCaseOperations' }
  ,{ key: 'bom-lifecycle-operations-dashboard', name: 'BomLifecycleOperationsDashboard' }
])

export function assertRemoteComponentCoverage(entries, sourceDirectories) {
  const covered = new Set(entries.flatMap(entry => [entry.key, entry.sourceDirectory ?? entry.key]))
  const missing = sourceDirectories.filter(key => !covered.has(key))
  if (missing.length) throw new Error(`Remote views missing from build manifest: ${missing.join(', ')}`)
}

const remoteRoot = new URL('../src/lib/remote-components/', import.meta.url)
const sourceDirectories = readdirSync(remoteRoot, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && existsSync(new URL(`${entry.name}/src/main.tsx`, remoteRoot)))
  .map(entry => entry.name)

// Check the source tree independently of the manifest, including clean dist builds.
assertRemoteComponentCoverage(remoteComponentEntries, sourceDirectories)
