/** Verify the installed team via the normal local login and read-only host APIs. No prompts or mutations. */
import { isDeepStrictEqual } from 'node:util'
import { compareAssistant } from './assistant-config.mjs'
import { localGroupSession } from './local-group-session.mjs'
import { bindings, roleKeys } from '../dist/lib/capabilities.js'
import { jobRoles } from '../dist/lib/job-roles.js'
import { portraits } from '../dist/lib/portraits.js'
import { financeTemplates } from '../dist/lib/template.js'
import { PLUGIN, PROVIDER, VIEW } from '../dist/lib/workbench.js'

let step = 'private group receipt'
const requireCheck = (value) => {
  if (!value) throw Error('verification failed')
}

try {
  const { groupId, workspaceId, get } = await localGroupSession(process.argv.slice(2))
  step = 'current authoring workspace'
  const workspace = []
  for (let skip = 0; ; skip += 100) {
    const result = await get(
      'xpert/by-workspace/' +
        workspaceId +
        '?data=' +
        encodeURIComponent(JSON.stringify({ where: { latest: true }, take: 100, skip }))
    )
    const items = result.items ?? result
    workspace.push(...items)
    if (items.length < 100 || workspace.length >= result.total) break
    requireCheck(skip < 9900)
  }
  step = 'one set of active roles'
  const live = workspace.filter((x) => x.latest && x.active && x.publishAt)
  step = 'team membership'
  const group = await get('ai/groups/' + groupId)
  const members = group.members.filter((m) => m.active && m.kind === 'assistant')
  requireCheck(members.length === roleKeys.length && new Set(members.map((m) => m.subjectId)).size === roleKeys.length)
  const people = live.filter((x) => members.some((m) => m.subjectId === x.id))
  requireCheck(people.length === roleKeys.length)
  const catalog = (await get('xpert-template/catalog?pluginName=' + encodeURIComponent(PLUGIN) + '&limit=50')).items
  for (const role of roleKeys) {
    step = role + ' identity'
    const name = 'finance-' + role
    const item = people.find((x) => x.name.startsWith(name))
    const member = members.find((m) => m.subjectId === item?.id)
    requireCheck(item && member && (group.xpertId === item.id) === (role === 'director'))
    const actor = await get('xpert/' + item.id + '?$relations=' + encodeURIComponent('["agent","agents"]'))
    const binding = bindings[role]
    requireCheck(
      actor.workspaceId === workspaceId && actor.id === member.subjectId && !actor.draft && !!actor.copilotModelId
    )
    step = role + ' independent graph'
    const agents = actor.graph.nodes.filter((n) => n.type === 'agent')
    requireCheck(
      agents.length === 1 &&
        agents[0].key === binding.agent &&
        actor.agent.key === binding.agent &&
        !actor.agents.length
    )
    requireCheck(!actor.agent.leaderKey && !actor.agent.collaboratorNames?.length)
    const expected = financeTemplates.find((t) => t.key === name)
    const template = JSON.parse(expected.dslContent)
    step = role + ' published prompt, middleware order and tools'
    const match = compareAssistant(template, actor)
    requireCheck(match.prompt && match.tools)
    requireCheck(template.nodes.some((node) => node.entity.provider === binding.provider))
    step = role + ' shared portrait'
    const card = catalog.find(
      (c) => c.pluginName === PLUGIN && (c.key === name || c.name === name || c.title === expected.title)
    )
    requireCheck(card?.avatar?.url?.startsWith('/api/xpert-template/catalog-avatar/'))
    const catalogIcon = await get(card.avatar.url.slice(5))
    for (const icon of [
      catalogIcon,
      expected.avatar,
      member.avatar,
      actor.avatar,
      actor.agent.avatar,
      agents[0].entity.avatar
    ])
      requireCheck(icon?.url === portraits[role] && !icon.emoji && !icon.background)
    step = role + ' authorized view'
    const viewKey = PROVIDER + '__' + VIEW
    const definition = jobRoles.find((r) => r.key === role)
    const pages = definition.access.views.find((v) => v.viewKey === viewKey).pages
    const { item: view } = await get('view-hosts/agent/' + item.id + '/views/' + viewKey + '/data')
    requireCheck(view.mode === 'platform' && Array.isArray(view.books) && view.assistantRole === role)
    requireCheck(view.homePage === definition.access.landing.pageKey && view.pageKey === view.homePage)
    requireCheck(isDeepStrictEqual([...view.pageKeys].sort(), pages.map((p) => p.pageKey).sort()))
    if (role !== 'director') requireCheck(!view.member && view.books.every((book) => !book.monthCloseProjectId))
    console.log(role, '· independent graph, profile, group and authorized view verified')
  }
  console.log('Four independent Assistants · one director · no changes')
} catch {
  console.error(
    'Finance team verification failed at ' +
      step +
      '. Use node scripts/verify-team.mjs <xpert-root> <private-group-receipt> <localhost-origin>'
  )
  process.exitCode = 1
}
