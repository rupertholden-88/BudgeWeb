// Run against a local production build with dummy Firebase settings.
const { chromium, webkit, devices } = require('playwright')
const assert = require('node:assert/strict')
const engine = process.argv[2] || 'chromium'
const url = 'http://127.0.0.1:' + Number(process.env.PORT || 3275)
async function run() {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch({ executablePath:process.env.BROWSER_PATH })
  try {
    const page = await browser.newPage(devices[engine === 'webkit' ? 'iPhone 13' : 'Pixel 7'])
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', e=>errors.push(e.message))
    await page.route('**/*',r=>r.request().url().startsWith(url+'/') ? r.continue() : r.abort())
    await page.addInitScript(() => {
      if (localStorage.getItem('budge-data')) return
      const properties = ['Orchard','Harbour'].map(label=>({id:label,label,owner:'JOINT',estimatedValue:280000}))
      const debts = ['Orchard','Harbour','Orchard'].map((propertyId,i)=>({
        id:String(i),label:'Loan '+i,propertyId,type:'MORTGAGE',owner:'JOINT',currentBalance:75000,monthlyPayment:450,interestRate:4,isZeroPercent:false,
      }))
      localStorage.setItem('budge-data',JSON.stringify({nameNiamh:'Alex',nameRupert:'Jamie',nameJoint:'Joint',savedAt:new Date().toISOString(),
        categories:[], spendHistory:[], debts, properties, savingsHistory:[]}))
    })
    const button = name=>page.getByRole('button',{name,exact:true})
    const advisor = ()=>page.locator('.life-home button').filter({hasText:'Advisor'}).tap()
    const open = i=>button('Open mortgage planner for Loan '+i).tap()
    const close = async () => {
      await button('Close mortgage planner').tap()
      await page.waitForFunction(()=>!history.state?.budgeDepth)
    }
    await page.goto(url)
    await advisor()
    await open(0)
    const portrait = await page.screenshot({scale:'css',clip:{x:0,y:0,width:360,height:480}})
    await button('Add property picture').tap()
    const input = page.getByLabel('Choose photo or artwork')
    await input.setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('invalid')})
    await page.getByRole('alert').filter({hasText:'Couldn’t open'}).waitFor()
    await input.setInputFiles({name:'portrait.png',mimeType:'image/png',buffer:portrait})
    await button('Full picture').waitFor()
    assert.equal(await button('Full picture').getAttribute('aria-pressed'),'true')
    assert.equal(await page.locator('img[alt="Orchard"]').evaluate(img=>getComputedStyle(img).objectFit),'contain')
    await button('Full picture').tap()
    const frame = await page.locator('img[alt="Orchard"]').evaluate(img => {
      const bounds = img.getBoundingClientRect(), outer = img.parentElement.getBoundingClientRect()
      return { ratio:bounds.width/bounds.height, centre:bounds.x+bounds.width/2-outer.x-outer.width/2, inset:bounds.y-outer.y }
    })
    assert.ok(Math.abs(frame.ratio-0.75)<0.01 && Math.abs(frame.centre)<1 && frame.inset>=9,JSON.stringify(frame))
    if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/'+engine+'-portrait.png',scale:'css'})
    await button('Fill frame').tap()
    await page.getByLabel('Move crop up or down').waitFor()
    await page.getByRole('slider').fill('65')
    await button('Save picture').tap()
    await button('Edit property picture').waitFor()
    await page.reload()
    await advisor()
    await open(1)
    await button('Add property picture').waitFor()
    await close()
    await open(2)
    await button('Edit property picture').waitFor()
    await page.locator('img[alt="Orchard"]').evaluate(img=>img.decode())
    assert.equal(await page.locator('img[alt="Orchard"]').evaluate(img=>img.style.objectPosition),'65% 65%')
    if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/'+engine+'-property.png',scale:'css'})
    await button('Edit property picture').tap()
    await page.getByLabel('Choose another picture').setInputFiles('public/landscapes/coast.webp')
    await page.getByLabel('Move crop left or right').waitFor()
    await button('Save picture').tap()
    await page.waitForFunction(()=>history.state?.budgeDepth===1)
    await page.waitForFunction(()=>document.querySelector('img[alt="Orchard"]')?.naturalWidth === 1600)
    await button('Edit property picture').tap()
    await button('Remove picture').tap()
    await button('Remove').tap()
    await button('Add property picture').waitFor()
    await close()
    await open(0)
    await button('Add property picture').waitFor()
    const budget = await page.evaluate(()=>JSON.parse(localStorage.getItem('budge-data')))
    assert.equal(budget.debts[0].monthlyPayment,450)
    assert.deepEqual(Object.keys(budget.properties[0]).sort(),['estimatedValue','id','label','owner'])
    assert.deepEqual(errors,[])
    console.log(engine,'property picture passed')
  } finally { await browser.close() }
}
run().catch(e=>{console.error(e);process.exitCode=1})
