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
const { moneyFlow, yearAhead } = load('infographics')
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

const { safetyNet, horizon } = load('runway')
function fixture(cash = 24000) {
  const data = budget()
  data.categories = [
    { key:'bills', owner:'JOINT', type:'EXPENSE', items:[
      {id:'rent', label:'Rent', amount:2000, priority:'NONE'},
      {id:'travel', label:'Travel', amount:1500, priority:'DISCRETIONARY'},
    ] },
    { key:'pay', owner:'NIAMH', type:'INCOME', items:[{amount:1500}] },
    { key:'pay2', owner:'RUPERT', type:'INCOME', items:[{amount:3000}] },
    { key:'save', owner:'JOINT', type:'SAVINGS', items:[{amount:900}] },
  ]
  data.oneOffs = []
  data.debts = [{owner:'JOINT',monthlyPayment:500}]
  data.savingsHistory = [{date:'2026-12-01',owner:'JOINT',assets:[{id:'a',label:'Cash',type:'CASH',amount:cash}]}]
  return data
}

test('projects usual, essential and single-income cover with debt and without savings contributions', () => {
  const plan = safetyNet(fixture(),now)
  assert.equal(plan.normal.months,6)
  assert.equal(plan.essentials.months,9.6)
  assert.deepEqual(plan.essentials.shortfall,{offset:9,opening:1500,needed:2500})
  assert.equal(plan.scenarios[0].income,1500)
  assert.equal(plan.scenarios[0].shortfall.needed,1000)
  assert.equal(plan.scenarios[1].shortfall,null)
  assert.equal(plan.scenarios[0].months,24)
  assert.equal(plan.scenarios[1].months,horizon)
  assert.deepEqual(plan.targets.map(t=>t.gap),[0,0,6000])
})
test('bill editor and safety net resolve the same defaults and saved choices', () => {
  const { isEssentialBill } = load('models')
  const data = fixture()
  const bill = data.categories[0].items[0]
  for (const [priority, runwayEssential, expected] of [
    ['NECESSITY',undefined,true], ['NONE',undefined,true], ['DISCRETIONARY',undefined,false],
    ['NECESSITY',false,false], ['DISCRETIONARY',true,true],
  ]) {
    Object.assign(bill,{priority,runwayEssential})
    assert.equal(isEssentialBill(bill),expected)
    assert.equal(safetyNet(data,now).bills[0].essential,expected)
    assert.equal(safetyNet(data,now).normal.average,4000)
  }
})
test('selection overrides persist without changing the main budget, including unclassified costs', () => {
  const b = fixture()
  const items = b.categories[0].items
  items[0].runwayEssential = false
  items[1].runwayEssential = true
  const restored = JSON.parse(JSON.stringify(b))
  assert.equal(safetyNet(restored,now).essentials.average,2000)
  assert.equal(safetyNet(restored,now).normal.average,4000)
  assert.equal(calcTotals(restored,{now}).totalExp,4000)
})
test('a February bill affects the third month, repeats next year and an unpaid one-off only counts once', () => {
  const data = fixture(6000)
  data.categories[0].items[0].paymentMonths = [2]
  data.oneOffs = [{month:'2027-01',owner:'JOINT',amount:500},{month:'2026-12',owner:'JOINT',amount:500,done:true}]
  const plan = safetyNet(data,now)
  assert.equal(plan.targets[0].required,4000)
  assert.equal(plan.targets[2].required,8500)
  assert.equal(plan.essentials.months,7)
  assert.deepEqual(plan.essentials.shortfall,{offset:7,opening:0,needed:500})
  data.savingsHistory[0].assets[0].amount=10750
  assert.equal(safetyNet(data,now).essentials.months,14.5)
})
test('scheduled income cannot cover earlier shortfalls', () => {
  const data = fixture(1000)
  data.categories[2].items[0].paymentMonths = [1]
  assert.equal(safetyNet(data,now).scenarios[1].months,0.4)
})
test('only linked excluded money offsets outstanding costs and is used once in date order', () => {
  const data = fixture(1000)
  data.savingsHistory[0].assets[0].excludeFromRunway=true
  const cost = {amount:700,fromSavings:true,owner:'JOINT',savingsFrom:{owner:'JOINT',label:'Cash'}}
  data.oneOffs = [{...cost,month:'2027-03'},{...cost,month:'2026-12'}]
  const plan = safetyNet(data,now)
  assert.equal(plan.cash,0)
  assert.equal(plan.extras,400)
  assert.equal(plan.targets[0].required,7500)
  assert.equal(plan.targets[1].required,15400)
})
test('cash reserves distinguish missing balances from zero and exclude restricted assets', () => {
  const data = fixture()
  data.savingsHistory[0].assets = ['CASH','CASH_ISA','SAVINGS_ACCOUNT','PENSION','JUNIOR_ISA','CRYPTO','STOCKS_SHARES_ISA','LIFETIME_ISA'].map(type => ({type, amount: 50}))
  assert.equal(safetyNet(data,now).cash,150)
  assert.equal(safetyNet(data,new Date(2027,0,1)).cash,null)
  data.savingsHistory[0].assets = [{type:'CASH',amount:0}]
  assert.equal(safetyNet(data,now).essentials.months,0)
  data.savingsHistory[0].assets = [{type:'CASH',amount:40},{type:'CASH',amount:-20,excludeFromRunway:true}]
  assert.equal(safetyNet(data,now).cash,20)
  data.categories = []
  data.debts = []
  assert.equal(safetyNet(data,now).essentials.months,null)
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
  const net = {}
  const ui = ts.transpileModule(fs.readFileSync('src/components/SafetyNet.tsx','utf8'), {compilerOptions:{
    module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2020, jsx:ts.JsxEmit.ReactJSX,
  }}).outputText
  new Function('exports','require',ui)(net, name=>name.startsWith('@/lib/') ? load(name.slice(6)) : require(name))
  const comparison = render(net.default, { budget:{}, plan:safetyNet(fixture(),now) })
  assert.match(comparison, /9.6 months/)
  assert.match(comparison, /September 2027/)
  assert.match(comparison, /first month you couldn’t cover/)
  assert.match(comparison, /at least 10 years/)
  assert.match(comparison, /6.0 mo/)
  assert.match(comparison, /£6,000 to go/)
  assert.equal((comparison.match(/type="checkbox"/g) || []).length, 3)
})
