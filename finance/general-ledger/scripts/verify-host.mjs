import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { parse } from 'yaml'
import plugin from '../dist/index.js'
import { SLOT, workbenchManifests } from '../dist/lib/workbench.js'
import { SIMULATION } from '../dist/lib/session.js'
import { createSchema, runSchema } from '../dist/lib/platform/schemas.js'
import { demoBook, execute } from '../dist/simulation/actions.js'
import { createBook } from '../dist/simulation/fixtures.js'
import { ledgerReference } from '../dist/lib/ledger-tools.js'
import { ledgerQuote } from '../dist/lib/quote.js'
import fixture from '../preview.config.mjs'

for (const template of plugin.templates) {
  const yaml = await readFile(new URL('../dist/' + template.key + '.yaml', import.meta.url), 'utf8')
  assert.deepEqual(parse(yaml), parse(template.dslContent), 'embedded graph must match the packaged template')
  assert.ok(!Object.hasOwn(parse(yaml).team, 'id'), 'reusable graphs must not bind to an installed Assistant')
}
const { chromium } = createRequire(import.meta.url)('playwright')
const [manifest] = workbenchManifests('agent', SLOT)
const html = await readFile(new URL('../dist/remote-components/finance/frame.html', import.meta.url), 'utf8')
assert.ok(!html.includes('window.financePreview = '), 'installed frames must await the platform handshake')
assert.deepEqual(
  manifest.clientCommands.map((c) => c.key),
  ['event-subscription.open', 'assistant.context.set', 'assistant.composer.append_references']
)
assert.ok(!html.includes('assistant.chat.send_message'))
const sample = demoBook('zh-CN')
const selector = (book) => ledgerReference(book.entityId, book.id)
const data = (books) => ({
  type: 'data',
  data: {
    item: {
      mode: 'platform',
      persistence: 'database',
      version: 1,
      books,
      bookRefs: Object.fromEntries(books.map((b) => [b.id, selector(b)]))
    }
  }
})
const action = (data) => ({ type: 'actionResult', result: { success: true, data } })
const saved = (book) => action({ ok: true, book, bookRef: selector(book), message: '已保存' })
const browser = await chromium.launch({ headless: true })
try {
  const p = await browser.newPage({
    offline: true,
    serviceWorkers: 'block',
    viewport: { width: 1200, height: 820 },
    reducedMotion: 'reduce'
  })
  p.setDefaultTimeout(5000)
  const errors = []
  p.on('pageerror', (err) => errors.push(err.message))
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('Unexpected external request')
  })
  p.on('websocket', () => errors.push('Unexpected socket'))
  await p.evaluate(
    ({ html, theme }) => {
      const frame = document.createElement('iframe')
      frame.style.cssText = 'width:100vw;height:100vh;display:block;border:0'
      document.body.style.margin = '0'
      frame.sandbox = 'allow-scripts'
      const envelope = { channel: 'xpertai.remote_component', protocolVersion: 1, instanceId: 'test-instance' }
      window.requests = []
      window.selections = []
      window.send = (message) => frame.contentWindow.postMessage({ ...envelope, ...message }, '*')
      window.init = (scopeRevision, locale = 'zh-CN', mode = 'light') =>
        window.send({ type: 'init', scopeRevision, locale, theme: mode === 'dark' ? { mode } : theme })
      window.addEventListener('message', (event) => {
        const msg = event.data
        if (event.source !== frame.contentWindow || msg?.channel !== envelope.channel) return
        if (msg.type === 'ready') window.init(1)
        if (msg.type === 'saveViewState') window.preference = msg.state
        if (msg.type === 'invokeClientCommand' && msg.commandKey === 'assistant.context.set') {
          window.selections.push({ scope: msg.scopeRevision, payload: msg.payload })
          window.send({
            requestId: msg.requestId,
            scopeRevision: msg.scopeRevision,
            type: 'clientCommandResult',
            result: { success: true }
          })
          return
        }
        if (['requestData', 'executeAction', 'invokeClientCommand'].includes(msg.type)) window.requests.push(msg)
      })
      frame.srcdoc = html
      document.body.appendChild(frame)
    },
    { html, theme: fixture.hostContext.theme }
  )
  async function expectSelection(book, month, scope = 1) {
    const expected = 'finance book=' + selector(book) + ' period=' + month + ' revision=' + book.revision
    await p.waitForFunction(
      ({ expected, scope }) => {
        const current = window.selections.at(-1)
        return current?.scope === scope && current.payload.context?.reference?.text === expected
      },
      { expected, scope }
    )
    const info = await p.evaluate(() => window.selections.at(-1).payload)
    assert.equal(info.key, 'workbench.selection')
    assert.equal(info.context.title, [book.company, book.name, month, 'v' + book.revision].join(' · '))
    assert.deepEqual(info.context.reference, { type: 'quote', source: 'Xpert Finance', text: expected })
  }
  const frame = p.frameLocator('iframe')
  const heading = (name) => frame.getByRole('heading', { name, exact: true, level: 1 })
  const button = (name, scope = frame) => scope.getByRole('button', { name, exact: true })
  const click = (name, scope) => button(name, scope).click()
  const field = (name) => frame.getByLabel(name, { exact: true })
  const main = frame.getByRole('main')
  async function noEmbeddedChat() {
    assert.equal(await frame.getByRole('button', { name: /^(咨询|交流|请教|Consult|Ask )/ }).count(), 0)
    assert.equal(await frame.getByLabel('提问', { exact: true }).count(), 0)
  }
  const observed = new Set()
  let cursor = 0
  async function next(type, scopeRevision, key) {
    await p.waitForFunction((index) => window.requests.length > index, cursor)
    const message = await p.evaluate((index) => window.requests[index], cursor++)
    assert.equal(message.type, type)
    assert.equal(message.scopeRevision, scopeRevision)
    assert.equal(message.instanceId, 'test-instance')
    assert.equal(message.protocolVersion, 1)
    assert.ok(message.requestId && !observed.has(message.requestId))
    observed.add(message.requestId)
    if (type === 'executeAction') {
      assert.equal(message.actionKey, key)
      assert.ok(manifest.actions.some((a) => a.key === key))
      assert.equal(message.input.requestId, message.requestId)
      if (key !== 'quote') (key === 'createBook' ? createSchema : runSchema).parse(message.input)
    }
    return message
  }
  const respond = ({ requestId, scopeRevision }, body) =>
    p.evaluate((reply) => window.send(reply), { requestId, scopeRevision, ...body })
  const empty = '创建第一个演练账簿'
  const first = await next('requestData', 1)
  // An installed frame cannot silently switch to the offline session when loading fails.
  await respond(first, { type: 'data', data: { item: SIMULATION } })
  await click('重新读取')
  await respond(await next('requestData', 1), data([]))
  await heading(empty).waitFor()
  await p.setViewportSize({ width: 390, height: 800 })
  assert.ok(await main.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await click('创建宁松示例账簿')
  const create = await next('executeAction', 1, 'createBook')
  assert.equal(create.input.preset, true)
  assert.equal(create.input.sample, true)
  assert.equal(create.input.company, sample.company)
  await respond(create, { ...saved(sample), scopeRevision: 0 })
  await respond(create, { ...saved(sample), requestId: 'unrelated' })
  await frame.getByText('正在保存到 Xpert', { exact: true }).waitFor()
  assert.equal(await heading('财务概览').count(), 0)
  await respond(create, saved(sample))
  await expectSelection(sample, '2026-11')
  await heading('财务概览').waitFor()
  assert.equal(await button('重置演练').count(), 0)
  await noEmbeddedChat()
  await p.setViewportSize({ width: 1200, height: 820 })
  await click('引用到对话', main)
  const locator = await next('executeAction', 1, 'quote')
  const reference = ledgerQuote([sample], locator.input)
  assert.ok(reference)
  await respond(locator, action({ reference }))
  const insert = await next('invokeClientCommand', 1)
  assert.equal(insert.commandKey, 'assistant.composer.append_references')
  assert.deepEqual(insert.payload.references, [reference])
  await respond(insert, { type: 'clientCommandResult', result: { success: true, status: 'appended' } })
  await frame
    .getByText(/已加入对话草稿/)
    .first()
    .waitFor()
  await click('经营协作', main)
  await heading('财务团队').waitFor()
  await noEmbeddedChat()
  await click('财务报表', frame.getByRole('navigation'))
  await heading('财务报表').waitFor()
  await noEmbeddedChat()
  await click('凭证录入', frame.getByRole('navigation'))
  await heading('凭证录入').waitFor()
  await p.evaluate(() => window.init(1, 'en-US', 'dark'))
  await heading('Voucher entry').waitFor()
  await noEmbeddedChat()
  await p.evaluate(() => window.init(1))
  await heading('凭证录入').waitFor()
  await click('财务概览')
  await click('新建账簿', main)
  await field('核算主体').fill('云杉设计')
  await click('建账并录入期初')
  const attempt = await next('executeAction', 1, 'createBook')
  await respond(attempt, action({ ok: false, code: 'domain_rejected', message: '名称冲突' }))
  await frame.getByText('名称冲突', { exact: true }).waitFor()
  await click('返回核对')
  assert.equal(await field('核算主体').inputValue(), '云杉设计')
  await field('核算主体').fill('云杉设计一部')
  await click('建账并录入期初')
  const custom = await next('executeAction', 1, 'createBook')
  assert.equal(custom.input.company, '云杉设计一部')
  let draft = createBook('custom', custom.input.company, custom.input.name, custom.input.sample)
  await respond(custom, saved(draft))
  await expectSelection(draft, '2026-10')
  await heading('期初余额').waitFor()
  await click('填入示例期初')
  assert.ok(await frame.getByRole('button', { name: '审核并启用', exact: true }).isDisabled())
  await click('暂存期初')
  const saveOpening = await next('executeAction', 1, 'runCommand')
  assert.equal(saveOpening.input.command.activate, false)
  const parked = execute(draft, saveOpening.input.periodId, saveOpening.input.command, 'zh-CN')
  assert.equal(parked.ok, true)
  draft = parked.book
  await respond(saveOpening, saved(draft))
  await expectSelection(draft, '2026-10')
  const activate = async () => {
    await click('审核并启用')
    await click('确认启用')
    const request = await next('executeAction', 1, 'runCommand')
    const { entityId, bookId, periodId, command, expectedRevision } = request.input
    assert.deepEqual(
      [entityId, bookId, periodId, expectedRevision],
      [draft.entityId, draft.id, '2026-10', draft.revision]
    )
    assert.equal(command.type, 'opening')
    assert.equal(command.activate, true)
    assert.equal(command.entries[0].debit, 5000000)
    return request
  }
  await respond(await activate(), action({ ok: false, code: 'domain_rejected', message: '请复核期初' }))
  await click('返回核对')
  await heading('期初余额').waitFor()
  assert.equal(await field('借方期初 1').inputValue(), '50000.00')
  const retry = await activate()
  const result = execute(draft, retry.input.periodId, retry.input.command, 'zh-CN')
  assert.equal(result.ok, true)
  await respond(retry, saved(result.book))
  await heading('凭证录入').waitFor()

  await noEmbeddedChat()

  // A stale revision requires a confirmed re-read. Never replay the previous command.
  await click('批量拟稿 (5)')
  await click('生成草稿 (5)')
  const generate = await next('executeAction', 1, 'runCommand')
  assert.equal(generate.input.command.type, 'generate')
  assert.equal(generate.input.expectedRevision, result.book.revision)
  await respond(generate, action({ ok: false, code: 'stale_version', message: '账簿已有更新' }))
  await click('重新读取账簿')
  await respond(await next('requestData', 1), data([result.book, sample]))
  await heading('财务概览').waitFor()
  assert.ok((await field('切换账簿').innerText()).includes(draft.company))
  await click('凭证录入')
  await click('批量拟稿 (5)')
  await click('生成草稿 (5)')
  // An ostensibly successful receipt for another book cannot be applied or replayed.
  await respond(await next('executeAction', 1, 'runCommand'), saved(sample))
  await click('返回核对')
  await click('生成草稿 (5)')
  await click('重新读取账簿')
  await respond(await next('requestData', 1), data([result.book, sample]))
  await heading('财务概览').waitFor()
  await click('凭证录入')
  await click('批量拟稿 (5)')
  await click('生成草稿 (5)')
  const late = await next('executeAction', 1, 'runCommand')
  await p.evaluate(() => window.init(2))
  const stale = await next('requestData', 2)
  await p.evaluate(() => window.init(3, 'en-US', 'dark'))
  const current = await next('requestData', 3)
  await respond(stale, data([result.book]))
  await respond(late, saved(result.book))
  await respond(current, data([sample]))
  await expectSelection(sample, '2026-11', 3)
  await heading('Financial overview').waitFor()
  assert.ok(!(await frame.locator('body').innerText()).includes(draft.company))
  await p.evaluate(() => window.init(3))
  await heading('财务概览').waitFor()
  assert.ok((await field('切换账簿').innerText()).includes(sample.company))
  await click('现金/银行日记账')
  const changeContext = (revision, scopeRevision = revision) =>
    p.evaluate(({revision, scopeRevision}) => window.send({
      type: 'hostEvent', scopeRevision,
      event: { type: 'view.context.changed', source: 'chatkit', id: 'context', receivedAt: new Date().toISOString(),
        data: {revision, runtimeScope: {projectId: null, conversationId: 'thread'}} }
    }), {revision,scopeRevision})
  await changeContext(4)
  await respond(await next('requestData', 4), data([sample]))
  await expectSelection(sample, '2026-11', 4)
  await heading('现金/银行日记账').waitFor()
  await changeContext(3)
  await changeContext(5,6)
  await changeContext(5)
  await respond(await next('requestData', 5), data([result.book,sample]))
  await expectSelection(sample, '2026-11', 5)
  assert.deepEqual(await p.evaluate(() => window.preference), {ledger: selector(sample),month:'2026-11'})
  await p.evaluate(() => window.send({type:'init',scopeRevision:6,viewState:window.preference}))
  await respond(await next('requestData', 6), data([result.book,sample]))
  await expectSelection(sample, '2026-11', 6)
  assert.ok((await field('切换账簿').innerText()).includes(sample.company))
  await p.evaluate(() => window.send({type:'init',scopeRevision:7,viewState:window.preference}))
  await respond(await next('requestData', 7), data([result.book]))
  await expectSelection(result.book, '2026-10', 7)
  assert.ok(!(await frame.locator('body').innerText()).includes(sample.company))
  assert.equal(await p.evaluate(() => window.requests.length), cursor)
  assert.deepEqual(errors, [])
  console.log(
    'Xpert Finance · isolated frame, session hydration, scoped actions, failure recovery, host-only chat and stale replies passed'
  )
} finally {
  await browser.close()
}
