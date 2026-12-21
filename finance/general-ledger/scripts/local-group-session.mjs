import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
const requireCheck = (value) => {
  if (!value) throw Error('verification failed')
}
const uuid = z.string().uuid()
const scope = z.object({ tenantId: uuid, organizationId: uuid, workspaceId: uuid })
async function localSession(args, schema) {
  const [root, file, apiUrl] = args
  requireCheck(root && file && /^http:\/\/(localhost|127\.0\.0\.1):[0-9]{2,5}$/.test(apiUrl))
  const stat = statSync(file)
  requireCheck(stat.isFile() && !(stat.mode & 0o077) && (!process.getuid || stat.uid === process.getuid()))
  const receipt = schema.parse(JSON.parse(readFileSync(file, 'utf8')))
  const { tenantId, organizationId: orgId } = receipt.scope
  const { requireAuthentication, createRequestHeaders } = await import(
    pathToFileURL(resolve(root, 'tools/scripts/local-plugin-cli.mjs'))
  )
  const auth = await requireAuthentication({ apiUrl, tenantId })
  requireCheck(auth.tenantId === tenantId)
  async function request(path, action, target = { scope: 'organization', orgId }) {
    const response = await fetch(apiUrl + '/api/' + path, {
      headers: createRequestHeaders(target, auth.token, tenantId),
      redirect: 'error',
      signal: AbortSignal.timeout(path === 'plugin-applications/update' ? 180000 : 25000),
      ...(action ? { method: 'POST', body: JSON.stringify(action) } : {})
    })
    if (!response.ok) throw Error('HTTP ' + response.status)
    const body = await response.text()
    return body ? JSON.parse(body) : null
  }
  return { receipt, request }
}

export async function localGroupSession(args) {
  const { receipt, request } = await localSession(args, z.object({ scope, groupId: uuid }))
  return {
    groupId: receipt.groupId,
    workspaceId: receipt.scope.workspaceId,
    get: (path) => request(path),
    execute: (input) => request('ai/resource-cards/actions', input)
  }
}

export async function localAppSession(args) {
  const { receipt, request } = await localSession(args, z.object({ scope, installationId: uuid }))
  return {
    ...receipt,
    get: (path) => request(path),
    plugin: async (name) =>
      (await request('plugin/by-names', { names: [name] }, { scope: 'tenant' })).find(
        (p) => p.name === name || p.packageName === name
      ),
    update: (input) => request('plugin-applications/update', input)
  }
}
