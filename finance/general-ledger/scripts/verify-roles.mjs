import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { jobRoles } from '../dist/lib/job-roles.js'
import { projectBook } from '../dist/lib/job-access.js'
import { demoBook } from '../dist/simulation/actions.js'
import { ledgerReference } from '../dist/lib/ledger-tools.js'
import fixture from '../preview.config.mjs'

const html = await readFile(new URL('../dist/remote-components/finance/frame.html', import.meta.url), 'utf8')
const browser = await chromium.launch()
const sample = demoBook('zh-CN')
const shots = process.env.FINANCE_SCREENSHOTS
if (shots) await mkdir(shots, { recursive: true })
try {
  for (const width of [1350, 704, 390])
    for (const { key: role, access } of jobRoles) {
      const page = await browser.newPage({ viewport: { width, height: 910 }, offline: true, reducedMotion: 'reduce' })
      page.setDefaultTimeout(6000)
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      const home = access.landing.pageKey,
        grants = access.views[0].pages
      await page.exposeFunction('query', (key) => {
        const grant = grants.find((g) => g.pageKey === (key ?? home))
        assert.ok(grant)
          // The solo appointment is intentionally tested against a personal
          // book. A collaborative sample is rejected by the same access guard
          // used by the live View, which otherwise hides the real failure
          // behind the later .fi-insight wait.
          const source = role === 'solo' ? { ...sample, workflowMode: 'solo' } : sample
          const b = projectBook(source, role, grant.pageKey, grant)
        return {
          mode: 'platform',
          persistence: 'database',
          version: 1,
          books: [b],
          assistantRole: role,
          homePage: home,
          pageKey: grant.pageKey,
          pageKeys: grants.map((g) => g.pageKey),
          bookRefs: { [b.id]: ledgerReference(b.entityId, b.id) }
        }
      })
      await page.evaluate(
        ({ html, theme }) => {
          const f = document.createElement('iframe')
          f.sandbox = 'allow-scripts'
          f.style.cssText = 'width:100vw;height:100vh;display:block;border:0'
          const base = {
            channel: 'xpertai.remote_component',
            protocolVersion: 1,
            scopeRevision: 1,
            instanceId: 'roles-check'
          }
          const send = (m) => f.contentWindow.postMessage({ ...base, ...m }, '*')
          addEventListener('message', async (e) => {
            if (e.source !== f.contentWindow) return
            const { type, query, requestId, commandKey } = e.data
            if (type === 'ready') send({ type: 'init', locale: 'zh-CN', theme })
            if (type === 'requestData')
              send({ requestId, type: 'data', data: { item: await window.query(query.parameters?.pageKey) } })
            if (type === 'invokeClientCommand') {
              window.lastCommand = commandKey
              send({ requestId, type: 'clientCommandResult', result: { success: true } })
            }
          })
          document.body.style.margin = '0'
          f.srcdoc = html
          document.body.appendChild(f)
        },
        { html, theme: fixture.hostContext.theme }
      )
      const frame = page.frameLocator('iframe')
      const button = (name) => frame.getByRole('button', { name, exact: true })
      const snap = async (key) => {
        await frame.locator('.fi-insight').waitFor()
        await frame.locator('.fn-main').evaluate(async (el) => {
          await el.ownerDocument.fonts.ready
        })
        if (shots) await page.screenshot({ path: shots + '/' + key + '-' + width + '.png' })
        const overflow = await frame.locator('.fn-pane').evaluate((el) => el.scrollWidth - el.clientWidth)
        assert.ok(overflow < 3, key + ' overflow ' + width + ' ' + overflow)
        assert.deepEqual(errors, [])
      }
      await snap(role)
      if (role === 'director') {
        await frame.getByText('资金走势', { exact: true }).waitFor()
        await button('进入结账').click()
        await frame
          .getByRole('heading', { name: /月结检查/ })
          .waitFor()
          .catch(async (e) => {
            console.log(
              errors,
              await frame
                .locator('body')
                .innerText()
                .then((x) => x.slice(-140))
            )
            throw e
          })
        await snap('close')
        await button('查看财务报表').click()
        await frame.locator('.fn-statement').waitFor()
        await snap('reports')
        await frame.locator('.fn-statement button').first().click()
        await frame.getByRole('dialog').waitFor()
        await page.keyboard.press('Escape')
      }
      if (role === 'analyst') {
        await frame
          .getByText(/9,000\.00/)
          .first()
          .waitFor()
        await button('多栏透视').click()
        await snap('pivot')
      }
      if (role === 'accountant' || role === 'reviewer') {
        await button('请助手分析').click()
        await page.waitForFunction(() => window.lastCommand === 'assistant.chat.send_message')
        await frame.getByText(/已请求查账/).waitFor()
      }
      assert.deepEqual(errors, [])
      console.log('verified', role, width)
      await page.close()
    }
} finally {
  await browser.close()
}
