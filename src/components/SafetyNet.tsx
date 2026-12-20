'use client'

import { paymentScheduleLabel, transferMoney as money } from '@/lib/models'
import { horizon, safetyNet } from '@/lib/runway'
import type { useBudget } from '@/hooks/useBudget'

type Plan = ReturnType<typeof safetyNet>
export function duration(months: number | null) {
  if (months == null) return '—'
  if (months >= horizon) return horizon + '+'
  if (months > 0 && months < 0.1) return '<0.1'
  return (Math.floor(months * 10) / 10).toFixed(1)
}

export default function SafetyNet({ budget, plan, onOpenWealth, onOpenBudget }: {
  budget: ReturnType<typeof useBudget>; plan: Plan; onOpenWealth?: () => void; onOpenBudget?: () => void
}) {
  const { cash, essentials, normal, scenarios, accounts, bills, targets } = plan
  const rows = [
    { title: 'Usual spending', ...normal },
    { title: 'Essentials only', ...essentials },
    ...scenarios.map(s => ({ ...s, title: 'Only ' + s.name + '’s income' })),
  ]
  return <section className="card safety-net mb-4 overflow-hidden" aria-label="Your safety net">
    <div className="p-5 pb-0">
      <h2 className="life-title text-[26px] m-0">Your safety net</h2>
      <div aria-live="polite" className="mt-2">
        {essentials.months != null ? <>
          <div className="life-title text-[38px] leading-tight">{duration(essentials.months)} months</div>
          <p className="life-note m-0">{money(cash!)} available for essentials if all income stops.</p>
        </> : <p className="life-note">{cash == null ? 'Add cash, savings or a cash ISA in Wealth to estimate your cover.' : 'Choose the bills you’d keep paying if your income stopped.'}</p>}
      </div>
      {cash == null && onOpenWealth && <button onClick={onOpenWealth} className="underline min-h-[44px]">Open Wealth</button>}
      {!normal.hasCosts && onOpenBudget && <button onClick={onOpenBudget} className="underline min-h-[44px]">Add costs in Budget</button>}
    </div>
    {essentials.months != null && <div className="mx-5 mt-2 mb-4" aria-hidden="true">
      <div className="relative">
        <div className="peak-art h-[108px] sm:h-[142px]" />
        <div className="absolute inset-x-0 bottom-0 h-1.5 bg-fill rounded-full">
          <div className="h-full bg-ink rounded-full relative" style={{width: Math.min(100,essentials.months / 12 * 100) + '%'}}>
            <div className="absolute -right-2 -top-[5px] w-4 h-4 rounded-full border-2 border-ink bg-[#ffc34a]" />
          </div>
        </div>
      </div>
      <div className="mt-2 text-caption text-muted flex justify-between"><span>Now</span><span>3</span><span>6</span><span>9</span><span>12 mo</span></div>
    </div>}
    <div className="px-5 pb-3">
      {normal.hasCosts && <div className="mt-2">
        {rows.map((row,i) => <div key={i} className="flex gap-2 justify-between items-baseline flex-wrap py-2 border-t border-line">
          <div className="min-w-0 break-words text-body">{row.title}
            <span className="life-note">{!row.hasCosts ? 'Select costs below' : money(Math.abs(row.average)) + (i < 2 ? ' per month' : row.average > 0 ? ' monthly gap' : row.average < 0 ? ' monthly surplus' : ' monthly gap')}</span>
          </div>
          <strong className="num">{row.months == null ? '—' : duration(row.months) + ' mo'}</strong>
        </div>)}
        <p className="life-note mt-1">Monthly figures average the next 12 months. Single-income estimates use essentials only and carry spare income forward.</p>
      </div>}
      {essentials.hasCosts && <div className="bg-fill rounded-2xl px-3 py-3 my-3">
        <h3 className="font-semibold text-body m-0 mb-1">Emergency fund targets</h3>
        {targets.map(t => <div className="flex gap-2 flex-wrap justify-between items-baseline py-1 text-label" key={t.months}>
          <span>{t.months} mo · {money(t.required)}</span>
          <strong className="num">{t.gap == null ? '—' : !t.required ? 'No costs due' : t.gap === 0 ? 'Covered' : money(t.gap) + ' to go'}</strong>
        </div>)}
      </div>}
      <details className="border-t border-line text-label">
        <summary className="cursor-pointer py-3 min-h-[48px] font-semibold">Review essential costs</summary>
        <p className="life-note">Only discretionary bills start unchecked. Debt payments of {money(plan.debt)} a month always count. Changes save with your budget.</p>
        {bills.map(({item,key,group,essential}) => <label key={key + ':' + item.id} className="flex items-center gap-3 min-h-[52px] py-1 border-t border-line">
          <input type="checkbox" className="w-5 h-5 shrink-0 accent-ink" checked={essential}
            onChange={e => budget.setRunwayEssential(key,item.id,e.target.checked)} />
          <span className="flex-1 min-w-0 break-words">{item.label}<span className="life-note">{group} · {paymentScheduleLabel(item)}</span></span>
          <span className="num">{money(item.amount)}</span>
        </label>)}
      </details>
      {accounts.length > 0 && <details className="border-t border-line text-label">
        <summary className="cursor-pointer py-3 min-h-[48px] font-semibold">Choose accessible savings</summary>
        <p className="life-note">Untick money you can’t access immediately or have set aside. Negative balances always reduce available cash.</p>
        {accounts.map(({asset, owner, name, date}) => <label key={owner + ':' + asset.id} className="flex items-center gap-3 min-h-[52px] border-t border-line">
          <input className="w-5 h-5 shrink-0 accent-ink" type="checkbox" checked={asset.amount < 0 || !asset.excludeFromRunway} disabled={asset.amount < 0}
            onChange={e => budget.updateAssetFields(owner,date,asset.id,{excludeFromRunway: !e.target.checked})} />
          <span className="flex-1 min-w-0 break-words">{asset.label}<span className="life-note">{name}{asset.institution && ' · ' + asset.institution}</span></span>
          <span className="num">{money(asset.amount)}</span>
        </label>)}
      </details>}
      <details className="border-t border-line text-label">
        <summary className="cursor-pointer py-3 min-h-[48px] font-semibold">How it’s calculated</summary>
        <p>Starting with this full month, we apply the bills and income scheduled each month. We hold debt payments steady and pause new savings. Targets cover essentials with no income.</p>
        <p>We include {money(plan.extras)} of outstanding one-offs in the next 12 pay periods, after allowing for money in linked excluded pots. After that, the annual schedule repeats without one-offs.</p>
        <p>Only selected cash, savings accounts and cash ISAs count. Figures assume you can use these balances today. Part-month estimates spread costs evenly, ignore exact payment dates and stop at 120 months.</p>
      </details>
    </div>
  </section>
}
