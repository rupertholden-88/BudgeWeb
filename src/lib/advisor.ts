import type { IsaRecord } from './models'

export function ukTaxYear(date = new Date()) {
  const [day, month, year] = date.toLocaleDateString('en-GB', { timeZone: 'Europe/London' }).split('/').map(Number)
  return month < 4 || (month === 4 && day < 6) ? year - 1 : year
}

// Published adult ISA limit for this tax year. Verify the next year's cash rules before extending.
export function isaLimit(year: number) {
  return year === 2026 ? 20000 : null
}

export function isaUsed(records: IsaRecord[], owner: IsaRecord['owner'], year: number): number | null {
  let pence: number | null = null
  for (const r of records) {
    if (r.owner !== owner || r.taxYear !== year || !Number.isSafeInteger(r.pence) || r.pence < 0) continue
    if (r.kind === 'total') pence = r.pence
    else if (r.kind === 'payment' && pence != null) pence += r.pence
  }
  return pence == null ? null : pence / 100
}

/** Annualised, single-rate comparison for the cash being considered. */
export function compareSavings(amount: number, savingsAer: number, isaAer: number, taxRate: number, taxFreeInterest: number, isaRoom: number) {
  if (![amount, savingsAer, isaAer, taxRate, taxFreeInterest, isaRoom].every(n => Number.isFinite(n) && n >= 0)
    || amount === 0 || amount > isaRoom || Math.max(savingsAer, isaAer, taxRate) > 100) return null
  const gross = amount * savingsAer / 100
  const tax = Math.max(0, gross - taxFreeInterest) * taxRate / 100
  const savings = gross - tax
  const isa = amount * isaAer / 100
  return { savings, isa, difference: isa - savings }
}

export function overpaymentToTarget(balance: number, value: number, targetLtv: number) {
  if (![balance, value, targetLtv].every(n => Number.isFinite(n) && n > 0) || targetLtv > 100) return null
  // Balances are in pennies. Round the target principal down to stay within the band.
  const targetPennies = Math.floor(Math.round(value * 100) * targetLtv / 100)
  return Math.max(0, Math.round(balance * 100) - targetPennies) / 100
}
