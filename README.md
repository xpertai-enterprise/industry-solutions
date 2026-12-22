# XpertAI Business Apps

**English** · [简体中文](README.zh-CN.md)

**Tell XpertAI how your team works. In a Coding Project, a single prompt can ask your project assistant to install an app as it is or tailor it to your workflow.**

Which supplier left shipping out of a quote? Which journal entry is holding up the month-end close? Which parts went into a motor that came back for repair? Pick one of **14 apps** and try a scenario with fictional data.

[Explore the apps](#available-apps) · [Product roadmap](#product-roadmap) · [Community ideas](#community-ideas) · [Contribute a solution](#contribute-a-solution) · [Follow development](https://github.com/xpertai-enterprise/industry-solutions/commits/main/)

## Start with a prompt in Coding Project

Open an XpertAI **Coding Project** with software delivery enabled and send one of these prompts to the project assistant. Track progress and review independent test results in the same project. Once you approve the result, the app can be installed in an authorized XpertAI environment. To try it locally first, choose local acceptance testing.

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

XpertAI **Coding Project** already supports software development, independent acceptance testing, and delivery. We plan to connect sales, project management, and finance so teams can trace a customer commitment from the proposal and quote to the person responsible, the customer's sign-off, and the payment record.

### Next priorities

| Order | Planned app | First use case |
| --- | --- | --- |
| 1 | **Xpert Delivery · Customer projects** | What's blocking a customer pilot? Extract commitments from meeting notes, link them to Coding Project deliverables, and identify who needs to supply each missing item for customer sign-off. |
| 2 | **Xpert QA · Testing and acceptance** | Which results still hold after an assistant upgrade or an environment change? Save test data, expected answers, and run histories. Compare versions question by question and resume at the last failed step. |
| 3 | **Xpert Contract · Contract fulfillment and collections** | Is a final payment outstanding because sign-off is pending, an invoice is missing, or the payment schedule changed? Review the terms, acceptance records, invoices, and receipts together and assign the next follow-up. |

### Longer-term priorities

| Planned app | What we have today | What we plan to add |
| --- | --- | --- |
| **Xpert Quality · Quality management** | Order traceability, material data checks, and factory incident simulations | Trace incoming defects to a supplier's previous issues, track 8D corrective actions, and check later batches for recurrence. |
| **Xpert Accounting · Multi-client bookkeeping** | A single company's ledger and collaborative close exercises | Give supervisors a view of missing documents, review progress, and deadlines across clients while keeping access separate for each client. |
| **Xpert Procurement · Purchasing** | Requirements and supplier quote comparison | Follow the selected quote through ordering, receiving, and invoicing. Flag discrepancies in quantity, unit price, and delivery. |

### Community ideas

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

**You can also ask XpertAI Coding Project to turn your experience into a working example.**

```text
Using https://github.com/xpertai-enterprise/industry-solutions as a reference,
build a Menu Costs and Waste app for our restaurant chain, test it locally with
a week of fictional sales, recipes, and ingredient quantities from two locations,
show how a store manager reviews unusual usage, and prepare an example and
instructions that other teams can try.
```

Only share material you have permission to publish. Use fictional or thoroughly anonymized data. **Star** this repository to find it again or **Watch** it for updates.
