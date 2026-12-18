import { isProjectFile } from './project-file-reference'
import type { WorkspacePortableFileReference } from '@xpert-ai/plugin-sdk'

describe('Project file identity', () => {
  const reference = { catalog: 'projects', scopeId: 'current', projectId: 'current', filePath: 'files/source.xlsx' } satisfies Partial<WorkspacePortableFileReference>
  it('rejects conflicting or foreign project identities and Assistant fallback', () => {
    expect(isProjectFile(reference, 'current')).toBe(true)
    expect(isProjectFile({ ...reference, projectId: 'foreign' }, 'current')).toBe(false)
    expect(isProjectFile({ ...reference, scopeId: 'foreign' }, 'current')).toBe(false)
    expect(isProjectFile({ ...reference, catalog: 'xperts' }, 'current')).toBe(false)
    expect(isProjectFile(undefined, 'current')).toBe(false)
  })
})
