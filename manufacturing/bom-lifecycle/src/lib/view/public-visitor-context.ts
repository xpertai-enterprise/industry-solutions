import type { XpertResolvedViewHostContext } from '@xpert-ai/contracts'

export const PROJECT_CONTENT_SLOT = 'project.content'

export function isRestrictedVisitorContext(context: XpertResolvedViewHostContext): boolean {
  return (
    context.hostState?.['restricted'] === true ||
    typeof context.hostState?.['publicProjectId'] === 'string'
  )
}

export function isReadOnlyViewContext(context: XpertResolvedViewHostContext): boolean {
  return (
    isRestrictedVisitorContext(context) ||
    context.hostType === 'project' ||
    context.runtimeScope?.projectAccess?.canEdit === false
  )
}

export function resolveBoundProjectId(context: XpertResolvedViewHostContext): string | null {
  const publicProjectId = context.hostState?.['publicProjectId']
  if (typeof publicProjectId === 'string' && publicProjectId.trim()) {
    return publicProjectId.trim()
  }
  // A read-only Assistant link needs the project authorized by the host, even if a runtime selector was supplied.
  if (isPublicWorkbenchOnly(context)) return null
  if (context.hostType === 'project' && context.hostId?.trim()) {
    return context.hostId.trim()
  }
  const runtimeProjectId = context.runtimeScope?.projectId
  return typeof runtimeProjectId === 'string' && runtimeProjectId.trim() ? runtimeProjectId.trim() : null
}

/** Set by the authenticated public Assistant host, never by the browser's query parameters. */
export function isPublicWorkbenchOnly(context: XpertResolvedViewHostContext): boolean {
  return isRestrictedVisitorContext(context) && context.hostState?.['publicWorkbenchOnly'] === true
}

export function supportsShowcaseViewHost(context: XpertResolvedViewHostContext, options?: { publicSummary: boolean }): boolean {
  if (isPublicWorkbenchOnly(context)) return options?.publicSummary === true && context.hostType === 'agent' && !!resolveBoundProjectId(context)
  return context.hostType === 'agent' || context.hostType === 'project'
}

export function hasViewFeatureOrProjectHost(context: XpertResolvedViewHostContext, featureKey: string): boolean {
  return context.hostType === 'project' || context.capabilities?.features?.includes(featureKey) === true
}
