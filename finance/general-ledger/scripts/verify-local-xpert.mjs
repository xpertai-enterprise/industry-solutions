/**
 * Read-only verification of this two-period exercise, using the user's private
 * assistant:suite:init receipt. Do not persist API responses, credentials or IDs.
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { balances, statement } from '../dist/domain/ledger.js'
import { PROVIDER, VIEW, PLUGIN } from '../dist/lib/workbench.js'

let step = 'arguments'
function check(value) {
  if (!value) throw new Error('Failed verification')
}

try {
  const [root, receiptPath, apiUrl = 'http://localhost:3333'] = process.argv.slice(2)
  if (!root || !receiptPath) throw new Error('Expected platform root and installation receipt')
  const target = new URL(apiUrl)
  check(
    ['http:', 'https:'].includes(target.protocol) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) &&
      target.origin === apiUrl
  )
  step = 'local installation receipt'
  const receipt = JSON.parse(await readFile(receiptPath, 'utf8'))
  const assistant = receipt.entries.finance.id
  const { tenantId, organizationId, workspaceId } = receipt.scope
  check(
    receipt.readyForTesting &&
      receipt.status === 'completed' &&
      assistant &&
      tenantId &&
      organizationId &&
      workspaceId &&
      receipt.plugin.name === PLUGIN
  )
  step = 'platform authentication'
  const { requireAuthentication, createRequestHeaders } = await import(
    pathToFileURL(resolve(root, 'tools/scripts/local-plugin-cli.mjs'))
  )
  const auth = await requireAuthentication({ apiUrl, tenantId })
  check(auth.tenantId === tenantId)
  const request = async (path, scope, body) => {
    const res = await fetch(apiUrl + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      headers: createRequestHeaders(scope, auth.token, tenantId),
      body: body ? JSON.stringify(body) : undefined
    })
    check(res.ok)
    return res.json()
  }
  step = 'plugin runtime'
  const [plugin] = await request('plugin/by-names', { scope: 'tenant' }, { names: [PLUGIN] })
  check(plugin.loadStatus === 'loaded' && plugin.runningVersion === receipt.plugin.version)
  const scope = { scope: 'organization', orgId: organizationId }
  const view = PROVIDER + '__' + VIEW
  step = 'published assistant and view'
  const team = await request('xpert/' + encodeURIComponent(assistant), scope)
  check(team.id === assistant && team.workspaceId === workspaceId && team.options?.workbench?.defaultViewKey === view)
  const base = 'view-hosts/agent/' + encodeURIComponent(assistant)
  const slots = await request(base + '/slots/agent.workbench/views', scope)
  check(slots.some((s) => s.key === view))
  step = 'scoped ledger read'
  const load = async () => {
    const data = (await request(base + '/views/' + encodeURIComponent(view) + '/data', scope)).item
    check(data.mode === 'platform' && data.persistence === 'database')
    return data.books.find((b) => b.company === '云杉设计' && b.name === '云杉演练账')
  }
  const ledger = await load()
  check(ledger && ledger.active && ledger.periods.length === 2)
  for (const [id, posted, cash, ar, ap, profit, delta, assets, turnover] of [
    ['2026-10', 6, 47000, 12000, 2000, 5000, -3000, 59000, 41000],
    ['2026-11', 11, 55900, 5500, 1200, 3000, 8900, 61400, 55700]
  ]) {
    step = 'posted vouchers and signed report ' + id
    const month = ledger.periods.find((m) => m.id === id)
    check(month.status === 'closed' && month.published && month.reportRun?.version === 1)
    check(month.vouchers.length === posted && month.vouchers.every((v) => v.status === 'posted'))
    const rows = balances(ledger, month)
    for (const side of ['debit', 'credit']) check(rows.reduce((total, row) => total + row[side], 0) === turnover * 100)
    for (const figures of [statement(ledger, month), month.reportRun.statement]) {
      for (const [metric, amount] of Object.entries({ bank: cash, ar, ap, profit, cashChange: delta, assets }))
        check(figures[metric] === amount * 100)
      check(figures.assets === figures.liabilities + figures.equity)
    }
    console.log(id, posted, 'posted vouchers · balanced · statement snapshot verified')
  }
  step = 'second read'
  check(isDeepStrictEqual(ledger, await load()))
  console.log('Xpert Finance', plugin.runningVersion, '· loaded · default view active · unchanged on reread')
} catch {
  // Request errors may contain identifiers. Only report the failed stage.
  console.error(
    'Local Finance check failed at ' +
      step +
      '. Usage: node scripts/verify-local-xpert.mjs <xpert-root> <private-suite-receipt> [localhost-origin]'
  )
  process.exitCode = 1
}
