export const incomeLimit = 10_000_000
export const incomeFields = ['taxableYtd', 'regularPay', 'remainingPays', 'bonus', 'extraPay', 'nurserySacrifice', 'otherIncome', 'pensionNet', 'giftAidNet', 'grossRelief'] as const
export type IncomeField = typeof incomeFields[number]
export type IncomePlan = Partial<Record<IncomeField, string>> & {
  bonusDeadline?: string
  bonusBuffer?: string
  eligibleBonus?: string
  payDate?: string
  checkedThrough?: string
  /** Whether taxable pay to date came from a payslip sync/import or a typed multi-job total. */
  ytdSource?: 'payslip' | 'typed'
  /** Payslip month a deliberate regular-pay edit was made against. */
  regularPayEditedAgainst?: string
  /** Payslip month a deliberate remaining-paydays edit was made against. */
  remainingPaysEditedAgainst?: string
}
export type Parent = 'NIAMH' | 'RUPERT'
export type IncomePlans = Partial<Record<Parent, Record<number, IncomePlan>>>

export function toPence(value: string) {
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(value)) return null
  return Math.round(Number(value) * 100)
}

export function projectIncome(plan: IncomePlan) {
  const count = plan.remainingPays ?? ''
  if (!/^\d{1,3}$/.test(count) || Number(count) > 366) return null
  const ytd = toPence(plan.taxableYtd ?? '')
  const regular = toPence(Number(count) === 0 ? '0' : plan.regularPay ?? '')
  const bonus = toPence(plan.bonus || '0')
  const extra = toPence(plan.extraPay || '0')
  const nursery = toPence(plan.nurserySacrifice || '0')
  const other = toPence(plan.otherIncome || '0')
  const pension = toPence(plan.pensionNet || '0')
  const giftAid = toPence(plan.giftAidNet || '0')
  const gross = toPence(plan.grossRelief || '0')
  if (ytd == null || regular == null || bonus == null || extra == null || nursery == null || other == null || pension == null || giftAid == null || gross == null) return null
  const futurePay = regular * Number(count) + extra
  if (nursery > futurePay) return null
  const income = ytd + futurePay - nursery + bonus + other
  const relief = (pension + giftAid) * 1.25 + gross
  const adjusted = income - relief
  if (adjusted < 0) return null
  const headroom = incomeLimit - adjusted
  const headroomBeforeBonus = headroom + bonus
  return { income, relief, adjusted, headroom, headroomBeforeBonus, nursery,
    bonusTakesOver: bonus > 0 && headroomBeforeBonus >= 0 && headroom < 0 }
}

const calendarMonths = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
function printedMonth(name: string) {
  const clean = name.replace(/\.$/, '').toLowerCase()
  if (clean === 'sept') return 9
  return calendarMonths.findIndex(month => month.toLowerCase() === clean || month.slice(0, 3).toLowerCase() === clean) + 1
}

const datePattern = '(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}\\s*[/.-]\\s*\\d{1,2}\\s*[/.-]\\s*(?:\\d{4}|\\d{2})|\\d{1,2}(?:st|nd|rd|th)?(?:\\s+|\\s*[/.-]\\s*)[A-Za-z]{3,9}\\.?(?:\\s+|\\s*[/.-]\\s*)(?:\\d{4}|\\d{2}))'
const singleDateRe = new RegExp(datePattern + '(?!\\d)', 'gi')
const payDateLabelRe = /\b(?:payslip\s+date|pay(?:ment)?\s+date|date\s+(?:paid|of\s+payment)|process(?:ing)?\s+date|tax\s+date)\b/i
const otherDateLabelRe = /\b(?!payslip\b|pay(?:ment)?\b|process(?:ing)?\b|tax\b)[a-z]+\s+date\b/i

function parsePrintedDate(raw: string): string | null {
  const trimmed = raw.trim()
  const isoDate = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const numeric = trimmed.match(/^(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4}|\d{2})$/)
  const named = trimmed.match(/^(\d{1,2})(?:st|nd|rd|th)?(?:\s+|\s*[/.\-]\s*)([A-Za-z]{3,9}\.?)(?:\s+|\s*[/.\-]\s*)(\d{4}|\d{2})$/i)
  const day = isoDate?.[3] ?? numeric?.[1] ?? named?.[1]
  const monthNum = named ? printedMonth(named[2]) : Number(isoDate?.[2] ?? numeric?.[2] ?? 0)
  const year = isoDate?.[1] ?? numeric?.[3] ?? named?.[3]
  if (!day || !monthNum || monthNum < 1 || monthNum > 12 || !year) return null
  const iso = (year.length === 2 ? '20' + year : year) + '-' + String(monthNum).padStart(2, '0') + '-' + day.padStart(2, '0')
  const parsed = new Date(iso + 'T12:00:00Z')
  return Number.isFinite(+parsed) && parsed.toISOString().startsWith(iso) ? iso : null
}

// Only propose explicit, unambiguous cumulative taxable pay and pay dates.
function scanPayslip(text: string) {
  const candidates = new Set<string>()
  const dates = new Set<string>()
  const lines = text.split(/\r?\n/)
  const inlineDateRe = new RegExp('\\b(?:payslip\\s+date|pay(?:ment)?\\s+date|date\\s+(?:paid|of\\s+payment)|process(?:ing)?\\s+date|tax\\s+date)\\s*:?\\s*(' + datePattern + ')(?!\\d)', 'i')

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const match = line.match(/(?:^|\s)(?:taxable (?:pay|gross)\s+(?:to date|(?:year[ -]to[ -]date)|ytd)|(?:ytd|year[ -]to[ -]date)\s+taxable (?:pay|gross)|taxable (?:pay|gross)\s*\((?:ytd|to date)\))\s*[:£\s]*([\d,]+\.\d{2})\s*$/i)
    const amount = match?.[1].replace(/,/g, '')
    if (amount && toPence(amount) != null) candidates.add(amount)
    const dateLine = line.replace(/^\s*your take[ -]home pay is\s+(?:£|GBP)\s*[\d,]+\s*\.\s*\d{2}\s+for\s+/i, 'Pay date ')
    const label = dateLine.match(inlineDateRe)?.[1]
    if (label) {
      const iso = parsePrintedDate(label)
      if (iso) dates.add(iso)
      continue
    }
    if (payDateLabelRe.test(dateLine) && !otherDateLabelRe.test(dateLine) && !(dateLine.match(singleDateRe)?.length)) {
      const nextLine = lines[i + 1] ?? ''
      const nextMatches = Array.from(nextLine.matchAll(singleDateRe), m => m[0])
      if (nextMatches.length === 1) {
        const iso = parsePrintedDate(nextMatches[0])
        if (iso) dates.add(iso)
      }
    }
  }
  return { amount: candidates.size === 1 ? Array.from(candidates)[0] : '', dates }
}

export function payslipTaxFields(text: string) {
  const { amount, dates } = scanPayslip(text)
  return { amount, date: dates.size === 1 ? Array.from(dates)[0] : '' }
}

export function payslipPayMonth(text: string) {
  const { dates } = scanPayslip(text)
  const months = new Set(Array.from(dates, date => date.slice(0, 7)))
  if (months.size) return months.size === 1 ? Array.from(months)[0] : ''
  const periodEndRe = new RegExp('\\b(?:pay\\s+)?period\\s+end(?:ing)?\\s*:?\\s*(' + datePattern + ')(?!\\d)', 'i')
  for (const line of text.split(/\r?\n/)) {
    const namedPeriod = line.match(/^\s*(?:pay(?:ment)? (?:period|month)|payslip(?:\s+for|\s*[-–:])|monthly payslip\s*:?)\s*:?\s*([A-Za-z]{3,9}\.?)\s+(\d{4})\s*$/i)
    if (namedPeriod) {
      const m = printedMonth(namedPeriod[1])
      if (m) months.add(namedPeriod[2] + '-' + String(m).padStart(2, '0'))
      continue
    }
    const numericPeriod = line.match(/^\s*(?:pay(?:ment)? (?:period|month)|payslip for)\s*:?\s*(?:(\d{4})-(0[1-9]|1[0-2])|(0?[1-9]|1[0-2])\s*\/\s*(\d{4}))\s*$/i)
    if (numericPeriod) {
      const y = numericPeriod[1] ?? numericPeriod[4]
      const m = numericPeriod[2] ?? numericPeriod[3].padStart(2, '0')
      months.add(`${y}-${m}`)
      continue
    }
    const endMatch = line.match(periodEndRe)?.[1]
    if (endMatch) {
      const iso = parsePrintedDate(endMatch)
      if (iso) months.add(iso.slice(0, 7))
    }
  }
  return months.size === 1 ? Array.from(months)[0] : ''
}

export function incomeThresholdEffects(adjustedPence: number) {
  const standardAllowance = 1_257_000
  const allowanceReduction = Math.min(standardAllowance, Math.max(0, (adjustedPence - incomeLimit) / 2))
  return {
    childcareOverLimit: adjustedPence > incomeLimit,
    allowanceReduction,
    allowanceRemaining: standardAllowance - allowanceReduction,
    childBenefitChargePercent: Math.min(100, Math.max(0, Math.floor((adjustedPence - 6_000_000) / 20_000))),
  }
}

/** Compare confirmed monthly records only. April needs exact pay dates to assign a tax year. */
export function previousBonuses(
  taxYear: number,
  paidThrough: string,
  slips: { month: string; amounts: { bonus?: number } }[],
) {
  const end = (taxYear + 1) + '-03'
  const month = paidThrough.slice(0, 7)
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < taxYear + '-04' || month > end) return []
  const past = (value: string) => (Number(value.slice(0, 4)) - 1) + value.slice(4)
  const totals = new Map<string, number>()
  for (const slip of slips) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(slip.month) || slip.month.endsWith('-04')) continue
    const amount = slip.amounts.bonus
    if (slip.month <= past(month) || slip.month > past(end) || amount == null || !Number.isFinite(amount) || amount <= 0) continue
    totals.set(slip.month, (totals.get(slip.month) ?? 0) + Math.round(amount * 100))
  }
  return Array.from(totals, ([month, pence]) => ({ month, pence })).sort((a, b) => a.month.localeCompare(b.month))
}

/** Model one election against the annual forecast, which already includes the whole bonus.
 * Work in pence and round any fractional penny of required sacrifice upwards. */
export function bonusSplit(plan: IncomePlan, projection: ReturnType<typeof projectIncome>) {
  const bonus = toPence(plan.bonus ?? '')
  const buffer = toPence(plan.bonusBuffer || '0')
  const eligible = plan.eligibleBonus ? toPence(plan.eligibleBonus) : bonus
  if (buffer == null || buffer >= incomeLimit) return { error: 'Enter a margin from £0 to £99,999.99.' }
  if (bonus == null || !bonus || !projection) return null
  if (eligible == null || eligible > bonus) return { error: 'The eligible amount must be between £0 and the expected bonus total.' }
  const target = incomeLimit - buffer
  const required = Math.max(0, Math.ceil(projection.adjusted - target))
  const pension = Math.min(eligible, required)
  const after = projection.adjusted - pension
  return { bonus, target, pension, cash: bonus - pension, after, shortfall: required - pension }
}

export function electionTiming(deadline: string | undefined, year: number, today: string) {
  if (today > (year + 1) + '-04-05') return 'closed'
  if (!deadline) return 'unknown'
  const date = new Date(deadline + 'T12:00:00Z')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || !Number.isFinite(+date) ||
      date.toISOString().slice(0,10) !== deadline || deadline > (year + 1) + '-04-05') return 'invalid'
  return today === deadline ? 'today' : today > deadline ? 'past' : 'upcoming'
}
