// The local preview uses a throw-away sample. No platform or network calls.
import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { readFile, mkdir } from 'node:fs/promises'
const url = new URL('../dist/preview.html', import.meta.url)
const folder = process.env.FINANCE_SCREENSHOTS
if (folder) await mkdir(folder, { recursive: true })
const browser = await chromium.launch({ headless: true })
try {
  for (const width of [1380, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, locale: 'zh-CN' })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(5500)
    const main = page.getByRole('main')
    const click = (name, root = main) => root.getByRole('button', { name, exact: true }).click()
    const see = (s, root = main) => root.getByText(s, { exact: false }).first().waitFor()
    const shot = async (label) => {
      assert.ok(await main.evaluate((el) => el.scrollWidth - el.clientWidth < 2), label + ' overflow')
      if (folder) await page.screenshot({ path: folder + '/' + label + '-' + width + '.png', animations: 'disabled' })
    }
    try {
      await page.goto(url.href)
      if (width < 901) await click('切换菜单', page)
      await click('管理报表', page.getByRole('navigation'))
      await see('21,000.00')
      await see('8,000.00')
      await shot('management')
      await click('本月')
      await see('9,000.00')
      await see('3,000.00')
      await click('本年累计')
      await see('21,000.00')
      await click('权益与税费')
      await see('48,000.00')
      await see('56,000.00')
      await click('多栏透视')
      await main.getByRole('combobox', { name: '分组维度' }).click()
      await page.getByRole('option', { name: '部门', exact: true }).click()
      await see('未分配')
      await see('8,200.00')
      await shot('management-department')
      const download = page.waitForEvent('download')
      await click('导出 CSV')
      const data = await readFile(await (await download).path(), 'utf8')
      assert.ok(data.includes('未分配') && data.includes('管理部') && data.includes('-8200.00'))
      await click('分月经营')
      await click('2026-10')
      await see('青禾文化')
      await main.getByRole('button', { name: '记-001', exact: true }).first().click()
      await see('设计项目 A 验收单')
      assert.deepEqual(errors, [])
      console.log(width + 'px management range, equity, pivot, CSV and historical voucher trace passed')
    } catch (error) {
      console.error((await main.innerText()).slice(-520))
      if (folder) await page.screenshot({ path: folder + '/management-failed.png' })
      throw error
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
