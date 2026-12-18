import type { WorkspacePortableFileReference } from '@xpert-ai/plugin-sdk'

/** Both identity fields must agree; never let a stale projectId override scopeId. */
export function isProjectFile(reference: WorkspacePortableFileReference | null | undefined, projectId: string) {
  return reference?.catalog === 'projects' && reference.scopeId === projectId &&
    (!reference.projectId || reference.projectId === projectId)
}
