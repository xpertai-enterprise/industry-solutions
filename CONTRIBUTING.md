# Contributing to XpertAI Business Apps

Thank you for helping build an open Agentic ERP for XpertAI. Contributions can
come from business experts, developers, designers, testers, implementation
consultants, documentation authors, and localization contributors.

The repository is built as a set of independent Apps. A contribution should
have a small business outcome, an explicit owner, a reproducible acceptance
check, and a review packet that lets a person understand the change quickly.

## Open the community board

Use the [Agentic ERP Community Project](https://github.com/orgs/xpertai-enterprise/projects/1) to browse the P0 and P1 backlog, filter tasks by Priority, App, or acceptance level, and find issues that are ready to claim.

## Start with a bounded task

1. Open [`docs/community/tasks.md`](docs/community/tasks.md).
2. Choose a task marked `Ready` or a task whose baseline is ready for hardening.
3. Read the linked P0 or P1 design before changing a shared contract.
4. Comment `/claim` on the GitHub Issue with your profile, plan, effort, and
   review evidence. Wait for assignment when the task touches a shared model.
5. Create a focused branch such as
   `feat/erp-purchase-purchase-request`.

Questions that do not yet have a bounded task belong in GitHub Discussions.
Business scenarios, acceptance cases, translations, and review feedback are
valuable contributions that do not require runtime code.

## Contribution boundaries

- The owning App owns its business facts, rules, persistence, roles, Assistants,
  SOPs, and Workbench behavior.
- `packages/erp-core` owns shared references, scope, revision, approval,
  evidence, event, and handoff contracts.
- `packages/erp-xpert-runtime` bridges those contracts to Xpert's Plugin SDK
  runtime. It does not become a second scheduler or business store.
- Project Pipeline owns scheduling, waiting, retry, cancellation, and execution
  history. Apps own business authorization and completion facts.
- Cross-App work uses explicit references and handoff contracts. Do not read
  another App's tables or internal entities directly.
- Read-only projections and previews come before controlled execution.
- This is a fresh system. New slices use the current Entity and schema. Do not
  add a legacy migration, historical backfill, compatibility adapter, or data
  conversion unless a new product decision explicitly changes this rule.

## Claim lifecycle

The normal lifecycle is `Ready → Claimed → In Progress → Review → Acceptance →
Done`. The detailed process is in
[`docs/community/claiming.md`](docs/community/claiming.md).

Maintainers aim to respond to a claim within two business days. A claim can be
released when there is no progress update for seven days, with a friendly note
so another contributor can continue it.

## Branches and commits

Keep one bounded task per branch and one logical change per pull request.
Prefer these branch prefixes:

- `feat/erp-<app>-<slice>`
- `fix/erp-<app>-<problem>`
- `docs/erp-<topic>`
- `test/erp-<app>-<fixture>`

Use a descriptive commit subject, for example
`feat(procurement): define purchase request contract`.

## Pull requests

Use the repository pull request template. Every PR must include:

- linked Issue and task ID
- a human-readable change map
- scope and explicit exclusions
- roles, SOP stages, permissions, and human confirmation points
- fictional or authorized redacted data only
- commands run with their actual exit codes
- contract, domain, runtime, and UI evidence appropriate to the task
- known limitations and follow-up tasks
- license and third-party notices when dependencies or assets change

### AI-assisted development and review evidence

AI Coding Agents are welcome. Human reviewers need a compact evidence trail,
not private prompts or hidden chain-of-thought. The PR description should say
which tools or agents were used, which behaviors a person verified, which areas
remain uncertain, and where the generated review evidence is stored.

The `PR review pack` workflow creates a machine-generated change inventory,
diff statistics, path risk map, and format-check result. It is uploaded as an
Actions artifact and, for same-repository branches, published to the pull
request's Artifacts tab. The pack helps a reviewer find the important files and
does not replace source review or domain approval.

For UI or runtime changes, add a separate artifact with before-and-after
screenshots, a short walkthrough, test output, or a Project Pipeline receipt.
GitHub supports Markdown and HTML pull request artifacts, including attached
screenshots and reports. See the official [pull request artifact
guide](https://docs.github.com/en/enterprise-cloud@latest/pull-requests/how-tos/review-pull-requests/adding-artifacts-to-a-pull-request).

For a manual artifact, install the GitHub CLI extension once and publish a
Markdown report with its attachments:

```sh
gh extension install github/gh-pr-artifact
gh pr-artifact publish "$PR_URL" \
  --name ui-walkthrough \
  --body-file .review/ui-walkthrough.md \
  --attach .review/before.png \
  --attach .review/after.png
```

The automatic `review-pack` artifact is a baseline. Use the
[`review packet template`](docs/community/review-packet-template.md) for a
domain behavior matrix, UI walkthrough, or runtime receipt when the change
needs deeper human inspection.

Do not include credentials, private prompts, hidden reasoning, customer data,
or unredacted logs in a PR or artifact.

## Definition of done

- The task's acceptance checklist is complete.
- Source, contract, domain, and UI tests match the changed boundary.
- The PR review pack or equivalent evidence identifies the changed behavior.
- A reviewer can reproduce the important result from the stated commands.
- Scope and authorization are tested for cross-App references.
- Workbench and Remote View changes include visible states and screenshots or
  an equivalent runtime walkthrough.
- The current schema and Entity definitions are documented for fresh installs.

## Review roles

Shared contract changes need a platform reviewer and a domain reviewer.
Business behavior needs an owning-App reviewer. Workbench changes need a UI or
runtime acceptance reviewer. A single person can fill multiple roles on a small
documentation or fixture change, but the PR should state which review was done.

## Licensing and community conduct

By contributing, you agree that your work is released under the repository's
license and that you have permission to submit code, documentation, examples,
and assets. Follow the project's community standards and keep feedback focused
on the work, evidence, and user outcome.
