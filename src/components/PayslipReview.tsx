'use client'

import { Component, useEffect, useState, type ReactNode } from 'react'
import { FolderOpen, FileUp, Trash2 } from 'lucide-react'
import { changes, fieldKeys, payFields, previousMonth, validMonth, type Payslip } from '@/lib/payslip'
import { pickedPayslip } from '@/lib/pickedPayslip'
import PayslipBatch from './PayslipBatch'
import { payslipPayMonth } from '@/lib/childcareIncome'
import { enrichPayslipTaxMeta, readPayslipImport } from '@/lib/readPayslipImport'
import { availablePayModel, type LocalModel, readPayLines, readWithLocalAI } from '@/lib/localPayslip'
import { effectiveBonusesByMonth, periodTaxablePay, summarizePayslips } from '@/lib/payslipHistory'

type Props = {
  history: Payslip[]
  income: string
  currentAmount?: number
  defaultOpen?: boolean
  onSave: (slip: Payslip, apply: boolean) => void
  onSaveBatch: (slips: Payslip[], applyLatest: boolean) => void
  onDelete?: (month: string) => void
  onApplyAmount?: (amount: number) => void
}

const slipCount = (n: number) => `${n} ${n === 1 ? 'payslip' : 'payslips'}`
const folderInput: Record<string, string> = { webkitdirectory: '', directory: '' }
const button = 'min-h-[44px] px-3.5 rounded-xl bg-fill font-semibold cursor-pointer disabled:opacity-50'
const gbp = (n?: number | null) => n == null ? '—' : n.toLocaleString('en-GB', { style: 'currency', currency: 'GBP' })
const fmtMonthLabel = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  if (!y || !m) return ym
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
}
const filePath = (file: File) => (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
const fileKey = (file: File) => `${filePath(file)}:${file.size}:${file.lastModified}`
const isPdfFile = (file: File) => {
  const base = file.name.split('/').pop() ?? file.name
  if (base.startsWith('._') || base === '.DS_Store' || file.size <= 0) return false
  return /\.pdf$/i.test(base) || file.type === 'application/pdf'
}

type FsEntry = {
  isFile: boolean
  isDirectory: boolean
  name: string
  fullPath?: string
  file?: (ok: (file: File) => void, err?: (e: unknown) => void) => void
  createReader?: () => { readEntries: (ok: (entries: FsEntry[]) => void, err?: (e: unknown) => void) => void }
}

async function readDroppedEntries(dataTransfer: DataTransfer): Promise<File[]> {
  const items = Array.from(dataTransfer.items ?? [])
  const entries = items
    .map(item => (item.webkitGetAsEntry?.() ?? null) as FsEntry | null)
    .filter((e): e is FsEntry => e != null)
  if (!entries.length) return Array.from(dataTransfer.files ?? [])

  const collected: File[] = []
  async function walk(entry: FsEntry) {
    if (entry.isFile && entry.file) {
      const f = await new Promise<File | null>(resolve => entry.file!(file => resolve(file), () => resolve(null)))
      if (f) {
        if (entry.fullPath && !(f as File & { webkitRelativePath?: string }).webkitRelativePath) {
          try {
            Object.defineProperty(f, 'webkitRelativePath', { value: entry.fullPath.replace(/^\//, '') })
          } catch { /* keep bare filename if read-only */ }
        }
        collected.push(f)
      }
    } else if (entry.isDirectory && entry.createReader) {
      if (entry.name.startsWith('.')) return
      const reader = entry.createReader()
      while (true) {
        const batch = await new Promise<FsEntry[]>(resolve => reader.readEntries(res => resolve(res), () => resolve([])))
        if (!batch.length) break
        for (const child of batch) await walk(child)
      }
    }
  }
  for (const entry of entries) await walk(entry)
  return collected.length ? collected : Array.from(dataTransfer.files ?? [])
}

class ImportBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() {
    if (!this.state.failed) return this.props.children
    return <div className="py-3" role="alert">
      <p>Budge couldn’t display the payslip importer. Check your saved months before trying again.</p>
      <button type="button" className={button} onClick={() => this.setState({ failed: false })}>Reopen importer</button>
    </div>
  }
}

export default function PayslipReview(props: Props) {
  return <ImportBoundary><PayslipPanel {...props} /></ImportBoundary>
}

function PayslipPanel(props: Props) {
  const [open, setOpen] = useState(Boolean(props.defaultOpen))
  const summary = summarizePayslips(props.history)
  return <section className="py-3 border-t border-line">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" className={button} aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide payslip importer & history' : props.history.length > 0 ? `Import or review payslips (${props.history.length})` : 'Import payslips or folder'}
      </button>
      {!open && summary && (
        <span className="text-caption text-muted num">
          {fmtMonthLabel(summary.fromMonth)}{summary.fromMonth !== summary.toMonth ? ` – ${fmtMonthLabel(summary.toMonth)}` : ''}
          {summary.averageNet != null ? ` · avg ${gbp(summary.averageNet)}/mo` : ''}
        </span>
      )}
    </div>
    {open && <Review {...props} />}
  </section>
}

function Review({ history, income, currentAmount, onSave, onSaveBatch, onDelete, onApplyAmount }: Props) {
  const [message, setMessage] = useState('')
  const [draft, setDraft] = useState<Payslip | null>(null)
  const [selected, select] = useState('')
  const [apply, setApply] = useState((currentAmount ?? 0) === 0)
  const [text, setText] = useState('')
  const [pdf, setPdf] = useState<File | null>(null)
  const [queue, setQueue] = useState<File[]>([])
  const [batch, setBatch] = useState<File[] | null>(null)
  const [dragging, setDragging] = useState(false)
  const [preview, setPreview] = useState('')
  const [ai, setAI] = useState<LocalModel>()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    void availablePayModel().then(model => {
      // LanguageModel can be a constructor, so wrap it in a state updater.
      if (active) setAI(() => model)
    })
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (!pdf) { setPreview(''); return }
    let url: string
    try { url = URL.createObjectURL(pdf) }
    catch { setPreview(''); return }
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [pdf])

  const ordered = [...history].sort((a, b) => b.month.localeCompare(a.month))
  const summary = summarizePayslips(history)
  const shown = draft ?? ordered.find(s => s.month === selected) ?? ordered[0]
  const previous = shown && history.find(s => s.month === previousMonth(shown.month))
  const differences = shown && previous ? changes(shown, previous) : []
  const newest = draft && !history.some(s => s.month > draft.month)
  const valid = draft && validMonth(draft.month) && draft.amounts.net != null && draft.amounts.net >= 0 && Object.values(draft.amounts).every(Number.isFinite)

  function mergeIntoQueue(picked: File[]) {
    if (!picked.length) return
    const pdfs = picked.filter(isPdfFile)
    if (!pdfs.length) {
      setMessage('No readable PDF files were found in that selection.')
      return
    }
    setQueue(current => {
      const seen = new Set(current.map(fileKey))
      const added = pdfs.filter(f => {
        const k = fileKey(f)
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
      const total = current.length + added.length
      setMessage(added.length < pdfs.length
        ? `Added ${slipCount(added.length)} (${pdfs.length - added.length} already in list). ${slipCount(total)} queued.`
        : '')
      return [...current, ...added]
    })
  }

  async function chooseOne(input: HTMLInputElement) {
    const file = input.files?.[0]
    if (!file || busy) return
    setBusy(true)
    setMessage('Opening your PDF on this device…')
    try {
      const copy = await pickedPayslip(file)
      setPdf(copy)
      await reviewPdf(copy)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Choose a downloaded copy of your PDF.')
    } finally {
      input.value = ''
      setBusy(false)
    }
  }

  function addFromInput(input: HTMLInputElement) {
    const picked = Array.from(input.files ?? [])
    input.value = ''
    mergeIntoQueue(picked)
  }

  async function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragging(false)
    if (busy) return
    const dropped = await readDroppedEntries(e.dataTransfer)
    mergeIntoQueue(dropped)
  }

  async function makeDraft(source: string) {
    const matched = readPayLines(source)
    const payMonth = payslipPayMonth(source)
    const model = ai
    if (model && source.trim()) {
      try {
        const slip = await readWithLocalAI(model, source)
        return enrichPayslipTaxMeta(source, { ...slip, month: payMonth || slip.month, amounts: { ...slip.amounts, ...matched.amounts } })
      } catch {
        setMessage('On-device AI could not read the text. Check the locally matched figures below.')
      }
    }
    return enrichPayslipTaxMeta(source, { ...matched, month: payMonth })
  }

  async function reviewPdf(file: File) {
    setBusy(true)
    setApply((currentAmount ?? 0) === 0)
    setText('')
    setDraft(null)
    setMessage('Reading PDF on this device…')
    try {
      const result = await readPayslipImport(file, ai, setMessage)
      setText(result.text)
      setMessage(!result.text ? 'No readable text found. Enter the figures manually or go back to files.'
        : !validMonth(result.slip.month) || result.slip.amounts.net == null
          ? 'Check the pay month and take-home pay. Fill in any missing values before saving.' : '')
      setDraft(result.slip)
    } catch (err) {
      setDraft({ month: '', amounts: {} })
      setMessage(err instanceof Error && err.name === 'PasswordException'
        ? 'This PDF is password-protected. Choose an unlocked copy or enter the figures manually.'
        : err instanceof Error && /20 MB|six pages/i.test(err.message)
        ? err.message
        : 'Budge could not read this PDF. Enter the figures from the original or go back to files.')
    } finally { setBusy(false) }
  }

  async function startReview() {
    setBusy(true)
    setApply((currentAmount ?? 0) === 0)
    setMessage('')
    try { setDraft(await makeDraft(text)) }
    finally { setBusy(false); setText('') }
  }

  if (batch) return <PayslipBatch
    files={batch}
    model={ai}
    history={history}
    income={income}
    currentAmount={currentAmount}
    onCancel={() => setBatch(null)}
    onSave={(slips, applyLatest) => {
      onSaveBatch(slips, applyLatest)
      const latest = slips.map(slip => slip.month).sort().reverse()[0]
      if (latest) select(latest)
      setBatch(null)
      setQueue([])
      setMessage(`${slipCount(slips.length)} saved to ${income}.`)
    }}
  />

  return <div className="mt-3 space-y-4 text-[15px]">
    {message && <p role="status" className="text-label text-muted m-0">{message}</p>}
    {pdf && <div className="text-label flex flex-wrap items-center justify-between gap-2 bg-fill rounded-xl px-3 py-2">
      <span className="min-w-0 break-all font-medium" aria-live="polite">{filePath(pdf)}</span>
      {preview && <a className="inline-flex items-center underline min-h-[44px]" href={preview} target="_blank" rel="noreferrer">Open original PDF</a>}
    </div>}

    {!draft && !pdf && <div className="space-y-3">
      <div
        onDragOver={e => { e.preventDefault(); if (!dragging) setDragging(true) }}
        onDragLeave={e => { if (e.currentTarget === e.target) setDragging(false) }}
        onDrop={e => void handleDrop(e)}
        className={`rounded-2xl border border-dashed p-4 transition-colors ${dragging ? 'border-ink bg-fill' : 'border-line-2'}`}
      >
        <p className="m-0 text-label text-ink font-medium">
          Import monthly GBP payslips
        </p>
        <p className="mt-1 mb-3 text-caption text-muted">
          {queue.length ? 'Add more files or review the list below.' : 'Choose one PDF to review immediately, or add several files before reviewing.'} PDFs stay on this device. Only confirmed figures are saved with your budget.
        </p>
        <div className="flex flex-wrap gap-2">
          {!queue.length && <label className="inline-flex items-center gap-2 min-h-[44px] rounded-xl bg-ink text-on-ink px-4 font-semibold cursor-pointer focus-within:ring-2">
            <FileUp size={16} aria-hidden="true" />
            {busy ? 'Opening…' : 'Choose one PDF'}
            <input className="sr-only" type="file" accept="application/pdf" disabled={busy} onChange={e => void chooseOne(e.currentTarget)} />
          </label>}
          <label className={`${button} inline-flex items-center gap-2`}>
            <FileUp size={16} aria-hidden="true" />
            <span>{queue.length ? 'Add more PDFs' : 'Add multiple PDFs'}</span>
            <input className="sr-only" type="file" accept=".pdf,application/pdf" multiple disabled={busy} onChange={e => addFromInput(e.currentTarget)} />
          </label>
          <label className={`${button} inline-flex items-center gap-2`}>
            <FolderOpen size={16} aria-hidden="true" />
            <span>{queue.length ? 'Add another folder' : 'Choose a payslip folder'}</span>
            <input {...folderInput} type="file" multiple className="sr-only" disabled={busy} onChange={e => addFromInput(e.currentTarget)} />
          </label>
        </div>
      </div>

      {queue.length > 0 && <div className="rounded-xl border border-line p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="font-semibold m-0" role="status">{slipCount(queue.length)} queued for review</p>
          <button type="button" className="min-h-[44px] px-2 text-caption text-muted underline cursor-pointer" onClick={() => { setQueue([]); setMessage('') }}>Clear list</button>
        </div>
        <ul className="list-none p-0 m-0 max-h-44 overflow-auto divide-y divide-line">
          {queue.map((file, index) => <li key={fileKey(file)} className="flex items-center justify-between gap-2 py-1">
            <span className="min-w-0 break-words text-label">{filePath(file)}</span>
            <button type="button" className="shrink-0 min-h-[40px] px-2 underline text-caption text-muted cursor-pointer" aria-label={`Remove ${filePath(file)}`}
              onClick={() => setQueue(current => current.filter((_, position) => position !== index))}>Remove</button>
          </li>)}
        </ul>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button type="button" className="min-h-[44px] rounded-xl bg-ink text-on-ink px-4 font-semibold cursor-pointer"
            onClick={() => {
              if (queue.length === 1) { setPdf(queue[0]); void reviewPdf(queue[0]) }
              else setBatch(queue)
            }}>Review {slipCount(queue.length)}</button>
          <span className="text-caption text-muted">You can add more files or folders before reviewing.</span>
        </div>
      </div>}

      {!busy && queue.length === 0 && (
        <details className="text-label">
          <summary className="cursor-pointer min-h-[44px] py-2 text-muted underline underline-offset-2">
            Paste payslip text or enter a month manually
          </summary>
          <div className="space-y-2.5 pt-2">
            <label className="block">Payslip text
              <textarea className="block w-full p-2.5 mt-1 rounded-xl bg-fill" rows={4} maxLength={24000} value={text} disabled={busy} onChange={e => setText(e.target.value)} spellCheck={false} />
            </label>
            <p className="text-caption text-muted m-0">{ai ? 'AI reads the text on this device.' : 'This browser uses local matching to recognise labelled pay figures.'} Confirmed figures are saved with your budget.</p>
            <button type="button" className={button} disabled={busy} onClick={() => void startReview()}>{busy ? 'Reading…' : text.trim() ? 'Read pay figures' : 'Enter figures manually'}</button>
          </div>
        </details>
      )}
    </div>}

    {/* Recorded financial history summary & monthly table */}
    {!draft && !pdf && summary && (
      <div className="rounded-2xl bg-fill p-4 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-[16px] font-semibold m-0">Recorded pay history</h3>
            <p className="text-caption text-muted m-0 mt-0.5">
              {slipCount(summary.count)} · {fmtMonthLabel(summary.fromMonth)}{summary.fromMonth !== summary.toMonth ? ` to ${fmtMonthLabel(summary.toMonth)}` : ''}
            </p>
          </div>
          {onApplyAmount && summary.latestNet != null && Math.round((currentAmount ?? 0) * 100) !== Math.round(summary.latestNet * 100) && (
            <button
              type="button"
              onClick={() => {
                onApplyAmount(summary.latestNet!)
                setMessage(`Updated ${income} recurring monthly amount to ${gbp(summary.latestNet)}.`)
              }}
              className="min-h-[40px] px-3 rounded-xl bg-ink text-on-ink text-caption font-semibold cursor-pointer"
            >
              Use {gbp(summary.latestNet)} in Budget
            </button>
          )}
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 m-0">
          <div className="rounded-xl bg-panel p-2.5">
            <dt className="text-caption text-muted">Latest take-home</dt>
            <dd className="m-0 mt-0.5 font-semibold num">{gbp(summary.latestNet)}</dd>
            <dd className="m-0 text-caption text-muted">{fmtMonthLabel(summary.toMonth)}</dd>
          </div>
          <div className="rounded-xl bg-panel p-2.5">
            <dt className="text-caption text-muted">Average take-home</dt>
            <dd className="m-0 mt-0.5 font-semibold num">{gbp(summary.averageNet)}</dd>
            <dd className="m-0 text-caption text-muted">across {summary.count} {summary.count === 1 ? 'month' : 'months'}</dd>
          </div>
          <div className="rounded-xl bg-panel p-2.5">
            <dt className="text-caption text-muted">Bonuses &amp; extra pay</dt>
            <dd className="m-0 mt-0.5 font-semibold num">{summary.bonusesInferred && summary.totalBonuses > 0 ? `~${gbp(summary.totalBonuses)}` : gbp(summary.totalBonuses)}</dd>
            <dd className="m-0 text-caption text-muted">
              {summary.bonusMonths > 0
                ? `in ${summary.bonusMonths} ${summary.bonusMonths === 1 ? 'month' : 'months'}${summary.bonusesInferred ? ' · est. from spikes' : ''}`
                : 'none recorded'}
            </dd>
          </div>
          <div className="rounded-xl bg-panel p-2.5">
            <dt className="text-caption text-muted">Latest pension</dt>
            <dd className="m-0 mt-0.5 font-semibold num">
              {summary.latestEmployeePension != null || summary.latestEmployerPension != null
                ? gbp((summary.latestEmployeePension ?? 0) + (summary.latestEmployerPension ?? 0))
                : '—'}
            </dd>
            <dd className="m-0 text-caption text-muted">
              {summary.latestEmployeePension != null || summary.latestEmployerPension != null
                ? `you ${gbp(summary.latestEmployeePension)} · er ${gbp(summary.latestEmployerPension)}`
                : 'unlisted on slips'}
            </dd>
          </div>
        </dl>

        {(() => {
          const hasGross = ordered.some(s => s.amounts.gross != null)
          const hasBasic = ordered.some(s => s.amounts.basic != null)
          const detectedBonuses = effectiveBonusesByMonth(history)
          return (
            <>
              <div className="overflow-x-auto max-h-60 overflow-y-auto rounded-xl bg-panel border border-line">
                <table className="w-full text-label num border-collapse">
                  <thead>
                    <tr className="text-muted text-left border-b border-line">
                      <th className="py-2 px-3 font-medium">Month</th>
                      <th className="py-2 px-2 text-right font-medium">Take-home</th>
                      <th className="py-2 px-2 text-right font-medium">Taxable</th>
                      {hasGross && <th className="py-2 px-2 text-right font-medium">Gross</th>}
                      {!hasGross && hasBasic && <th className="py-2 px-2 text-right font-medium">Basic</th>}
                      <th className="py-2 px-3 text-right font-medium">Bonus / extra</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ordered.map(s => {
                      const isSelected = shown?.month === s.month
                      const bonus = detectedBonuses.get(s.month)
                      return (
                        <tr
                          key={s.month}
                          onClick={() => select(s.month)}
                          className={`border-t border-line cursor-pointer ${isSelected ? 'bg-fill font-semibold' : 'hover:bg-fill/50'}`}
                        >
                          <td className="py-2 px-3">{fmtMonthLabel(s.month)}</td>
                          <td className="py-2 px-2 text-right">{gbp(s.amounts.net)}</td>
                          <td className="py-2 px-2 text-right text-muted">{gbp(periodTaxablePay(s))}</td>
                          {hasGross && <td className="py-2 px-2 text-right text-muted">{gbp(s.amounts.gross)}</td>}
                          {!hasGross && hasBasic && <td className="py-2 px-2 text-right text-muted">{gbp(s.amounts.basic)}</td>}
                          <td className="py-2 px-3 text-right text-muted" title={bonus?.inferred ? 'Estimated from taxable pay above surrounding regular months' : undefined}>
                            {bonus ? `${bonus.inferred ? '~' : ''}${gbp(bonus.amount)}` : '—'}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {summary.bonusesInferred && (
                <p className="text-caption text-muted m-0">
                  Figures marked ~ are estimated from one-off taxable pay spikes above surrounding regular months.
                </p>
              )}
            </>
          )
        })()}
      </div>
    )}

    {shown && !(pdf && !draft) && <div key={pdf ? filePath(pdf) : (draft ? 'draft' : shown.month)} className="space-y-2.5 border-t border-line pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold m-0">
          {draft ? 'Check the figures against your payslip' : `Confirmed figures · ${fmtMonthLabel(shown.month)}`}
        </h3>
        {!draft && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => { setDraft({ month: shown.month, amounts: { ...shown.amounts } }); setApply(false) }}
              className="min-h-[40px] px-3 rounded-xl bg-fill text-caption font-semibold cursor-pointer"
            >
              Edit month
            </button>
            {onDelete && (
              <button
                type="button"
                aria-label={`Remove payslip for ${shown.month}`}
                onClick={() => {
                  onDelete(shown.month)
                  setMessage(`Removed payslip for ${fmtMonthLabel(shown.month)}.`)
                }}
                className="min-h-[40px] px-2.5 rounded-xl bg-fill text-caption text-neg font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 size={13} aria-hidden="true" /> Remove
              </button>
            )}
          </div>
        )}
      </div>
      {draft && (
        <label className="flex items-center justify-between gap-2 min-h-[44px]">
          <span>Pay month</span>
          <input type="month" className="w-40 rounded-lg p-2 bg-fill" value={draft.month} onChange={e => { setDraft({ ...draft, month: e.target.value }); setApply(false) }} />
        </label>
      )}
      {fieldKeys.filter(k => draft || shown.amounts[k] != null).map(k => (
        <label key={k} className="flex items-center justify-between gap-2 min-h-[44px]">
          <span>{payFields[k]}</span>
          {draft ? (
            <input
              aria-label={`${payFields[k]} in pounds`}
              className="w-32 rounded-lg p-2 bg-fill text-right num"
              type="number"
              step="0.01"
              value={Number.isFinite(draft.amounts[k]) ? draft.amounts[k] : ''}
              placeholder="Unlisted"
              onChange={e => {
                const amounts = { ...draft.amounts }
                if (!e.target.value && !e.target.validity.badInput) delete amounts[k]
                else amounts[k] = e.target.valueAsNumber
                setDraft({ ...draft, amounts })
              }}
            />
          ) : (
            <span className="num">{gbp(shown.amounts[k])}</span>
          )}
        </label>
      ))}
      <div className="pt-1">
        <h4 className="font-semibold text-label m-0 mb-1">Month-on-month change</h4>
        {draft && !validMonth(draft.month) ? (
          <p className="text-label text-muted m-0">Choose the pay month to compare figures.</p>
        ) : previous ? (
          <>
            <p className="text-caption text-muted m-0 mb-1">Compared with {fmtMonthLabel(previous.month)}</p>
            {differences.length ? (
              <ul className="m-0 pl-4 text-label space-y-0.5">{differences.map(d => <li key={d.key}>{payFields[d.key]} · {d.change}</li>)}</ul>
            ) : (
              <p className="text-label text-muted m-0">The reported figures match the previous month.</p>
            )}
          </>
        ) : (
          <p className="text-label text-muted m-0">No payslip recorded for {fmtMonthLabel(previousMonth(shown.month))} to compare against.</p>
        )}
      </div>
      {draft && <>
        {pdf && text && <details><summary className="cursor-pointer py-2 text-label">See recognised text</summary><pre className="whitespace-pre-wrap break-words max-h-48 overflow-auto text-caption bg-fill p-2 rounded-lg">{text}</pre></details>}
        {history.some(s => s.month === draft.month) && <p className="text-label text-muted m-0">Saving replaces the figures already recorded for {fmtMonthLabel(draft.month)}.</p>}
        {newest && draft.amounts.net != null && (
          <label className="flex items-center gap-2 min-h-[44px] text-label">
            <input type="checkbox" checked={apply} onChange={e => setApply(e.target.checked)} />
            <span>Also use this take-home pay ({gbp(draft.amounts.net)}) as the recurring monthly amount for {income}</span>
          </label>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" className="min-h-[44px] px-4 rounded-xl bg-ink text-on-ink font-semibold cursor-pointer disabled:opacity-50" disabled={!valid} onClick={() => {
            if (!valid) return
            onSave(draft, Boolean(newest && apply))
            select(draft.month)
            setPdf(null); setQueue([]); setDraft(null); setApply(false); setText(''); setMessage('Confirmed figures saved.')
          }}>Save confirmed figures</button>
          <button type="button" className={button} onClick={() => {
            setPdf(null); setDraft(null); setApply(false); setText(''); setMessage('')
          }}>{pdf ? 'Back to files' : 'Cancel'}</button>
        </div>
      </>}
    </div>}
  </div>
}
