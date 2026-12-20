import { BudgetData, Owner, calcTotals, debtPayoff, fmt, isMortgage, itemAmountForMonth, monthKey, oneOffsFor, upcomingRenewals } from './models'
import { dateKey, localDate } from './mortgage'

function ownerLabel(data: BudgetData, owner: Owner) {
  if (owner === 'JOINT') return data.nameJoint || 'Joint'
  return owner === 'NIAMH' ? data.nameNiamh || 'Person 1' : data.nameRupert || 'Person 2'
}

type Row = { label: string; group: string; amount: number }
export type Stream = { label: string; colour: string; amount: number; rows: Row[]; note?: string }
const sum = (rows: { amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0)
const pennies = (value: number) => Math.round(value * 100) / 100

export function moneyFlow(data: BudgetData, now = new Date()) {
  const totals = calcTotals(data, { now })
  const items = data.categories.flatMap(c => c.items.map(item => ({
    label: item.label, group: c.label + ' · ' + ownerLabel(data, c.owner), amount: itemAmountForMonth(item, now),
    owner: c.owner, type: c.type, id: item.id, essential: item.priority !== 'DISCRETIONARY',
  }))).filter(row => row.amount !== 0)
  const bills = items.filter(i => i.type === 'EXPENSE')
  const savings = items.filter(i => i.type === 'SAVINGS')
  const costs = oneOffsFor(data, now).filter(o => !o.fromSavings && o.amount > 0)
    .map(o => ({ label: o.label, group: ownerLabel(data, o.owner), amount: o.amount }))
  const debts = data.debts.filter(d => d.monthlyPayment > 0)
    .map(d => ({ label: d.label, group: ownerLabel(data, d.owner), amount: d.monthlyPayment }))
  const net = pennies(totals.net)
  const sources: Stream[] = (['NIAMH', 'RUPERT'] as const).map(owner => ({
    label: ownerLabel(data, owner), colour: owner === 'NIAMH' ? 'niamh' : 'rupert',
    amount: owner === 'NIAMH' ? totals.incN : totals.incR,
    rows: items.filter(i => i.type === 'INCOME' && i.owner === owner),
  }))
  if (net < 0) sources.push({ label: 'Shortfall', colour: 'neg', amount: -net, rows: [],
    note: 'Planned spending and saving exceed income by this amount. No extra funding is assumed.' })
  const uses: Stream[] = [
    { label: 'Bills & living', colour: 'spend', amount: sum(bills), rows: bills },
    { label: 'One-offs', colour: 'warn', amount: sum(costs), rows: costs },
    { label: 'Debt payments', colour: 'joint', amount: totals.totalDebt, rows: debts },
    { label: 'Savings', colour: 'save', amount: totals.totalSav, rows: savings },
    { label: 'Available', colour: 'free', amount: Math.max(0, net), rows: [],
      note: 'Household income left after planned spending, debt payments and savings.' },
  ]
  return { sources: sources.filter(s => s.amount > 0), uses: uses.filter(s => s.amount > 0),
    income: totals.totalInc, bills, debt: totals.totalDebt, outgoings: sum(bills) + totals.totalDebt }
}

export function cashReserve(data: BudgetData, month: string) {
  const cash = data.savingsHistory.filter(s => s.date.slice(0, 7) === month)
    .flatMap(s => s.assets).filter(a => ['CASH', 'CASH_ISA', 'SAVINGS_ACCOUNT'].includes(a.type))
  return cash.length ? Math.max(0, sum(cash)) : null
}

export function runwayCosts(flow: ReturnType<typeof moneyFlow>, choices: Record<string, boolean>) {
  return flow.debt + sum(flow.bills.filter(b => choices[b.id] ?? b.essential))
}

type Milestone = { date: string; title: string; detail: string }

export function yearAhead(data: BudgetData, now = new Date()) {
  const today = dateKey(now)
  const months = Array.from({ length: 12 }, (_, i) => {
    const start = new Date(now.getFullYear(), now.getMonth() + i, 1)
    return { start, key: monthKey(start), events: [] as Milestone[] }
  })
  function add(date: string | undefined, title: string, detail: string) {
    if (!date) return
    const month = months.find(m => m.key === date.slice(0, 7))
    if (!month || (date !== month.key && (!localDate(date) || date < today))) return
    month.events.push({ date, title, detail })
  }
  for (const r of upcomingRenewals(data)) {
    add(r.date, r.isEnergy ? r.label : r.label + (r.autoRenews ? ' auto-renews' : ' renewal'),
      [ownerLabel(data, r.owner), r.category, r.provider].filter(Boolean).join(' · '))
  }
  for (const cost of data.oneOffs ?? []) {
    if (!cost.done && cost.amount > 0) add(cost.month, cost.label + ' · one-off',
      ownerLabel(data, cost.owner) + ' · ' + fmt(cost.amount) + (cost.fromSavings ? ' from savings' : '') + ' · budget period')
  }
  for (const d of data.debts) {
    if (d.currentBalance <= 0) continue
    const owner = ownerLabel(data, d.owner)
    if (d.isZeroPercent) add(d.zeroPercentExpiryDate, d.label + ' · 0% ends', owner)
    if (isMortgage(d)) {
      add(d.mortgage?.dealEnds, d.label + ' · rate deal ends', owner)
      add(d.mortgage?.maturityDate, d.label + ' · mortgage due', owner)
    } else {
      const term = debtPayoff(d).months
      if (term && term < months.length) add(months[term].key, d.label + ' · estimated payoff',
        owner + ' · could free up ' + fmt(d.monthlyPayment) + '/month at current payments')
    }
  }
  for (const { start, key } of months) {
    if (start.getMonth() === 3) add(key + '-05', 'UK tax year ends', 'Check ISA contributions and pension allowances')
    for (const c of data.categories) {
      if (c.type !== 'EXPENSE') continue
      for (const i of c.items) {
        if (!i.paymentMonths || i.paymentMonths.length >= 12 || itemAmountForMonth(i, start) <= 0) continue
        const day = i.paymentDay && Math.min(i.paymentDay, new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate())
        add(day ? key + '-' + String(day).padStart(2, '0') : key, i.label + ' · scheduled bill',
          ownerLabel(data, c.owner) + ' · ' + fmt(i.amount) + ' planned')
      }
    }
  }
  for (const m of months) m.events.sort((a, b) => a.date.localeCompare(b.date))
  return months
}
