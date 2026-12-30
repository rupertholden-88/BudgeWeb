import type { BudgetData, LineItem } from './models'
import { projectIncome, toPence, type IncomePlan, type Parent } from './childcareIncome'
import { deriveTaxYearPlan } from './payslipHistory'
import { ukTaxYear } from './advisor'
import type { Payslip } from './payslip'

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

function samePrintedPennies(saved: string | undefined, printed: number | undefined) {
  if (saved == null || printed == null || !Number.isFinite(printed)) return false
  const pence = toPence(saved)
  return pence != null && pence === Math.round(printed * 100)
}

function payslipForMonth(slips: Payslip[], month: string | undefined) {
  return month ? slips.find(slip => slip.month === month) : undefined
}

function followPrintedPayslip(
  entries: number,
  derived: ReturnType<typeof deriveTaxYearPlan>,
  savedPlan: IncomePlan,
  slips: Payslip[],
) {
  if (entries !== 1 || derived?.source !== 'printed-ytd') return false
  if (savedPlan.ytdSource === 'typed') return false
  if (savedPlan.ytdSource === 'payslip') return true
  // Legacy totals without a checked month can be replaced.
  if (!savedPlan.checkedThrough) return true
  // Live syncs saved taxableYtd and checkedThrough before ytdSource existed.
  // If that total matches the stored payslip for the checked month, treat it as payslip-sourced.
  return samePrintedPennies(savedPlan.taxableYtd, payslipForMonth(slips, savedPlan.checkedThrough)?.taxableYtd)
}

function heldEdit(savedPlan: IncomePlan, field: 'regularPay' | 'remainingPays', month: string | undefined) {
  const against = field === 'regularPay' ? savedPlan.regularPayEditedAgainst : savedPlan.remainingPaysEditedAgainst
  return Boolean(month && against === month)
}

export function salaryForecast(data: BudgetData, owner: Parent, year = ukTaxYear()) {
  const entries = salaries(data, owner)
  const ownerSlips = entries.flatMap(({item}) => item.payslips ?? [])
  const savedPlan = data.childcarePlans?.[owner]?.[year] ?? {}
  // A printed year-to-date total may cover just one job. Never combine those automatically.
  const derived = entries.length > 1 ? null : deriveTaxYearPlan(ownerSlips, year)
  const followPayslip = followPrintedPayslip(entries.length, derived, savedPlan, ownerSlips)
  const effectivePlan = { ...derived?.plan, ...savedPlan }
  const holdRegularPay = followPayslip && heldEdit(savedPlan, 'regularPay', derived?.toMonth)
  const holdRemainingPays = followPayslip && heldEdit(savedPlan, 'remainingPays', derived?.toMonth)
  if (followPayslip && derived) {
    effectivePlan.taxableYtd = derived.plan.taxableYtd
    effectivePlan.checkedThrough = derived.toMonth
    effectivePlan.ytdSource = 'payslip'
    if (derived.plan.payDate) effectivePlan.payDate = derived.plan.payDate
    if (holdRemainingPays) effectivePlan.remainingPays = savedPlan.remainingPays
    else effectivePlan.remainingPays = derived.plan.remainingPays
    if (holdRegularPay) effectivePlan.regularPay = savedPlan.regularPay
    else if (derived.plan.regularPay != null) effectivePlan.regularPay = derived.plan.regularPay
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
  if (derived && Number(effectivePlan.remainingPays) > 0 && (
    followPayslip ? !holdRegularPay && Boolean(derived.plan.regularPay) : !savedPlan.regularPay
  )) checks.push('estimated regular pay')
  if (!savedPlan.bonus) checks.push(derived?.plan.bonus ? 'bonus based on last year' : 'no future bonus entered')
  if (!effectivePlan.otherIncome) checks.push('no other income entered')
  if (derived && effectivePlan.remainingPays && Number(effectivePlan.remainingPays) !== Number(derived.plan.remainingPays)) checks.push('remaining paydays')
  return { year, ownerSlips, savedPlan, derived, effectivePlan, projection, warning, checks, latest }
}
