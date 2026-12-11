import type { BudgetData, Owner } from './models'
import { validMonth, type Payslip } from './payslip'

export type PersonOwner = Exclude<Owner, 'JOINT'>

export interface PayslipSummary {
  count: number
  fromMonth: string
  toMonth: string
  latest: Payslip
  averageNet: number | null
  latestNet: number | null
  latestGross: number | null
  totalBonuses: number
  bonusMonths: number
  bonusesLast12Months: number
  grossLast12Months: { total: number; months: number } | null
  latestEmployeePension: number | null
  latestEmployerPension: number | null
  hasStudentLoan: boolean
}

export interface MonthlyPayPoint {
  month: string
  niamhNet: number | null
  rupertNet: number | null
  totalNet: number
  totalBonus: number
  complete: boolean
}

function trailingWindowStart(latestMonth: string, span = 12): string {
  const [y, m] = latestMonth.split('-').map(Number)
  const total = y * 12 + (m - 1) - (span - 1)
  const wy = Math.floor(total / 12)
  const wm = (total % 12) + 1
  return `${wy}-${String(wm).padStart(2, '0')}`
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function sortedPayslips(slips: Payslip[] | undefined): Payslip[] {
  if (!Array.isArray(slips) || slips.length === 0) return []
  const byMonth = new Map<string, Payslip>()
  for (const slip of slips) {
    if (slip && validMonth(slip.month)) byMonth.set(slip.month, slip)
  }
  return Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month))
}

export function summarizePayslips(slips: Payslip[] | undefined): PayslipSummary | null {
  const ordered = sortedPayslips(slips)
  if (!ordered.length) return null
  const latest = ordered[ordered.length - 1]
  const netValues = ordered.map(s => s.amounts.net).filter((n): n is number => n != null && Number.isFinite(n))
  const windowStart = trailingWindowStart(latest.month, 12)
  const trailing = ordered.filter(s => s.month >= windowStart && s.month <= latest.month)

  let totalBonuses = 0
  let bonusMonths = 0
  for (const s of ordered) {
    const b = s.amounts.bonus
    if (b != null && Number.isFinite(b) && b > 0) {
      totalBonuses += b
      bonusMonths += 1
    }
  }

  const bonusesLast12Months = trailing.reduce((sum, s) => {
    const b = s.amounts.bonus
    return b != null && Number.isFinite(b) && b > 0 ? sum + b : sum
  }, 0)

  const trailingGross = trailing
    .map(s => s.amounts.gross)
    .filter((g): g is number => g != null && Number.isFinite(g) && g > 0)

  const latestWithField = (field: keyof Payslip['amounts']) => {
    for (let i = ordered.length - 1; i >= 0; i--) {
      const val = ordered[i].amounts[field]
      if (val != null && Number.isFinite(val)) return round2(val)
    }
    return null
  }

  return {
    count: ordered.length,
    fromMonth: ordered[0].month,
    toMonth: latest.month,
    latest,
    averageNet: netValues.length ? round2(netValues.reduce((a, b) => a + b, 0) / netValues.length) : null,
    latestNet: latest.amounts.net != null && Number.isFinite(latest.amounts.net) ? round2(latest.amounts.net) : null,
    latestGross: latestWithField('gross'),
    totalBonuses: round2(totalBonuses),
    bonusMonths,
    bonusesLast12Months: round2(bonusesLast12Months),
    grossLast12Months: trailingGross.length > 0
      ? { total: round2(trailingGross.reduce((a, b) => a + b, 0)), months: trailingGross.length }
      : null,
    latestEmployeePension: latestWithField('pension'),
    latestEmployerPension: latestWithField('employerPension'),
    hasStudentLoan: ordered.some(s => (s.amounts.studentLoan ?? 0) > 0),
  }
}

/** Combine all confirmed payslips across a person's personal income entries by month. */
export function ownerPayslips(data: BudgetData, owner: PersonOwner): Payslip[] {
  const byMonth = new Map<string, Payslip>()
  for (const cat of data.categories) {
    if (cat.type !== 'INCOME' || cat.owner !== owner) continue
    for (const item of cat.items) {
      for (const slip of sortedPayslips(item.payslips)) {
        const existing = byMonth.get(slip.month)
        if (!existing) {
          byMonth.set(slip.month, { month: slip.month, amounts: { ...slip.amounts } })
        } else {
          const merged = { ...existing.amounts }
          for (const [k, v] of Object.entries(slip.amounts) as [keyof Payslip['amounts'], number | undefined][]) {
            if (v != null && Number.isFinite(v)) merged[k] = round2((merged[k] ?? 0) + v)
          }
          byMonth.set(slip.month, { month: slip.month, amounts: merged })
        }
      }
    }
  }
  return Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month))
}

/** Monthly take-home and bonus timeline across all recorded personal payslips. */
export function householdPayslipTimeline(data: BudgetData): MonthlyPayPoint[] {
  const nSlips = new Map(ownerPayslips(data, 'NIAMH').map(s => [s.month, s]))
  const rSlips = new Map(ownerPayslips(data, 'RUPERT').map(s => [s.month, s]))
  const months = Array.from(new Set([...Array.from(nSlips.keys()), ...Array.from(rSlips.keys())])).sort()
  if (!months.length) return []

  const hasActiveOwner = (owner: PersonOwner) =>
    data.categories.some(c => c.type === 'INCOME' && c.owner === owner && c.items.some(i => i.amount > 0 || (i.payslips?.length ?? 0) > 0))
  const expectN = hasActiveOwner('NIAMH')
  const expectR = hasActiveOwner('RUPERT')

  return months.flatMap(month => {
    const n = nSlips.get(month)
    const r = rSlips.get(month)
    const nNet = n?.amounts.net != null && Number.isFinite(n.amounts.net) ? round2(n.amounts.net) : null
    const rNet = r?.amounts.net != null && Number.isFinite(r.amounts.net) ? round2(r.amounts.net) : null
    if (nNet == null && rNet == null) return []
    const totalBonus = round2(
      (n?.amounts.bonus && Number.isFinite(n.amounts.bonus) && n.amounts.bonus > 0 ? n.amounts.bonus : 0) +
      (r?.amounts.bonus && Number.isFinite(r.amounts.bonus) && r.amounts.bonus > 0 ? r.amounts.bonus : 0)
    )
    return [{
      month,
      niamhNet: nNet,
      rupertNet: rNet,
      totalNet: round2((nNet ?? 0) + (rNet ?? 0)),
      totalBonus,
      complete: (!expectN || nNet != null) && (!expectR || rNet != null),
    }]
  })
}

/** Payslips belonging to a UK tax year (May to March unambiguously; April is flagged separately because 6 April splits the month). */
export function taxYearPayslips(slips: Payslip[] | undefined, taxYear: number) {
  const ordered = sortedPayslips(slips)
  const startMay = `${taxYear}-05`
  const endMar = `${taxYear + 1}-03`
  const startApr = `${taxYear}-04`
  const endApr = `${taxYear + 1}-04`
  const confirmedInYear = ordered.filter(s => s.month >= startMay && s.month <= endMar)
  const aprilBoundary = ordered.filter(s => s.month === startApr || s.month === endApr)
  const latestMonth = confirmedInYear[confirmedInYear.length - 1]?.month ?? ''
  const bonusesInYear = round2(confirmedInYear.reduce((sum, s) => sum + (s.amounts.bonus && s.amounts.bonus > 0 ? s.amounts.bonus : 0), 0))
  return { confirmedInYear, aprilBoundary, latestMonth, bonusesInYear }
}
