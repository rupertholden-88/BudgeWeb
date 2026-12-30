import { BonusDeadline } from './BonusElection'
import { ChevronRight, CircleAlert } from 'lucide-react'
import type { BudgetData } from '@/lib/models'
import { incomeLimit, type Parent } from '@/lib/childcareIncome'
import { personName, salaryForecast } from '@/lib/salaryTracking'

const money = (pence: number) => (pence / 100).toLocaleString('en-GB', {
  style: 'currency', currency: 'GBP', minimumFractionDigits: pence % 1 ? 4 : pence % 100 ? 2 : 0, maximumFractionDigits: 4,
})

function ThresholdBar({ adjusted }: { adjusted: number }) {
  // Reserve the last fifth for income above the threshold. Text carries the exact amount.
  const marker = 80
  const position = Math.min(100, Math.max(0, adjusted / incomeLimit * marker))
  const over = adjusted > incomeLimit
  return <span aria-hidden="true" className="block mx-1 mt-4 mb-1 pb-6">
    <span className="relative block rounded-full bg-fill h-2">
      <span className="block h-full rounded-l-full bg-ink" style={{width: Math.min(marker, position) + '%'}} />
      {over && <span className="absolute top-0 h-full rounded-r-full bg-neg" style={{left: marker + '%', width: position - marker + '%'}} />}
      <span className="absolute -top-1 h-4 w-0.5 bg-ink" style={{left: marker + '%'}}>
        <span className="absolute top-4 left-1/2 -translate-x-1/2 whitespace-nowrap text-caption font-semibold">£100k</span>
      </span>
      <span className={`absolute -top-0.5 w-3 h-3 rounded-full -translate-x-1/2 ring-2 ring-panel ${over ? 'bg-neg' : 'bg-ink'}`} style={{left: position + '%'}} />
    </span>
  </span>
}

export default function SalaryIndicator({ data, owner, onOpen, expanded, selectedYear }: {
  data: BudgetData; owner: Parent; onOpen: () => void; expanded?: boolean; selectedYear?: number
}) {
  const { year, projection, warning, effectivePlan, derived, checks } = salaryForecast(data, owner, selectedYear)
  const detailed = expanded !== undefined
  const through = effectivePlan.payDate || effectivePlan.checkedThrough || derived?.toMonth
  const date = through && new Date(through.slice(0,7) + '-15T12:00:00Z')
  const covered = date && Number.isFinite(+date) && date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
  const review = checks.length === 1 ? 'Review ' + checks[0].replace(/^no (.*) entered$/, '$1')
    : 'Review ' + checks.length + ' assumptions'
  return <button type="button" className="block w-full py-3 text-left cursor-pointer [overflow-wrap:anywhere]" onClick={onOpen} aria-expanded={expanded}>
    <span className="flex gap-2 justify-between items-center text-label font-semibold">
      {personName(data, owner)} · £100k forecast · {year}/{String(year + 1).slice(-2)}
      <ChevronRight aria-hidden="true" size={18} className={expanded ? 'rotate-90 shrink-0' : 'shrink-0'} />
    </span>
    {projection ? <>
      <span className={`block life-title !text-[clamp(22px,6.6vw,28px)] num my-1 ${projection.headroom < 0 ? 'text-neg' : ''}`}>
        {projection.headroom === 0 ? 'At £100,000' :
          <><span className="whitespace-nowrap">{money(Math.abs(projection.headroom))}</span>{projection.headroom > 0 ? ' below £100k' : ' over £100k'}</>}
      </span>
      {projection.headroom === 0 && <span className="block text-label font-semibold">No margin for additional income</span>}
      <span className="life-note">{money(projection.adjusted)} projected adjusted net income</span>
      {detailed && <>
        <ThresholdBar adjusted={projection.adjusted} />
        {covered && <span className="life-note">Pay through {covered}</span>}
        {Number(effectivePlan.bonus) > 0 && <span className="life-note">Includes {money(Math.round(Number(effectivePlan.bonus) * 100))} estimated bonus</span>}
      </>}
      {checks.length > 0 && <span className="flex items-start gap-1.5 text-label font-semibold mt-1.5">
        <CircleAlert className="text-warn shrink-0" size={16} aria-hidden="true" />
        {expanded ? <span>{checks.map(check => <span key={check} className="block">
          {check.startsWith('no ') ? check[0].toUpperCase() + check.slice(1) + '.' : 'Review ' + check + '.'}
        </span>)}</span> : review}
      </span>}
    </> : <>
      <span className="block life-title !text-[23px] my-1">Forecast incomplete</span>
      <span className="life-note">{warning || (!effectivePlan.taxableYtd ? 'Add a payslip or enter taxable pay.' :
        !effectivePlan.remainingPays ? 'Enter the number of paydays remaining.' : 'Check your remaining pay and adjustments.')}</span>
    </>}
    {!expanded && (Number(effectivePlan.bonus) > 0 || effectivePlan.bonusDeadline) &&
      <BonusDeadline plan={effectivePlan} year={year} />}
  </button>
}
