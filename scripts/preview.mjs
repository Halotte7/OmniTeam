import { launch, snap, button } from './window.mjs'
const { app, page } = await launch()
try {
  console.log(await page.title(), await page.viewportSize())
  await snap(page, 'workspace')
  await button(page, '模型连接').click()
  await snap(page, 'providers')
  const wait = app.waitForEvent('window')
  await button(page, '悬浮挂件').click()
  const panel = await wait
  await panel.waitForSelector('.monitor', { timeout: 10000 })
  await snap(panel, 'widget')
} finally {
  await app.close()
}
