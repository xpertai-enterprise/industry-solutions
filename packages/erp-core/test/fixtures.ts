import {
  ERP_ACTION_SCHEMA_VERSION,
  ERP_APPROVAL_SCHEMA_VERSION,
  ERP_DOCUMENT_SCHEMA_VERSION,
  ERP_EVIDENCE_SCHEMA_VERSION,
  ERP_EVENT_SCHEMA_VERSION,
  ERP_COLLABORATION_SCHEMA_VERSION,
  erpArtifactNamespaceSchema,
  erpEntityRefSchema,
  erpIdSchema,
  erpKindSchema,
  erpScopeSchema,
  type ErpActor,
  type ErpEvidenceRef,
  type ErpScope,
} from '../src/index.js'

export const scope = erpScopeSchema.parse({
  tenantId: 'tenant-demo',
  organizationId: 'org-demo',
  workspaceId: 'workspace-demo',
  projectId: 'project-demo',
})

export const actor: ErpActor = {
  userId: erpIdSchema.parse('user-demo'),
  assistantId: erpIdSchema.parse('assistant-demo'),
  sessionId: erpIdSchema.parse('session-demo'),
}

type EntityRefOverrides = {
  plugin?: string
  kind?: string
  id?: string
  revision?: number
  displayNumber?: string
  scope?: ErpScope
}

export function entityRef(overrides: EntityRefOverrides = {}) {
  return erpEntityRefSchema.parse({
    plugin: erpArtifactNamespaceSchema.parse('procurement'),
    kind: erpKindSchema.parse('quote-decision'),
    id: erpIdSchema.parse('quote-decision-001'),
    revision: 2,
    displayNumber: 'QD-001',
    scope,
    ...overrides,
  })
}

export function evidence(overrides: Partial<ErpEvidenceRef> = {}): ErpEvidenceRef {
  return {
    schemaVersion: ERP_EVIDENCE_SCHEMA_VERSION,
    evidenceId: erpIdSchema.parse('evidence-001'),
    source: entityRef(),
    kind: 'decision',
    label: 'Approved supplier decision',
    contentHash: 'sha256-demo-0001',
    sourceRevision: 2,
    ...overrides,
  }
}

export const schemaVersions = {
  action: ERP_ACTION_SCHEMA_VERSION,
  approval: ERP_APPROVAL_SCHEMA_VERSION,
  document: ERP_DOCUMENT_SCHEMA_VERSION,
  evidence: ERP_EVIDENCE_SCHEMA_VERSION,
  event: ERP_EVENT_SCHEMA_VERSION,
  collaboration: ERP_COLLABORATION_SCHEMA_VERSION,
} as const
