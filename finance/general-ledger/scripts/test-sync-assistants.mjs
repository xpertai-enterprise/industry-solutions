import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { financeTemplates } from '../dist/lib/template.js'
import { PLUGIN } from '../dist/lib/workbench.js'
import { roleKeys } from '../dist/lib/capabilities.js'
import { syncAssistants } from './sync-assistants.mjs'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
function fixture() {
  const scope = { organizationId: 'org', workspaceId: 'workspace', tenantId: 'tenant' }
  const templates = {},
    actors = {},
    roleAssignments = {}
  const progress = []
  function install(role, version) {
    const graph = structuredClone(templates[role])
    if (role === 'director') {
      for (const id of roleKeys.filter((k) => k !== role)) graph.nodes.push({ type: 'xpert', entity: { id } })
    }
    const agent = structuredClone(graph.nodes.find((n) => n.type === 'agent').entity)
    actors[role] = {
      ...scope,
      id: role,
      latest: true,
      active: true,
      publishAt: 'published',
      version,
      copilotModelId: 'existing-model',
      options: { templateSource: { pluginName: PLUGIN, templateKey: 'finance-' + role } },
      graph,
      agent
    }
  }
  for (const role of roleKeys) {
    roleAssignments[role === 'director' ? 'assistant:primary' : 'assistant:role:' + role] = {
      roleKey: role,
      appointmentId: role
    }
    templates[role] = JSON.parse(financeTemplates.find((t) => t.key === 'finance-' + role).dslContent)
    install(role, '1')
  }
  const session = {
    scope,
    installationId: 'local',
    plugin: async () => ({ runningVersion: version, installedVersion: version, loadStatus: 'loaded' }),
    async get(path) {
      if (path.startsWith('plugin-applications/update?')) return progress.at(-1)
      if (path.startsWith('plugin-applications/detail?'))
        return {
          canUpdate: true,
          roleAssignments,
          status: { installationId: 'local', workspaceId: 'workspace', xpertId: 'director', status: 'ready' }
        }
      if (path.startsWith('xpert-template/'))
        return { pluginName: PLUGIN, export_data: JSON.stringify(templates[path.split('-').at(-1)]) }
      if (path.startsWith('xpert/')) return actors[path.split('/')[1].split('?')[0]]
      if (path.startsWith('view-hosts/')) return { item: { mode: 'platform', assistantRole: path.split('/')[2] } }
      throw Error('unexpected read')
    },
    async update(input) {
      assert.equal(input.appName, 'finance')
      assert.equal(input.installationScope, 'organization')
      assert.deepEqual(Object.keys(input).sort(), ['appName', 'installationScope', 'operationId', 'pluginName'])
      const result = { operationId: input.operationId, status: 'completed', total: 4, completed: 4 }
      progress.push(result)
      for (const role of roleKeys) install(role, '2')
      return result
    }
  }
  return {
    session,
    progress,
    actors,
    templates,
    roleAssignments,
    run: (apply = true) => syncAssistants(session, apply, () => {})
  }
}
function tools(actor) {
  return actor.graph.nodes.find((n) => n.entity.tools?.finance_select_ledger).entity.tools
}
test('previews all four, restores omitted insight instructions and tools, skips repeat release', async () => {
  const { actors, progress, run } = fixture()
  for (const role of roleKeys) {
    const a = actors[role]
    for (const agent of [a.agent, a.graph.nodes.find((n) => n.type === 'agent').entity]) {
      agent.prompt = agent.prompt
        .split('\n')
        .filter((s) => !s.includes('submit_insight'))
        .join('\n')
    }
    delete tools(a)['finance_' + role + '_submit_insight']
  }
  await run(false)
  assert.equal(progress.length, 0)
  assert.equal(await run(), true)
  assert.equal(await run(), false)
  assert.equal(progress.length, 1)
})
for (const [reason, change] of [
  ['unexpected tool', (a) => (tools(a).retired_tool = true)],
  ['disabled tool', (a) => (tools(a).finance_select_ledger = false)],
  ['only primary agent prompt', (a) => (a.agent.prompt += ' change')],
  ['only published graph prompt', (a) => (a.graph.nodes.find((n) => n.type === 'agent').entity.prompt += ' change')],
  ['changed provider', (a) => (a.graph.nodes.find((n) => n.entity.type === 'middleware').entity.provider = 'another')],
  ['changed order', (a) => a.agent.options.middlewares.order.reverse()]
]) {
  test('detects ' + reason, async () => {
    const { actors, run } = fixture()
    change(actors.analyst)
    assert.equal(await run(), true)
  })
}
for (const [reason, change] of [
  ['unpublished edit', (f) => (f.actors.reviewer.draft = {})],
  ['wrong workspace', (f) => (f.actors.analyst.workspaceId = 'elsewhere')],
  ['stale installed template', (f) => (f.templates.analyst.team.title = 'old')],
  ['reassigned role', (f) => (f.roleAssignments['assistant:role:accountant'].roleKey = 'director')],
  ['wrong installation', (f) => (f.session.installationId = 'other')]
]) {
  test('preflight blocks the entire release on ' + reason, async () => {
    const f = fixture()
    tools(f.actors.director).finance_select_ledger = false
    change(f)
    await assert.rejects(f.run())
    assert.equal(f.progress.length, 0)
  })
}
test('rechecks the published tools, not only the update status', async () => {
  const { session, actors, run } = fixture()
  const update = session.update
  tools(actors.accountant).finance_select_ledger = false
  session.update = async (input) => {
    const result = await update(input)
    delete tools(actors.reviewer).finance_reviewer_submit_insight
    return result
  }
  await assert.rejects(run(), /mismatch/)
})
test('a lost response is reconciled with the same operation, never replayed', async () => {
  const { session, actors, run, progress } = fixture()
  const update = session.update
  tools(actors.analyst).finance_select_ledger = false
  session.update = async (input) => {
    await update(input)
    throw Error('connection lost')
  }
  assert.equal(await run(), true)
  assert.equal(progress.length, 1)
})
