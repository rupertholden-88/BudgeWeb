'use client'

import { useState } from 'react'
import { changes, fieldKeys, payFields, previousMonth, validMonth, type Payslip } from '@/lib/payslip'

type Props = { history: Payslip[]; income: string; onSave: (slip: Payslip, apply: boolean) => void }
const button = 'min-h-[44px] px-3 rounded-xl bg-fill font-semibold'
export default function PayslipReview(props: Props) {
  const [open, setOpen] = useState(false)
  return <section className="py-3 border-t border-line">
    <button className={button} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close payslip review' : 'Review payslips'}</button>
    {open && <Review {...props} />}
  </section>
}
function Review({ history, income, onSave }: Props) {
  const [message, setMessage] = useState('')
  const [draft, setDraft] = useState<Payslip | null>(null)
  const [selected, select] = useState('')
  const [apply, setApply] = useState(false)
  const ordered = [...history].sort((a,b) => b.month.localeCompare(a.month))
  const shown = draft ?? ordered.find(s => s.month === selected) ?? ordered[0]
  const previous = shown && history.find(s => s.month === previousMonth(shown.month))
  const differences = shown && previous ? changes(shown, previous) : []
  const newest = draft && !history.some(s => s.month > draft.month)
  const valid = draft && validMonth(draft.month) && draft.amounts.net != null && draft.amounts.net >= 0 && Object.values(draft.amounts).every(Number.isFinite)
  function startReview() {
    const month = new Date().toLocaleDateString('sv-SE').slice(0, 7)
    setDraft({ month, amounts: {} }); setMessage(''); setApply(false)
  }
  return <div className="mt-3 space-y-3 text-[15px]">
    <p>Enter the figures for this pay period from your monthly GBP payslip. Leave a field blank if it is missing.</p>
    {!draft && <button className={button} onClick={startReview}>Record a payslip</button>}
    {!draft && ordered.length > 0 && <label className="block">Saved payslip month <select value={shown?.month} onChange={e => select(e.target.value)}>{ordered.map(s => <option key={s.month}>{s.month}</option>)}</select></label>}
    {shown && <div className="space-y-2">
      <h3 className="font-semibold">{draft ? 'Check the figures against your payslip' : 'Confirmed pay figures'}</h3>
      {draft && <label className="block">Pay month <input type="month" value={draft.month} onChange={e => { setDraft({...draft, month:e.target.value}); setApply(false) }} /></label>}
      {fieldKeys.filter(k => draft || shown.amounts[k] != null).map(k => <label key={k} className="flex items-center justify-between gap-2 min-h-[44px]">{payFields[k]}
        {draft ? <input aria-label={payFields[k] + ' in pounds'} className="w-28 rounded-lg p-2 bg-fill text-right" key={k} type="number" step="0.01" defaultValue={draft.amounts[k]} placeholder="Unlisted" onChange={e => {
          const amounts = {...draft.amounts}
          if (!e.target.value && !e.target.validity.badInput) delete amounts[k]
          else amounts[k] = e.target.valueAsNumber
          setDraft({...draft, amounts})
        }} /> : <span>£{shown.amounts[k]?.toFixed(2)}</span>}
      </label>)}
      <h3 className="font-semibold">What changed this month?</h3>
      {previous ? <><p>Compared with {previous.month}</p>{differences.length ? <ul>{differences.map(d => <li key={d.key}>{payFields[d.key]} · {d.change}</li>)}</ul> : <p>The reported figures match last month.</p>}</> : <p>Record the previous month’s payslip for this income entry to see changes.</p>}
      {draft && <>
        {history.some(s => s.month === draft.month) && <p>Saving replaces the figures already recorded for {draft.month}.</p>}
        {newest && <label className="flex items-center gap-2 min-h-[44px]"><input type="checkbox" checked={apply} onChange={e => setApply(e.target.checked)} /> Also use this take-home pay as the recurring monthly amount for {income}</label>}
        <button className={button + ' disabled:opacity-50'} disabled={!valid} onClick={() => {
          if (!valid) return
          onSave(draft, Boolean(newest && apply)); select(draft.month); setDraft(null); setApply(false); setMessage('Confirmed figures saved.')
        }}>Save confirmed figures</button>
      </>}
    </div>}
    <p role="status">{message}</p>
  </div>
}
