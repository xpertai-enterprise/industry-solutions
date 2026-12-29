import {
  erpAdapterDescriptorSchema,
  InMemoryErpAdapterRegistry,
  type ErpAdapterDescriptor,
} from '@xpert-ai/erp-core'
import { Injectable } from '@nestjs/common'
import { z } from 'zod/v3'

type DescriptorInput = Omit<z.input<typeof erpAdapterDescriptorSchema>, 'schemaVersion'>

const descriptor = (input: DescriptorInput): ErpAdapterDescriptor =>
  erpAdapterDescriptorSchema.parse({ schemaVersion: 'erp.registry.v1', ...input })

/** Stable Finance-owned adapters exposed to Project Pipeline integrations. */
export const FINANCE_ERP_ADAPTER_DESCRIPTORS: readonly ErpAdapterDescriptor[] = [
  descriptor({
    adapterRef: 'finance.ledger_reference@1',
    ownerPlugin: 'finance',
    kind: 'reference',
    contractVersion: 'erp-core.v1',
    title: 'Finance ledger reference',
    description: 'Resolves a scoped Finance ledger, accounting period, or voucher reference.',
    capabilities: ['resolve', 'read'],
    scope: 'organization',
    readOnly: true,
  }),
  descriptor({
    adapterRef: 'finance.posting_preview@1',
    ownerPlugin: 'finance',
    kind: 'operation',
    contractVersion: 'erp-core.v1',
    title: 'Finance posting preview',
    description: 'Builds a balanced, review-only posting preview from an authorized source reference.',
    capabilities: ['execute', 'inspect'],
    scope: 'project',
    readOnly: false,
  }),
  descriptor({
    adapterRef: 'finance.posting_preview_evidence@1',
    ownerPlugin: 'finance',
    kind: 'evidence',
    contractVersion: 'erp-core.v1',
    title: 'Finance posting preview evidence',
    description: 'Reads a detached posting preview after scope and revision checks.',
    capabilities: ['read'],
    scope: 'project',
    readOnly: true,
  }),
  descriptor({
    adapterRef: 'finance.post@1',
    ownerPlugin: 'finance',
    kind: 'operation',
    contractVersion: 'erp-core.v1',
    title: 'Finance controlled post',
    description: 'Executes a revision-bound, human-confirmed post command through the Finance domain store.',
    capabilities: ['execute', 'inspect'],
    scope: 'project',
    readOnly: false,
  }),
]

/** Injectable Finance-owned registry. Runtime implementations remain in Finance. */
@Injectable()
export class FinanceErpRegistry extends InMemoryErpAdapterRegistry {
  constructor() {
    super(FINANCE_ERP_ADAPTER_DESCRIPTORS)
  }
}
