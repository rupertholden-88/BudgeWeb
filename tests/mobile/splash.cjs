// Run against a production build with dummy Firebase settings.
const { chromium, webkit, devices } = require('playwright')
const assert = require('node:assert/strict')
const engine = process.argv[2] || 'chromium'
const url = 'http://127.0.0.1:' + Number(process.env.PORT || 3275)

async function run() {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch({ executablePath:process.env.BROWSER_PATH })
  try {
    for (const dark of [false, true]) {
      // Inspect the initial HTML separately so blocked scripts cannot affect a normal launch.
      const openPage = async (initialOnly) => {
        const page = await browser.newPage(devices[engine === 'webkit' ? 'iPhone 13' : 'Pixel 7'])
        await page.addInitScript(value => localStorage.setItem('budge-dark-mode',String(value)), dark)
        await page.route('**/*', route => {
          const request = route.request()
          if (!request.url().startsWith(url + '/')) return route.abort()
          if (initialOnly && request.resourceType() === 'script') return route.abort()
          return route.continue()
        })
        await page.goto(url)
        return page
      }
      const page = await openPage(true)
      const splash = page.locator('.splash')
      await splash.locator('.wordmark').waitFor()
      assert.equal(await splash.locator('.wordmark').textContent(), 'Budge.')
      assert.equal(await splash.locator('svg, img, .coast-art').count(), 0)
      assert.equal(await splash.evaluate(el => getComputedStyle(el).backgroundColor),
        dark ? 'rgb(0, 32, 41)' : 'rgb(0, 69, 63)')
      await page.evaluate(async () => { await document.fonts.ready })
      const logo = await splash.locator('.wordmark').boundingBox()
      const viewport = page.viewportSize()
      assert.ok(Math.abs(logo.x + logo.width / 2 - viewport.width / 2) < 1)
      assert.ok(Math.abs(logo.y + logo.height / 2 - viewport.height / 2) < 1)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight))
      if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/'+engine+'-'+(dark?'night':'day')+'.png',scale:'css'})
      await page.close()
      const launch = await openPage(false)
      await launch.getByRole('button',{name:'Get started'}).waitFor()
      assert.equal(await launch.locator('.splash').count(),0)
      await launch.close()
    }
    console.log(engine, 'splash passed')
  } finally { await browser.close() }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
