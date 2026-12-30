import { ChevronRight } from 'lucide-react'
import type { BudgetData } from '@/lib/models'
import { incomeLimit, type Parent } from '@/lib/childcareIncome'
import { personName, salaryForecast } from '@/lib/salaryTracking'

const money = (pence: number) => (pence / 100).toLocaleString('en-GB', {
  style: 'currency', currency: 'GBP', minimumFractionDigits: pence % 1 ? 4 : pence % 100 ? 2 : 0, maximumFractionDigits: 4,
})

export default function SalaryIndicator({ data, owner, onOpen, expanded }: {
  data: BudgetData; owner: Parent; onOpen: () => void; expanded?: boolean
}) {
  const { year, projection, warning, effectivePlan, derived, checks } = salaryForecast(data, owner)
  const forecast = warning ? null : projection
  const through = effectivePlan.payDate || effectivePlan.checkedThrough || derived?.toMonth
  const date = through && new Date(through.slice(0,7) + '-15T12:00:00Z')
  const covered = date && Number.isFinite(+date) && date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
  // Keep £100k at a fixed point, leaving space for an overshoot.
  const marker = 80
  const width = forecast ? Math.min(100, Math.max(0, forecast.adjusted / incomeLimit * marker)) : 0
  return <button type="button" className="block w-full py-3 text-left cursor-pointer" onClick={onOpen} aria-expanded={expanded}>
    <span className="flex gap-2 justify-between items-center text-label font-semibold">
      {personName(data, owner)} · £100k forecast · {year}/{String(year + 1).slice(-2)}
      <ChevronRight aria-hidden="true" size={18} className={expanded ? 'rotate-90' : ''} />
    </span>
    {forecast ? <>
      <span className="block life-title num my-1">{forecast.headroom === 0 ? 'At £100,000' :
        money(Math.abs(forecast.headroom)) + (forecast.headroom > 0 ? ' below £100k' : ' over £100k')}</span>
      <span aria-hidden="true" className="relative block rounded-full bg-fill h-2 my-3">
        <span className={`block h-full rounded-full ${forecast.headroom < 0 ? 'bg-neg' : checks.length || !forecast.headroom ? 'bg-warn' : 'bg-pos'}`} style={{width: Math.min(marker, width) + '%'}} />
        {width > marker && <span className="absolute top-0 h-full rounded-r-full bg-neg" style={{left: marker + '%', width: width - marker + '%'}} />}
        <span className="absolute -top-1 h-4 w-0.5 bg-ink" style={{left: marker + '%'}} />
      </span>
      <span className="life-note">{money(forecast.adjusted)} projected adjusted net income{covered ? ' · Pay through ' + covered : ''}</span>
      {Number(effectivePlan.bonus) > 0 && <span className="life-note">Includes £{Number(effectivePlan.bonus).toLocaleString('en-GB')} estimated bonus</span>}
      {checks.length > 0 && <span className="block text-label font-semibold mt-1">Check {checks.join(', ')}.</span>}
    </> : <span className="life-note">{warning || 'Add a payslip or enter taxable pay to finish your forecast.'}</span>}
  </button>
}
