import { BudgetData, Totals, Owner, daysUntil, upcomingRenewals, householdCostSplit, ageInYears, ageInMonths, propertySummaries, netWorth, debtPayoff, isMortgage, monthlyInterest, isCapped, blendedAer } from './models'
import { householdPayslipTimeline, ownerPayslips, summarizePayslips } from './payslipHistory'

/**
 * A numbers-only snapshot of the household's finances for an AI assessment.
 * Deliberately excludes names, emails, and institution names — only
 * quantities and rates that matter for a financial-health read.
 */
export interface FinancialSummary {
  monthly: {
    totalIncome: number
    totalExpenses: number
    totalSavingsContribution: number
    debtPayments: number
    leftover: number
    savingsRatePct: number
  }
  earners: number
  incomeSplitPct: number[] // e.g. [38, 62] — proportion of household income each earner brings
  /** Annual gross salary per person, same order; null where not entered. */
  grossAnnualIncomePerPerson: (number | null)[]
  /**
   * Life stage, where the user has supplied it. Ages are what make a benchmark
   * meaningful — a pension pot or emergency fund is judged very differently at
   * 32 with a toddler than at 55 with none. Null when nothing is set.
   */
  household: {
    adultAges: number[] // same person order as incomeSplitPct
    dependantAgesMonths: number[]
  } | null
  /**
   * Household costs and who actually bears them. `jointPot` is split evenly by
   * convention; `paidAloneForHousehold` is what each person covers by
   * themselves on the household's behalf (a mortgage one partner pays, say),
   * which the even split alone would hide.
   */
  householdCosts: {
    jointPot: number
    total: number
    perPerson: { paidAloneForHousehold: number; totalContribution: number; pctOfOwnIncome: number; income: number }[]
  } | null
  assets: {
    liquidTotal: number
    pensionsTotal: number
    /** Individually held pots, same person order as incomeSplitPct. */
    pensionsPerPerson: number[]
    /**
     * Monthly amounts going in, same person order. Recorded separately from
     * the budget because workplace pensions are normally deducted before
     * take-home pay, so they don't appear as outgoings.
     */
    pensionContributionsPerPerson: { own: number; employer: number }[]
    /** Only pensions genuinely held jointly — usually 0. */
    pensionsJoint: number
    byType: { type: string; amount: number }[]
    /** Accounts whose headline rate stops at a balance cap, e.g. regular savers. */
    cappedSavings: { balance: number; capAmount: number; aerUpToCapPct: number; aerAboveCapPct: number; blendedAerPct: number }[]
    runwayMonths: number | null
  }
  /**
   * Homes owned — no labels or locations, just the figures. Mortgages and
   * running costs are those the user has linked to each property.
   */
  properties: {
    isMainResidence: boolean
    isLet: boolean
    monthlyRent: number
    value: number
    mortgageBalance: number
    equity: number
    ltvPct: number | null
    monthlyMortgagePayment: number
    monthlyRunningCosts: number
    costBasisRecorded: boolean
    paperGain: number | null
    /** From the user's tariff details, inc. VAT; null if no tariff entered. */
    energyAnnualCost: number | null
    energy: { fuel: string; fixed: boolean; fixedDaysLeft: number | null; unitRateP: number | null; standingChargeP: number | null; annualUsageKwh: number | null }[]
  }[]
  /** Liquid + pensions + property values − all debt balances. */
  netWorth: number
  debts: {
    totalBalance: number
    items: { type: string; securedOnProperty: boolean; balance: number; monthlyPayment: number; aprPct: number; isZeroPercent: boolean; zeroPercentDaysLeft: number | null; monthsToClear: number | null; repaymentType?: 'repayment' | 'interestOnly'; capitalDueAtEnd?: boolean; mortgageEnds?: string }[]
  }
  /** paidPerMonth / netPerMonth exclude mortgages, which are reported on their own. */
  interest: { earnedPerMonth: number; paidPerMonth: number; netPerMonth: number; mortgageInterestPerMonth: number }
  /** Category-level, not account-specific — e.g. "Energy", not a supplier name. */
  upcomingRenewals: { category: string; daysUntil: number; monthlyAmount: number }[]
  /** Anonymised summary of confirmed payslips per person, same person order as grossAnnualIncomePerPerson; null when none recorded for that person. */
  payHistoryPerPerson: ({
    monthsRecorded: number
    fromMonth: string
    toMonth: string
    averageNetMonthly: number | null
    latestNetMonthly: number | null
    latestGrossMonthly: number | null
    bonusesLast12Months: number
    grossLast12Months: { total: number; months: number } | null
    latestEmployeePensionMonthly: number | null
    latestEmployerPensionMonthly: number | null
    hasStudentLoan: boolean
  } | null)[]
  history: { monthsOfData: number; payslipMonthsRecorded: number }
}

export function buildFinancialSummary(data: BudgetData, totals: Totals): FinancialSummary {
  const today = new Date().toISOString().slice(0, 7)

  const liquidTotal = (['NIAMH', 'RUPERT', 'JOINT'] as Owner[]).reduce((acc, owner) => {
    const snap = data.savingsHistory.find(s => s.owner === owner && s.date.slice(0, 7) === today)
    const assets = (Array.isArray(snap?.assets) ? snap!.assets : []).filter((a: any) => a.type !== 'PENSION')
    return acc + assets.reduce((a, i) => a + (i.amount || 0), 0)
  }, 0)

  // Pensions are individually held — a pot belonging to one partner is not
  // shared retirement provision, so keep them attributed rather than summed.
  const pensionFor = (owner: Owner) => {
    const snap = data.savingsHistory.find(s => s.owner === owner && s.date.slice(0, 7) === today)
    return (Array.isArray(snap?.assets) ? snap!.assets : [])
      .filter((a: any) => a.type === 'PENSION')
      .reduce((a: number, i: any) => a + (i.amount || 0), 0)
  }
  const pensionN = pensionFor('NIAMH')
  const pensionR = pensionFor('RUPERT')
  const pensionJoint = pensionFor('JOINT')
  const pensionsTotal = pensionN + pensionR + pensionJoint

  const contributionsFor = (owner: Owner) => {
    const snap = data.savingsHistory.find(s => s.owner === owner && s.date.slice(0, 7) === today)
    const pensions = (Array.isArray(snap?.assets) ? snap!.assets : []).filter((a: any) => a.type === 'PENSION')
    return {
      own: Math.round(pensions.reduce((a: number, i: any) => a + (i.monthlyContribution || 0), 0)),
      employer: Math.round(pensions.reduce((a: number, i: any) => a + (i.employerContribution || 0), 0)),
    }
  }

  const byTypeMap = new Map<string, number>()
  ;(['NIAMH', 'RUPERT', 'JOINT'] as Owner[]).forEach(owner => {
    const snap = data.savingsHistory.find(s => s.owner === owner && s.date.slice(0, 7) === today)
    ;(Array.isArray(snap?.assets) ? snap!.assets : []).forEach((a: any) => {
      byTypeMap.set(a.type, (byTypeMap.get(a.type) || 0) + (a.amount || 0))
    })
  })

  const earned = (['NIAMH', 'RUPERT', 'JOINT'] as Owner[]).reduce((acc, owner) => {
    const snap = data.savingsHistory.find(s => s.owner === owner && s.date.slice(0, 7) === today)
    const assets = (Array.isArray(snap?.assets) ? snap!.assets : [])
      .filter((a: any) => a.type !== 'PENSION')
    return acc + assets.reduce((a: number, i: any) => a + monthlyInterest(i), 0)
  }, 0)
  const debtInterest = (d: BudgetData['debts'][number]) => d.isZeroPercent ? 0 : (d.currentBalance * d.interestRate) / 100 / 12
  const paid = data.debts.filter(d => !isMortgage(d)).reduce((a, d) => a + debtInterest(d), 0)
  const mortgagePaid = data.debts.filter(isMortgage).reduce((a, d) => a + debtInterest(d), 0)

  const totalExpenses = totals.totalExp
  const leftover = totals.net
  const savingsRatePct = totals.totalInc > 0 ? Math.round((totals.totalSav / totals.totalInc) * 100) : 0
  const runwayMonths = totalExpenses > 0 ? Math.round((liquidTotal / totalExpenses) * 10) / 10 : null

  const incomes = [totals.incN, totals.incR].filter(v => v > 0)
  const incomeSum = incomes.reduce((a, b) => a + b, 0)
  const incomeSplitPct = incomeSum > 0 ? incomes.map(v => Math.round((v / incomeSum) * 100)) : []

  const split = householdCostSplit(data, totals)
  const householdCosts = split.householdTotal > 0 && totals.incN > 0 && totals.incR > 0
    ? {
        jointPot: Math.round(split.jointPot),
        total: Math.round(split.householdTotal),
        perPerson: [
          { income: totals.incN, paidAloneForHousehold: Math.round(split.sharedByN), totalContribution: Math.round(split.contributionN), pctOfOwnIncome: Math.round((split.contributionN / totals.incN) * 1000) / 10 },
          { income: totals.incR, paidAloneForHousehold: Math.round(split.sharedByR), totalContribution: Math.round(split.contributionR), pctOfOwnIncome: Math.round((split.contributionR / totals.incR) * 1000) / 10 },
        ],
      }
    : null

  const renewals = upcomingRenewals(data)
    .filter(r => r.days <= 120)
    // Energy rows carry the property's name as their category — keep it anonymous.
    .map(r => ({ category: r.isEnergy ? 'Energy fixed deal' : r.category, daysUntil: r.days, monthlyAmount: r.amount }))

  const monthsOfData = new Set((data.spendHistory || []).map(s => s.date)).size
  const payslipMonthsRecorded = householdPayslipTimeline(data).length
  const payHistoryPerPerson = (['NIAMH', 'RUPERT'] as const).map(owner => {
    const s = summarizePayslips(ownerPayslips(data, owner))
    if (!s) return null
    return {
      monthsRecorded: s.count,
      fromMonth: s.fromMonth,
      toMonth: s.toMonth,
      averageNetMonthly: s.averageNet,
      latestNetMonthly: s.latestNet,
      latestGrossMonthly: s.latestGross,
      bonusesLast12Months: s.bonusesLast12Months,
      grossLast12Months: s.grossLast12Months,
      latestEmployeePensionMonthly: s.latestEmployeePension,
      latestEmployerPensionMonthly: s.latestEmployerPension,
      hasStudentLoan: s.hasStudentLoan,
    }
  })

  const adultAges = [ageInYears(data.bornNiamh), ageInYears(data.bornRupert)].filter((a): a is number => a != null)
  const dependantAgesMonths = (data.dependants ?? [])
    .map(d => ageInMonths(d.born))
    .filter((a): a is number => a != null)
  const household = (adultAges.length > 0 || dependantAgesMonths.length > 0)
    ? { adultAges, dependantAgesMonths }
    : null

  const properties = propertySummaries(data).map(s => {
    const p = s.property
    const basis = p.purchasePrice ? p.purchasePrice + (p.stampDutyPaid ?? 0) + (p.improvementCosts ?? 0) : null
    return {
      isMainResidence: !!p.isMainResidence,
      isLet: !!p.isLet,
      monthlyRent: p.isLet ? Math.round(p.monthlyRent ?? 0) : 0,
      value: Math.round(p.estimatedValue),
      mortgageBalance: Math.round(s.mortgageBalance),
      equity: Math.round(s.equity),
      ltvPct: s.ltvPct == null ? null : Math.round(s.ltvPct),
      monthlyMortgagePayment: Math.round(s.mortgagePayment),
      monthlyRunningCosts: Math.round(s.runningCosts),
      costBasisRecorded: basis != null,
      paperGain: basis != null && p.estimatedValue > 0 ? Math.round(p.estimatedValue - basis) : null,
      energyAnnualCost: s.energyAnnualCost == null ? null : Math.round(s.energyAnnualCost),
      energy: (['electricity', 'gas'] as const).flatMap(fuel => {
        const t = p.energy?.[fuel]
        if (!t || t.unitRateP == null) return []
        return [{
          fuel,
          fixed: !!t.fixed,
          fixedDaysLeft: t.fixed && t.fixedUntil ? daysUntil(t.fixedUntil) : null,
          unitRateP: t.unitRateP ?? null,
          standingChargeP: t.standingChargeP ?? null,
          annualUsageKwh: (t.annualUsageKwh ?? 0) + (t.nightUsageKwh ?? 0) || null,
        }]
      }),
    }
  })

  return {
    monthly: {
      totalIncome: totals.totalInc,
      totalExpenses,
      totalSavingsContribution: totals.totalSav,
      debtPayments: totals.totalDebt,
      leftover,
      savingsRatePct,
    },
    earners: incomes.length,
    incomeSplitPct,
    grossAnnualIncomePerPerson: [data.grossNiamh ?? null, data.grossRupert ?? null],
    household,
    householdCosts,
    assets: {
      liquidTotal,
      pensionsTotal,
      pensionsPerPerson: [pensionN, pensionR],
      pensionContributionsPerPerson: [contributionsFor('NIAMH'), contributionsFor('RUPERT')],
      pensionsJoint: pensionJoint,
      cappedSavings: (['NIAMH', 'RUPERT', 'JOINT'] as Owner[])
        .flatMap(owner => {
          const snap = data.savingsHistory.find(s => s.owner === owner && s.date.slice(0, 7) === today)
          return (Array.isArray(snap?.assets) ? snap!.assets : []).filter(a => a.type !== 'PENSION' && isCapped(a))
        })
        .map(a => ({
          balance: Math.round(a.amount),
          capAmount: a.rateCap!,
          aerUpToCapPct: a.interestRate || 0,
          aerAboveCapPct: a.rateAboveCap || 0,
          blendedAerPct: Math.round(blendedAer(a) * 100) / 100,
        })),
      byType: Array.from(byTypeMap.entries()).map(([type, amount]) => ({ type, amount })).filter(t => t.amount > 0),
      runwayMonths,
    },
    properties,
    netWorth: Math.round(netWorth(data, today).total),
    debts: {
      totalBalance: data.debts.reduce((a, d) => a + d.currentBalance, 0),
      items: data.debts.filter(d => d.currentBalance > 0).map(d => ({
        type: d.type,
        securedOnProperty: !!d.propertyId,
        balance: d.currentBalance,
        monthlyPayment: d.monthlyPayment,
        aprPct: d.isZeroPercent ? 0 : d.interestRate,
        isZeroPercent: d.isZeroPercent,
        zeroPercentDaysLeft: d.isZeroPercent && d.zeroPercentExpiryDate ? daysUntil(d.zeroPercentExpiryDate) : null,
        monthsToClear: d.type === 'MORTGAGE' && d.mortgage?.repaymentType === 'interestOnly' ? null : debtPayoff(d).months,
        ...(d.type === 'MORTGAGE' && { repaymentType: d.mortgage?.repaymentType, capitalDueAtEnd: d.mortgage?.repaymentType === 'interestOnly', mortgageEnds: d.mortgage?.maturityDate }),
      })),
    },
    interest: { earnedPerMonth: Math.round(earned), paidPerMonth: Math.round(paid), netPerMonth: Math.round(earned - paid), mortgageInterestPerMonth: Math.round(mortgagePaid) },
    upcomingRenewals: renewals,
    payHistoryPerPerson,
    history: { monthsOfData, payslipMonthsRecorded },
  }
}

/** Small, non-cryptographic hash used only to detect when the summary has changed. */
export function hashSummary(summary: FinancialSummary): string {
  const str = JSON.stringify(summary)
  let h = 5381
  for (let i = 0; i < str.length; i++) h = (h * 33) ^ str.charCodeAt(i)
  return (h >>> 0).toString(36)
}
