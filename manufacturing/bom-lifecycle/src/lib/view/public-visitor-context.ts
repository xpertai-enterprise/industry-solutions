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
  if (context.hostType === 'project' && context.hostId?.trim()) {
    return context.hostId.trim()
  }
  const runtimeProjectId = context.runtimeScope?.projectId
  return typeof runtimeProjectId === 'string' && runtimeProjectId.trim() ? runtimeProjectId.trim() : null
}

export function supportsShowcaseViewHost(context: XpertResolvedViewHostContext): boolean {
  return context.hostType === 'agent' || context.hostType === 'project'
}

export function hasViewFeatureOrProjectHost(context: XpertResolvedViewHostContext, featureKey: string): boolean {
  return context.hostType === 'project' || context.capabilities?.features?.includes(featureKey) === true
}
