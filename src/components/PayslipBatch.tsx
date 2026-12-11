'use client'

import { useEffect, useState } from 'react'
import { localModel } from '@/lib/localPayslip'
import { fieldKeys, payFields, validMonth, type Payslip } from '@/lib/payslip'
import { periodTaxablePay } from '@/lib/payslipHistory'
import { readPayslipImport } from '@/lib/readPayslipImport'

type Row = { file: File; slip: Payslip; included: boolean; text: string; error?: string; index: number }
const button = 'min-h-[44px] rounded-xl bg-fill px-3.5 font-semibold cursor-pointer disabled:opacity-50'
const amount = (value?: number) => value == null ? '—' : value.toLocaleString('en-GB', { style: 'currency', currency: 'GBP' })
const fileLabel = (file: File) => (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
const ready = ({ slip }: Row) => validMonth(slip.month) && slip.amounts.net != null && slip.amounts.net >= 0
  && Object.values(slip.amounts).every(Number.isFinite)

function describePdfError(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    if (error.name === 'PasswordException') return 'This PDF is password-protected. Import an unlocked copy.'
    if (/20 MB|six pages/i.test(error.message)) return error.message
  }
  return fallback
}

export default function PayslipBatch({ files, history, income, currentAmount, onSave, onCancel }: {
  files: File[]
  history: Payslip[]
  income?: string
  currentAmount?: number
  onSave: (slips: Payslip[], applyLatest: boolean) => void
  onCancel: () => void
}) {
  const [rows, setRows] = useState<Row[]>([])
  const [progress, setProgress] = useState('')
  const [done, setDone] = useState(false)
  const [applyLatest, setApplyLatest] = useState((currentAmount ?? 0) === 0)
  const [retrying, setRetrying] = useState<number | null>(null)
  const [original, setOriginal] = useState<{ file: File; url: string } | null>(null)
  useEffect(() => () => { if (original) URL.revokeObjectURL(original.url) }, [original])

  const alreadySaved = new Set(history.map(slip => slip.month))

  useEffect(() => {
    let cancelled = false
    const existingMonths = new Set(history.map(slip => slip.month))
    async function read() {
      const model = localModel()
      const useAI = await model?.availability().then(state => state === 'available').catch(() => false)
      const results: Row[] = []
      for (let index = 0; index < files.length; index++) {
        const file = files[index]
        if (cancelled) return
        setProgress(`Reading PDF ${index + 1} of ${files.length}…`)
        const prefix = `PDF ${index + 1} of ${files.length} · `
        let row: Row = { file, slip: { month: '', amounts: {} }, included: true, text: '', index }
        try {
          const result = await readPayslipImport(file, useAI ? model : undefined, message => {
            if (!cancelled) setProgress(prefix + message)
          })
          const isSaved = Boolean(result.slip.month && existingMonths.has(result.slip.month))
          row = { ...row, ...result, included: !isSaved }
        } catch (error) {
          row.error = describePdfError(error, 'Budge couldn’t open this PDF. Try opening the original to check the file.')
          row.included = false
        }
        results.push(row)
      }
      if (!cancelled) {
        results.sort((a, b) => {
          if (a.slip.month && b.slip.month) return b.slip.month.localeCompare(a.slip.month)
          if (a.slip.month) return -1
          if (b.slip.month) return 1
          return fileLabel(a.file).localeCompare(fileLabel(b.file))
        })
        setRows(results)
        setDone(true)
      }
    }
    void read()
    return () => { cancelled = true }
  }, [files]) // eslint-disable-line react-hooks/exhaustive-deps

  const candidates = rows.filter(row => row.included && ready(row))
  const counts = new Map<string, number>()
  for (const { slip } of candidates) counts.set(slip.month, (counts.get(slip.month) ?? 0) + 1)
  const selected = candidates.filter(({ slip }) => counts.get(slip.month) === 1)
  const replacingCount = selected.filter(row => alreadySaved.has(row.slip.month)).length
  const needsAttentionRows = rows.filter(row => row.included && (!ready(row) || (counts.get(row.slip.month) ?? 0) > 1))
  const autoExpandAttention = needsAttentionRows.length > 0 && needsAttentionRows.length <= 5

  const latestSelected = [...selected].sort((a, b) => b.slip.month.localeCompare(a.slip.month))[0]?.slip
  const isNewestOverall = Boolean(latestSelected && !history.some(s => s.month > latestSelected.month))

  const update = (index: number, change: Partial<Row>) => setRows(current =>
    current.map(row => row.index === index ? { ...row, ...change } : row))

  async function retry(row: Row) {
    setRetrying(row.index)
    try {
      const { text, slip } = await readPayslipImport(row.file, undefined, () => {}, true)
      update(row.index, {
        text,
        slip,
        included: Boolean(text),
        error: text ? undefined : 'OCR did not find readable text.',
      })
    } catch (error) {
      update(row.index, { error: describePdfError(error, 'OCR couldn’t read this PDF.') })
    } finally { setRetrying(null) }
  }

  if (!done) return <div className="space-y-3 py-2">
    <p role="status" className="text-body font-medium m-0">{progress || 'Preparing PDFs on this device…'}</p>
    <p className="text-caption text-muted m-0">Your PDFs are read locally in this browser and are never uploaded.</p>
    <button type="button" className={button} onClick={onCancel}>Cancel import</button>
  </div>

  const savedSkippedCount = rows.filter(r => !r.included && alreadySaved.has(r.slip.month)).length

  return <div className="space-y-3">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h3 className="font-semibold m-0">Review {rows.length} {rows.length === 1 ? 'payslip PDF' : 'payslip PDFs'}</h3>
      <span className="text-caption text-muted num">
        {selected.length} ready{savedSkippedCount > 0 ? ` · ${savedSkippedCount} already saved` : ''}{needsAttentionRows.length > 0 ? ` · ${needsAttentionRows.length} need review` : ''}
      </span>
    </div>
    {!selected.length && (
      <p className="text-label text-muted m-0" role="status">
        {savedSkippedCount === rows.length && rows.length > 0
          ? 'Every month in this selection is already saved. Use the button below or expand a row if you want to replace saved figures.'
          : 'No payslips are ready to save yet. Expand a row below to fill in missing details or retry with OCR.'}
      </p>
    )}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-label text-muted m-0">Check the month, take-home pay and any bonuses before saving.</p>
      {savedSkippedCount > 0 && (
        <button
          type="button"
          className="min-h-[38px] px-3 rounded-xl bg-fill text-caption font-semibold cursor-pointer"
          onClick={() => setRows(cur => cur.map(r => !r.error && alreadySaved.has(r.slip.month) ? { ...r, included: true } : r))}
        >
          Include {savedSkippedCount} already-saved {savedSkippedCount === 1 ? 'month' : 'months'}
        </button>
      )}
    </div>
    {rows.map(row => {
      const duplicate = row.included && (counts.get(row.slip.month) ?? 0) > 1
      const saved = Boolean(row.slip.month && alreadySaved.has(row.slip.month))
      const needsReview = !ready(row)
      const taxable = periodTaxablePay(row.slip)
      const statusText = !row.included
        ? (saved ? 'Already saved · unticked (expand to replace)' : row.error ? 'Skipped · could not read PDF' : 'Excluded')
        : duplicate
          ? 'Duplicate month in batch · untick one or change month'
          : needsReview
            ? 'Needs review · enter month or take-home pay'
            : `${saved ? 'Replaces saved month · ' : ''}Take-home ${amount(row.slip.amounts.net)}${taxable != null ? ` · Taxable ${amount(taxable)}` : ''}${row.slip.amounts.gross != null ? ` · Gross ${amount(row.slip.amounts.gross)}` : ''}${row.slip.amounts.bonus != null ? ` · Bonus ${amount(row.slip.amounts.bonus)}` : ''}`
      return <details key={row.index} open={autoExpandAttention && row.included && (needsReview || duplicate)} className="border border-line rounded-xl p-3">
        <summary className="cursor-pointer">
          <span className="font-semibold num">{row.slip.month || 'Month needs review'}</span>
          <span className="block text-caption text-muted break-words">{fileLabel(row.file)}</span>
          <span className={`block text-label num ${row.included && (needsReview || duplicate) ? 'text-warn font-medium' : 'text-ink-2'}`}>{statusText}</span>
        </summary>
        <div className="space-y-2 pt-2">
          {row.error && <p className="text-label text-warn m-0">{row.error}</p>}
          {!row.text && !row.error && <p className="text-label m-0">No readable text found in this PDF.</p>}
          {row.text && <details><summary className="cursor-pointer py-2 text-label">See recognised text</summary><pre className="whitespace-pre-wrap break-words max-h-40 overflow-auto text-caption bg-fill p-2 rounded-lg">{row.text}</pre></details>}
          {needsReview && <button type="button" disabled={retrying != null} className={button} onClick={() => void retry(row)}>{retrying === row.index ? 'Reading with OCR…' : 'Retry with OCR'}</button>}
          {original?.file === row.file
            ? <a href={original.url} target="_blank" rel="noreferrer" className="underline block min-h-[44px] py-2 text-label">View original PDF</a>
            : <button type="button" className="min-h-[44px] underline text-label cursor-pointer" onClick={() => setOriginal({ file: row.file, url: URL.createObjectURL(row.file) })}>Prepare original PDF to view</button>}
          <label className="flex items-center gap-2 min-h-[44px] text-label">
            <input type="checkbox" checked={row.included} onChange={e => update(row.index, { included: e.target.checked })} />
            {saved ? `Include and replace saved figures for ${row.slip.month}` : 'Include this payslip'}
          </label>
          <label className="flex items-center justify-between gap-2 min-h-[44px] text-label">Pay month
            <input type="month" className="w-40 rounded-lg p-2 bg-fill" value={row.slip.month} onChange={e => update(row.index, { slip: { ...row.slip, month: e.target.value }, included: true })} />
          </label>
          {fieldKeys.map(field => <label key={field} className="flex items-center justify-between gap-2 min-h-[44px] text-label">
            {payFields[field]}
            <input type="number" step="0.01" className="w-32 rounded-lg p-2 bg-fill text-right num" value={Number.isFinite(row.slip.amounts[field]) ? row.slip.amounts[field] : ''} placeholder="Unlisted" onChange={e => {
              const amounts = { ...row.slip.amounts }
              if (!e.target.value && !e.target.validity.badInput) delete amounts[field]
              else amounts[field] = e.target.valueAsNumber
              update(row.index, { slip: { ...row.slip, amounts }, included: true })
            }} />
          </label>)}
        </div>
      </details>
    })}
    {isNewestOverall && latestSelected?.amounts.net != null && income && (
      <label className="flex items-center gap-2.5 min-h-[44px] text-label pt-1">
        <input type="checkbox" checked={applyLatest} onChange={e => setApplyLatest(e.target.checked)} />
        <span>Also set recurring monthly amount for <strong>{income}</strong> to {amount(latestSelected.amounts.net)} ({latestSelected.month})</span>
      </label>
    )}
    <div className="sticky bottom-0 bg-bg border-t border-line py-2.5 flex flex-wrap items-center gap-2">
      <button type="button" className="min-h-[44px] rounded-xl bg-ink text-on-ink px-4 font-semibold cursor-pointer disabled:opacity-50"
        disabled={!selected.length || retrying != null} onClick={() => onSave(selected.map(row => row.slip), Boolean(isNewestOverall && applyLatest))}>
        Save {selected.length} {selected.length === 1 ? 'payslip' : 'payslips'}
        {replacingCount > 0 ? ` (${replacingCount} updated)` : ''}
      </button>
      <button type="button" className={button} onClick={onCancel}>Back to files</button>
      {selected.length < rows.length && <p className="w-full text-caption text-muted m-0">{rows.length - selected.length} {rows.length - selected.length === 1 ? 'file' : 'files'} left out of this import.</p>}
    </div>
  </div>
}
