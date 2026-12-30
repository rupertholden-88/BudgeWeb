import type { Payslip } from './payslip'
import type { IncomePlans } from './childcareIncome'
export type Owner = 'NIAMH' | 'RUPERT' | 'JOINT'
export type EntryType = 'INCOME' | 'EXPENSE' | 'SAVINGS'
export type SpendingPriority = 'NECESSITY' | 'DISCRETIONARY' | 'NONE'
export type AssetType = 'CASH' | 'CASH_ISA' | 'STOCKS_SHARES_ISA' | 'JUNIOR_ISA' | 'LIFETIME_ISA' | 'SAVINGS_ACCOUNT' | 'CRYPTO' | 'OTHER' | 'PENSION'
export type DebtType = 'CREDIT_CARD' | 'PERSONAL_LOAN' | 'CAR_FINANCE' | 'MORTGAGE' | 'STUDENT_LOAN' | 'OTHER'

/**
 * `sharedContribution` marks a cost paid out of one person's own column that
 * nonetheless benefits the household — a mortgage one partner covers alone,
 * say. It doesn't change who pays it (the totals already reflect that); it
 * makes the cost visible to the fairness comparison, which would otherwise
 * treat it as personal spending and understate that person's contribution.
 */
export interface LineItem { id: string; label: string; amount: number; priority: SpendingPriority; renewalDate?: string; autoRenews?: boolean; sharedContribution?: boolean; insuranceProvider?: string; insuranceCoverAmount?: number; propertyId?: string
  payslips?: Payslip[]
  salaryEntry?: boolean
  /** Overrides Budge's guess of whether this is a subscription or contract (shown on Renewals). */
  recurring?: 'subscription' | 'contract' | 'none'
  /** Chosen icon (a key of ITEM_ICONS); otherwise guessed from the name. */
  icon?: string
  /** Full amount is charged only in these calendar months (1–12). Absent means every month. */
  paymentMonths?: number[]
  /** Optional day of the month the bill is charged. */
  paymentDay?: number
  /** Explicit safety-net setting, otherwise use spending priority. */
  runwayEssential?: boolean }
export function isEssentialBill(item: LineItem) {
  return item.runwayEssential ?? (item.priority !== 'DISCRETIONARY')
}

export const PAYMENT_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** Calendar-month cash cost: never spread an infrequent bill across the year. */
export function itemAmountForMonth(item: LineItem, now = new Date()): number {
  return !item.paymentMonths || item.paymentMonths.includes(now.getMonth() + 1) ? item.amount : 0
}

export function paymentScheduleLabel(item: LineItem): string {
  const months = item.paymentMonths?.map(m => PAYMENT_MONTHS[m - 1]).join(', ') ?? 'Every month'
  return `${months}${item.paymentDay ? ` · day ${item.paymentDay}` : ''}`
}

/** Detects an insurance line by its label — no separate flag to set, so the
 * extra fields just appear on anything already named as insurance. */
/** Insurance by name: anything called insurance, plus cover that rarely is ("Life cover"). */
export function isInsuranceItem(label: string): boolean {
  return /insur|assurance|life cover|income protection|critical illness|breakdown cover|home emergency|boiler cover|\bpet plan\b/i.test(label)
}
export interface Category { key: string; owner: Owner; type: EntryType; label: string; shared?: boolean; note?: string; items: LineItem[] }
/**
 * `monthlyContribution` / `employerContribution` are recorded for analysis
 * only. Workplace pensions are usually deducted before take-home pay, so
 * adding them to the budget as outgoings would double-count against income
 * that never included them.
 */
export interface Asset {
  excludeFromRunway?: boolean
  id: string; type: AssetType; label: string; amount: number; interestRate?: number; institution?: string; monthlyContribution?: number; employerContribution?: number
  /** Earlier names of this pension, used to join its monthly history after renaming. */
  pensionHistoryNames?: string[]
  /** Capped-rate accounts (regular savers etc.): interestRate applies up to rateCap, rateAboveCap beyond it. */
  rateCap?: number; rateAboveCap?: number
}

type InterestBearing = Pick<Asset, 'amount' | 'interestRate' | 'rateCap' | 'rateAboveCap'>

/** Balance split into the portion earning the headline rate and the portion earning the above-cap rate. */
function interestTiers(a: InterestBearing): { balance: number; aerPct: number }[] {
  const amount = Math.max(0, a.amount || 0)
  const rate = a.interestRate || 0
  if (!a.rateCap || a.rateCap <= 0 || amount <= a.rateCap) return [{ balance: amount, aerPct: rate }]
  return [
    { balance: a.rateCap, aerPct: rate },
    { balance: amount - a.rateCap, aerPct: a.rateAboveCap || 0 },
  ]
}

/** Interest per month, treating each rate as an AER compounded monthly. */
export function monthlyInterest(a: InterestBearing): number {
  return interestTiers(a).reduce((sum, t) => sum + t.balance * (Math.pow(1 + t.aerPct / 100, 1 / 12) - 1), 0)
}

export function annualInterest(a: InterestBearing): number {
  return interestTiers(a).reduce((sum, t) => sum + (t.balance * t.aerPct) / 100, 0)
}

/** The single rate the whole balance is effectively earning — what the bank calls a "combined" rate. */
export function blendedAer(a: InterestBearing): number {
  return a.amount > 0 ? (annualInterest(a) / a.amount) * 100 : (a.interestRate || 0)
}

export function isCapped(a: InterestBearing): boolean {
  return !!a.rateCap && a.rateCap > 0
}
export interface SavingsSnapshot { date: string; owner: Owner; assets: Asset[] }
export interface MortgageDetails {
  repaymentType?: 'repayment' | 'interestOnly'
  maturityDate?: string
  dealEnds?: string
  balanceDate?: string
  rateType?: 'fixed' | 'tracker' | 'variable'
  /** Distinguishes a confirmed 0% rate from an unset legacy value. */
  rateConfirmed?: boolean
}
export interface Debt { id: string; owner: Owner; type: DebtType; label: string; currentBalance: number; monthlyPayment: number; interestRate: number; isZeroPercent: boolean; zeroPercentExpiryDate?: string; institution?: string; sharedContribution?: boolean; propertyId?: string; mortgage?: MortgageDetails }
/**
 * A home the household owns. Mortgages link to it via `Debt.propertyId` and
 * running costs via `LineItem.propertyId`, so equity and true monthly cost
 * can be worked out per property. The purchase fields are the capital-gains
 * cost basis for anything that isn't the main residence — far easier to
 * record now than to reconstruct at sale.
 */
/**
 * One fuel's tariff as printed on the bill. Rates are in pence and exclude
 * VAT, matching how suppliers' "About your tariff" boxes quote them.
 */
export interface EnergyTariff {
  supplier?: string; name?: string; fixed?: boolean
  unitRateP?: number; standingChargeP?: number; annualUsageKwh?: number
  /** Two-rate (Economy 7 style) meters: unitRateP/annualUsageKwh are then the day figures. */
  nightRateP?: number; nightUsageKwh?: number
  /** YYYY-MM-DD the fixed price ends. */
  fixedUntil?: string; exitFee?: number
}
export type Fuel = 'electricity' | 'gas'

/** Domestic energy is VAT'd at the reduced 5% rate. */
export const ENERGY_VAT = 0.05

/** Ofgem bars exit fees in the last 49 days of a fixed deal. */
export const EXIT_FEE_FREE_DAYS = 49

export function tariffAnnualCost(t: EnergyTariff | undefined): number | null {
  if (!t || t.unitRateP == null || t.standingChargeP == null || !t.annualUsageKwh) return null
  const night = (t.nightRateP ?? 0) * (t.nightUsageKwh ?? 0)
  const exVat = (t.annualUsageKwh * t.unitRateP + night + 365 * t.standingChargeP) / 100
  return exVat * (1 + ENERGY_VAT)
}

/** First day switching away is free of exit fees. */
export function exitFeeFreeFrom(t: EnergyTariff | undefined): string | null {
  if (!t?.fixedUntil) return null
  const d = new Date(t.fixedUntil)
  if (isNaN(d.getTime())) return null
  d.setDate(d.getDate() - EXIT_FEE_FREE_DAYS)
  return d.toISOString().slice(0, 10)
}

/** Rates as quoted to consumers — pence, VAT included. */
export interface QuotedRates { unitRateP: number; nightRateP?: number | null; standingChargeP: number }

/** One tariff the finder turned up. Costs are worked out locally, not trusted from the model. */
export interface TariffOption {
  supplier: string; tariffName: string; type: 'fixed' | 'variable'
  termMonths?: number | null; exitFeePerFuel?: number | null
  electricity?: QuotedRates | null; gas?: QuotedRates | null
  sourceUrl?: string | null; notes?: string | null
}

export interface TariffSearchResult {
  summary: string
  regionNote?: string | null
  options: TariffOption[]
  advice: string
  caveats: string[]
}

export interface TariffSearchCache {
  generatedAt: string; costUsd: number; searches: number
  result: TariffSearchResult | null; rawText: string | null
}

/** Annual cost of a quoted (VAT-inclusive) tariff at this property's own usage. */
export function quotedAnnualCost(rates: QuotedRates | null | undefined, usage: EnergyTariff | undefined): number | null {
  if (!rates || !usage?.annualUsageKwh) return null
  const twoRate = usage.nightUsageKwh != null && usage.nightUsageKwh > 0
  if (twoRate && rates.nightRateP == null) {
    // Single-rate quote for a two-rate meter: everything at the one rate.
    return ((usage.annualUsageKwh + (usage.nightUsageKwh ?? 0)) * rates.unitRateP + 365 * rates.standingChargeP) / 100
  }
  const night = twoRate ? (usage.nightUsageKwh ?? 0) * (rates.nightRateP ?? 0) : 0
  return (usage.annualUsageKwh * rates.unitRateP + night + 365 * rates.standingChargeP) / 100
}

export interface Property {
  id: string; label: string; owner: Owner; estimatedValue: number
  energy?: Partial<Record<Fuel, EnergyTariff>>
  /** First half of the postcode (e.g. NR21) — energy prices vary by region. */
  postcodeArea?: string
  tariffSearch?: TariffSearchCache | null
  isMainResidence?: boolean; isLet?: boolean; monthlyRent?: number
  purchasePrice?: number; purchaseDate?: string; stampDutyPaid?: number; improvementCosts?: number
}
/** A cost that lands once: a repair, an annual bill, a deposit. */
export interface OneOff {
  id: string; label: string; amount: number; owner: Owner
  /** The pay period it belongs to, keyed by the month of the payday that starts it (see payPeriod). */
  month: string
  /**
   * Due before the next payday, after this period's transfer has already gone
   * in, so joint ones need a top-up transfer now rather than a bigger one later.
   */
  topUp?: boolean
  propertyId?: string
  /** Paid from savings rather than income, so it doesn't reduce what's left to spend. */
  fromSavings?: boolean
  /** Which savings pot it comes out of, by owner and name (asset ids change each month). */
  savingsFrom?: { owner: Owner; label: string }
  /** Topped up, or paid from savings. */
  done?: boolean
  savingsDebit?: { owner: Owner; label: string; assetId: string; month: string; amount: number }
}
/** This month as YYYY-MM in local time (toISOString would flip a day early or late around midnight). */
export function monthKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
/** One-offs due in their owner's current pay period. */
export function oneOffsFor(data: BudgetData, now = new Date()): OneOff[] {
  return (data.oneOffs ?? []).filter(o => o.month === periodFor(data, o.owner, now).key)
}

export function paydayFor(data: BudgetData, owner: 'NIAMH' | 'RUPERT'): number | undefined {
  return (owner === 'NIAMH' ? data.paydayNiamh : data.paydayRupert) ?? data.payday
}

/**
 * The pay period that applies to someone's costs. Joint costs follow whoever
 * was paid most recently, since the joint transfer is only complete once
 * both have been paid.
 */
export function periodFor(data: BudgetData, owner: Owner, now = new Date()): PayPeriod {
  if (owner !== 'JOINT') return payPeriod(paydayFor(data, owner), now)
  const n = paydayFor(data, 'NIAMH'), r = paydayFor(data, 'RUPERT')
  if (!n || !r) return payPeriod(n ?? r, now)
  const pn = payPeriod(n, now), pr = payPeriod(r, now)
  return pn.start >= pr.start ? pn : pr
}

export interface PayPeriod {
  /** YYYY-MM of the payday that started this period (or the calendar month without a payday). */
  key: string; nextKey: string
  start: Date; next: Date
  byPayday: boolean
}

/** The stretch between one payday and the next, which is what a month's budget really covers. */
export function payPeriod(payday?: number, now = new Date()): PayPeriod {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (!payday || payday < 1 || payday > 31) {
    const start = new Date(today.getFullYear(), today.getMonth(), 1)
    const next = new Date(today.getFullYear(), today.getMonth() + 1, 1)
    return { key: monthKey(start), nextKey: monthKey(next), start, next, byPayday: false }
  }
  const y = today.getFullYear()
  let m = today.getMonth()
  if (payDateFor(payday, y, m) > today) m -= 1
  return {
    key: monthKey(new Date(y, m, 1)), nextKey: monthKey(new Date(y, m + 1, 1)),
    start: payDateFor(payday, y, m), next: payDateFor(payday, y, m + 1),
    byPayday: true,
  }
}
/**
 * What an insurance policy covers, beyond what its Budget bill holds
 * (amount, provider, cover, renewal date, auto-renew and home stay on the
 * bill). Kept against the bill's id, so the monthly cost lives in one place.
 */
export interface PolicyDetails {
  /** Overrides the type worked out from the bill's name (see insuranceKind). */
  kind?: string
  policyNumber?: string; policyholders?: string
  startDate?: string
  /** The yearly price, when known; paying monthly can cost more than this ÷ 12. */
  premiumAnnual?: number; paysMonthly?: boolean
  covers?: string[]; excluded?: string[]
  home?: {
    buildingsSum?: number; buildingsUnlimited?: boolean; contentsSum?: number; contentsUnlimited?: boolean
    accidentalDamage?: string; unoccupiedDays?: number
    excessCompulsory?: number; excessVoluntary?: number; escapeOfWaterExcess?: number
    secondHomeDeclared?: boolean
  }
  car?: {
    reg?: string; makeModel?: string; coverLevel?: string; mainDriver?: string; namedDrivers?: string
    ncdYears?: number; ncdProtected?: boolean; excessCompulsory?: number; excessVoluntary?: number; breakdown?: string
  }
  life?: { livesCovered?: string; sumAssured?: number; termEnd?: string; coverType?: string; inTrust?: boolean }
  /** Documents the details were read from. The files themselves are never kept. */
  readFrom?: { name: string; readAt: string }[]
  lastYearAnnual?: number
}

export interface SpendSnapshot { date: string; totalInc: number; totalExp: number; totalSav: number; jointRequired?: number; jointFirst?: number }
/** Birth month as YYYY-MM — stored rather than an age so it never goes stale. */
export interface Dependant { id: string; born: string; name?: string }
export type FinancialHealthStatus = 'strong' | 'solid' | 'attention' | 'at_risk'
export interface FinancialHealthResult {
  headline: string
  /** 0-100 overall health score. Optional so older cached results still render. */
  score?: number
  status: FinancialHealthStatus
  overview: string
  sections: { title: string; body: string; status?: FinancialHealthStatus }[]
  benchmarks: { metric: string; yours: string; typical: string; status: FinancialHealthStatus }[]
  strengths: string[]
  priorityActions: string[]
}
/** Cached AI health check — synced like everything else so it follows the account, not just the device. */
export interface FinancialHealthCache {
  hash: string; result: FinancialHealthResult | null; rawText: string | null; generatedAt: string
  costUsd: number; inputTokens: number; outputTokens: number
}
/** Running total across every check ever run on this account — the cache above only holds the latest. */
export interface FinancialHealthUsage { totalRuns: number; totalCostUsd: number }
export interface IsaRecord {
  id: string
  owner: Exclude<Owner, 'JOINT'>
  taxYear: number // calendar year in which the UK tax year starts
  recordedAt: string
  kind: 'total' | 'payment'
  pence: number
}
export type JointSplit = { mode: 'equal' | 'income' } | { mode: 'custom'; firstPercent: number }
export interface BudgetData { jointSplit?: JointSplit; childcarePlans?: IncomePlans; isaRecords?: IsaRecord[]; categories: Category[]; savingsHistory: SavingsSnapshot[]; spendHistory: SpendSnapshot[]; debts: Debt[]; savedAt: string; nameNiamh: string; nameRupert: string; nameJoint: string; financialHealth?: FinancialHealthCache | null; financialHealthUsage?: FinancialHealthUsage | null; bornNiamh?: string; bornRupert?: string; dependants?: Dependant[]; properties?: Property[]
  salaryTracking?: { NIAMH?: boolean; RUPERT?: boolean }
  /** Annual gross salary — optional, lets pension contributions be judged against the gross-based 8% minimum. */
  grossNiamh?: number; grossRupert?: number
  /** Day of the month take-home pay lands (1-31). Shared fallback from before paydays were per person. */
  payday?: number
  paydayNiamh?: number; paydayRupert?: number
  oneOffs?: OneOff[]
  /** Insurance details by Budget bill id. */
  policyDetails?: Record<string, PolicyDetails> }
export interface Totals { incN: number; incR: number; expN: number; expR: number; savN: number; savR: number; debtN: number; debtR: number; expJoint: number; savJoint: number; debtJoint: number; joint: ReturnType<typeof jointTransfers>; netN: number; netR: number; totalInc: number; totalExp: number; totalSav: number; totalDebt: number; net: number
  /** This month's one-offs counted in the totals above (any paid from savings are left out). */
  oneOff: number; oneOffJoint: number
  /** Joint one-offs due before payday: a top-up on top of the transfer already made. */
  oneOffTopUpJoint: number }

export function defaultBudgetData(): BudgetData {
  return {
    nameNiamh: '', nameRupert: '', nameJoint: '',
    savedAt: '', savingsHistory: [], spendHistory: [], debts: [],
    categories: [
      { key: 'inc_n', owner: 'NIAMH', type: 'INCOME', label: 'Income', items: [
        { id: 'inc_n_0', label: 'Salary / Wages', amount: 0, priority: 'NONE' },
      ]},
      { key: 'pers_n', owner: 'NIAMH', type: 'EXPENSE', label: 'Personal Spend', items: [
        { id: 'pers_n_0', label: 'Clothing', amount: 0, priority: 'DISCRETIONARY' },
        { id: 'pers_n_1', label: 'Personal Care', amount: 0, priority: 'DISCRETIONARY' },
      ]},
      { key: 'inc_r', owner: 'RUPERT', type: 'INCOME', label: 'Income', items: [
        { id: 'inc_r_0', label: 'Salary / Wages', amount: 0, priority: 'NONE' },
      ]},
      { key: 'pers_r', owner: 'RUPERT', type: 'EXPENSE', label: 'Personal Spend', items: [
        { id: 'pers_r_0', label: 'Clothing', amount: 0, priority: 'DISCRETIONARY' },
        { id: 'pers_r_1', label: 'Personal Care', amount: 0, priority: 'DISCRETIONARY' },
      ]},
      { key: 'house', owner: 'JOINT', type: 'EXPENSE', label: 'Accommodation', items: [
        { id: 'house_0', label: 'Mortgage / Rent', amount: 0, priority: 'NECESSITY' },
        { id: 'house_1', label: 'Council Tax', amount: 0, priority: 'NECESSITY' },
        { id: 'house_2', label: 'Water', amount: 0, priority: 'NECESSITY' },
        { id: 'house_3', label: 'Broadband', amount: 0, priority: 'NECESSITY' },
        { id: 'house_4', label: 'Insurance', amount: 0, priority: 'NECESSITY' },
      ]},
      { key: 'energy', owner: 'JOINT', type: 'EXPENSE', label: 'Energy', items: [
        { id: 'energy_0', label: 'Gas & Electricity', amount: 0, priority: 'NECESSITY' },
      ]},
      { key: 'food', owner: 'JOINT', type: 'EXPENSE', label: 'Food & Drink', items: [
        { id: 'food_0', label: 'Groceries', amount: 0, priority: 'NECESSITY' },
        { id: 'food_1', label: 'Eating Out', amount: 0, priority: 'DISCRETIONARY' },
      ]},
      { key: 'trans', owner: 'JOINT', type: 'EXPENSE', label: 'Transport', items: [
        { id: 'trans_0', label: 'Fuel', amount: 0, priority: 'NECESSITY' },
        { id: 'trans_1', label: 'Car Insurance', amount: 0, priority: 'NECESSITY' },
      ]},
      { key: 'subs', owner: 'JOINT', type: 'EXPENSE', label: 'Subscriptions', items: [
        { id: 'subs_0', label: 'Streaming', amount: 0, priority: 'DISCRETIONARY' },
      ]},
      { key: 'sav', owner: 'JOINT', type: 'SAVINGS', label: 'Savings', items: [
        { id: 'sav_0', label: 'Emergency Fund', amount: 0, priority: 'NONE' },
      ]},
    ]
  }
}

// Split the whole transfer once in pence. The second share gets the remainder.
export function jointTransfers(amount: number, incN: number, incR: number, rule: JointSplit = { mode: 'equal' }) {
  const n = Math.max(0, Math.round(incN * 100))
  const r = Math.max(0, Math.round(incR * 100))
  const fallback = rule.mode === 'income' && n + r === 0
  const custom = rule.mode === 'custom' && Number.isInteger(rule.firstPercent) && rule.firstPercent >= 0 && rule.firstPercent <= 100
  const [part, whole] = rule.mode === 'income' && !fallback ? [n, n + r]
    : rule.mode === 'custom' && custom ? [rule.firstPercent, 100] : [1, 2]
  const pence = Math.round(amount * 100)
  const first = Math.round(pence * part / whole)
  const percent = Math.round(10000 * part / whole)
  return { first: first / 100, second: (pence - first) / 100, fallback,
    firstPct: percent / 100, secondPct: (10000 - percent) / 100 }
}

export function transferMoney(amount: number) {
  return amount.toLocaleString('en-GB', { style: 'currency', currency: 'GBP', minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })
}

export function transferLabels(data: BudgetData, shares: { first: number; second: number }) {
  return `${data.nameNiamh || 'Person 1'} ${transferMoney(shares.first)} · ${data.nameRupert || 'Person 2'} ${transferMoney(shares.second)}`
}

/**
 * The month's totals. One-offs due this month count as spending unless paid
 * from savings; pass `{ oneOffs: false }` to exclude one-offs. Scheduled
 * bills still count in full only in their selected calendar months.
 */
export function calcTotals(budget: BudgetData, opts: { oneOffs?: boolean; now?: Date } = {}): Totals {
  const sum = (cats: Category[]) => cats.reduce((acc, c) => acc + c.items.reduce((a, i) => a + itemAmountForMonth(i, opts.now), 0), 0)
  const oneOffs = opts.oneOffs === false ? [] : oneOffsFor(budget, opts.now).filter(o => !o.fromSavings && o.amount > 0)
  const oneOffFor = (owner: Owner) => oneOffs.filter(o => o.owner === owner).reduce((a, o) => a + o.amount, 0)
  const incN = sum(budget.categories.filter(c => c.owner === 'NIAMH' && c.type === 'INCOME'))
  const incR = sum(budget.categories.filter(c => c.owner === 'RUPERT' && c.type === 'INCOME'))
  const expN = sum(budget.categories.filter(c => c.owner === 'NIAMH' && c.type === 'EXPENSE')) + oneOffFor('NIAMH')
  const expR = sum(budget.categories.filter(c => c.owner === 'RUPERT' && c.type === 'EXPENSE')) + oneOffFor('RUPERT')
  const savN = sum(budget.categories.filter(c => c.owner === 'NIAMH' && c.type === 'SAVINGS'))
  const savR = sum(budget.categories.filter(c => c.owner === 'RUPERT' && c.type === 'SAVINGS'))
  const debtN = budget.debts.filter(d => d.owner === 'NIAMH').reduce((a, d) => a + d.monthlyPayment, 0)
  const debtR = budget.debts.filter(d => d.owner === 'RUPERT').reduce((a, d) => a + d.monthlyPayment, 0)
  const debtJoint = budget.debts.filter(d => d.owner === 'JOINT').reduce((a, d) => a + d.monthlyPayment, 0)
  const oneOffJoint = oneOffFor('JOINT')
  const expJoint = sum(budget.categories.filter(c => c.owner === 'JOINT' && c.type === 'EXPENSE')) + oneOffJoint
  const savJoint = sum(budget.categories.filter(c => c.owner === 'JOINT' && c.type === 'SAVINGS'))
  const joint = jointTransfers(expJoint + savJoint + debtJoint, incN, incR, budget.jointSplit)
  const totalInc = incN + incR
  const totalDebt = debtN + debtR + debtJoint
  const totalExp = expN + expR + expJoint + totalDebt
  const totalSav = savN + savR + savJoint
  return {
    incN, incR, expN, expR, savN, savR, debtN, debtR,
    expJoint, savJoint, debtJoint,
    joint,
    netN: incN - expN - savN - debtN - joint.first,
    netR: incR - expR - savR - debtR - joint.second,
    totalInc, totalExp, totalSav, totalDebt,
    net: totalInc - totalExp - totalSav,
    oneOff: oneOffs.reduce((a, o) => a + o.amount, 0), oneOffJoint,
    oneOffTopUpJoint: oneOffs.filter(o => o.owner === 'JOINT' && o.topUp).reduce((a, o) => a + o.amount, 0),
  }
}

/** Count label that stays grammatical: 1 item, 2 items. */
export function plural(n: number, singular: string, pluralForm = singular + 's') {
  return `${n} ${n === 1 ? singular : pluralForm}`
}

/** Nearest whole pound, after rounding to pennies so float noise cannot flip the pound. */
export function roundPounds(n: number): number {
  const sign = n < 0 ? -1 : 1
  const pennies = Math.round(Math.abs(n) * 100)
  return sign * Math.round(pennies / 100)
}

const gbpWhole = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 })

/** Shared whole-pound display. The same amount always reads the same on every screen. */
export const fmt = (n: number) => gbpWhole.format(roundPounds(n))

/** Display budget costs and funding in whole pounds, rounding the amount up.
 * Normalize to pennies first so floating-point noise cannot add an extra pound.
 * This is display-only: stored amounts and calculations retain their precision.
 */
export const fmtBudget = (n: number) => {
  const pounds = Math.ceil(Math.round(Math.abs(n) * 100) / 100)
  return fmt(n < 0 ? -pounds : pounds)
}

/** Round each displayed figure first so a shown difference matches the shown parts. */
export function displayedNet(minuend: number, subtrahend: number): number {
  return roundPounds(minuend) - roundPounds(subtrahend)
}

/** Whole-pound shares that add up to the displayed total. */
export function displayedShares(total: number, first: number, second: number) {
  const shownTotal = roundPounds(total)
  const shownFirst = roundPounds(first)
  return { total: shownTotal, first: shownFirst, second: shownTotal - shownFirst }
}
export type TabFilter = 'ALL' | 'NIAMH' | 'RUPERT' | 'JOINT' | `property:${string}`

export function effectiveRate(d: Debt): number {
  return d.isZeroPercent ? 0 : (Number(d.interestRate) || 0)
}

/** Per-property rollup: equity, LTV and everything it costs each month. */
export function propertySummaries(data: BudgetData) {
  return (data.properties ?? []).map(p => {
    const debts = data.debts.filter(d => d.propertyId === p.id)
    const items = data.categories
      .filter(c => c.type === 'EXPENSE')
      .flatMap(c => c.items.filter(i => i.propertyId === p.id).map(i => ({ ...i, category: c.label, catKey: c.key, owner: c.owner })))
    const mortgageBalance = debts.reduce((a, d) => a + d.currentBalance, 0)
    const mortgagePayment = debts.reduce((a, d) => a + d.monthlyPayment, 0)
    const runningCosts = items.reduce((a, i) => a + itemAmountForMonth(i), 0)
    const energyAnnual = (['electricity', 'gas'] as Fuel[])
      .map(f => tariffAnnualCost(p.energy?.[f]))
      .filter((c): c is number => c != null)
    const energyAnnualCost = energyAnnual.length > 0 ? energyAnnual.reduce((a, c) => a + c, 0) : null
    return {
      property: p, debts, items,
      mortgageBalance, mortgagePayment, runningCosts, energyAnnualCost,
      monthlyTotal: mortgagePayment + runningCosts,
      equity: p.estimatedValue - mortgageBalance,
      ltvPct: p.estimatedValue > 0 ? (mortgageBalance / p.estimatedValue) * 100 : null,
    }
  })
}

/**
 * Value minus everything owed. Debt balances are subtracted in full, not just
 * mortgages — a credit card balance is as much a liability as a mortgage.
 */
export function netWorth(data: BudgetData, today = new Date().toISOString().slice(0, 7)) {
  const current = data.savingsHistory.filter(s => s.date.slice(0, 7) === today).flatMap(s => Array.isArray(s.assets) ? s.assets : [])
  const liquid = current.filter(a => a.type !== 'PENSION').reduce((a, i) => a + (i.amount || 0), 0)
  const pensions = current.filter(a => a.type === 'PENSION').reduce((a, i) => a + (i.amount || 0), 0)
  const property = (data.properties ?? []).reduce((a, p) => a + (p.estimatedValue || 0), 0)
  const debts = data.debts.reduce((a, d) => a + (d.currentBalance || 0), 0)
  return { liquid, pensions, property, debts, total: liquid + pensions + property - debts }
}

/**
 * How household costs actually break down, accounting for costs one person
 * pays alone on the household's behalf. `jointPot` uses the chosen split; `sharedByN`/`sharedByR` are borne entirely by that person.
 */
export function householdCostSplit(budget: BudgetData, totals: Totals) {
  const sharedFor = (owner: Owner) => {
    const fromItems = budget.categories
      .filter(c => c.owner === owner && c.type === 'EXPENSE')
      .reduce((a, c) => a + c.items.filter(i => i.sharedContribution).reduce((b, i) => b + itemAmountForMonth(i), 0), 0)
    const fromDebts = budget.debts
      .filter(d => d.owner === owner && d.sharedContribution)
      .reduce((a, d) => a + d.monthlyPayment, 0)
    return fromItems + fromDebts
  }
  const jointPot = totals.expJoint + totals.savJoint + totals.debtJoint
  const sharedByN = sharedFor('NIAMH')
  const sharedByR = sharedFor('RUPERT')
  return {
    jointPot,
    sharedByN,
    sharedByR,
    householdTotal: jointPot + sharedByN + sharedByR,
    // What each person actually puts towards the household.
    contributionN: totals.joint.first + sharedByN,
    contributionR: totals.joint.second + sharedByR,
  }
}

/** Months to clear a balance at a given APR, or null if the payment never clears it. */
export function monthsToClear(balance: number, payment: number, annualRate: number): number | null {
  if (balance <= 0) return 0
  if (payment <= 0) return null
  const r = annualRate / 100 / 12
  if (r <= 0) return Math.ceil(balance / payment)
  if (payment <= balance * r) return null // payment doesn't even cover the interest
  return Math.ceil(-Math.log(1 - (balance * r) / payment) / Math.log(1 + r))
}

export function isMortgage(d: Debt): boolean {
  return d.type === 'MORTGAGE'
}

/**
 * Month-by-month payoff, so a 0% deal correctly switches to its follow-on
 * rate when it ends. `months` is null when the payment never clears the
 * balance (it doesn't cover the interest). `interestAfterZeroEnds` is the
 * balance still owed when a 0% period ends, if any.
 */
export function debtPayoff(d: Debt): { months: number | null; interest: number; balanceWhenZeroEnds: number | null } {
  let balance = d.currentBalance
  if (balance <= 0) return { months: 0, interest: 0, balanceWhenZeroEnds: null }
  const payment = d.monthlyPayment
  if (payment <= 0) return { months: null, interest: 0, balanceWhenZeroEnds: null }
  const followOnRate = (Number(d.interestRate) || 0) / 100 / 12
  let zeroMonths = 0
  if (d.isZeroPercent) {
    const days = d.zeroPercentExpiryDate ? daysUntil(d.zeroPercentExpiryDate.length === 7 ? `${d.zeroPercentExpiryDate}-01` : d.zeroPercentExpiryDate) : NaN
    // No end date recorded: treat it as 0% throughout rather than guess.
    zeroMonths = isNaN(days) ? Infinity : Math.max(0, Math.floor(days / 30.44))
  }
  let interest = 0
  let balanceWhenZeroEnds: number | null = null
  for (let m = 1; m <= 1200; m++) {
    const r = m <= zeroMonths ? 0 : followOnRate
    if (m === zeroMonths + 1 && d.isZeroPercent && zeroMonths !== Infinity) balanceWhenZeroEnds = balance
    const monthInterest = balance * r
    if (r > 0 && payment <= monthInterest) return { months: null, interest, balanceWhenZeroEnds }
    interest += monthInterest
    balance = balance + monthInterest - payment
    if (balance <= 0.005) return { months: m, interest, balanceWhenZeroEnds }
  }
  return { months: null, interest, balanceWhenZeroEnds }
}

/** Whole months since a YYYY-MM birth month, or null if unset/malformed. */
export function ageInMonths(born: string | undefined): number | null {
  if (!born) return null
  const m = /^(\d{4})-(\d{2})$/.exec(born)
  if (!m) return null
  const now = new Date()
  const months = (now.getFullYear() - Number(m[1])) * 12 + (now.getMonth() + 1 - Number(m[2]))
  return months >= 0 ? months : null
}

export function ageInYears(born: string | undefined): number | null {
  const months = ageInMonths(born)
  return months == null ? null : Math.floor(months / 12)
}

/** Whole days until a renewal date. Negative once the date has passed. */
export function daysUntil(dateStr: string): number {
  const target = new Date(dateStr)
  if (isNaN(target.getTime())) return NaN
  const startOfToday = new Date()
  startOfToday.setHours(0, 0, 0, 0)
  target.setHours(0, 0, 0, 0)
  return Math.round((target.getTime() - startOfToday.getTime()) / 86400000)
}

/** Every expense line carrying a renewal date, plus fixed energy deals ending, soonest first. */
export function upcomingRenewals(data: BudgetData) {
  const energy = (data.properties ?? []).flatMap(p => (['electricity', 'gas'] as Fuel[]).flatMap(fuel => {
    const t = p.energy?.[fuel]
    if (!t?.fixed || !t.fixedUntil) return []
    const annual = tariffAnnualCost(t)
    return [{
      id: `${p.id}:${fuel}`,
      label: `${fuel === 'gas' ? 'Gas' : 'Electricity'} fixed deal ends`,
      amount: annual != null ? Math.round(annual / 12) : 0,
      category: p.label,
      owner: p.owner,
      date: t.fixedUntil,
      days: daysUntil(t.fixedUntil),
      provider: t.supplier,
      coverAmount: undefined as number | undefined,
      autoRenews: undefined as boolean | undefined,
      isInsurance: false,
      isEnergy: true,
      exitFeeFreeFrom: exitFeeFreeFrom(t),
    }]
  }))
  return data.categories
    .filter(c => c.type === 'EXPENSE')
    .flatMap(c => c.items
      .filter(i => i.renewalDate)
      .map(i => ({
        id: i.id,
        label: i.label,
        amount: itemAmountForMonth(i),
        category: c.label,
        owner: c.owner,
        date: i.renewalDate!,
        days: daysUntil(i.renewalDate!),
        provider: i.insuranceProvider,
        coverAmount: i.insuranceCoverAmount,
        autoRenews: i.autoRenews,
        isInsurance: isInsuranceItem(i.label),
        isEnergy: false,
        exitFeeFreeFrom: null as string | null,
      })))
    .concat(energy)
    .filter(r => !isNaN(r.days))
    .sort((a, b) => a.days - b.days)
}

/** How far ahead of the fee-free window a reminder appears, and how long it lingers after a deal ends. */
export const SWITCH_REMINDER_LEAD_DAYS = 14
export const SWITCH_REMINDER_AFTER_END_DAYS = 60

export type SwitchReminderStatus = 'upcoming' | 'open' | 'ended'

/**
 * Fixed energy deals worth acting on now: the exit-fee-free window is about
 * to open, is open, or the deal has recently ended (and the supply has likely
 * rolled onto a pricier variable rate). One entry per property and status.
 */
export function energySwitchReminders(data: BudgetData) {
  const out: { propertyId: string; propertyLabel: string; status: SwitchReminderStatus; fuels: Fuel[]; freeFrom: string; fixedUntil: string; daysToFree: number; daysToEnd: number }[] = []
  for (const p of data.properties ?? []) {
    for (const fuel of ['electricity', 'gas'] as Fuel[]) {
      const t = p.energy?.[fuel]
      if (!t?.fixed || !t.fixedUntil) continue
      const freeFrom = exitFeeFreeFrom(t)
      if (!freeFrom) continue
      const daysToFree = daysUntil(freeFrom)
      const daysToEnd = daysUntil(t.fixedUntil)
      const status: SwitchReminderStatus | null =
        daysToEnd < 0 ? (daysToEnd >= -SWITCH_REMINDER_AFTER_END_DAYS ? 'ended' : null)
        : daysToFree <= 0 ? 'open'
        : daysToFree <= SWITCH_REMINDER_LEAD_DAYS ? 'upcoming'
        : null
      if (!status) continue
      const same = out.find(r => r.propertyId === p.id && r.status === status && r.fixedUntil === t.fixedUntil)
      if (same) same.fuels.push(fuel)
      else out.push({ propertyId: p.id, propertyLabel: p.label, status, fuels: [fuel], freeFrom, fixedUntil: t.fixedUntil, daysToFree, daysToEnd })
    }
  }
  const rank = { ended: 0, open: 1, upcoming: 2 }
  return out.sort((a, b) => rank[a.status] - rank[b.status] || a.daysToEnd - b.daysToEnd)
}

/** Easter Sunday (Gregorian), for the Good Friday and Easter Monday bank holidays. */
function easterSunday(year: number): Date {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31) - 1
  return new Date(year, month, ((h + l - 7 * m + 114) % 31) + 1)
}

const ymd = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`

/**
 * England & Wales bank holidays for a year, as y-m-d keys. Covers the regular
 * pattern including weekend substitutes; one-off extra days (coronations,
 * jubilees) aren't predictable and are left out.
 */
const bankHolidayCache = new Map<number, Set<string>>()
export function ukBankHolidays(year: number): Set<string> {
  const cached = bankHolidayCache.get(year)
  if (cached) return cached
  const days: Date[] = []
  const firstMonday = (month: number) => { const d = new Date(year, month, 1); d.setDate(1 + ((8 - d.getDay()) % 7)); return d }
  const lastMonday = (month: number) => { const d = new Date(year, month + 1, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d }
  // New Year's Day, moved to Monday if it falls at the weekend.
  const ny = new Date(year, 0, 1)
  if (ny.getDay() === 6) ny.setDate(3); else if (ny.getDay() === 0) ny.setDate(2)
  days.push(ny)
  const easter = easterSunday(year)
  days.push(new Date(year, easter.getMonth(), easter.getDate() - 2), new Date(year, easter.getMonth(), easter.getDate() + 1))
  days.push(firstMonday(4), lastMonday(4), lastMonday(7))
  // Christmas and Boxing Day, with substitutes when either is at the weekend.
  const xmasDow = new Date(year, 11, 25).getDay()
  if (xmasDow === 5) days.push(new Date(year, 11, 25), new Date(year, 11, 28))      // Fri, Sat → Mon
  else if (xmasDow === 6) days.push(new Date(year, 11, 27), new Date(year, 11, 28)) // Sat, Sun → Mon, Tue
  else if (xmasDow === 0) days.push(new Date(year, 11, 26), new Date(year, 11, 27)) // Sun, Mon → Mon, Tue
  else days.push(new Date(year, 11, 25), new Date(year, 11, 26))
  const set = new Set(days.map(ymd))
  bankHolidayCache.set(year, set)
  return set
}

export function isWorkingDay(d: Date): boolean {
  const dow = d.getDay()
  return dow !== 0 && dow !== 6 && !ukBankHolidays(d.getFullYear()).has(ymd(d))
}

/**
 * The actual pay date in a given month: the payday clamped to the month's
 * length, moved back to the last working day before it when it lands on a
 * weekend or bank holiday.
 */
export function payDateFor(payday: number, year: number, month: number): Date {
  const d = new Date(year, month, Math.min(payday, new Date(year, month + 1, 0).getDate()))
  while (!isWorkingDay(d)) d.setDate(d.getDate() - 1)
  return d
}

/** Whole days until the next pay date, or null when no payday is set. */
export function daysToPayday(payday: number | undefined, now = new Date()): number | null {
  return nextPayday(payday, now)?.days ?? null
}

/** The next pay date on or after today, with how many days away it is. */
export function nextPayday(payday: number | undefined, now = new Date()): { date: Date; days: number } | null {
  if (!payday || payday < 1 || payday > 31) return null
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  let next = payDateFor(payday, today.getFullYear(), today.getMonth())
  if (next < today) next = payDateFor(payday, today.getFullYear(), today.getMonth() + 1)
  return { date: next, days: Math.round((next.getTime() - today.getTime()) / 86400000) }
}

export function isFirstRun(data: BudgetData): boolean {
  return !data.nameNiamh && !data.nameRupert
}

/**
 * The monthly payment that clears a debt in `months`, allowing for interest
 * and any 0% period ending on the way. Rounded up to the pound.
 */
export function paymentToClear(d: Debt, months: number): { payment: number; interest: number } | null {
  if (d.currentBalance <= 0 || months < 1) return null
  const clears = (p: number) => { const r = debtPayoff({ ...d, monthlyPayment: p }); return r.months != null && r.months <= months }
  let lo = 0, hi = d.currentBalance * 2 + 1
  if (!clears(hi)) return null
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (clears(mid)) hi = mid; else lo = mid }
  const payment = Math.ceil(hi)
  return { payment, interest: debtPayoff({ ...d, monthlyPayment: payment }).interest }
}

export function getOrCopySnapshot(b: BudgetData, owner: Owner, date: string) {
  const existing = b.savingsHistory.find(s => s.owner === owner && s.date.slice(0, 7) === date.slice(0, 7))
  if (existing) return existing
  const prev = b.savingsHistory
    .filter(s => s.owner === owner && s.date.slice(0, 7) < date.slice(0, 7))
    .sort((a, z) => z.date.localeCompare(a.date))[0]
  if (prev && Array.isArray(prev.assets)) {
    return { date, owner, assets: prev.assets.map(a => ({ ...a, id: crypto.randomUUID() })) }
  }
  return { date, owner, assets: [] }
}

export function toggleOneOff(b: BudgetData, id: string, done: boolean, date = new Date().toISOString().slice(0, 10)): BudgetData {
  const cost = b.oneOffs?.find(o => o.id === id)
  if (!cost || !!cost.done === done) return b

  // Older payments have no record of how much was actually taken.
  const debit = cost.savingsDebit
  const source = done ? (cost.fromSavings ? cost.savingsFrom : undefined) : debit
  let savingsHistory = b.savingsHistory
  let savingsDebit: OneOff['savingsDebit']
  if (source) {
    const month = date.slice(0, 7)
    const snap = getOrCopySnapshot(b, source.owner, date)
    const asset = snap.assets.find(a => !done && debit?.month === month
      ? a.id === debit.assetId : a.label === source.label)
    if (asset) {
      const amount = done ? Math.max(0, Math.min(asset.amount, cost.amount)) : debit!.amount
      if (done) savingsDebit = { owner: source.owner, label: asset.label, assetId: asset.id, month, amount }
      if (amount > 0) {
        const assets = snap.assets.map(a => a !== asset ? a : { ...a, amount: a.amount + (done ? -amount : amount) })
        savingsHistory = [...savingsHistory.filter(s => s.owner !== source.owner || s.date.slice(0, 7) !== month),
          { ...snap, assets }].sort((a, z) => a.date.localeCompare(z.date))
      }
    }
  }
  return { ...b, savingsHistory, oneOffs: b.oneOffs?.map(o => o !== cost ? o : { ...o, done: done || undefined, savingsDebit }) }
}
