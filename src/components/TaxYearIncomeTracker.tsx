'use client'

import { useState } from 'react'
import { ukTaxYear } from '@/lib/advisor'
import { incomeFields, incomeLimit, incomeThresholdEffects, payslipTaxFields, previousBonuses, projectIncome, toPence, type IncomeField, type IncomePlan, type Parent } from '@/lib/childcareIncome'
import { taxYearPayslips } from '@/lib/payslipHistory'
import { readPayslipPdf } from '@/lib/readPayslipPdf'
import type { BudgetData } from '@/lib/models'

export type UpdateChildcarePlan = (owner: Parent, year: number, patch: IncomePlan) => void

const copy: Record<IncomeField, [string, string]> = {
  taxableYtd: ['Taxable employment pay to date', 'Include all jobs in this tax year once. Check whether your latest payslip already includes pay from an earlier job.'],
  regularPay: ['Taxable pay per remaining payday', 'Estimate the usual amount after salary sacrifice and net-pay pension deductions.'],
  remainingPays: ['Paydays remaining', 'Count paydays after the pay-to-date figure, through 5 April. Enter 0 after the final payday.'],
  bonus: ['Expected taxable bonuses', 'Include bonuses still due by 5 April. Bonuses already in taxable pay to date are counted there.'],
  extraPay: ['Other taxable pay still expected', 'Include overtime and other employment pay outside the regular estimate.'],
  nurserySacrifice: ['New workplace nursery salary sacrifice', 'Only enter the qualifying extra salary you expect to give up by 5 April that is still included in the future pay above. Leave blank if your forecast pay already reflects the full sacrifice.'],
  otherIncome: ['Other taxable income for the year', 'Include taxable interest and dividends before their allowances, taxable benefits outside payroll, pensions and taxable profits. Leave out ISA income.'],
  pensionNet: ['Relief-at-source pension payments', 'Enter the amount you pay from your own pocket. £80 paid gives £100 relief. Leave out employer contributions and pension already deducted from taxable pay.'],
  giftAidNet: ['Gift Aid donations', 'Enter qualifying donations for this year before the charity claims relief.'],
  grossRelief: ['Other eligible gross pension contributions', 'Only include contributions you paid that qualify for a deduction and have yet to be deducted from taxable pay.'],
}
const money = (pence: number) => (pence / 100).toLocaleString('en-GB', { style: 'currency', currency: 'GBP', minimumFractionDigits: 2, maximumFractionDigits: 4 })
const input = 'block w-full min-h-[44px] rounded-lg bg-fill px-3 py-2 mt-1'
const button = 'min-h-[44px] rounded-xl bg-fill px-3 py-2 font-semibold disabled:opacity-50'

export default function TaxYearIncomeTracker({ data, owner, onUpdate }: { data: BudgetData; owner: Parent; onUpdate: UpdateChildcarePlan }) {
  const currentYear = ukTaxYear()
  const [year, setYear] = useState(currentYear)
  const name = owner === 'NIAMH' ? data.nameNiamh || 'Person 1' : data.nameRupert || 'Person 2'
  const plan = data.childcarePlans?.[owner]?.[year] ?? {}
  const projection = projectIncome(plan)
  const ownerSlips = data.categories
    .filter(category => category.owner === owner && category.type === 'INCOME')
    .flatMap(category => category.items.flatMap(item => item.payslips ?? []))
  const yearSlips = taxYearPayslips(ownerSlips, year)
  const effectivePayThrough = plan.payDate || yearSlips.latestMonth
  const bonusHistory = previousBonuses(year, effectivePayThrough, ownerSlips)
  const years = Array.from(new Set([currentYear, currentYear - 1, year, ...Object.keys(data.childcarePlans?.[owner] ?? {}).map(Number)])).sort((a, b) => b - a)
  return <details className="panel mb-4 px-4 py-2">
    <summary className="min-h-[44px] py-2 cursor-pointer font-semibold">
      Tax-year income tracker
      {projection && <span className="block text-label text-muted font-normal">{name} · {money(projection.adjusted)} projected adjusted net income</span>}
    </summary>
    <p className="text-label text-muted">Forecast your adjusted net income for the UK tax year and see what it means for your Personal Allowance, Child Benefit and funded childcare.</p>
    <label className="block my-3">Tax year<select className={input + ' sm:max-w-xs'} value={year} onChange={e => setYear(Number(e.target.value))}>
      {years.map(y => <option key={y} value={y}>{y}/{String(y + 1).slice(2)}</option>)}
    </select></label>
    <p className="text-label text-muted">6 April {year} to 5 April {year + 1}{yearSlips.confirmedInYear.length > 0 ? ` · ${yearSlips.confirmedInYear.length} confirmed ${yearSlips.confirmedInYear.length === 1 ? 'payslip' : 'payslips'} recorded (May–Mar)` : ''}</p>
    <TrackerForm key={owner + ':' + year} year={year} plan={plan} effectivePayThrough={effectivePayThrough} bonusHistory={bonusHistory} update={patch => onUpdate(owner, year, patch)} />
    <p className="text-label flex flex-wrap gap-3 py-2">
      <a className="underline" href="https://www.gov.uk/guidance/adjusted-net-income">HMRC income calculation</a>
      <a className="underline" href="https://www.gov.uk/free-childcare-if-working/check-youre-eligible">Childcare eligibility</a>
    </p>
  </details>
}

function TrackerForm({ year, plan, effectivePayThrough, bonusHistory, update }: {
  year: number; plan: IncomePlan; effectivePayThrough: string; bonusHistory: ReturnType<typeof previousBonuses>; update: (patch: IncomePlan) => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [text, setText] = useState('')
  const [draft, setDraft] = useState<ReturnType<typeof payslipTaxFields> | null>(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const projection = projectIncome(plan)
  const completePayInputs = toPence(plan.taxableYtd ?? '') != null && /^\d{1,3}$/.test(plan.remainingPays ?? '')
    && (Number(plan.remainingPays) === 0 || toPence(plan.regularPay ?? '') != null)
  const effects = projection && incomeThresholdEffects(projection.adjusted)
  async function read(pdf: File, force = false) {
    setBusy(true)
    setDraft(null)
    setText('')
    setStatus('Reading PDF on this device…')
    try {
      const result = await readPayslipPdf(pdf, setStatus, force)
      setText(result)
      const figures = payslipTaxFields(result)
      setDraft(figures)
      setStatus(figures.amount ? 'Check the extracted figure against your payslip.' : 'Taxable pay to date was unclear. Check the recognised text or enter the figure from your PDF.')
    } catch {
      setStatus('Budge couldn’t read this PDF. Try an unlocked payslip PDF up to 20 MB and six pages, or enter the figure below.')
    } finally { setBusy(false) }
  }
  const dateYear = draft?.date ? ukTaxYear(new Date(draft.date + 'T12:00:00Z')) : null
  const older = !!(plan.payDate && draft?.date && draft.date < plan.payDate)
  const validImport = draft && dateYear === year && !older && toPence(draft.amount) != null
  return <>
    {projection && effects ? <div aria-live="polite" className="my-3 space-y-3">
      <div className="bg-fill rounded-xl p-3">
      <p className="text-label my-0">Projected adjusted net income</p>
      <p className="text-[26px] font-semibold num my-1">{money(projection.adjusted)}</p>
      {projection.bonusTakesOver && <p className="text-label font-semibold text-neg my-1">Your expected bonus takes projected income over £100,000, where the Personal Allowance taper starts and the funded childcare income test is exceeded.</p>}
      {projection.headroomBeforeBonus >= 0
        ? <p className="text-label my-1">Bonus room before reaching £100,000: {money(Math.floor(projection.headroomBeforeBonus))}.</p>
        : <p className="text-label my-1">Your projection is already over £100,000 before expected bonuses.</p>}
      {projection.nursery > 0 && <p className="text-caption my-1">Projected pay includes {money(projection.nursery)} less taxable earnings from the new workplace nursery sacrifice.</p>}
      <p className="text-caption my-1">Projected taxable income {money(projection.income)} less relief {money(projection.relief)}.</p>
      </div>
      <dl className="grid gap-2 sm:grid-cols-3 my-0">
        <div className="rounded-xl border border-line p-3">
          <dt className="text-label font-semibold">Personal Allowance</dt>
          <dd className="m-0 my-1 text-[19px] font-semibold num">{money(effects.allowanceRemaining)} left</dd>
          <dd className="m-0 text-caption text-muted">{effects.allowanceReduction > 0
            ? money(effects.allowanceReduction) + ' reduction from the standard allowance.'
            : projection.adjusted === incomeLimit ? 'Full standard allowance. The taper starts above £100,000.' : 'Full standard allowance.'}</dd>
        </div>
        <div className="rounded-xl border border-line p-3">
          <dt className="text-label font-semibold">Child Benefit charge</dt>
          <dd className="m-0 my-1 text-[19px] font-semibold num">{effects.childBenefitChargePercent}%</dd>
          <dd className="m-0 text-caption text-muted">{effects.childBenefitChargePercent > 0 ? 'Share of Child Benefit repayable if you are liable.' : 'No charge at this income.'}</dd>
        </div>
        <div className="rounded-xl border border-line p-3">
          <dt className="text-label font-semibold">Funded childcare in England</dt>
          <dd className="m-0 my-1 text-[19px] font-semibold num">{projection.headroom === 0
            ? 'At the £100,000 limit'
            : money(Math.abs(projection.headroom)) + (effects.childcareOverLimit ? ' over' : ' below')}</dd>
          <dd className="m-0 text-caption text-muted">£100,000 income test for each parent. Other eligibility rules also apply.</dd>
        </div>
      </dl>
    </div> : <p className="text-label text-muted">Enter taxable pay to date and your remaining paydays to see a projection.</p>}
    {!projection && completePayInputs && <p role="status" className="text-label text-neg">Check the amounts and remaining paydays. New nursery sacrifice must fit within the salary and other pay still expected before bonuses.</p>}
    <details className="my-3 border-y border-line py-2">
      <summary className="min-h-[44px] py-2 cursor-pointer font-semibold">What changes at each income threshold?</summary>
      <dl className="text-label space-y-2">
        <div><dt className="font-semibold">Over £60,000 · Child Benefit charge</dt>
          <dd className="m-0">Where the charge applies, the higher-income partner repays 1% of Child Benefit per £200 over £60,000. At £80,000, the charge reaches 100%.</dd></div>
        <div><dt className="font-semibold">Over £100,000 · Working-parent funded childcare hours</dt>
          <dd className="m-0">If either parent’s expected adjusted net income exceeds £100,000, the household fails this income test in England. Exactly £100,000 passes this test.</dd></div>
        <div><dt className="font-semibold">Over £100,000 · Personal Allowance taper</dt>
          <dd className="m-0">The standard Personal Allowance falls by £1 for every £2 over £100,000. It reaches zero at £125,140.</dd></div>
      </dl>
      <p className="text-label"><a className="underline" href="https://www.gov.uk/child-benefit-tax-charge">Child Benefit charge</a> · <a className="underline" href="https://www.gov.uk/income-tax-rates">Personal Allowance and Income Tax bands</a></p>
    </details>
    <label className="block py-2 font-semibold">Read taxable pay to date from a PDF
      <input className="block max-w-full mt-1 text-label font-normal" type="file" accept=".pdf,application/pdf" disabled={busy} onChange={e => {
        const picked = e.target.files?.[0]
        e.target.value = ''
        if (picked) { setFile(picked); void read(picked) }
      }} />
    </label>
    <p className="text-caption text-muted">Choose one payslip for this tax year to update the forecast. The PDF and recognised text stay on your device. To import payslip history, use Import or review payslips in the Income tracker.</p>
    {status && <p role="status" className="text-label">{status}</p>}
    {draft && <div className="border border-line p-3 rounded-xl my-3 space-y-2">
      <label className="block">Pay date for this tax year<input type="date" className={input} value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })} /></label>
      <label className="block">Confirm taxable pay to date (£)<input inputMode="decimal" className={input} value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })} /></label>
      {draft.date && dateYear !== year && <p className="text-label">The pay date is outside the selected tax year.</p>}
      {older && <p className="text-label">A newer payslip is already recorded.</p>}
      <p className="text-caption text-muted">This replaces the cumulative pay figure. Include pay from other jobs if needed, then update remaining paydays.</p>
      <button type="button" className={button} disabled={!validImport} onClick={() => {
        update({ taxableYtd: draft.amount, payDate: draft.date, remainingPays: '', nurserySacrifice: '' })
        setDraft(null); setFile(null); setText(''); setStatus('Taxable pay to date saved. Update remaining paydays and any new nursery sacrifice for the rest of the tax year.')
      }}>Use confirmed figures</button>
      {file && <button type="button" className={button + ' ml-2'} onClick={() => void read(file, true)}>Retry with OCR</button>}
      {text && <details><summary className="cursor-pointer py-2 text-label">See recognised text</summary><pre className="whitespace-pre-wrap break-words max-h-48 overflow-auto text-caption">{text}</pre></details>}
    </div>}
    {plan.payDate && <p className="text-caption text-muted">Payslip dated {plan.payDate.split('-').reverse().join('/')}</p>}
    <p className="text-caption text-muted">Use £0 for any totals you know are zero. The projection treats blank extra income and relief as £0.</p>
    {incomeFields.map(field => <div key={field}><label className="block border-t border-line py-2">
      <span className="block font-semibold">{copy[field][0]}{field !== 'remainingPays' && ' (£)'}</span>
      <input className={input} inputMode={field === 'remainingPays' ? 'numeric' : 'decimal'} maxLength={13} value={plan[field] ?? ''} onChange={e => update({ [field]: e.target.value })} />
      <span className="text-caption text-muted">{copy[field][1]}</span>
      {field === 'nurserySacrifice' && <a className="block text-caption underline mt-1" href="https://www.gov.uk/expenses-and-benefits-childcare/whats-exempt">HMRC workplace nursery exemption</a>}
    </label>
    {field === 'bonus' && <div className="bg-fill rounded-xl p-3 mb-3 text-label">
      <p className="font-semibold mt-0">Bonuses in the same remaining months last tax year</p>
      {bonusHistory.length > 0 ? <>
        <ul className="pl-4">{bonusHistory.map(({ month, pence }) => <li key={month}>{new Date(month + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })} · {money(pence)}</li>)}</ul>
        <button type="button" className={button + ' border border-line'} onClick={() => update({ bonus: (bonusHistory.reduce((sum, value) => sum + value.pence, 0) / 100).toFixed(2) })}>Use last year’s recorded total as estimate</button>
      </> : <p className="mb-0">{effectivePayThrough ? 'No matching bonuses in confirmed payslips. Enter your estimate above if you expect one.' : 'Confirm a pay date or import your payslip folder above to match the remaining months.'}</p>}
      <p className="text-caption mb-0">Uses confirmed payslips for this person. April is excluded from this comparison because the tax year changes on 6 April and older records only store the month.</p>
    </div>}
    </div>)}
  </>
}
