import { ukTaxYear } from './advisor'
import { incomeLimit, incomeThresholdEffects, previousBonuses, projectIncome, toPence, type IncomePlan } from './childcareIncome'
import type { Payslip } from './payslip'
import { periodTaxablePay, slipsWithEffectiveBonuses } from './payslipHistory'

export interface TaxYearTrajectoryPoint {
  month: string
  label: string
  actual: number | null
  projected: number | null
  hasBonus: boolean
}

export interface TaxTrapAnalysis {
  adjustedPence: number
  excessPence: number
  headroomPence: number
  remainingPays: number
  taxableYtdPence: number
  futureRegularPence: number
  bonusAndOtherPence: number
  reliefPence: number
  monthlySacrificePence: number | null
  sippCashPence: number
  /** Estimated England/Wales/NI Income Tax saved by reducing adjusted net income to £100,000 (excludes NI savings). */
  incomeTaxSavedPence: number
  allowanceRestoredPence: number
  canCoverBySalarySacrifice: boolean
  crossingMonth: string | null
  nextPayMonth: string | null
  remainingMonths: string[]
  trajectory: TaxYearTrajectoryPoint[]
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function shortMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return y && m ? `${MONTH_SHORT[m - 1]} ${String(y).slice(2)}` : ym
}

function taxYearMonths(taxYear: number): string[] {
  const out: string[] = []
  for (let i = 0; i < 12; i++) {
    const m = ((3 + i) % 12) + 1
    const y = m >= 4 ? taxYear : taxYear + 1
    out.push(`${y}-${String(m).padStart(2, '0')}`)
  }
  return out
}

/**
 * Estimates England/Wales/NI Income Tax saved by reducing adjusted net income
 * from `adjustedPence` down to £100,000 (60% effective rate between £100k and
 * £125,140 due to Personal Allowance taper, 45% above £125,140).
 */
function incomeTaxSavedTo100k(adjustedPence: number): number {
  if (adjustedPence <= incomeLimit) return 0
  const taperEnd = 12_514_000
  const inTaper = Math.min(adjustedPence, taperEnd) - incomeLimit
  const aboveTaper = Math.max(0, adjustedPence - taperEnd)
  return Math.round(inTaper * 0.6 + aboveTaper * 0.45)
}

export function buildTaxTrapAnalysis(plan: IncomePlan, slips: Payslip[] | undefined, taxYear: number): TaxTrapAnalysis | null {
  const projection = projectIncome(plan)
  if (!projection) return null

  const ytdPence = toPence(plan.taxableYtd ?? '') ?? 0
  const remainingPays = Number(plan.remainingPays ?? '0')
  const regularPence = toPence(remainingPays === 0 ? '0' : plan.regularPay ?? '') ?? 0
  const bonusPence = toPence(plan.bonus || '0') ?? 0
  const extraPence = toPence(plan.extraPay || '0') ?? 0
  const nurseryPence = toPence(plan.nurserySacrifice || '0') ?? 0
  const otherPence = toPence(plan.otherIncome || '0') ?? 0

  const futureRegularPence = Math.max(0, regularPence * remainingPays + extraPence - nurseryPence)
  const bonusAndOtherPence = bonusPence + otherPence
  const excessPence = Math.max(0, projection.adjusted - incomeLimit)
  const effects = incomeThresholdEffects(projection.adjusted)

  const months = taxYearMonths(taxYear)
  const ordered = slipsWithEffectiveBonuses(slips)
  const inYear = ordered.filter(s => {
    if (s.payDate) {
      const d = new Date(s.payDate + 'T12:00:00Z')
      if (Number.isFinite(+d)) return ukTaxYear(d) === taxYear
    }
    return s.month >= `${taxYear}-04` && s.month <= `${taxYear + 1}-03`
  })
  const byMonth = new Map(inYear.map(s => [s.month, s]))

  // Determine the cutoff index (last elapsed month) from remainingPays (12 - remainingPays months elapsed)
  const elapsedCount = Math.max(0, Math.min(12, 12 - remainingPays))
  const remainingMonths = months.slice(elapsedCount)
  const nextPayMonth = remainingMonths[0] ?? null

  // Match prior-year bonus months to place expected bonuses accurately on the timeline
  const payThrough = plan.payDate || (elapsedCount > 0 ? months[elapsedCount - 1] : `${taxYear}-04`)
  const priorBonuses = previousBonuses(taxYear, payThrough, ordered)
  const bonusMonthTargets = new Map<string, number>()
  if (bonusPence > 0 && remainingMonths.length > 0) {
    const priorInRemaining = priorBonuses
      .map(b => ({ target: `${Number(b.month.slice(0, 4)) + 1}${b.month.slice(4)}`, pence: b.pence }))
      .filter(b => remainingMonths.includes(b.target))
    const priorTotal = priorInRemaining.reduce((s, b) => s + b.pence, 0)
    if (priorTotal > 0) {
      let allocated = 0
      priorInRemaining.forEach((b, idx) => {
        const share = idx === priorInRemaining.length - 1
          ? bonusPence - allocated
          : Math.round((bonusPence * b.pence) / priorTotal)
        allocated += share
        bonusMonthTargets.set(b.target, (bonusMonthTargets.get(b.target) ?? 0) + share)
      })
    } else {
      // No prior bonus month recorded: place expected bonus in the final month of the tax year.
      const lastRem = remainingMonths[remainingMonths.length - 1]
      bonusMonthTargets.set(lastRem, bonusPence)
    }
  }

  // Build cumulative actual + projected series
  const rawElapsed = months.slice(0, elapsedCount).map(m => {
    const slip = byMonth.get(m)
    const t = slip ? periodTaxablePay(slip) : null
    return t != null ? Math.round(t * 100) : null
  })
  const knownElapsedSum = rawElapsed.reduce<number>((s, v) => s + (v ?? 0), 0)
  const missingElapsedCount = rawElapsed.filter(v => v == null).length
  const fillPerMissing = missingElapsedCount > 0 && ytdPence > knownElapsedSum
    ? Math.round((ytdPence - knownElapsedSum) / missingElapsedCount)
    : 0

  const trajectory: TaxYearTrajectoryPoint[] = []
  let running = elapsedCount === 0 ? ytdPence : 0
  let crossingMonth: string | null = null
  const perMonthRegular = remainingPays > 0 ? Math.round((futureRegularPence + otherPence - projection.relief) / remainingPays) : 0

  for (let i = 0; i < 12; i++) {
    const m = months[i]
    if (i < elapsedCount) {
      if (i === elapsedCount - 1) {
        // Anchor the last elapsed month cleanly to the exact entered/derived taxableYtd
        running = ytdPence
      } else {
        running += rawElapsed[i] ?? fillPerMissing
      }
      const adjustedSoFar = i === 11 ? projection.adjusted : running
      if (crossingMonth == null && adjustedSoFar > incomeLimit) crossingMonth = m
      trajectory.push({
        month: m,
        label: shortMonth(m),
        actual: running / 100,
        projected: i === elapsedCount - 1 ? adjustedSoFar / 100 : null,
        hasBonus: Boolean((byMonth.get(m)?.amounts.bonus ?? 0) > 0),
      })
    } else {
      const monthBonus = bonusMonthTargets.get(m) ?? 0
      if (i === 11) {
        running = projection.adjusted
      } else {
        running += perMonthRegular + monthBonus
      }
      if (crossingMonth == null && running > incomeLimit) crossingMonth = m
      trajectory.push({
        month: m,
        label: shortMonth(m),
        actual: null,
        projected: running / 100,
        hasBonus: monthBonus > 0,
      })
    }
  }

  return {
    adjustedPence: projection.adjusted,
    excessPence,
    headroomPence: projection.headroom,
    remainingPays,
    taxableYtdPence: ytdPence,
    futureRegularPence,
    bonusAndOtherPence,
    reliefPence: projection.relief,
    monthlySacrificePence: excessPence > 0 && remainingPays > 0 ? Math.ceil(excessPence / remainingPays) : null,
    sippCashPence: Math.ceil(excessPence * 0.8),
    incomeTaxSavedPence: incomeTaxSavedTo100k(projection.adjusted),
    allowanceRestoredPence: effects.allowanceReduction,
    canCoverBySalarySacrifice: excessPence <= futureRegularPence + bonusPence,
    crossingMonth: excessPence > 0 ? crossingMonth : null,
    nextPayMonth,
    remainingMonths,
    trajectory,
  }
}

/**
 * Given a chosen monthly salary sacrifice amount (in pounds), tells you how many
 * paydays it takes to clear the excess over £100k and the latest month to start.
 */
export function sacrificeStartTiming(analysis: TaxTrapAnalysis, monthlyPounds: number) {
  if (analysis.excessPence <= 0) return { needed: false as const }
  if (!Number.isFinite(monthlyPounds) || monthlyPounds <= 0) return null
  const monthlyPence = Math.round(monthlyPounds * 100)
  if (monthlyPence < 1) return null
  const monthsNeeded = Math.ceil(analysis.excessPence / monthlyPence)
  if (analysis.remainingPays <= 0) {
    return {
      needed: true as const,
      fitsBeforeApril: false,
      monthsNeeded,
      latestStartMonth: null as string | null,
      shortfallPence: analysis.excessPence,
    }
  }
  if (monthsNeeded <= analysis.remainingPays) {
    const startIndex = analysis.remainingPays - monthsNeeded
    return {
      needed: true as const,
      fitsBeforeApril: true,
      monthsNeeded,
      latestStartMonth: analysis.remainingMonths[startIndex] ?? analysis.nextPayMonth,
      shortfallPence: 0,
    }
  }
  const maxCovered = monthlyPence * analysis.remainingPays
  return {
    needed: true as const,
    fitsBeforeApril: false,
    monthsNeeded,
    latestStartMonth: analysis.nextPayMonth,
    shortfallPence: Math.max(0, analysis.excessPence - maxCovered),
  }
}
