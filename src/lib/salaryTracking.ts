import type { BudgetData, LineItem } from './models'
import { projectIncome, type Parent } from './childcareIncome'
import { deriveTaxYearPlan } from './payslipHistory'
import { ukTaxYear } from './advisor'

export const people = ['NIAMH', 'RUPERT'] as const

export function personName(data: BudgetData, owner: Parent) {
  return owner === 'NIAMH' ? data.nameNiamh || 'Person 1' : data.nameRupert || 'Person 2'
}

export function salaryCandidates(data: BudgetData, owner: Parent) {
  return data.categories.flatMap(c => c.owner !== owner || c.type !== 'INCOME' ? [] :
    c.items.filter(item => !/\binterest\b/i.test(item.label)).map(item => ({ catKey: c.key, item })))
}

export function isSalary(item: LineItem) {
  return item.salaryEntry ?? (!!item.payslips?.length || /\b(salary|salaries|wages?|payroll|net pay|take[ -]home pay)\b/i.test(item.label))
}

export function trackingEnabled(data: BudgetData, owner: Parent) {
  return data.salaryTracking?.[owner] ?? (salaryCandidates(data, owner).some(({item}) => !!item.payslips?.length)
    || Object.keys(data.childcarePlans?.[owner] ?? {}).length > 0)
}

export function salaries(data: BudgetData, owner: Parent) {
  return trackingEnabled(data, owner) ? salaryCandidates(data, owner).filter(({item}) => isSalary(item)) : []
}

function followPrintedPayslip(
  entries: number,
  derived: ReturnType<typeof deriveTaxYearPlan>,
  savedPlan: { taxableYtd?: string; checkedThrough?: string; ytdSource?: 'payslip' | 'typed' },
) {
  if (entries !== 1 || derived?.source !== 'printed-ytd') return false
  if (savedPlan.ytdSource === 'typed') return false
  if (savedPlan.ytdSource === 'payslip') return true
  // Legacy totals without a checked month can be replaced. A checked month with no
  // recorded origin may be a typed multi-job total, so leave that prompt in place.
  return !savedPlan.checkedThrough
}

export function salaryForecast(data: BudgetData, owner: Parent, year = ukTaxYear()) {
  const entries = salaries(data, owner)
  const ownerSlips = entries.flatMap(({item}) => item.payslips ?? [])
  const savedPlan = data.childcarePlans?.[owner]?.[year] ?? {}
  // A printed year-to-date total may cover just one job. Never combine those automatically.
  const derived = entries.length > 1 ? null : deriveTaxYearPlan(ownerSlips, year)
  const followPayslip = followPrintedPayslip(entries.length, derived, savedPlan)
  const effectivePlan = { ...derived?.plan, ...savedPlan }
  if (followPayslip && derived) {
    effectivePlan.taxableYtd = derived.plan.taxableYtd
    effectivePlan.remainingPays = derived.plan.remainingPays
    effectivePlan.checkedThrough = derived.toMonth
    effectivePlan.ytdSource = 'payslip'
    if (derived.plan.regularPay != null) effectivePlan.regularPay = derived.plan.regularPay
    if (derived.plan.payDate) effectivePlan.payDate = derived.plan.payDate
  }

  const inYear = ownerSlips.filter(s => s.payDate
    ? ukTaxYear(new Date(s.payDate + 'T12:00:00Z')) === year
    : s.month >= year + '-04' && s.month <= (year + 1) + '-03')
  const latest = inYear.map(s => s.payDate?.slice(0, 7) || s.month).sort().pop()
  const through = followPayslip
    ? derived?.toMonth
    : savedPlan.checkedThrough || savedPlan.payDate?.slice(0, 7)
  const uncertainApril = ownerSlips.some(s => !s.payDate &&
    (s.month === year + '-04' || s.month === (year + 1) + '-04'))
  // Legacy plans could copy an inferred total and pay date when editing an unrelated field.
  const manualTotal = !!savedPlan.taxableYtd && !!savedPlan.checkedThrough && !followPayslip
  let warning: string | null = null
  if (!followPayslip && latest && through && through < latest) {
    warning = 'A newer payslip is available. Update pay to date, remaining paydays and future bonuses.'
  } else if (entries.length > 1 && !manualTotal) {
    warning = 'Enter taxable pay to date and remaining pay across all jobs.'
  } else if (!manualTotal && derived?.source === 'summed-slips') {
    warning = 'Check taxable pay to date on your detailed payslip. Monthly estimates can miss taxable benefits or deductions.'
  } else if (uncertainApril && !manualTotal && derived?.source !== 'printed-ytd') {
    warning = 'Check the April pay date. Payments before 6 April belong to the previous tax year.'
  } else if (derived && !manualTotal && !followPayslip && savedPlan.taxableYtd && derived.source === 'printed-ytd'
    && Number(savedPlan.taxableYtd) !== Number(derived.plan.taxableYtd)) {
    warning = 'Saved pay differs from the latest printed total. Check which figure covers all jobs.'
  }
  const projection = warning ? null : projectIncome(effectivePlan)
  const checks: string[] = []
  if (derived?.source === 'printed-ytd' && !manualTotal) checks.push('imported taxable pay to date')
  if (derived && !savedPlan.regularPay && Number(effectivePlan.remainingPays) > 0) checks.push('estimated regular pay')
  if (!savedPlan.bonus) checks.push(derived?.plan.bonus ? 'bonus based on last year' : 'no future bonus entered')
  if (!effectivePlan.otherIncome) checks.push('no other income entered')
  if (derived && !followPayslip && savedPlan.remainingPays && Number(savedPlan.remainingPays) !== Number(derived.plan.remainingPays)) checks.push('remaining paydays')
  return { year, ownerSlips, savedPlan, derived, effectivePlan, projection, warning, checks, latest }
}
