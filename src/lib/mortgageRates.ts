import type { Debt, Property } from './models'

export const mortgageRatesSource = 'https://www.rightmove.co.uk/mortgages/guides/remortgage/current-remortgage-rates/'

export interface MarketRate {
  maxLtv: number
  years: number
  rate: number
}

export interface MortgageRateTable {
  asOf: string
  rates: MarketRate[]
}

// Loan parts share the same security. At renewal only the selected part is projected.
export function mortgageLtv(property: Property, debts: Debt[], selectedId: string, selectedBalance: number | null) {
  if (!Number.isFinite(property.estimatedValue) || property.estimatedValue <= 0 || selectedBalance == null) return null
  const mortgages = debts.filter(debt => debt.type === 'MORTGAGE' && debt.propertyId === property.id)
  const balances = mortgages.map(debt => debt.id === selectedId ? selectedBalance : debt.currentBalance)
  if (balances.some(balance => !Number.isFinite(balance) || balance < 0)) return null
  const total = balances.reduce((sum, balance) => sum + balance, 0)
  return total > 0 ? total / property.estimatedValue * 100 : null
}

export function ratesForLtv(rates: MarketRate[], ltv: number) {
  const band = Math.min(...rates.filter(row => row.maxLtv >= ltv).map(row => row.maxLtv))
  return rates.filter(row => row.maxLtv === band).sort((a, b) => a.years - b.years)
}
