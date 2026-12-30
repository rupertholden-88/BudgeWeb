'use client'

import { useState } from 'react'
import { ukTaxYear } from '@/lib/advisor'
import { incomeFields, incomeLimit, incomeThresholdEffects, payslipTaxFields, previousBonuses, projectIncome, toPence, type IncomeField, type IncomePlan, type Parent } from '@/lib/childcareIncome'
import { slipsWithEffectiveBonuses, type DerivedTaxYearPlan } from '@/lib/payslipHistory'
import { pickedPayslip } from '@/lib/pickedPayslip'
import { readPayslipPdf } from '@/lib/readPayslipPdf'
import type { BudgetData } from '@/lib/models'
import { plural } from '@/lib/models'
import type { Payslip } from '@/lib/payslip'
import { salaryForecast } from '@/lib/salaryTracking'
import BonusElection, { BonusDeadline } from './BonusElection'
import TaxTrapInfographic from './TaxTrapInfographic'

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
const fmtYm = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  return y && m ? new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : ym
}
const input = 'block w-full min-h-[44px] rounded-lg bg-fill px-3 py-2 mt-1'
const button = 'min-h-[44px] rounded-xl bg-fill px-3 py-2 font-semibold cursor-pointer disabled:opacity-50'

export default function TaxYearIncomeTracker({ data, owner, onUpdate, inline, selectedYear, onYearChange }: { selectedYear?: number; onYearChange?: (year: number) => void; inline?: boolean; data: BudgetData; owner: Parent; onUpdate: UpdateChildcarePlan }) {
  const currentYear = ukTaxYear()
  const [localYear, setLocalYear] = useState(currentYear)
  const year = selectedYear ?? localYear
  const setYear = onYearChange ?? setLocalYear
  const { savedPlan, ownerSlips, derived, effectivePlan, projection, warning, latest, checks } = salaryForecast(data, owner, year)
  const effectivePayThrough = effectivePlan.payDate || derived?.toMonth || ''
  const bonusHistory = previousBonuses(year, effectivePayThrough, slipsWithEffectiveBonuses(ownerSlips))

  const slipYears = ownerSlips.flatMap(s => {
    const [y, m] = s.month.split('-').map(Number)
    return y && m ? [m >= 4 ? y : y - 1] : []
  })
  const years = Array.from(new Set([currentYear, currentYear - 1, year, ...slipYears, ...Object.keys(data.childcarePlans?.[owner] ?? {}).map(Number)])).sort((a, b) => b - a)

  const overview = <>
    {!inline && warning && <p className="text-label font-semibold">{warning}</p>}
    {!inline && projection && checks.length > 0 && <p className="text-label font-semibold">Review before relying on this estimate — {checks.join(', ')}.</p>}
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2">
      <label className="flex items-center gap-2 text-label font-semibold">Tax year
        <select className="min-h-[44px] px-2 rounded-xl bg-fill text-body" value={year} onChange={e => setYear(Number(e.target.value))}>
          {years.map(y => <option key={y} value={y}>{y}/{String(y + 1).slice(2)}</option>)}
        </select>
      </label>
      <span className="life-note">6 Apr {year} – 5 Apr {year + 1}</span>
    </div>

    {projection && !warning && <TaxTrapInfographic view="chart" plan={effectivePlan} slips={ownerSlips} taxYear={year} />}
  </>
  const form = <>
    <TrackerForm
      key={owner + ':' + year}
      year={year}
      ownerSlips={ownerSlips}
      warning={warning}
      latest={latest}
      savedPlan={savedPlan}
      effectivePlan={effectivePlan}
      derived={derived}
      effectivePayThrough={effectivePayThrough}
      bonusHistory={bonusHistory}
      update={patch => onUpdate(owner, year, patch)}
    />
    <p className="text-label flex flex-wrap gap-3 py-2">
      <a className="underline" href="https://www.gov.uk/guidance/adjusted-net-income">HMRC income calculation</a>
      <a className="underline" href="https://www.gov.uk/tax-free-childcare/check-if-youre-eligible">Tax-Free Childcare</a>
      <a className="underline" href="https://www.gov.uk/free-childcare-if-working/check-youre-eligible">Childcare eligibility</a>
    </p>
  </>
  if (inline) return <>{overview}{form}</>
  return <section className="panel mb-4 px-4 py-2">
    <h2 className="text-lead font-semibold my-2">Tax-year income tracker</h2>
    {overview}
    <details className="group" key={year}>
      <summary className="min-h-[44px] py-2 cursor-pointer font-semibold">
        {projection ? 'Bonus, pension and forecast details' : 'Complete your forecast'}
        {(Number(effectivePlan.bonus) > 0 || effectivePlan.bonusDeadline) && <span className="group-open:hidden"><BonusDeadline plan={effectivePlan} year={year} /></span>}
      </summary>
      {form}
    </details>
  </section>
}

function TrackerForm({ latest, warning, year, ownerSlips, savedPlan, effectivePlan, derived, effectivePayThrough, bonusHistory, update }: {
  latest?: string
  warning: string | null
  year: number
  ownerSlips: Payslip[]
  savedPlan: IncomePlan
  effectivePlan: IncomePlan
  derived: DerivedTaxYearPlan | null
  effectivePayThrough: string
  bonusHistory: ReturnType<typeof previousBonuses>
  update: (patch: IncomePlan) => void
}) {
  const [verifiedAmount, setVerifiedAmount] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [text, setText] = useState('')
  const [draft, setDraft] = useState<ReturnType<typeof payslipTaxFields> | null>(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const projection = warning ? null : projectIncome(effectivePlan)
  const completePayInputs = toPence(effectivePlan.taxableYtd ?? '') != null && /^\d{1,3}$/.test(effectivePlan.remainingPays ?? '')
    && (Number(effectivePlan.remainingPays) === 0 || toPence(effectivePlan.regularPay ?? '') != null)
  const effects = projection && incomeThresholdEffects(projection.adjusted)

  const outOfSyncWithDerived = Boolean(derived && (
    warning ||
    (effectivePlan.taxableYtd !== undefined && effectivePlan.taxableYtd !== derived.plan.taxableYtd) ||
    (effectivePlan.remainingPays !== undefined && effectivePlan.remainingPays !== derived.plan.remainingPays) ||
    (effectivePlan.regularPay !== undefined && derived.plan.regularPay !== undefined && effectivePlan.regularPay !== derived.plan.regularPay)
  ))

  async function choosePdf(input: HTMLInputElement) {
    const picked = input.files?.[0]
    if (!picked || busy) return
    setBusy(true)
    setFile(null)
    setDraft(null)
    setText('')
    setStatus('Opening your PDF on this device…')
    try {
      const copy = await pickedPayslip(picked)
      setFile(copy)
      await read(copy)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Choose a downloaded copy of your PDF.')
    } finally {
      input.value = ''
      setBusy(false)
    }
  }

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
  const older = !!(effectivePlan.payDate && draft?.date && draft.date < effectivePlan.payDate)
  const validImport = draft && dateYear === year && !older && toPence(draft.amount) != null

  const renderField = (field: IncomeField) => <div key={field}><label className="block border-t border-line py-2">
      <span className="block font-semibold">{copy[field][0]}{field !== 'remainingPays' && ' (£)'}</span>
      <input className={input} inputMode={field === 'remainingPays' ? 'numeric' : 'decimal'} maxLength={13} value={effectivePlan[field] ?? ''} onChange={e => update({
        [field]: e.target.value,
        ...(field === 'taxableYtd' ? { ytdSource: 'typed', ...(latest ? { checkedThrough: latest } : {}) } : {}),
        ...(field === 'regularPay' && (derived?.toMonth || latest) ? { regularPayEditedAgainst: derived?.toMonth || latest } : {}),
        ...(field === 'remainingPays' && (derived?.toMonth || latest) ? { remainingPaysEditedAgainst: derived?.toMonth || latest } : {}),
      })} />
      <span className="text-caption text-muted">{copy[field][1]}</span>
      {field === 'nurserySacrifice' && <a className="block text-caption underline mt-1" href="https://www.gov.uk/expenses-and-benefits-childcare/whats-exempt">HMRC workplace nursery exemption</a>}
    </label>

    </div>

  const payslipSummary = derived && (
      <div className="rounded-xl border border-line bg-panel p-3 my-3 space-y-1.5 text-label">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">
            {outOfSyncWithDerived
              ? `${plural(derived.slipCount, 'confirmed payslip')} available (${fmtYm(derived.fromMonth)}${derived.fromMonth !== derived.toMonth ? ` – ${fmtYm(derived.toMonth)}` : ''})`
              : `Populated from ${plural(derived.slipCount, 'confirmed payslip')} (${fmtYm(derived.fromMonth)}${derived.fromMonth !== derived.toMonth ? ` – ${fmtYm(derived.toMonth)}` : ''})`}
          </span>
          {outOfSyncWithDerived && derived.source === 'printed-ytd' && (
            <button
              type="button"
              className="min-h-[38px] px-3 rounded-xl bg-ink text-on-ink text-caption font-semibold cursor-pointer"
              onClick={() => {
                update({
                  taxableYtd: derived.plan.taxableYtd,
                  regularPay: derived.plan.regularPay ?? effectivePlan.regularPay,
                  remainingPays: derived.plan.remainingPays,
                  payDate: derived.plan.payDate ?? '',
                  checkedThrough: derived.toMonth,
                  ytdSource: 'payslip',
                  regularPayEditedAgainst: '',
                  remainingPaysEditedAgainst: '',
                })
                setStatus('Updated forecast figures from your confirmed payslips.')
              }}
            >
              Sync from payslips
            </button>
          )}
        </div>
        <p className="text-caption text-muted m-0">
          {derived.source === 'printed-ytd'
            ? `Latest payslip prints taxable pay to date of £${Number(derived.plan.taxableYtd).toLocaleString('en-GB', { minimumFractionDigits: 2 })}. Compare your figures with the cumulative taxable pay printed on your ${fmtYm(derived.toMonth)} payslip.`
            : `Estimated monthly sum (£${Number(derived.plan.taxableYtd).toLocaleString('en-GB', { minimumFractionDigits: 2 })}) is summed across your ${derived.slipCount} recorded ${year}/${String(year + 1).slice(2)} payslips. This may differ from payroll’s taxable total.`}
          {derived.includesUnconfirmedApril ? ` Includes Apr ${year} as Tax Month 1 (paid on or after 6 April).` : ''}
        </p>
        {derived.missingMonths.length > 0 && derived.source === 'summed-slips' && (
          <p className="text-caption text-warn font-medium m-0">
            Missing payslips for {derived.missingMonths.length === 1 ? fmtYm(derived.missingMonths[0]) :
              <>{plural(derived.missingMonths.length, 'month')} between {fmtYm(derived.missingMonths[0])} and {fmtYm(derived.missingMonths[derived.missingMonths.length - 1])}</>}. Check that cumulative pay covers these months.
          </p>
        )}
      </div>
    )

  return <>
    {warning && payslipSummary}
    {warning && <div className="my-3 rounded-xl bg-fill p-3">
      <label className="block text-label font-semibold">Taxable pay to date across all jobs (£)
        <input className={input + ' bg-panel'} inputMode="decimal" value={verifiedAmount} onChange={e => setVerifiedAmount(e.target.value)} />
      </label>
      <p className="text-caption my-2.5">Use the cumulative taxable figure through {latest ? fmtYm(latest) : 'your latest payday'}. Check for previous jobs already included. Do not use take-home pay.</p>
      <button type="button" disabled={toPence(verifiedAmount) == null} className="w-full min-h-[44px] rounded-xl bg-ink text-on-ink px-3 py-2 font-semibold disabled:opacity-50" onClick={() => {
        update({ taxableYtd: verifiedAmount, checkedThrough: latest || year + '-04', payDate: derived?.plan.payDate || '',
          remainingPays: '', ytdSource: 'typed' })
        setVerifiedAmount('')
        setStatus('Pay to date updated. Recheck remaining paydays, regular pay and bonuses still due.')
      }}>Use checked pay to date</button>
    </div>}
    <BonusElection plan={effectivePlan} year={year} projection={projection} update={update}
      inferred={!savedPlan.bonus && !!derived?.plan.bonus} />
    <details className="mb-3 text-label">
      <summary className="font-semibold py-3 cursor-pointer">Compare last year’s bonuses</summary>
      {bonusHistory.length > 0 ? <>
        <ul className="pl-4">{bonusHistory.map(({ month, pence }) => <li key={month}>{new Date(month + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })} · {money(pence)}</li>)}</ul>
        <button type="button" className={button + ' border border-line'} onClick={() => update({ bonus: (bonusHistory.reduce((sum, value) => sum + value.pence, 0) / 100).toFixed(2) })}>Use last year’s recorded total as estimate</button>
      </> : <p className="mb-0">{effectivePayThrough ? 'No matching bonuses in confirmed payslips for the remaining months. Enter your estimate above if you expect one.' : 'Confirm a pay date or import your payslip folder above to match the remaining months.'}</p>}
      <p className="text-caption mb-0">Uses confirmed payslips for this person. April is excluded from this comparison unless an exact pay date is stored, because the tax year changes on 6 April.</p>
    </details>
    <p className="life-note my-2">Check each partner separately. Include taxable benefits and savings interest once, even within the savings allowance. Budget interest isn’t added automatically.</p>
    {!warning && payslipSummary}

    {projection && effects ? <details className="my-2"><summary className="py-3 font-semibold cursor-pointer">Tax breakdown and pension options</summary><div aria-live="polite" className="my-3 space-y-3">
      <TaxTrapInfographic view="pension" plan={effectivePlan} slips={ownerSlips} taxYear={year} />
      <div className="bg-fill rounded-xl p-3">
      <p className="text-label my-0">Projected adjusted net income</p>
      <p className="text-[26px] font-semibold num my-1">{money(projection.adjusted)}</p>
      {projection.bonusTakesOver && <p className="text-label font-semibold text-neg my-1">Your expected bonus takes projected income over £100,000, where the Personal Allowance taper starts and the funded childcare income test is exceeded.</p>}
      <p className="text-label my-1">After expected bonuses, {projection.headroom > 0
        ? money(projection.headroom) + ' remains below £100,000.'
        : projection.headroom === 0 ? 'you are exactly at £100,000 with no margin.' : 'you are ' + money(-projection.headroom) + ' above £100,000.'}</p>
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
    </div></details> : !warning && <p className="text-label text-muted">Enter taxable pay to date and your remaining paydays (or import your payslips above) to see a projection.</p>}
    {!warning && !projection && completePayInputs && <p role="status" className="text-label text-neg">Check the amounts and remaining paydays. New nursery sacrifice must fit within the salary and other pay still expected before bonuses.</p>}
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
    <details className="py-1 text-label">
      <summary className="min-h-[44px] py-2 cursor-pointer font-medium text-muted underline underline-offset-2">
        Read cumulative taxable pay to date from a single YTD payslip PDF
      </summary>
      <div className="pt-1 pb-2">
        <label className="block py-1 font-semibold">Choose latest payslip PDF
          <input className="block max-w-full mt-1 text-label font-normal" type="file" accept="application/pdf" disabled={busy} onChange={e => void choosePdf(e.currentTarget)} />
        </label>
        <p className="text-caption text-muted m-0">Only needed if your payslip prints a single cumulative YTD taxable figure that differs from the monthly slips above.</p>
      </div>
    </details>
    {status && <p role="status" className="text-label">{status}</p>}
    {draft && <div className="border border-line p-3 rounded-xl my-3 space-y-2">
      <label className="block">Pay date for this tax year<input type="date" className={input} value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })} /></label>
      <label className="block">Confirm taxable pay to date (£)<input inputMode="decimal" className={input} value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })} /></label>
      {draft.date && dateYear !== year && <p className="text-label">The pay date is outside the selected tax year.</p>}
      {older && <p className="text-label">A newer payslip is already recorded.</p>}
      <p className="text-caption text-muted">This replaces the cumulative pay figure. Include pay from other jobs if needed, then update remaining paydays.</p>
      <button type="button" className={button} disabled={!validImport} onClick={() => {
        update({ taxableYtd: draft.amount, payDate: draft.date, checkedThrough: draft.date.slice(0, 7), remainingPays: '', nurserySacrifice: '', ytdSource: 'typed' })
        setDraft(null); setFile(null); setText(''); setStatus('Taxable pay to date saved. Update remaining paydays and any new nursery sacrifice for the rest of the tax year.')
      }}>Use confirmed figures</button>
      {file && <button type="button" className={button + ' ml-2'} onClick={() => void read(file, true)}>Retry with OCR</button>}
      {text && <details><summary className="cursor-pointer py-2 text-label">See recognised text</summary><pre className="whitespace-pre-wrap break-words max-h-48 overflow-auto text-caption">{text}</pre></details>}
    </div>}
    {effectivePlan.payDate && <p className="text-caption text-muted">Latest payslip dated {effectivePlan.payDate.split('-').reverse().join('/')}</p>}
    <p className="text-caption text-muted">Use £0 for any totals you know are zero. The projection treats blank extra income and relief as £0.</p>
    {!warning && incomeFields.slice(0, 3).map(renderField)}
    <details className="border-t border-line">
      <summary className="py-3 font-semibold cursor-pointer">Other income, interest and tax relief
        <span className="block text-caption text-muted font-normal">
          {incomeFields.slice(4).some(field => Number(effectivePlan[field])) ? 'Adjustments included' : 'No adjustments included'}
        </span>
      </summary>
      {incomeFields.slice(4).map(renderField)}
    </details>
  </>
}
