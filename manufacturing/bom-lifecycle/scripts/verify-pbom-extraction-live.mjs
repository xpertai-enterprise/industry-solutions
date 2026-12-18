#!/usr/bin/env node
// Neutral automotive fixtures only. Authentication stays in memory via the platform CLI.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { writeFile, mkdir } from 'node:fs/promises'
const require = createRequire(import.meta.url)
const XLSX = require('xlsx')
const pluginVersion = require('../package.json').version
const args = Object.fromEntries(process.argv.slice(2).map((arg, index, all) => arg.startsWith('--') ? [arg.slice(2), all[index + 1]] : null).filter(Boolean))
for (const key of ['platform-dir', 'api-url', 'org-id', 'agent-id', 'super-bom-version-id', 'output']) if (!args[key]) throw new Error(`Missing --${key}`)
const { requireAuthentication, createRequestHeaders } = await import(pathToFileURL(resolve(args['platform-dir'], 'tools/scripts/local-plugin-cli.mjs')))
const options = { apiUrl: args['api-url'], scope: 'organization', orgId: args['org-id'] }
const authentication = await requireAuthentication(options)
const headers = createRequestHeaders(options, authentication.token, authentication.tenantId)
const view = `${options.apiUrl}/api/view-hosts/agent/${args['agent-id']}/views/bom_lifecycle_pbom_library_provider__bom_lifecycle_pbom_library`
const output = { schemaVersion: 1, pluginVersion, startedAt: new Date().toISOString(), scenarios: [], fixtures: [] }
const before = (await data({ table: 'overview' })).item
for (const scenario of [
  { key: 'evidence', description: 'TEST ONLY. 汽车驱动电机独立测试资料。额定输出功率为 75 kW，外壳防护等级 IP54。', expected: { rated_power: 75, protection_grade: 'IP54' } },
  { key: 'no-evidence', description: 'TEST ONLY. 汽车驱动电机测试物料。功率和防护等级尚未提供，请向设计人员确认。', expected: {} }
]) {
  const code = `AUTO-PBOM-EXTRACT-${scenario.key.toUpperCase()}-${Date.now()}`
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['结构级别', '编号', '名称', '中文描述', '数量', '单位', '版本'],
    [0, code, '汽车驱动电机（Agent 提取验收）', scenario.description, 1, 'SET', `TEST-${pluginVersion}`],
    [1, `${code}-HOUSING`, '电机外壳（测试）', 'TEST ONLY. 子件额定功率 2 kW，不代表整机功率。', 1, 'EA', `TEST-${pluginVersion}`]
  ]), '标准PBOM')
  const form = new FormData()
  form.set('file', new Blob([XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })]), `${code}.xlsx`)
  form.set('input', JSON.stringify({ superBomVersionId: args['super-bom-version-id'] }))
  const uploadHeaders = { ...headers }; delete uploadHeaders['Content-Type']; delete uploadHeaders['content-type']
  const imported = await request(`${view}/actions/import_pbom_workbook/file`, { method: 'POST', headers: uploadHeaders, body: form })
  assert.equal(imported.success, true, 'PBOM workbook import must succeed')
  const root = imported.data.root
  assert.ok(root?.id)
  output.fixtures.push({ rootId: root.id, itemNumber: code })
  const detailBefore = (await data({ table: 'detail', rootId: root.id })).item
  assert.equal(detailBefore.features.length, 0, 'Fixture must begin without structured facts')
  const bad = await action('start_pbom_extraction', { rootId: root.id, expectedRevision: root.revision + 99, requestId: randomUUID() })
  assert.equal(bad.success, false, 'Stale revision must be rejected')
  const requestId = randomUUID()
  const launchInput = { rootId: root.id, expectedRevision: root.revision, requestId }
  const started = await action('start_pbom_extraction', launchInput)
  assert.equal(started.success, true, `Agent launch failed: ${JSON.stringify(started.message)}`)
  const repeated = await action('start_pbom_extraction', launchInput)
  assert.equal(repeated.data.run.id, started.data.run.id, 'Launch retry must use same run')
  let run = started.data.run
  console.log(JSON.stringify({ scenario: scenario.key, status: 'started', runId: run.id }))
  const deadline = Date.now() + 12 * 60 * 1000
  while (['queued', 'running'].includes(run.status) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 5000))
    run = (await data({ table: 'extraction', rootId: root.id })).item
  }
  assert.equal(run.status, 'succeeded', `Agent did not persist a result: ${run.errorMessage ?? run.status}`)
  while (['queued', 'running', 'unknown'].includes(run.task?.status) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 5000)); run = (await data({ table: 'extraction', rootId: root.id })).item
  }
  assert.equal(run.task?.status, 'succeeded', 'Host Agent execution must finish successfully')
  assert.equal(run.extractedCount, Object.keys(scenario.expected).length)
  const detail = (await data({ table: 'detail', rootId: run.resultRootId })).item
  for (const [key, value] of Object.entries(scenario.expected)) {
    const fact = detail.features.find(item => item.featureKey === key)
    assert.deepEqual(fact?.normalizedValue, value)
    assert.equal(fact.valueSource, 'agent:extraction')
    assert.equal(fact.evidence?.sourceRootId, root.id)
    assert.equal(fact.evidence?.runId, run.id)
    assert.ok(scenario.description.includes(fact.evidence.quote), 'Exact quote must match the root source')
  }
  assert.equal(detail.features.length, Object.keys(scenario.expected).length, 'No invented/component-local facts')
  if (run.extractedCount) {
    assert.equal(detail.root.revision, root.revision + 1)
    const old = (await data({ table: 'detail', rootId: root.id })).item
    assert.equal(old.root.status, 'inactive'); assert.equal(old.features.length, 0)
  } else assert.equal(run.resultRootId, root.id)
  const overview = (await data({ table: 'overview' })).item
  assert.ok(overview.summary.agent >= before.summary.agent + Object.keys(scenario.expected).length)
  output.scenarios.push({ key: scenario.key, status: 'passed', runId: run.id, sourceRootId: root.id, resultRootId: run.resultRootId, extractedCount: run.extractedCount, revision: detail.root.revision, taskStatus: run.task?.status, executionId: run.task?.executionId, evidenceVerified: true, staleRevisionRejected: true, idempotentLaunch: true })
  console.log(JSON.stringify({ scenario: scenario.key, status: 'passed', extractedCount: run.extractedCount }))
  if (args['retain-fixtures'] !== 'true') {
    const stopped = await action('set_pbom_status', { rootId: run.resultRootId, status: 'inactive' }); assert.equal(stopped.success, true)
  }
}
output.completedAt = new Date().toISOString(); output.status = 'application_accepted'; output.fixturesRetained = args['retain-fixtures'] === 'true'
await mkdir(resolve(args.output, '..'), { recursive: true }); await writeFile(resolve(args.output), JSON.stringify(output, null, 2) + '\n')
console.log(JSON.stringify({ status: output.status, output: resolve(args.output) }))
async function data(parameters) { return request(`${view}/data?${new URLSearchParams({ parameters: JSON.stringify(parameters), pageSize: '100' })}`) }
async function action(key, input) { return request(`${view}/actions/${key}`, { method: 'POST', body: JSON.stringify({ input }) }) }
async function request(url, init = {}) {
  const response = await fetch(url, { ...init, headers: init.headers ?? headers })
  const result = await response.json()
  if (!response.ok) throw new Error(`PBOM acceptance API failed: ${response.status} ${JSON.stringify(result.message ?? '')}`)
  return result
}
