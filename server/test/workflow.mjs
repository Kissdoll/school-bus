import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { once } from 'node:events'
process.env.DEMO = 'true'
process.env.BUS_TEST = '1'
const { app } = await import('../app.ts')
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const errors = []
const a = await browser.newPage({ viewport: { width: 1440, height: 920 } })
const d = await browser.newPage({ viewport: { width: 390, height: 844 } })
for (const p of [a, d]) {
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') console.log('console', m.text().slice(0, 100))
  })
  p.setDefaultTimeout(7000)
}
const click = (p, text) => p.getByText(text, { exact: true }).first().click()
try {
  await a.goto(base)
  await click(a, '调度管理员 · admin')
  await a.locator('.trend-plot canvas').first().waitFor()
  await click(a, '近 30 天')
  await a.getByRole('img', { name: /近30天/ }).waitFor()
  await a.locator('.rank-grid .link').first().click()
  await a.locator('.task-table tbody tr').first().waitFor()
  assert.ok(await a.locator('input[type=search]').inputValue())
  for (const [kind, count] of [
    ['drivers', 2],
    ['buses', 1],
    ['routes', 2],
    ['tasks', 3],
  ]) {
    await a.locator('nav a[href="#/' + kind + '"]').click()
    const filters = a.locator('.list-tools')
    assert.equal(await filters.locator('select').count(), count)
    const rows = a.locator('.records tbody tr')
    await rows.first().waitFor()
    assert.equal(await rows.count(), 10)
    assert.equal(await a.locator('.pager select').count(), 0)
    if (kind === 'tasks') {
      assert.equal(await rows.first().locator('td').count(), 9)
      assert.equal(await rows.getByText('编辑与分派').count(), 0)
      assert.equal(await rows.getByText('改派').count(), 0)
      await rows.getByText('编辑', { exact: true }).first().waitFor()
    }
    await rows.first().waitFor()
    const first = await rows.first().locator('td').first().innerText()
    const select = filters.locator('select').first()
    await select.selectOption({ index: 1 })
    await rows.first().waitFor()
    const label = await select.locator('option:checked').innerText()
    assert.ok((await rows.allInnerTexts()).every((row) => row.includes(label)))
    await filters.locator('button[type=button].outlineBtn').click()
    await filters.locator('input[type=search]').fill(first.toLowerCase())
    assert.equal(await filters.getByText('查询', { exact: true }).count(), 0)
    await rows.nth(1).waitFor({ state: 'detached' })
    assert.equal(await rows.count(), 1)
    await filters.locator('button[type=button].outlineBtn').click()
    await a.locator('.pager button').last().click()
    assert.notEqual(await rows.first().locator('td').first().innerText(), first)
    await a.locator('.pager button').first().click()
    if (kind !== 'tasks') {
      const dialog = a.locator('form.dialog')
      await rows.first().locator('.actions button').first().click()
      assert.equal(await dialog.locator('input[type=password]').count(), 0)
      const notes = dialog.locator('textarea,input[placeholder*="说明"]').last()
      await notes.fill('编辑回填测试')
      await dialog.locator('button.primary').click()
      await dialog.waitFor({ state: 'hidden' })
      await rows.first().locator('.actions button').first().click()
      assert.equal(await notes.inputValue(), '编辑回填测试')
      await dialog.locator('button').first().click()
    }
  }

  await click(a, '分派新任务')
  await a.locator('.dialog input').first().fill('秋季东校区接学')
  const sels = a.locator('.dialog select')
  for (let i = 0; i < 3; i++) await sels.nth(i).selectOption('1')
  const future = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
  await a
    .locator('.dialog input[type=datetime-local]')
    .first()
    .fill(future + 'T08:00')
  await a
    .locator('.dialog input[type=datetime-local]')
    .last()
    .fill(future + 'T09:00')
  await click(a, '确认提交')
  await a.locator('table').waitFor()
  await a
    .getByText(future.slice(5) + ' 08:00', { exact: false })
    .first()
    .waitFor()
  await click(a, '校车管理')
  await a.locator('input[type=search]').fill('BUS-001')
  await a.locator('tr').filter({ hasText: 'BUS-001' }).getByText('查看 / 下载码').click()
  const image = await a.locator('.dialog img').getAttribute('src')
  await a.locator('.dialog button').click()
  await click(a, '路线管理')
  await click(a, '编辑 / 画线')
  await a.locator('.routeEdit .point').first().waitFor()
  await a.locator('.routeEdit .driving-route').first().waitFor()
  await a.locator('.road-tools').getByText('已沿本地道路规划').waitFor()
  await a.locator('.dialog button').first().click()
  await click(a, '数据分析')
  await a.locator('canvas').first().waitFor()
  const reportRows = a.locator('main tbody tr')
  await a.locator('.filters button').click()
  await reportRows.nth(9).waitFor()
  assert.equal(await reportRows.count(), 10)
  const firstTask = await reportRows.first().locator('a').innerText()
  await a.locator('.pager button').last().click()
  assert.notEqual(await reportRows.first().locator('a').innerText(), firstTask)
  await a.locator('.filters select').first().selectOption({ index: 1 })
  await a.locator('.pager b').getByText('1', { exact: true }).waitFor()
  await a.locator('nav a[href="#/map"]').click()
  await a.locator('.trip-view .leaflet-container').waitFor()
  const bounds = await a.locator('.trip').evaluate((t) => {
    const left = t.children[0].getBoundingClientRect(),
      right = t.children[1].getBoundingClientRect()
    return [Math.abs(left.bottom - right.bottom), left.width / (t.clientWidth - 322)]
  })
  assert.ok(bounds[0] < 1 && Math.abs(bounds[1] - 0.8) < 0.01)
  console.log('admin OK')
  await d.goto(base + '/driver')
  await click(d, '周明远 · driver1')
  await click(d, '扫码认定')
  await d.locator('input[type=file]').setInputFiles({
    name: 'bus.png',
    mimeType: 'image/png',
    buffer: Buffer.from(image.split(',')[1], 'base64'),
  })
  await d.locator('.answer').first().click({ timeout: 15000 })
  await click(d, '模拟发车 · 包含偏离与恢复')
  await d.locator('.warning').waitFor({ timeout: 24000 })
  console.log('alert OK')
  await a.locator('nav a[href="#/alerts"]').click()
  await a.locator('.incidents tbody tr').first().getByText('偏离中', { exact: true }).waitFor()
  await d.locator('.warning').waitFor({ state: 'detached', timeout: 15000 })
  await d.getByText('模拟轨迹已结束').waitFor({ timeout: 18000 })
  await click(d, '结束任务并签名')
  await click(d, '确认签名并完成')
  await d.getByText('请先手写有效签名').waitFor()
  const r = await d.locator('.ink').boundingBox()
  await d.mouse.move(r.x + 40, r.y + 40)
  await d.mouse.down()
  for (let i = 0; i < 50; i++) await d.mouse.move(r.x + 40 + i * 4, r.y + 60 + Math.sin(i / 3) * 20)
  await d.mouse.up()
  await click(d, '确认签名并完成')
  await d.getByText('完成凭证').waitFor()
  await a.locator('.incidents tbody tr').first().getByText('偏离中').waitFor({ state: 'detached' })
  await a.locator('.incidents tbody button').first().click()
  await a.locator('.dialog textarea').fill('已联系司机，车辆已归队')
  await click(a, '确认完结')
  await a.locator('.incidents tbody tr').first().getByText('更新备注').waitFor()
  await a.getByLabel('处置状态').selectOption({ label: '已完结' })
  await a.locator('.incidents tbody tr').first().getByText('已联系司机，车辆已归队').waitFor()
  const levels = a.locator('.list-tools select').last()
  const level = await a.locator('.incidents tbody tr').first().locator('.badge').first().innerText()
  await levels.selectOption({ label: level })
  assert.ok((await a.locator('.incidents tbody tr').allInnerTexts()).every((row) => row.includes(level)))
  await a.locator('.incidents tbody a').first().click()
  await a.locator('.ink').waitFor()
  await click(a, '回放')
  await a.waitForTimeout(1700)
  await click(a, '暂停')
  await a.screenshot({ path: 'data/trip.png' })
  assert.deepEqual(errors, [])
  console.log('E2E completed')
} finally {
  await d.screenshot({ path: 'data/mobile-final.png' })
  await browser.close()
  server.close()
}
