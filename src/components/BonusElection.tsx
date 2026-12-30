import { useEffect, useState } from 'react'
import { CalendarClock } from 'lucide-react'
import { incomeLimit, bonusSplit, electionTiming, type IncomePlan, type projectIncome } from '@/lib/childcareIncome'

const pounds = (p: number) => (p / 100).toLocaleString('en-GB', {
  style: 'currency', currency: 'GBP', minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 4,
})

function londonDay() {
  return new Date().toLocaleDateString('en-GB', { timeZone: 'Europe/London' }).split('/').reverse().join('-')
}

export function BonusDeadline({ plan, year }: { plan: IncomePlan; year: number }) {
  const [today, setToday] = useState(londonDay)
  useEffect(() => {
    const refresh = () => setToday(londonDay())
    const timer = window.setInterval(refresh, 60000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  const timing = electionTiming(plan.bonusDeadline, year, today)
  const date = timing === 'upcoming' || timing === 'past'
    ? new Date(plan.bonusDeadline + 'T12:00:00Z').toLocaleDateString('en-GB', {day:'numeric',month:'short',year:'numeric',timeZone:'Europe/London'}) : ''
  const messages = {
    unknown: 'Ask HR now for the bonus election deadline',
    upcoming: 'Notify HR by ' + date,
    today: 'HR deadline today — check the cut-off time now',
    past: 'HR deadline passed on ' + date + '. Check with payroll now.',
    invalid: 'Check the HR deadline for this tax year',
    closed: 'Tax year ended · historical example only',
  }
  return <span className="flex text-label items-start gap-2 font-semibold mt-2">
    <CalendarClock size={17} className="shrink-0" aria-hidden="true" /> {messages[timing]}
  </span>
}

const field = 'block w-full mt-1 min-w-0 min-h-[44px] text-[16px] bg-panel rounded-xl px-3 border border-line'
export default function BonusElection({ plan, year, projection, update, inferred }: {
  plan: IncomePlan; year: number; projection: ReturnType<typeof projectIncome>
  update: (patch: IncomePlan) => void; inferred: boolean
}) {
  const split = bonusSplit(plan, projection)
  return <section className="bg-fill rounded-2xl p-3 my-3 text-label" aria-label="Bonus and pension">
    <h3 className="m-0 text-lead">Bonus and pension</h3>
    <BonusDeadline plan={plan} year={year} />
    <p className="my-2">Agree the change before you’re entitled to the cash. Your employer may need notice earlier, even before the bonus is announced.</p>
    <label className="block font-semibold">HR’s deadline for this election
      <input type="date" className={field} max={(year+1)+'-04-05'} value={plan.bonusDeadline ?? ''}
        onChange={e => update({bonusDeadline:e.target.value})} />
    </label>
    <label className="block font-semibold mt-3">Expected taxable bonuses (£)
      <input className={field} inputMode="decimal" placeholder="Gross, still to come" maxLength={12}
        value={plan.bonus ?? ''} onChange={e => update({bonus:e.target.value})} />
    </label>
    <p className="mt-1 mb-2">{inferred ? 'Estimated from last year. Confirm the amount with HR.' : 'All bonuses still due this tax year before this election. Exclude anything already in pay to date.'}</p>
    <div aria-live="polite" aria-atomic="true">
      {!split ? <p className="font-semibold">{!projection ? 'Complete the forecast to see your split.' : 'Enter a future bonus to compare cash and pension.'}</p>
      : 'error' in split ? <p className="font-semibold text-neg">{split.error}</p>
      : <>
        <p className="font-semibold mb-2">Example aiming for {pounds(split.target)} or less</p>
        <dl className="grid gap-2 m-0 [grid-template-columns:repeat(auto-fit,minmax(min(100%,118px),1fr))]">
          {([['Keep as cash',split.cash],['To pension',split.pension]] as const).map(([label,amount]) =>
            <div key={label} className="bg-panel rounded-xl p-2">
              <dt>{label}</dt><dd className="m-0 life-value num !max-w-none">{pounds(amount)}</dd>
            </div>)}
        </dl>
        <p className="my-2">Cash is before tax and NI. Projected adjusted net income after this split <strong>{pounds(split.after)}</strong>.</p>
        {split.shortfall > 0 ? <p className="font-semibold text-neg">Even using the full eligible amount leaves you {pounds(split.after - split.target)} over your target.</p>
          : split.after === incomeLimit && <p className="font-semibold">Exactly £100,000 leaves no margin for extra income.</p>}
      </>}
    </div>
    <details>
      <summary className="py-3 min-h-[44px] cursor-pointer font-semibold">Safety margin and eligible amount</summary>
      <label className="block">Margin below £100,000 (£)
        <input inputMode="decimal" className={field} placeholder="0" value={plan.bonusBuffer ?? ''} onChange={e=>update({bonusBuffer:e.target.value})} />
      </label>
      <label className="block mt-2">Amount HR allows you to sacrifice (£)
        <input inputMode="decimal" className={field} placeholder="All future bonuses" value={plan.eligibleBonus ?? ''} onChange={e=>update({eligibleBonus:e.target.value})} />
      </label>
      <p>If only one bonus is eligible, enter its eligible amount here. Cash includes any ineligible bonuses. Use the earliest relevant HR deadline.</p>
    </details>
    <p className="mt-0 mb-1">Assumes each £1 exchanged for an employer pension contribution reduces taxable pay by £1. Confirm eligibility, pension limits and deadlines with HR. This example doesn’t change your forecast or notify HR.</p>
    <a href="https://www.gov.uk/hmrc-internal-manuals/employment-income-manual/eim42760" className="inline-block underline py-3">HMRC salary sacrifice rules</a>
  </section>
}
