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
  new Function('exports', 'require', compiled.outputText)(exports, path => {
    if (path.startsWith('./')) return load(path.slice(2))
    return require(path)
  })
  return modules[name] = exports
}

const { salaryForecast } = load('salaryTracking')
const { projectIncome } = load('childcareIncome')
const { defaultBudgetData } = load('models')

function salaryData(slips, plan, extraItems = []) {
  const data = defaultBudgetData()
  data.salaryTracking = { NIAMH: true }
  const item = data.categories.find(category => category.owner === 'NIAMH' && category.type === 'INCOME').items[0]
  item.salaryEntry = true
  item.payslips = slips
  if (extraItems.length) data.categories.find(category => category.owner === 'NIAMH' && category.type === 'INCOME').items.push(...extraItems)
  if (plan) data.childcarePlans = { NIAMH: { 2026: plan, 2027: plan } }
  return data
}

const december = {
  month: '2026-12', payDate: '2026-12-25', taxableYtd: 40900, taxablePay: 4650,
  amounts: { net: 3599.65, gross: 4550, tax: 700.10, ni: 250.25, pension: 250 },
}
const january = {
  month: '2027-01', payDate: '2027-01-25', taxableYtd: 45550, taxablePay: 4650,
  amounts: { net: 3599.65, gross: 4550, tax: 700.10, ni: 250.25, pension: 250 },
}
const november = {
  month: '2026-11', payDate: '2026-11-25', taxableYtd: 36250, taxablePay: 4650,
  amounts: { net: 3599.65, gross: 4550, tax: 700.10, ni: 250.25, pension: 250 },
}
const march = {
  month: '2027-03', payDate: '2027-03-25', taxableYtd: 54800, taxablePay: 4650,
  amounts: { net: 3599.65, gross: 4550, tax: 700.10, ni: 250.25, pension: 250 },
}
const aprilOld = {
  month: '2027-04', payDate: '2027-04-05', taxableYtd: 59450, taxablePay: 4650,
  amounts: { net: 3599.65, gross: 4550, tax: 700.10, ni: 250.25, pension: 250 },
}
const aprilNew = {
  month: '2027-04', payDate: '2027-04-25', taxableYtd: 4650, taxablePay: 4650,
  amounts: { net: 3599.65, gross: 4550, tax: 700.10, ni: 250.25, pension: 250 },
}

const otherInputs = {
  bonus: '800', otherIncome: '250', pensionNet: '80', giftAidNet: '40', nurserySacrifice: '120', grossRelief: '60', extraPay: '90',
}

test('legacy saved plan follows a newly imported printed taxable YTD without a tap', () => {
  const data = salaryData([december], {
    taxableYtd: '36000', remainingPays: '4', regularPay: '4500', payDate: '2026-11-25', ...otherInputs,
  })
  const result = salaryForecast(data, 'NIAMH', 2026)
  assert.equal(result.warning, null)
  assert.equal(result.effectivePlan.taxableYtd, '40900.00')
  assert.equal(result.effectivePlan.payDate, '2026-12-25')
  assert.equal(result.effectivePlan.remainingPays, '3')
  assert.equal(result.effectivePlan.regularPay, '4650.00')
  assert.equal(result.projection != null, true)
  for (const [key, value] of Object.entries(otherInputs)) assert.equal(result.effectivePlan[key], value)
})

test('re-importing the same month refreshes followed payslip figures', () => {
  const data = salaryData([{ ...december, taxableYtd: 41200 }], {
    taxableYtd: '40900.00', remainingPays: '3', regularPay: '4650.00', payDate: '2026-12-25',
    checkedThrough: '2026-12', ytdSource: 'payslip', ...otherInputs,
  })
  const result = salaryForecast(data, 'NIAMH', 2026)
  assert.equal(result.warning, null)
  assert.equal(result.effectivePlan.taxableYtd, '41200.00')
  assert.equal(result.effectivePlan.bonus, '800')
})

test('a payslip sync in one month follows the next imported month', () => {
  const data = salaryData([december, january], {
    taxableYtd: '40900.00', remainingPays: '3', regularPay: '4650.00', payDate: '2026-12-25',
    checkedThrough: '2026-12', ytdSource: 'payslip', ...otherInputs,
  })
  const result = salaryForecast(data, 'NIAMH', 2026)
  assert.equal(result.warning, null)
  assert.equal(result.effectivePlan.taxableYtd, '45550.00')
  assert.equal(result.effectivePlan.payDate, '2027-01-25')
  assert.equal(result.effectivePlan.remainingPays, '2')
  assert.equal(result.latest, '2027-01')
  assert.equal(result.effectivePlan.otherIncome, '250')
})

test('a deliberately typed multi-job total stays in force for the same or a newer month', () => {
  const sameMonth = salaryData([december], {
    taxableYtd: '52000', remainingPays: '3', regularPay: '5000', checkedThrough: '2026-12', ytdSource: 'typed', ...otherInputs,
  })
  const same = salaryForecast(sameMonth, 'NIAMH', 2026)
  assert.equal(same.warning, null)
  assert.equal(same.effectivePlan.taxableYtd, '52000')
  assert.equal(same.effectivePlan.bonus, '800')

  const newerTyped = salaryData([december], {
    taxableYtd: '53000', remainingPays: '2', regularPay: '5000', checkedThrough: '2027-01', ytdSource: 'typed', ...otherInputs,
  })
  const newer = salaryForecast(newerTyped, 'NIAMH', 2026)
  assert.equal(newer.warning, null)
  assert.equal(newer.effectivePlan.taxableYtd, '53000')
})

test('an older payslip imported later does not lower the followed figure', () => {
  const data = salaryData([november, december], {
    taxableYtd: '40900.00', remainingPays: '3', regularPay: '4650.00', payDate: '2026-12-25',
    checkedThrough: '2026-12', ytdSource: 'payslip', ...otherInputs,
  })
  const result = salaryForecast(data, 'NIAMH', 2026)
  assert.equal(result.warning, null)
  assert.equal(result.effectivePlan.taxableYtd, '40900.00')
  assert.equal(result.latest, '2026-12')
})

test('two salary entries still require a checked total across jobs', () => {
  const data = salaryData([december], {
    taxableYtd: '36000', remainingPays: '4', regularPay: '4500', ...otherInputs,
  }, [{ id: 'second', label: 'Second salary', amount: 0, priority: 'NONE', salaryEntry: true, payslips: [january] }])
  const result = salaryForecast(data, 'NIAMH', 2026)
  assert.equal(result.derived, null)
  assert.match(result.warning, /all jobs/)
  assert.equal(result.projection, null)
  assert.equal(result.effectivePlan.taxableYtd, '36000')
  assert.equal(result.effectivePlan.bonus, '800')
})

test('tax-year change keeps previous-year figures and starts the new year from the April payslip', () => {
  const data = defaultBudgetData()
  data.salaryTracking = { NIAMH: true }
  const item = data.categories.find(category => category.owner === 'NIAMH' && category.type === 'INCOME').items[0]
  item.salaryEntry = true
  item.payslips = [march, aprilNew]
  data.childcarePlans = {
    NIAMH: {
      2026: { taxableYtd: '50000', remainingPays: '1', regularPay: '4500', ytdSource: 'payslip', checkedThrough: '2027-03', ...otherInputs },
      2027: { taxableYtd: '1000', remainingPays: '11', regularPay: '4000', ...otherInputs },
    },
  }
  const previous = salaryForecast(data, 'NIAMH', 2026)
  assert.equal(previous.warning, null)
  assert.equal(previous.effectivePlan.taxableYtd, '54800.00')
  assert.equal(previous.effectivePlan.bonus, '800')

  const next = salaryForecast(data, 'NIAMH', 2027)
  assert.equal(next.warning, null)
  assert.equal(next.effectivePlan.taxableYtd, '4650.00')
  assert.equal(next.effectivePlan.payDate, '2027-04-25')
  assert.equal(next.effectivePlan.otherIncome, '250')

  item.payslips = [aprilOld]
  const boundary = salaryForecast(data, 'NIAMH', 2026)
  assert.equal(boundary.effectivePlan.taxableYtd, '59450.00')
  assert.equal(salaryForecast(data, 'NIAMH', 2027).derived, null)
})

test('ambiguous checked totals without a recorded origin still prompt', () => {
  const data = salaryData([january], {
    taxableYtd: '40900', remainingPays: '3', regularPay: '4650', checkedThrough: '2026-12', ...otherInputs,
  })
  const result = salaryForecast(data, 'NIAMH', 2026)
  assert.match(result.warning, /newer payslip/i)
  assert.equal(result.projection, null)
  assert.equal(result.effectivePlan.taxableYtd, '40900')
  assert.equal(result.effectivePlan.giftAidNet, '40')
})

test('typed regular pay and remaining paydays stick while following the payslip', () => {
  const regular = salaryForecast(salaryData([december], {
    taxableYtd: '40900.00', remainingPays: '3', regularPay: '5000', payDate: '2026-12-25',
    checkedThrough: '2026-12', ytdSource: 'payslip', regularPayEditedAgainst: '2026-12', ...otherInputs,
  }), 'NIAMH', 2026)
  assert.equal(regular.warning, null)
  assert.equal(regular.effectivePlan.regularPay, '5000')
  assert.equal(regular.effectivePlan.taxableYtd, '40900.00')
  assert.equal(regular.projection.adjusted, projectIncome(regular.effectivePlan).adjusted)
  assert.notEqual(regular.projection.adjusted, projectIncome({ ...regular.effectivePlan, regularPay: '4650.00' }).adjusted)
  assert.equal(regular.checks.includes('estimated regular pay'), false)

  const remaining = salaryForecast(salaryData([december], {
    taxableYtd: '40900.00', remainingPays: '1', regularPay: '4650.00', payDate: '2026-12-25',
    checkedThrough: '2026-12', ytdSource: 'payslip', remainingPaysEditedAgainst: '2026-12', ...otherInputs,
  }), 'NIAMH', 2026)
  assert.equal(remaining.effectivePlan.remainingPays, '1')
  assert.ok(remaining.checks.includes('remaining paydays'))
  assert.ok(remaining.checks.includes('estimated regular pay'))
})

test('same-month re-import refreshes pay to date and keeps deliberate edits', () => {
  const data = salaryData([{ ...december, taxableYtd: 41200 }], {
    taxableYtd: '40900.00', remainingPays: '1', regularPay: '5000', payDate: '2026-12-25',
    checkedThrough: '2026-12', ytdSource: 'payslip',
    regularPayEditedAgainst: '2026-12', remainingPaysEditedAgainst: '2026-12', ...otherInputs,
  })
  const result = salaryForecast(data, 'NIAMH', 2026)
  assert.equal(result.warning, null)
  assert.equal(result.effectivePlan.taxableYtd, '41200.00')
  assert.equal(result.effectivePlan.regularPay, '5000')
  assert.equal(result.effectivePlan.remainingPays, '1')
})

test('a newer month replaces deliberate regular pay and remaining payday edits', () => {
  const data = salaryData([december, january], {
    taxableYtd: '40900.00', remainingPays: '1', regularPay: '5000', payDate: '2026-12-25',
    checkedThrough: '2026-12', ytdSource: 'payslip',
    regularPayEditedAgainst: '2026-12', remainingPaysEditedAgainst: '2026-12', ...otherInputs,
  })
  const result = salaryForecast(data, 'NIAMH', 2026)
  assert.equal(result.warning, null)
  assert.equal(result.effectivePlan.taxableYtd, '45550.00')
  assert.equal(result.effectivePlan.regularPay, '4650.00')
  assert.equal(result.effectivePlan.remainingPays, '2')
})

test('syncing from payslips discards deliberate edits', () => {
  const data = salaryData([december], {
    taxableYtd: '40900.00', remainingPays: '3', regularPay: '4650.00', payDate: '2026-12-25',
    checkedThrough: '2026-12', ytdSource: 'payslip',
    regularPayEditedAgainst: '', remainingPaysEditedAgainst: '', ...otherInputs,
  })
  const result = salaryForecast(data, 'NIAMH', 2026)
  assert.equal(result.effectivePlan.regularPay, '4650.00')
  assert.equal(result.effectivePlan.remainingPays, '3')
  assert.equal(result.checks.includes('remaining paydays'), false)
})

test('cleared or partial regular pay stays visible while following', () => {
  const cleared = salaryForecast(salaryData([december], {
    taxableYtd: '40900.00', remainingPays: '3', regularPay: '', payDate: '2026-12-25',
    checkedThrough: '2026-12', ytdSource: 'payslip', regularPayEditedAgainst: '2026-12', ...otherInputs,
  }), 'NIAMH', 2026)
  assert.equal(cleared.effectivePlan.regularPay, '')
  assert.equal(cleared.projection, null)

  const partial = salaryForecast(salaryData([december], {
    taxableYtd: '40900.00', remainingPays: '3', regularPay: '12.', payDate: '2026-12-25',
    checkedThrough: '2026-12', ytdSource: 'payslip', regularPayEditedAgainst: '2026-12', ...otherInputs,
  }), 'NIAMH', 2026)
  assert.equal(partial.effectivePlan.regularPay, '12.')
  assert.equal(partial.projection, null)
})

test('an old synced total that matches the checked payslip follows the next import', () => {
  const data = salaryData([december, january], {
    taxableYtd: '40900.00', remainingPays: '3', regularPay: '4650.00', payDate: '2026-12-25',
    checkedThrough: '2026-12', ...otherInputs,
  })
  const result = salaryForecast(data, 'NIAMH', 2026)
  assert.equal(result.warning, null)
  assert.equal(result.effectivePlan.taxableYtd, '45550.00')
  assert.equal(result.effectivePlan.remainingPays, '2')
})

test('an old checked total that does not match the payslip still prompts', () => {
  const data = salaryData([december, january], {
    taxableYtd: '36000', remainingPays: '3', regularPay: '4500', payDate: '2026-12-25',
    checkedThrough: '2026-12', ...otherInputs,
  })
  const result = salaryForecast(data, 'NIAMH', 2026)
  assert.match(result.warning, /newer payslip/i)
  assert.equal(result.projection, null)
  assert.equal(result.effectivePlan.taxableYtd, '36000')
})
