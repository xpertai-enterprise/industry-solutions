import { erpAdapterDescriptorSchema, type ErpAdapterDescriptor } from '@xpert-ai/erp-core'
import { z } from 'zod/v3'

type DescriptorInput = Omit<z.input<typeof erpAdapterDescriptorSchema>, 'schemaVersion'>

const descriptor = (input: DescriptorInput): ErpAdapterDescriptor =>
  erpAdapterDescriptorSchema.parse({ schemaVersion: 'erp.registry.v1', ...input })

export const PROCUREMENT_ERP_ADAPTER_DESCRIPTORS: readonly ErpAdapterDescriptor[] = [
  descriptor({
    adapterRef: 'procurement.comparison_case@1',
    ownerPlugin: 'procurement',
    kind: 'subject',
    contractVersion: 'erp-core.v1',
    title: 'Procurement comparison subject',
    description: 'Resolves a versioned Procurement comparison case for a Project Pipeline run.',
    capabilities: ['resolve', 'read'],
    scope: 'project',
    readOnly: true,
  }),
  descriptor({
    adapterRef: 'procurement.comparison_projection@1',
    ownerPlugin: 'procurement',
    kind: 'schema',
    contractVersion: 'erp-core.v1',
    title: 'Procurement comparison projection schema',
    description: 'Validates the detached, read-only comparison projection returned to the pipeline.',
    capabilities: ['read'],
    scope: 'project',
    readOnly: true,
  }),
  descriptor({
    adapterRef: 'procurement.comparison_evidence@1',
    ownerPlugin: 'procurement',
    kind: 'evidence',
    contractVersion: 'erp-core.v1',
    title: 'Procurement comparison evidence',
    description: 'Re-reads a stored comparison projection after verifying scope and digest.',
    capabilities: ['read'],
    scope: 'project',
    readOnly: true,
  }),
  descriptor({
    adapterRef: 'procurement.review_comparison@1',
    ownerPlugin: 'procurement',
    kind: 'operation',
    contractVersion: 'erp-core.v1',
    title: 'Review Procurement comparison',
    description: 'Runs the read-only comparison projection operation with an idempotent execution receipt.',
    capabilities: ['execute', 'inspect'],
    scope: 'project',
    readOnly: false,
  }),
  descriptor({
    adapterRef: 'procurement.supplier_selection@1',
    ownerPlugin: 'procurement',
    kind: 'policy',
    contractVersion: 'erp-core.v1',
    title: 'Procurement supplier selection policy',
    description: 'Requires an authorized human decision and matching evidence before handoff.',
    capabilities: ['evaluate'],
    scope: 'project',
    readOnly: true,
  }),
  descriptor({
    adapterRef: 'procurement.recommend_supplier_award@1',
    ownerPlugin: 'procurement',
    kind: 'operation',
    contractVersion: 'erp-core.v1',
    title: 'Procurement supplier award recommendation',
    description: 'Produces a revision-bound, human-controlled supplier award recommendation without creating a Purchase Order.',
    capabilities: ['execute', 'inspect'],
    scope: 'project',
    readOnly: false,
  }),
  descriptor({
    adapterRef: 'procurement.erp_pipeline_receipt@1',
    ownerPlugin: 'procurement',
    kind: 'evidence',
    contractVersion: 'erp-core.v1',
    title: 'Procurement ERP execution receipt',
    description: 'Reads the persisted business receipt for a Project Pipeline operation.',
    capabilities: ['read'],
    scope: 'project',
    readOnly: true,
  }),
]
