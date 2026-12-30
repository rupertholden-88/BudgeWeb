const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const modules = {}
function load(name) {
  if (modules[name]) return modules[name]
  const output = ts.transpileModule(fs.readFileSync(`src/lib/${name}.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const mod = { exports: {} }; new Function('exports', 'require', output)(mod.exports, dependency => load(dependency.replace('./','')))
  return modules[name] = mod.exports
}
const { commitments, accountHistory } = load('financialLife')
const { defaultBudgetData, calcTotals } = load('models')
const now = new Date(2028, 0, 30)
test('upcoming bills respect the billing month, short months and the next 60 days', () => {
  const b = defaultBudgetData()
  b.categories = [{ type: 'EXPENSE', items: [
    { label: 'No date', amount: 15 },
    { label: 'Utilities', amount: 55, paymentDay: 31 },
    { label: 'Insurance', amount: 310, paymentDay: 3, paymentMonths: [2, 4] },
    { label: 'Cover', amount: 120, renewalDate: '2028-01-30' },
  ] }]
  const events = commitments(b, now)
  assert.deepEqual(events.map(e => e.date), ['2028-01-30', '2028-01-31', '2028-02-03', '2028-02-29'])
  assert.deepEqual(events.map(e => e.amount), [undefined, 55, 310, 55])
})

test('only active borrowing with an exact end date appears among dated commitments', () => {
  const b = defaultBudgetData()
  b.debts = [
    { currentBalance: 0, mortgage: { dealEnds: '2028-02-03' } },
    { currentBalance: 500, mortgage: { dealEnds: '2028-03-05' } },
    { currentBalance: 450, isZeroPercent: true, zeroPercentExpiryDate: '2028-02' },
    { currentBalance: 450, isZeroPercent: true, zeroPercentExpiryDate: '2028-02-03' },
  ]
  assert.deepEqual(commitments(b, now).map(e => e.date), ['2028-02-03', '2028-03-05'])
})

test('wealth shows missing months as gaps, distinguishes zero and excludes pensions', () => {
  const b = defaultBudgetData()
  b.savingsHistory = [
    { date: '2027-10-10', assets: [{ type: 'CASH', amount: 0 }] },
    { date: '2027-11-10', assets: [{ type: 'PENSION', amount: 450 }] },
    { date: '2028-01-10', assets: [{ type: 'CASH', amount: 10 }] },
    { date: '2028-01-12', assets: [{ type: 'STOCKS_SHARES_ISA', amount: 120 }] },
  ]
  assert.deepEqual(accountHistory(b, 4, now).map(p => p.value), [0, null, null, 130])
})

test('home distinguishes new, surplus and shortfall plans', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  function component(file) {
    const output = ts.transpileModule(fs.readFileSync('src/components/' + file + '.tsx', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
    }).outputText
    const views = {}
    new Function('exports', 'require', output)(views, name => name === '@/lib/itemIcons' ? { ItemIcon: () => null }
      : name === './SalaryIndicator' || name === './BonusElection' ? component(name.slice(2))
      : name === './PayslipReview' || name === './TaxYearIncomeTracker' ? { default: () => null }
      : name.startsWith('@/lib/') ? load(name.slice(6)) : require(name))
    return views
  }
  const views = component("HomeScreen")
  const data = defaultBudgetData()
  const render = () => renderToStaticMarkup(React.createElement(views.default, { budget: { data, totals: calcTotals(data) } }))
  assert.match(render(), /Set up budget/)
  data.categories[0].items[0].amount = 500
  assert.match(render(), /Left in the plan/)
  data.debts = [{ owner: 'JOINT', monthlyPayment: 600, currentBalance: 800 }]
  assert.match(render(), /Planned shortfall/)
  assert.match(render(), /£100/)
  assert.doesNotMatch(render(), /£100k forecast/)
  const year = load('advisor').ukTaxYear()
  data.nameRupert = 'Jamie'
  data.childcarePlans = { RUPERT: { [year]: { taxableYtd: '96800', remainingPays: '0' } } }
  assert.doesNotMatch(render(), /£100k forecast/)
  assert.doesNotMatch(render().replace(/<[^>]+>/g, ""), /£3,200 below £100k/)
  const insights = renderToStaticMarkup(React.createElement(component('AnalysisIncomeTracker').default, {
    budget: { data }, onSettings: () => {},
  }))
  assert.match(insights, /Jamie · £100k forecast/)
  assert.match(insights.replace(/<[^>]+>/g, ""), /£3,200 below £100k/)
  data.salaryTracking = { RUPERT: false }
  assert.doesNotMatch(render(), /£100k forecast/)
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(component('AnalysisIncomeTracker').default, {
    budget: { data }, onSettings: () => {},
  })), /£100k forecast/)
})

test('Home rolls each bill forward after its due date and Insights keeps every payment', () => {
  const b = defaultBudgetData()
  b.categories = [{ type: 'EXPENSE', items: [
    { id: 'a', label: 'Membership', amount: 14, paymentDay: 22 },
    { id: 'b', label: 'Membership', amount: 14, paymentDay: 22, paymentMonths: [1] },
  ] }]
  const dec = new Date(2026, 11, 22)
  assert.deepEqual(commitments(b, dec, 'next').map(e => e.date), ['2026-12-22', '2027-01-22'])
  assert.deepEqual(commitments(b, dec).map(e => e.date), ['2026-12-22', '2027-01-22', '2027-01-22'])
  b.categories[0].items.pop()
  assert.deepEqual(commitments(b, dec, 'next').map(e => e.date), ['2026-12-22'])
  assert.deepEqual(commitments(b, new Date(2026, 11, 23), 'next').map(e => e.date), ['2027-01-22'])
})
