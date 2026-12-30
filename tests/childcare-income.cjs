const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

const model = {}
new Function('exports', ts.transpileModule(fs.readFileSync('src/lib/childcareIncome.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText)(model)

test('uses the individual £100k boundary after grossing up qualifying cash contributions', () => {
  const plan = { taxableYtd: '76500', regularPay: '8000', remainingPays: '3', extraPay: '1500',
    otherIncome: '500', pensionNet: '1600', giftAidNet: '400' }
  assert.equal(model.projectIncome(plan).headroom, 0)
  assert.equal(model.projectIncome({ ...plan, otherIncome: '500.01' }).headroom, -1)
  assert.equal(model.projectIncome({ ...plan, otherIncome: '499.99' }).headroom, 1)
  assert.equal(model.projectIncome({ ...plan, grossRelief: '400' }).headroom, 40000)
  assert.equal(model.projectIncome({ ...plan, remainingPays: '' }), null)
})

test('reads explicit cumulative taxable pay and rejects ambiguous or period-only figures', () => {
  assert.deepEqual(model.payslipTaxFields('Net pay £2,450.62\nTaxable pay to date £77,201.50\nPay date 26/11/2026'),
    { amount: '77201.50', date: '2026-11-26' })
  assert.equal(model.payslipTaxFields('Taxable pay £7,201.50').amount, '')
  assert.equal(model.payslipTaxFields('Taxable pay YTD £100.00 £200.00').amount, '')
  assert.equal(model.payslipTaxFields('Taxable pay YTD £100.00\nYTD taxable gross £200.00').amount, '')
  assert.equal(model.payslipTaxFields('Pay date 31/11/2026').date, '')
})

test('childcare, Child Benefit and Personal Allowance use distinct thresholds', () => {
  const effects = model.incomeThresholdEffects
  assert.equal(effects(6_019_999).childBenefitChargePercent, 0)
  assert.equal(effects(6_020_000).childBenefitChargePercent, 1)
  assert.equal(effects(8_000_000).childBenefitChargePercent, 100)
  assert.equal(effects(10_000_000).childcareOverLimit, false)
  assert.equal(effects(10_000_001).childcareOverLimit, true)
  assert.equal(effects(10_100_000).allowanceReduction, 50_000)
  assert.equal(effects(10_000_000).allowanceRemaining, 1_257_000)
  assert.equal(effects(11_000_000).allowanceRemaining, 757_000)
  assert.equal(effects(12_514_000).allowanceRemaining, 0)
  assert.equal(effects(15_000_000).allowanceRemaining, 0)
  assert.equal(effects(12_514_000).allowanceReduction, 1_257_000)
})

test('identifies when an expected bonus crosses the childcare threshold', () => {
  const salary = { taxableYtd: '72000', regularPay: '8000', remainingPays: '3' }
  const atLimit = model.projectIncome({ ...salary, bonus: '4000' })
  assert.equal(atLimit.headroomBeforeBonus, 400000)
  assert.equal(atLimit.headroom, 0)
  assert.equal(atLimit.bonusTakesOver, false)
  const over = model.projectIncome({ ...salary, bonus: '4000.01' })
  assert.equal(over.headroom, -1)
  assert.equal(over.bonusTakesOver, true)
  assert.equal(model.projectIncome({ ...salary, otherIncome: '5000', bonus: '1' }).bonusTakesOver, false)
})

test('finds only last year’s bonuses for months after the latest confirmed payday', () => {
  const slip = (month, bonus) => ({ month, amounts: { bonus } })
  assert.deepEqual(model.previousBonuses(2026, '2026-11-26', [
    slip('2025-11', 100), slip('2025-12', 1000.01), slip('2026-01', 500),
    slip('2026-04', 400), slip('2026-12', 700), slip('2024-12', 250),
  ]), [{ month: '2025-12', pence: 100001 }, { month: '2026-01', pence: 50000 }])
})

test('subtracts new qualifying nursery sacrifice once from forecast pay only', () => {
  const plan = { taxableYtd: '72000', remainingPays: '3', regularPay: '8000', bonus: '5000' }
  assert.equal(model.projectIncome(plan).bonusTakesOver, true)
  const withNewSacrifice = model.projectIncome({ ...plan, nurserySacrifice: '1500' })
  assert.equal(withNewSacrifice.adjusted, 9_950_000)
  assert.equal(withNewSacrifice.headroomBeforeBonus, 550000)
  assert.equal(withNewSacrifice.bonusTakesOver, false)
  assert.equal(model.projectIncome({ ...plan, nurserySacrifice: '29000.01' }), null)
  assert.equal(model.projectIncome({ ...plan, regularPay: '7500' }).adjusted, withNewSacrifice.adjusted)
})

test('payslip month comes from printed pay dates or explicit periods', () => {
  assert.equal(model.payslipPayMonth('Payment date: 26 November 2026'), '2026-11')
  assert.equal(model.payslipPayMonth('Pay date: 2025-12-24'), '2025-12')
  assert.equal(model.payslipPayMonth('Tax year 2025/26\nPay period: Jan 2026'), '2026-01')
  assert.equal(model.payslipPayMonth('Pay date 24/12/2026\nPay period: November 2026'), '2026-12')
  assert.equal(model.payslipPayMonth('Pay date 24/12/2026\nPay date 26/11/2026'), '')
  assert.equal(model.payslipPayMonth('Income year 2026\nInvoice date 24/12/2026'), '')
  assert.equal(model.payslipPayMonth('Payslip Date 25 December 2026 Tax Code 1257L'), '2026-12')
  assert.equal(model.payslipTaxFields('Payslip Date 25 March 2027').date, '2027-03-25')
  assert.equal(model.payslipTaxFields('AA1 1AA Taxable Pay YTD £40,900.00').amount, '40900.00')
})

test('bonus election uses the annual forecast once, caps eligible pay and preserves pennies', () => {
  const split = patch => {
    const plan = { taxableYtd:'96000', remainingPays:'0', bonus:'10000', ...patch }
    return model.bonusSplit(plan,model.projectIncome(plan))
  }
  assert.deepEqual(split({}), {bonus:1000000,target:10000000,pension:600000,cash:400000,after:10000000,shortfall:0})
  assert.equal(split({bonus:'4000'}).pension,0)
  assert.equal(split({bonus:'4000.01'}).pension,1)
  assert.equal(split({bonus:'3500'}).cash,350000)
  assert.equal(split({bonusBuffer:'500'}).pension,650000)
  assert.equal(split({otherIncome:'400',bonusBuffer:'500'}).cash,310000)
  assert.equal(split({eligibleBonus:'5000'}).shortfall,100000)
  assert.equal(split({eligibleBonus:'0'}).pension,0)
  assert.equal(split({taxableYtd:'101000'}).shortfall,100000)
  assert.equal(split({pensionNet:'0.01'}).cash,400001)
  assert.ok(split({eligibleBonus:'11000'}).error)
  assert.ok(split({bonusBuffer:'-1'}).error)
  assert.equal(split({taxableYtd:''}),null)
  assert.equal(split({bonus:'0',taxableYtd:'106000'}),null)
  assert.equal(model.bonusSplit({bonus:'1000'},null),null)
})

test('HR dates are employer supplied, including before tax year and around roll-over', () => {
  const timing = d => model.electionTiming(d,2026,'2027-02-01')
  assert.equal(timing(undefined),'unknown')
  assert.equal(timing('2027-02-01'),'today')
  assert.equal(timing('2027-01-31'),'past')
  assert.equal(timing('2027-03-01'),'upcoming')
  assert.equal(timing('2027-02-30'),'invalid')
  assert.equal(timing('2027-04-06'),'invalid')
  assert.equal(model.electionTiming('2026-03-18',2026,'2026-03-10'),'upcoming')
  assert.equal(model.electionTiming('',2026,'2027-04-06'),'closed')
})
