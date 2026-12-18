/**
 * Stable namespace for every BOM-owned platform artifact.
 *
 * Keep this module dependency-free so both the server package and bundled Remote
 * Views can construct the same identifiers without pulling server runtime code
 * into a browser bundle.
 */
export const BOM_ARTIFACT_NAMESPACE = 'bom' as const

export function bomArtifactName<const TLocalName extends string>(localName: TLocalName) {
  return `${BOM_ARTIFACT_NAMESPACE}_${localName}` as `${typeof BOM_ARTIFACT_NAMESPACE}_${TLocalName}`
}

export function bomArtifactSlug<const TLocalName extends string>(localName: TLocalName) {
  return `${BOM_ARTIFACT_NAMESPACE}-${localName}` as `${typeof BOM_ARTIFACT_NAMESPACE}-${TLocalName}`
}

export function bomArtifactScope<const TLocalName extends string>(localName: TLocalName) {
  return `${BOM_ARTIFACT_NAMESPACE}:${localName}` as `${typeof BOM_ARTIFACT_NAMESPACE}:${TLocalName}`
}

export function bomArtifactClassName<const TLocalName extends string>(localName: TLocalName) {
  return `Bom${localName}` as `Bom${TLocalName}`
}

export function bomArtifactCamelName<const TLocalName extends string>(localName: TLocalName) {
  return `${BOM_ARTIFACT_NAMESPACE}${localName}` as `${typeof BOM_ARTIFACT_NAMESPACE}${TLocalName}`
}

export function bomArtifactConstantName<const TLocalName extends string>(localName: TLocalName) {
  return `${BOM_ARTIFACT_NAMESPACE.toUpperCase()}_${localName}` as `BOM_${TLocalName}`
}
