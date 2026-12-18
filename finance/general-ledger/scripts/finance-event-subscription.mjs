/**
 * Local author setup for one private Finance book. Configuration and receipts belong outside git.
 * Never accept a remote API URL or copy identity from an Assistant/tool result.
 */
import { readFileSync, statSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
// Run from the corresponding platform checkout, or point XPERT_ROOT at it.
const { requireAuthentication, createRequestHeaders } = await import(
  pathToFileURL(resolve(process.env.XPERT_ROOT || process.cwd(), 'tools/scripts/local-plugin-cli.mjs')).href
)
import { z } from 'zod'

const uuid = z.string().uuid()
const policy = z
  .object({
    types: z
      .array(z.enum(['finance.voucher.posted', 'finance.receivable.changed']))
      .min(1)
      .max(2),
    mode: z.enum(['inbox', 'digest', 'immediate', 'group']).default('inbox'),
    quietStart: z.number().int().min(0).max(23).optional(),
    quietEnd: z.number().int().min(0).max(23).optional(),
    dailyLimit: z.number().int().positive().max(24).optional(),
    windowMinutes: z.number().int().positive().max(1440).optional()
  })
  .strict()
const target = z
  .object({
    apiUrl: z.string().regex(/^http:\/\/(localhost|127\.0\.0\.1):[0-9]{2,5}$/),
    orgId: uuid,
    assistant: uuid,
    bookId: uuid,
    conversationId: uuid.optional(),
    projectId: uuid.optional(),
    group: z
      .object({
        groupId: uuid,
        recipients: z
          .array(uuid)
          .min(1)
          .max(16)
          .refine((ids) => new Set(ids).size === ids.length),
        audience: z.string().regex(/^[a-f0-9]{64}$/),
        objective: z.string().trim().min(1).max(400),
        shareWithGroup: z.literal(true)
      })
      .strict()
      .optional(),
    policy
  })
  .strict()
const installed = z
  .object({
    target,
    ref: uuid,
    revision: z.number().int().nonnegative(),
    bindingId: uuid.optional()
  })
  .strict()

function privateJson(file) {
  const stat = statSync(file)
  if (!stat.isFile() || stat.mode & 0o077 || (process.getuid && stat.uid !== process.getuid()))
    throw Error('private_file_required')
  return JSON.parse(readFileSync(file, 'utf8'))
}
async function main([operation, file, receipt]) {
  if (
    !file ||
    !['prepare', 'enable', 'pause', 'status'].includes(operation) ||
    (operation === 'prepare' && (!receipt || existsSync(receipt)))
  )
    throw Error('usage')
  const draft = operation === 'prepare'
  const record = draft ? null : installed.parse(privateJson(file))
  const input = record?.target ?? target.parse(privateJson(file))
  const { apiUrl, orgId, assistant, bookId, conversationId, projectId, policy } = input
  if ((policy.mode === 'group') !== Boolean(input.group) || (policy.mode === 'group' && conversationId))
    throw Error('invalid_group_scope')
  if (policy.mode !== 'inbox' && policy.mode !== 'group' && !conversationId) throw Error('conversation_required')
  const auth = await requireAuthentication({ apiUrl })
  const headers = createRequestHeaders({ scope: 'organization', orgId }, auth.token, auth.tenantId)
  const call = async (path, body, view = false) => {
    const response = await fetch(apiUrl + '/api/' + path, {
      headers: {
        ...headers,
        ...(view && conversationId ? { 'x-xpert-view-conversation-id': conversationId } : {}),
        ...(view && projectId ? { 'x-xpert-view-project-id': projectId } : {})
      },
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      method: body ? 'POST' : 'GET',
      body: body ? JSON.stringify(body) : undefined
    })
    if (!response.ok) throw Error('http_' + response.status)
    return response.json()
  }
  async function route(bindingId, revision) {
    if (!input.group) return
    const { groupId, ...consent } = input.group
    const state = await call('ai/groups/' + groupId + '/event-bindings/' + bindingId, {
      revision,
      ...consent
    })
    if (state.state !== 'enabled' || state.revision !== revision) throw Error('group_not_bound')
    console.log('Group audience and candidate roles verified.')
  }
  // Confirm the explicitly approved snapshot before enabling capture. The host
  // checks it again under the binding lock and rejects any change in between.
  if (input.group && (draft || operation === 'enable')) {
    const { groupId, audience, recipients } = input.group
    const team = await call('ai/groups/' + groupId + '/event-team')
    const owned = await call('ai/groups/event-teams/' + assistant)
    if (
      !owned.some((g) => g.id === groupId) ||
      team.audience !== audience ||
      !recipients.every((id) => team.members.some((m) => m.id === id && m.kind === 'assistant' && !m.lead))
    )
      throw Error('invalid_group_scope')
  }
  if (draft) {
    const answer = await call(
      'view-hosts/agent/' + assistant + '/views/finance__finance-workbench/actions/prepareSubscription',
      { input: { bookId, ...policy } },
      true
    )
    const data = installed.parse({ target: input, ref: answer.data?.sourceBindingRef, revision: 0 })
    writeFileSync(receipt, JSON.stringify(data), { mode: 0o600, flag: 'wx' })
    console.log('Prepared. Capture is disabled.')
    return
  }
  if (operation === 'status') {
    if (!record.bindingId) {
      console.log('Prepared. Capture is disabled.')
      return
    }
    const base = 'agent-event/bindings/' + record.bindingId
    const { state, capture, revision, conflicts, received, isolated, lastError, lastScanAt } = await call(base)
    const { items } = await call(base + '/receipts')
    console.log({
      state,
      capture,
      revision,
      conflicts,
      received,
      isolated,
      lastError,
      lastScanAt,
      receipts: items.map(({ type, state, attempt, decision }) => ({
        type,
        state,
        attempt,
        reason: decision?.reasonCode
      }))
    })
    return
  }
  if (record.bindingId) {
    const current = await call('agent-event/bindings/' + record.bindingId)
    if (current.revision !== record.revision) throw Error('binding_changed')
    if (
      (operation === 'enable' && current.state === 'enabled') ||
      (operation === 'pause' && current.state === 'paused')
    ) {
      if (operation === 'enable') await route(record.bindingId, current.revision)
      console.log(current.state)
      return
    }
  } else if (operation === 'pause') throw Error('not_enabled')
  const response = await call('agent-event/assistants/' + assistant + '/bindings', {
    plugin: '@xpert-ai/plugin-finance',
    adapter: 'finance',
    expectedRevision: record.revision,
    enabled: operation === 'enable',
    sourceBindingRef: record.ref,
    projectId
  })
  const data = installed.parse({ ...record, bindingId: response.bindingId, revision: response.revision })
  const temp = file + '.' + randomUUID()
  writeFileSync(temp, JSON.stringify(data), { mode: 0o600, flag: 'wx' })
  renameSync(temp, file)
  if (operation === 'enable') await route(data.bindingId, data.revision)
  console.log(response.state, 'revision', data.revision)
}
main(process.argv.slice(2)).catch((error) => {
  const code = String(error.message)
  console.error(
    /^(usage|private_file_required|invalid_group_scope|group_not_bound|conversation_required|binding_changed|not_enabled|http_\d{3})$/.test(
      code
    )
      ? code
      : 'Operation unconfirmed. Check the scope, private input and binding state before continuing.'
  )
  process.exitCode = 1
})
