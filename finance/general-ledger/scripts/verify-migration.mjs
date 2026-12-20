// Exercise the self-contained preview only. No external file, account or network required.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const browser = await chromium.launch({ headless: true })
async function verify(width) {
  const page = await browser.newPage({
    offline: true,
    serviceWorkers: 'block',
    acceptDownloads: true,
    locale: 'zh-CN',
    reducedMotion: 'reduce',
    viewport: { width, height: 920 }
  })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/i.test(r.url())) errors.push('Unexpected network request')
  })
  const main = page.getByRole('main'),
    dialog = page.getByRole('dialog'),
    alert = page.getByRole('alertdialog')
  const button = (name, root = main) => root.getByRole('button', { name, exact: true })
  const click = (name, root) => button(name, root).click()
  const field = (name, root = main) => root.getByLabel(name, { exact: true })
  const see = (text) => main.getByText(text, { exact: false }).first().waitFor()
  const nav = async (name) => {
    const b = button(name, page.getByRole('navigation'))
    if (!(await b.isVisible())) await click('切换菜单', page)
    await b.click()
    await main.getByRole('heading', { level: 1, name, exact: true }).waitFor()
  }
  const confirm = async (name) => {
    await click(name, alert)
    await alert.waitFor({ state: 'hidden' })
  }
  const fit = async () =>
    assert.ok(await main.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), 'Page overflow at ' + width)
  const upload = (content) =>
    field('选择迁移文件预检').setInputFiles({
      name: 'sample.json',
      mimeType: 'application/json',
      buffer: Buffer.from(content)
    })
  try {
    await page.goto(new URL('../dist/preview.html', import.meta.url).href)
    await button('新建账簿').waitFor()
    await nav('旧账迁移')
    await see('当前账簿不符合迁入条件')
    assert.equal(await button('加载迁移样例').count(), 0)
    await click('前往账簿管理')
    await click('新建账簿')
    await field('核算主体', dialog).fill('虚构迁移练习')
    await dialog.getByRole('checkbox').first().uncheck()
    await field('启用月份', dialog).fill('2026-10')
    await click('建账并录入期初', dialog)
    await dialog.waitFor({ state: 'hidden' })
    await button('审核并启用').waitFor()
    await nav('旧账迁移')
    const got = page.waitForEvent('download')
    await click('导出迁移样例')
    const file = await got
    const raw = await readFile(await file.path(), 'utf8')
    await file.delete()
    const data = JSON.parse(raw)
    assert.equal(data.body.start, '2026-10')
    assert.equal(data.body.checks.length, 2)
    data.body.source = '演练变动'
    await upload(JSON.stringify(data))
    await see('摘要不符')
    assert.equal(await button('暂存迁移期初').count(), 0)
    await upload(raw)
    await see('预检通过')
    await see('S-001')
    await field('清单内容').click()
    await page.getByRole('option', { name: '映射清单', exact: true }).click()
    await see('C01')
    await see('1122')
    await fit()
    await click('清除预检')
    await click('加载迁移样例')
    await see('预检通过')
    await click('暂存迁移期初')
    await confirm('确认暂存')
    await click('前往期初审核')
    await click('审核并启用')
    await confirm('确认启用')
    await main.getByRole('heading', { name: '凭证录入', level: 1, exact: true }).waitFor()
    await nav('旧账迁移')
    await see('新旧账对照')
    assert.ok(await button('负责人确认核对').isDisabled())
    await click('装载本月草稿 (1)')
    await confirm('确认装载')
    await button('核对草稿并送审').waitFor()
    assert.equal(await button('装载本月草稿 (1)').count(), 0)
    await see('已装载 1')
    await see('草稿')
    await fit()
    await click('核对草稿并送审')
    assert.equal(await field('制证依据').inputValue(), 'S-001')
    assert.equal(await field('凭证摘要').inputValue(), '模拟服务验收')
    await nav('旧账迁移')
    await button('核对草稿并送审').waitFor()
    assert.equal(await button('装载本月草稿 (1)').count(), 0)
    for (const month of [10, 11]) {
      if (month === 11) {
        await field('会计期间', page).click()
        await page.getByRole('option', { name: '2026 年 11 月', exact: true }).click()
        await click('装载本月草稿 (1)')
        await confirm('确认装载')
        await see('P-001')
      }
      await click('核对草稿并送审')
      await click('提交复核')
      await click('前往复核')
      await click('返回清单')
      const post = async () => {
        await click('批量复核 (1)')
        await confirm('复核通过')
        await click('批量记账 (1)')
        await confirm('确认记账')
        await click('期末检查')
      }
      await post()
      if (month === 10) {
        await click('生成结转凭证')
        await confirm('生成并送审')
        await post()
      }
      await click('确认结账')
      await confirm('锁定本期')
      await click('查看财务报表')
      await click('发布报表')
      await confirm('确认发布')
      await see('已结账 · 已发布 v1')
      await nav('旧账迁移')
      await see('未对平项目 0')
      const checks = main
        .getByRole('table')
        .filter({ has: page.getByRole('columnheader', { name: '新账', exact: true }) })
      assert.equal(await checks.locator('tbody tr').count(), 8)
      for (const delta of await checks.locator('tbody tr td:last-child').allTextContents())
        assert.equal(delta.trim(), '¥0.00')
      if (month === 11 && process.env.FINANCE_SCREENSHOTS) {
        await page.locator('.fn-toast').waitFor({ state: 'hidden' })
        await checks.evaluate((el) => el.scrollIntoView({ block: 'center' }))
        await page.screenshot({
          path: process.env.FINANCE_SCREENSHOTS + '/migration-' + width + '.png',
          animations: 'disabled'
        })
      }
      for (const [name, value] of [
        ['应收账款', month === 10 ? '¥1,000.00' : '¥400.00'],
        ['货币资金', month === 10 ? '¥0.00' : '¥600.00']
      ]) {
        const row = checks.getByRole('row').filter({ hasText: name })
        assert.deepEqual(await row.getByRole('cell').allTextContents(), [name, value, value, '¥0.00'])
      }
      await field('负责人核对依据').fill('模拟月报 ' + month)
      await click('负责人确认核对')
      await confirm('确认核对')
      await see('负责人已核对')
      assert.equal(await button('负责人确认核对').count(), 0)
      await fit()
    }
    assert.deepEqual(errors, [])
    console.log(
      width +
        'px · owner migration, invalid digest, source mapping, opening, month import, draft and repeat protection passed' +
        ' · both monthly publications and acknowledgements passed'
    )
  } catch (error) {
    console.error((await page.locator('body').innerText()).slice(-480))
    throw error
  } finally {
    await page.close()
  }
}
try {
  for (const width of [1280, 390]) await verify(width)
} finally {
  await browser.close()
}
