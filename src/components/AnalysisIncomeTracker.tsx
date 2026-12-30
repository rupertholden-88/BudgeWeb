'use client'

import { useState } from 'react'
import type { useBudget } from '@/hooks/useBudget'
import type { Parent } from '@/lib/childcareIncome'
import { people, personName, salaries, trackingEnabled } from '@/lib/salaryTracking'
import PayslipReview from './PayslipReview'
import TaxYearIncomeTracker from './TaxYearIncomeTracker'
import SalaryIndicator from './SalaryIndicator'

type Props = { budget: ReturnType<typeof useBudget>; focus?: Parent; onSettings: () => void }

export default function AnalysisIncomeTracker({ budget, focus, onSettings }: Props) {
  const { data } = budget
  const enabled = people.filter(owner => trackingEnabled(data, owner))
  const [year, setYear] = useState<number>()
  const [person, setPerson] = useState(focus)
  const [selection, setSelection] = useState('')
  const [expanded, setExpanded] = useState(!!focus)
  const owner = person && enabled.includes(person) ? person : enabled[0]
  if (!owner) return null
  const sources = salaries(data, owner)
  const source = sources.find(entry => entry.item.id === selection) ?? sources[0]
  const name = personName(data, owner)
  return <section className="income-history panel my-3 px-4">
    {enabled.length > 1 && <div className="seg grid-cols-2 mt-3">
      {enabled.map(id => <button key={id} aria-pressed={id === owner} onClick={() => {
        setPerson(id); setSelection(''); setYear(undefined); setExpanded(false)
      }}>{personName(data, id)}</button>)}
    </div>}
    <SalaryIndicator data={data} owner={owner} expanded={expanded} selectedYear={year} onOpen={() => setExpanded(!expanded)} />
    {expanded && <TaxYearIncomeTracker key={owner} data={data} owner={owner} onUpdate={budget.updateChildcarePlan}
      inline selectedYear={year} onYearChange={setYear} />}
    {source ? <>
      {sources.length > 1 && <label className="block text-label font-medium my-2">Salary
        <select className="block w-full min-h-[44px] rounded-xl bg-fill mt-1 px-3" value={source.item.id} onChange={e => setSelection(e.target.value)}>
          {sources.map(({ item }) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>}
      <PayslipReview
        key={JSON.stringify([budget.user?.uid, owner, source.catKey, source.item.id])}
        history={source.item.payslips ?? []}
        income={name + ' · ' + source.item.label}
        currentAmount={source.item.amount}
        onSave={(slip, apply) => budget.savePayslip(source.catKey, source.item.id, slip, apply)}
        onSaveBatch={(slips, apply) => budget.savePayslipBatch(source.catKey, source.item.id, slips, apply)}
        onDelete={month => budget.deletePayslip(source.catKey, source.item.id, month)}
        onApplyAmount={amount => budget.updateItemAmount(source.catKey, source.item.id, amount)}
      />
    </> : <button onClick={onSettings} className="min-h-[44px] underline">Choose a salary in Settings</button>}
  </section>
}
