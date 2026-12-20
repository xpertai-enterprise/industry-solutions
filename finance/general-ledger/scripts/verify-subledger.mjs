// Requires a freshly built standalone preview. Operates only on its disposable in-memory sample.
import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { mkdir } from 'node:fs/promises'

const url = new URL('../dist/preview.html', import.meta.url)
const folder = process.env.FINANCE_SCREENSHOTS
if (folder) await mkdir(folder, { recursive: true })
const browser = await chromium.launch({ headless: true })
try {
  for (const width of [1380, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 920 }, locale: 'zh-CN' })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(6500)
    const main = page.getByRole('main')
    const dialog = page.getByRole('dialog')
    const confirm = page.getByRole('alertdialog')
    const button = (name, root = main) => root.getByRole('button', { name, exact: true })
    const click = (name, root) => button(name, root).click()
    const field = (name, value) => dialog.getByLabel(name, { exact: true }).fill(value)
    const see = (s, root = main) => root.getByText(s, { exact: false }).first().waitFor()
    const nav = async () => {
      if (width < 901) await click('切换菜单', page)
      await click('业务子账', page.getByRole('navigation'))
      await main.getByRole('heading', { level: 1, name: '业务子账', exact: true }).waitFor()
    }
    const shot = async (label) => {
      assert.ok(await main.evaluate((el) => el.scrollWidth - el.clientWidth < 2), label + ' overflow')
      if (folder) {
        await page.locator('.fn-toast').waitFor({ state: 'hidden' })
        await page.screenshot({ path: folder + '/' + label + '-' + width + '.png', animations: 'disabled' })
      }
    }
    try {
      await page.goto(url.href)
      await nav()
      await click('费用报销')
      await click('读取 XML / JSON', dialog)
      await click('填入示例', dialog)
      await click('提取字段', dialog)
      await field('部门', '管理部')
      await click('另存原文至原件库', dialog)
      await see('待核验', dialog)
      await field('核验依据', '模拟发票号码及金额一致')
      await click('记录核验通过', dialog)
      await see('原件已核验', dialog)
      await click('确认登记', dialog)
      await see('FP-001')
      await shot('subledger-record')
      await click('费用报销')
      await field('发票号码', 'fp-001')
      await field('供应商', '测试供应商')
      await field('部门', '管理部')
      await field('价税合计（元）', '106')
      await see('单据号已登记', dialog)
      assert.ok(await button('确认登记', dialog).isDisabled())
      await click('取消', dialog)
      await click('生成凭证草稿')
      await click('确认生成', confirm)
      await click('查看凭证')
      await click('提交复核')
      await click('前往复核')
      await click('返回清单')
      await click('批量复核 (1)')
      await click('复核通过', confirm)
      await click('批量记账 (1)')
      await click('确认记账', confirm)
      await nav()
      await see('记-011')
      await see('内部核验通过')
      await see('票面税差测算')
      await click('登记收付')
      await field('单据号', 'BANK-001')
      await field('本次收付（元）', '107')
      await see('超过未结金额', dialog)
      await field('本次收付（元）', '100')
      await click('确认登记', dialog)
      await see('BANK-001')
      await click('撤销登记')
      await click('确认撤销', confirm)
      await see('记-011')
      await click('关联补票')
      await dialog.getByRole('combobox', { name: '原凭证' }).click()
      await page.getByRole('option', { name: /2026-10-08.*青禾文化/ }).click()
      await field('发票号码', 'LATE-1')
      await field('价税合计（元）', '200.00')
      await field('票面税额（元）', '10.00')
      await click('确认登记', dialog)
      await see('LATE-1')
      await click('补票红冲')
      await field('发票号码', 'CREDIT-1')
      await field('红字价税合计（元）', '50')
      await field('红字税额（元）', '2')
      await click('确认登记', dialog)
      await see('CREDIT-1')
      await see('红字税额')
      await click('工资与个税')
      await click('工资汇总')
      await click('填入模拟汇总', dialog)
      await click('确认登记', dialog)
      await see('记-010')
      await see('3,675.00')
      await click('工资发放')
      await field('模拟回单号', 'BANK-002')
      await field('实发回单金额（元）', '1')
      await see('与实发合计一致', dialog)
      await click('取消', dialog)
      await click('固定资产')
      await click('购置建卡')
      for (const [name, value] of [
        ['资产卡片号', 'FA-001'],
        ['资产名称', '工作站'],
        ['供应商', '测试科技'],
        ['部门', '管理部'],
        ['原值（元）', '1800'],
        ['使用月数', '36']
      ])
        await field(name, value)
      await click('确认登记', dialog)
      await see('FA-001')
      await click('进销存')
      await click('采购入库')
      for (const [name, value] of [
        ['单据号', 'WH-001'],
        ['供应商', '测试科技'],
        ['商品编码', 'COMP-01'],
        ['仓库', '一仓'],
        ['采购单号', 'PO-001'],
        ['订购总数', '10'],
        ['本次数量', '2'],
        ['采购总成本（元）', '100.01']
      ])
        await field(name, value)
      await click('确认登记', dialog)
      await see('WH-001')
      await shot('subledger-inventory')
      await click('生成凭证草稿')
      await click('确认生成', confirm)
      await click('查看凭证')
      await click('提交复核')
      await click('前往复核')
      await click('返回清单')
      await click('批量复核 (1)')
      await click('复核通过', confirm)
      await click('批量记账 (1)')
      await click('确认记账', confirm)
      await nav()
      await click('进销存')
      await see('2 / 10')
      await click('库存盘点')
      for (const [name, value] of [
        ['单据号', 'COUNT-001'],
        ['商品编码', 'COMP-01'],
        ['仓库', '一仓'],
        ['实盘数量', '1'],
        ['部门', '管理部'],
        ['盘点依据', '样例盘点单']
      ])
        await field(name, value)
      await see('库存数量调整', dialog)
      await see('50.01', dialog)
      await click('确认登记', dialog)
      await see('盘前数量')
      await see('COUNT-001')
      await click('资金票据')
      await see('1121')
      assert.deepEqual(errors, [])
      console.log(
        width +
          'px subledger registration, duplicate, draft, posting, matching, payroll, asset and receipt checks passed'
      )
    } catch (error) {
      console.error((await page.locator('body').innerText()).slice(-550))
      if (folder) await page.screenshot({ path: folder + '/subledger-failed.png' })
      throw error
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
