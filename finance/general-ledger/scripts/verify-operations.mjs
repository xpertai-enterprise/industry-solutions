// All interactions here use the self-contained sample and never address a real platform.
import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { mkdir } from 'node:fs/promises'
const url = new URL('../dist/preview.html', import.meta.url)
const folder = process.env.FINANCE_SCREENSHOTS
if (folder) await mkdir(folder, { recursive: true })
const browser = await chromium.launch({ headless: true })
try {
  for (const width of [1380, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 920 }, locale: 'zh-CN', offline: true })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(6000)
    const main = page.getByRole('main'),
      dialog = page.getByRole('dialog'),
      confirmation = page.getByRole('alertdialog')
    const button = (name, scope = main) => scope.getByRole('button', { name, exact: true })
    const click = (name, scope) => button(name, scope).click()
    const field = (name, scope = main) => scope.getByLabel(name, { exact: true })
    const see = (text) => main.getByText(text, { exact: false }).first().waitFor()
    const nav = async (name) => {
      if (width < 900) await click('切换菜单', page)
      await click(name, page.getByRole('navigation'))
      await main.getByRole('heading', { name, exact: true, level: 1 }).waitFor()
    }
    async function pick(label, text) {
      await field(label, page).click()
      await page.getByRole('option', { name: text, exact: true }).click()
    }
    async function shot(name) {
      await page.locator('.fn-toast').waitFor({ state: 'hidden' })
      assert.ok(await main.evaluate((el) => el.scrollWidth - el.clientWidth < 2), name + ' overflow')
      if (folder) await page.screenshot({ path: folder + '/' + name + '-' + width + '.png', animations: 'disabled' })
    }
    try {
      await page.goto(url.href)
      await nav('往来核销')
      await click('按日期试分配')
      await field('核销依据').fill('B01 对应两笔验收')
      assert.equal(await field('R01 · 本次核销').inputValue(), '7000.00')
      assert.equal(await field('R02 · 本次核销').inputValue(), '5000.00')
      await click('确认核销')
      await see('B01 对应两笔验收')
      await pick('往来单位', '领航信息')
      await click('按日期试分配')
      await field('核销依据').fill('R03-P')
      await click('确认核销')
      await see('5,500.00')
      await click('待确认')
      await field('合同依据').fill('模拟合同')
      await field('约定付款日').fill('2026-12-15')
      await click('登记约定')
      await see('2026-12-15')
      await shot('settlement')
      await click('撤销核销')
      await field('撤销原因').fill('按新依据重分配')
      await click('核对撤销')
      await click('确认撤销', confirmation)
      await see('按新依据重分配')
      await nav('外币核算')
      await field('原币金额').fill('1250')
      await field('期末汇率').fill('7.25')
      await field('汇率依据').fill('演练汇率')
      await see('62.50')
      await shot('revaluation')
      await click('生成调汇草稿')
      await click('确认生成', confirmation)
      await see('本期已处理')
      await nav('账簿交接')
      await click('续建期间')
      await click('确认续建', confirmation)
      await see('2026-12')
      await pick('会计期间', '2026 年 10 月')
      await shot('handover')
      const got = page.waitForEvent('download')
      await click('导出期末余额')
      const path = await (await got).path()
      await nav('账簿管理')
      await click('新建账簿')
      await field('核算主体', dialog).fill('模拟交接验收')
      await dialog.getByRole('checkbox').first().uncheck()
      await field('启用月份', dialog).fill('2026-11')
      await click('建账并录入期初', dialog)
      await see('2026-11-01')
      await nav('账簿交接')
      await field('导入交接文件预检').setInputFiles(path)
      await see('SHA-256')
      await click('暂存期初待审核')
      await see('审核并启用')
      assert.deepEqual(errors, [])
      console.log(
        width + 'px · settlement, terms, reversal, FX draft, calendar, balance transfer and opening review passed'
      )
    } catch (error) {
      if (folder) await page.screenshot({ path: folder + '/ops-error.png' })
      console.error((await main.innerText()).slice(-240))
      throw error
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
