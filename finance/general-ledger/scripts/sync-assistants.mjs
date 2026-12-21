/** Update the installed organization app in place. Never select a team by assistant names. */
import { randomUUID } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual as equal } from 'node:util'
import { parse } from 'yaml'
import { localAppSession } from './local-group-session.mjs'
import { compareAssistant } from './assistant-config.mjs'
import { roleKeys } from '../dist/lib/capabilities.js'
import { financeTemplates } from '../dist/lib/template.js'
import { PLUGIN, PROVIDER, VIEW } from '../dist/lib/workbench.js'

const app = { pluginName: PLUGIN, appName: 'finance', installationScope: 'organization' }
const query = new URLSearchParams(app)
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version

class SyncError extends Error {}

function check(condition, reason) {
  if (!condition) throw new SyncError(reason)
}

async function readTeam(session, log) {
  const { get, scope, installationId } = session
  const detail = await get('plugin-applications/detail?' + query)
  const { status, roleAssignments } = detail
  check(
    status?.installationId === installationId &&
      status.workspaceId === scope.workspaceId &&
      status.status === 'ready' &&
      status.xpertId,
    'unexpected installation, workspace or application state'
  )
  const actor = (id) =>
    get('xpert/' + encodeURIComponent(id) + '?$relations=' + encodeURIComponent('["agent","agents"]'))
  const lead = await actor(status.xpertId)
  const ids = lead.graph.nodes.filter((n) => n.type === 'xpert').map((n) => n.entity.id)
  check(
    ids.length + 1 === roleKeys.length && new Set([lead.id, ...ids]).size === roleKeys.length && ids.every(Boolean),
    'incomplete or ambiguous Finance team'
  )
  const team = [lead, ...(await Promise.all(ids.map(actor)))]
  const members = {}
  for (const role of roleKeys) {
    const templateKey = 'finance-' + role
    const matches = team.filter((a) => a.options?.templateSource?.templateKey === templateKey)
    check(matches.length === 1, role + ' template identity')
    const a = matches[0]
    const slot = role === 'director' ? 'assistant:primary' : 'assistant:role:' + role
    const appointment = roleAssignments[slot]
    check(
      (a.id === status.xpertId) === (role === 'director') &&
        a.options.templateSource.pluginName === PLUGIN &&
        a.workspaceId === scope.workspaceId &&
        a.organizationId === scope.organizationId &&
        a.tenantId === scope.tenantId &&
        appointment?.roleKey === role &&
        appointment.appointmentId,
      role + ' scope or appointment'
    )
    check(
      a.latest && a.active && a.publishAt && a.copilotModelId && !a.draft && !a.options.pendingPublication,
      role + ' inactive, unbound or pending edits'
    )
    const template = JSON.parse(financeTemplates.find((t) => t.key === templateKey).dslContent)
    const registered = await get('xpert-template/' + encodeURIComponent(PLUGIN + ':' + templateKey))
    check(
      registered.pluginName === PLUGIN && equal(parse(registered.export_data), template),
      role + ' registered template differs from local build'
    )
    const { item } = await get('view-hosts/agent/' + a.id + '/views/' + PROVIDER + '__' + VIEW + '/data')
    check(item.assistantRole === role && item.mode === 'platform', role + ' live view appointment')
    const match = compareAssistant(template, a)
    members[role] = {
      binding: [
        a.id,
        a.slug,
        a.name,
        appointment.appointmentId,
        a.copilotModelId,
        a.environmentId,
        a.agent.copilotModelId
      ],
      version: a.version,
      matched: match.prompt && match.tools
    }
    log(
      role +
        ' v' +
        Number(a.version) +
        ' · prompt ' +
        (match.prompt ? 'OK' : 'DIFF') +
        ' · tools ' +
        (match.tools ? 'OK' : 'DIFF')
    )
  }
  return { members, canUpdate: detail.canUpdate }
}

export async function syncAssistants(session, apply = false, log = console.log) {
  const plugin = await session.plugin(PLUGIN)
  check(
    plugin?.loadStatus === 'loaded' && plugin.installedVersion === version && plugin.runningVersion === version,
    'local package and loaded plugin versions differ'
  )
  const progress = () => session.get('plugin-applications/update?' + query)
  const prior = await progress()
  check(!prior || prior.status === 'completed', 'previous application update is pending; inspect its progress in Xpert')
  const before = await readTeam(session, log)
  const changes = roleKeys.filter((role) => !before.members[role].matched)
  if (!changes.length) {
    log('All four published Assistants match Finance ' + version + ' · no changes')
    return false
  }
  if (!apply) {
    log('Preview only · ' + changes.length + ' roles differ')
    return false
  }
  check(before.canUpdate, 'application update not permitted')
  const operationId = randomUUID()
  // The official application refresh binds existing models and external roles, stages all
  // drafts, and publishes each dependency first. Do not rewrite any prompt or tools here.
  let result
  try {
    result = await session.update({ ...app, operationId })
  } catch {
    const status = await progress().catch(() => null)
    if (status?.operationId !== operationId)
      throw new SyncError('unconfirmed update; check Xpert progress before retrying')
    result = status
  }
  const live = await progress()
  for (const status of [result, live]) {
    check(
      status?.operationId === operationId &&
        status.status === 'completed' &&
        status.total === roleKeys.length &&
        status.completed === status.total,
      'application update not confirmed'
    )
  }
  const after = await readTeam(session, log)
  for (const role of roleKeys) {
    const current = after.members[role],
      old = before.members[role]
    check(current.matched && current.version !== old.version, role + ' published version or template mismatch')
    check(equal(current.binding, old.binding), role + ' assistant, appointment, environment or model changed')
  }
  log('Published and verified all four Assistants · bindings preserved')
  return true
}

async function main() {
  const args = process.argv.slice(2)
  try {
    check(args.length === 3 || (args.length === 4 && args[3] === '--apply'), 'invalid arguments')
    const session = await localAppSession(args)
    await syncAssistants(session, args[3] === '--apply')
  } catch (error) {
    // Never echo a server body, instance identifier, auth headers or an installation receipt.
    const local = error instanceof SyncError || /^HTTP \d{3}$/.test(error.message)
    console.error(
      'Finance sync failed · ' + (local ? error.message : 'check the scoped receipt, local API and built templates')
    )
    console.error(
      'Usage: node scripts/sync-assistants.mjs <xpert-root> <private-app-receipt> <localhost-origin> [--apply]'
    )
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) await main()
