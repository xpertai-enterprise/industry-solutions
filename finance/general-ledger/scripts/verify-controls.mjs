import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const root = new URL('../dist/preview.html', import.meta.url)
const browser = await chromium.launch({ headless: true })
try {
  for (const width of [1380, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 940 }, offline: true, locale: 'zh-CN' })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(5000)
    const main = page.getByRole('main')
    const field = (name) => main.getByLabel(name, { exact: true })
    const click = (name, scope = main) => scope.getByRole('button', { name, exact: true }).click()
    const nav = async (name) => {
      if (width < 900) await click('切换菜单', page)
      await click(name, page.getByRole('navigation'))
    }
    const pick = async (name, pattern) => {
      await field(name).click()
      await page.getByRole('option', { name: pattern, exact: true }).first().click()
    }
    const seen = (v) => main.getByText(v, { exact: false }).first().waitFor()
    try {
      await page.goto(root.href)
      await nav('核算与项目')
      await pick('分录行', /5001.*主营业务收入/)
      await field('项目名称').fill('演练项目 A')
      await click('分配项目')
      await seen('移除')
      await click('报表公式')
      await field('行名称').fill('业务毛利')
      await field('制度与依据').fill('内部试算')
      await click('保存新版本')
      await seen('7,200.00')
      await seen('取数明细')
      await click('年内累计')
      await seen('21,000.00')
      await nav('管理报表')
      await click('本月')
      await click('多栏透视')
      await pick('分组维度', '项目')
      await seen('演练项目 A')
      await seen('未分配')
      await seen('9,000.00')
      await page.locator('.fn-toast').waitFor({ state: 'hidden' })
      if (process.env.FINANCE_SCREENSHOTS)
        await page.screenshot({ path: process.env.FINANCE_SCREENSHOTS + '/projects-' + width + '.png' })
      assert.ok(await main.evaluate((e) => e.scrollWidth - e.clientWidth < 2))
      assert.deepEqual(errors, [])
      console.log(width + 'px · project tags, user formula, YTD, project pivot and unassigned balance verified')
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
