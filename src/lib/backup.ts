import validate from './validateBudget.js'
import type { BudgetData } from './models'

const month = /^\d{4}-(0[1-9]|1[0-2])$/
function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
}
function distinct(ids: string[], label: string) {
  if (ids.some(id => !id.trim()) || new Set(ids).size !== ids.length)
    throw new Error('Missing or duplicate identifier in ' + label + '.')
}
function checkDay(day?: number) {
  if (day != null && (!Number.isInteger(day) || day < 1 || day > 31))
    throw new Error('Payment days must be between 1 and 31.')
}

export function readBackup(text: string): BudgetData {
  let data: unknown
  try {
    data = JSON.parse(text, (key, value) => {
      if (['__proto__', 'prototype', 'constructor'].includes(key) ||
          (typeof value === 'number' && !Number.isFinite(value))) throw new Error()
      return value
    })
  } catch { throw new Error('Invalid backup. Check that you copied the complete JSON file.') }
  if (!validate(data)) {
    const problem = validate.errors?.[0]
    throw new Error('Invalid backup at ' + (problem?.instancePath || 'the top level') + '. ' + (problem?.message ?? 'Check the file.'))
  }
  if (data.jointSplit?.mode === 'custom') {
    const pct = data.jointSplit.firstPercent
    if (!Number.isInteger(pct) || pct < 0 || pct > 100) throw new Error('Invalid joint contribution percentage.')
  }
  if (data.savedAt && !Number.isFinite(Date.parse(data.savedAt))) throw new Error('Invalid save date.')
  distinct(data.categories.map(c => c.key), 'categories')
  distinct(data.categories.flatMap(c => c.items.map(i => i.id)), 'budget items')
  distinct(data.debts.map(d => d.id), 'debts')
  distinct((data.properties ?? []).map(p => p.id), 'properties')
  distinct((data.oneOffs ?? []).map(o => o.id), 'one-offs')
  distinct(data.savingsHistory.map(s => s.owner + s.date.slice(0, 7)), 'monthly savings')
  distinct(data.spendHistory.map(s => s.date), 'monthly spending')
  for (const s of data.savingsHistory) {
    if (!validDate(s.date) && !month.test(s.date)) throw new Error('Invalid savings date.')
    distinct(s.assets.map(a => a.id), 'savings accounts')
  }
  if (data.spendHistory.some(s => !month.test(s.date))) throw new Error('Invalid spending month.')
  for (const o of data.oneOffs ?? []) {
    if (!month.test(o.month) || (o.savingsDebit && (!month.test(o.savingsDebit.month) || o.savingsDebit.amount < 0 || !o.done)))
      throw new Error('Invalid one-off payment record.')
  }
  for (const day of [data.payday, data.paydayNiamh, data.paydayRupert]) checkDay(day)
  for (const c of data.categories) for (const item of c.items) {
    checkDay(item.paymentDay)
    if (item.paymentMonths?.some(m => !Number.isInteger(m) || m < 1 || m > 12))
      throw new Error('Invalid bill schedule.')
    if (item.payslips?.some(s => !month.test(s.month) || (s.payDate && !validDate(s.payDate))))
      throw new Error('Invalid payslip date.')
  }
  return data
}

export function preserveBudget(storage: Pick<Storage, 'setItem' | 'getItem'>, key: string, current: BudgetData) {
  const json = JSON.stringify(current)
  // Do not replace the budget if its recovery copy could not be restored.
  readBackup(json)
  storage.setItem(key, json)
  if (storage.getItem(key) !== json) throw new Error('Recovery copy could not be verified.')
}
