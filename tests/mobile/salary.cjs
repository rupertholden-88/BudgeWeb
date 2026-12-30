// Local build only. Use a fictional household with one established salary.
const { chromium, webkit, devices } = require('playwright')
const assert = require('node:assert/strict')
const engine = process.argv[2] || 'chromium'
const url = 'http://127.0.0.1:' + Number(process.env.PORT || 3275)
async function run() {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch({executablePath:process.env.BROWSER_PATH})
  try {
    const page = await browser.newPage(devices[engine === 'webkit' ? 'iPhone 13' : 'Pixel 7'])
    page.setDefaultTimeout(20000)
    await page.route('**/*', r => r.request().url().startsWith(url+'/') ? r.continue() : r.abort())
    await page.addInitScript(() => {
      if (localStorage.getItem('budge-data')) return
      const now = new Date()
      const year = now.getFullYear() - Number(now.getMonth() < 3 || (now.getMonth() === 3 && now.getDate() < 6))
      const categories = ['NIAMH','RUPERT'].map(owner => ({
        key:owner,owner,type:'INCOME',label:'Income',items:[
          {id:owner,label:'Salary / Wages',amount:3500,priority:'NONE'},
          {id:owner+'bank',label:'Interest - Bank',amount:8,priority:'NONE'},
        ],
      }))
      categories[1].items[0].payslips = [{month:year+'-05',amounts:{net:3500}}]
      const childcarePlans = { RUPERT:{[year]:{taxableYtd:'88000',remainingPays:'1',regularPay:'8000',bonus:'800'}} }
      localStorage.setItem('budge-data', JSON.stringify({nameNiamh:'Alex',nameRupert:'Jamie',nameJoint:'Joint',
        categories, childcarePlans, savedAt:now.toISOString(), debts:[],spendHistory:[],savingsHistory:[]}))
    })
    const tap = name => page.getByRole('button',{name,exact:typeof name==='string'}).tap()
    const toggle = name => page.getByRole('switch',{name:name+' salary tracking'})
    const panel = page.locator('.income-history')
    await page.goto(url)
    await page.getByText('£3,200 below £100k').waitFor()
    if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/'+engine+'-salary.png',scale:'css'})
    await tap(/Jamie · £100k forecast/)
    const yearSelect = panel.getByRole('combobox',{name:'Tax year',exact:true})
    await yearSelect.waitFor()
    await page.waitForFunction(() => getComputedStyle(document.querySelector('main .screen-enter')).opacity === '1')
    const tick = await panel.getByRole('button',{name:/Jamie · £100k forecast/}).getByText('£100k',{exact:true}).boundingBox()
    assert.ok(tick.width > tick.height, 'threshold label stays on one line')
    const current = Number(await yearSelect.inputValue())
    if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/'+engine+'-forecast.png',scale:'css'})
    await yearSelect.selectOption(String(current - 1))
    await panel.getByText('Forecast incomplete').waitFor()
    assert.equal(await panel.getByText('£3,200 below £100k').count(),0)
    assert.equal(await panel.getByRole('button',{name:/Jamie · £100k forecast/}).getByText('£100k',{exact:true}).count(),0)
    await yearSelect.selectOption(String(current))
    await panel.getByText('£3,200 below £100k').waitFor()
    await panel.getByRole('button',{name:/Jamie · £100k forecast/}).getByText('£100k',{exact:true}).waitFor()
    assert.equal(await panel.getByText('Alex').count(),0)
    assert.equal(await panel.getByText(/Interest - Bank/).count(),0)
    await tap('Settings')
    assert.equal(await toggle('Alex').isChecked(),false)
    assert.equal(await toggle('Jamie').isChecked(),true)
    await toggle('Alex').tap()
    await tap('Insights')
    await tap('Alex')
    await panel.getByText(/Alex · £100k forecast/).waitFor()
    await tap('Jamie')
    await panel.getByText('£3,200 below £100k').waitFor()
    await tap('Settings')
    await toggle('Jamie').tap()
    await toggle('Alex').tap()
    await page.waitForFunction(()=>Object.values(JSON.parse(localStorage.getItem('budge-data')).salaryTracking || {}).filter(x=>x===false).length===2)
    await page.reload()
    await tap('Insights')
    await page.locator('main h1').waitFor()
    assert.equal(await panel.count(),0)
    await tap('Settings')
    await toggle('Jamie').tap()
    await tap('Home')
    await page.getByText('£3,200 below £100k').waitFor()
    await page.evaluate(() => {
      const data = JSON.parse(localStorage.getItem('budge-data'))
      const year = Object.keys(data.childcarePlans.RUPERT)[0]
      data.categories[1].items[0].payslips = [{month:year+'-12',amounts:{net:5100,tax:1500,ni:300}}]
      delete data.childcarePlans
      localStorage.setItem('budge-data', JSON.stringify(data))
    })
    await page.reload()
    await page.getByText(/Monthly estimates can miss/).waitFor()
    await tap(/Jamie · £100k forecast/)
    await panel.getByLabel(/Taxable pay to date across all jobs/).waitFor()
    await page.waitForFunction(() => getComputedStyle(document.querySelector('main .screen-enter')).opacity === '1')
    if (process.env.SHOTS) await page.screenshot({path:process.env.SHOTS+'/'+engine+'-missing.png',scale:'css'})
    await panel.getByLabel(/Taxable pay to date across all jobs/).fill('75000')
    await tap('Use checked pay to date')
    await panel.getByLabel(/Taxable pay per remaining payday/).fill('8000')
    await panel.getByLabel(/Paydays remaining/).fill('3')
    await panel.getByLabel(/Expected taxable bonuses/).fill('1000')
    await panel.getByText('At £100,000',{exact:true}).first().waitFor()
    await panel.getByLabel(/Expected taxable bonuses/).fill('1000.01')
    await panel.getByText('£0.01 over £100k',{exact:true}).first().waitFor()
    await panel.getByText('Tax breakdown and pension options',{exact:true}).tap()
    await panel.getByText(/After expected bonuses, you are £0.01 above/).waitFor()
    console.log(engine,'salary tracking passed')
  } finally { await browser.close() }
}
run().catch(e=>{console.error(e);process.exitCode=1})
