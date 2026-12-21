import { isDeepStrictEqual } from 'node:util'

// Compare runtime order and whole tool maps, including tools disabled by the template.
// Installation-specific node IDs, model references and canvas positions are not template settings.
function assistantConfig(graph, agent) {
  const middleware = graph.nodes.filter((node) => node.entity.type === 'middleware')
  const order = agent.options?.middlewares?.order
  if (
    !agent.prompt?.trim() ||
    !Array.isArray(order) ||
    !order.length ||
    order.length !== middleware.length ||
    new Set(order).size !== order.length
  )
    throw Error('Missing prompt or inconsistent middleware order')
  return {
    prompt: agent.prompt,
    middleware: order.map((key) => {
      const node = middleware.find((n) => n.key === key)
      if (!node?.entity.provider) throw Error('Missing middleware provider')
      return { provider: node.entity.provider, tools: node.entity.tools ?? {} }
    })
  }
}

export function compareAssistant(template, actor) {
  const templatePrimary = template.nodes.find((n) => n.type === 'agent' && n.key === template.team.agent.key)
  const agents = actor.graph.nodes.filter((n) => n.type === 'agent')
  if (
    !templatePrimary ||
    agents.length !== 1 ||
    agents[0].key !== templatePrimary.key ||
    actor.agent?.key !== templatePrimary.key
  )
    throw Error('Unexpected primary agent')
  const expected = assistantConfig(template, templatePrimary.entity)
  const actual = [agents[0].entity, actor.agent].map((agent) => assistantConfig(actor.graph, agent))
  return {
    prompt: actual.every((a) => a.prompt === expected.prompt),
    tools: actual.every((a) => isDeepStrictEqual(a.middleware, expected.middleware))
  }
}
