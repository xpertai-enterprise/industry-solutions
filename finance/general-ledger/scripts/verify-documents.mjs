// Use only a locally built preview and synthetic files. Never contact the platform.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { chromium } from 'playwright'
const browser = await chromium.launch({ headless: true })
async function exercise(width) {
  const page = await browser.newPage({
    offline: true,
    serviceWorkers: 'block',
    acceptDownloads: true,
    reducedMotion: 'reduce',
    viewport: { width, height: 900 }
  })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/i.test(r.url())) errors.push('Unexpected external request')
  })
  const main = page.getByRole('main'),
    dialog = page.getByRole('dialog'),
    alert = page.getByRole('alertdialog')
  const button = (name, root = main) => root.getByRole('button', { name, exact: true })
  const click = (name, root) => button(name, root).click()
  const field = (name, root = dialog) => root.getByLabel(name, { exact: true })
  const nav = async (name) => {
    const b = button(name, page.getByRole('navigation'))
    if (!(await b.isVisible())) await click('切换菜单', page)
    await b.click()
    await main.getByRole('heading', { name, exact: true, level: 1 }).waitFor()
  }
  const finish = async (name, root = dialog) => {
    await click(name, root)
    await root.waitFor({ state: 'hidden' })
  }
  const noOverflow = async (loc) =>
    assert.ok(await loc.evaluate((node) => node.scrollWidth <= node.clientWidth + 1), 'Overflow at width ' + width)
  const bytes = Buffer.from('Synthetic receipt, private exercise ' + width, 'utf8')
  const file = async (name, buffer = bytes) => field('选择文件').setInputFiles({ name, buffer, mimeType: 'text/plain' })
  const downloaded = async (name, scope) => {
    const saved = page.waitForEvent('download')
    await click(name, scope)
    const file = await saved
    try {
      return await readFile(await file.path())
    } finally {
      await file.delete()
    }
  }
  try {
    await page.goto(new URL('../dist/preview.html', import.meta.url).href)
    await main.waitFor()
    await nav('凭证原件')
    await click('上传原件')
    await file('receipt.txt')
    await field('业务编号').fill('PRIVATE-A')
    await field('单据金额（元）').fill('3500')
    await finish('确认上传')
    await main.getByText(new RegExp(createHash('sha256').update(bytes).digest('hex'))).waitFor()
    await noOverflow(main)
    await click('下载原件')
    assert.deepEqual(await downloaded('确认下载', alert), bytes)
    await main.getByText('下载请求记录 · 1').waitFor()
    await click('上传原件')
    await file('renamed.txt')
    await dialog.getByText(/同一文件已归档/).waitFor()
    assert.ok(await button('确认上传', dialog).isDisabled())
    await finish('取消')
    await click('核查原件')
    await field('核查意见').fill('金额、编号及来源一致')
    await finish('确认核查')
    await click('分配凭证')
    await field('选择凭证').click()
    await page.getByRole('option', { name: /收部分项目款/ }).click()
    assert.equal(await field('分配金额（元）').inputValue(), '3500.00')
    await finish('确认分配')
    await main.getByRole('button', { name: /^记-/ }).click()
    await button('凭证原件 (1)').waitFor()
    await click('另存为模板')
    await field('模板名称').fill('示例收款模板')
    await finish('保存模板')
    await click('凭证原件 (1)')
    await main.getByText('关联原件 · 1').waitFor()
    await click('追加版本')
    await file('new.txt', Buffer.from('Additional scan of original'))
    await finish('确认上传')
    await main.getByText('v2', { exact: true }).first().waitFor()
    await nav('凭证录入')
    await click('跨期检索')
    await field('跨期搜索').fill('青禾文化')
    await dialog.getByRole('checkbox', { name: /全选检索结果/ }).click()
    const print = dialog.getByRole('button', { name: /批量打印/ })
    await print.click()
    await dialog.getByText('打印预览', { exact: true }).waitFor()
    const html = (await downloaded('下载打印稿', dialog)).toString('utf8')
    assert.ok(html.includes('2026-10-') && html.includes('2026-11-'))
    assert.ok(!html.includes('PRIVATE-A') && !html.includes(bytes.toString('base64')))
    await click('关闭', dialog)
    await finish('关闭')
    await nav('银行对账')
    await click('新增资金账户')
    await field('账户名称').fill('示例银行结算户')
    await field('开户行').fill('演练银行')
    await field('账号尾号').fill('1234')
    await field('分配期初余额（CNY）').fill('47000')
    await finish('启用账户')
    await click('导入外部流水')
    await field('粘贴流水').fill(
      [
        '交易日期,交易号,金额,币种,交易类型,摘要',
        '2026-11-19,SRC01,98,CNY,普通,模拟回款甲',
        '2026-11-20,SRC02,102,CNY,普通,模拟回款乙'
      ].join('\n')
    )
    await finish('确认导入 (2)')
    await nav('凭证原件')
    await click('流水制证')
    const chooseMode = async (name) => {
      await field('制证方式', main).click()
      await page.getByRole('option', { name, exact: true }).click()
    }
    const selectSource = (name) => main.getByRole('checkbox', { name, exact: true }).click()
    await chooseMode('拆分制证')
    await selectSource('SRC01')
    await field('手续费 1', main).fill('2')
    await field('辅助核算 1', main).fill('甲公司')
    await field('辅助核算 2', main).fill('乙公司')
    await field('净收支 1', main).fill('51')
    await main.getByText(/分配金额合计须等于/).waitFor()
    await field('净收支 2', main).fill('47')
    await noOverflow(main)
    await click('生成流水草稿 (2)')
    await main.getByText(/BATCH-1/).waitFor()
    await main.getByText(/手续费 ¥2.00/).waitFor()
    assert.equal(await main.getByRole('checkbox', { name: 'SRC01' }).count(), 0)
    await click('撤销批次')
    await finish('确认撤销批次', alert)
    await chooseMode('合并制证')
    await selectSource('SRC01')
    await selectSource('SRC02')
    await field('手续费 1', main).fill('2')
    await field('辅助核算 1', main).fill('甲公司')
    await field('辅助核算 2', main).fill('乙公司')
    await click('生成流水草稿 (1)')
    await main.getByText(/BATCH-2/).waitFor()
    assert.equal(await main.getByRole('checkbox').count(), 0)
    await noOverflow(main)
    await nav('凭证录入')
    await click('手工制证')
    await click('凭证模板')
    await dialog.getByText('示例收款模板 · v1').waitFor()
    await finish('套用模板')
    assert.equal(await field('制证依据', main).inputValue(), '')
    assert.ok((await field('凭证摘要', main).inputValue()).includes('收部分项目款'))
    assert.deepEqual(errors, [])
    console.log(
      width +
        'px · original file, duplicate, download, verification, allocation, revision, template, cross-period print, bank split, fees, withdrawal and merge passed'
    )
  } catch (error) {
    console.error((await page.locator('body').innerText()).slice(-600))
    throw error
  } finally {
    await page.close()
  }
}
try {
  for (const width of [1280, 390]) await exercise(width)
} finally {
  await browser.close()
}
