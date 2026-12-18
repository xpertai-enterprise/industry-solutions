# Application layer boundaries

The application layer is organized by reusable flow-node capability instead of by
template position. A template may reuse the same capability more than once with a
different `workspaceMode`; the implementation must not be copied for each visual
node.

## Directories

| Directory | Responsibility |
| --- | --- |
| `core/` | Case-wide commands, scope helpers, query facade and persistence facade |
| `flow/` | Template runtime, Router decisions and dynamic flow projection |
| `nodes/source-package/` | Source package and external technical-notice intake |
| `nodes/master-data-context/` | Case master-data context binding |
| `nodes/requirement-baseline/` | Inquiry baseline and technical-notice change baseline |
| `nodes/pbom-selection/` | Feature snapshot, PBOM recall and explicit selection |
| `nodes/configuration-projection/` | Requirement or notice-change projection and confirmation |
| `nodes/technical-bom/` | Technical BOM draft, new-material request integration and BOM lock |
| `nodes/quotation/` | Costing, pricing, quotation and workbook export |
| `nodes/contract-production-technical-notice/` | Shared fulfillment aggregate for contract, production release and downstream technical notice |
| `capabilities/knowledge/` | Cross-node governed knowledge services |
| `capabilities/master-data/` | Cross-node Super BOM, PBOM library and ontology services |

## Dependency rules

1. A node folder owns its application services, helpers and unit tests.
2. Node folders may depend on `core/`, domain types and infrastructure ports.
3. Cross-node reuse must be explicit. Move broadly reusable behavior to
   `capabilities/`; do not import another node's private helper by accident.
4. `flow/` reads domain facts to project state. It must not duplicate the domain
   state machines.
5. Public exports and Nest module registration use the full owner path. Avoid a
   root barrel that hides node ownership or creates circular dependencies.
6. Adding a visual alias does not justify copying a service. For example,
   `technical-bom-draft` and `technical-bom-lock` intentionally share the
   `technical-bom/` capability and use different workspace modes.

The canonical node and template definitions remain in
`domain/flow-template.registry.ts`. The documents under `docs/流程模版/` describe
the product behavior and the technical mapping for each executable template.
