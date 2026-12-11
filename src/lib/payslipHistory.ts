import type { BudgetData, Owner } from './models'
import { previousBonuses, type IncomePlan } from './childcareIncome'
import { ukTaxYear } from './advisor'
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

/**
 * Period taxable pay for one payslip:
 * 1. Explicit printed period taxable pay (`slip.taxablePay`, including narrative left-column Total).
 * 2. Printed `gross`, deducting `pension` unless `net + tax + ni + studentLoan + pension ≈ gross` (relief-at-source).
 * 3. `net + tax + ni + studentLoan` when tax or NI is recorded (reconstructs post-sacrifice taxable pay even on slips saved without `gross`).
 * 4. `basic + bonus + overtime - pension` when only earnings lines are recorded.
 */
export function periodTaxablePay(slip: Payslip): number | null {
  if (slip.taxablePay != null && Number.isFinite(slip.taxablePay) && slip.taxablePay >= 0) {
    return round2(slip.taxablePay)
  }
  const { net, gross, basic, bonus, overtime, tax, ni, pension, studentLoan } = slip.amounts
  const deductionsFromTaxable = (tax ?? 0) + (ni ?? 0) + (studentLoan ?? 0)
  if (gross != null && Number.isFinite(gross)) {
    if (net != null && pension != null && Math.abs(gross - (net + deductionsFromTaxable + pension)) <= 1) {
      return round2(gross)
    }
    return round2(Math.max(0, gross - (pension ?? 0)))
  }
  if (net != null && Number.isFinite(net) && (tax != null || ni != null)) {
    return round2(Math.max(0, net + deductionsFromTaxable))
  }
  if (basic != null && Number.isFinite(basic)) {
    return round2(Math.max(0, basic + (bonus ?? 0) + (overtime ?? 0) - (pension ?? 0)))
  }
  return null
}

function monthRange(fromYm: string, toYm: string): string[] {
  const [fy, fm] = fromYm.split('-').map(Number)
  const [ty, tm] = toYm.split('-').map(Number)
  const out: string[] = []
  let cur = fy * 12 + (fm - 1)
  const end = ty * 12 + (tm - 1)
  while (cur <= end && out.length <= 24) {
    out.push(`${Math.floor(cur / 12)}-${String((cur % 12) + 1).padStart(2, '0')}`)
    cur += 1
  }
  return out
}

export interface DerivedTaxYearPlan {
  plan: IncomePlan
  slipCount: number
  fromMonth: string
  toMonth: string
  source: 'printed-ytd' | 'summed-slips'
  missingMonths: string[]
  includesUnconfirmedApril: boolean
}

/**
 * Builds Tax-year income tracker defaults from confirmed monthly payslips in `taxYear` (6 April to 5 April).
 */
export function deriveTaxYearPlan(slips: Payslip[] | undefined, taxYear: number): DerivedTaxYearPlan | null {
  const ordered = sortedPayslips(slips)
  if (!ordered.length) return null

  const startApr = `${taxYear}-04`
  const endMar = `${taxYear + 1}-03`
  const endApr = `${taxYear + 1}-04`

  let includesUnconfirmedApril = false
  const inYear = ordered.filter(s => {
    if (s.payDate) {
      const d = new Date(s.payDate + 'T12:00:00Z')
      if (Number.isFinite(+d)) return ukTaxYear(d) === taxYear
    }
    if (s.month >= `${taxYear}-05` && s.month <= endMar) return true
    if (s.month === startApr) {
      // Monthly April payslips without an exact date are treated as Tax Month 1 (paid 6–30 April), flagged explicitly.
      includesUnconfirmedApril = true
      return true
    }
    if (s.month === endApr) return false
    return false
  })

  if (!inYear.length) return null
  const latest = inYear[inYear.length - 1]
  const expectedMonths = monthRange(startApr, latest.month > endMar ? endMar : latest.month)
  const presentSet = new Set(inYear.map(s => s.month))
  const missingMonths = expectedMonths.filter(m => !presentSet.has(m))

  // Prefer an explicit cumulative YTD taxable figure printed on the latest slip; otherwise sum confirmed monthly taxable pay.
  let taxableYtdNum: number | null = null
  let source: 'printed-ytd' | 'summed-slips' = 'summed-slips'
  if (latest.taxableYtd != null && Number.isFinite(latest.taxableYtd) && latest.taxableYtd >= 0) {
    taxableYtdNum = round2(latest.taxableYtd)
    source = 'printed-ytd'
  } else {
    const monthlyTaxables = inYear.map(periodTaxablePay)
    if (monthlyTaxables.some(v => v != null)) {
      taxableYtdNum = round2(monthlyTaxables.reduce<number>((sum, v) => sum + (v ?? 0), 0))
    }
  }
  if (taxableYtdNum == null) return null

  // Remaining monthly paydays after latest.month through March (endMar).
  const [ly, lm] = latest.month.split('-').map(Number)
  const [ey, em] = endMar.split('-').map(Number)
  const remainingCount = Math.max(0, (ey * 12 + em) - (ly * 12 + lm))

  // Regular monthly taxable pay: latest slip's taxable pay excluding one-off bonus and overtime in that month.
  const latestTaxable = periodTaxablePay(latest)
  const latestIrregular = (latest.amounts.bonus ?? 0) + (latest.amounts.overtime ?? 0)
  let regularNum = latestTaxable != null ? round2(Math.max(0, latestTaxable - latestIrregular)) : null
  if ((regularNum == null || regularNum === 0) && inYear.length > 1) {
    for (let i = inYear.length - 2; i >= 0; i--) {
      const t = periodTaxablePay(inYear[i])
      const irr = (inYear[i].amounts.bonus ?? 0) + (inYear[i].amounts.overtime ?? 0)
      if (t != null && t - irr > 0) { regularNum = round2(t - irr); break }
    }
  }

  const payThrough = latest.payDate ?? latest.month
  const priorBonuses = previousBonuses(taxYear, payThrough, ordered)
  const priorBonusTotal = priorBonuses.reduce((sum, b) => sum + b.pence, 0) / 100

  const plan: IncomePlan = {
    taxableYtd: taxableYtdNum.toFixed(2),
    ...(regularNum != null && { regularPay: regularNum.toFixed(2) }),
    remainingPays: String(remainingCount),
    ...(priorBonusTotal > 0 && { bonus: priorBonusTotal.toFixed(2) }),
    ...(latest.payDate && { payDate: latest.payDate }),
  }

  return {
    plan,
    slipCount: inYear.length,
    fromMonth: inYear[0].month,
    toMonth: latest.month,
    source,
    missingMonths,
    includesUnconfirmedApril,
  }
}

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
