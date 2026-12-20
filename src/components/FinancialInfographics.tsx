'use client'

import { useState } from 'react'
import { fmt } from '@/lib/models'
import { moneyFlow, runwayCosts, Stream, yearAhead } from '@/lib/infographics'

type Flow = ReturnType<typeof moneyFlow>

// Each ribbon keeps the same thickness at the edge and at the household pool.
// The space between ribbons keeps small amounts easy to tap.
function ribbons(streams: Stream[], height: number, scale: number) {
  const total = streams.reduce((s, row) => s + row.amount * scale, 0)
  const gap = (height - total) / streams.length
  let centre = (height - total) / 2
  return streams.map((row, i) => {
    const width = row.amount * scale
    const edge = centre - (height - total) / 2 + gap * (i + 0.5)
    const path = `M0 ${edge} C48 ${edge} 52 ${centre} 100 ${centre} v${width} C52 ${centre + width} 48 ${edge + width} 0 ${edge + width}Z`
    centre += width
    return { row, path, size: gap + width }
  })
}

export function MoneyFlow({ flow }: { flow: Flow }) {
  const [selected, select] = useState<string>()
  const { sources, uses } = flow
  if (!sources.length || !uses.length) return null
  const height = 94 + Math.max(sources.length, uses.length) * 52
  const scale = 94 / sources.reduce((s, row) => s + row.amount, 0)
  const sides = [ribbons(sources, height, scale), ribbons(uses, height, scale)]
  const active = sides.flat().find(({ row }) => row.colour === selected)?.row
  return (
    <section className="card p-4 mb-3">
      <h2 className="section-label m-0">Money flow</h2>
      <div className="mt-1 text-label text-muted">Planned household income this month</div>
      <div className="text-[26px] font-semibold num">{fmt(flow.income)}</div>
      <div className="grid grid-cols-2 my-2">
        {sides.map((side, index) => (
          <div key={index} className={`flex min-w-0 ${index ? 'flex-row-reverse' : ''}`}>
            <div className="flex-1 min-w-0">
              {side.map(({ row, size }) => (
                <button key={row.colour} style={{ height: size }} aria-pressed={active === row}
                  onClick={() => select(active === row ? undefined : row.colour)}
                  className={`block w-full px-1 rounded-lg text-label cursor-pointer ${index ? 'text-right' : 'text-left'} ${active === row ? 'bg-fill' : ''}`}>
                  <span className="block truncate">{row.label}</span>
                  <span className="block num font-semibold text-ink break-all">{fmt(row.amount)}</span>
                </button>
              ))}
            </div>
            <svg aria-hidden="true" className="w-[30%] shrink-0" style={{ height, transform: index ? 'scaleX(-1)' : undefined }}
              viewBox={`0 0 100 ${height}`} preserveAspectRatio="none">
              {side.map(({ row, path }) => (
                <path key={row.colour} d={path} fill={`var(--${row.colour})`} opacity={active && active !== row ? 0.25 : 0.85}
                  className="cursor-pointer" onClick={() => select(active === row ? undefined : row.colour)} />
              ))}
            </svg>
          </div>
        ))}
      </div>
      <div aria-live="polite" className="border-t border-line pt-3 text-label">
        {active ? <>
          <div className="flex justify-between gap-2 font-semibold"><span className="break-words min-w-0">{active.label}</span>{fmt(active.amount)}</div>
          {active.note}
          {[...active.rows].sort((a, b) => b.amount - a.amount).map((row, i) => (
            <div key={i} className="flex justify-between gap-2 mt-2">
              <span className="min-w-0 break-words">{row.label}<span className="block text-caption text-muted">{row.group}</span></span>
              <span className="num">{fmt(row.amount)}</span>
            </div>
          ))}
        </> : <span className="text-muted">Tap an amount to explore it. Income is pooled for this view. One-offs follow pay periods and exclude costs paid from savings.</span>}
      </div>
    </section>
  )
}

export function RunwayComparison({ flow, cash }: { flow: Flow; cash: number }) {
  const [choices, setChoices] = useState<Record<string, boolean>>({})
  const essentials = runwayCosts(flow, choices)
  const longest = essentials > 0 ? cash / essentials : cash / flow.outgoings
  return (
    <>
      {([['Current lifestyle', flow.outgoings], ['Essentials only', essentials]] as const).map(([label, amount], index) => (
        <div key={label} className="mb-4">
          <div className="flex flex-wrap gap-x-2 items-baseline justify-between">
            <span className="text-body font-medium">{label}</span>
            <span className="text-lead num font-semibold">{amount > 0 ? (cash / amount).toFixed(1) + ' months' : 'Select costs'}</span>
          </div>
          <div className="my-1.5 h-2 rounded-full bg-fill overflow-hidden">
            <div className={`h-full rounded-full ${index ? 'bg-save' : 'bg-ink'}`}
              style={{ width: amount && longest ? (cash / amount / longest) * 100 + '%' : 0 }} />
          </div>
          <div className="text-caption text-muted num">{fmt(amount)} per month</div>
        </div>
      ))}
      <p className="text-label m-0">{fmt(cash)} in cash, savings accounts and cash ISAs. Assumes immediate access and repeats this month’s scheduled costs, excluding one-offs and new savings.</p>
      <details className="mt-2 text-label">
        <summary className="cursor-pointer leading-[44px] font-semibold">Review essential costs</summary>
        <p className="text-muted mt-0">Debt payments always count. Only expenses marked discretionary start unchecked. Changes here apply until you leave Analysis.</p>
        {flow.bills.map(b => (
          <label key={b.id} className="flex items-center gap-2 min-h-[48px] border-t border-line cursor-pointer">
            <input type="checkbox" className="w-4 h-4 shrink-0 accent-ink" checked={choices[b.id] ?? b.essential}
              onChange={e => setChoices({ ...choices, [b.id]: e.target.checked })} />
            <span className="flex-1 min-w-0 break-words">{b.label}<span className="block text-muted text-caption">{b.group}</span></span>
            <span className="num">{fmt(b.amount)}</span>
          </label>
        ))}
      </details>
    </>
  )
}

export function YearAhead({ months }: { months: ReturnType<typeof yearAhead> }) {
  const [selected, select] = useState<string>()
  const current = months.find(m => m.key === selected) ?? months.find(m => m.events.length)
  if (!current) return null
  const full = (date: Date) => date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  return (
    <section className="card p-4 mb-3">
      <h2 className="section-label m-0">Your year ahead</h2>
      <p className="text-label mt-1 text-muted">{full(months[0].start)} – {full(months[11].start)}</p>
      <div className="grid grid-cols-6 gap-y-1">
        {months.map(m => (
          <button key={m.key} aria-label={`${full(m.start)}, ${m.events.length} events`}
            aria-pressed={m === current} onClick={() => select(m.key)}
            className={`flex flex-col items-center justify-center min-h-[54px] text-label rounded-xl cursor-pointer ${m === current ? 'bg-ink text-on-ink' : 'hover:bg-fill'}`}>
            {m.start.toLocaleDateString('en-GB', { month: 'short' })}
            <span className={`text-caption font-semibold ${m === current ? '' : m.events.length ? 'text-pos' : 'text-muted'}`}>{m.events.length || '–'}</span>
          </button>
        ))}
      </div>
      <div className="mt-3 pt-3 border-t border-line text-label" aria-live="polite">
        <div className="font-semibold mb-2">{full(current.start)}</div>
        {!current.events.length && <span className="text-muted">No upcoming dates recorded this month.</span>}
        {current.events.map((event, i) => (
          <div key={i} className="flex gap-3 py-1.5">
            <span className="text-muted w-10 shrink-0 num">{event.date.length === 10 ? Number(event.date.slice(-2)) : 'Month'}</span>
            <div className="min-w-0 break-words">{event.title}<div className="text-caption text-muted">{event.detail}</div></div>
          </div>
        ))}
      </div>
    </section>
  )
}
