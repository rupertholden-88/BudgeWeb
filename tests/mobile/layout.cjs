// Run with Playwright available against a local test build with dummy Firebase settings.
const { chromium, webkit, devices } = require('playwright')
const assert = require('node:assert/strict')
const port = Number(process.env.PORT || 3275)
const url = 'http://127.0.0.1:' + port
const screens = ['Home','Budget','Wealth','Insights']
const sample = (large) => {
  const now = new Date()
  const day = now.getDate()
  const month = i => new Date(now.getFullYear(), now.getMonth() - i, 1, 12).toISOString().slice(0,10)
  const category = (key, owner, type, label, rows) => ({ key, owner, type, label,
    items: rows.map(([label, amount, paymentDay], i) => ({ id: key+i, label, amount, priority:'NONE', paymentDay })) })
  return {
    savedAt: now.toISOString(), nameNiamh:large ? 'Alexandra' : 'Alex', nameRupert:'Jamie', nameJoint:'Joint', spendHistory:[], debts:[{id:'loan',type:'PERSONAL_LOAN',label:'Loan',owner:'JOINT',monthlyPayment:600,currentBalance:6000,interestRate:0,isZeroPercent:false}],
    categories: [
      category('a','NIAMH','INCOME','Income',[['Salary',large ? 1234567 : 3600]]),
      category('b','RUPERT','INCOME','Income',[['Salary',2800]]),
      category('j','JOINT','EXPENSE','Household',[['Council tax',185,day],['Energy',112,day],['Broadband',32,day],['Rent',2000],['Groceries',687]]),
      category('s','JOINT','SAVINGS','Saving',[['Rainy day',1500]])],
    savingsHistory:[24320,19750,20500,17400,16000,14200].map((amount,i)=>({owner:'JOINT',date:month(i),
      assets:[{id:'cash',label:'Savings',type:'CASH',amount},{id:'shares',label:'Shares',type:'STOCKS_SHARES_ISA',amount:48000}]})),
    properties:[{id:'house',label:'Home',owner:'JOINT',estimatedValue:large ? 12345678 : 118000}],
  }
}
async function check(browser, engine, width, height, dark=false) {
  const context = await browser.newContext({ ...(width === 412 && engine === 'chromium' ? devices['Pixel 7'] : width === 375 && engine === 'webkit' ? devices['iPhone 8'] : {}), viewport:{width,height}, isMobile:true, hasTouch:true, deviceScaleFactor:2, locale:'en-GB' })
  try {
    await context.route('**/*', route => route.request().url().startsWith(url+'/') ? route.continue() : route.abort())
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.addInitScript(({data,dark}) => {
      localStorage.setItem('budge-data',JSON.stringify(data))
      localStorage.setItem('budge-dark-mode',String(dark))
    }, { data:sample(width === 320), dark })
    await page.goto(url)
    const landscape = width < 1024 && width > height && height <= 540
    if (landscape) {
      // Browsers in device emulation report zero cutout insets.
      await page.addStyleTag({content: '.app-shell { --left-safe: 32px; --right-safe: 18px; }'})
    }
    assert.match(await page.locator('meta[name=viewport]').getAttribute('content'), /viewport-fit=cover/)
    if (width === 412) {
      // Stress the layout with enlarged text, independent of host system settings.
      await page.addStyleTag({ content: 'html,body { -webkit-text-size-adjust: 125%; text-size-adjust: 125%; }' })
    }
    if (width === 375) {
      const manifest = await (await page.request.get(url + '/manifest.webmanifest')).json()
      assert.equal(manifest.display, 'standalone')
      assert.equal(manifest.theme_color.toLowerCase(), '#00453f')
      for (const icon of manifest.icons) assert.ok((await page.request.get(url + icon.src)).ok())
      assert.ok(await page.locator('link[rel="apple-touch-icon"]').count())
    }
    const nav = page.getByRole('navigation',{name:'Main navigation'})
    const tap = async label => nav.getByRole('button',{name:label,exact:true}).tap()
    for (const screen of screens) {
      await tap(screen)
      // A tap can return while the previous heading is still mounted in WebKit.
      await nav.getByRole('button', {name:screen, exact:true}).and(page.locator('[aria-current="page"]')).waitFor()
      const heading = page.locator('main h1').first()
      await heading.waitFor()
      if (screen !== 'Home') assert.match(await heading.innerText(), new RegExp(screen,'i'))
      await page.evaluate(()=>document.fonts.ready)
      await page.evaluate(() => Promise.all(document.getAnimations().filter(a =>
        a.effect.getTiming().iterations === 1).map(a => a.finished.catch(()=>{}))))
      await page.waitForFunction(() => getComputedStyle(document.querySelector('main .screen-enter')).opacity === '1')
      await page.waitForTimeout(250)
      const id = [engine,width,dark?'dark':'light',screen].join('-')
      if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/'+id+'.png',scale:'css'})
      const issues = await page.evaluate(() => Array.from(document.querySelectorAll('main, main .overflow-y-auto, main h1, .life-total, .life-row, nav'))
        .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth+2)
        .map(el => [el.tagName,el.className.substring(0,32),el.scrollWidth-el.clientWidth]))
      assert.deepEqual(issues, [], id + ' overflow ' + JSON.stringify(issues))
      if (width < 1024) {
        const targets = await nav.locator('button').evaluateAll(nodes => nodes.map(n => [n.offsetWidth, n.offsetHeight]))
        assert.equal(targets.length,4)
        assert.ok(targets.every(([w,h]) => w >= 44 && h >= 44))
      }
      if (landscape) {
        const rail = await nav.boundingBox()
        const content = await page.locator('main').boundingBox()
        const first = await nav.locator('button').first().boundingBox()
        const last = await nav.locator('button').last().boundingBox()
        assert.ok(rail.x + rail.width <= content.x && first.x >= 32, id)
        assert.ok(last.y > first.y && last.y + last.height <= height, id)
        assert.ok(content.y <= 46, id)
        if (screen === 'Home') assert.equal(content.x + content.width, width, id)
        else assert.ok(content.x + content.width <= width - 18, id)
      }
      const chromeColour = await page.evaluate(() => {
        const root = getComputedStyle(document.documentElement)
        const coast = document.querySelector('.coast-header')
        const token = coast?.offsetHeight ? '--life-sea' : '--bg'
        return [document.querySelector('meta[name="theme-color"]').content, root.getPropertyValue(token).trim()]
      })
      assert.equal(chromeColour[0],chromeColour[1],id)
      if (screen === 'Home') {
        if (width < 1024) {
          const edge = await page.locator('.life-home').evaluate(el => {
            const hero = el.querySelector('.coast-hero')
            const gap = el.getBoundingClientRect().right - hero.getBoundingClientRect().right
            const style = getComputedStyle(el)
            el.scrollTop = 30
            const scrolled = el.scrollTop
            el.scrollTop = 0
            return {gap,scrolled,coarse:matchMedia('(pointer: coarse)').matches,bar:style.scrollbarWidth}
          })
          assert.ok(Math.abs(edge.gap) < 1,id)
          assert.ok(edge.scrolled > 0,id)
          if (edge.coarse && edge.bar) assert.equal(edge.bar,'none',id)
        }
        const schedule = page.getByRole('button',{name:'Full 60-day schedule'})
        assert.equal(await page.locator('.life-row').filter({hasText:'Council tax'}).count(),1)
        await schedule.tap()
        const dates = page.getByRole('dialog',{name:'Full 60-day schedule'})
        await dates.waitFor()
        assert.ok(await dates.getByRole('listitem').filter({hasText:'Council tax'}).count() >= 2)
        await dates.getByRole('button',{name:'Close'}).tap()
        await dates.waitFor({state:'hidden'})
        await schedule.waitFor()
        await tap('Home')
        await page.locator('.life-home').waitFor()
        const hero = await page.locator('.life-home .coast-art').boundingBox()
        const coast = await page.locator('.life-home .coast-hero').boundingBox()
        assert.ok(hero.y + hero.height <= height, id + ' illustration cropped')
        if (height > width) assert.ok(Math.abs(coast.y + coast.height - hero.y - hero.height) < 1, id + ' gap below illustration')
        const image = await page.locator('.coast-art').evaluate(n => getComputedStyle(n).backgroundImage)
        assert.ok(image.includes(dark ? 'night.webp' : 'coast.webp'))
      }
      if (screen === 'Budget' && (width === 393 || width === 430)) {
        const flow = page.getByRole('region', {name:'Household money flow'})
        const flowHelp = flow.getByText('How to read the flow',{exact:true})
        await flowHelp.tap()
        await flow.getByText(/Wider ribbons/).waitFor()
        await flowHelp.tap()
        const drawing = flow.locator(':scope > svg')
        await drawing.scrollIntoViewIfNeeded()
        const bounds = await drawing.boundingBox()
        // Check both sides of the printed ribbons, well clear of the blended centre.
        await drawing.tap({position:{x:bounds.width * 0.1, y:42}})
        await flow.locator('[aria-live]').getByText(/Salary/).first().waitFor()
        assert.equal(await flow.locator('details button').first().getAttribute('aria-pressed'),'true')
        await drawing.tap({position:{x:bounds.width * 0.9, y:32}})
        await flow.locator('[aria-live]').getByText(/Rent/).first().waitFor()
        const expenses = flow.getByRole('button',{name:/Bills & living/})
        assert.equal(await expenses.getAttribute('aria-pressed'),'true')
        await expenses.press('Enter')
        assert.equal(await expenses.getAttribute('aria-pressed'),'false')
        const editSplit = page.getByRole('button',{name:/Joint contributions/})
        const sheet = page.getByRole('dialog',{name:'Joint contributions'})
        const choice = name => sheet.getByRole('button',{name,exact:true})
        await editSplit.tap()
        await choice('By income').tap()
        await sheet.getByText('£2,877.75',{exact:true}).waitFor()
        await sheet.getByText('£2,238.25',{exact:true}).waitFor()
        await choice('Custom').tap()
        const percentage = sheet.getByRole('textbox')
        await percentage.fill('101')
        assert.ok(await choice('Save split').isDisabled())
        await percentage.fill('60')
        await sheet.getByText('£3,069.60',{exact:true}).waitFor()
        await sheet.getByText('£2,046.40',{exact:true}).waitFor()
        if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/'+id+'-Split.png',scale:'css'})
        await choice('Save split').tap()
        await sheet.waitFor({state:'hidden'})
        assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('budge-data')).jointSplit.firstPercent),60)
        await page.getByText('£3,069.60',{exact:true}).first().waitFor()
      }
      if (screen === 'Budget' && (width === 375 || width === 412)) {
        await page.locator('button[aria-expanded]').filter({hasText:'Household'}).first().tap()
        await page.getByText('Council tax', {exact:true}).first().tap()
        const amount = page.getByRole('textbox',{name:'Amount per month for Council tax'})
        await amount.waitFor()
        await page.waitForTimeout(300)
        const selection = () => amount.evaluate(el => [el.selectionStart,el.selectionEnd])
        assert.deepEqual(await selection(),[3,3])
        await amount.evaluate(el => el.setSelectionRange(2,2))
        await amount.press('Backspace')
        assert.equal(await amount.inputValue(),'15')
        await page.setViewportSize({width,height:340})
        await amount.tap()
        await amount.fill('195.50')
        assert.equal(await amount.getAttribute('inputmode'),'decimal')
        const field = await amount.boundingBox()
        assert.ok(field.y >= 0 && field.y+field.height <= 340)
        assert.ok(await amount.evaluate(el=>parseFloat(getComputedStyle(el).fontSize) >= 16))
        await amount.press('Enter')
        await page.setViewportSize({width,height})
        const dialog = page.getByRole('dialog')
        const pick = name => dialog.getByRole('button',{name,exact:true})
        assert.equal(await pick('Essential').getAttribute('aria-pressed'),'true')
        await pick('Optional').tap()
        await dialog.getByText(/Excluded from essential costs/).waitFor()
        if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/'+id+'-Bill.png',scale:'css'})
        await pick('Close').tap()
        await tap('Insights')
        const net = page.getByRole('region',{name:'Your safety net'})
        await net.getByText('Review essential costs',{exact:true}).tap()
        const council = net.getByRole('checkbox',{name:/Council tax/})
        assert.equal(await council.isChecked(),false)
        await net.getByText('7.0 months',{exact:true}).waitFor()
        await council.tap()
        await net.getByText('6.7 months',{exact:true}).waitFor()
        await tap('Budget')
        const group = page.locator('button[aria-expanded]').filter({hasText:'Household'}).first()
        await group.waitFor()
        if (await group.getAttribute('aria-expanded') === 'false') await group.tap()
        await page.getByText('Council tax',{exact:true}).first().tap()
        await amount.evaluate(el => { el.focus(); el.setSelectionRange(1,1) })
        await page.waitForTimeout(300)
        assert.deepEqual(await selection(),[1,1])
        await pick('Essential').waitFor()
        assert.equal(await pick('Essential').getAttribute('aria-pressed'),'true')
        const waitDepth = depth => page.waitForFunction(expected => (history.state?.budgeDepth ?? 0) === expected, depth)
        await waitDepth(1)
        await pick('Move to…').tap()
        await waitDepth(2)
        await page.goBack()
        await page.getByRole('dialog',{name:/Move Council tax/}).waitFor({state:'hidden'})
        await waitDepth(1)
        await amount.fill('195.60')
        await page.goBack()
        await dialog.waitFor({state:'hidden'})
        await waitDepth(0)
        const reopen = async () => {
          await page.getByText('Council tax',{exact:true}).first().tap()
          await amount.waitFor()
          await waitDepth(1)
          await page.waitForTimeout(250)
        }
        await reopen()
        assert.equal(await amount.inputValue(),'195.6')
        const touch = engine === 'chromium' ? await context.newCDPSession(page) : null
        const pull = async (distance, body = false, panel = dialog) => {
          const box = await panel.boundingBox()
          const x = Math.round(box.x+(body ? 30 : box.width/2))
          const y = body ? Math.round((await dialog.getByText(/Would you keep paying/).boundingBox()).y+8) : Math.round(box.y+10)
          if (touch) {
            const send = (type,dy) => touch.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y:y+dy}]})
            await send('touchStart',0)
            await send('touchMove',Math.round(distance/2))
            await send('touchMove',distance)
            await send('touchEnd',0)
          } else if (body) {
            // WebKit automation has no native touch-drag API.
            await page.evaluate(({x,y,distance}) => {
              const target = document.elementFromPoint(x,y)
              for (const type of ['touchstart','touchmove','touchend']) {
                const event = new Event(type,{bubbles:true,cancelable:true})
                const point = {clientX:x,clientY:y+(type === 'touchstart' ? 0 : distance)}
                Object.assign(event,{touches:type === 'touchend' ? [] : [point],changedTouches:[point]})
                target.dispatchEvent(event)
              }
            },{x,y,distance})
          } else {
            await page.mouse.move(x,y)
            await page.mouse.down()
            await page.mouse.move(x,y+distance,{steps:5})
            await page.mouse.up()
          }
        }
        const confirmation = page.getByRole('dialog',{name:'Delete Council tax?'})
        for (const action of ['pull','back','cancel']) {
          await pick('Delete item').scrollIntoViewIfNeeded()
          // Let the previous touch and history transition finish before tapping the same spot again.
          await page.waitForTimeout(350)
          await pick('Delete item').tap()
          await confirmation.waitFor()
          await waitDepth(2)
          if (action === 'pull') await pull(135,false,confirmation)
          else if (action === 'back') await page.goBack()
          else await confirmation.getByRole('button',{name:'Cancel'}).tap()
          await confirmation.waitFor({state:'hidden'})
          await waitDepth(1)
          assert.equal(await amount.inputValue(),'195.6')
          assert.ok(await pick('Delete item').isVisible())
        }
        await dialog.evaluate(el => el.scrollTop = 0)
        await pull(22)
        await page.waitForTimeout(300)
        assert.ok(await dialog.isVisible())
        await dialog.evaluate(el => el.scrollTop = 60)
        assert.ok(await dialog.evaluate(el => el.scrollTop > 0))
        await pull(135,true)
        await page.waitForTimeout(350)
        assert.ok(await dialog.isVisible())
        await dialog.evaluate(el => el.scrollTop = el.scrollHeight)
        await pull(135)
        await dialog.waitFor({state:'hidden'})
        await waitDepth(0)
        await reopen()
        await dialog.evaluate(el => el.scrollTop = 0)
        await pull(135,true)
        await dialog.waitFor({state:'hidden'})
        await waitDepth(0)
        await reopen()
        await pick('Close').tap()
        await waitDepth(0)
        await tap('Home')
        await page.getByText('£196',{exact:true}).first().waitFor()
      }
      if (screen === 'Insights' && (width === 393 || width === 430)) {
        const net = page.getByRole('region',{name:'Your safety net'})
        await net.getByText('6.7 months',{exact:true}).waitFor()
        const scenario = net.locator('details').filter({has:page.locator('summary',{hasText:'Essentials only'})})
        await scenario.locator('summary').tap()
        await scenario.getByText(/first month you couldn’t cover/).waitFor()
        assert.match(await scenario.innerText(), /£2,624/)
        await scenario.locator('summary').tap()
        await net.getByText('Review essential costs',{exact:true}).tap()
        await net.getByRole('checkbox',{name:/Groceries/}).tap()
        await net.getByText('8.3 months',{exact:true}).waitFor()
        await net.getByText('Choose accessible savings').tap()
        await net.getByRole('checkbox',{name:/Savings/}).tap()
        await net.getByText('0.0 months',{exact:true}).waitFor()
        await tap('Home')
        await page.locator('.life-home').waitFor()
        await tap('Insights')
        await net.getByText('0.0 months',{exact:true}).waitFor()
        await net.getByText('Choose accessible savings').tap()
        await net.getByRole('checkbox',{name:/Savings/}).tap()
        await net.getByText('8.3 months',{exact:true}).waitFor()
        await page.getByRole('region',{name:'Joint account history'}).getByText(/Alex £3,069.60 · Jamie £2,046.40/).waitFor()
      }
      if (screen === 'Wealth' && width === 393) {
        const worthHelp = page.getByText('How net worth adds up',{exact:true})
        await worthHelp.tap()
        await page.locator('dd').getByText('£184,320',{exact:true}).waitFor()
        await worthHelp.tap()
        await page.getByRole('button',{name:'12M',exact:true}).tap()
        await page.getByRole('button',{name:/Previous/}).first().tap()
        await page.getByText(/£67,750/).first().waitFor()
      }
      const box = await nav.boundingBox()
      assert.ok(box && box.y+box.height <= height+1, id)
    }
    if (width === 393) {
      const button = name => page.getByRole('button', { name, exact:true })
      const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('budge-data')))
      await button('Settings').tap()
      const guide = page.getByText('How Budge works',{exact:true})
      await guide.tap()
      const syncHelp = page.getByText('How do I know my changes are saved?',{exact:true})
      await syncHelp.tap()
      await page.getByText(/reconnect and tap Retry/).waitFor()
      if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/'+engine+'-Guide.png',scale:'css'})
      await guide.tap()
      const paste = page.getByRole('textbox', {name:'Paste backup text'})
      await paste.fill('{"categories":[{}]}')
      await button('Preview backup').tap()
      await page.getByText(/Invalid backup/).first().waitFor()
      const previous = await read()
      const incoming = {...previous, nameJoint:'Test household', debts:[]}
      await paste.fill(JSON.stringify(incoming))
      await button('Preview backup').tap()
      await button('Import this backup').waitFor()
      assert.deepEqual(await read(), previous)
      await button('Cancel').tap()
      assert.deepEqual(await read(), previous)
      await page.locator('input[type=file][accept=".json"]').setInputFiles({
        name:'backup.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(incoming)),
      })
      await button('Import this backup').tap()
      assert.equal((await read()).debts.length,0)
      await button('Review previous version').tap()
      await button('Restore this version').tap()
      assert.deepEqual((await read()).debts,previous.debts)
      assert.equal((await read()).nameJoint,previous.nameJoint)
    }
    assert.deepEqual(errors,[])
    console.log(engine,width,height,dark?'dark':'light','complete')
  } finally { await context.close() }
}

async function run() {
  const engine = process.argv[2] || 'chromium'
  assert.ok(['chromium', 'webkit'].includes(engine))
  const browser = await (engine==='webkit' ? webkit : chromium).launch({executablePath:process.env.BROWSER_PATH})
  try {
    for(const viewport of [[375,667],[393,852],[430,932,true],[412,915],[360,780,true],[768,1024],[1024,768],[844,390],[706,313],[568,320,true],[320,568]]) {
      if (!process.env.WIDTHS || process.env.WIDTHS.split(',').includes(String(viewport[0]))) await check(browser, engine, ...viewport)
    }
  } finally { await browser.close() }
}
run().catch(e=>{console.error(e);process.exitCode=1})
