# Purchase & Procurement App migration plan

## Decision

`procurement-quote-comparison` will stop being the product App identity. Its
quote comparison capability will become one capability inside a canonical
Purchase & Procurement App.

The recommended canonical identity is:

| Field | Decision |
| --- | --- |
| Display name | Purchase & Procurement |
| App key | `purchase` |
| Artifact namespace | `purchase` |
| Package | `@xpert-ai/plugin-purchase` |
| Source directory | `purchase/purchase` |
| Primary color | `#D97706` |
| Project types | `purchase-request`, `rfq`, `purchase-order`, `purchase-agreement` |
| Primary Workbench | Purchase Workbench |
| Existing capability absorbed | Procurement Quote Comparison |

This is a direct fresh-system replacement. The repository will not keep a
compatibility package, alias package, migration layer, or historical schema
adapter for `@xpert-ai/plugin-procurement-quote-comparison`. Existing
`procurement.*` contract references will be replaced by the new `purchase.*`
references while the App is moved.

The current plugin remains the implementation starting point until the
replacement App is built. It is not the target architecture.

## Why the App should be one domain owner with several child tasks

Purchase & Procurement has one coherent business domain. Its canonical facts
must have one owner so that Purchase Request, RFQ, quote comparison, award,
Purchase Order, policies, and procurement reporting do not acquire competing
state machines.

The work should therefore use one parent Epic with one accountable Purchase App
owner. The Epic owns the domain model, App identity, release boundary, and final
acceptance. Child Issues can be assigned to contributors for bounded UI,
integration, fixture, and verification slices. Every child Issue that changes a
Purchase business fact is reviewed and merged by the App owner.

This gives the community small, claimable tasks without splitting ownership of
the Purchase domain across several maintainers.

## Product boundary

Purchase & Procurement owns the purchase lifecycle from an approved internal
need through an approved supplier commitment and the status of downstream
handoffs.

| Capability | Purchase App owns | Connected App owns |
| --- | --- | --- |
| Purchase Request | request, lines, budget context, approvals, revisions | Product and project references |
| RFQ | sourcing event, invited suppliers, deadlines, response state | Supplier contacts and outbound delivery |
| Supplier Quote | structured offer, validity, terms, source evidence | Supplier master and price master |
| Quote Comparison | line comparison, omissions, risk findings, recommendation | — |
| Supplier Award | controlled recommendation and decision evidence | Supplier master update if approved by policy |
| Purchase Agreement | blanket order, recurring terms, purchase template | Supplier and product master |
| Purchase Order | commercial commitment, approval, issue, amendment, close | Inventory destination and Finance account context |
| Receipt | expected receipt handoff and reconciliation status | Inventory & Warehouse receipt, stock, returns, quality inspection |
| Invoice | invoice handoff and three-way match result | Finance Accounts Payable, tax, payable, General Ledger, payment |
| Procurement analytics | spend, open commitment, delivery, quote, supplier performance views | Inventory and Finance measures consumed through contracts |

The Purchase App does not write Inventory or Finance tables. It consumes
versioned projections and emits standard SOP handoffs with scope, revision,
evidence, correlation, and idempotency information.

## Complete procurement capability map

The coverage target is based on the common buying flow in open-source ERP
systems. ERPNext documents the flow as Material Request, RFQ, Supplier
Quotation, Purchase Order, Purchase Receipt, Purchase Invoice, and Payment Entry.
It also distinguishes commitment, stock, payable, and settlement effects in
separate documents. Odoo documents RFQ dashboards, vendor price lists, purchase
agreements, alternative RFQs for tenders, receipts, and ordered-quantity or
received-quantity bill control.

### Demand and planning

- Purchase Request with requester, department, project, cost center, budget,
  required-by date, and evidence
- demand consolidation and duplicate request detection
- optional reorder or planning inputs from Inventory and Manufacturing
- approved exceptions for urgent or direct purchases

### Sourcing and supplier response

- RFQ creation from an approved request
- multiple suppliers on one sourcing event
- supplier contact and delivery channel selection
- send, resend, deadline, reminder, and response tracking
- structured Supplier Quote with currency, validity, delivery, taxes, freight,
  payment terms, warranty, and attachments
- supplier portal or email integration as a later connector
- side-by-side quote comparison and line-level split-award proposals
- tender or alternative-RFQ mode for competitive sourcing

### Agreements and price controls

- supplier price lists and supplier item codes
- blanket orders and recurring purchase templates
- negotiated price, quantity, delivery, and validity windows
- policy for when an agreement can create or constrain an RFQ
- price change and expired-term exceptions with human review

### Purchase order operations

- PO draft from an approved award, agreement, request, or controlled direct
  purchase
- approval thresholds by amount, category, department, supplier, and project
- delivery schedule, receiving warehouse, address, incoterms, terms, taxes,
  discounts, freight, and payment terms
- issue, amend, cancel, close, and reopen-for-controlled-correction paths
- partial order, partial receipt, backorder, and remaining-quantity tracking
- multi-supplier split orders and line-level source references
- service purchase orders that may use acceptance evidence instead of stock
  receipt

### Receiving, quality, and discrepancy handling

- expected receipt handoff to Inventory & Warehouse
- partial and over or under receipt decisions
- rejected goods, return-to-supplier, replacement, and credit-request paths
- serial, batch, lot, and quality inspection references through connected Apps
- delivery discrepancy evidence and supplier follow-up tasks
- landed cost input handoff where the Inventory or Finance policy requires it

### Invoice matching and settlement handoff

- supplier invoice capture and source document evidence
- two-way match between PO and invoice
- three-way match between PO, receipt, and invoice
- quantity, price, tax, freight, currency, and tolerance policies
- invoice-before-receipt and service-invoice exceptions with approval
- credit note, debit adjustment, duplicate invoice, and split invoice handling
- Finance invoice preview handoff, AP approval, posting, and payment handoff

### Procurement operations and analytics

- procurement Workbench with queues for requests, RFQs, awards, POs, receipts,
  invoices, and exceptions
- open commitments, overdue delivery, unreceived quantity, uninvoiced receipt,
  and blocked approval views
- spend by supplier, category, project, department, and period
- supplier response rate, lead time, price variance, quality, and delivery
  performance
- audit trail linking every result to request, quote, award, PO, receipt,
  invoice, approval, and Agent evidence

### Agentic capabilities

- Request Assistant drafts structured requests from documents and conversations
- RFQ Assistant prepares supplier outreach and tracks missing responses
- Comparison Assistant extracts quotes and explains price, delivery, and term
  differences
- Award Assistant prepares a recommendation and an approval packet
- Purchase Order Assistant drafts an order from approved facts
- Exception Assistant triages delivery, price, quantity, and invoice mismatches
- Review Assistant gathers evidence for buyers, approvers, receiving, and AP

Agents may prepare drafts, compare facts, and propose next steps. Sending an
RFQ, approving an award, issuing a PO, accepting a discrepancy, posting an
invoice, paying a supplier, and closing an exception remain controlled actions
with role authorization, human confirmation, revision checks, and evidence.

## Roles, Assistants, SOPs, and project types

### Roles and Assistants

| Role | Assistant | Main responsibility |
| --- | --- | --- |
| Requester | Purchase Request Assistant | State the need and provide requirement evidence |
| Buyer | RFQ and Sourcing Assistant | Prepare RFQs, collect responses, and compare offers |
| Procurement Approver | Purchase Approval Assistant | Approve or return requests, awards, and POs |
| Procurement Reviewer | Procurement Review Assistant | Review evidence, exceptions, and policy breaches |
| Procurement Administrator | Purchase Operations Assistant | Configure policies, templates, terms, and queues |
| Receiving Coordinator | Receipt Coordination Assistant | Track receipt handoffs and discrepancies with Inventory |
| AP Reviewer | Invoice Matching Assistant | Review invoice matches and exceptions with Finance |

The Receiving Coordinator and AP Reviewer roles use connected App actions for
the actual receipt and accounting work. Their Purchase Workbench views show
handoff state and evidence while the owning App retains the mutation.

### Versioned SOPs

| SOP | Main stages | Cross-App continuation |
| --- | --- | --- |
| `purchase.request@1` | draft, submit, review, approve, return, cancel | open RFQ |
| `purchase.rfq@1` | prepare, invite, collect, compare, close, reopen | quote comparison |
| `purchase.award@1` | propose, review, approve, reject, return | create PO |
| `purchase.order@1` | draft, approve, issue, amend, cancel, close | receipt and invoice handoff |
| `purchase.receipt_reconciliation@1` | request, accept, inspect, reconcile, exception, complete | Inventory & Warehouse |
| `purchase.invoice_matching@1` | capture, match, approve, dispute, return, handoff | Finance Accounts Payable |
| `purchase.agreement@1` | draft, approve, activate, amend, expire | RFQ or PO |

### Project types

The first durable project types are `purchase-request`, `rfq`, and
`purchase-order`. `purchase-agreement` becomes a project type when recurring
terms require collaboration, approval, or evidence. A simple quote lookup can
remain a transient view, while a sourcing event with supplier responses uses an
`rfq` project.

## Workbench plan

The Purchase Workbench will use the Finance Workbench interaction style and
provide role-aware queues.

| View | Purpose |
| --- | --- |
| Overview | commitments, blocked approvals, overdue delivery, and matching exceptions |
| Requests | create, review, approve, return, and convert Purchase Requests |
| Sourcing | RFQs, supplier responses, comparison, and award recommendations |
| Agreements | blanket orders, templates, supplier prices, and expiry warnings |
| Orders | PO lifecycle, delivery schedules, amendments, and source evidence |
| Handoffs | receipt, invoice, matching, and cross-App execution status |
| Exceptions | stale revisions, missing evidence, price or quantity variance, and returns |
| Evidence | source documents, approvals, Agent outputs, receipts, and event links |

The first UI slice is P1-PUR-008. It should establish the App shell and the
role-aware navigation before adding every advanced transaction form.

## Migration and deprecation sequence

The migration is a direct source move for a new system.

1. Create the canonical `purchase/purchase` package and App metadata.
2. Move Quote Comparison services, providers, tools, templates, and Workbench
   contributions into the Purchase App namespace.
3. Rename App identity, artifact namespace, capability references, project type
   references, SOP keys, and contract schema references from `procurement.*` to
   `purchase.*`.
4. Add the Purchase Request, RFQ, award, PO, agreement, handoff, and Workbench
   contributions to the same App package.
5. Update Project Pipeline templates and cross-App handoff configuration.
6. Update local deployment metadata, README links, app catalog, labels, and
   community task links.
7. Remove `manufacturing/procurement-quote-comparison` and its package after
   the new App passes the complete acceptance suite.

No compatibility alias or migration package is retained. The old plugin is
removed after the replacement package is buildable, installable, and accepted
through the local Xpert runtime.

## Issue and ownership structure

Use one parent Epic and bounded child Issues.

| Issue | Scope | Default owner |
| --- | --- | --- |
| `PUR-APP-000` | Purchase & Procurement App migration Epic and release gate | Purchase App maintainer |
| `PUR-APP-001` | Canonical package, metadata, icon, namespace, and deprecation move | Purchase App maintainer |
| `PUR-APP-002` | Consolidate Purchase Request, RFQ, Quote Comparison, Award, and PO domain contracts | Purchase App maintainer |
| `PUR-APP-003` | Supplier, Product Catalog, price, unit, tax, and project integration contracts | Purchase App maintainer with integration contributors |
| `PUR-APP-004` | Purchase Workbench, role grants, Assistants, and views | Purchase App maintainer with UI contributors |
| `PUR-APP-005` | SOP and Project Pipeline configuration for request, sourcing, award, and PO | Purchase App maintainer with runtime contributors |
| `PUR-APP-006` | Inventory receipt, Finance invoice matching, and payment handoff adapters | Purchase App maintainer with Inventory and Finance owners |
| `PUR-APP-007` | Full Procure-to-Pay fixture, failure matrix, and local Xpert acceptance | Purchase App maintainer with test contributors |
| `PUR-APP-008` | Remove the old plugin, update catalog and community docs, and publish release evidence | Purchase App maintainer |

`PUR-APP-000` is the single App ownership task. The child Issues are useful for
community contribution and reviewability. Contributors can claim a child Issue,
while the parent owner remains accountable for domain consistency and the final
release.

## Delivery phases

### M0 App identity and repository move

Deliver the new package, metadata, icon, primary color, package exports,
artifact namespace, App config, project types, and build checks. Quote
Comparison must work from the new App before the old package is removed.

### M1 Purchase domain core

Consolidate Purchase Request, RFQ, supplier quote, comparison, award, Purchase
Order, agreement, and policy contracts. Add state matrices, evidence rules,
approval rules, and domain-owned tests.

### M2 Workbench and role operations

Build the Purchase Workbench shell, role-aware queues, Assistant entrypoints,
detail views, evidence states, stale and unauthorized states, and Project
Pipeline navigation.

### M3 Cross-App operations

Integrate Product Catalog, Supplier Management, Inventory & Warehouse, Finance
Accounts Payable, General Ledger, Projects, and Quality through explicit
read-only projections and controlled handoffs. Add matching policies and
exception return paths.

### M4 Procure-to-Pay acceptance and deprecation

Run a complete fictional request-to-payment trace with receipt links, approval
evidence, inventory and finance handoff receipts, retry and return cases, and a
fresh local Xpert installation. Remove the old plugin only after this gate.

## Acceptance gate for the replacement App

The migration is complete when all of the following are true.

- The canonical Purchase App package builds and passes contract, domain,
  pipeline, and UI contract tests.
- The App metadata exposes the icon, primary color, roles, Assistants, SOPs,
  project types, and Purchase Workbench consistently.
- Quote Comparison works as a Purchase App capability from the canonical App.
- Purchase Request, RFQ, award, PO, agreement, receipt, and invoice states have
  revision, evidence, approval, and recovery tests.
- Cross-App handoffs pass scope, authorization, revision, evidence, and
  idempotency checks.
- The Procure-to-Pay fixture links request, quote, award, PO, receipt, invoice,
  payment handoff, ledger preview, and audit evidence.
- The new package is installed and loaded in local Xpert, and the Workbench is
  visible to the intended roles.
- The old plugin path and package are removed from the repository and release
  metadata.

## Open-source ERP references

The following official documents were used as coverage references.

- [ERPNext Buying module](https://docs.frappe.io/erpnext/buying)
- [ERPNext procurement cycle overview](https://docs.frappe.io/erpnext/procurement-cycle-overview)
- [ERPNext Request for Quotation](https://docs.frappe.io/erpnext/request-for-quotation)
- [ERPNext Supplier Quotation](https://docs.frappe.io/erpnext/supplier-quotation)
- [ERPNext Purchase Order](https://docs.frappe.io/erpnext/purchase-order)
- [ERPNext Purchase Receipt](https://docs.frappe.io/erpnext/purchase-receipt)
- [ERPNext Purchase Invoice](https://docs.frappe.io/erpnext/purchase-invoice)
- [ERPNext Buying Settings](https://docs.frappe.io/erpnext/buying-settings)
- [Odoo Requests for quotation](https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/purchase/manage_deals/rfq.html)
- [Odoo calls for tenders](https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/purchase/manage_deals/calls_for_tenders.html)
- [Odoo manage vendor bills](https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/purchase/manage_deals/manage.html)
- [Odoo purchase templates](https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/purchase/manage_deals/purchase_templates.html)
- [Odoo blanket orders](https://www.odoo.com/documentation/18.0/applications/inventory_and_mrp/purchase/manage_deals/blanket_orders.html)
