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
const { defaultBudgetData, calcTotals } = load('models')
const { moneyFlow, cashReserve, runwayCosts, yearAhead } = load('infographics')
const now = new Date(2026, 11, 12)
const sum = rows => rows.reduce((a, b) => a + b.amount, 0)
function budget() {
  return {
    ...defaultBudgetData(), nameNiamh: 'Alex', nameJoint: 'Home',
    categories: [
      { owner: 'NIAMH', type: 'INCOME', label: 'Work', items: [{ label: 'Pay', amount: 1500 }] },
      { owner: 'JOINT', type: 'EXPENSE', label: 'Bills', items: [
        { id: 'rent', label: 'Rent', amount: 500, priority: 'NONE' },
        { id: 'gym', label: 'Gym', amount: 50, priority: 'DISCRETIONARY' },
        { id: 'cover', label: 'Insurance', amount: 350, paymentMonths: [2], paymentDay: 31, renewalDate: '2027-01-21' },
      ] },
      { owner: 'RUPERT', type: 'SAVINGS', label: 'Saving', items: [{ amount: 100 }] },
    ],
    debts: [{ owner: 'JOINT', label: 'Loan', currentBalance: 200, monthlyPayment: 100, interestRate: 0 }],
    oneOffs: [
      { owner: 'JOINT', label: 'Gift', amount: 60, month: '2026-12' },
      { owner: 'NIAMH', label: 'Tyres', amount: 300, month: '2026-12', fromSavings: true },
    ],
  }
}

test('flows reconcile with the budget and exclude costs funded from savings', () => {
  const b = budget()
  const flow = moneyFlow(b, now)
  assert.equal(flow.sources[0].label, 'Alex')
  assert.equal(sum(flow.sources), sum(flow.uses))
  assert.deepEqual(flow.uses.map(u => u.amount), [550, 60, 100, 100, calcTotals(b, {now}).net])
  assert.equal(flow.bills[0].group, 'Bills · Home')
})

test('shortfalls balance both sides without increasing income', () => {
  const b = budget()
  b.categories[0].items[0].amount = 0
  const flow = moneyFlow(b, now)
  assert.equal(flow.income, 0)
  assert.equal(flow.sources[0].label, 'Shortfall')
  assert.equal(sum(flow.sources), sum(flow.uses))
  assert.equal(moneyFlow(defaultBudgetData(), now).uses.length, 0)
})

test('runway includes debts and unknown priorities, supports temporary choices and skips one-offs', () => {
  const flow = moneyFlow(budget(), now)
  assert.equal(flow.outgoings, 650)
  assert.equal(runwayCosts(flow, {}), 600)
  assert.equal(runwayCosts(flow, { gym: true }), 650)
  assert.equal(runwayCosts(flow, { rent: false }), 100)
  assert.equal(runwayCosts(flow, {}), 600)
})

test('cash reserves distinguish missing balances from zero and exclude restricted assets', () => {
  const data = budget()
  data.savingsHistory = [{ date: '2026-12-01', assets: ['CASH','CASH_ISA','SAVINGS_ACCOUNT','PENSION','JUNIOR_ISA','CRYPTO','STOCKS_SHARES_ISA','LIFETIME_ISA'].map(type => ({type, amount: 50})) }]
  assert.equal(cashReserve(data, '2026-12'), 150)
  assert.equal(cashReserve(data, '2027-01'), null)
  data.savingsHistory[0].assets = [{type: 'CASH', amount: 0}]
  assert.equal(cashReserve(data, '2026-12'), 0)
})

test('the calendar rolls across years, handles short months and separates estimates from recorded dates', () => {
  const months = yearAhead(budget(), now)
  assert.equal(months.length, 12)
  assert.equal(months[11].key, '2027-11')
  assert.equal(months[0].events.length, 2)
  assert.equal(months[1].events[0].date, '2027-01-21')
  assert.match(months[2].events[0].title, /estimated payoff/)
  assert.equal(months[2].events[1].date, '2027-02-28')
  assert.equal(months[4].events[0].date, '2027-04-05')
})

test('month-only offers, mortgage terms and energy dates stay distinct and past events are omitted', () => {
  const b = budget()
  b.debts = [
    { owner: 'JOINT', label: 'Mortgage', currentBalance: 1000, type: 'MORTGAGE', mortgage: { dealEnds: '2026-12-12', maturityDate: '2027-10-23' } },
    { owner: 'JOINT', label: 'Card', currentBalance: 100, isZeroPercent: true, zeroPercentExpiryDate: '2027-01' },
  ]
  b.categories[1].items[0].renewalDate = '2026-12-11'
  b.properties = [{ label: 'Flat', owner: 'JOINT', energy: { gas: { fixed: true, fixedUntil: '2027-03-05' } } }]
  const events = yearAhead(b, now).flatMap(m => m.events)
  assert.ok(events.every(e => e.date >= '2026-12-12' || e.date === '2026-12'))
  assert.match(events.find(e => e.date === '2026-12-12').title, /deal ends/)
  assert.match(events.find(e => e.date === '2027-01').title, /0% ends/)
  assert.match(events.find(e => e.date === '2027-03-05').title, /Gas/)
  assert.match(events.find(e => e.date === '2027-10-23').title, /mortgage due/)
})

test('interactive graphics render labelled controls and keep small flow targets tappable', () => {
  const React = require('react')
  const { renderToStaticMarkup } = require('react-dom/server')
  const source = fs.readFileSync('src/components/FinancialInfographics.tsx', 'utf8')
  const output = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText
  const views = {}
  new Function('exports', 'require', output)(views, name => name === '@/lib/models' ? load('models')
    : name === '@/lib/infographics' ? load('infographics') : require(name))
  const render = (component, props) => renderToStaticMarkup(React.createElement(component, props))
  const b = budget()
  b.categories[0].items[0].amount = 100000
  b.categories.push({ owner: 'RUPERT', type: 'INCOME', label: 'Extra', items: [{ amount: 1 }] })
  const flow = moneyFlow(b, now)
  const chart = render(views.MoneyFlow, { flow })
  const heights = [...chart.matchAll(/<button style="height:([\d.]+)px"/g)]
  assert.equal(heights.length, 7)
  assert.ok(heights.every(h => Number(h[1]) >= 44))
  assert.equal((chart.match(/aria-pressed=/g) || []).length, 7)
  assert.doesNotMatch(chart, /NaN|Infinity/)
  const calendar = render(views.YearAhead, { months: yearAhead(b, now) })
  assert.equal((calendar.match(/aria-label=/g) || []).length, 12)
  assert.match(calendar, /December 2026, 2 events/)
  const comparison = render(views.RunwayComparison, { flow, cash: 3900 })
  assert.match(comparison, /6.0 months/)
  assert.match(comparison, /6.5 months/)
  assert.equal((comparison.match(/type="checkbox"/g) || []).length, 2)
})
