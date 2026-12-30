'use client'

import TaxYearIncomeTracker, { type UpdateChildcarePlan } from './TaxYearIncomeTracker'
import { salaries, trackingEnabled, personName } from '@/lib/salaryTracking'
import PayslipReview from './PayslipReview'
import type { Payslip } from '@/lib/payslip'
import { useLayoutEffect, useRef, useState } from 'react'
import { Home, PiggyBank } from 'lucide-react'
import { type Asset, type BudgetData, fmt, isCapped, monthKey } from '@/lib/models'
import { mortgageLtv } from '@/lib/mortgageRates'
import { compareSavings, overpaymentToTarget, isaUsed, isaLimit, ukTaxYear } from '@/lib/advisor'
import IsaTracker, { type RecordIsa } from './IsaTracker'
import { inputClass } from './ui'

type WealthSection = 'accounts' | 'pensions'
const action = 'inline-flex items-center min-h-[44px] text-label font-semibold underline underline-offset-4'
const panel = 'panel p-5'
const caption = 'text-label text-muted'
const pounds = (value: number) => value.toLocaleString('en-GB', { style: 'currency', currency: 'GBP' })
const numeric = (value: string) => value.trim() ? Number(value) : NaN

function Figure({ label, value, onChange, max }: { label: string; value: string; onChange: (value: string) => void; max?: number }) {
  return <label className="block text-label font-medium">{label}
    <input type="number" inputMode="decimal" min="0" step="any" max={max} value={value}
      onChange={event => onChange(event.target.value)} className={`${inputClass} w-full mt-1.5`} />
  </label>
}

function SavingsComparison({ accounts, trackedRoom, onOpenAccounts }: { accounts: Asset[]; trackedRoom: number | null; onOpenAccounts: () => void }) {
  const [sourceId, setSourceId] = useState('')
  const [amount, setAmount] = useState('')
  const [ordinary, setOrdinary] = useState('')
  const [isa, setIsa] = useState('')
  const [room, setRoom] = useState('')
  const [free, setFree] = useState('')
  const [tax, setTax] = useState('')
  const sourceAccounts = accounts.filter(a => a.type === 'SAVINGS_ACCOUNT' && !isCapped(a))
  const result = compareSavings(numeric(amount), numeric(ordinary), numeric(isa), numeric(tax), numeric(free), trackedRoom ?? numeric(room))
  const difference = result && Math.round(result.difference * 100) / 100
  const tooMuch = numeric(amount) > (trackedRoom ?? numeric(room))
  return <details className="border-t border-line mt-3 pt-2">
    <summary className="py-3 text-lead font-semibold cursor-pointer">Would a cash ISA earn more?</summary>
    <p className={caption}>Compare the interest you could keep on the same cash in two accounts.</p>
    {sourceAccounts.length > 0 && <label className="block text-label font-medium mb-3">Start with a recorded savings account
      <select className={`${inputClass} w-full mt-1.5`} value={sourceId} onChange={event => {
        const id = event.target.value
        const account = sourceAccounts.find(a => a.id === id)
        setSourceId(id); setAmount(account?.amount?.toString() ?? ''); setOrdinary(account?.interestRate?.toString() ?? '')
      }}><option value="">Enter figures manually</option>{sourceAccounts.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}</select>
    </label>}
    <div className="grid sm:grid-cols-2 gap-3">
      <Figure label="Cash to compare (£)" value={amount} onChange={setAmount} />
      {trackedRoom == null ? <Figure label="Unused cash ISA allowance (£)" value={room} onChange={setRoom} /> :
        <div className="text-label">Remaining ISA allowance<strong className="block mt-2 text-lead num">{pounds(trackedRoom)}</strong></div>}
      <Figure label="Savings rate (% AER)" value={ordinary} onChange={setOrdinary} max={100} />
      <Figure label="Cash ISA rate (% AER)" value={isa} onChange={setIsa} max={100} />
      <Figure label="Tax-free interest left for this cash (£)" value={free} onChange={setFree} />
      <Figure label="Tax rate on interest above that amount (%)" value={tax} onChange={setTax} max={100} />
    </div>
    <p className={caption}>Use your remaining allowances after other accounts. Enter zero if an allowance is used up.</p>
    <div aria-live="polite" className="bg-fill rounded-xl p-4">
      {result && difference != null ? <>
        <strong>{difference === 0 ? 'Both accounts earn the same after tax.' : `${pounds(Math.abs(difference))} more per year in the ${difference > 0 ? 'cash ISA' : 'savings account'}`}</strong>
        <div className="text-label mt-1">Savings after tax {pounds(result.savings)} · Cash ISA {pounds(result.isa)}</div>
      </> : <span className="text-label">{tooMuch ? 'Reduce the amount to fit your unused cash ISA allowance.' : 'Enter the amount, rates and allowances to see the annual comparison.'}</span>}
    </div>
    <details className="mt-2 text-label"><summary className={action}>Figures and assumptions</summary>
      <p>Assumes constant rates, a single tax rate on excess interest, equal access to the cash and no fees. Use this for flat-rate accounts. For your ISA allowance, check this tax year’s subscriptions and provider records. The account balance includes earlier years.</p>
      <div className="flex flex-wrap gap-x-4"><a className={action} href="https://www.gov.uk/individual-savings-accounts" target="_blank" rel="noreferrer">HMRC ISA rules</a>
      <a className={action} href="https://www.gov.uk/apply-tax-free-interest-on-savings" target="_blank" rel="noreferrer">HMRC savings interest rules</a></div>
    </details>
    <button className={action} onClick={onOpenAccounts}>Review savings accounts</button>
  </details>
}

function PensionScenario() {
  const [gross, setGross] = useState('')
  const amount = numeric(gross)
  return <details className="text-label">
    <summary className={action}>Try an extra pension contribution</summary>
    <p>For an eligible relief-at-source contribution with a 20% provider top-up rate on the gross amount. Check your scheme, earnings and allowance first.</p>
    <Figure label="Extra going into your pension each month (£, gross)" value={gross} onChange={setGross} />
    {Number.isFinite(amount) && amount > 0 && <p aria-live="polite">You pay <strong>{pounds(amount * .8)}</strong> and the provider claims {pounds(amount * .2)}. This excludes employer matching and any further tax relief.</p>}
  </details>
}

function MortgageTarget({ propertyValue, balance }: { propertyValue: number; balance: number }) {
  const [target, setTarget] = useState('')
  const payment = overpaymentToTarget(balance, propertyValue, numeric(target))
  return <details className="text-label">
    <summary className={action}>Explore an overpayment</summary>
    <Figure label="Target property LTV (%)" value={target} onChange={setTarget} max={100} />
    {payment != null && <p aria-live="polite">{payment > 0 ? <><strong>{pounds(payment)}</strong> would bring the combined mortgage balance down to this LTV.</> : 'Your recorded borrowing is already within this target.'}</p>}
    <p className={caption}>Uses today’s recorded balances and property value. Check the available bands in the mortgage planner.</p>
  </details>
}

export default function AdvisorScreen({ data, owner, onSelectOwner, onRecordIsa, onUpdateChildcare, onSavePayslip, onSavePayslipBatch, onDeletePayslip, onUpdateItemAmount, onOpenWealth, onOpenMortgage, onOpenInsights }: {
  owner: 'NIAMH' | 'RUPERT'; onSelectOwner: (owner: 'NIAMH' | 'RUPERT') => void
  data: BudgetData; onRecordIsa: RecordIsa; onUpdateChildcare: UpdateChildcarePlan
  onSavePayslip?: (catKey: string, itemId: string, slip: Payslip, apply: boolean) => void
  onSavePayslipBatch?: (catKey: string, itemId: string, slips: Payslip[], applyLatest: boolean) => void
  onDeletePayslip?: (catKey: string, itemId: string, month: string) => void
  onUpdateItemAmount?: (catKey: string, itemId: string, amount: number) => void
  onOpenWealth: (section: WealthSection) => void; onOpenMortgage: (id: string) => void; onOpenInsights: () => void
}) {
  const year = ukTaxYear()
  const records = data.isaRecords ?? []
  const used = isaUsed(records, owner, year)
  const limit = isaLimit(year)
  const trackedRoom = used != null && limit != null ? Math.max(0, limit - used) : null
  const snapshot = data.savingsHistory.find(s => s.owner === owner && s.date.slice(0, 7) === monthKey())
  const assets = Array.isArray(snapshot?.assets) ? snapshot.assets : []
  const pensions = assets.filter(a => a.type === 'PENSION')
  const mortgages = data.debts.filter(d => d.type === 'MORTGAGE' && d.currentBalance > 0)
  const incomeEntries = salaries(data, owner)
  const [selectedIncomeIdx, setSelectedIncomeIdx] = useState(0)
  const plan = useRef<HTMLDivElement>(null)
  const previousOwner = useRef(owner)
  useLayoutEffect(() => {
    if (previousOwner.current !== owner) {
      plan.current?.querySelector('[data-income-chart]')?.scrollIntoView({ block: 'nearest' })
      previousOwner.current = owner
    }
  }, [owner])
  const activeIncome = incomeEntries[selectedIncomeIdx] ?? incomeEntries[0]
  return <div ref={plan} className="h-full overflow-y-auto px-5 pt-2 pb-8">
    <header className="mb-5"><h1 className="text-[30px] leading-[36px] font-semibold m-0">Advisor</h1>
      <p className="text-body text-muted mt-1 mb-0">Track tax-year income and ISA allowances, and plan household finances.</p></header>
    <label className="block text-label font-medium mb-4">Whose plan?
      <select value={owner} onChange={e => { onSelectOwner(e.target.value as typeof owner); setSelectedIncomeIdx(0) }} className={`${inputClass} block mt-1.5 w-full sm:max-w-xs`}>
        <option value="NIAMH">{data.nameNiamh || 'Person 1'}</option><option value="RUPERT">{data.nameRupert || 'Person 2'}</option>
      </select></label>
    {trackingEnabled(data, owner) && <TaxYearIncomeTracker key={owner} data={data} owner={owner} onUpdate={onUpdateChildcare} />}
    {activeIncome && onSavePayslip && onSavePayslipBatch && (
      <div className="panel mb-4 px-4 py-2">
        {incomeEntries.length > 1 && (
          <label className="block text-label font-medium my-2">Salary
            <select className={`${inputClass} block mt-1 w-full sm:max-w-xs`} value={selectedIncomeIdx} onChange={e => setSelectedIncomeIdx(Number(e.target.value))}>
              {incomeEntries.map((entry, idx) => <option key={`${entry.catKey}:${entry.item.id}`} value={idx}>{entry.item.label}</option>)}
            </select>
          </label>
        )}
        <PayslipReview
          key={`${owner}:${activeIncome.catKey}:${activeIncome.item.id}`}
          history={activeIncome.item.payslips ?? []}
          income={personName(data, owner) + ' · ' + activeIncome.item.label}
          currentAmount={activeIncome.item.amount}
          onSave={(slip, apply) => onSavePayslip(activeIncome.catKey, activeIncome.item.id, slip, apply)}
          onSaveBatch={(slips, applyLatest) => onSavePayslipBatch(activeIncome.catKey, activeIncome.item.id, slips, applyLatest)}
          onDelete={onDeletePayslip ? month => onDeletePayslip(activeIncome.catKey, activeIncome.item.id, month) : undefined}
          onApplyAmount={onUpdateItemAmount ? amount => onUpdateItemAmount(activeIncome.catKey, activeIncome.item.id, amount) : undefined}
        />
      </div>
    )}
    <div className={`grid items-start gap-4 ${pensions.length || mortgages.length ? 'lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]' : 'max-w-[640px]'}`}>
      <div className={panel}>
        <IsaTracker key={owner + year} records={records} owner={owner} year={year} onRecord={onRecordIsa} />
        <SavingsComparison key={owner + year + 'comparison'} accounts={assets} trackedRoom={trackedRoom} onOpenAccounts={() => onOpenWealth('accounts')} />
      </div>
      <div className="space-y-4">
        {pensions.length > 0 && <section className={panel}><PiggyBank size={21} aria-hidden="true" className="text-save" />
          <h2 className="text-[20px] font-semibold mt-2 mb-1">Check your pension contributions</h2>
          {pensions.map(p => <div className="border-b border-line py-2" key={p.id}>
            <strong className="text-label">{p.label}</strong><div className={caption}>Monthly from you {p.monthlyContribution == null ? '· unrecorded' : fmt(p.monthlyContribution)} · Employer {p.employerContribution == null ? '· unrecorded' : fmt(p.employerContribution)}</div>
          </div>)}
          <p className={caption}>Check whether your employer would match a higher contribution. If your provider adds basic-rate relief, check whether you can claim further relief on contributions already made.</p>
          <PensionScenario key={owner} />
          <div className="flex flex-wrap gap-x-4"><button className={action} onClick={() => onOpenWealth('pensions')}>Review pensions</button>
          <a className={action} href="https://www.gov.uk/tax-on-your-private-pension/pension-tax-relief" target="_blank" rel="noreferrer">HMRC pension relief</a></div>
        </section>}
        {mortgages.length > 0 && <section className={panel}><Home size={21} aria-hidden="true" className="text-muted" />
          <h2 className="text-[20px] font-semibold mt-2 mb-1">Your household’s mortgage renewal</h2>
          <p className={caption}>Compare payments at your property’s loan-to-value band. Before overpaying, check the lender’s charges and how much cash you want to keep accessible.</p>
          {mortgages.map(debt => {
            const property = data.properties?.find(p => p.id === debt.propertyId)
            const ltv = property ? mortgageLtv(property, data.debts, debt.id, debt.currentBalance) : null
            return <div key={debt.id} className="border-t border-line pt-2"><strong className="text-label">{debt.label}</strong>
              <p className={caption}>{fmt(debt.currentBalance)} outstanding{ltv != null && ` · ${ltv.toLocaleString('en-GB', { maximumFractionDigits: 2 })}% property LTV`}</p>
              {property && ltv != null && <MortgageTarget propertyValue={property.estimatedValue} balance={data.debts.filter(d => d.type === 'MORTGAGE' && d.propertyId === property.id).reduce((sum, d) => sum + d.currentBalance, 0)} />}
              <button className={action} onClick={() => onOpenMortgage(debt.id)} aria-label={`Open mortgage planner for ${debt.label}`}>Open mortgage planner</button></div>
          })}
        </section>}
      </div>
    </div>
    <div className="mt-5 flex flex-wrap items-center gap-x-3">
      <button onClick={onOpenInsights} className={action}>View household financial health in Insights</button></div>
  </div>
}
