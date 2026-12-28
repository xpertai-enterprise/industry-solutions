# `@xpert-ai/erp-xpert-runtime`

`@xpert-ai/erp-xpert-runtime` is the Xpert Agentic ERP integration layer. It
binds `@xpert-ai/erp-core` adapter descriptors to Xpert's
`ProjectPipelineRuntimeAdapterRegistry` without creating a second runtime
execution registry.

`erp-core` owns the ERP contract and receipt schemas. The Xpert Plugin SDK owns
provider discovery, lifecycle, actor scope, and runtime adapter instances. This
package validates the binding, delegates runtime lookup to the SDK registry, and
exposes an actor-scoped ERP descriptor snapshot for Workbench inspection.

The bridge does not persist business facts, execute a scheduler, store
credentials, or replace the Project Pipeline registry.

## Registration flow

```text
ERP descriptor
    ↓ binding validation
ProjectPipelineRuntimeAdapterRegistry
    ↓ actor-scoped resolve
Project Pipeline runtime provider
```

Use `registerRuntimeAdapter` in tests or for a host-created provider. Plugin
classes that already use `@ProjectPipelineRuntimeAdapterProvider` are resolved
through the same SDK registry by `resolve` and do not need a second map.
