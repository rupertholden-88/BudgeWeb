const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

const modules = {}
function load(name) {
  if (modules[name]) return modules[name]
  const compiled = ts.transpileModule(fs.readFileSync('src/lib/' + name + '.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  })
  const exports = {}
  new Function('exports', 'require', compiled.outputText)(exports, path => load(path.slice(2)))
  return modules[name] = exports
}
const { readPayLines } = load('localPayslip')
const { payslipPayMonth, payslipTaxFields } = load('childcareIncome')

test('extracts a narrative date, net pay and side-by-side deductions', () => {
  const text = [
    'Your take home pay is £2,150 .00 for 28 October 2026',
    'This is what your pay is made up of... This has been paid out for you...',
    'Salary £3,000 .00 PAYE Tax -£525 .00',
    'Bonus £200.00 National Insurance -£250.00',
    'Pension Contribution -£275.00 Total £775.00',
    'Total £2,925.00',
    'This means your net pay is £2,150.00',
    'Good news - your employer has also paid £120.00 into',
    'your Pension Fund this period, making a total of £395.00',
  ].join('\n')
  assert.equal(payslipPayMonth(text), '2026-10')
  assert.equal(payslipTaxFields(text).date, '2026-10-28')
  assert.deepEqual(readPayLines(text).amounts, {
    net: 2150, basic: 3000, tax: 525, bonus: 200, ni: 250, pension: 275, employerPension: 120,
  })
  assert.equal(payslipTaxFields(text).amount, '')
})

test('keeps cumulative and ambiguous totals out of the period figures', () => {
  const text = 'Gross pay (YTD) £32,000.00\nBonus £200.00 £800.00\nNet pay £1,900.00\nYear to date\nGross pay £32,000.00\nBonus £800.00\n'
  assert.deepEqual(readPayLines(text).amounts, { net: 1900 })
  assert.equal(readPayLines('Net pay £1,900.00\nNet pay £1,800.00').amounts.net, undefined)
})

test('allows labelled dates in a line of document fields without guessing the year', () => {
  assert.equal(payslipPayMonth('Pay date: 26 / 11 / 2026  Employee number 321'), '2026-11')
  assert.equal(payslipPayMonth('Your take-home pay is £1,800.00 for 31 February 2026'), '')
})

test('extracts tabular header-then-value pay dates, Sept dates, and horizontal summary bars', () => {
  const tabular = [
    'Employee No   Pay Date   Tax Period   Tax Code',
    '1042   28-Sept-2026   06   1257L',
    'Basic Salary £4,000.00   PAYE Tax £580.00',
    'Annual Bonus £500.00   Employee NI £240.00',
    'Workplace Pension £200.00   Employer Pension £160.00',
    'Total Gross Pay   Taxable Pay   Total Deductions   Net Pay',
    '£4,500.00   £4,300.00   £1,020.00   £3,480.00',
  ].join('\n')
  assert.equal(payslipPayMonth(tabular), '2026-09')
  assert.deepEqual(readPayLines(tabular).amounts, {
    basic: 4000, tax: 580, bonus: 500, ni: 240, pension: 200, employerPension: 160, gross: 4500, net: 3480,
  })
  assert.equal(payslipPayMonth('Period ending: 30/11/2025'), '2025-11')
  assert.equal(payslipPayMonth('Pay period: 2025-10'), '2025-10')
})

test('summarizes multi-month payslip history and household timeline', () => {
  const { summarizePayslips, householdPayslipTimeline } = load('payslipHistory')
  const { defaultBudgetData } = load('models')
  const slips = [
    { month: '2025-12', amounts: { net: 3100, gross: 4500, bonus: 800, pension: 200, employerPension: 150 } },
    { month: '2025-10', amounts: { net: 2600, gross: 3700, pension: 185, employerPension: 140 } },
    { month: '2025-11', amounts: { net: 2600, gross: 3700, pension: 185, employerPension: 140 } },
  ]
  const summary = summarizePayslips(slips)
  assert.equal(summary.count, 3)
  assert.equal(summary.fromMonth, '2025-10')
  assert.equal(summary.toMonth, '2025-12')
  assert.equal(summary.latestNet, 3100)
  assert.equal(summary.averageNet, 2766.67)
  assert.equal(summary.totalBonuses, 800)
  assert.equal(summary.bonusMonths, 1)
  assert.deepEqual(summary.grossLast12Months, { total: 11900, months: 3 })

  const budget = defaultBudgetData()
  budget.categories[0].items[0].payslips = slips
  const timeline = householdPayslipTimeline(budget)
  assert.equal(timeline.length, 3)
  assert.equal(timeline[0].month, '2025-10')
  assert.equal(timeline[2].totalNet, 3100)
  assert.equal(timeline[2].totalBonus, 800)
})

test('prevents YTD gross leaks across lines or columns and populates tax-year income plan from monthly slips', () => {
  const { readPeriodTaxablePay } = load('localPayslip')
  const { deriveTaxYearPlan, periodTaxablePay } = load('payslipHistory')
  const { projectIncome } = load('childcareIncome')

  // Inline YTD label with no period figure must never steal the next line's amount as Gross pay
  const ytdNextLine = 'Gross Pay YTD £64,000.00\n£5,400.00\nNet Pay £3,200.00\n'
  assert.deepEqual(readPayLines(ytdNextLine).amounts, { net: 3200 })

  // Side-by-side Period | YTD summary where YTD column repeats Total Gross Pay
  const sideYtd = 'Basic Salary £4,000.00   Total Gross Pay £48,000.00\nNet Pay £2,900.00\n'
  assert.equal(readPayLines(sideYtd).amounts.gross, undefined)

  // Narrative payslip period taxable pay from left-column Total (and fallback from net + tax + ni)
  const narrative = [
    'Your take home pay is £2,150 .00 for 28 October 2026',
    'This is what your pay is made up of... This has been paid out for you...',
    'Salary £3,000 .00 PAYE Tax -£525 .00',
    'Bonus £200.00 National Insurance -£250.00',
    'Pension Contribution -£275.00 Total £775.00',
    'Total £2,925.00',
    'This means your net pay is £2,150.00',
  ].join('\n')
  assert.equal(readPeriodTaxablePay(narrative, 2150), 2925)
  assert.equal(periodTaxablePay({ month: '2026-10', amounts: { net: 2150, basic: 3000, bonus: 200, tax: 525, ni: 250, pension: 275 } }), 2925)

  // Deriving a 2026/27 tax-year forecast from already-saved monthly payslips + prior-year March bonus
  const folderSlips = [
    { month: '2026-03', amounts: { net: 6200, basic: 4000, bonus: 5000, tax: 2100, ni: 300, pension: 400 } },
    { month: '2026-04', payDate: '2026-04-28', amounts: { net: 2800, basic: 4000, tax: 620, ni: 180, pension: 400 } },
    { month: '2026-05', payDate: '2026-05-28', amounts: { net: 2800, basic: 4000, tax: 620, ni: 180, pension: 400 } },
    { month: '2026-06', payDate: '2026-06-26', amounts: { net: 2800, basic: 4000, tax: 620, ni: 180, pension: 400 } },
  ]
  const derived = deriveTaxYearPlan(folderSlips, 2026)
  assert.equal(derived.slipCount, 3)
  assert.equal(derived.plan.taxableYtd, '10800.00') // 3 * (2800 + 620 + 180) = 10,800
  assert.equal(derived.plan.regularPay, '3600.00')
  assert.equal(derived.plan.remainingPays, '9') // Jul..Mar
  assert.equal(derived.plan.bonus, '5000.00') // from 2026-03
  assert.deepEqual(derived.missingMonths, [])
  assert.equal(projectIncome(derived.plan).adjusted, 4_820_000) // £48,200.00 in pence

  // £100k tax trap analysis & salary sacrifice start timing
  const { buildTaxTrapAnalysis, sacrificeStartTiming } = load('taxTrapPlan')
  const trapPlan = { taxableYtd: '72000.00', regularPay: '8000.00', remainingPays: '4', bonus: '5000.00' } // £109,000 total -> £9,000 over £100k
  const analysis = buildTaxTrapAnalysis(trapPlan, [], 2026)
  assert.equal(analysis.excessPence, 900_000)
  assert.equal(analysis.monthlySacrificePence, 225_000) // £2,250/payday across 4 paydays
  assert.equal(analysis.sippCashPence, 720_000) // £7,200 cash paid into SIPP
  assert.equal(analysis.incomeTaxSavedPence, 540_000) // 60% of £9,000 = £5,400
  assert.equal(analysis.crossingMonth, '2027-03')
  const at3k = sacrificeStartTiming(analysis, 3000)
  assert.equal(at3k.fitsBeforeApril, true)
  assert.equal(at3k.monthsNeeded, 3)
  assert.equal(at3k.latestStartMonth, '2027-01') // Jan, Feb, Mar
})

test('infers unlabelled one-off bonuses from taxable pay spikes without mistaking salary-sacrifice step changes', () => {
  const { effectiveBonusesByMonth, deriveTaxYearPlan } = load('payslipHistory')
  const slips = [
    { month: '2026-02', amounts: { net: 5040.50, basic: 7708.34, tax: 1900, ni: 382.42, pension: 385.42 } }, // taxable 7322.92
    { month: '2026-03', amounts: { net: 11040.50, basic: 7708.34, tax: 5700, ni: 582.42, pension: 385.42 } }, // taxable 17322.92 (+10000 bonus)
    { month: '2026-04', payDate: '2026-04-28', amounts: { net: 5040.50, basic: 7708.34, tax: 1900, ni: 382.42, pension: 385.42 } },
    { month: '2026-05', payDate: '2026-05-28', amounts: { net: 5040.50, basic: 7708.34, tax: 1900, ni: 382.42, pension: 385.42 } },
    { month: '2026-06', payDate: '2026-06-26', amounts: { net: 5330.49, basic: 7708.34, tax: 2100, ni: 392.43, pension: 385.42 } }, // taxable 7822.92 (+500)
    { month: '2026-07', payDate: '2026-07-28', amounts: { net: 5040.50, basic: 7708.34, tax: 1900, ni: 382.42, pension: 385.42 } }, // taxable 7322.92
    { month: '2026-08', payDate: '2026-08-28', amounts: { net: 4511.82, basic: 7708.34, tax: 1550, ni: 348.99, pension: 385.42 } }, // taxable 6410.81 (new sacrifice)
    { month: '2026-09', payDate: '2026-09-28', amounts: { net: 4946.42, basic: 7708.34, tax: 1850, ni: 364.39, pension: 385.42 } }, // taxable 7160.81 (+750)
    { month: '2026-10', payDate: '2026-10-28', amounts: { net: 4511.43, basic: 7708.34, tax: 1550, ni: 349.38, pension: 385.42 } }, // taxable 6410.81
    { month: '2026-11', payDate: '2026-11-27', amounts: { net: 4511.42, basic: 7708.34, tax: 1550, ni: 349.39, pension: 385.42 } }, // taxable 6410.81
  ]
  const detected = effectiveBonusesByMonth(slips)
  assert.deepEqual(detected.get('2026-03'), { amount: 10000, inferred: true })
  assert.deepEqual(detected.get('2026-06'), { amount: 500, inferred: true })
  assert.deepEqual(detected.get('2026-09'), { amount: 750, inferred: true })
  assert.equal(detected.get('2026-07'), undefined)
  assert.equal(detected.get('2026-08'), undefined)
  assert.equal(detected.get('2026-10'), undefined)
  assert.equal(detected.get('2026-11'), undefined)

  // Feeds the inferred March bonus straight into 2026/27 expected taxable bonuses
  const derived = deriveTaxYearPlan(slips, 2026)
  assert.equal(derived.plan.bonus, '10000.00')
})

test('scanned pay labels can contain extra spaces or missing spaces without guessing a damaged date', () => {
  const source = 'Pay date 2501/2026\nG ross pay 3500.00\nIncome tax 500.00\nNetpay 2750.00'
  assert.deepEqual(readPayLines(source).amounts, { gross: 3500, tax: 500, net: 2750 })
  assert.equal(payslipPayMonth(source), '')
  assert.deepEqual(readPayLines('Netpay YTD 9999.00\nGrosspay to date 10000.00').amounts, {})
})

test('incomplete or failing on-device AI falls back to normal payslip matching', async () => {
  const { availablePayModel } = load('localPayslip')
  const before = global.window
  try {
    for (const availability of [undefined, () => { throw Error() }, async () => { throw Error() }, async () => 'unavailable']) {
      global.window = { LanguageModel: { create() {}, availability } }
      assert.equal(await availablePayModel(), undefined)
    }
    global.window = { LanguageModel: { create() {}, availability: async () => 'available' } }
    assert.equal(await availablePayModel(), global.window.LanguageModel)
  } finally {
    if (before === undefined) delete global.window
    else global.window = before
  }
})

test('profit point is a bonus already included in the printed take-home pay', () => {
  const text = [
    'Your take home pay is £2,900.00 for 25 December 2026',
    'This is what your pay is made up of... This has been paid out for you...',
    'Salary £3,000.00 PAYE Tax -£600.00',
    'BONUS PROFIT POINT £750 .00',
    'Pension Contribution -£250.00',
    'This means your net pay is £2,900.00',
  ].join('\n')
  const { amounts } = readPayLines(text)
  assert.deepEqual(amounts, { basic: 3000, net: 2900, tax: 600, pension: 250, bonus: 750 })
  const summary = load('payslipHistory').summarizePayslips([{ month: payslipPayMonth(text), amounts }])
  assert.equal(summary.totalBonuses, 750)
  assert.equal(summary.bonusesInferred, false)
  assert.equal(summary.latestNet, 2900)
})

test('profit point labels support table headers, line breaks and cumulative exclusions', () => {
  assert.equal(readPayLines('Bonus Profit Points\n£125.50').amounts.bonus, 125.5)
  assert.deepEqual(readPayLines('Bonus Profit Point | Net Pay\n£125.50 | £2200.00').amounts, { bonus:125.5, net:2200 })
  assert.deepEqual(readPayLines('Bonus Profit Point YTD | Net Pay\n£550.00 | £2200.00').amounts, { net:2200 })
  for (const line of ['BONUS PROFIT POINT YTD £500.00', 'Year to date\nBONUS PROFIT POINT £500.00',
    'BONUS PROFIT POINT £50.00 £150.00', 'BONUS PROFIT POINT £50.00\nBonus £75.00']) {
    assert.equal(readPayLines(line).amounts.bonus, undefined)
  }
})

test('only opted-in personal salaries are offered and switching off keeps history', () => {
  const { salaries, trackingEnabled } = load('salaryTracking')
  const { defaultBudgetData } = load('models')
  const data = defaultBudgetData()
  const first = data.categories.find(c => c.type === 'INCOME' && c.owner === 'NIAMH')
  const second = data.categories.find(c => c.type === 'INCOME' && c.owner === 'RUPERT')
  const pay = second.items[0]
  pay.payslips = [{month:'2026-05',amounts:{net:3000}}]
  second.items.push({id:'bank',label:'Interest - Salary Saver',amount:100},{id:'rent',label:'Rental income',amount:100})
  assert.equal(trackingEnabled(data, first.owner),false)
  assert.deepEqual(salaries(data, second.owner).map(s=>s.item),[pay])
  data.salaryTracking = {NIAMH:true,RUPERT:false}
  assert.equal(salaries(data, first.owner).length,1)
  assert.deepEqual(salaries(data, second.owner),[])
  data.salaryTracking.RUPERT = true
  assert.equal(salaries(data, second.owner)[0].item.payslips.length,1)
  first.items[0].label = 'Employer A'
  assert.equal(salaries(data, first.owner).length,0)
  first.items[0].salaryEntry = true
  assert.equal(salaries(data, first.owner).length,1)
})

test('£100k indicator counts bonuses, other taxable income and pension relief down to a penny', () => {
  const { salaryForecast, trackingEnabled } = load('salaryTracking')
  const plan = {taxableYtd:'90000',remainingPays:'1',regularPay:'8000',otherIncome:'100',pensionNet:'80'}
  const data = {categories:[],childcarePlans:{NIAMH:{2026:plan}}}
  assert.equal(trackingEnabled(data,'NIAMH'),true)
  for (const [bonus,gap] of [['1999.99',1],['2000',0],['2000.01',-1]]) {
    plan.bonus = bonus
    assert.equal(salaryForecast(data,'NIAMH',2026).projection.headroom,gap)
  }
  assert.equal(salaryForecast(data,'NIAMH',2027).projection,null)
})

test('incomplete monthly pay and overlapping jobs cannot silently understate the forecast', () => {
  const { salaryForecast } = load('salaryTracking')
  const slip = {month:'2026-08',amounts:{gross:8000}}
  const items = [{id:'1',label:'Salary',payslips:[slip]}]
  const data = {categories:[{owner:'RUPERT',type:'INCOME',items}]}
  const forecast = () => salaryForecast(data,'RUPERT',2026)
  assert.equal(forecast().projection,null)
  slip.taxableYtd = 40000
  assert.equal(forecast().projection.adjusted,9600000)
  items.push({id:'2',label:'Second salary',payslips:[slip]})
  assert.equal(forecast().projection,null)
})

test('monthly payroll estimates are not treated as confirmed YTD and newer pay invalidates review', () => {
  const { salaryForecast } = load('salaryTracking')
  const payslips = [
    {month:'2026-04', payDate:'2026-04-25', amounts:{net:5000,tax:1100,ni:300}},
    {month:'2026-05', payDate:'2026-05-25', amounts:{net:5500,tax:1300,ni:300,bonus:700}},
  ]
  const plan = {}
  const data = {childcarePlans:{NIAMH:{2026:plan}},categories:[{type:'INCOME',owner:'NIAMH',items:[{label:'Salary',payslips}]}]}
  const read = () => salaryForecast(data,'NIAMH',2026)
  assert.equal(read().projection,null)
  assert.match(read().warning,/detailed payslip/)
  Object.assign(plan,{taxableYtd:'13900',checkedThrough:'2026-05',remainingPays:'10',regularPay:'8000',bonus:'5500',otherIncome:'600'})
  assert.equal(read().projection.headroom,0)
  plan.otherIncome = '600.01'
  assert.equal(read().projection.headroom,-1)
  payslips.push({month:'2026-06',amounts:{net:5800}})
  assert.match(read().warning,/newer payslip/i)
  assert.equal(read().projection,null)
})

test('year-end projection includes other income and relief even with no remaining paydays', () => {
  const { buildTaxTrapAnalysis } = load('taxTrapPlan')
  const plan = {taxableYtd:'99500',remainingPays:'0',otherIncome:'1000.01',pensionNet:'400'}
  const result = buildTaxTrapAnalysis(plan,[],2026)
  assert.equal(result.excessPence,1)
  assert.equal(result.trajectory.at(-1).projected,100000.01)
  assert.equal(result.crossingMonth,'2027-03')
  assert.equal(result.monthlySacrificePence,null)
  plan.otherIncome = '1000'
  assert.equal(buildTaxTrapAnalysis(plan,[],2026).crossingMonth,null)
})

test('a printed cumulative figure is preferred to net pay and blank adjustments are flagged', () => {
  const { salaryForecast } = load('salaryTracking')
  const slip = {month:'2026-12',payDate:'2026-12-22',taxableYtd:75000,taxablePay:8000,amounts:{net:4900}}
  const data = {categories:[{type:'INCOME',owner:'RUPERT',items:[{label:'Salary',payslips:[slip]}]}]}
  const result = salaryForecast(data,'RUPERT',2026)
  assert.equal(result.projection.adjusted,9900000)
  assert.ok(result.checks.includes('no other income entered'))
  assert.ok(result.checks.includes('no future bonus entered'))
})
