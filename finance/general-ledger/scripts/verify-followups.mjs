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
const rolePages = { director: 'overview', reviewer: 'review', accountant: 'journal' }
const data = demoBook('zh-CN')
const card = {
  id: 'sample-task',
  voucherId: 'sample-sale',
  date: '2026-12-10',
  summary: '星河商贸销售收入',
  amount: 500000,
  period: '2026-12',
  round: 1,
  version: 3,
  stage: 'review',
  role: 'reviewer',
  claim: 'eligible',
  notice: 'new',
  assistant: 'submitted',
  advice: '请核对银行收款 3,000 元及客户挂账 2,000 元的依据。',
  canResume: false,
  paused: false,
  since: '2026-12-20T15:44:00Z',
  history: [{ stage: 'review', event: 'opened', at: '2026-12-20T15:44:00Z' }]
}
const period = {
  id: card.period,
  status: 'open',
  published: false,
  sources: [],
  vouchers: [
    {
      id: card.voucherId,
      date: card.date,
      summary: card.summary,
      kind: 'regular',
      revision: 2,
      author: 'maker',
      evidence: '演练收款确认记录与销售单',
      status: 'pending',
      entries: [
        { code: '1002', debit: 300000, credit: 0, flow: 'sales' },
        { code: '1122', debit: 200000, credit: 0, aux: '星河商贸' },
        { code: '5001', debit: 0, credit: 500000 }
      ]
    }
  ],
  monthCloseStatus: { delivered: false, completed: ['prepare_accounts', 'check_journals'] }
}
const target = {
  ...data,
  id: 'sample-book',
  entityId: 'sample-entity',
  company: '两人月结验收（演练）',
  name: '月结主账',
  team: { members: [] },
  monthCloseProjectId: 'example',
  periods: [...data.periods.slice(0, 1), period]
}
const node = {
  entityId: target.entityId,
  bookId: target.id,
  periodId: period.id,
  pipelineInstanceId: 'close',
  pipelineNodeId: 'follow',
  pipelineRoundId: 'first'
}
const ref = (b) => ledgerReference(b.entityId, b.id)
const opposite = { ledger: ref(data), month: '2026-11' }

async function test(width, role, mode, locale = 'zh-CN') {
  const page = await browser.newPage({ viewport: { width, height: 900 }, offline: true, reducedMotion: 'reduce' })
  page.setDefaultTimeout(4000)
  const errors = [],
    actions = []
  const item = { ...card }
  const home = rolePages[role]
  const isDirector = role === 'director'
  const grants = jobRoles.find((row) => row.key === role).access.views[0].pages
  const book = structuredClone(target)
  const journal = book.periods.at(-1).vouchers[0]
  let reads = 0
  let present = mode !== 'generate'
  if (role === 'reviewer') book.team.as = mode === 'post' ? 'post' : 'review'
  if (role === 'accountant') book.team.as = 'prepare'
  if (mode === 'self') item.claim = 'self'
  if (mode === 'other') item.claim = 'taken'
  if (mode === 'post') {
    item.stage = 'post'
    item.claim = 'mine'
    journal.status = 'approved'
  }
  if (mode === 'correct') {
    item.stage = 'correct'
    item.claim = 'mine'
    item.role = 'accountant'
    journal.status = 'returned'
    journal.reason = '请核对收款凭据'
  }
  if (['retry', 'unknown', 'restricted'].includes(mode)) {
    item.assistant = 'unavailable'
    item.canRetry = mode !== 'unknown'
    if (mode === 'restricted') book.team.as = 'prepare'
  }
  if (mode === 'verify') {
    item.stage = 'verify'
    item.claim = 'none'
    item.role = 'director'
    item.canResume = true
  }
  if (isDirector) {
    item.claim = 'none'
    delete item.amount
    delete item.summary
    delete item.voucherId
    delete item.advice
  }
  page.on('pageerror', (e) => errors.push(e.message))
  await page.exposeFunction('respond', (request) => {
    const { actionKey, input, parameters, query } = request
    if (request.type === 'requestData') {
      const pageKey = query.parameters?.pageKey ?? home
      const grant = grants.find((g) => g.pageKey === pageKey)
      assert.ok(grant)
      const b = projectBook(book, role, pageKey, grant)
      const pending = mode === 'async' && reads === 0
      reads++
      b.followUps = present ? [pending ? { ...item, assistant: 'running', advice: undefined } : item] : []
      if (pageKey === 'close' && isDirector)
        assert.equal(b.operationsAllowed.includes('reconcileFollowUps'), mode !== 'restricted')
      if (pageKey === 'review') assert.ok(b.operationsAllowed.includes('claimFollowUp'))
      return {
        type: 'data',
        data: {
          item: {
            mode: 'platform',
            persistence: 'database',
            version: 1,
            books: [projectBook(data, role, pageKey, grant), b],
            collaborationCode: mode === 'self' || role === 'accountant' ? 'maker' : 'checker',
            assistantRole: role,
            homePage: home,
            pageKey,
            pageKeys: grants.map((g) => g.pageKey),
            bookRefs: { [book.id]: ref(book), [data.id]: ref(data) }
          }
        }
      }
    }
    actions.push({ actionKey, input, parameters })
    if (actionKey === 'claimFollowUp') {
      item.version++
      if (mode === 'conflict') {
        item.claim = 'taken'
        return { type: 'actionResult', result: { success: false } }
      }
      item.claim = 'mine'
    } else if (actionKey === 'reconcileFollowUps' && input.retry) {
      item.canRetry = false
      item.assistant = 'running'
      item.version++
      item.history = [...item.history, { stage: 'review', event: 'retry', at: '2026-12-21T15:44:00Z' }]
    } else if (actionKey === 'reconcileFollowUps') present = true
    else throw Error('Unexpected write')
    return { type: 'actionResult', result: { success: true, data: { ok: true, count: 1 } } }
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
      parameters: mode === 'invalid' ? { ...node, entityId: 'wrong' } : node,
      opposite,
      locale
    }
  )
  const f = page.frameLocator('iframe')
  const button = (name) => f.getByRole('button', { name, exact: true })
  const region = f.getByRole('region', { name: locale === 'zh-CN' ? '月结整改' : 'Close follow-ups' })
  const match = (str) => region.getByText(str, { exact: true }).first().waitFor()
  async function check() {
    const overflow = await f.locator('.fn-pane').evaluate((el) => el.scrollWidth - el.clientWidth)
    assert.ok(overflow <= 2, 'Overflow ' + overflow + ' ' + width + ' ' + mode)
    if (shots) await page.screenshot({ path: shots + '/follow-' + mode + '-' + width + '.png' })
  }
  try {
    if (mode === 'invalid') {
      await f.getByText(/节点的账簿或期间不可用/).waitFor()
      assert.equal(await f.locator('.fn-pane').count(), 0)
      return
    }
    await region.waitFor()
    assert.match(await f.locator('.fn-book').innerText(), /月结主账/)
    assert.match(await f.locator('.fn-month').innerText(), /12|December/)
    if (mode === 'generate') {
      await button('核查并生成整改任务').click()
      await match('待复核')
      assert.deepEqual(actions, [
        {
          actionKey: 'reconcileFollowUps',
          input: { bookId: book.id, entityId: book.entityId, periodId: period.id },
          parameters: { pageKey: 'close' }
        }
      ])
      assert.ok(await button('定位或续办月结').isDisabled())
      assert.ok(!(await region.innerText()).includes(card.summary))
      await check()
    } else if (mode === 'retry') {
      await button('重新请助手跟进').click()
      await match('助手正在核对…')
      assert.equal(await button('重新请助手跟进').count(), 0)
      assert.deepEqual(actions, [
        {
          actionKey: 'reconcileFollowUps',
          input: {
            bookId: book.id,
            entityId: book.entityId,
            periodId: period.id,
            retry: { id: card.id, version: card.version }
          },
          parameters: { pageKey: 'close' }
        }
      ])
      await button('记录').click()
      await f.getByText('重新派发 · 待复核').waitFor()
    } else if (mode === 'restricted' || mode === 'unknown') {
      await match('待复核')
      assert.equal(await button('重新请助手跟进').count(), 0)
      assert.deepEqual(actions, [])
    } else if (mode === 'verify') {
      await match('待复验')
      assert.ok(await button('定位或续办月结').isEnabled())
    } else if (mode === 'review') {
      assert.equal(await f.getByRole('button', { name: /批量复核/ }).count(), 0)
      await button('认领任务').click()
      await button('去复核').waitFor()
      assert.deepEqual(actions, [
        {
          actionKey: 'claimFollowUp',
          input: { bookId: book.id, entityId: book.entityId, periodId: period.id, id: card.id, version: card.version },
          parameters: { pageKey: 'review' }
        }
      ])
      await check()
      await button('记录').click()
      await f.getByRole('heading', { name: '整改记录' }).waitFor()
      await f.getByText('创建任务 · 待复核').waitFor()
      await f.getByRole('dialog').getByText('助手建议', { exact: true }).waitFor()
      await f.getByRole('dialog').getByText('办理权限以系统校验为准', { exact: true }).waitFor()
      await page.keyboard.press('Escape')
      await button('去复核').click()
      await button('复核通过').waitFor()
      await button('退回修改').waitFor()
    } else if (mode === 'conflict') {
      await button('认领任务').click()
      await match('其他经办人已接手。')
      await region.getByRole('alert').waitFor()
      assert.equal(await button('认领任务').count(), 0)
      assert.equal(await button('去复核').count(), 0)
      assert.equal(actions.length, 1)
    } else if (mode === 'async') {
      await match('助手正在核对…')
      await match(card.advice)
      await match('助手建议')
      await match('办理权限以系统校验为准')
      assert.equal(reads, 2)
      assert.deepEqual(actions, [])
    } else if (mode === 'post') {
      await button('去记账').click()
      await button('确认记账').waitFor()
      assert.equal(await button('复核通过').count(), 0)
    } else if (mode === 'correct') {
      await button('去补正').click()
      await button('提交复核').waitFor()
      await check()
    } else {
      const en = locale === 'en-US'
      if (mode === 'self') await match('等待其他有权复核的真人认领或办理，你是制单人，不能审核或退回这张凭证。')
      await check()
      assert.equal(await button(en ? 'Claim task' : '认领任务').count(), 0)
      await button(en ? 'View voucher' : '查看凭证').click()
      await region.getByText(card.summary, { exact: true }).waitFor()
      assert.equal(await button(en ? 'Approve' : '复核通过').count(), 0)
      assert.equal(await button(en ? 'Return for edits' : '退回修改').count(), 0)
      assert.deepEqual(actions, [])
    }
    assert.deepEqual(errors, [])
  } catch (err) {
    console.error(
      mode,
      width,
      errors,
      await f
        .locator('body')
        .innerText()
        .then((t) => t.slice(0, 390))
        .catch(() => '-')
    )
    throw err
  } finally {
    await page.close()
  }
}
try {
  if (shots) await mkdir(shots, { recursive: true })
  for (const width of [1350, 390]) {
    for (const mode of ['generate', 'verify', 'retry', 'unknown', 'restricted']) await test(width, 'director', mode)
    for (const mode of ['review', 'post', 'self', 'invalid', 'async', 'conflict']) await test(width, 'reviewer', mode)
    await test(width, 'reviewer', 'other', 'en-US')
    await test(width, 'accountant', 'correct')
    console.log(
      'Follow-up node focus, stale location, generation, role boundaries, claim, contention, gated assistant retries, async advice, post, correction and resumption passed at ' +
        width +
        'px.'
    )
  }
} finally {
  await browser.close()
}
