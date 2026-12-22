// Run against a local test build with dummy Firebase settings and Playwright.
const { chromium, webkit, devices } = require('playwright')
const assert = require('node:assert/strict')
const engine = process.argv[2] || 'chromium'
// Build small text PDFs in memory. All offsets are ASCII byte positions.
function example(month) {
  const lines = ['Pay date 25/0'+month+'/2026','Gross pay 3500.00','Income tax 500.00','Net pay 2750.00']
  const stream = 'BT /F1 14 Tf 50 740 Td 25 TL '+lines.map(line=>'('+line+') Tj T*').join(' ')+' ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream',
  ]
  let pdf = '%PDF-1.4\n'
  let xref = 'xref\n0 6\n0000000000 65535 f \n'
  for (const [i,body] of objects.entries()) {
    xref += String(pdf.length).padStart(10,'0')+' 00000 n \n'
    pdf += (i+1)+' 0 obj\n'+body+'\nendobj\n'
  }
  pdf += xref+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+pdf.length+'\n%%EOF'
  return {name:'example-'+month+'.pdf',mimeType:'application/pdf',buffer:Buffer.from(pdf)}
}
const [first,second,third] = [1,2,3].map(example)
const url = 'http://127.0.0.1:' + Number(process.env.PORT || 3275)
async function run() {
  const browser = await (engine === 'webkit' ? webkit : chromium).launch({executablePath:process.env.BROWSER_PATH})
  try {
    const page = await browser.newPage(devices[engine === 'webkit' ? 'iPhone 13' : 'Pixel 7'])
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror',e => errors.push(e.message))
    await page.route('**/*',r=>r.request().url().startsWith(url+'/') ? r.continue() : r.abort())
    await page.addInitScript(() => {
      Object.defineProperty(window,'LanguageModel',{value:{create(){}}})
      if (!localStorage.getItem('budge-data')) localStorage.setItem('budge-data',JSON.stringify({
        nameNiamh:'Alex', nameRupert:'Jamie', nameJoint:'Joint', savedAt:new Date().toISOString(),
        categories:[{key:'a',owner:'NIAMH',type:'INCOME',label:'Income',items:[{id:'a1',label:'Salary',amount:3000,priority:'NONE'}]}],
        spendHistory:[], debts:[], savingsHistory:[], properties:[]
      }))
    })
    const button = name => page.getByRole('button',{name,exact:true})
    await page.goto(url)
    await button('Insights').tap()
    const panel = page.locator('.income-history')
    await panel.locator('summary').first().tap()
    const upload = panel.locator('input[accept*="pdf"]').first()
    await upload.setInputFiles(first)
    await button('Review 1 payslip').tap()
    await panel.getByText('Check the figures against your payslip').waitFor()
    assert.equal(await panel.getByLabel('Take-home pay in pounds').inputValue(),'2750')
    await button('Save confirmed figures').tap()
    await panel.getByText('Confirmed figures saved.').waitFor()
    await upload.setInputFiles([second,third])
    await button('Review 2 payslips').tap()
    await button('Save 2 payslips').tap()
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('budge-data')).categories[0].items[0].payslips?.length===3)
    await page.reload()
    await button('Insights').tap()
    await panel.getByText('Recorded pay history').waitFor()
    const item = await page.evaluate(()=>JSON.parse(localStorage.getItem('budge-data')).categories[0].items[0])
    assert.equal(item.amount,3000)
    assert.deepEqual(item.payslips.map(s=>s.month),['2026-01','2026-02','2026-03'])
    await upload.setInputFiles({name:'broken.pdf',mimeType:'application/pdf',buffer:Buffer.from('invalid')})
    await button('Review 1 payslip').tap()
    await panel.getByText(/could not read this PDF/).waitFor()
    await button('Back to files').tap()
    await panel.getByText('Recorded pay history').waitFor()
    assert.deepEqual(errors,[])
    console.log(engine,'passed single, batch, reload, unchanged salary and damaged file')
  } finally { await browser.close() }
}
run().catch(e=>{console.error(e);process.exitCode=1})
