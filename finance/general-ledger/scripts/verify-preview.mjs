// Run after the package build. The only input is the local, self-contained preview.
import assert from 'node:assert/strict'
import { Book02Icon, Add01Icon } from '@hugeicons/core-free-icons'
import { ICON } from '../dist/lib/workbench.js'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const { chromium } = createRequire(import.meta.url)('playwright')
const preview = new URL('../dist/preview.html', import.meta.url)
const shots = process.env.FINANCE_SCREENSHOTS
const browser = await chromium.launch({ headless: true })

// Independent expected amounts from design/03-case.md, in whole yuan.
const months = [
  {
    month: 10,
    count: 5,
    opening: 50000,
    bank: 47000,
    ar: 12000,
    ap: 2000,
    wages: 4000,
    assets: 59000,
    revenue: 12000,
    cost: 3000,
    admin: 4000,
    profit: 5000,
    cash: -3000,
    activity: 41000
  },
  {
    month: 11,
    count: 10,
    opening: 47000,
    bank: 55900,
    ar: 5500,
    ap: 1200,
    wages: 4200,
    assets: 61400,
    revenue: 9000,
    cost: 1800,
    admin: 4200,
    profit: 3000,
    cash: 8900,
    activity: 55700
  }
]

async function exercise(width) {
  const page = await browser.newPage({
    viewport: { width, height: 900 },
    offline: true,
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
    acceptDownloads: true
  })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => {
    if (/^(?:https?|wss?):/.test(request.url())) errors.push('Unexpected external request')
  })
  page.on('websocket', () => errors.push('Unexpected socket'))
  const main = page.getByRole('main')
  const dialog = page.getByRole('dialog')
  const alert = page.getByRole('alertdialog')
  const button = (name, scope = main) => scope.getByRole('button', { name, exact: true })
  const click = (name, scope = main) => button(name, scope).click()
  const field = (name, scope = main) => scope.getByLabel(name, { exact: true })
  const fill = (name, value, scope) => field(name, scope).fill(value)
  const row = (text) => main.getByRole('row').filter({ hasText: text })
  const tab = (name) => main.getByRole('tab', { name, exact: true }).click()
  const contains = async (value, scope = main) => {
    assert.ok((await scope.innerText()).includes(value), 'Missing ' + value)
  }
  const finishDialog = async (name, scope = dialog) => {
    await click(name, scope)
    await scope.waitFor({ state: 'hidden' })
  }
  const confirm = (name) => finishDialog(name, alert)
  const changePeriod = async (month) => {
    await field('会计期间', page).click()
    const option = page.getByRole('option', { name: '2026 年 ' + month + ' 月', exact: true })
    await option.click()
    await option.waitFor({ state: 'hidden' })
  }
  const nav = async (name) => {
    const target = button(name, page.getByRole('navigation'))
    if (!(await target.isVisible())) await click('切换菜单', page)
    await target.click()
    await main.getByRole('heading', { level: 1, name, exact: true }).waitFor()
  }
  async function view(label) {
    // Radix marks the background aria-hidden while a dialog is open.
    const [scroll, client] = await page.locator('main').evaluate((el) => [el.scrollWidth, el.clientWidth])
    assert.ok(scroll <= client + 1, label + ' main overflow ' + scroll + '/' + client)
    if (shots) await page.screenshot({ path: shots + '/' + label + '-' + width + '.png', animations: 'disabled' })
  }

  async function newBook() {
    await click('新建账簿')
    await fill('核算主体', '云杉设计', dialog)
    await finishDialog('建账并录入期初')
    await click('填入示例期初')
    await fill('借方期初 1', '50000.01')
    if (width > 900) {
      await click('财务概览', page.getByRole('navigation'))
      await contains('有未保存的修改', alert)
      await confirm('取消')
      assert.equal(await field('借方期初 1').inputValue(), '50000.01')
    }
    assert.ok(await button('审核并启用').isDisabled(), 'Unbalanced opening could be activated')
    await fill('借方期初 1', '50000.00')
    await contains('借贷试算平衡')
    assert.ok(await button('审核并启用').isDisabled(), 'An unsaved opening must not be approved')
    await click('暂存期初')
    await contains('已暂存，待另一人复核')
    await view('opening')
    await click('审核并启用')
    await confirm('确认启用')
  }

  // Exercise a manual, multi-debit/multi-credit draft without affecting the accounting baseline.
  async function manual() {
    await click('手工制证')
    await fill('凭证摘要', '暂存测试凭证')
    await fill('制证依据', '模拟审批单 M01')
    await click('粘贴分录')
    await fill(
      '粘贴表格行',
      ['5602\t700\t\t管理部\t分摊 A', '5603\t300\t\t\t分摊 B', '2211\t\t700', '2241\t\t300'].join('\n'),
      dialog
    )
    await finishDialog('追加分录 (4)')
    await fill('分录 1 · 借方', '699.99')
    assert.ok(await button('提交复核').isDisabled())
    await click('保存草稿')
    await row('暂存测试凭证').getByRole('button').click()
    assert.equal(await field('分录 1 · 部门').inputValue(), '管理部')
    await click('分录 1 · 本行补差')
    assert.equal(await field('分录 1 · 借方').inputValue(), '700.00')
    assert.ok(await button('提交复核').isEnabled())
    await view('manual')
    await click('撤销草稿')
    await confirm('撤销草稿')
    assert.equal(await row('暂存测试凭证').count(), 0)
  }

  async function returnAndResubmit() {
    await row('项目 A 验收').getByRole('button').click()
    await click('R01')
    await contains('赊销，尚未收款', dialog)
    await finishDialog('关闭')
    await click('退回修改')
    assert.ok(await button('确认退回', dialog).isDisabled())
    await dialog.getByRole('textbox').fill('补充项目编号')
    await finishDialog('确认退回')
    await click('返回制证')
    await contains('补充项目编号')
    await fill('凭证摘要', '青禾文化 · 项目 A 验收 R01')
    await click('提交复核')
    await click('前往复核')
    await contains('项目 A 验收 R01')
    await click('返回清单')
  }

  async function postBatch({ month, count }) {
    await click('批量拟稿 (' + count + ')')
    if (month === 11) {
      const reversal = dialog.getByRole('checkbox', { name: /^C01-A / })
      await reversal.click()
      assert.ok(await button('生成草稿 (9)', dialog).isDisabled())
      await reversal.click()
    }
    await view('sources-' + month)
    await finishDialog('生成草稿 (' + count + ')')
    await view('journal-' + month)
    await click('批量送审 (' + count + ')')
    await confirm('提交复核')
    await click('前往复核 (' + count + ')')
    if (month === 10) await returnAndResubmit()
    await click('批量复核 (' + count + ')')
    await contains('王宁', alert)
    await confirm('复核通过')
    if (month === 11) {
      const reversal = row('C01-A').getByRole('checkbox')
      await reversal.click()
      await click('批量记账 (1)')
      assert.ok(await button('确认记账', alert).isDisabled(), 'An incomplete correction could be posted')
      await confirm('取消')
      await reversal.click()
    }
    await click('批量记账 (' + count + ')')
    await contains('陆远', alert)
    await view('post-' + month)
    await confirm('确认记账')
    assert.equal(await main.getByText('已记账', { exact: true }).count(), count)
  }

  async function closePeriod({ month, count }) {
    await click('期末检查')
    await view('close-' + month)
    await click('生成结转凭证')
    await confirm('生成并送审')
    // Already posted rows stay visible, but cannot enter a new sign-off batch.
    await button('批量复核 (1)').waitFor()
    assert.equal(await main.locator('tbody [role=checkbox]:disabled').count(), count)
    await click('批量复核 (1)')
    await contains('期末损益结转', alert)
    await confirm('复核通过')
    await click('批量记账 (1)')
    await confirm('确认记账')
    await click('期末检查')
    await click('确认结账')
    await confirm('锁定本期')
    await click('查看财务报表')
    await click('发布报表')
    await contains('云杉设计', alert)
    await confirm('确认发布')
    await contains('已结账 · 已发布 v1')
    await contains('已记账 ' + (count + 1) + ' 张')
    assert.equal(await button('发布报表').count(), 0)
  }

  const number = (n) =>
    n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace('-', '−')
  async function metric(label, expected, column = 1) {
    const line = main.getByRole('row').filter({ has: button(label, page) })
    const actual = await line.getByRole('cell').nth(column).innerText()
    assert.equal(actual.trim(), number(expected), label + ' column ' + column)
  }

  async function inspectReports(m) {
    await tab('资产负债表')
    await metric('货币资金', m.opening, 2)
    await metric('货币资金', m.bank)
    await metric('应收账款', m.ar)
    await metric('应付账款', m.ap)
    await metric('应付职工薪酬', m.wages)
    await metric('资产合计', m.assets)
    await metric('负债和所有者权益合计', m.assets)
    await view('assets-' + m.month)
    if (m.month === 11) {
      await metric('应收账款', 12000, 2)
      await click('应收账款 期初余额 12,000.00 取数明细')
      await finishDialog('查看凭证 2026-10 · 记-001')
      await contains('期间只读')
      await contains('2026-10-08')
      await click('返回上一页')
      await metric('应收账款', 5500)
      await click('应收账款')
      await click('领航信息', dialog)
      await contains('R03 · 项目验收单', dialog)
      await contains('R03-P · 银行回单', dialog)
      await view('receivable-trace')
      await finishDialog('关闭')
    }
    await tab('利润表')
    await metric('主营业务收入', m.revenue)
    await metric('主营业务成本', m.cost)
    await metric('管理费用', m.admin)
    await metric('本期利润', m.profit)
    if (m.month === 11) {
      await metric('本期利润', 8000, 2)
      await click('主营业务成本')
      for (const text of ['更正记录', 'P11', 'C01-A', 'C01-B']) await contains(text, dialog)
      await finishDialog('关闭')
    }
    await tab('现金流量表')
    await metric('经营活动现金流量净额', m.cash)
    await metric('现金净增加额', m.cash)
    await metric('期末现金余额', m.bank)
    await view('cash-' + m.month)
    const download = page.waitForEvent('download')
    await click('导出 CSV')
    const file = await download
    const csv = await readFile(await file.path(), 'utf8')
    assert.ok(csv.includes('云杉设计') && !csv.includes('宁松设计'))
    assert.ok(csv.includes('2026-' + m.month) && csv.includes('已发布 v1'))
    assert.ok(csv.includes('"现金净增加额",' + m.cash.toFixed(2) + ','))
    await file.delete()
    await nav('科目余额表')
    await contains('全账试算平衡')
    const totals = main.locator('tfoot td')
    for (const i of [3, 4]) assert.equal((await totals.nth(i).innerText()).trim(), number(m.activity))
  }

  try {
    await page.goto(preview.href)
    await button('新建账簿').waitFor()
    await view('overview')
    const add = button('新建账簿').locator('svg[data-slot="icon"]')
    assert.equal(await add.getAttribute('aria-hidden'), 'true')
    assert.deepEqual(await add.locator('path').evaluateAll(paths => paths.map(p => p.getAttribute('d'))),
      Add01Icon.map(([, props]) => props.d))
    const metrics = page.locator('.fn-metric-icon svg[data-slot="icon"]')
    assert.equal(await metrics.count(), 4)
    assert.ok(await metrics.evaluateAll(icons => icons.every(icon =>
      icon.childElementCount > 0 && icon.clientWidth > 0 && icon.clientHeight > 0)))
    if (width > 768) {
      const brand = page.locator('.fn-brand svg[data-slot="icon"]')
      const paths = await brand.locator('path').evaluateAll(items => items.map(item => item.getAttribute('d')))
      assert.deepEqual(paths, Book02Icon.map(([, props]) => props.d))
      const hostPaths = await page.evaluate(svg => {
        const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
        return [...doc.querySelectorAll('path')].map(item => item.getAttribute('d'))
      }, ICON.value)
      assert.deepEqual(hostPaths, paths, 'Host and sidebar use the same ledger glyph')
    }
    assert.ok(await page.locator('header').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'Header overflow')
    await click('经营协作')
    await click('归集应收明细')
    await contains('领航信息')
    await contains('本月借方 ¥9,000.00，贷方 ¥3,500.00，余额 ¥5,500.00')
    await click('复核账面依据')
    await contains('不能认定逾期')
    await click('测算回款情景')
    await contains('从 ¥55,900.00 增至 ¥61,400.00')
    assert.ok(await button('同意并拟对账函').isDisabled())
    await fill('决策依据', '请业务负责人先确认付款条件')
    await view('meeting')
    await click('同意并拟对账函')
    await contains('对账函草稿，未发送')
    await click('查看协作记录')
    await contains('同意对账 · 已拟函')
    await nav('财务概览')
    await contains('¥55,900.00')
    assert.equal(await page.getByRole('button', { name: /^(咨询|交流|请教)/ }).count(), 0)
    await newBook()
    if (width > 900) await manual()
    for (const m of months) {
      if (m.month === 11) {
        await changePeriod(m.month)
        await nav('凭证序时簿')
      }
      await postBatch(m)
      await closePeriod(m)
      await inspectReports(m)
      console.log(width + 'px · 2026-' + m.month + ' · voucher, close, statements and CSV passed')
    }
    // Revisit the first period after second-period collections and verify its frozen AR.
    await changePeriod(10)
    await nav('财务报表')
    await tab('资产负债表')
    await metric('应收账款', 12000)
    await contains('已结账 · 已发布 v1')
    await nav('凭证序时簿')
    await row('项目 A 验收').getByRole('button').click()
    await contains('期间只读')
    await contains('审签版本')
    await contains('过账序号')
    assert.equal(await button('发起更正').count(), 0)
    await nav('财务概览')
    await click('新建账簿')
    await field('主体来源', dialog).click()
    await page.getByRole('option', { name: '云杉设计', exact: true }).click()
    await fill('账簿名称', '管理账', dialog)
    await finishDialog('建账并录入期初')
    await contains('待启用')
    await nav('账簿管理')
    await contains('管理账')
    assert.equal((await main.innerText()).split('云杉设计').length - 1, 2)
    assert.deepEqual(errors, [])
  } catch (error) {
    console.error(width + 'px · ' + (await page.locator('body').innerText()).slice(-1100))
    throw error
  } finally {
    await page.close()
  }
}

try {
  for (const width of [1380, 390]) await exercise(width)
} finally {
  await browser.close()
}
