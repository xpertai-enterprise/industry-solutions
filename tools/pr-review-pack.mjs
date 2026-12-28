import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'

const output = (args) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch (error) {
    return [error.stdout, error.stderr].filter(Boolean).join('\n').trim()
  }
}

const base = process.env.PR_BASE_SHA || process.env.GITHUB_BASE_SHA
const head = process.env.PR_HEAD_SHA || process.env.GITHUB_HEAD_SHA || process.env.GITHUB_SHA || 'HEAD'
const range = base ? `${base}...${head}` : 'HEAD^..HEAD'
const nameStatus = output(['diff', '--name-status', range])
const numstat = output(['diff', '--numstat', range])
const stat = output(['diff', '--stat', range])
const check = output(['diff', '--check', range])
const files = nameStatus
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean)
  .map((line) => line.split('\t').at(-1))

const groupFor = (file) => {
  if (file.startsWith('packages/erp-core/')) return 'ERP Core contracts'
  if (file.startsWith('packages/erp-xpert-runtime/')) return 'Xpert runtime bridge'
  if (file.startsWith('finance/')) return 'Finance App'
  if (file.startsWith('manufacturing/procurement-quote-comparison/')) return 'Purchase & Procurement'
  if (file.startsWith('.github/') || file === 'CONTRIBUTING.md') return 'Community workflow'
  if (file.startsWith('docs/')) return 'Documentation'
  if (file.endsWith('.json') || file.endsWith('.lock')) return 'Package metadata'
  return 'Other'
}

const groups = new Map()
for (const file of files) {
  const group = groupFor(file)
  const list = groups.get(group) ?? []
  list.push(file)
  groups.set(group, list)
}

const riskChecks = []
if (files.some((file) => file.startsWith('packages/erp-core/'))) {
  riskChecks.push('Review scope, revision, stable ID, error, and export changes in ERP Core.')
}
if (files.some((file) => file.includes('/entities/') || file.includes('/migrations/'))) {
  riskChecks.push('Review the current Entity/schema, scope indexes, and fresh-install behavior.')
}
if (files.some((file) => file.includes('/remote/') || file.includes('remote-components/'))) {
  riskChecks.push('Open the affected Workbench or Remote View and inspect loading, empty, error, and narrow states.')
}
if (files.some((file) => file.includes('pipeline') || file.includes('runtime'))) {
  riskChecks.push('Trace Project Pipeline identity, idempotency, receipt, evidence, and cancellation behavior.')
}
if (files.some((file) => file.startsWith('.github/'))) {
  riskChecks.push('Review workflow permissions and confirm that untrusted PR code is not executed with write credentials.')
}
if (!riskChecks.length) riskChecks.push('Review the changed behavior against the linked Issue acceptance criteria.')

const lines = [
  '# Pull request review pack',
  '',
  'This pack is generated from the PR diff to help a human reviewer find the important evidence. It does not replace source review, domain review, or runtime acceptance.',
  '',
  '## Identity',
  '',
  `- Repository: ${process.env.GITHUB_REPOSITORY ?? 'local'}`,
  `- Head commit: ${head}`,
  `- Compared range: \`${range}\``,
  `- Changed files: ${files.length}`,
  '',
  '## Review map',
  '',
  ...[...groups.entries()].flatMap(([group, groupFiles]) => [`### ${group}`, '', ...groupFiles.map((file) => `- \`${file}\``), '']),
  '## Diff inventory',
  '',
  '```text',
  stat || '(no diff stat available)',
  '```',
  '',
  '## Human review focus',
  '',
  ...riskChecks.map((item) => `- [ ] ${item}`),
  '',
  '## Automated evidence',
  '',
  `- ` + (check ? `diff --check reported output:\n\n\`\`\`text\n${check}\n\`\`\`` : 'diff --check passed'),
  '- The PR workflow summary and attached artifacts contain the available machine output.',
  '- Contributors must add task-specific commands, exit codes, screenshots, or Project Pipeline receipts in the PR description or a named artifact.',
  '',
  '## Changed line counts',
  '',
  '```text',
  numstat || '(no numstat available)',
  '```',
  '',
  '## Review reminder',
  '',
  '- Check the linked Issue and explicit exclusions.',
  '- Check App ownership and cross-App contract boundaries.',
  '- Check human confirmation, authorization, revision, evidence, and recovery behavior.',
  '- Check that current Entity/schema definitions are used for the fresh system.',
  ''
]

const destination = process.env.REVIEW_PACK_PATH || 'review-pack.md'
mkdirSync(destination.includes('/') ? destination.slice(0, destination.lastIndexOf('/')) : '.', { recursive: true })
writeFileSync(destination, lines.join('\n'))
console.log(`Wrote ${destination}`)
