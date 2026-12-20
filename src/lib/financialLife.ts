import { BudgetData, itemAmountForMonth, monthKey, upcomingRenewals } from './models'
import { dateKey, localDate } from './mortgage'

type Commitment = {
  date: string
  label: string
  detail: string
  amount?: number
  icon?: string
  screen: 'budget' | 'renewals' | 'borrowing'
}

/** Only scheduled dates belong here. A pay period alone doesn't tell us a bill's due date. */
export function commitments(data: BudgetData, now = new Date(), bills: 'all' | 'next' = 'all') {
  const today = dateKey(now)
  const end = dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 60))
  const rows: Commitment[] = []
  function add(row: Commitment) {
    if (row.date < today || row.date > end || !localDate(row.date)) return false
    rows.push(row)
    return true
  }
  for (const cat of data.categories) {
    if (cat.type !== 'EXPENSE') continue
    for (const item of cat.items) {
      if (!item.paymentDay) continue
      for (let offset = 0; offset <= 3; offset++) {
        const last = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0)
        if (itemAmountForMonth(item, last) <= 0) continue
        last.setDate(Math.min(item.paymentDay, last.getDate()))
        const included = add({ date: dateKey(last), label: item.label, detail: 'Planned bill', amount: item.amount, icon: item.icon, screen: 'budget' })
        // Stop per item, even when two separate bills share a label.
        if (included && bills === 'next') break
      }
    }
  }
  for (const r of upcomingRenewals(data)) {
    add({ date: r.date, label: r.label, detail: r.isEnergy ? r.category : r.autoRenews ? 'Auto-renewal' : 'Renewal', screen: 'renewals' })
  }
  for (const debt of data.debts) {
    if (debt.currentBalance <= 0) continue
    if (debt.mortgage?.dealEnds) add({ date: debt.mortgage.dealEnds, label: debt.label, detail: 'Rate deal ends', screen: 'borrowing' })
    if (debt.isZeroPercent && debt.zeroPercentExpiryDate) {
      add({ date: debt.zeroPercentExpiryDate, label: debt.label, detail: '0% ends', screen: 'borrowing' })
    }
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date))
}

// Historic property values and borrowing are unavailable. Only plot recorded accounts.
export function accountHistory(data: BudgetData, count: number, now = new Date()) {
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth() - count + i + 1, 1)
    const month = monthKey(date)
    const balances = data.savingsHistory.filter(s => s.date.slice(0, 7) === month)
      .flatMap(s => s.assets ?? []).filter(a => a.type !== 'PENSION')
    return { month, date, value: balances.length ? balances.reduce((sum, a) => sum + a.amount, 0) : null }
  })
}
