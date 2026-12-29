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

function Scenario({ row, start, cash, extras, usual }: {
  row: Plan['normal'] & { title: string }; start: Date; cash: number | null; extras: number; usual: boolean
}) {
  const { shortfall, average, months, hasCosts } = row
  const when = shortfall && new Date(start.getFullYear(), start.getMonth() + shortfall.offset, 1)
    .toLocaleDateString('en-GB', {month:'long', year:'numeric'})
  return <details className="border-t border-line">
    <summary className="cursor-pointer flex items-center gap-2 py-2 min-h-[48px]">
      <span className="flex-1 min-w-0 break-words text-body">{row.title}
        <span className="life-note">{!hasCosts ? 'Select costs below' : money(Math.abs(average)) +
          (!row.income ? ' per month' : average < 0 ? ' monthly surplus' : ' monthly gap')}</span>
      </span>
      <strong className="num">{months == null ? '—' : duration(months) + ' mo'}</strong>
      <span aria-hidden="true" className="runway-arrow text-muted">⌄</span>
    </summary>
    <div className="rounded-xl bg-fill px-3 py-3 mb-3 text-label">
      <p className="m-0">{usual ? 'All planned bills and debt payments, with no income.' :
        row.income ? 'Only this person’s planned income continues. It pays for the household’s essentials. Any surplus carries forward.' :
        'Only the bills you select below and debt payments continue. All income stops.'} New savings pause.</p>
      <dl className="my-3 num">
        {[
          ['Bills and debts', money(row.costs)],
          ['Outstanding one-offs', money(extras / 12)],
          ['Income kept', money(row.income)],
        ].map(([label,value]) => <div className="flex flex-wrap justify-between gap-x-2 py-1 border-b border-line" key={label}>
          <dt>{label}</dt><dd className="m-0">{value}</dd>
        </div>)}
      </dl>
      <p className="life-note">Monthly averages over 12 months. We use the actual schedule to estimate when cash runs out.</p>
      <p className="mb-0">{cash == null ? 'Add a cash balance in Wealth to see how long it lasts.' :
        !hasCosts ? 'Choose at least one cost to estimate cover.' :
        shortfall ? <>In {when}, you’d have <strong>{money(shortfall.opening)}</strong> left from {money(cash)} and need <strong>{money(shortfall.needed)}</strong> from savings that month. That’s the first month you couldn’t cover in full.</> :
        'Your cash lasts at least 10 years under these assumptions. The estimate stops there.'}</p>
    </div>
  </details>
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
          {normal.months === essentials.months && bills.length > 0 && bills.every(b => b.essential) &&
            <p className="life-note mt-1 mb-0">All bills currently count as essential. Open “Review essential costs” below to change this.</p>}
        </> : <p className="life-note">{cash == null ? 'Add cash, savings or a cash ISA in Wealth to estimate your cover.' : 'Choose the bills you’d keep paying if your income stopped.'}</p>}
      </div>
      {(cash == null && onOpenWealth) || (!normal.hasCosts && onOpenBudget) ? (
        <div className="flex flex-wrap items-center gap-x-3">
          {cash == null && onOpenWealth && <button onClick={onOpenWealth} className="underline min-h-[44px]">Open Wealth</button>}
          {!normal.hasCosts && onOpenBudget && <button onClick={onOpenBudget} className="underline min-h-[44px]">Add costs in Budget</button>}
        </div>
      ) : null}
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
        <p className="life-note mb-2">Tap a scenario to see the maths. The first two assume all income stops.</p>
        {rows.map((row,i) => <Scenario key={row.title + i} row={row} start={plan.start} cash={cash} extras={plan.extras} usual={i === 0} />)}
      </div>}
      {essentials.hasCosts && <div className="bg-fill rounded-2xl px-3 py-3 my-3">
        <h3 className="font-semibold text-body m-0 mb-1">Emergency fund targets</h3>
        <p className="life-note mt-1 mb-2">Each target covers essentials with no income. “To go” is the extra cash you’d need after using your selected savings.</p>
        {targets.map(t => <div className="flex gap-2 flex-wrap justify-between items-baseline py-1 text-label" key={t.months}>
          <span>{t.months} mo · {money(t.required)}</span>
          <strong className="num">{t.gap == null ? '—' : !t.required ? 'No costs due' : t.gap === 0 ? 'Covered' : money(t.gap) + ' to go'}</strong>
        </div>)}
      </div>}
      <details className="border-t border-line text-label">
        <summary className="cursor-pointer py-3 min-h-[48px] font-semibold">Review essential costs</summary>
        <p className="life-note">Tick bills you’d keep paying if income stopped. You can also choose Essential or Optional when editing a bill in Budget. Discretionary bills start unticked. Debt payments of {money(plan.debt)} a month always count. Your choices save automatically and leave the spending plan unchanged.</p>
        {bills.map(({item,key,group,essential}) => <label key={key + ':' + item.id} className="flex items-center gap-3 min-h-[52px] py-1 border-t border-line">
          <input type="checkbox" className="w-5 h-5 shrink-0 accent-ink" checked={essential}
            onChange={e => budget.setRunwayEssential(key,item.id,e.target.checked)} />
          <span className="flex-1 min-w-0 break-words">{item.label}<span className="life-note">{group} · {paymentScheduleLabel(item)}</span></span>
          <span className="num">{money(item.amount)}</span>
        </label>)}
      </details>
      {accounts.length > 0 && <details className="border-t border-line text-label">
        <summary className="cursor-pointer py-3 min-h-[48px] font-semibold">Choose accessible savings</summary>
        <p className="life-note">Tick only money you can use today. Untick any pot you’ve set aside. This saves automatically and leaves your Wealth balances unchanged. Negative balances always reduce available cash.</p>
        {accounts.map(({asset, owner, name, date}) => <label key={owner + ':' + asset.id} className="flex items-center gap-3 min-h-[52px] border-t border-line">
          <input className="w-5 h-5 shrink-0 accent-ink" type="checkbox" checked={asset.amount < 0 || !asset.excludeFromRunway} disabled={asset.amount < 0}
            onChange={e => budget.updateAssetFields(owner,date,asset.id,{excludeFromRunway: !e.target.checked})} />
          <span className="flex-1 min-w-0 break-words">{asset.label}<span className="life-note">{name}{asset.institution && ' · ' + asset.institution}</span></span>
          <span className="num">{money(asset.amount)}</span>
        </label>)}
      </details>}
      <details className="border-t border-line text-label">
        <summary className="cursor-pointer py-3 min-h-[48px] font-semibold">How it’s calculated</summary>
        <p>The yellow dot shows how long your essentials are covered on a 12-month scale. A dot at the end means a year or more. We round down to tenths of a month.</p>
        <p>Starting with this full month, we apply the bills and income scheduled each month. We hold debt payments steady and pause new savings. Targets cover essentials with no income.</p>
        <p>We include {money(plan.extras)} of outstanding one-offs in the next 12 pay periods, after allowing for money in linked excluded pots. After that, the annual schedule repeats without one-offs.</p>
        <p>Only selected cash, savings accounts and cash ISAs count. Investments, pensions and property are excluded. Figures assume you can use these balances today. Part-month estimates spread costs evenly, ignore exact payment dates and stop at 120 months.</p>
      </details>
    </div>
  </section>
}
