'use client'

import { useEffect, useState } from 'react'
import { changes, fieldKeys, payFields, previousMonth, validMonth, type Payslip } from '@/lib/payslip'

import { readPayslipPdf } from '@/lib/readPayslipPdf'
import { localModel, readPayLines, readWithLocalAI } from '@/lib/localPayslip'

type Props = { history: Payslip[]; income: string; onSave: (slip: Payslip, apply: boolean) => void }
const button = 'min-h-[44px] px-3 rounded-xl bg-fill font-semibold'
export default function PayslipReview(props: Props) {
  const [open, setOpen] = useState(false)
  return <section className="py-3 border-t border-line">
    <button className={button} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close payslip review' : 'Import or review payslips'}</button>
    {open && <Review {...props} />}
  </section>
}
function Review({ history, income, onSave }: Props) {
  const [message, setMessage] = useState('')
  const [draft, setDraft] = useState<Payslip | null>(null)
  const [selected, select] = useState('')
  const [apply, setApply] = useState(false)
  const [text, setText] = useState('')
  const [pdf, setPdf] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [ai, setAI] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    localModel()?.availability().then(v => setAI(v === 'available')).catch(() => setAI(false))
  }, [])
  useEffect(() => {
    if (!pdf) { setPreview(''); return }
    const url = URL.createObjectURL(pdf)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [pdf])
  const ordered = [...history].sort((a,b) => b.month.localeCompare(a.month))
  const shown = draft ?? ordered.find(s => s.month === selected) ?? ordered[0]
  const previous = shown && history.find(s => s.month === previousMonth(shown.month))
  const differences = shown && previous ? changes(shown, previous) : []
  const newest = draft && !history.some(s => s.month > draft.month)
  const valid = draft && validMonth(draft.month) && draft.amounts.net != null && draft.amounts.net >= 0 && Object.values(draft.amounts).every(Number.isFinite)
  async function extractPdf(file: File) {
    setBusy(true)
    setText('')
    setMessage('Reading PDF on this device…')
    try {
      const text = await readPayslipPdf(file, setMessage)
      setText(text.slice(0, 24000))
      setMessage(text ? 'Text extracted. Read the pay figures to start your review.' : 'No readable text found. You can enter the pay figures manually.')
    } catch {
      setMessage('Budge could not read this PDF. Try an unlocked copy or enter the figures manually.')
    } finally { setBusy(false) }
  }
  async function startReview() {
    setBusy(true); setApply(false); setMessage('')
    try {
      const model = ai && localModel()
      const slip = model && text.trim() ? await readWithLocalAI(model, text) : readPayLines(text)
      setDraft(slip)
    } catch {
      setDraft(readPayLines(text))
      setMessage('On-device AI could not read the text. Check the locally matched figures below.')
    } finally { setBusy(false); setText('') }
  }
  return <div className="mt-3 space-y-3 text-[15px]">
    {!draft && <div className="space-y-3">
      <p>For a monthly GBP payslip, choose the PDF or paste the pay and deductions into the box. You can also enter the figures by hand.</p>
      <label className="block">Import a PDF from this device
        <input className="block max-w-full" type="file" accept=".pdf,application/pdf" disabled={busy} onChange={e => {
          const file = e.target.files?.[0]
          if (file) { setPdf(file); void extractPdf(file) }
        }} />
      </label>
      {preview && <a className="inline-block underline min-h-[44px]" href={preview} target="_blank" rel="noreferrer">View payslip to copy text</a>}
      <label className="block">Payslip text
        <textarea className="block w-full p-2 rounded-xl bg-fill" rows={4} maxLength={24000} value={text} disabled={busy} onChange={e => setText(e.target.value)} spellCheck={false} />
      </label>
      <p className="text-caption text-muted">{ai ? 'AI reads the text on this device.' : 'This browser uses local matching to recognise labelled pay figures.'} Confirmed figures are saved with your budget.</p>
      <button className={button} disabled={busy} onClick={startReview}>{busy ? 'Reading…' : text.trim() ? 'Read pay figures' : 'Enter figures manually'}</button>
    </div>}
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
      {draft && !validMonth(draft.month) ? <p>Choose the pay month to compare figures.</p> : previous ? <><p>Compared with {previous.month}</p>{differences.length ? <ul>{differences.map(d => <li key={d.key}>{payFields[d.key]} · {d.change}</li>)}</ul> : <p>The reported figures match last month.</p>}</> : <p>Record the previous month’s payslip for this income entry to see changes.</p>}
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
