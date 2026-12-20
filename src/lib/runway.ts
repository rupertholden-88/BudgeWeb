import { BudgetData, Owner, itemAmountForMonth, monthKey, periodFor } from './models'

const pence = (value: number) => Math.round(value * 100)
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
const eligible = new Set(['CASH', 'CASH_ISA', 'SAVINGS_ACCOUNT'])
export const horizon = 120

/** First uncovered month, interpolated within the month. Surplus pay stays in cash.
 * Scheduled costs repeat annually, individual commitments never repeat. */
function project(cash: number | null, recurring: number[], extras: number[], pay: number[]) {
  const gaps = recurring.map((cost, i) => cost - pay[i])
  const year = gaps.map((gap, i) => gap + extras[i])
  const average = sum(year) / 1200
  const hasCosts = recurring.some(n => n > 0) || extras.some(n => n > 0)
  // Explain the same calculation that produces the headline, including lumpy bills.
  const summary = { average, hasCosts, income: sum(pay) / 1200, costs: sum(recurring) / 1200 }
  if (cash == null || !hasCosts) return { ...summary, months: null, shortfall: null }
  let balance = cash
  for (let i = 0; i < horizon; i++) {
    const gap = gaps[i % 12] + (extras[i] ?? 0)
    if (gap > balance) return {
      ...summary, months: i + balance / gap,
      shortfall: { offset: i, opening: balance / 100, needed: gap / 100 },
    }
    balance -= gap
  }
  return { ...summary, months: horizon, shortfall: null }
}

export function safetyNet(data: BudgetData, now = new Date()) {
  const ownerName = (owner: Owner) => owner === 'NIAMH' ? data.nameNiamh || 'Person 1'
    : owner === 'RUPERT' ? data.nameRupert || 'Person 2' : data.nameJoint || 'Joint'
  const accounts = data.savingsHistory.filter(s => s.date.slice(0,7) === monthKey(now))
    .flatMap(s => s.assets.filter(a => eligible.has(a.type))
      .map(asset => ({ asset, owner: s.owner, name: ownerName(s.owner), date: s.date })))
  const cash = accounts.length ? Math.max(0, sum(accounts.map(({asset}) =>
    asset.excludeFromRunway && asset.amount > 0 ? 0 : pence(asset.amount)))) : null
  const dates = Array.from({length: 12}, (_,i) => new Date(now.getFullYear(), now.getMonth()+i, 1))
  const bills = data.categories.filter(c => c.type === 'EXPENSE').flatMap(c =>
    c.items.filter(item => item.amount > 0).map(item => ({
      item, key: c.key, group: c.label + ' · ' + ownerName(c.owner),
      essential: item.runwayEssential ?? item.priority !== 'DISCRETIONARY',
    })))
  const debt = sum(data.debts.map(d => Math.max(0, pence(d.monthlyPayment))))
  const costs = (onlyEssential: boolean) => dates.map(date => debt + sum(bills.map(b =>
    onlyEssential && !b.essential ? 0 : pence(itemAmountForMonth(b.item, date)))))
  const regular = costs(false)
  const essential = costs(true)
  const extras = dates.map(() => 0)
  // Map a one-off to its owner's pay period, including the current one even before payday.
  const reserved = accounts.filter(a => a.asset.excludeFromRunway && a.asset.amount > 0)
    .map(a => ({ ...a, left: pence(a.asset.amount) }))
  const periods = (data.oneOffs ?? []).filter(o => !o.done && o.amount > 0).map(o => {
    const start = periodFor(data, o.owner, now).key
    const index = (Number(o.month.slice(0,4)) - Number(start.slice(0,4))) * 12 +
      Number(o.month.slice(5,7)) - Number(start.slice(5,7))
    return { o, index }
  }).filter(({index}) => index >= 0 && index < extras.length).sort((a,b) => a.index - b.index)
  for (const {o,index} of periods) {
    let needed = pence(o.amount)
    const source = o.savingsFrom
    if (o.fromSavings && source) {
      const matches = reserved.filter(a => a.owner === source.owner && a.asset.label === source.label)
      if (matches.length === 1) {
        const used = Math.min(needed,matches[0].left)
        matches[0].left -= used
        needed -= used
      }
    }
    extras[index] += needed
  }
  const zero = dates.map(() => 0)
  const scenarios = (['NIAMH','RUPERT'] as const).flatMap(owner => {
    const income = data.categories.filter(c => c.type === 'INCOME' && c.owner === owner).flatMap(c => c.items)
    const pay = dates.map(date => sum(income.map(i => pence(itemAmountForMonth(i, date)))))
    return pay.some(v => v > 0) ? [{ owner, name: ownerName(owner), ...project(cash,essential,extras,pay) }] : []
  })
  const targets = [3,6,12].map(months => {
    const required = sum(essential.slice(0,months)) + sum(extras.slice(0,months))
    return { months, required: required / 100, gap: cash == null ? null : Math.max(0,required-cash) / 100 }
  })
  return { start: dates[0], accounts, bills, debt: debt / 100, extras: sum(extras) / 100, cash: cash == null ? null : cash / 100,
    normal: project(cash,regular,extras,zero), essentials: project(cash,essential,extras,zero), scenarios, targets }
}
