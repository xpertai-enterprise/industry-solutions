import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Script } from 'node:vm'
import test from 'node:test'
import { startPreviewHost } from '../../../tools/remote-view-preview/preview-host.mjs'

const packageRoot = fileURLToPath(new URL('../', import.meta.url))
test('built document Studio runs in the shared multi-view host without business writes', async (t) => {
  const host = await startPreviewHost({ configPath: resolve(packageRoot, 'src/lib/remote-components/document-bom-studio/preview.config.mjs'), port: 0 })
  t.after(() => host.close())
  const request = async (body) => {
    const response = await fetch(`${host.url}/__xpert/remote-view-preview/request`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: response.status, body: await response.json() }
  }
  const html = await (await fetch(host.url)).text()
  assert.ok(html.includes('initialQuery'))
  assert.ok(html.includes('popstate'))
  assert.doesNotThrow(() => new Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]))
  const catalog = await request({ type: 'requestData', viewKey: 'bom_lifecycle_flow', query: { parameters: { table: 'document_bom_preview_templates' } } })
  assert.deepEqual(catalog.body.items.map(item => item.kind), ['contract', 'sales_order'])
  assert.equal((await fetch(`${host.url}/component?view=bom_lifecycle_technical_notice_bom_studio`)).status, 404)
  for (const blueprint of catalog.body.items) {
    await t.test(blueprint.viewKey, async () => {
      const component = await fetch(`${host.url}/component?view=${blueprint.viewKey}`)
      assert.equal(component.status, 200)
      assert.ok((await component.text()).includes('document-bom-studio'))
      for (const task of blueprint.tasks) {
        const result = await request({ type: 'requestData', viewKey: blueprint.viewKey, query: { selectionId: blueprint.caseId, parameters: { productLineId: 'product-004', nodeKey: task.nodeKey } } })
        assert.equal(result.body.meta.location.tab, task.tab)
        assert.equal(result.body.meta.location.productLineId, 'product-004')
        assert.ok(result.body.item.actions.every((action) => !action.available))
      }
      const mutation = await request({ type: 'executeAction', viewKey: blueprint.viewKey, actionKey: 'lock_bom' })
      assert.equal(mutation.body.success, false)
    })
  }
  assert.equal((await fetch(`${host.url}/component?view=unknown`)).status, 404)
  assert.equal((await request({ type: 'invokeClientCommand', commandKey: 'workbench.navigation.open', payload: { target: 'workbench.view', viewKey: 'unknown' } })).body.success, false)
  const state = await (await fetch(`${host.url}/__xpert/remote-view-preview/state`)).json()
  assert.equal(state.businessActions, 0)
  assert.equal(state.dataRequests, 1 + catalog.body.items.reduce((total, item) => total + item.tasks.length, 0))
})
