export const SALES_RECONCILIATION_ARTIFACT_NAMESPACE = 'sales_reconciliation' as const

export function reconciliationArtifactName<const TName extends string>(name: TName) {
  return `${SALES_RECONCILIATION_ARTIFACT_NAMESPACE}_${name}` as const
}

export function reconciliationArtifactSlug<const TName extends string>(name: TName) {
  return `${SALES_RECONCILIATION_ARTIFACT_NAMESPACE}-${name}` as const
}

export function reconciliationArtifactClassName<const TName extends string>(name: TName) {
  return `SalesReconciliation${name}` as const
}
