'use client'

import { useId, useState } from 'react'
import { Pencil } from 'lucide-react'
import { fmt } from '@/lib/models'
import { moneyFlow, Stream, yearAhead } from '@/lib/infographics'

type Flow = ReturnType<typeof moneyFlow>

// Allocate the same share of the ink to a stream at its outer end and at the
// narrow join. The two sides represent pooled income, not individual transfers.
function ribbons(streams: Stream[], incoming: boolean) {
  const total = streams.reduce((s, row) => s + row.amount, 0)
  const gap = streams.length === 1 ? 0 : incoming ? 24 : 7
  const spread = (incoming ? 166 : 182) - gap * (streams.length - 1)
  const outer = incoming ? 0 : 360
  const shoulder = incoming ? 88 : 250
  const bend = incoming ? 101 : 227
  const join = incoming ? 152 : 178
  const overlap = incoming ? 26 : -26
  let share = 0
  return streams.map((row, i) => {
    const fraction = row.amount / total
    const edge = (incoming ? 14 : 6) + share * spread + i * gap
    const pool = 70 + share * 54
    const bottom = edge + fraction * spread
    const end = pool + fraction * 54
    share += fraction
    const path = `M${outer} ${edge} C${shoulder} ${edge - 4} ${bend} ${pool} ${join} ${pool}
      q${overlap / 2} 2 ${overlap} 0 V${end} q${-overlap / 2} 2 ${-overlap} 0 C${bend} ${end} ${shoulder} ${bottom - 4} ${outer} ${bottom}Z`
    return { row, path }
  })
}

const paint = (row: Stream) => `var(--flow-${row.colour}, var(--${row.colour}))`

function InkFlow({ sides, active, toggle }: {
  sides: ReturnType<typeof ribbons>[]
  active?: Stream
  toggle: (row: Stream) => void
}) {
  const ink = 'flow-' + useId().replace(/:/g, '')
  return (
    <svg aria-hidden="true" className="block mt-2 w-full" viewBox="0 0 360 194">
      <defs>
        <filter id={ink} x="-3%" y="-6%" width="106%" height="112%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency=".68" numOctaves="3" seed="12" result="paper" />
          <feDisplacementMap in="SourceGraphic" in2="paper" scale=".85" xChannelSelector="R" yChannelSelector="G" result="print" />
          <feColorMatrix in="paper" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  .54 0 0 0 .69" result="grain" />
          <feComposite in="print" in2="grain" operator="in" />
        </filter>
        {sides[0].map(({ row }) => (
          <linearGradient key={row.colour} id={ink + row.colour} gradientUnits="userSpaceOnUse" x1="152" x2="178">
            <stop stopColor={paint(row)} />
            <stop offset="1" stopColor={paint(row)} stopOpacity="0" />
          </linearGradient>
        ))}
      </defs>
      <g filter={`url(#${ink})`}>
        {[1, 0].map(index => sides[index].map(({ row, path }) => (
          <path key={row.colour} d={path} fill={index ? paint(row) : `url(#${ink + row.colour})`}
            opacity={active && active !== row ? 0.28 : 1}
            className="cursor-pointer" onClick={() => toggle(row)} />
        )))}
      </g>
    </svg>
  )
}

export function MoneyFlow({ flow, onEdit }: { flow: Flow; onEdit?: () => void }) {
  const [selected, select] = useState<string>()
  const { sources, uses } = flow
  if (!sources.length || !uses.length) return null
  const sides = [ribbons(sources, true), ribbons(uses, false)]
  const active = sides.flat().find(({ row }) => row.colour === selected)?.row
  const toggle = (row: Stream) => select(active === row ? undefined : row.colour)
  const entry = (row: Stream) => (
    <button key={row.colour} style={{ height: 48 }} aria-pressed={active === row}
      onClick={() => toggle(row)}
      className="flex items-center gap-2 min-w-0 w-full text-left px-1 text-body cursor-pointer aria-pressed:bg-fill">
      <span className="w-5 h-5 rounded-full shrink-0" style={{ background: paint(row) }} />
      <span className="flex-1 truncate">{row.label}</span>
      <span className="font-semibold num text-lead">{fmt(row.amount)}</span>
    </button>
  )
  return (
    <section className="mt-5 mb-4" aria-label="Household money flow">
      <details open={sources.some(s => s.colour === 'neg') || undefined}>
        <summary className="flex justify-between items-center min-h-[44px] cursor-pointer">
          <span className="text-lead font-semibold">Income</span>
          <span className="life-title">{fmt(flow.income)}</span>
        </summary>
        <div className="divide-y divide-line">{sources.map(entry)}</div>
      </details>
      <InkFlow sides={sides} active={active} toggle={toggle} />
      <div className="divide-y divide-line">{uses.map(entry)}</div>
      <div aria-live="polite" className="text-label">
        {active ? <>
          <div className="flex justify-between gap-2 font-semibold pt-3"><span className="break-words min-w-0">{active.label}</span>{fmt(active.amount)}</div>
          {active.note}
          {[...active.rows].sort((a, b) => b.amount - a.amount).map((row, i) => (
            <div key={i} className="flex justify-between gap-2 mt-2">
              <span className="min-w-0 break-words">{row.label}<span className="block text-caption text-muted">{row.group}</span></span>
              <span className="num">{fmt(row.amount)}</span>
            </div>
          ))}
        </> : null}
      </div>
      {onEdit && <button className="edit-plan mt-3 min-h-[50px] flex items-center justify-center gap-2 w-full rounded-xl font-semibold text-lead" onClick={onEdit}>
        <Pencil size={17} /> Edit budget
      </button>}
      <p className="text-caption text-muted mt-3">Tap Income, a ribbon or a row to see the items behind it. Tap again to close.</p>
      <details className="text-label">
        <summary className="min-h-[44px] py-3 cursor-pointer font-semibold">How to read the flow</summary>
        <p>Income enters on the left. Wider ribbons mean larger amounts. The middle pools the income, so following a colour across won’t tell you who pays a bill.</p>
        <p>The right shows where you plan to put the money. Available is what remains after spending, debt payments and savings. A shortfall is the gap you still need to cover.</p>
        <p>One-offs follow pay periods. Costs paid from savings stay out of this income plan. Choose a person above to see their own share.</p>
      </details>
    </section>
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
      <p className="life-note">Tap a month to view its events. The number is the event count. “Month” means the exact day is unknown.</p>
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
