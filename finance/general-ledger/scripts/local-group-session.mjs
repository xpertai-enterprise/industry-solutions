import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
const requireCheck = (value) => {
  if (!value) throw Error('verification failed')
}
const uuid = z.string().uuid()
const receipt = z.object({
  scope: z.object({ tenantId: uuid, organizationId: uuid, workspaceId: uuid }),
  groupId: uuid
})
export async function localGroupSession(args) {
  const [root, file, apiUrl] = args
  requireCheck(root && file && /^http:\/\/(localhost|127\.0\.0\.1):[0-9]{2,5}$/.test(apiUrl))
  const stat = statSync(file)
  requireCheck(stat.isFile() && !(stat.mode & 0o077) && (!process.getuid || stat.uid === process.getuid()))
  const { groupId, scope } = receipt.parse(JSON.parse(readFileSync(file, 'utf8')))
  const { tenantId, organizationId: orgId, workspaceId } = scope
  const { requireAuthentication, createRequestHeaders } = await import(
    pathToFileURL(resolve(root, 'tools/scripts/local-plugin-cli.mjs'))
  )
  const auth = await requireAuthentication({ apiUrl, tenantId })
  requireCheck(auth.tenantId === tenantId)
  const headers = createRequestHeaders({ scope: 'organization', orgId }, auth.token, auth.tenantId)
  async function request(path, action) {
    const response = await fetch(apiUrl + '/api/' + path, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(25000),
      ...(action ? { method: 'POST', body: JSON.stringify(action) } : {})
    })
    requireCheck(response.ok)
    return response.json()
  }
  return {
    groupId,
    workspaceId,
    get: (path) => request(path),
    execute: (input) => request('ai/resource-cards/actions', input)
  }
}
