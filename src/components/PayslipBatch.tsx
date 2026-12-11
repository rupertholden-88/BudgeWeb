'use client'

import { useEffect, useState } from 'react'
import { payslipPayMonth } from '@/lib/childcareIncome'
import { localModel, readPayLines, readWithLocalAI } from '@/lib/localPayslip'
import { fieldKeys, payFields, validMonth, type Payslip } from '@/lib/payslip'
import { readPayslipPdf } from '@/lib/readPayslipPdf'

type Row = { file: File; slip: Payslip; included: boolean; unreadable: boolean; index: number }
const button = 'min-h-[44px] rounded-xl bg-fill px-3 font-semibold disabled:opacity-50'
const amount = (value?: number) => value == null ? '—' : value.toLocaleString('en-GB', { style: 'currency', currency: 'GBP' })
const ready = ({ slip }: Row) => validMonth(slip.month) && slip.amounts.net != null && slip.amounts.net >= 0
  && Object.values(slip.amounts).every(Number.isFinite)

export default function PayslipBatch({ files, history, onSave, onCancel }: {
  files: File[]; history: Payslip[]; onSave: (slips: Payslip[]) => void; onCancel: () => void
}) {
  const [rows, setRows] = useState<Row[]>([])
  const [progress, setProgress] = useState('')
  const [done, setDone] = useState(false)
  const [original, setOriginal] = useState<{ file: File; url: string } | null>(null)
  useEffect(() => () => { if (original) URL.revokeObjectURL(original.url) }, [original])

  useEffect(() => {
    let cancelled = false
    async function read() {
      const model = localModel()
      const useAI = await model?.availability().then(state => state === 'available').catch(() => false)
      const results: Row[] = []
      for (let index = 0; index < files.length; index++) {
        const file = files[index]
        if (cancelled) return
        setProgress('Reading PDF ' + (index + 1) + ' of ' + files.length + '…')
        let unreadable = false
        let slip: Payslip = { month: '', amounts: {} }
        try {
          const text = (await readPayslipPdf(file, () => {})).slice(0, 24000)
          if (cancelled) return
          const matched = readPayLines(text)
          // Batch months come from explicit dates printed in the document or manual review.
          slip = { ...matched, month: payslipPayMonth(text) }
          if (model && useAI && text.trim()) {
            const inferred = await readWithLocalAI(model, text).catch(() => null)
            if (inferred) slip.amounts = { ...inferred.amounts, ...matched.amounts }
          }
          unreadable = !text.trim()
        } catch { unreadable = true }
        results.push({ file, slip, included: true, unreadable, index })
      }
      if (!cancelled) {
        setRows(results)
        setDone(true)
      }
    }
    void read()
    return () => { cancelled = true }
  }, [files])

  const alreadySaved = new Set(history.map(slip => slip.month))
  const candidates = rows.filter(row => row.included && ready(row) && !alreadySaved.has(row.slip.month))
  const counts = new Map<string, number>()
  for (const { slip } of candidates) counts.set(slip.month, (counts.get(slip.month) ?? 0) + 1)
  const selected = candidates.filter(({ slip }) => counts.get(slip.month) === 1)
  const update = (index: number, change: Partial<Row>) => setRows(current =>
    current.map(row => row.index === index ? { ...row, ...change } : row))

  if (!done) return <div className="space-y-2">
    <p role="status">{progress || 'Preparing PDFs on this device…'}</p>
    <button type="button" className={button} onClick={onCancel}>Cancel import</button>
  </div>

  return <div className="space-y-3">
    <h3 className="font-semibold">Review {rows.length} payslip PDFs</h3>
    <p className="text-label text-muted">Check the month, take-home pay and bonuses before saving. Already saved months and rows that need attention are left out.</p>
    {rows.map(row => {
      const duplicate = (counts.get(row.slip.month) ?? 0) > 1
      const saved = alreadySaved.has(row.slip.month)
      const needsReview = !ready(row)
      return <details key={row.index} className="border border-line rounded-xl p-3">
        <summary className="cursor-pointer">
          <span className="font-semibold">{row.slip.month || 'Month needs review'}</span>
          <span className="block text-caption text-muted break-words">{row.file.name}</span>
          <span className="block text-label">{saved ? 'Already saved' : !row.included ? 'Excluded' : duplicate ? 'Duplicate month. Choose one slip.' : needsReview ? 'Needs review' : 'Take-home ' + amount(row.slip.amounts.net) + ' · Bonus ' + amount(row.slip.amounts.bonus)}</span>
        </summary>
        <div className="space-y-2 pt-2">
          {row.unreadable && <p className="text-label">Budge couldn’t read this PDF. You can enter the figures from the original.</p>}
          {original?.file === row.file
            ? <a href={original.url} target="_blank" rel="noreferrer" className="underline block">View original PDF</a>
            : <button type="button" className="min-h-[44px] underline" onClick={() => setOriginal({ file: row.file, url: URL.createObjectURL(row.file) })}>Prepare original PDF to view</button>}
          <label className="flex items-center gap-2 min-h-[44px]"><input type="checkbox" checked={row.included && !saved} disabled={saved} onChange={e => update(row.index, { included: e.target.checked })} /> Include this payslip</label>
          <label className="flex items-center justify-between gap-2 min-h-[44px]">Pay month
            <input type="month" className="w-36 rounded-lg p-2 bg-fill" value={row.slip.month} onChange={e => update(row.index, { slip: { ...row.slip, month: e.target.value } })} />
          </label>
          {fieldKeys.map(field => <label key={field} className="flex items-center justify-between gap-2 min-h-[44px]">
            {payFields[field]}
            <input type="number" step="0.01" className="w-28 rounded-lg p-2 bg-fill text-right" defaultValue={row.slip.amounts[field]} onChange={e => {
              const amounts = { ...row.slip.amounts }
              if (!e.target.value && !e.target.validity.badInput) delete amounts[field]
              else amounts[field] = e.target.valueAsNumber
              update(row.index, { slip: { ...row.slip, amounts } })
            }} />
          </label>)}
        </div>
      </details>
    })}
    <div className="sticky bottom-0 bg-bg border-t border-line py-2 flex flex-wrap gap-2">
      <button type="button" className="min-h-[44px] rounded-xl bg-ink text-on-ink px-3 font-semibold disabled:opacity-50"
        disabled={!selected.length} onClick={() => onSave(selected.map(row => row.slip))}>Save {selected.length} payslips</button>
      <button type="button" className={button} onClick={onCancel}>Cancel</button>
      {selected.length < rows.length && <p className="w-full text-caption text-muted m-0">{rows.length - selected.length} will be left out of this import.</p>}
    </div>
  </div>
}
