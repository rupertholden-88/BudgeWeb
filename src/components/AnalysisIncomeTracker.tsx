'use client'

import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import type { useBudget } from '@/hooks/useBudget'
import PayslipReview from './PayslipReview'
import TaxYearIncomeTracker from './TaxYearIncomeTracker'
import { plural } from '@/lib/models'

type Props = { budget: ReturnType<typeof useBudget>; onOpenBudget?: () => void; defaultOpen?: boolean }

export default function AnalysisIncomeTracker({ budget, onOpenBudget, defaultOpen }: Props) {
  const [selection, setSelection] = useState('')
  const { data } = budget
  const sources = data.categories.flatMap(category => {
    const owner = category.owner
    if (category.type !== 'INCOME' || owner === 'JOINT') return []
    const person = owner === 'NIAMH' ? data.nameNiamh || 'Person 1' : data.nameRupert || 'Person 2'
    return category.items.map(item => ({ id: category.key + ':' + item.id, category, item, owner, person }))
  })
  const totalRecorded = sources.reduce((sum, s) => sum + (s.item.payslips?.length ?? 0), 0)
  const source = sources.find(entry => entry.id === selection) ?? sources[0]
  return <details open={defaultOpen ?? totalRecorded > 0} className="income-history panel my-4 px-4 py-2">
    <summary className="min-h-[44px] py-2 cursor-pointer font-semibold">
      <ChevronDown aria-hidden="true" className="float-right" size={18} />
      Income &amp; payslip history
      <span className="block text-caption text-muted font-normal">
        {totalRecorded > 0
          ? `${plural(totalRecorded, 'payslip')} recorded · import folders or forecast tax-year income`
          : 'Import a folder of payslips to build your income history and tax-year forecast'}
      </span>
    </summary>
    {!source ? <div className="pb-2">
      <p className="text-label text-muted">Add a personal income entry to link your payslips to it.</p>
      {onOpenBudget && <button type="button" className="min-h-[44px] underline" onClick={onOpenBudget}>Open Budget</button>}
    </div> : <>
      <label className="block text-label font-medium my-3">Income entry
        <select className="block w-full min-h-[44px] rounded-xl bg-fill mt-1 px-3" value={source.id} onChange={event => setSelection(event.target.value)}>
          {sources.map(entry => (
            <option key={entry.id} value={entry.id}>
              {entry.person} · {entry.item.label} ({entry.category.label}){entry.item.payslips?.length ? ` · ${entry.item.payslips.length} slips` : ''}
            </option>
          ))}
        </select>
      </label>
      <PayslipReview
        key={source.id + (budget.user?.uid ?? '')}
        history={source.item.payslips ?? []}
        income={source.item.label}
        currentAmount={source.item.amount}
        defaultOpen
        onSave={(slip, apply) => budget.savePayslip(source.category.key, source.item.id, slip, apply)}
        onSaveBatch={(slips, applyLatest) => budget.savePayslipBatch(source.category.key, source.item.id, slips, applyLatest)}
        onDelete={month => budget.deletePayslip(source.category.key, source.item.id, month)}
        onApplyAmount={amount => budget.updateItemAmount(source.category.key, source.item.id, amount)}
      />
      <TaxYearIncomeTracker data={data} owner={source.owner} onUpdate={budget.updateChildcarePlan} />
    </>}
  </details>
}
