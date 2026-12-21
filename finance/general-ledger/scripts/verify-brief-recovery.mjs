// Sandbox the built iframe with a synthetic project. No platform or ledger writes.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { demoBook } from '../dist/simulation/actions.js'
import { jobRoles } from '../dist/lib/job-roles.js'
import { projectBook } from '../dist/lib/job-access.js'
import { ledgerReference } from '../dist/lib/ledger-tools.js'
import fixture from '../preview.config.mjs'
const html = await readFile(new URL('../dist/remote-components/finance/frame.html', import.meta.url), 'utf8')
const browser = await chromium.launch()
const shots = process.env.FINANCE_SCREENSHOTS
const grants = jobRoles.find((row) => row.key === 'director').access.views[0].pages
const periodId = '2026-12'
const values = {
  summary: '本月利润与上期持平，现金回流改善。',
  risk: '回款进度仍待核查',
  followUp: '核查账龄并跟进回款',
  responsible: '业务负责人',
  dueDate: '2027-01-08',
  decision: '是否调整信用政策',
  reason: '助手执行中断，尚未登记正式成果。'
}
async function test(width, mode) {
  const locale = 'zh-CN'
  const book = demoBook(locale)
  book.team = { members: [], ...(mode === 'restricted' ? { as: 'prepare' } : {}) }
  book.monthCloseProjectId = 'example'
  book.revision = 77
  book.periods = [
    {
      id: periodId,
      status: 'closed',
      published: true,
      vouchers: [],
      sources: [],
      monthCloseStatus: { delivered: mode === 'accepted', completed: ['load_signed', 'analyze'] }
    }
  ]
  const page = await browser.newPage({ viewport: { width, height: 930 }, offline: true, reducedMotion: 'reduce' })
  page.setDefaultTimeout(4500)
  const errors = [],
    reads = [],
    writes = []
  page.on('pageerror', (err) => errors.push(err.message))
  let state = mode === 'accepted' ? 'accepted' : 'missing'
  const node = {
    entityId: book.entityId,
    bookId: book.id,
    periodId,
    pipelineInstanceId: 'close',
    pipelineNodeId: 'brief',
    pipelineRoundId: 'second'
  }
  const opposite = {}
  await page.exposeFunction('respond', (request) => {
    const { actionKey, input, parameters } = request
    if (request.type === 'requestData') {
      const pageKey = request.query.parameters?.pageKey ?? 'overview'
      const b = projectBook(
        book,
        'director',
        pageKey,
        grants.find((g) => g.pageKey === pageKey)
      )
      return {
        type: 'data',
        data: {
          item: {
            mode: 'platform',
            persistence: 'database',
            version: 1,
            books: [b],
            assistantRole: 'director',
            homePage: 'overview',
            pageKey,
            pageKeys: grants.map((g) => g.pageKey),
            bookRefs: { [book.id]: ledgerReference(book.entityId, book.id) }
          }
        }
      }
    }
    assert.deepEqual(parameters, { pageKey: 'close' })
    const target = { entityId: book.entityId, bookId: book.id, periodId }
    if (actionKey === 'briefRecovery') {
      assert.deepEqual(input, target)
      reads.push(input)
      if (mode === 'unavailable') return { type: 'actionResult', result: { success: false } }
      const data = {
        state,
        reportVersion: 1,
        generation: 2,
        revision: book.revision,
        basis: 'a'.repeat(64),
        analysis: '利润与现金的差额源于应收增加。',
        amounts: { profit: 500000, cashChange: 300000, cashProfitGap: -200000 },
        ...(state === 'missing' ? {} : { source: mode === 'accepted' ? 'assistant' : 'human', summary: '已收到简报' })
      }
      return { type: 'actionResult', result: { success: true, data } }
    }
    assert.equal(actionKey, 'supplementBrief')
    writes.push(input)
    assert.match(input.requestId, /^[\da-f-]{36}$/)
    assert.deepEqual(input, {
      ...target,
      ...values,
      requestId: input.requestId,
      basis: 'a'.repeat(64),
      expectedRevision: 77
    })
    state = 'registered'
    book.revision++
    return {
      type: 'actionResult',
      result: mode === 'unknown' ? { success: false } : { success: true, data: { registered: true } }
    }
  })
  await page.evaluate(
    ({ html, theme, parameters, opposite, locale }) => {
      const frame = document.createElement('iframe')
      frame.sandbox = 'allow-scripts'
      frame.style.cssText = 'width:100vw;height:100vh;display:block;border:0'
      const base = {
        channel: 'xpertai.remote_component',
        protocolVersion: 1,
        scopeRevision: 1,
        instanceId: 'follow-ups'
      }
      const send = (m) => frame.contentWindow.postMessage({ ...base, ...m }, '*')
      addEventListener('message', async (e) => {
        if (e.source !== frame.contentWindow) return
        const { type, requestId } = e.data
        if (type === 'ready') send({ type: 'init', initialQuery: { parameters }, viewState: opposite, locale, theme })
        if (type === 'requestData' || type === 'executeAction') send({ requestId, ...(await window.respond(e.data)) })
      })
      document.body.style.margin = '0'
      frame.srcdoc = html
      document.body.appendChild(frame)
    },
    {
      html,
      theme: { ...fixture.hostContext.theme, mode: locale === 'en-US' ? 'dark' : 'light' },
      parameters: node,
      opposite,
      locale
    }
  )
  const f = page.frameLocator('iframe')
  const button = (name) => f.getByRole('button', { name, exact: true })
  const check = async (label) => {
    assert.ok((await f.locator('.fn-pane').evaluate((el) => el.scrollWidth - el.clientWidth)) <= 2, 'overflow ' + label)
    if (shots) await page.screenshot({ path: shots + '/brief-' + label + '-' + width + '.png' })
  }
  try {
    await f.locator('.fi-close').waitFor()
    if (mode === 'restricted') {
      assert.equal(reads.length, 0)
      assert.equal(await button('补交经营简报').count(), 0)
      return
    }
    if (mode === 'unavailable' || mode === 'accepted') {
      await f.getByText(mode === 'accepted' ? /沈知衡 · 待核验/ : /简报尚未确认/).waitFor()
      assert.equal(await button('补交经营简报').count(), 0)
      assert.equal(await button('定位或续办月结').count(), 0)
      return
    }
    await button('补交经营简报').click()
    for (const [key, value] of Object.entries(values)) await f.locator('[name="' + key + '"]').fill(value)
    const risk = f.locator('[name=risk]')
    await risk.fill('人工写入金额100')
    await button('核对并补交').click()
    await f.getByText(/请用文字描述/).waitFor()
    await risk.fill(values.risk)
    await check('edit')
    await button('核对并补交').click()
    await f.getByRole('alertdialog').getByText('取消', { exact: true }).click()
    assert.equal(writes.length, 0)
    await button('核对并补交').click()
    await button('确认补交').click()
    if (mode === 'unknown') {
      await f.getByText(/登记结果未确认/).waitFor()
      await button('重新读取').click()
    }
    await f.getByText(/真人补交 · 待核验/).waitFor()
    assert.equal(writes.length, 1)
    assert.equal(await button('补交经营简报').count(), 0)
    assert.equal(await button('定位或续办月结').count(), 0)
    await check('registered')
    state = 'delivered'
    await button('刷新交付状态').click()
    await f.getByText(/真人补交 · 已核验/).waitFor()
    assert.equal(writes.length, 1)
    assert.equal(await f.locator('.fi-close li[data-done="true"]').count(), 5)
    assert.ok(reads.length >= 3 && reads.length <= 6)
  } finally {
    await page.close()
    assert.deepEqual(errors, [])
  }
}
try {
  if (shots) await mkdir(shots, { recursive: true })
  for (const [width, mode] of [
    [1350, 'normal'],
    [390, 'normal'],
    [390, 'unknown'],
    [1350, 'accepted'],
    [1350, 'unavailable'],
    [1350, 'restricted']
  ]) {
    await test(width, mode)
    console.log('Verified', width, mode)
  }
} finally {
  await browser.close()
}
