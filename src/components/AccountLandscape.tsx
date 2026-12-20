'use client'

import { useState } from 'react'
import { BudgetData, fmt } from '@/lib/models'
import { accountHistory } from '@/lib/financialLife'

export default function AccountLandscape({ data }: { data: BudgetData }) {
  const [range, setRange] = useState(6)
  const [selected, setSelected] = useState('')
  const points = accountHistory(data, range)
  const values = points.flatMap(p => p.value == null ? [] : [p.value])
  if (values.length < 2 && range === 6 && accountHistory(data, 12).filter(p => p.value != null).length < 2) {
    return <div className="peak-art h-40" aria-hidden="true" />
  }
  const low = Math.min(...values)
  const span = Math.max(...values) - low
  const x = (i: number) => 12 + i * 336 / (range - 1)
  const y = (v: number) => span ? 122 - (v - low) / span * 100 : 75
  const current = points.find(p => p.month === selected) ?? points[range - 1]
  const label = (p: typeof current) => p.date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
  return <section className="mt-4" aria-label="Recorded savings and investments">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-body font-medium">Savings &amp; investments</h2>
      <div className="flex">{[6, 12].map(months => <button key={months}
        className="min-w-[44px] px-3 min-h-[44px] text-label rounded-full aria-pressed:bg-ink aria-pressed:text-on-ink"
        aria-pressed={months === range} onClick={() => { setRange(months); setSelected('') }}>{months}M</button>)}</div>
    </div>
    <div className="text-label text-muted" aria-live="polite">{label(current)} · {current.value == null ? 'No balance recorded' : fmt(current.value)}</div>
    <div className="relative mt-2">
      <div className="peak-art absolute inset-0 opacity-60" aria-hidden="true" />
      <svg viewBox="0 0 360 160" aria-hidden="true" className="relative w-full">
        {points.map(({ month, value }, i) => {
          if (value == null) return null
          const prev = points[i - 1]?.value
          return <g key={month} stroke="var(--bg)" strokeWidth="2">
            {prev != null && <>
              <line x1={x(i-1)} x2={x(i)} y1={y(prev)} y2={y(value)} strokeWidth="6" />
              <line x1={x(i-1)} x2={x(i)} y1={y(prev)} y2={y(value)} stroke="var(--ink)" strokeWidth="3" />
            </>}
            <circle cx={x(i)} cy={y(value)} r={month === current.month ? 6 : 3.5} fill="var(--ink)" />
          </g>
        })}
      </svg>
      <div className="absolute inset-0 flex">
        {points.map(p => <button key={p.month} className="flex-1 cursor-pointer"
          aria-label={label(p) + ', ' + (p.value == null ? 'no record' : fmt(p.value))}
          aria-pressed={p.month === current.month} onClick={() => setSelected(p.month)} />)}
      </div>
    </div>
    <div className="flex justify-between text-caption text-muted">
      {points.map((p, i) => <span key={p.month}>{p.date.toLocaleDateString('en-GB', { month: range === 6 ? 'short' : 'narrow' })}</span>)}
    </div>
    <div className="flex items-center justify-between gap-2 mt-2 text-label">
      <button className="min-h-[44px] px-2 font-semibold disabled:opacity-50" disabled={current === points[0]}
        onClick={() => setSelected(points[points.indexOf(current) - 1].month)}>← Previous</button>
      <button className="min-h-[44px] px-2 font-semibold disabled:opacity-50" disabled={current === points[range - 1]}
        onClick={() => setSelected(points[points.indexOf(current) + 1].month)}>Next →</button>
    </div>
    <p className="text-caption text-muted">Tap a month on the chart to see its balance. This line tracks savings and investments only. Gaps mean no balance was recorded.</p>
  </section>
}
