// All checks run in a new, detached offline preview with synthetic bank transactions.
import { strict as assert } from 'node:assert'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'

const folder = process.env.FINANCE_SCREENSHOTS
if (folder) await mkdir(folder, { recursive: true })
const preview = new URL('../dist/preview.html', import.meta.url)
const data = [
  '交易日期,交易号,金额,币种,交易类型,摘要',
  '2026-11-20,T01,2000,CNY,普通,模拟收款一',
  '2026-11-20,T02,1500,CNY,普通,模拟收款二',
  '2026-11-08,T03,-4000,CNY,普通,模拟付款一',
  '2026-11-12,T04,-2000,CNY,普通,模拟付款二',
  '2026-11-17,T05,12000,CNY,普通,模拟收款三',
  '2026-11-25,T06,-600,CNY,普通,模拟付款三'
].join('\n')
const browser = await chromium.launch({ headless: true })
try {
  for (const width of [1380, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 910 }, locale: 'zh-CN' })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(5500)
    const main = page.getByRole('main'),
      dialog = page.getByRole('dialog')
    const button = (name, root = main) => root.getByRole('button', { name, exact: true })
    const click = (name, root) => button(name, root).click()
    const fill = (name, value, root = dialog) => root.getByLabel(name, { exact: true }).fill(value)
    const seen = async (text, root = main) => root.getByText(text, { exact: false }).first().waitFor()
    const shot = async (name) => {
      const delta = await main.evaluate((el) => el.scrollWidth - el.clientWidth)
      assert.ok(delta <= 1, name + ' overflow ' + delta + 'px')
      if (folder) {
        await page.locator('.fn-toast').waitFor({ state: 'hidden' })
        await page.screenshot({ path: folder + '/banking-' + name + '-' + width + '.png', animations: 'disabled' })
      }
    }
    try {
      await page.goto(preview.href)
      if (width < 901) await click('切换菜单', page)
      await click('银行对账', page.getByRole('navigation'))
      await click('新增资金账户')
      await fill('账户名称', '演练一户')
      await fill('开户行', '示例银行')
      await fill('账号尾号', '1234')
      await fill('分配期初余额（CNY）', '47000')
      await click('启用账户', dialog)
      await click('选择待分配')
      await click('确认分配 (5)')
      await seen('55,900.00')
      await shot('accounts')
      await click('导入外部流水')
      await dialog
        .getByLabel('选择流水文件', { exact: true })
        .setInputFiles({ name: 'practice.csv', mimeType: 'text/csv', buffer: Buffer.from(data) })
      await click('确认导入 (6)', dialog)
      await seen('模拟收款一')
      await click('导入外部流水')
      await fill('粘贴流水', data)
      await seen('全部交易号已导入', dialog)
      assert.ok(await button('确认导入 (0)', dialog).isDisabled())
      await click('取消', dialog)
      await click('逐笔勾对')
      const pick = async (bank, voucher, amount) => {
        await main.getByRole('row').filter({ hasText: bank }).getByRole('radio').check()
        await main.getByRole('row').filter({ hasText: voucher }).getByRole('radio').check()
        if (amount) await fill('本次金额', amount, main)
        await click('确认勾对')
      }
      await pick('T01', '记-005', '1200')
      await click('撤销勾对')
      await fill('原因及依据', '模拟纠错')
      await click('确认撤销', dialog)
      await pick('T01', '记-005')
      await shot('match')
      await pick('T02', '记-005')
      await pick('T03', '记-001')
      await pick('T04', '记-002')
      await pick('T05', '记-003')
      await click('余额调节')
      await fill('对账单或盘点实际余额', '55900', main)
      await fill('签字依据', '待补', main)
      assert.ok(await button('确认日结签字').isDisabled())
      await click('逐笔勾对')
      await pick('T06', '记-009')
      await click('余额调节')
      await fill('对账单或盘点实际余额', '55901', main)
      await fill('签字依据', '模拟日结核验', main)
      assert.ok(await button('确认日结签字').isDisabled())
      await fill('对账单或盘点实际余额', '55900', main)
      await shot('daily')
      await click('确认日结签字')
      await seen('模拟日结核验')
      await shot('signed')
      assert.deepEqual(errors, [])
      console.log(
        width +
          'px banking: assignment, import, duplicate detection, partial matches, undo, daily adjustment and signed snapshot passed'
      )
    } catch (err) {
      console.error((await main.innerText()).slice(-630))
      if (folder) await page.screenshot({ path: folder + '/banking-error-' + width + '.png' })
      throw err
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
