const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function load(name) {
  const source = fs.readFileSync(`src/lib/${name}.ts`, 'utf8')
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const exports = {}
  new Function('exports', 'require', outputText)(exports, require)
  return exports
}

const { mortgageLtv, ratesForLtv } = load('mortgageRates')
const { readMortgageRates } = load('readMortgageRates')

test('LTV includes other mortgage parts on the same property and uses the selected projected balance', () => {
  const home = { id: 'home', estimatedValue: 200000 }
  const loan = { id: 'loan', type: 'MORTGAGE', propertyId: 'home', currentBalance: 130000 }
  const debts = [loan, { ...loan, id: 'part', currentBalance: 20000 }, { ...loan, id: 'card', type: 'CREDIT_CARD' }, { ...loan, propertyId: 'other' }]
  assert.equal(mortgageLtv(home, debts, loan.id, loan.currentBalance), 75)
  assert.equal(mortgageLtv(home, debts, loan.id, 100000), 60)
  assert.equal(mortgageLtv(home, debts, loan.id, null), null)
  assert.equal(mortgageLtv({ ...home, estimatedValue: 0 }, debts, loan.id, 100000), null)
})

test('band matching respects the unrounded LTV at and above published thresholds', () => {
  const rates = [60, 75, 95].map(maxLtv => ({ years: 2, maxLtv, rate: 5 }))
  assert.deepEqual(ratesForLtv(rates, 55), [rates[0]])
  assert.deepEqual(ratesForLtv(rates, 60), [rates[0]])
  assert.deepEqual(ratesForLtv(rates, 60.0001), [rates[1]])
  assert.deepEqual(ratesForLtv(rates, 95.001), [])
})

test('published lowest new-lender rate and its date are distinct from average and transfer figures', () => {
  const table = heading => `<figure><table><thead><tr><th>Loan to Value (LTV)</th><th>Term</th><th>Lowest product transfer rate</th><th>${heading}</th></tr></thead><tbody>
    <tr><td>75%</td><td>2-year fixed</td><td>2.10%</td><td>3.20%</td></tr>
    <tr><td>75%</td><td>5-year fixed</td><td>2.10%</td><td>Unavailable</td></tr>
    </tbody></table></figure><p><small><time datetime="2026-12-04T00:00:00Z">Updated</time></small></p>`
  const average = table('Average remortgage rate')
  const html = average + table('Lowest remortgage rate if you move to a new lender')
  const now = Date.parse('2026-12-05T12:00:00Z')
  assert.deepEqual(readMortgageRates(html, now), { asOf: '2026-12-04', rates: [{ maxLtv: 75, years: 2, rate: 3.2 }] })
  assert.throws(() => readMortgageRates(average, now))
  assert.throws(() => readMortgageRates(html, now + 8 * 86400000))
})
