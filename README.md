# XpertAI Business Apps

**English** · [简体中文](README.zh-CN.md)

**Tell XpertAI how your team works. In a [Coding Project](https://github.com/xpert-ai/loop-factory), a single prompt can ask your project assistant to install an app as it is or tailor it to your workflow.**

Which supplier left shipping out of a quote? Which journal entry is holding up the month-end close? Which parts went into a motor that came back for repair? Pick one of **14 apps** and try a scenario with fictional data.

[Explore the apps](#available-apps) · [Product roadmap](#product-roadmap) · [Agentic ERP plan](#open-source-agentic-erp-plan) · [Community ideas](#community-ideas) · [Community Project board](https://github.com/orgs/xpertai-enterprise/projects/1) · [Contribute](CONTRIBUTING.md) · [Claim a task](docs/community/tasks.md) · [Follow development](https://github.com/xpertai-enterprise/industry-solutions/commits/main/)

## Start with a prompt in [Coding Project](https://github.com/xpert-ai/loop-factory)

Open an XpertAI **[Coding Project](https://github.com/xpert-ai/loop-factory)** with software delivery enabled and send one of these prompts to the project assistant. Track progress and review independent test results in the same project. Once you approve the result, the app can be installed in an authorized XpertAI environment. To try it locally first, choose local acceptance testing.

**Try an existing app to compare supplier quotes**

```text
Use Procurement Quote Comparison from
https://github.com/xpertai-enterprise/industry-solutions
to find which of three quotes for a fictional order leaves out shipping,
show me the test results for approval, then install the app in my designated XpertAI
environment, set up the procurement assistant, and show me where to view the comparison.
```

**Adapt a maintenance workflow before installation**

```text
Adapt Smart Maintenance from https://github.com/xpertai-enterprise/industry-solutions
to record the workshop, equipment ID, and downtime on each repair request,
route outages longer than two hours to the workshop supervisor for review,
test the rule with one two-hour outage and one three-hour outage,
and install the app in my designated XpertAI environment after I approve the results.
```

**Rehearse a month-end close locally with your team**

```text
Try Xpert Finance · General Ledger from https://github.com/xpertai-enterprise/industry-solutions
in a local test environment, set up the four finance assistants, use a fictional
journal entry awaiting review to show why the close is blocked, and give the preparer,
reviewer, and finance lead a checklist for resolving the issue, repeating the checks,
and signing off on the financial statements themselves.
```

**Ask for help choosing an app**

```text
For our custom equipment business, recommend an app from
https://github.com/xpertai-enterprise/industry-solutions that can help purchasing
avoid requesting quotes from an outdated parts list when engineering gets new drawings,
explain any changes needed, and once I choose an approach, use a sample order to
verify that purchasing receives the updated list before requesting quotes.
```

## Available apps

Select an app to read its guide. Use fictional data for trials. Simulations let you test the workflow. Confirm access and integrations separately before using live business systems.

### Finance and operations

| App | What to try first |
| --- | --- |
| [Xpert Finance · General Ledger](finance/general-ledger/) | Which journal entry is blocking the close? Work with four finance assistants in a fictional ledger. Have different people prepare and review entries, resolve the issue, and sign off on the statements. |
| [Sales Reconciliation](finance/sales-reconciliation/) | Which SAP sales invoices differ from the records in China's Golden Tax system? Compare individual invoices, review exceptions, and export the reconciliation. |
| [Margin Improvement](finance/margin-improvement/) | Why did gross margin fall short? Have finance flag a variance, procurement check costs, and a manager approve corrective action. Measure the result on the same basis. |

### Manufacturing, procurement, and service

| App | What to try first |
| --- | --- |
| [Procurement Quote Comparison](manufacturing/procurement-quote-comparison/) | Are three suppliers quoting the same scope? Match each line to the request and flag omissions and risks. |
| [BOM Document Intake](manufacturing/bom/) | Which parts changed? Extract changes from engineering notices, contracts, and bills of materials (BOMs) for an engineer to review line by line. |
| [BOM Lifecycle](manufacturing/bom-lifecycle/) | A customer changed a specification. Which parts need replacing? Follow the order from the initial inquiry and contract through part selection, change approval, and delivery of the final BOM. |
| [Material Identity Governance](manufacturing/material-identity-governance/) | Does one part have two codes? Check for duplicates and conflicts, review proposed changes, and simulate publishing the approved records. |
| [Order Evidence](manufacturing/order-evidence/) | What's holding up delivery? Trace missing documents and approvals across contracts, engineering, procurement, planning, quality, and after-sales service on a sample order. |
| [EV Motor Lifecycle](manufacturing/ev-motor-lifecycle/) | A motor comes back for repair. Use its serial number to find the parts installed, test results, and delivery receipt for a sample order. |
| [Factory Operations and Anomaly Recovery](manufacturing/factory-operations/) | What evidence supports restarting production? Investigate a simulated grinding center failure, approve a recovery plan, and verify the result. |
| [Smart Maintenance](manufacturing/smart-maintenance/) | What's missing from a one-line repair request? Draft a work order and find similar cases for maintenance staff to review. |
| [Valve Business Workbench](manufacturing/valve-business-workbench/) | What equipment would a valve replacement affect? Review connected equipment and maintenance records, then simulate the approved action. |

### Sales and customer management

| App | What to try first |
| --- | --- |
| [Customer Relationship Management (CRM)](sales/crm/) | Are customer details scattered across spreadsheets? Try finding, creating, and updating records in this early prototype. |
| [Sales Ontology Decision App](sales/sales-ontology/) | Which customers need attention first? Review customer records and sales targets, identify risks, and draft actions for approval. |

## Product roadmap

XpertAI **[Coding Project](https://github.com/xpert-ai/loop-factory)** already supports software development, independent acceptance testing, and delivery. We plan to connect sales, project management, and finance so teams can trace a customer commitment from the proposal and quote to the person responsible, the customer's sign-off, and the payment record.

### Next priorities

| Order | Planned app | First use case |
| --- | --- | --- |
| 1 | **Xpert Delivery · Customer projects** | What's blocking a customer pilot? Extract commitments from meeting notes, link them to [Coding Project](https://github.com/xpert-ai/loop-factory) deliverables, and identify who needs to supply each missing item for customer sign-off. |
| 2 | **Xpert QA · Testing and acceptance** | Which results still hold after an assistant upgrade or an environment change? Save test data, expected answers, and run histories. Compare versions question by question and resume at the last failed step. |
| 3 | **Xpert Contract · Contract fulfillment and collections** | Is a final payment outstanding because sign-off is pending, an invoice is missing, or the payment schedule changed? Review the terms, acceptance records, invoices, and receipts together and assign the next follow-up. |

### Longer-term priorities

| Planned app | What we have today | What we plan to add |
| --- | --- | --- |
| **Xpert Quality · Quality management** | Order traceability, material data checks, and factory incident simulations | Trace incoming defects to a supplier's previous issues, track 8D corrective actions, and check later batches for recurrence. |
| **Xpert Accounting · Multi-client bookkeeping** | A single company's ledger and collaborative close exercises | Give supervisors a view of missing documents, review progress, and deadlines across clients while keeping access separate for each client. |
| **Xpert Purchase & Procurement · Purchasing** | Requirements and supplier quote comparison | Follow the selected quote through ordering, receiving, and invoicing. Flag discrepancies in quantity, unit price, and delivery. |

## Agentic ERP application catalog

We use the [Odoo All Apps catalogue](https://www.odoo.com/page/all-apps) as a coverage checklist. Its broad groupings across Website, Sales, Finance, Inventory & Manufacturing, Human Resources, Marketing, Services, Productivity, and Customization are useful for planning a complete business suite. Our catalogue keeps the useful coverage while adding an Xpert-specific foundation for Agentic roles, SOPs, evidence, approvals, Project Pipeline execution, and auditable cross-App handoffs.

The target portfolio below contains 55 Apps across nine domains. “Existing” means a repository App already exists. “Platform capability” means the capability is already in `erp-core`, `erp-xpert-runtime`, or Xpert host services. “Planned” is a product boundary for community delivery and does not claim that implementation is complete. New App design packages are reviewed before implementation in [`docs/agentic-erp/app-design`](docs/agentic-erp/app-design/).

![Agentic ERP app panorama](docs/agentic-erp/assets/erp-apps-panorama.svg)

*The panorama uses the shared icon series. Green marks existing Apps, blue marks platform capabilities, and gray marks planned Apps.*

### Domain catalogue

#### Foundation & governance · 基础与治理

**Target phase:** `P0` · **Primary color:** `#334155`

- <img src="docs/agentic-erp/assets/icons/erp-control-center.svg" alt="ERP Control Center" width="28" height="28"> **ERP Control Center** · `erp-control-center` · **Platform capability** · `P0` — shared contracts, registry, runtime health and installation state · [`packages/erp-core`](packages/erp-core/), [`packages/erp-xpert-runtime`](packages/erp-xpert-runtime/)
- <img src="docs/agentic-erp/assets/icons/master-data.svg" alt="Master Data" width="28" height="28"> **Master Data** · `master-data` · **Planned** · `P0` — parties, products, units, tax, currency, locations and organizations
- <img src="docs/agentic-erp/assets/icons/documents-evidence.svg" alt="Documents & Evidence" width="28" height="28"> **Documents & Evidence** · `documents-evidence` · **Planned** · `P0` — document lifecycle, evidence, revisions and source traceability
- <img src="docs/agentic-erp/assets/icons/approvals-controls.svg" alt="Approvals & Controls" width="28" height="28"> **Approvals & Controls** · `approvals-controls` · **Platform capability** · `P0` — approval policies, segregation of duties, audit and human confirmation
- <img src="docs/agentic-erp/assets/icons/project-pipeline.svg" alt="Project Pipeline" width="28" height="28"> **Project Pipeline** · `project-pipeline` · **Platform capability** · `P0` — cross-App SOP orchestration, execution receipts and recovery · [`packages/erp-xpert-runtime`](packages/erp-xpert-runtime/)

#### Finance · 财务

**Target phase:** `P1` · **Primary color:** `#0F766E`

- <img src="docs/agentic-erp/assets/icons/general-ledger.svg" alt="General Ledger" width="28" height="28"> **General Ledger** · `general-ledger` · **Existing** · `P1` — journal entries, close, review and controlled posting · [`finance/general-ledger`](finance/general-ledger/)
- <img src="docs/agentic-erp/assets/icons/margin-improvement.svg" alt="Margin Improvement" width="28" height="28"> **Margin Improvement** · `margin-improvement` · **Existing** · `P1` — margin variance, evidence-based causes and corrective action · [`finance/margin-improvement`](finance/margin-improvement/)
- <img src="docs/agentic-erp/assets/icons/accounts-receivable.svg" alt="Accounts Receivable" width="28" height="28"> **Accounts Receivable** · `accounts-receivable` · **Planned** · `P1` — invoices, receivables, collections and aging
- <img src="docs/agentic-erp/assets/icons/accounts-payable.svg" alt="Accounts Payable" width="28" height="28"> **Accounts Payable** · `accounts-payable` · **Planned** · `P1` — supplier invoices, payables, payment proposals and aging
- <img src="docs/agentic-erp/assets/icons/cash-banking.svg" alt="Cash & Banking" width="28" height="28"> **Cash & Banking** · `cash-banking` · **Planned** · `P1` — bank accounts, statements, matching and cash position
- <img src="docs/agentic-erp/assets/icons/expenses-assets.svg" alt="Expenses & Assets" width="28" height="28"> **Expenses & Assets** · `expenses-assets` · **Planned** · `P2` — employee expenses, fixed assets and depreciation
- <img src="docs/agentic-erp/assets/icons/budget-management.svg" alt="Budget & Management Accounting" width="28" height="28"> **Budget & Management Accounting** · `budget-management` · **Planned** · `P2` — budgets, cost centers, allocations and management reporting

#### Sales & customer · 销售与客户

**Target phase:** `P1` · **Primary color:** `#2563EB`

- <img src="docs/agentic-erp/assets/icons/crm.svg" alt="CRM" width="28" height="28"> **CRM** · `crm` · **Existing** · `P1` — parties, opportunities, contacts and customer workbench · [`sales/crm`](sales/crm/)
- <img src="docs/agentic-erp/assets/icons/sales-quotes-orders.svg" alt="Sales Quotes & Orders" width="28" height="28"> **Sales Quotes & Orders** · `sales-quotes-orders` · **Planned** · `P1` — quote, order, commitment and fulfilment handoff
- <img src="docs/agentic-erp/assets/icons/contracts-billing.svg" alt="Contracts & Billing" width="28" height="28"> **Contracts & Billing** · `contracts-billing` · **Planned** · `P1` — contract terms, milestones, invoices and collections
- <img src="docs/agentic-erp/assets/icons/customer-success.svg" alt="Customer Success" width="28" height="28"> **Customer Success** · `customer-success` · **Planned** · `P3` — onboarding, renewals, risks and customer commitments
- <img src="docs/agentic-erp/assets/icons/sales-reconciliation.svg" alt="Sales Reconciliation" width="28" height="28"> **Sales Reconciliation** · `sales-reconciliation` · **Existing** · `P1` — invoice, tax and external sales-system reconciliation · [`finance/sales-reconciliation`](finance/sales-reconciliation/)
- <img src="docs/agentic-erp/assets/icons/sales-ontology.svg" alt="Sales Ontology Decision App" width="28" height="28"> **Sales Ontology Decision App** · `sales-ontology` · **Existing** · `P1` — sales ontology, targets, risks and decision workbench · [`sales/sales-ontology`](sales/sales-ontology/)

#### Procurement & supply · 采购与供应链

**Target phase:** `P1` · **Primary color:** `#D97706`

**Module boundary:** Purchase & Procurement owns the purchase lifecycle from request and RFQ through supplier award and purchase order. Procurement Quote Comparison is an existing sourcing capability within this App. Receiving, Accounts Payable, and General Ledger remain owned by their respective Apps.

- <img src="docs/agentic-erp/assets/icons/purchase-orders.svg" alt="Purchase & Procurement" width="28" height="28"> **Purchase & Procurement** · `purchase-orders` · **Planned** · `P1` — the primary purchase app for purchase requests, RFQs, supplier awards, purchase orders, receipt and invoice handoff
- <img src="docs/agentic-erp/assets/icons/procurement-quote-comparison.svg" alt="Procurement Quote Comparison" width="28" height="28"> **Procurement Quote Comparison** · `procurement-quote-comparison` · **Existing capability** · `P1` — the sourcing and quote-comparison capability inside Purchase & Procurement, covering requirements, supplier quotes, comparison and controlled award recommendation · [`manufacturing/procurement-quote-comparison`](manufacturing/procurement-quote-comparison/)
- <img src="docs/agentic-erp/assets/icons/supplier-management.svg" alt="Supplier Management" width="28" height="28"> **Supplier Management** · `supplier-management` · **Planned** · `P1` — supplier qualification, performance, risk and terms
- <img src="docs/agentic-erp/assets/icons/product-catalog.svg" alt="Product Catalog" width="28" height="28"> **Product Catalog** · `product-catalog` · **Planned** · `P1` — product, variant, unit, price and sourcing data
- <img src="docs/agentic-erp/assets/icons/inventory-warehouse.svg" alt="Inventory & Warehouse" width="28" height="28"> **Inventory & Warehouse** · `inventory-warehouse` · **Planned** · `P2` — stock ledger, locations, reservations, counts and transfers
- <img src="docs/agentic-erp/assets/icons/logistics-fulfillment.svg" alt="Logistics & Fulfillment" width="28" height="28"> **Logistics & Fulfillment** · `logistics-fulfillment` · **Planned** · `P2` — pick, pack, ship, returns and delivery exceptions

#### Manufacturing & quality · 制造与质量

**Target phase:** `P2` · **Primary color:** `#7C3AED`

**Module boundary:** MRP & Shop Floor owns demand planning, MRP netting,
production orders, finite-capacity APS scheduling, and shop-floor execution
facts. APS is a core submodule and Planner Workbench inside this App. It is not a
standalone App. Product, BOM, inventory, purchasing, quality, maintenance,
factory operations, finance, and MES connector facts remain owned by their
respective Apps.

- <img src="docs/agentic-erp/assets/icons/bom-document-intake.svg" alt="BOM Document Intake" width="28" height="28"> **BOM Document Intake** · `bom-document-intake` · **Existing** · `P2` — extract and review BOM changes from source documents · [`manufacturing/bom`](manufacturing/bom/)
- <img src="docs/agentic-erp/assets/icons/bom-lifecycle.svg" alt="BOM Lifecycle" width="28" height="28"> **BOM Lifecycle** · `bom-lifecycle` · **Existing** · `P2` — engineering revision, approval, release and downstream impact · [`manufacturing/bom-lifecycle`](manufacturing/bom-lifecycle/)
- <img src="docs/agentic-erp/assets/icons/mrp-shop-floor.svg" alt="MRP & Shop Floor" width="28" height="28"> **MRP & Shop Floor** · `mrp-shop-floor` · **Planned** · `P2` — MRP demand and material planning, production orders, finite-capacity APS scheduling, and Shop Floor execution · [design review](docs/agentic-erp/app-design/mrp-shop-floor.md)
- <img src="docs/agentic-erp/assets/icons/quality-management.svg" alt="Quality Management" width="28" height="28"> **Quality Management** · `quality-management` · **Planned** · `P2` — inspection plans, nonconformance, CAPA and release
- <img src="docs/agentic-erp/assets/icons/smart-maintenance.svg" alt="Smart Maintenance" width="28" height="28"> **Smart Maintenance** · `smart-maintenance` · **Existing** · `P2` — maintenance intake, work orders and similar-case evidence · [`manufacturing/smart-maintenance`](manufacturing/smart-maintenance/)
- <img src="docs/agentic-erp/assets/icons/serial-batch-traceability.svg" alt="Serial & Batch Traceability" width="28" height="28"> **Serial & Batch Traceability** · `serial-batch-traceability` · **Planned** · `P2` — serial, batch, material identity and recall traceability · [`manufacturing/ev-motor-lifecycle`](manufacturing/ev-motor-lifecycle/), [`manufacturing/material-identity-governance`](manufacturing/material-identity-governance/)
- <img src="docs/agentic-erp/assets/icons/ev-motor-lifecycle.svg" alt="EV Motor Lifecycle" width="28" height="28"> **EV Motor Lifecycle** · `ev-motor-lifecycle` · **Existing** · `P2` — traction-motor order, engineering, delivery and field-quality lifecycle · [`manufacturing/ev-motor-lifecycle`](manufacturing/ev-motor-lifecycle/)
- <img src="docs/agentic-erp/assets/icons/material-identity-governance.svg" alt="Material Identity Governance" width="28" height="28"> **Material Identity Governance** · `material-identity-governance` · **Existing** · `P2` — material identity, duplicate codes and governed publication · [`manufacturing/material-identity-governance`](manufacturing/material-identity-governance/)
- <img src="docs/agentic-erp/assets/icons/valve-business-workbench.svg" alt="Valve Business Workbench" width="28" height="28"> **Valve Business Workbench** · `valve-business-workbench` · **Existing** · `P2` — valve engineering objects, governed actions and ontology workbench · [`manufacturing/valve-business-workbench`](manufacturing/valve-business-workbench/)
- <img src="docs/agentic-erp/assets/icons/factory-operations.svg" alt="Factory Operations" width="28" height="28"> **Factory Operations** · `factory-operations` · **Existing** · `P2` — incident investigation, recovery plan and production evidence · [`manufacturing/factory-operations`](manufacturing/factory-operations/)
- <img src="docs/agentic-erp/assets/icons/order-evidence.svg" alt="Order Evidence" width="28" height="28"> **Order Evidence** · `order-evidence` · **Existing** · `P2` — cross-function order documents, approvals and delivery readiness · [`manufacturing/order-evidence`](manufacturing/order-evidence/)

#### Projects & services · 项目与服务

**Target phase:** `P3` · **Primary color:** `#0891B2`

- <img src="docs/agentic-erp/assets/icons/customer-projects.svg" alt="Customer Projects" width="28" height="28"> **Customer Projects** · `customer-projects` · **Planned** · `P3` — delivery commitments, milestones, risks and customer sign-off
- <img src="docs/agentic-erp/assets/icons/timesheets.svg" alt="Timesheets" width="28" height="28"> **Timesheets** · `timesheets` · **Planned** · `P3` — time capture, project cost and approval
- <img src="docs/agentic-erp/assets/icons/field-service.svg" alt="Field Service" width="28" height="28"> **Field Service** · `field-service` · **Planned** · `P3` — dispatch, onsite work, materials and acceptance
- <img src="docs/agentic-erp/assets/icons/helpdesk.svg" alt="Helpdesk" width="28" height="28"> **Helpdesk** · `helpdesk` · **Planned** · `P3` — tickets, SLAs, escalation and resolution evidence
- <img src="docs/agentic-erp/assets/icons/knowledge.svg" alt="Knowledge" width="28" height="28"> **Knowledge** · `knowledge` · **Planned** · `P3` — controlled operating knowledge, procedures and lessons learned
- <img src="docs/agentic-erp/assets/icons/appointments.svg" alt="Appointments" width="28" height="28"> **Appointments** · `appointments` · **Planned** · `P3` — bookings, capacity and service handoff

#### People & workplace · 组织与员工

**Target phase:** `P3` · **Primary color:** `#DB2777`

- <img src="docs/agentic-erp/assets/icons/employees-organization.svg" alt="Employees & Organization" width="28" height="28"> **Employees & Organization** · `employees-organization` · **Planned** · `P3` — people, departments, positions, access and lifecycle
- <img src="docs/agentic-erp/assets/icons/recruitment.svg" alt="Recruitment" width="28" height="28"> **Recruitment** · `recruitment` · **Planned** · `P3` — requisitions, candidates, interviews and offers
- <img src="docs/agentic-erp/assets/icons/attendance-time-off.svg" alt="Attendance & Time Off" width="28" height="28"> **Attendance & Time Off** · `attendance-time-off` · **Planned** · `P3` — attendance, leave, approvals and time boundaries
- <img src="docs/agentic-erp/assets/icons/payroll.svg" alt="Payroll" width="28" height="28"> **Payroll** · `payroll` · **Planned** · `P3` — payroll preparation, review, posting preview and confirmation
- <img src="docs/agentic-erp/assets/icons/performance-learning.svg" alt="Performance & Learning" width="28" height="28"> **Performance & Learning** · `performance-learning` · **Planned** · `P4` — goals, reviews, skills and learning plans

#### Commerce & marketing · 商业与营销

**Target phase:** `P4` · **Primary color:** `#EA580C`

- <img src="docs/agentic-erp/assets/icons/ecommerce.svg" alt="eCommerce" width="28" height="28"> **eCommerce** · `ecommerce` · **Planned** · `P4` — catalog, orders, payment and fulfilment handoffs
- <img src="docs/agentic-erp/assets/icons/point-of-sale.svg" alt="Point of Sale" width="28" height="28"> **Point of Sale** · `point-of-sale` · **Planned** · `P4` — counter sales, sessions, payments and inventory impact
- <img src="docs/agentic-erp/assets/icons/marketing-automation.svg" alt="Marketing Automation" width="28" height="28"> **Marketing Automation** · `marketing-automation` · **Planned** · `P4` — segments, campaigns, consent and measurable outcomes
- <img src="docs/agentic-erp/assets/icons/events-surveys.svg" alt="Events & Surveys" width="28" height="28"> **Events & Surveys** · `events-surveys` · **Planned** · `P4` — events, registration, feedback and follow-up

#### Analytics & ecosystem · 分析与生态

**Target phase:** `P4` · **Primary color:** `#475569`

- <img src="docs/agentic-erp/assets/icons/dashboards-bi.svg" alt="Dashboards & BI" width="28" height="28"> **Dashboards & BI** · `dashboards-bi` · **Planned** · `P4` — role-based metrics, drill-down and evidence links
- <img src="docs/agentic-erp/assets/icons/tax-e-invoicing.svg" alt="Tax & E-invoicing" width="28" height="28"> **Tax & E-invoicing** · `tax-e-invoicing` · **Planned** · `P4` — tax rules, e-invoice exchange and reconciliation
- <img src="docs/agentic-erp/assets/icons/bank-payment-connectors.svg" alt="Bank & Payment Connectors" width="28" height="28"> **Bank & Payment Connectors** · `bank-payment-connectors` · **Planned** · `P4` — scoped connectors, mapping, retries and idempotency
- <img src="docs/agentic-erp/assets/icons/mes-iot-connectors.svg" alt="MES & IoT Connectors" width="28" height="28"> **MES & IoT Connectors** · `mes-iot-connectors` · **Planned** · `P4` — machine signals, production events and health checks
- <img src="docs/agentic-erp/assets/icons/import-migration.svg" alt="Import & Migration" width="28" height="28"> **Import & Migration** · `import-migration` · **Planned** · `P4` — CSV/API import, mapping, dry runs, upgrades and rollback evidence

### Icon system and catalogue files

Every App has an original SVG logo in [`docs/agentic-erp/assets/icons/`](docs/agentic-erp/assets/icons/). The series shares a rounded-square frame, domain primary color, line weight, corner treatment, and accessible SVG metadata. Each App has its own semantic glyph, such as a ledger, shield, truck, calendar, factory, or connector, so the icon remains recognizable without relying on an initials label. The gallery and panorama inline the icon bodies, so their rendering does not depend on external SVG requests.

- [Icon gallery](docs/agentic-erp/assets/app-icons-overview.svg)
- [Icon index](docs/agentic-erp/assets/README.md)
- [Machine-readable app catalogue](docs/agentic-erp/assets/app-catalog.json)
- [ERP app panorama SVG](docs/agentic-erp/assets/erp-apps-panorama.svg)

The catalogue is a planning artifact. Each App still needs its own appConfig, role set, Assistants, SOP pipelines, Workbench View, project types, contract tests, and runtime/UI acceptance before it is considered delivered.

## Open-source Agentic ERP plan

> This is a community-facing planning draft. We want to build a self-hostable, auditable ERP for mid-sized companies on XpertAI Apps and Plugins. Each module should be useful on its own and connect through shared master data, business documents, events, evidence, and financial posting.

Use the [Agentic ERP Community Project](https://github.com/orgs/xpertai-enterprise/projects/1) to find the current P0 and P1 work, filter tasks by Priority, App, or acceptance level, and follow the issues that are ready for contribution.

### Research summary

[ERPLite](https://www.erplite.cn/) and its [Gitee source repository](https://gitee.com/known/ERPLite) show a useful lightweight ERP baseline for growing companies. Its shared master data, document state machines, approvals, audit trail, “approve then post” workflow, and SQLite-first deployment connect sales, purchasing, inventory, manufacturing, HR, finance, and business requests. The site describes nine modules, while the source README also exposes business requests and cross-cutting settings.

| Capability | ERPLite reference | Direction for Xpert Agentic ERP |
| --- | --- | --- |
| Shared foundation | Items, customers, suppliers, warehouses, locations, numbering, approvals, permissions, audit, CSV import, Excel export, printing, SQLite / PostgreSQL | Stable cross-plugin IDs for parties, items, units, organizations, locations, currencies, taxes, projects, documents, evidence, and events |
| Commercial flow | Sales order → shipment → return → receivable; purchase order → receipt → return → accrued payable | Quote-to-cash and procure-to-pay with CRM, inventory, AR / AP, bank, and general-ledger links |
| Operations | Stock ledger, movements, opening balance, count, transfer, moving weighted-average cost, BOM, shortages, work orders, issue / return, reporting, completion, payroll posting | Inventory reservations, batch / serial traceability, engineering change, MRP, production, quality, maintenance, and cost collection |
| Finance and controls | Vouchers, receipts / payments, bank-slip matching, aging, assets, depreciation, close, trial balance, balance sheet, income statement, red-letter reversal | Extend the existing [General Ledger](finance/general-ledger/) with AR / AP, banking, assets, budget, cash flow, multi-entity boundaries, and governed posting |
| Agent experience | One workbench, approvals, role permissions, and auditable business records | Query facts, prepare drafts, and execute only within explicit authorization, with evidence and human confirmation for irreversible actions |

We compared [ERPNext](https://docs.frappe.io/erpnext) and [its GPLv3 repository](https://github.com/frappe/erpnext), [Dolibarr](https://www.dolibarr.org/?lang=en&v=2) and [its GPL-3+ repository](https://github.com/Dolibarr/dolibarr), [Tryton](https://www.tryton.org/) and [its documentation](https://docs.tryton.org/latest/), [Odoo’s app catalogue](https://www.odoo.com/page/all-apps) and its [open-core explanation](https://www.odoo.com/documents/content/1BYI1cxgRgm1ELmEf7MiQwo2dcf7), and [Axelor ERP](https://axelor.com/erp/). ERPNext is the broadest all-in-one reference. Dolibarr demonstrates lightweight, switch-on modules. Tryton demonstrates strict accounting and composable domain modules. Odoo is valuable for product experience, with some capabilities in Enterprise. Axelor is useful for configurable BPM, portals, connectors, and Agentic ERP direction. We will learn from these products without copying their code, schemas, or brand assets.

### Product boundary

Agentic ERP has four layers.

1. **Business facts** contain master data, documents, state machines, stock movements, journal entries, project progress, and evidence.
2. **Controls** contain approvals, segregation of duties, permissions, idempotency, reversal, audit, version checks, and human confirmation points.
3. **Agent capabilities** expose typed query, analysis, draft, and execute tools within the caller’s authorization, leaving inputs, evidence, and results on business records.
4. **Workbench and integrations** provide cross-module queues, metrics, exceptions, files, and connectors for banks, tax, e-commerce, MES, and other systems.

Each App / Plugin slice should ship its domain rules, state machine, Remote View, Assistant template, tool schemas, permission policy, event contract, fictional fixtures, deterministic verification, tests, docs, license, and third-party notices. Posting, payment, payroll, inventory adjustment, close, reversal, deletion, and permission changes require human confirmation and a complete audit trail.

### Module map and delivery order

| Stage | Apps / Plugins | Existing starting points |
| --- | --- | --- |
| P0 foundation | `erp-core` and `erp-workbench` for master data, documents, approvals, policy, audit, evidence, events, and navigation | `packages/shadcn-ui` and the existing plugin Remote View / Assistant patterns |
| P1 commercial and finance loop | CRM, quoting / sales, Purchase & Procurement, inventory, AR / AP, banking, and general ledger | `sales/crm`, `finance/general-ledger`, and procurement quote comparison |
| P2 manufacturing and delivery | BOM / engineering change, MRP, finite-capacity APS scheduling, production, Shop Floor, quality, maintenance, and batch / serial traceability | BOM, BOM lifecycle, material identity governance, smart maintenance, EV motor lifecycle, factory operations, and the MRP & Shop Floor design review |
| P3 people, projects, and service | HR, attendance, payroll sandbox, projects, timesheets, service tickets, knowledge, and customer follow-up | ERPLite’s HR map and the Finance collaboration / permission work |
| P4 ecosystem and scale | Budgeting, cash flow, BI, bank / tax / e-commerce / MES connectors, POS, imports / exports, migrations, upgrades, localization, and multi-entity support | Sales reconciliation, margin improvement, and existing industry apps |

The first end-to-end acceptance chain should be **party / item master data → quote → sales order → purchasing or production → receipt → shipment → receivable / collection → general ledger → management view**. The second should be **purchase request → inquiry / comparison → purchase order → receipt → payable / payment → general ledger**. Every result must link back to source documents, approvals, Agent evidence, and audit records.

### Phased roadmap

| Phase | Outcome | Work required | Acceptance |
| --- | --- | --- | --- |
| [P0 contracts](docs/agentic-erp/p0/) | Multiple contributors can work in parallel | Inventory current plugins, define IDs / events / permissions / errors, choose `erp-core` ownership, write RFCs and ADRs, define fixtures and licensing rules | A cross-plugin master-data, document, and evidence example passes build, typecheck, and contract tests |
| P1 order and cash | Existing ledger receives real operating documents | Deliver master data, sales, Purchase & Procurement, inventory, AR / AP, banking, posting, reversal, idempotency, audit, and workbench links | A fictional sale and purchase complete their flows and cross-link inventory, ledger, and evidence cards |
| P2 production | An order can be planned, scheduled, built, checked, and delivered | Deliver BOM, change impact, MRP shortage planning, production orders, finite-capacity APS scheduling, Shop Floor dispatch and reporting, issue / return, completion, quality, batch / serial, maintenance, and costing | A drawing revision identifies affected stock, work orders, open purchases, and schedule constraints. Quantities, cost, quality, schedule decisions, and shipment remain traceable |
| P3 people and projects | Service and project companies can adopt the suite | Deliver organization, employees, attendance, payroll sandbox, projects, timesheets, service, and sensitive-data controls | Authorized users can trace project cost, effort, service commitments, and collections. Payroll and payment still require human confirmation |
| P4 ecosystem | The community can install, upgrade, and connect the suite | Deliver budget / cash flow, BI, connectors, imports / exports, migrations, backups, observability, localization, and multi-entity support | At least one connector has mapping, retry, idempotency, health checks, offline verification, and an upgrade rehearsal |

### Community work packages

| Contributor profile | Good first slice |
| --- | --- |
| Finance and controls | AR / AP, banking, assets, budgeting, close, posting rules, segregation of duties, and fictional acceptance cases |
| Procurement and supply chain | Purchase & Procurement, inquiry, comparison, receiving, inventory, batches, and supplier performance |
| Manufacturing and quality | BOM, engineering change, MRP, finite-capacity APS scheduling, work orders, Shop Floor execution, quality, traceability, and maintenance |
| HR, projects, and service | Organization, employees, attendance, payroll sandbox, projects, timesheets, and service workflows |
| Domain engineering | Models, services, events, migrations, idempotency, permissions, and audit for a bounded Plugin slice |
| Agent design | Assistant templates, typed tools, evidence references, risk warnings, delegation, and recovery scripts |
| UI and Remote View | Workbenches, lists, details, status actions, evidence cards, responsive states, and accessibility |
| QA and release | Fixtures, domain / contract / UI tests, build, dist verification, migration, upgrade, and release reports |
| Connectors and localization | Bank, tax, e-commerce, MES, import / export, Chinese / English, and regional rules |
| Documentation and community | Product guides, design RFCs, example ledgers, contribution templates, issue triage, and demos |

To claim work, start with the [community task catalog](docs/community/tasks.md), choose a bounded Issue, and comment `/claim` with your profile, plan, effort, and review evidence. Read [CONTRIBUTING.md](CONTRIBUTING.md) before changing a shared contract. A PR should include scope and exclusions, rules and states, permissions and confirmation points, fictional data, run steps, tests and exit codes, a human-readable change map, the generated PR review pack, UI or Remote View evidence, the current schema decision, license, and third-party notices.

### Definition of done

- Documents have explicit states, source and target links, versions, idempotency keys, and reversible operations.
- Agent tools have strict schemas, authorization boundaries, evidence, and recovery paths.
- Human confirmation and audit cover posting, payment, payroll, inventory adjustment, close, reversal, and permission changes.
- UI, Assistant, events, and APIs use the same business IDs and can return to the source document.
- Fictional fixtures, domain tests, contract tests, necessary UI / runtime checks, and explicit exit codes are included.
- A clean environment can build, package, install, and synchronize the current schema for the slice with documentation that matches the shipped version.
- Secrets, real customer data, sensitive personal information, and unlicensed third-party material stay out of the repository.

## Community ideas

These **36 ideas are open for contributions** and have no scheduled release dates. Each includes a small test you can run with fictional data. Pick an idea, adapt an existing app to your industry, or [propose a new solution](#contribute-a-solution).

[Business operations](#business-operations) · [Manufacturing and supply chains](#manufacturing-and-supply-chains) · [Engineering and energy](#engineering-and-energy) · [Retail and consumer services](#retail-and-consumer-services) · [Professional services](#professional-services) · [Public services and research](#public-services-and-research)

#### Business operations

| Team | App idea | First acceptance test |
| --- | --- | --- |
| Management | Weekly business review | Open a product with falling margins in the weekly report, trace the change to orders, and check next week whether corrective actions worked. |
| Strategy and product | Competitive intelligence | Compare two sets of competitor materials, identify price and plan changes, and link each finding to its source. |
| Legal and commercial | Contract revision review | Compare three rounds of edits, find payment terms the other party changed back, and list whose approval is still needed. |
| Brand and marketing | Content performance | Follow one idea across channels, compare the first two days of results after publication, and flag missing data. |
| Human resources | Onboarding and internal transfers | Simulate a transfer between departments. List equipment, records, and access rights to hand over, then update the checklist after both sides confirm. |
| Customer support | Complaint resolution | Combine reports of the same issue from one customer across three channels, preserve the original wording, and record the outcome after a follow-up call. |

#### Manufacturing and supply chains

| Industry | App idea | First acceptance test |
| --- | --- | --- |
| Automotive parts | Engineering change impact | After a drawing revision, list affected production orders, stock, and open purchase orders. Ask each owner to confirm the impact. |
| Electronics | Shortages and substitute parts | A critical chip is delayed. Identify affected delivery dates and list the tests and approvals still needed for a substitute. |
| Apparel and textiles | Sample approval and production | Match feedback on a sample garment against the production specifications. Flag missed changes to measurements and trims. |
| Food processing | Batch traceability and recall drills | Trace a raw material lot to finished batches, stores supplied, and stock on hand. Flag quantities that do not reconcile. |
| Warehousing and logistics | Delivery exceptions and claims | Reconcile three partial deliveries against waybills, signed receipts, and damage photos. List missing items and assemble the claim documents. |
| Export trade | Shipping document checks | Find a quantity mismatch across a contract, invoice, and packing list for one shipment. Point to the original line. |

#### Engineering and energy

| Industry | App idea | First acceptance test |
| --- | --- | --- |
| Construction | Change orders and final accounts | Match design changes to signed site records and billing items. Identify missing approvals and work counted twice. |
| Engineering design | Drawing review and distribution | After a drawing update, identify crews still using the old version and track acknowledgments and replies to open questions. |
| Commercial real estate | Lease and rent reconciliation | Check rent-free periods, rent increases, and the current bill against a lease and its amendments. Cite the source of each discrepancy. |
| Property management | Inspection and repair sign-off | When a leak is reported twice at the same location, retrieve the first repair record and track the repeat repair and site inspection. |
| Solar power | Generation variance investigation | Compare output from adjacent arrays over the same period against weather and downtime records. List equipment for on-site inspection. |
| Water and environmental services | Monitoring exceptions | Match unusual readings to calibration, shutdown, and retest records. Separate explained readings from those requiring investigation. |

#### Retail and consumer services

| Industry | App idea | First acceptance test |
| --- | --- | --- |
| Retail chains | Replenishment and transfers | One store is out of an item that another has in excess. Recommend a transfer using sales, incoming stock, and transit time. |
| E-commerce | Order profitability and payouts | For an order refunded the following month, reconcile commissions, shipping, shared discounts, and the actual payout. Explain the change in profit. |
| Restaurant chains | Menu costs and waste | Compare recipes, portions sold, and ingredients issued to identify stores and ingredients with unusual usage this week. |
| Hotels and guesthouses | Booking channel reconciliation | Compare reservations, date changes, cancellations, and platform payouts. Find underpayments and duplicate charges. |
| Travel and events | Group travel coordination | Change the headcount before departure, list transport, rooms, and meals to rebook, and track supplier confirmations. |
| Agricultural cooperatives | Grower settlements | Combine weigh tickets from several batches, draft settlements by grower, grade, and agreed price, and flag duplicate tickets. |

#### Professional services

| Industry | App idea | First acceptance test |
| --- | --- | --- |
| Software and consulting | Customer pilots | Turn presales commitments into demonstrations. Show which passed, which await customer confirmation, and which still lack evidence. |
| Advertising and design | Creative review and delivery | Link three rounds of client comments to the relevant drafts. Catch unresolved feedback and outdated files before delivery. |
| Legal services | Case files and timelines | Put a fictional case in chronological order, link each event to supporting documents, and preserve conflicting statements for counsel to review. |
| Insurance | Claims documentation | Check a fictional claim against a document checklist. Flag missing pages and duplicate submissions, then draft a request for missing items for staff review. |
| Audit | Evidence and working papers | Trace a sampled transaction to its contract, invoice, and payment record. List missing evidence and unanswered review comments. |
| Equipment rental | Handover and returns | Reconcile dispatch, extension, and return records. Check billable days, missing accessories, and damage awaiting confirmation by both parties. |

#### Public services and research

| Industry | App idea | First acceptance test |
| --- | --- | --- |
| Healthcare facilities | Medical equipment maintenance | Look up maintenance schedules, repair records, and sign-offs by equipment ID. Flag upcoming service dates and missing acceptance records. |
| Elder care | Shift handover and follow-up | Build a handover checklist from fictional service notes, with unfinished tasks, the next person responsible, and scheduled follow-ups. |
| Schools and training providers | Class scheduling | Move a class, identify instructor and room conflicts, and suggest alternative times with a list of people who need to confirm. |
| Research institutes | Experiment reproducibility | Trace a figure to its data version, experimental conditions, and procedures. Identify what is still missing to repeat the experiment. |
| Nonprofits | Grant reporting | Match budgets and expenses to project deliverables. Draft a report that lets funders trace each item to its supporting documents. |
| Government services | Application completeness checks | Check a fictional application against a specified edition of a public guide. List missing items and cite the relevant instructions for staff review. |

## Contribute a solution

**Share what you know about the work.** A redacted form, an easily missed business rule, or a test case with a clear expected result can give someone enough to start building.

| What you can share | Where to start |
| --- | --- |
| A business problem | [Describe a need](https://github.com/xpertai-enterprise/industry-solutions/issues/new?title=%5BIndustry%20request%5D%20Industry%20and%20problem&body=%23%23%23%20Industry%20and%20team%0A%0A%0A%23%23%23%20Current%20workflow%20and%20where%20it%20breaks%20down%0A%0A%0A%23%23%23%20What%20you%20want%20XpertAI%20to%20do%0A%0A%0A%23%23%23%20A%20fictional%20example%20and%20how%20you%20would%20know%20it%20worked%0A%0A%0APlease%20use%20fictional%20or%20fully%20anonymized%20material%20that%20you%20have%20permission%20to%20publish.). Tell us who encounters it, when it happens, and what a good outcome looks like. |
| A workflow, sample, or test case | [Propose a solution](https://github.com/xpertai-enterprise/industry-solutions/issues/new?title=%5BCommunity%20proposal%5D%20App%20and%20use%20case&body=%23%23%23%20Industry%20and%20related%20app%0A%0A%0A%23%23%23%20Roles%20and%20responsibilities%0A%0A%0A%23%23%23%20Fictional%20example%20and%20inputs%0A%0A%0A%23%23%23%20Workflow%20and%20human%20approval%20steps%0A%0A%0A%23%23%23%20Expected%20results%20and%20how%20to%20verify%20them%0A%0A%0A%23%23%23%20Where%20you%20would%20like%20help%0A%0A%0APlease%20use%20fictional%20or%20fully%20anonymized%20material%20that%20you%20have%20permission%20to%20publish.). Describe the roles, inputs, and expected results. Link an existing app or an idea from the list above. |
| A working app or improvement | [Open a pull request](https://github.com/xpertai-enterprise/industry-solutions/compare). Include trial instructions, fictional examples, test results, and any steps that still require human confirmation. |

**You can also ask XpertAI [Coding Project](https://github.com/xpert-ai/loop-factory) to turn your experience into a working example.**

```text
Using https://github.com/xpertai-enterprise/industry-solutions as a reference,
build a Menu Costs and Waste app for our restaurant chain, test it locally with
a week of fictional sales, recipes, and ingredient quantities from two locations,
show how a store manager reviews unusual usage, and prepare an example and
instructions that other teams can try.
```

Only share material you have permission to publish. Use fictional or thoroughly anonymized data. **Star** this repository to find it again or **Watch** it for updates.
