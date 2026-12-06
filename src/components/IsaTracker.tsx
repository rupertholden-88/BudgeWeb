'use client'

import { useState } from 'react'
import { type IsaRecord } from '@/lib/models'
import { isaLimit, isaUsed } from '@/lib/advisor'
import { inputClass } from './ui'

export type RecordIsa = (owner: IsaRecord['owner'], year: number, kind: IsaRecord['kind'], pence: number) => void
const money = (amount: number) => amount.toLocaleString('en-GB', { style: 'currency', currency: 'GBP', minimumFractionDigits: 0, maximumFractionDigits: 2 })
const yearLabel = (year: number) => `${year}/${String(year + 1).slice(-2)}`

export default function IsaTracker({ records, owner, year, onRecord }: {
  records: IsaRecord[]; owner: IsaRecord['owner']; year: number; onRecord: RecordIsa
}) {
  const used = isaUsed(records, owner, year)
  const limit = isaLimit(year)
  const [mode, setMode] = useState<IsaRecord['kind']>('payment')
  const [entry, setEntry] = useState('')
  const [error, setError] = useState('')
  const kind = used == null ? 'total' : mode
  const history = records.filter(r => r.owner === owner).slice().reverse()
  function record(event: React.FormEvent) {
    event.preventDefault()
    const amount = Number(entry), pence = Math.round(amount * 100)
    if (!/^\d+(?:\.\d{1,2})?$/.test(entry.trim()) || !Number.isSafeInteger(pence) || (kind === 'payment' && pence === 0)) {
      setError('Enter a valid amount in pounds and pence. A new payment must be above zero.')
      return
    }
    onRecord(owner, year, kind, pence)
    setError(''); setEntry(''); setMode('payment')
  }
  return <section aria-labelledby="isa-tracker-title">
    <p className="text-label text-muted m-0">Tax year {yearLabel(year)} · Ends 5 April {year + 1}</p>
    <h2 id="isa-tracker-title" className="text-[22px] font-semibold mt-1 mb-2">Your ISA allowance</h2>
    {used == null ? <p className="text-body">Start with the total allowance used across your adult ISAs since 6 April {year}. Enter £0 if you haven’t paid in yet.</p> :
      <div role="status" className="py-2"><div className="text-[30px] leading-tight font-semibold num">{money(used)} <span className="text-body font-medium">used</span></div>
        {limit != null && <><progress className="w-full h-2 accent-ink" max={limit} value={Math.min(limit, used)} aria-label="ISA allowance used" />
        <p className="text-label mt-1">{used > limit ? `${money(used - limit)} above the annual allowance. Check your provider figures.` : `${money(limit - used)} remaining of ${money(limit)}`}</p></>}
      </div>}
    <form onSubmit={record}>
      {used != null && <label className="text-label font-medium block mb-2">Update allowance used
        <select className={`${inputClass} w-full mt-1`} value={kind} onChange={e => { setMode(e.target.value as IsaRecord['kind']); setEntry(''); setError('') }}>
          <option value="payment">Add a new payment</option><option value="total">Correct the total used</option>
        </select></label>}
      <label className="text-label font-medium block">{kind === 'total' ? 'Total used this tax year (£)' : 'New subscription (£)'}
        <input className={`${inputClass} w-full mt-1`} type="number" inputMode="decimal" min={kind === 'total' ? '0' : '0.01'} step="0.01" required value={entry} onChange={e => setEntry(e.target.value)} /></label>
      {error && <p role="alert" className="text-label text-neg">{error}</p>}
      <button className="mt-3 min-h-[44px] px-4 rounded-xl bg-ink text-on-ink font-semibold" type="submit">{kind === 'total' ? 'Save total used' : 'Record payment'}</button>
    </form>
    <details className="mt-2 text-label"><summary className="py-3 font-medium cursor-pointer">What counts towards this total?</summary>
      <p>Count new adult ISA subscriptions across providers, including Lifetime ISA contributions. Leave out interest, investment growth, bonuses, Junior ISAs and provider-to-provider transfers. For a flexible ISA, use your provider’s allowance-used figure when correcting the total.</p>
      <a className="underline" target="_blank" rel="noreferrer" href="https://www.gov.uk/individual-savings-accounts/how-isas-work">HMRC ISA rules</a>
    </details>
    {history.length > 0 && <details className="text-label"><summary className="py-3 font-medium cursor-pointer">Recorded updates ({history.length})</summary>
      <ul className="list-none m-0 p-0">{history.map(r => <li key={r.id} className="py-2 border-t border-line flex justify-between gap-3">
        <span>{r.kind === 'total' ? 'Total confirmed' : 'Payment added'}<small className="block text-muted">{new Date(r.recordedAt).toLocaleDateString('en-GB', {timeZone: 'Europe/London'})} · {yearLabel(r.taxYear)}</small></span>
        <b className="num">{money(r.pence / 100)}</b></li>)}</ul></details>}
  </section>
}
