export const payFields = {
  net: 'Take-home pay', gross: 'Gross pay', basic: 'Basic pay', overtime: 'Overtime',
  bonus: 'Bonus', tax: 'Income tax', ni: 'Employee National Insurance',
  pension: 'Employee pension', studentLoan: 'Student loan', employerPension: 'Employer pension',
} as const
export type PayField = keyof typeof payFields
export const fieldKeys = Object.keys(payFields) as PayField[]
export type Payslip = {
  month: string
  /** Exact YYYY-MM-DD pay date when printed on the payslip. */
  payDate?: string
  /** Taxable pay for this pay period when printed or derived from the payslip totals. */
  taxablePay?: number
  /** Cumulative taxable employment pay to date when printed on the payslip. */
  taxableYtd?: number
  amounts: Partial<Record<PayField, number>>
}
export const validMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s)
export function previousMonth(month: string) {
  const [y, m] = month.split('-').map(Number)
  return m === 1 ? String(y - 1) + '-12' : String(y) + '-' + String(m - 1).padStart(2, '0')
}
export function changes(current: Payslip, previous: Payslip) {
  if (previous.month !== previousMonth(current.month)) return []
  return fieldKeys.flatMap(key => {
    const a = previous.amounts[key], b = current.amounts[key]
    if (a === b) return []
    if (a == null || b == null) return [{ key, change: b == null ? 'Only on previous slip' : 'Only on this slip' }]
    const pennies = Math.round(b * 100) - Math.round(a * 100)
    const money = (Math.abs(pennies) / 100).toLocaleString('en-GB', { style: 'currency', currency: 'GBP' })
    return [{ key, change: (pennies > 0 ? 'Up ' : 'Down ') + money }]
  })
}
