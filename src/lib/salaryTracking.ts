import type { BudgetData, LineItem } from './models'
import { projectIncome, type Parent } from './childcareIncome'
import { deriveTaxYearPlan, periodTaxablePay } from './payslipHistory'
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

export function salaryForecast(data: BudgetData, owner: Parent, year = ukTaxYear()) {
  const entries = salaries(data, owner)
  const ownerSlips = entries.flatMap(({item}) => item.payslips ?? [])
  const savedPlan = data.childcarePlans?.[owner]?.[year] ?? {}
  // A printed year-to-date total may cover just one job. Never combine those automatically.
  const derived = entries.length > 1 ? null : deriveTaxYearPlan(ownerSlips, year)
  const effectivePlan = { ...derived?.plan, ...savedPlan }

  const partial = derived?.source === 'summed-slips' && (derived.missingMonths.length > 0 ||
    ownerSlips.some(s => (s.payDate ? ukTaxYear(new Date(s.payDate + 'T12:00:00Z')) === year :
      s.month >= year + '-04' && s.month <= (year + 1) + '-03') && periodTaxablePay(s) == null))
  const warning = entries.length > 1 && !savedPlan.taxableYtd
    ? 'Check taxable pay and remaining pay across all jobs.'
    : partial && (!savedPlan.taxableYtd || savedPlan.taxableYtd === derived?.plan.taxableYtd)
      ? 'Some taxable pay is missing. Check your year-to-date total.'
      : derived && savedPlan.payDate && savedPlan.payDate.slice(0, 7) < derived.toMonth
        ? 'Newer payslips available. Review your forecast.'
        : null
  const projection = warning ? null : projectIncome(effectivePlan)
  return { year, ownerSlips, savedPlan, derived, effectivePlan, projection, warning }
}
