import { useEffect, useRef, useState } from 'react'
import { Owner, DebtType, Debt, Property, fmt, fmtBudget, debtPayoff, paymentToClear, daysUntil } from '@/lib/models'
import { Plus, Home, Merge } from 'lucide-react'
import { ConfirmDelete, ExpandButton, PanelSection, DeleteAction, Field, NumberInput, inputClass, useLongPress, ownerBorderClass, MonthInput } from './ui'

type BudgetHook = ReturnType<typeof import('@/hooks/useBudget').useBudget>

const DEBT_LABELS: Record<DebtType, string> = {
  CREDIT_CARD: 'Credit Card', PERSONAL_LOAN: 'Personal Loan', CAR_FINANCE: 'Car Finance',
  MORTGAGE: 'Mortgage', STUDENT_LOAN: 'Student Loan', OTHER: 'Other'
}

const monthLabel = (months: number) => {
  const d = new Date(); d.setMonth(d.getMonth() + months)
  return d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
}

/** Whole months until a 0% deal ends, if it's still running. */
function zeroMonthsLeft(d: Debt): number | null {
  if (!d.isZeroPercent || !d.zeroPercentExpiryDate) return null
  const days = daysUntil(d.zeroPercentExpiryDate.length === 7 ? `${d.zeroPercentExpiryDate}-01` : d.zeroPercentExpiryDate)
  const m = Math.floor(days / 30.44)
  return m >= 1 ? m : null
}

/** What to pay each month to clear a debt by a chosen time. */
function ClearBy({ debt, onUse }: { debt: Debt; onUse: (payment: number) => void }) {
  const zero = zeroMonthsLeft(debt)
  const options = [...(zero ? [zero] : []), 6, 12, 18, 24, 36].filter((m, i, a) => a.indexOf(m) === i)
  const [months, setMonths] = useState(zero ?? 12)
  const plan = paymentToClear(debt, months)
  const noRate = !debt.isZeroPercent && !(Number(debt.interestRate) > 0)
  return (
    <div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Clear it by">
        {options.map(m => (
          <button
            key={m} onClick={() => setMonths(m)} aria-pressed={months === m}
            className={`min-h-[40px] px-3 rounded-full text-[14px] cursor-pointer border ${months === m ? 'bg-ink text-on-ink border-ink' : 'bg-panel text-ink-2 border-line-2'}`}
          >{m === zero ? 'Before 0% ends' : `${m} months`}</button>
        ))}
      </div>
      {plan && (
        <div className="mt-3 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="text-lead font-semibold text-ink tabular-nums">Pay {fmt(plan.payment)} a month</div>
            <div className="text-label text-muted">
              Clear by {monthLabel(months)}{plan.interest >= 1 ? ` · ${fmt(plan.interest)} interest` : ' · no interest'}
            </div>
          </div>
          {plan.payment !== Math.round(debt.monthlyPayment) && (
            <button onClick={() => onUse(plan.payment)} className="shrink-0 px-3.5 min-h-[44px] rounded-xl bg-fill text-body font-semibold cursor-pointer">
              Use this
            </button>
          )}
        </div>
      )}
      {debt.monthlyPayment > 0 && plan && plan.payment === Math.round(debt.monthlyPayment) && (
        <p className="text-caption text-muted mt-1 mb-0">That&apos;s what you pay now.</p>
      )}
      {noRate && <p className="text-caption text-warn mt-2 mb-0">Add the interest rate above, or tick 0% deal, for an accurate figure.</p>}
    </div>
  )
}

/**
 * Merge debts that are really one: two purchases recorded separately that sit
 * on the same card. Balances and payments add up; the balance can be set to
 * the latest statement, which may include other spending and interest.
 */
function CombineWith({ debt, others, onCombine }: { debt: Debt; others: Debt[]; onCombine: (removeIds: string[], fields: Partial<Debt>) => void }) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set(others.filter(o => o.type === debt.type).map(o => o.id)))
  const chosen = others.filter(o => picked.has(o.id))
  const sum = (k: 'currentBalance' | 'monthlyPayment') => [debt, ...chosen].reduce((a, d) => a + (d[k] || 0), 0)
  const [name, setName] = useState(debt.institution || '')
  const [balance, setBalance] = useState<number | undefined>(undefined)
  const [rate, setRate] = useState<number | undefined>(undefined)
  const rates = [debt, ...chosen].map(d => Number(d.interestRate) || 0)
  const autoRate = Math.max(...rates)
  if (!open) return (
    <button onClick={() => setOpen(true)} className="flex items-center gap-2 min-h-[44px] text-body font-semibold text-ink cursor-pointer">
      <Merge size={16} aria-hidden="true" /> Combine with another debt
    </button>
  )
  const all = [debt, ...chosen]
  const owners = new Set(all.map(d => d.owner))
  const allZero = all.every(d => d.isZeroPercent)
  const combine = () => {
    onCombine(chosen.map(c => c.id), {
      label: name.trim() || debt.label,
      institution: name.trim() || debt.institution,
      currentBalance: balance ?? sum('currentBalance'),
      monthlyPayment: sum('monthlyPayment'),
      interestRate: rate ?? autoRate,
      owner: owners.size > 1 ? 'JOINT' : debt.owner,
      isZeroPercent: allZero,
      zeroPercentExpiryDate: allZero ? all.map(d => d.zeroPercentExpiryDate).filter(Boolean).sort()[0] : undefined,
    })
    setOpen(false)
  }
  return (
    <div className="flex flex-col gap-3">
      <div>
        <div className="text-caption text-muted mb-1.5">Combine {debt.label} with</div>
        <div className="flex flex-col">
          {others.map(o => (
            <label key={o.id} className="flex items-center gap-3 min-h-[44px] cursor-pointer text-body">
              <input type="checkbox" className="w-5 h-5 shrink-0" checked={picked.has(o.id)} onChange={e => { const n = new Set(picked); if (e.target.checked) n.add(o.id); else n.delete(o.id); setPicked(n) }} />
              <span className="flex-1 min-w-0 truncate">{o.label}</span>
              <span className="tabular-nums text-muted shrink-0">{fmt(o.currentBalance)}</span>
            </label>
          ))}
        </div>
      </div>
      <Field label="Card name">
        <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Lloyds" aria-label="Card name" className={`${inputClass} w-full`} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Balance now £">
          <NumberInput value={balance ?? sum('currentBalance')} onChange={setBalance} ariaLabel="Combined balance" className={`${inputClass} w-full min-w-0`} />
        </Field>
        <Field label="Rate %">
          <NumberInput value={rate ?? autoRate} onChange={setRate} ariaLabel="Combined rate" className={`${inputClass} w-full min-w-0`} />
        </Field>
      </div>
      <p className="text-caption text-muted m-0 [text-wrap:pretty]">
        Payments add up to {fmt(sum('monthlyPayment'))} a month. Set the balance from your latest statement, as it may include other spending and interest.
      </p>
      <div className="flex gap-2">
        <button onClick={combine} disabled={chosen.length === 0} className="flex-1 bg-ink text-on-ink rounded-xl min-h-[44px] text-body font-semibold cursor-pointer disabled:opacity-40">
          Combine {chosen.length + 1} into one
        </button>
        <button onClick={() => setOpen(false)} className="px-4 bg-fill rounded-xl min-h-[44px] text-body cursor-pointer">Cancel</button>
      </div>
    </div>
  )
}

function DebtCard({ debt, ownerName, properties, onUpdate, onDelete, others, onCombine, onOpenMortgage }: {
  onOpenMortgage?: (id: string) => void;
  debt: Debt; ownerName: string; properties: Property[]
  onUpdate: (id: string, fields: Partial<Debt>) => void
  onDelete: (id: string) => void
  /** Other debts it could be combined with. */
  others: Debt[]
  onCombine: (removeIds: string[], fields: Partial<Debt>) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [editingLabel, setEditingLabel] = useState(false)
  const [labelDraft, setLabelDraft] = useState(debt.label)
  const [pendingDelete, setPendingDelete] = useState(false)
  const longPress = useLongPress(() => setPendingDelete(true), editingLabel)
  const commitLabel = () => { if (labelDraft.trim()) onUpdate(debt.id, { label: labelDraft.trim() }); setEditingLabel(false) }
  // Amortised, not balance ÷ payment — interest makes the real figure longer,
  // and a payment below the monthly interest never clears it at all.
  // Simulated month by month, so a 0% deal switches to its follow-on rate when it ends.
  const months = debt.type === 'MORTGAGE' ? undefined : debt.currentBalance > 0 && debt.monthlyPayment > 0 ? debtPayoff(debt).months : undefined
  const property = properties.find(p => p.id === debt.propertyId)
  const securable = debt.type === 'MORTGAGE' || debt.type === 'OTHER' || debt.type === 'PERSONAL_LOAN'

  return (
    <>
      {pendingDelete && (
        <ConfirmDelete label={debt.label} onConfirm={() => { onDelete(debt.id); setPendingDelete(false) }} onCancel={() => setPendingDelete(false)} />
      )}
      <div className={`card mb-2 overflow-hidden ${ownerBorderClass(debt.owner)}`} {...longPress}>
        <div className="flex items-center gap-2 px-3 py-2.5">
          <div className="flex-1 min-w-0">
            {editingLabel ? (
              <input
                value={labelDraft}
                onChange={e => setLabelDraft(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') commitLabel() }}
                onBlur={commitLabel}
                onTouchStart={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}
                aria-label="Debt name"
                className={`${inputClass} w-full min-w-0 font-semibold text-lead`}
                autoFocus
              />
            ) : (
              <span
                onClick={() => { setLabelDraft(debt.label); setEditingLabel(true) }}
                onTouchStart={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}
                role="button" tabIndex={0}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { setLabelDraft(debt.label); setEditingLabel(true) } }}
                className="inline-block font-semibold text-[16px] cursor-text py-1 rounded break-words min-h-[32px]"
              >
                {debt.label}
              </span>
            )}
            <div className="text-label text-muted mt-0.5">
              {DEBT_LABELS[debt.type]} · {ownerName}
              {months != null && ` · ~${months} months left`}
              {months === null && <span className="text-negative font-semibold"> · payment doesn&apos;t cover interest</span>}
            </div>
            {(property || debt.sharedContribution) && (
              <span className="flex gap-1 flex-wrap mt-1">
                {debt.sharedContribution && <span className="pill pill-joint">Household cost</span>}
                {property && <span className="pill pill-accent"><Home size={9} /> {property.label}</span>}
              </span>
            )}
          </div>
          <div className="text-right shrink-0">
            <div className={`font-serif font-bold text-lg tabular-nums ${debt.type === 'MORTGAGE' ? 'text-ink' : 'text-negative'} leading-tight`}>{fmt(debt.currentBalance)}</div>
            {debt.monthlyPayment > 0 && <div className="text-label text-muted">{fmtBudget(debt.monthlyPayment)}/mo</div>}
          </div>
          <ExpandButton expanded={expanded} onClick={() => setExpanded(e => !e)} label={expanded ? 'Collapse debt details' : 'Expand debt details'} />
        </div>

        {debt.type === 'MORTGAGE' && onOpenMortgage && <button onClick={() => onOpenMortgage(debt.id)} className="w-full px-3 py-3 min-h-[48px] border-t border-line flex justify-between items-center gap-3 text-left cursor-pointer">
          <span><span className="block text-body font-semibold">Mortgage planner</span><span className="block text-caption text-muted">{debt.mortgage?.dealEnds ? `Deal ends ${new Date(debt.mortgage.dealEnds + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Deal details, renewal and rate scenarios'}</span></span>
          <span className="text-muted" aria-hidden="true">→</span>
        </button>}

        {expanded && (
          <div className="px-3 pb-2 border-t border-border">
            {debt.type !== 'MORTGAGE' && <PanelSection title="Figures">
              <div className="grid grid-cols-3 gap-2">
                {([
                  { label: 'Balance £', value: debt.currentBalance, key: 'currentBalance' },
                  { label: 'Monthly £', value: debt.monthlyPayment, key: 'monthlyPayment' },
                  { label: 'Rate %',    value: debt.interestRate,   key: 'interestRate' },
                ] as const).map(({ label, value, key }) => (
                  <Field key={key} label={label}>
                    <NumberInput
                      value={value || undefined}
                      onChange={v => onUpdate(debt.id, { [key]: v ?? 0 })}
                      ariaLabel={label}
                      className={`${inputClass} w-full min-w-0`}
                    />
                  </Field>
                ))}
              </div>
              <div className="flex items-center gap-3 mt-2">
                <label className="flex items-center gap-2 text-body cursor-pointer min-h-[44px] shrink-0">
                  <input type="checkbox" className="w-5 h-5" checked={debt.isZeroPercent} onChange={e => onUpdate(debt.id, { isZeroPercent: e.target.checked })} />
                  0% deal
                </label>
                {debt.isZeroPercent && (
                  <div className="flex-1 min-w-0">
                    <MonthInput
                      ariaLabel="0% deal ends"
                      value={debt.zeroPercentExpiryDate}
                      onChange={v => onUpdate(debt.id, { zeroPercentExpiryDate: v })}
                    />
                  </div>
                )}
              </div>
              <input
                value={debt.institution ?? ''}
                onChange={e => onUpdate(debt.id, { institution: e.target.value })}
                placeholder="Lender (optional)"
                className={`${inputClass} mt-2 w-full`}
              />
            </PanelSection>}

            {debt.type !== 'MORTGAGE' && debt.currentBalance > 0 && (
              <PanelSection title="Pay it off">
                <ClearBy debt={debt} onUse={p => onUpdate(debt.id, { monthlyPayment: p })} />
              </PanelSection>
            )}

            {debt.type !== 'MORTGAGE' && others.length > 0 && (
              <PanelSection title="Combine">
                <CombineWith debt={debt} others={others} onCombine={onCombine} />
              </PanelSection>
            )}

            {securable && properties.length > 0 && (
              <PanelSection title="Secured on">
                <select
                  value={debt.propertyId ?? ''}
                  onChange={e => onUpdate(debt.id, { propertyId: e.target.value || undefined })}
                  className={`${inputClass} w-full`}
                >
                  <option value="">Not secured on a property</option>
                  {properties.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
                <p className="text-caption text-muted mt-1 mb-0">Linking it works out that property&apos;s equity and loan-to-value on Assets.</p>
              </PanelSection>
            )}

            {debt.owner !== 'JOINT' && (
              <PanelSection title="Who it's for">
                <label className="flex items-start gap-3 cursor-pointer min-h-[44px] py-1">
                  <input
                    type="checkbox"
                    checked={!!debt.sharedContribution}
                    onChange={e => onUpdate(debt.id, { sharedContribution: e.target.checked || undefined })}
                    className="mt-0.5 shrink-0 w-5 h-5"
                  />
                  <span className="text-body text-ink leading-snug">
                    {ownerName} pays this, but it&apos;s for the household
                    <span className="block text-caption text-muted mt-0.5">Counts the repayment towards their share of household costs on Fair Share.</span>
                  </span>
                </label>
              </PanelSection>
            )}

            <div className="pt-1 border-t border-border">
              <DeleteAction label="Delete debt" onClick={() => setPendingDelete(true)} />
            </div>
          </div>
        )}
      </div>
    </>
  )
}

export default function DebtsScreen({ budget, onOpenMortgage }: { budget: BudgetHook; onOpenMortgage?: (id: string) => void }) {
  const { data, addDebt, updateDebt, deleteDebt, combineDebts, totals } = budget
  const [adding, setAdding] = useState(false)
  const addForm = useRef<HTMLDivElement>(null)
  useEffect(() => { if (adding) addForm.current?.scrollIntoView({ block: 'nearest' }) }, [adding])
  const startAdding = (type: DebtType) => { setNewType(type); setAdding(true) }
  const [newLabel, setNewLabel] = useState('')
  const [newOwner, setNewOwner] = useState<Owner>('JOINT')
  const [newType, setNewType] = useState<DebtType>('CREDIT_CARD')

  const ownerName = (o: Owner) => o === 'NIAMH' ? (data.nameNiamh || 'Person 1') : o === 'RUPERT' ? (data.nameRupert || 'Person 2') : (data.nameJoint || 'Joint')
  const submit = () => { if (newLabel.trim()) { addDebt(newOwner, newType, newLabel.trim()); setNewLabel(''); setAdding(false) } }
  const totalBalance = data.debts.reduce((a, d) => a + d.currentBalance, 0)
  const properties = data.properties ?? []

  return (
    <div className="px-5 pt-5 pb-[calc(32px+env(safe-area-inset-bottom))]">
      <h2 className="text-[22px] font-semibold tracking-tight m-0">Mortgages, loans & cards</h2>
      <p className="text-label text-muted mt-1 mb-5">Your outstanding balances and monthly payments.</p>
      <div className="flex justify-between items-baseline mb-4">
        <h2 className="text-[22px] leading-7 font-semibold tracking-[-0.01em] m-0">Total owed</h2>
        <div className={`text-[22px] font-bold tabular-nums ${totalBalance > 0 ? 'text-negative' : 'text-muted'}`}>{fmt(totalBalance)}</div>
      </div>

      {data.debts.length > 0 && (
        <div className="grid grid-cols-3 gap-2 mb-4">
          {([
            { owner: 'NIAMH' as Owner, total: totals.debtN },
            { owner: 'RUPERT' as Owner, total: totals.debtR },
            { owner: 'JOINT' as Owner, total: totals.debtJoint },
          ]).map(({ owner, total }) => (
            <div key={owner} className={`card px-2.5 py-2 text-center ${ownerBorderClass(owner)}`}>
              <div className="text-caption text-muted mb-0.5 truncate">{ownerName(owner)}</div>
              <div className={`text-body font-bold tabular-nums ${total > 0 ? 'text-negative' : 'text-muted'}`}>{total > 0 ? `${fmtBudget(total)}/mo` : '—'}</div>
            </div>
          ))}
        </div>
      )}

      {data.debts.length > 0 && ([['MORTGAGE', 'Mortgages'], ['OTHER', 'Other borrowing']] as const).map(([group, title]) => {
        const debts = data.debts.filter(debt => group === 'MORTGAGE' ? debt.type === 'MORTGAGE' : debt.type !== 'MORTGAGE')
        return <section key={group} className="mb-5" aria-label={title}>
          <div className="flex items-center justify-between gap-3 mb-2"><h3 className="text-[19px] font-semibold m-0">{title}</h3><button onClick={() => startAdding(group === 'MORTGAGE' ? 'MORTGAGE' : 'CREDIT_CARD')} className="text-label text-ink-2 min-h-[44px] flex items-center gap-1.5 cursor-pointer"><Plus size={16} /> {group === 'MORTGAGE' ? 'Add mortgage' : 'Add debt'}</button></div>
          {debts.length === 0 ? <p className="text-label text-muted mt-0 mb-2">{group === 'MORTGAGE' ? 'No mortgage added. Add one to track its balance and plan for a new rate.' : 'No other borrowing added.'}</p> : <div className="lg:columns-2 lg:gap-5 [&>*]:break-inside-avoid">{debts.map(d => <DebtCard
            key={d.id} debt={d} ownerName={ownerName(d.owner)} properties={properties} onUpdate={updateDebt} onDelete={deleteDebt}
            others={data.debts.filter(o => o.id !== d.id && o.type !== 'MORTGAGE')} onOpenMortgage={onOpenMortgage}
            onCombine={(ids, fields) => combineDebts(d.id, ids, fields)}
          />)}</div>}
        </section>
      })}

      {data.debts.length === 0 && !adding && (
        <div className="text-center mt-8">
          <p className="text-muted text-sm mt-0 mb-4">No debts added yet. Add a mortgage, loan or card to track balances and payments.</p>
          <button
            onClick={() => startAdding('CREDIT_CARD')}
            className="inline-flex items-center justify-center gap-2 min-h-[52px] px-5 border-2 border-dashed border-line-2 rounded-xl text-ink-2 text-body cursor-pointer bg-transparent"
          >
            <Plus size={14} /> Add debt
          </button>
        </div>
      )}

      {adding ? (
        <div ref={addForm} className="card p-3 mt-2">
          <input
            value={newLabel}
            onChange={e => setNewLabel(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') submit() }}
            aria-label="Debt name"
            placeholder={newType === 'MORTGAGE' ? "Mortgage name, e.g. Main loan" : "Debt name…"}
            autoFocus
            className={`${inputClass} w-full mb-2`}
          />
          <div className="flex gap-2 flex-wrap mb-2">
            <select value={newOwner} onChange={e => setNewOwner(e.target.value as Owner)} aria-label="Owner" className={`${inputClass} flex-1 cursor-pointer`}>
              <option value="NIAMH">{ownerName('NIAMH')}</option>
              <option value="RUPERT">{ownerName('RUPERT')}</option>
              <option value="JOINT">{ownerName('JOINT')}</option>
            </select>
            <select value={newType} onChange={e => setNewType(e.target.value as DebtType)} aria-label="Type" className={`${inputClass} flex-1 cursor-pointer`}>
              {Object.entries(DEBT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="flex gap-2">
            <button onClick={submit} className="flex-1 bg-ink text-on-ink border-0 rounded-xl min-h-[48px] cursor-pointer text-body font-semibold">Add debt</button>
            <button onClick={() => setAdding(false)} className="px-5 bg-fill border-0 rounded-xl min-h-[48px] cursor-pointer text-body">Cancel</button>
          </div>
        </div>
      ) : data.debts.length > 0 ? (
        <button
          onClick={() => startAdding('CREDIT_CARD')}
          className="flex items-center justify-center gap-2 mt-3 w-full min-h-[52px] border-2 border-dashed border-line-2 rounded-xl text-ink-2 text-body cursor-pointer bg-transparent"
        >
          <Plus size={14} /> Add debt
        </button>
      ) : null}

      {data.debts.length > 0 && (
        <p className="text-caption text-muted text-center mt-5 mb-1 select-none">Tap a name to edit · open a debt for details and delete</p>
      )}
    </div>
  )
}
