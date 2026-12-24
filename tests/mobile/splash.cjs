// Run against a production build with dummy Firebase settings.
const { chromium, webkit, devices } = require('playwright')
const assert = require('node:assert/strict')
const engine = process.argv[2] || 'chromium'
const url = 'http://127.0.0.1:' + Number(process.env.PORT || 3275)

async function run() {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch({ executablePath:process.env.BROWSER_PATH })
  try {
    for (const dark of [false, true]) {
      const page = await browser.newPage(devices[engine === 'webkit' ? 'iPhone 13' : 'Pixel 7'])
      page.setDefaultTimeout(15000)
      await page.addInitScript(value => localStorage.setItem('budge-dark-mode',String(value)), dark)
      // Hold hydration so the actual initial HTML can be inspected without adding an app delay.
      let resume
      const ready = new Promise(resolve => { resume = resolve })
      await page.route('**/*', async route => {
        const request = route.request()
        if (!request.url().startsWith(url + '/')) return route.abort()
        if (request.resourceType() === 'script') await ready
        await route.continue()
      })
      await page.goto(url, {waitUntil:'commit'})
      const splash = page.locator('.splash')
      await splash.locator('.wordmark').waitFor()
      assert.equal(await splash.locator('.wordmark').textContent(), 'Budge.')
      const art = await splash.locator('.coast-art').evaluate(el => getComputedStyle(el).backgroundImage)
      assert.ok(art.includes(dark ? 'night.webp' : 'coast.webp'))
      await page.evaluate(async () => {
        await document.fonts.ready
        const image = new Image()
        image.src = getComputedStyle(document.querySelector('.coast-art')).backgroundImage.split('"')[1]
        await image.decode()
      })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight))
      if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/'+engine+'-'+(dark?'night':'day')+'.png',scale:'css'})
      resume()
      await page.getByRole('button',{name:'Get started'}).waitFor()
      assert.equal(await splash.count(),0)
      await page.close()
    }
    console.log(engine, 'splash passed')
  } finally { await browser.close() }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
