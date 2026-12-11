export const incomeLimit = 10_000_000
export const incomeFields = ['taxableYtd', 'regularPay', 'remainingPays', 'bonus', 'extraPay', 'nurserySacrifice', 'otherIncome', 'pensionNet', 'giftAidNet', 'grossRelief'] as const
export type IncomeField = typeof incomeFields[number]
export type IncomePlan = Partial<Record<IncomeField, string>> & { payDate?: string }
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
  const headroom = incomeLimit - adjusted
  const headroomBeforeBonus = headroom + bonus
  return { income, relief, adjusted, headroom, headroomBeforeBonus, nursery,
    bonusTakesOver: bonus > 0 && headroomBeforeBonus >= 0 && headroom < 0 }
}

const calendarMonths = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
function printedMonth(name: string) {
  return calendarMonths.findIndex(month => month.toLowerCase() === name.toLowerCase() || month.slice(0, 3).toLowerCase() === name.toLowerCase()) + 1
}

// Only propose explicit, unambiguous cumulative taxable pay and pay dates.
function scanPayslip(text: string) {
  const candidates = new Set<string>()
  const dates = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:taxable (?:pay|gross)\s+(?:to date|(?:year[ -]to[ -]date)|ytd)|(?:ytd|year[ -]to[ -]date)\s+taxable (?:pay|gross)|taxable (?:pay|gross)\s*\((?:ytd|to date)\))\s*[:£\s]*([\d,]+\.\d{2})\s*$/i)
    const amount = match?.[1].replace(/,/g, '')
    if (amount && toPence(amount) != null) candidates.add(amount)
    const dateLine = line.replace(/^\s*your take[ -]home pay is\s+(?:£|GBP)\s*[\d,]+\s*\.\s*\d{2}\s+for\s+/i, 'Pay date ')
    const label = dateLine.match(/\b(?:pay(?:ment)?\s+date|date\s+(?:paid|of\s+payment))\s*:?\s*((?:\d{4}-\d{2}-\d{2}|\d{1,2}\s*[/.\-]\s*\d{1,2}\s*[/.\-]\s*(?:\d{4}|\d{2})|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+\s+\d{4}))(?!\d)/i)?.[1]
    if (!label) continue
    const isoDate = label.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    const numeric = label.match(/^(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4}|\d{2})$/)
    const named = label.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})$/i)
    const day = isoDate?.[3] ?? numeric?.[1] ?? named?.[1]
    const month = isoDate?.[2] ?? numeric?.[2] ?? (named && String(printedMonth(named[2])))
    const year = isoDate?.[1] ?? numeric?.[3] ?? named?.[3]
    if (day && month && year) {
      const iso = (year.length === 2 ? '20' + year : year) + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0')
      const parsed = new Date(iso + 'T12:00:00Z')
      if (Number.isFinite(+parsed) && parsed.toISOString().startsWith(iso)) dates.add(iso)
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
  for (const line of text.split(/\r?\n/)) {
    const label = line.match(/^\s*(?:pay(?:ment)? (?:period|month)|payslip for)\s*:?\s*([A-Za-z]+)\s+(\d{4})\s*$/i)
    const month = label && printedMonth(label[1])
    if (label && month) months.add(label[2] + '-' + String(month).padStart(2, '0'))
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
