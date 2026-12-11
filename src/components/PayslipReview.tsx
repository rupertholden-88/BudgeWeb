'use client'

import { useEffect, useState } from 'react'
import { changes, fieldKeys, payFields, previousMonth, validMonth, type Payslip } from '@/lib/payslip'

import PayslipBatch from './PayslipBatch'
import { payslipPayMonth } from '@/lib/childcareIncome'
import { readPayslipImport } from '@/lib/readPayslipImport'
import { localModel, readPayLines, readWithLocalAI } from '@/lib/localPayslip'

type Props = { history: Payslip[]; income: string; onSave: (slip: Payslip, apply: boolean) => void; onSaveBatch: (slips: Payslip[]) => void }
const slipCount = (n: number) => n + (n === 1 ? ' payslip' : ' payslips')
const folderInput = { webkitdirectory: '' }
const button = 'min-h-[44px] px-3 rounded-xl bg-fill font-semibold'
export default function PayslipReview(props: Props) {
  const [open, setOpen] = useState(false)
  return <section className="py-3 border-t border-line">
    <button className={button} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close payslip review' : 'Import or review payslips'}</button>
    {open && <Review {...props} />}
  </section>
}
function Review({ history, income, onSave, onSaveBatch }: Props) {
  const [message, setMessage] = useState('')
  const [draft, setDraft] = useState<Payslip | null>(null)
  const [selected, select] = useState('')
  const [apply, setApply] = useState(false)
  const [text, setText] = useState('')
  const [pdf, setPdf] = useState<File | null>(null)
  const [batch, setBatch] = useState<File[] | null>(null)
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
  async function makeDraft(source: string) {
    const matched = readPayLines(source)
    const payMonth = payslipPayMonth(source)
    const model = ai && localModel()
    if (model && source.trim()) {
      try {
        const slip = await readWithLocalAI(model, source)
        return { ...slip, month: payMonth || slip.month, amounts: { ...slip.amounts, ...matched.amounts } }
      } catch {
        setMessage('On-device AI could not read the text. Check the locally matched figures below.')
      }
    }
    return { ...matched, month: payMonth }
  }

  async function reviewPdf(file: File) {
    setBusy(true)
    setApply(false)
    setText('')
    setDraft(null)
    setMessage('Reading PDF on this device…')
    try {
      const result = await readPayslipImport(file, ai ? localModel() : undefined, setMessage)
      setText(result.text)
      setMessage(result.text ? '' : 'No readable text found. You can enter the figures manually or skip this file.')
      setDraft(result.slip)
    } catch {
      setDraft({ month: '', amounts: {} })
      setMessage('Budge could not read this PDF. Enter the figures from the original or skip this file.')
    } finally { setBusy(false) }
  }

  async function startReview() {
    setBusy(true)
    setApply(false)
    setMessage('')
    try { setDraft(await makeDraft(text)) }
    finally { setBusy(false); setText('') }
  }
  if (batch) return <PayslipBatch files={batch} history={history} onCancel={() => setBatch(null)} onSave={slips => {
    onSaveBatch(slips)
    const latest = slips.map(slip => slip.month).sort().reverse()[0]
    if (latest) select(latest)
    setBatch(null)
    setMessage(slipCount(slips.length) + ' saved.')
  }} />

  return <div className="mt-3 space-y-3 text-[15px]">
    {pdf && <div className="text-label">
      <p className="break-words" aria-live="polite">{pdf.name}</p>
      {preview && <a className="inline-block underline min-h-[44px]" href={preview} target="_blank" rel="noreferrer">Open original payslip</a>}
    </div>}
    {!draft && !pdf && <div className="space-y-3">
      <p>Choose a folder or select multiple monthly GBP payslips for this income entry. Review the figures together and save the batch.</p>
      <label className="block">Import payslip PDFs
        <input className="block max-w-full" type="file" accept=".pdf,application/pdf" multiple disabled={busy} onChange={e => {
          const selected = Array.from(e.target.files ?? [])
          if (selected.length > 1) setBatch(selected)
          else if (selected[0]) { setPdf(selected[0]); void reviewPdf(selected[0]) }
        }} />
      </label>
      <label className="block">Import payslip folder
        <input {...folderInput} type="file" multiple className="block max-w-full" disabled={busy} onChange={e => {
          const pdfs = Array.from(e.target.files ?? []).filter(file => /\.pdf$/i.test(file.name) || file.type === 'application/pdf')
          if (pdfs.length) setBatch(pdfs)
          else setMessage('No PDFs found in that folder.')
        }} />
      </label>
      <label className="block">Payslip text
        <textarea className="block w-full p-2 rounded-xl bg-fill" rows={4} maxLength={24000} value={text} disabled={busy} onChange={e => setText(e.target.value)} spellCheck={false} />
      </label>
      <p className="text-caption text-muted">{ai ? 'AI reads the text on this device.' : 'This browser uses local matching to recognise labelled pay figures.'} Confirmed figures are saved with your budget.</p>
      <button className={button} disabled={busy} onClick={startReview}>{busy ? 'Reading…' : text.trim() ? 'Read pay figures' : 'Enter figures manually'}</button>
    </div>}
    {!draft && !pdf && ordered.length > 0 && <label className="block">Saved payslip month <select value={shown?.month} onChange={e => select(e.target.value)}>{ordered.map(s => <option key={s.month}>{s.month}</option>)}</select></label>}
    {shown && !(pdf && !draft) && <div key={pdf?.name ?? 'single'} className="space-y-2">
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
        {pdf && text && <details><summary className="cursor-pointer py-2 text-label">See recognised text</summary><pre className="whitespace-pre-wrap break-words max-h-48 overflow-auto text-caption">{text}</pre></details>}
        {history.some(s => s.month === draft.month) && <p>Saving replaces the figures already recorded for {draft.month}.</p>}
        {newest && <label className="flex items-center gap-2 min-h-[44px]"><input type="checkbox" checked={apply} onChange={e => setApply(e.target.checked)} /> Also use this take-home pay as the recurring monthly amount for {income}</label>}
        <button className={button + ' disabled:opacity-50'} disabled={!valid} onClick={() => {
          if (!valid) return
          onSave(draft, Boolean(newest && apply))
          select(draft.month)
          setPdf(null); setDraft(null); setApply(false); setText(''); setMessage('Confirmed figures saved.')
        }}>Save confirmed figures</button>
        {pdf && <button type="button" className={button + ' ml-2'} onClick={() => {
          setPdf(null); setDraft(null); setApply(false); setText(''); setMessage('')
        }}>Skip this payslip</button>}
      </>}
    </div>}
    <p role="status">{message}</p>
  </div>
}
