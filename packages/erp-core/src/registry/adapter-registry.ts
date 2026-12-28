import { z } from 'zod'
import { ErpCoreError } from '../errors/error-codes.js'
import { erpArtifactNamespaceSchema, erpContractRefSchema, erpIdSchema, erpTimestampSchema } from '../ids.js'
import { ERP_REGISTRY_SCHEMA_VERSION } from '../version.js'

export const erpAdapterKindSchema = z.enum([
  'reference',
  'schema',
  'subject',
  'evidence',
  'operation',
  'policy',
  'completion',
])
export type ErpAdapterKind = z.infer<typeof erpAdapterKindSchema>

export const erpAdapterCapabilitySchema = z.enum([
  'read',
  'resolve',
  'execute',
  'inspect',
  'cancel',
  'evaluate',
])
export type ErpAdapterCapability = z.infer<typeof erpAdapterCapabilitySchema>

export const erpAdapterScopeSchema = z.enum(['global', 'tenant', 'organization', 'workspace', 'project'])
export type ErpAdapterScope = z.infer<typeof erpAdapterScopeSchema>

/**
 * A stable, host-neutral declaration for one ERP adapter. The descriptor does
 * not contain a class, function, database handle, or executable configuration.
 */
export const erpAdapterDescriptorSchema = z
  .object({
    schemaVersion: z.literal(ERP_REGISTRY_SCHEMA_VERSION),
    adapterRef: erpContractRefSchema,
    ownerPlugin: erpArtifactNamespaceSchema,
    kind: erpAdapterKindSchema,
    contractVersion: erpContractRefSchema,
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(1000),
    capabilities: z.array(erpAdapterCapabilitySchema).min(1),
    scope: erpAdapterScopeSchema,
    readOnly: z.boolean(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.readOnly && value.capabilities.some((capability) => ['execute', 'cancel'].includes(capability))) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['capabilities'],
        message: 'Read-only adapters cannot declare execute or cancel capabilities',
      })
    }
  })

export type ErpAdapterDescriptor = z.infer<typeof erpAdapterDescriptorSchema>

export const erpAdapterRegistrySnapshotSchema = z
  .object({
    schemaVersion: z.literal(ERP_REGISTRY_SCHEMA_VERSION),
    generatedAt: erpTimestampSchema,
    adapters: z.array(erpAdapterDescriptorSchema),
  })
  .strict()

export type ErpAdapterRegistrySnapshot = z.infer<typeof erpAdapterRegistrySnapshotSchema>

export type ErpAdapterRegistryQuery = {
  ownerPlugin?: string
  kind?: ErpAdapterKind
}

export interface ErpAdapterRegistry {
  register(descriptor: ErpAdapterDescriptor): ErpAdapterDescriptor
  resolve(adapterRef: string): ErpAdapterDescriptor | undefined
  require(adapterRef: string): ErpAdapterDescriptor
  list(query?: ErpAdapterRegistryQuery): readonly ErpAdapterDescriptor[]
  snapshot(generatedAt?: string): ErpAdapterRegistrySnapshot
}

/**
 * Deterministic registry used by a Plugin or a platform bridge. Registering an
 * identical descriptor twice is idempotent. Registering the same reference
 * with a different descriptor is rejected so a stale or conflicting provider
 * cannot silently replace a running adapter.
 */
export class InMemoryErpAdapterRegistry implements ErpAdapterRegistry {
  private readonly descriptors = new Map<string, ErpAdapterDescriptor>()

  constructor(initial: readonly ErpAdapterDescriptor[] = []) {
    initial.forEach((descriptor) => this.register(descriptor))
  }

  register(descriptor: ErpAdapterDescriptor): ErpAdapterDescriptor {
    const parsed = erpAdapterDescriptorSchema.parse(descriptor)
    const existing = this.descriptors.get(parsed.adapterRef)
    if (existing) {
      if (JSON.stringify(existing) !== JSON.stringify(parsed)) {
        throw new ErpCoreError('adapter_conflict', 'ERP adapter reference is already registered with a different descriptor', {
          adapterRef: parsed.adapterRef,
          existingOwner: existing.ownerPlugin,
          incomingOwner: parsed.ownerPlugin,
        })
      }
      return existing
    }
    this.descriptors.set(parsed.adapterRef, parsed)
    return parsed
  }

  resolve(adapterRef: string): ErpAdapterDescriptor | undefined {
    return this.descriptors.get(erpContractRefSchema.parse(adapterRef))
  }

  require(adapterRef: string): ErpAdapterDescriptor {
    const parsedRef = erpContractRefSchema.parse(adapterRef)
    const descriptor = this.descriptors.get(parsedRef)
    if (!descriptor) {
      throw new ErpCoreError('adapter_not_registered', 'ERP adapter is not registered', { adapterRef: parsedRef })
    }
    return descriptor
  }

  list(query: ErpAdapterRegistryQuery = {}): readonly ErpAdapterDescriptor[] {
    return [...this.descriptors.values()]
      .filter((descriptor) => !query.ownerPlugin || descriptor.ownerPlugin === query.ownerPlugin)
      .filter((descriptor) => !query.kind || descriptor.kind === query.kind)
      .sort((left, right) => left.adapterRef.localeCompare(right.adapterRef))
  }

  snapshot(generatedAt = new Date().toISOString()): ErpAdapterRegistrySnapshot {
    return erpAdapterRegistrySnapshotSchema.parse({
      schemaVersion: ERP_REGISTRY_SCHEMA_VERSION,
      generatedAt,
      adapters: this.list(),
    })
  }
}

export function createErpAdapterRegistry(initial: readonly ErpAdapterDescriptor[] = []): ErpAdapterRegistry {
  return new InMemoryErpAdapterRegistry(initial)
}
