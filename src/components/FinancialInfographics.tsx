'use client'

import { useId, useState } from 'react'
import { fmt } from '@/lib/models'
import { moneyFlow, runwayCosts, Stream, yearAhead } from '@/lib/infographics'

type Flow = ReturnType<typeof moneyFlow>

// Both edges follow the same pen movement so even a fine ribbon stays proportional.
function ribbons(streams: Stream[], height: number, scale: number) {
  const overlap = 20
  const total = streams.reduce((s, row) => s + row.amount * scale, 0)
  const gap = (height - total) / streams.length
  let pool = (height - total) / 2
  return streams.map((row, i) => {
    const width = row.amount * scale
    const edge = pool - (height - total) / 2 + gap * (i + 0.5)
    const start = pool
    pool += width
    // A wide, sweeping brush stroke that narrows the space between neighbouring bands.
    const curve = (offset: number, sway = 0) =>
      `M4 ${edge + offset} C64 ${edge + offset - 5 + sway} 98 ${start + offset + 8 - sway} 180 ${start + offset}h${overlap}`
    const path = curve(0) + `v${width}h${-overlap} C98 ${start + width + 8} 64 ${edge + width - 5} 4 ${edge + width}Z`
    return { row, path, width, curve }
  })
}

function InkFlow({ sides, active, toggle }: {
  sides: ReturnType<typeof ribbons>[]
  active?: Stream
  toggle: (row: Stream) => void
}) {
  const ink = 'flow-' + useId().replace(/:/g, '')
  return (
    <svg aria-hidden="true" className="block my-3 w-full" height="152" viewBox="0 0 360 152" preserveAspectRatio="none">
      <defs>
        {/* Roughen the print as one piece so neighbouring ribbons still meet. */}
        <filter id={ink} x="-3%" y="-6%" width="106%" height="112%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency=".17 .45" numOctaves="3" seed="12" result="fibres" />
          <feDisplacementMap in="SourceGraphic" in2="fibres" scale="2.25" xChannelSelector="R" yChannelSelector="G" result="print" />
          <feColorMatrix in="fibres" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.9 0 0 0 .50" result="grain" />
          <feComposite in="print" in2="grain" operator="in" />
        </filter>
        {/* Feather the pooled join without assigning any bill to a particular earner. */}
        {sides[0].map(({ row }) => (
          <linearGradient key={row.colour} id={ink + row.colour}>
            <stop offset="79%" stopColor={`var(--${row.colour})`} />
            <stop offset="100%" stopColor={`var(--${row.colour})`} stopOpacity="0" />
          </linearGradient>
        ))}
      </defs>
      <g filter={`url(#${ink})`}>
        {[1, 0].map(index => (
          <g key={index} transform={index ? 'translate(360 0) scale(-1 1)' : undefined}>
            {sides[index].map(({ row, path, width, curve }) => (
              <g key={row.colour} opacity={active && active !== row ? 0.28 : 1}
                className="cursor-pointer" onClick={() => toggle(row)}>
                <path d={path} fill={index ? `var(--${row.colour})` : `url(#${ink + row.colour})`} />
                {width > 5 && <g fill="none" pointerEvents="none">
                  {[0, width].map(y => <path key={y} d={curve(y, 1.4)}
                    stroke="var(--ink)" strokeWidth=".75" opacity=".68" />)}
                  {Array.from({ length: Math.floor(width / 2) }, (_, n) => (
                    <path key={n} d={curve(1.3 + n * 2, 2 * Math.sin(n * 7))}
                      stroke="var(--bg)" strokeWidth={n % 4 ? .45 : .85} opacity=".46"
                      strokeDasharray="2 3 19 5 1 4 7 11 32 15" strokeDashoffset={n * 37} />
                  ))}
                </g>}
              </g>
            ))}
          </g>
        ))}
      </g>
    </svg>
  )
}

export function MoneyFlow({ flow }: { flow: Flow }) {
  const [selected, select] = useState<string>()
  const { sources, uses } = flow
  if (!sources.length || !uses.length) return null
  const height = 152
  const scale = 106 / sources.reduce((s, row) => s + row.amount, 0)
  const sides = [ribbons(sources, height, scale), ribbons(uses, height, scale)]
  const active = sides.flat().find(({ row }) => row.colour === selected)?.row
  const toggle = (row: Stream) => select(active === row ? undefined : row.colour)
  const entry = (row: Stream) => (
    <button key={row.colour} style={{ height: 48 }} aria-pressed={active === row}
      onClick={() => toggle(row)}
      className="flex items-center gap-2 min-w-0 w-full text-left px-1 text-body cursor-pointer aria-pressed:bg-fill">
      <span className="w-3 h-3 rounded-full shrink-0" style={{ background: `var(--${row.colour})` }} />
      <span className="flex-1 truncate">{row.label}</span>
      <span className="font-semibold num">{fmt(row.amount)}</span>
    </button>
  )
  return (
    <section className="mt-5 mb-4" aria-label="Household money flow">
      <div className="flex justify-between items-baseline">
        <h2 className="text-lead font-semibold">Planned income</h2>
        <span className="life-title">{fmt(flow.income)}</span>
      </div>
      <div className={`grid gap-x-3 text-label ${sources.some(row => row.amount >= 99999.5) ? 'sm:grid-cols-2' : 'grid-cols-2'}`}>{sources.map(entry)}</div>
      <InkFlow sides={sides} active={active} toggle={toggle} />
      <div className="divide-y divide-line">{uses.map(entry)}</div>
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
        <p className="text-muted mt-0">Debt payments always count. Only expenses marked discretionary start unchecked. Changes here apply until you leave Insights.</p>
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
