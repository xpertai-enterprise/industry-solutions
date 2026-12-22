import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { parse } from 'yaml'
import plugin from '../dist/index.js'
import { projectBook } from '../dist/lib/job-access.js'
import { SLOT, workbenchManifests } from '../dist/lib/workbench.js'
import { createBook } from '../dist/simulation/fixtures.js'
import { demoBook } from '../dist/simulation/actions.js'
import { ledgerReference } from '../dist/lib/ledger-tools.js'
import { ledgerQuote } from '../dist/lib/quote.js'
import fixture from '../preview.config.mjs'

for (const template of plugin.templates) {
  const yaml = await readFile(new URL('../dist/' + template.key + '.yaml', import.meta.url), 'utf8')
  assert.deepEqual(parse(yaml), parse(template.dslContent))
  assert.ok(!Object.hasOwn(parse(yaml).team, 'id'))
}
const { chromium } = createRequire(import.meta.url)('playwright')
const [manifest] = workbenchManifests('agent', SLOT)
const html = await readFile(new URL('../dist/remote-components/finance/frame.html', import.meta.url), 'utf8')
assert.ok(!html.includes('window.financePreview = '))
assert.deepEqual(
  manifest.clientCommands.map((c) => c.key),
  [
    'assistant.chat.send_message',
    'assistant.composer.insert',
    'workbench.navigation.open',
    'event-subscription.open',
    'assistant.composer.append_references'
  ]
)
const sample = demoBook('zh-CN')
const fullPages = [
  'overview',
  'team',
  'cashbook',
  'banking',
  'journal',
  'documents',
  'review',
  'settlement',
  'subledger',
  'payroll',
  'ledger',
  'balance',
  'fx',
  'close',
  'reports',
  'analysis',
  'setup',
  'opening',
  'accounts',
  'controls',
  'migration',
  'handover',
  'audit'
]
const selector = (book) => ledgerReference(book.entityId, book.id)
const data = (books, pageKey = 'overview') => ({
  type: 'data',
  data: {
    item: {
      mode: 'platform',
      persistence: 'database',
      version: 1,
      books: books.map((b) => (['overview', 'reports'].includes(pageKey) ? projectBook(b, 'director', pageKey) : b)),
      bookRefs: Object.fromEntries(books.map((book) => [book.id, selector(book)])),
      assistantRole: 'director',
      pageKey,
      pageKeys: fullPages
    }
  }
})
const action = (result) => ({ type: 'actionResult', result: { success: true, data: result } })
const saved = (book) => action({ ok: true, book, bookRef: selector(book), message: '已保存' })
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({
    offline: true,
    serviceWorkers: 'block',
    viewport: { width: 1200, height: 820 },
    reducedMotion: 'reduce'
  })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) errors.push('unexpected external request')
  })
  page.on('websocket', () => errors.push('unexpected socket'))
  await page.evaluate(
    ({ html, theme }) => {
      const frame = document.createElement('iframe')
      frame.style.cssText = 'width:100vw;height:100vh;display:block;border:0'
      frame.sandbox = 'allow-scripts'
      const envelope = { channel: 'xpertai.remote_component', protocolVersion: 1, instanceId: 'host-check' }
      window.requests = []
      window.commands = []
      window.send = (message) => frame.contentWindow.postMessage({ ...envelope, ...message }, '*')
      window.init = (scopeRevision = 1, locale = 'zh-CN') => window.send({ type: 'init', scopeRevision, locale, theme })
      window.addEventListener('message', (event) => {
        if (event.source !== frame.contentWindow || event.data?.channel !== envelope.channel) return
        const message = event.data
        if (message.type === 'ready') window.init()
        if (['requestData', 'executeAction'].includes(message.type)) window.requests.push(message)
        if (message.type === 'invokeClientCommand') window.commands.push(message)
      })
      frame.srcdoc = html
      document.body.style.margin = '0'
      document.body.appendChild(frame)
    },
    { html, theme: fixture.hostContext.theme }
  )
  const frame = page.frameLocator('iframe')
  const heading = (name) => frame.getByRole('heading', { name, exact: true, level: 1 })
  const navigation = frame.getByRole('navigation')
  const button = (name, scope = frame) => scope.getByRole('button', { name, exact: true })
  const next = async (type, actionKey) => {
    await page.waitForFunction(
      ({ type, actionKey }) =>
        window.requests.some((x) => x.type === type && (!actionKey || x.actionKey === actionKey)),
      { type, actionKey }
    )
    return page.evaluate(
      ({ type, actionKey }) => {
        const index = window.requests.findIndex((x) => x.type === type && (!actionKey || x.actionKey === actionKey))
        return window.requests.splice(index, 1)[0]
      },
      { type, actionKey }
    )
  }
  const respond = (request, body) =>
    page.evaluate(
      ({ request, body }) =>
        window.send({ requestId: request.requestId, scopeRevision: request.scopeRevision, ...body }),
      { request, body }
    )
  const first = await next('requestData')
  assert.equal(first.scopeRevision, 1)
  await respond(first, data([sample], 'overview'))
  await heading('财务概览').waitFor()

  await button('财务报表', navigation).click()
  const reports = await next('requestData')
  assert.deepEqual(reports.query?.parameters, { pageKey: 'reports' })
  await respond(reports, data([sample], 'reports'))
  await heading('财务报表').waitFor()

  await button('财务概览', navigation).click()
  const overview = await next('requestData')
  await respond(overview, data([sample], 'overview'))
  await heading('财务概览').waitFor()
  await button('引用到对话').click()
  const quote = await next('executeAction', 'quote')
  assert.equal(quote.input.requestId, quote.requestId)
  const reference = ledgerQuote([sample], quote.input)
  assert.ok(reference)
  await respond(quote, action({ reference }))
  await page.waitForFunction(() => window.commands.some((x) => x.commandKey === 'assistant.composer.append_references'))
  const command = await page.evaluate(() =>
    window.commands.find((x) => x.commandKey === 'assistant.composer.append_references')
  )
  const caption = [sample.company, sample.name, reference.label.replace(/^Finance · /, '')].join(' · ')
  assert.deepEqual(command.payload.references, [{ ...reference, label: caption }])
  assert(!reference.text.includes(sample.company))
  await page.evaluate(
    (requestId) =>
      window.send({
        requestId,
        scopeRevision: 1,
        type: 'clientCommandResult',
        result: { success: true, status: 'appended' }
      }),
    command.requestId
  )
  await frame.getByText(/已加入对话草稿/).waitFor()
  const appendKey = 'assistant.composer.append_references'
  const appended = () => page.evaluate((key) => window.commands.filter((x) => x.commandKey === key), appendKey)
  for (const [reply, notice] of [
    [{ type: 'error', status: 403, message: 'FINANCE_ACTION_DENIED' }, /账号或岗位无权/],
    [{ type: 'error', status: 500, message: 'Unavailable' }, /未能生成引用/],
    [action({ reference: null }), /账簿版本或选择已变化/]
  ]) {
    await button('引用到对话').click()
    await respond(await next('executeAction', 'quote'), reply)
    await frame.getByText(notice).waitFor()
    assert.equal((await appended()).length, 1)
  }
  for (const [code, notice] of [
    ['unsupported', /聊天输入框尚未就绪/],
    ['composer_update_failed', /未收到聊天草稿的写入确认/]
  ]) {
    const before = (await appended()).length
    await button('引用到对话').click()
    await respond(await next('executeAction', 'quote'), action({ reference }))
    await page.waitForFunction(
      ({ key, before }) => window.commands.filter((x) => x.commandKey === key).length === before + 1,
      { key: appendKey, before }
    )
    await respond((await appended()).at(-1), { type: 'clientCommandResult', result: { success: false, code } })
    await frame.getByText(notice).waitFor()
    assert.equal((await appended()).length, before + 1)
  }
  assert.ok(!(await page.evaluate(() => window.commands.some((x) => x.commandKey === 'assistant.chat.send_message'))))


  await button('账簿管理', navigation).click()
  const setup = await next('requestData')
  await respond(setup, data([sample], 'setup'))
  await heading('账簿管理').waitFor()
  await button('新建账簿').click()
  await frame.getByLabel('核算主体', { exact: true }).fill('宿主验收企业')
  await button('建账并录入期初').click()
  const create = await next('executeAction', 'createBook')
  assert.equal(create.input.requestId, create.requestId)
  const draft = createBook('host-check', create.input.company, create.input.name, create.input.sample)
  await respond(create, saved(draft))
  const opening = await next('requestData')
  assert.deepEqual(opening.query?.parameters, { pageKey: 'opening' })
  await respond(opening, data([sample, draft], 'opening'))
  await heading('期初余额').waitFor()
  assert.equal(await frame.getByText('宿主验收企业', { exact: false }).count(), 1)
  assert.equal(errors.length, 0, errors.join('; '))
  console.log('host handshake, role entry, page navigation, quote and opening flow verified')
} finally {
  await browser.close()
}
