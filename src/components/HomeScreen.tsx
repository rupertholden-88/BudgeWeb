'use client'

import SalaryIndicator from './SalaryIndicator'
import { people, trackingEnabled } from '@/lib/salaryTracking'
import type { Parent } from '@/lib/childcareIncome'
import { useState } from 'react'
import { CalendarClock, ChevronRight, Compass, Landmark, PiggyBank, ShieldCheck } from 'lucide-react'
import { commitments } from '@/lib/financialLife'
import { fmt, monthKey, netWorth } from '@/lib/models'
import { ItemIcon } from '@/lib/itemIcons'
import { localDate } from '@/lib/mortgage'

type Destination = 'schedule' | 'budget' | 'wealth' | 'advisor' | 'renewals' | 'insurance' | 'pensions' | 'borrowing'
type Props = { openSalary: (owner: Parent) => void; budget: ReturnType<typeof import('@/hooks/useBudget').useBudget>; open: (target: Destination) => void }

export default function HomeScreen({ openSalary, budget: { data, totals }, open }: Props) {
  const [expanded, setExpanded] = useState(false)
  const now = new Date()
  const dates = commitments(data, now, 'next')
  const month = monthKey(now)
  const worth = netWorth(data, month)
  const planned = !!(totals.totalInc || totals.totalExp || totals.totalSav)
  const headline = planned ? fmt(Math.abs(totals.net)) : 'Set up budget'
  const size = !planned ? 'setup-total' : headline.length > 10 ? 'extra-long-total' : headline.length > 7 ? 'long-total' : ''
  const recorded = data.savingsHistory.some(s => s.date.startsWith(month) && s.assets?.length) || data.debts.length || data.properties?.length
  const links = [
    { label: 'Net worth', sub: 'Accounts, property and debts', value: recorded ? fmt(worth.total) : 'Add balances', screen: 'wealth', Icon: Landmark },
    { label: 'Retirement', sub: 'Pensions and contributions', value: worth.pensions ? fmt(worth.pensions) : '', screen: 'pensions', Icon: PiggyBank },
    { label: 'Protection', sub: 'Policies and cover', screen: 'insurance', Icon: ShieldCheck },
    { label: 'Renewals', sub: 'Deals and upcoming decisions', screen: 'renewals', Icon: CalendarClock },
    { label: 'Advisor', sub: 'Income, tax and planning', screen: 'advisor', Icon: Compass },
  ] as const

  return <div className="h-full overflow-y-auto pb-10 life-home">
    <div className="lg:grid lg:grid-cols-2 lg:gap-8 lg:items-start lg:px-5">
      <div>
        <section className="coast-hero text-center lg:rounded-t-panel">
          <h1 className="m-0 text-body font-medium">{now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h1>
          <button onClick={() => open('budget')} className="mt-5 px-3 cursor-pointer max-w-full">
            <span className="block text-lead font-medium">{!planned ? 'Your household plan' : totals.net < 0 ? 'Planned shortfall' : 'Left in the plan'}</span>
            <span className={`life-total block ${size}`}>{headline}</span>
            <span className="inline-flex items-center gap-1 text-body">{planned ? 'After bills, debts and savings' : 'Start with income and bills'} <ChevronRight size={16} /></span>
          </button>
          <div className="coast-art" aria-hidden="true" />
        </section>
        <section className="px-5 lg:px-0">
          {people.filter(owner => trackingEnabled(data, owner)).map(owner =>
            <div key={owner} className="border-b border-line mb-3">
              <SalaryIndicator data={data} owner={owner} onOpen={() => openSalary(owner)} />
            </div>)}
          <div className="flex items-center justify-between gap-2">
            <h2 className="life-title">Coming up</h2>
            {dates.length > 3 && <button className="min-h-[44px] text-label font-semibold" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Show fewer' : 'See all'}</button>}
          </div>
          {dates.slice(0, expanded ? dates.length : 3).map((row, i) => (
            <button key={i} className="life-row" onClick={() => open(row.screen)}>
              <span className="life-icon"><ItemIcon label={row.label} chosen={row.icon} fallback={row.screen === 'budget' ? 'bill' : 'contract'} /></span>
              <span className="flex-1 min-w-0 break-words">{row.label}
                <span className="life-note">{localDate(row.date)!.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · {row.detail}</span>
              </span>
              {row.amount != null ? <span className="life-value">{fmt(row.amount)}</span> : <ChevronRight size={18} />}
            </button>
          ))}
          {!dates.length && <button className="text-left text-body text-muted py-2" onClick={() => open('budget')}>No dates in the next 60 days. Add a payment day to a bill in <u>Budget</u> to see it here.</button>}
          {dates.length > 0 && <>
            <p className="text-caption text-muted mt-2 mb-0">Only the next planned date for each bill is shown. Check your bank to confirm payment.</p>
            <button className="inline-flex items-center gap-1 min-h-[44px] text-label font-semibold" onClick={() => open('schedule')}>
              Full 60-day schedule <ChevronRight size={16} />
            </button>
          </>}
        </section>
      </div>
      <section className="px-5 mt-6 lg:mt-0">
        <h2 className="life-title">The bigger picture</h2>
        {links.map(({ label, sub, screen, Icon, ...rest }) => (
          <button key={screen} className="life-row" onClick={() => open(screen)}>
            <span className="life-icon"><Icon size={20} /></span>
            <span className="flex-1 min-w-0">{label}<span className="life-note">{sub}</span></span>
            {'value' in rest && <span className="life-value">{rest.value}</span>}
            <ChevronRight size={16} />
          </button>
        ))}
      </section>
    </div>
  </div>
}
