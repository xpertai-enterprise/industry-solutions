import { Inject, Injectable } from '@nestjs/common'
import {
  BUILTIN_GLOBAL_SCOPE,
  type ProjectPipelineRuntimeAdapterRegistry,
  type ProjectPipelineRuntimeAdapter,
  type StrategySource
} from '@xpert-ai/plugin-sdk'
import {
  ErpCoreError,
  erpAdapterDescriptorSchema,
  erpAdapterRegistrySnapshotSchema,
  ERP_REGISTRY_SCHEMA_VERSION,
  type ErpAdapterDescriptor,
  type ErpAdapterKind,
  type ErpAdapterRegistrySnapshot
} from '@xpert-ai/erp-core'

/** Stable string token shared with Xpert's host registry alias. */
export const ERP_XPERT_PIPELINE_REGISTRY_TOKEN = 'XPERT_PROJECT_PIPELINE_RUNTIME_ADAPTER_REGISTRY'

export type ErpXpertRuntimeAdapter = Extract<
  ProjectPipelineRuntimeAdapter,
  { kind: 'resource' | 'schema' | 'subject' | 'evidence' | 'operation' | 'policy' | 'completion' }
>

export type ErpXpertActorScope = {
  tenantId: string
  organizationId?: string
  userId?: string
}

type RuntimeKind = ErpXpertRuntimeAdapter['kind']

const runtimeKindByErpKind: Record<ErpAdapterKind, RuntimeKind> = {
  reference: 'resource',
  schema: 'schema',
  subject: 'subject',
  evidence: 'evidence',
  operation: 'operation',
  policy: 'policy',
  completion: 'completion'
}

type DescriptorRegistration = {
  descriptor: ErpAdapterDescriptor
  source: StrategySource
}

type RuntimeRegistration = DescriptorRegistration & {
  adapter: ErpXpertRuntimeAdapter
}

function defaultSource(descriptor: ErpAdapterDescriptor): StrategySource {
  return {
    kind: 'plugin',
    pluginName: descriptor.ownerPlugin,
    scopeKey: BUILTIN_GLOBAL_SCOPE
  }
}

function runtimeKey(kind: RuntimeKind, ref: string) {
  return `${kind}:${ref}`
}

function runtimeRegistrationKey(kind: RuntimeKind, ref: string, source: StrategySource) {
  return `${source.scopeKey}:${runtimeKey(kind, ref)}`
}

function assertRuntimeBinding(descriptor: ErpAdapterDescriptor, adapter: ErpXpertRuntimeAdapter) {
  const expectedKind = runtimeKindByErpKind[descriptor.kind]
  if (adapter.kind !== expectedKind || adapter.ref !== descriptor.adapterRef) {
    throw new ErpCoreError('invalid_reference', 'ERP descriptor does not match the Project Pipeline runtime adapter', {
      adapterRef: descriptor.adapterRef,
      descriptorKind: descriptor.kind,
      runtimeKind: adapter.kind,
      runtimeRef: adapter.ref
    })
  }
}

@Injectable()
export class ErpXpertRuntimeRegistry {
  private readonly descriptors = new Map<string, DescriptorRegistration>()
  private readonly runtimeAdapters = new Map<string, RuntimeRegistration>()

  constructor(
    @Inject(ERP_XPERT_PIPELINE_REGISTRY_TOKEN)
    private readonly pipelineRegistry: ProjectPipelineRuntimeAdapterRegistry
  ) {}

  registerDescriptor(descriptor: ErpAdapterDescriptor, source?: StrategySource): ErpAdapterDescriptor {
    const parsed = erpAdapterDescriptorSchema.parse(descriptor)
    const incomingSource = source ?? defaultSource(parsed)
    const existing = this.descriptors.get(parsed.adapterRef)
    if (existing) {
      if (JSON.stringify(existing.descriptor) !== JSON.stringify(parsed)) {
        throw new ErpCoreError('adapter_conflict', 'ERP adapter reference is already registered with a different descriptor', {
          adapterRef: parsed.adapterRef,
          existingOwner: existing.descriptor.ownerPlugin,
          incomingOwner: parsed.ownerPlugin
        })
      }
      return existing.descriptor
    }
    this.descriptors.set(parsed.adapterRef, { descriptor: parsed, source: incomingSource })
    return parsed
  }

  registerDescriptors(descriptors: readonly ErpAdapterDescriptor[], source?: StrategySource): readonly ErpAdapterDescriptor[] {
    return descriptors.map((descriptor) => this.registerDescriptor(descriptor, source))
  }

  registerRuntimeAdapter(
    descriptor: ErpAdapterDescriptor,
    adapter: ErpXpertRuntimeAdapter,
    source?: StrategySource
  ): ErpAdapterDescriptor {
    const parsed = erpAdapterDescriptorSchema.parse(descriptor)
    assertRuntimeBinding(parsed, adapter)
    const registrationSource = source ?? defaultSource(parsed)
    const bindingKey = runtimeRegistrationKey(runtimeKindByErpKind[parsed.kind], parsed.adapterRef, registrationSource)
    const existingRuntime = this.runtimeAdapters.get(bindingKey)
    if (existingRuntime) {
      if (existingRuntime.adapter !== adapter) {
        const crossPluginOwnerConflict =
          existingRuntime.source.kind === 'plugin' &&
          registrationSource.kind === 'plugin' &&
          existingRuntime.source.pluginName !== registrationSource.pluginName
        if (!crossPluginOwnerConflict) {
          throw new ErpCoreError('adapter_conflict', 'ERP runtime adapter is already registered for this scope', {
            adapterRef: parsed.adapterRef,
            scopeKey: registrationSource.scopeKey,
            ownerPlugin: parsed.ownerPlugin
          })
        }
        // Preserve the Plugin SDK's owner-conflict semantics for a takeover
        // attempt. The host registry remains the source of truth for this
        // cross-plugin boundary.
      } else {
        this.registerDescriptor(parsed, registrationSource)
        return existingRuntime.descriptor
      }
    }
    const hadDescriptor = this.descriptors.has(parsed.adapterRef)
    const registered = this.registerDescriptor(parsed, registrationSource)
    try {
      this.pipelineRegistry.register(runtimeKey(runtimeKindByErpKind[parsed.kind], parsed.adapterRef), adapter, registrationSource)
      this.runtimeAdapters.set(bindingKey, { descriptor: registered, source: registrationSource, adapter })
    } catch (error) {
      if (!hadDescriptor) this.descriptors.delete(parsed.adapterRef)
      throw error
    }
    return registered
  }

  resolve(adapterRef: string, actor: ErpXpertActorScope): ErpXpertRuntimeAdapter {
    const descriptor = this.require(adapterRef)
    const kind = runtimeKindByErpKind[descriptor.kind]
    return this.pipelineRegistry.resolve(kind, descriptor.adapterRef, actor) as ErpXpertRuntimeAdapter
  }

  isRuntimeAvailable(adapterRef: string, actor: ErpXpertActorScope): boolean {
    try {
      this.resolve(adapterRef, actor)
      return true
    } catch {
      return false
    }
  }

  resolveDescriptor(adapterRef: string): ErpAdapterDescriptor | undefined {
    return this.descriptors.get(adapterRef)?.descriptor
  }

  require(adapterRef: string): ErpAdapterDescriptor {
    const registration = this.descriptors.get(adapterRef)
    if (!registration) {
      throw new ErpCoreError('adapter_not_registered', 'ERP adapter is not registered', { adapterRef })
    }
    return registration.descriptor
  }

  list(): readonly ErpAdapterDescriptor[] {
    return [...this.descriptors.values()]
      .map(({ descriptor }) => descriptor)
      .sort((left, right) => left.adapterRef.localeCompare(right.adapterRef))
  }

  listForActor(_actor: ErpXpertActorScope): readonly ErpAdapterDescriptor[] {
    // Descriptor visibility follows the installed Plugin catalog. Runtime
    // execution still resolves through the SDK registry and actor scope.
    return this.list()
  }

  snapshot(generatedAt = new Date().toISOString()): ErpAdapterRegistrySnapshot {
    return erpAdapterRegistrySnapshotSchema.parse({
      schemaVersion: ERP_REGISTRY_SCHEMA_VERSION,
      generatedAt,
      adapters: this.list()
    })
  }
}

export function erpRuntimeKindForAdapterKind(kind: ErpAdapterKind): RuntimeKind {
  return runtimeKindByErpKind[kind]
}
