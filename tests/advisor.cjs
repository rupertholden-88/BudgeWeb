const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

const source = fs.readFileSync('src/lib/advisor.ts', 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } })
const advisor = {}
new Function('exports', compiled.outputText)(advisor)

test('ISA comparison accounts for remaining allowances and can favour either account', () => {
  assert.deepEqual(advisor.compareSavings(10000, 4.5, 3.8, 40, 0, 10000), { savings: 270, isa: 380, difference: 110 })
  assert.equal(advisor.compareSavings(10000, 4.5, 3.8, 40, 100, 10000).savings, 310)
  assert.equal(advisor.compareSavings(10000, 4.5, 3.8, 40, 500, 10000).difference, -70)
  assert.equal(advisor.compareSavings(10000, 4.5, 3.8, 40, 500, 9999), null)
  assert.equal(advisor.compareSavings(10000, 4.5, 3.8, NaN, 500, 10000), null)
})

test('overpayment rounds up to the penny needed for the target and handles gaps', () => {
  assert.equal(advisor.overpaymentToTarget(160000, 200000, 75), 10000)
  assert.equal(advisor.overpaymentToTarget(160000, 200000.01, 75), 10000)
  assert.equal(advisor.overpaymentToTarget(150000, 200000, 75), 0)
  assert.equal(advisor.overpaymentToTarget(150000, 0, 75), null)
  assert.equal(advisor.overpaymentToTarget(150000, 200000, NaN), null)
})

test('ISA years use the UK date at the April boundary', () => {
  assert.equal(advisor.ukTaxYear(new Date('2026-04-05T22:59:59Z')), 2025)
  assert.equal(advisor.ukTaxYear(new Date('2026-04-05T23:00:00Z')), 2026)
  assert.equal(advisor.isaLimit(2026), 20000)
  assert.equal(advisor.isaLimit(2070), null)
})

test('ISA balances are per person and year, allow explicit zero and reconcile to provider totals', () => {
  const entry = { owner: 'NIAMH', taxYear: 2026, kind: 'total', pence: 0 }
  assert.equal(advisor.isaUsed([], 'NIAMH', 2026), null)
  assert.equal(advisor.isaUsed([entry], 'NIAMH', 2026), 0)
  const records = [entry, { ...entry, kind: 'payment', pence: 32191 }, { ...entry, owner:'RUPERT', pence:100000 }, { ...entry, taxYear:2025, pence:400000 }]
  assert.equal(advisor.isaUsed(records, 'NIAMH', 2026), 321.91)
  assert.equal(advisor.isaUsed([...records, { ...entry, pence: 30000 }], 'NIAMH', 2026), 300)
})
