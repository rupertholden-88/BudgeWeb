'use client'

import { MoneyFlow } from './FinancialInfographics'
import { moneyFlow } from '@/lib/infographics'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  isEssentialBill, JointSplit, jointTransfers, transferLabels, transferMoney, itemAmountForMonth, paymentScheduleLabel, PAYMENT_MONTHS, Category, LineItem, TabFilter, Owner, EntryType, Debt, Property, fmtBudget as fmt, daysUntil, isInsuranceItem,
  debtPayoff, isMortgage, propertySummaries, nextPayday, energySwitchReminders, householdCostSplit,
  OneOff, monthKey, PayPeriod, BudgetData, paydayFor, periodFor, upcomingRenewals,
} from '@/lib/models'
import { needsAttention } from '@/lib/attention'
import { Home, Plus, ChevronRight, ChevronDown, AlertTriangle, ArrowUp, ArrowDown, X, Check, CalendarClock, Share2, MessageCircle, Copy } from 'lucide-react'
import { ConfirmDelete, NumberInput, inputClass, useModal, RenewalBar } from './ui'
import { subscriptionKind } from '@/lib/subscriptions'
import { IconChooser } from '@/lib/itemIcons'
import { budgetShare } from '@/lib/budgetShare'

type BudgetHook = ReturnType<typeof import('@/hooks/useBudget').useBudget>

// ─── small pieces ─────────────────────────────────────────────────────────────

export function OwnerDot({ owner, label }: { owner: Owner; label?: string }) {
  const cls = owner === 'NIAMH' ? 'dot-niamh' : owner === 'RUPERT' ? 'dot-rupert' : 'dot-joint'
  return <span className={`dot ${cls}`} role="img" aria-label={label ?? (owner === 'JOINT' ? 'Joint' : owner === 'NIAMH' ? 'Person 1' : 'Person 2')} />
}

/** A money figure with a smaller, quieter £ — read out as one number. */
export function Money({ value }: { value: number }) {
  const text = fmt(Math.abs(value)).replace('£', '')
  return (
    <span className="num" aria-label={`${value < 0 ? 'minus ' : ''}${fmt(Math.abs(value))}`}>
      <span aria-hidden="true">{value < 0 ? '−' : ''}<span className="cur">£</span>{text}</span>
    </span>
  )
}

function SectionHead({ title, meta }: { title: string; meta: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between mt-8 mb-1 gap-3">
      <h2 className="text-[22px] leading-7 font-semibold tracking-[-0.02em] m-0">{title}</h2>
      <span className="text-label text-muted num text-right">{meta}</span>
    </div>
  )
}

const plusYear = (d: string) => {
  const date = new Date(d)
  date.setFullYear(date.getFullYear() + 1)
  return date.toISOString().slice(0, 10)
}

// ─── hero ─────────────────────────────────────────────────────────────────────

interface Segment { label: string; value: number; color: string }

/**
 * The top card: one headline figure, a bar showing what it's made of, an
 * optional note, and an optional quieter second figure underneath.
 */
export interface TopUp { id: string; label: string; shares: string; done: boolean }

function Hero({ label, value, suffix, negative, headNote, pair, segments, legendEnd, topUps, onTopUp, note, secondary }: {
  label: string; value: number; suffix?: string; negative?: boolean
  /** One line straight under the headline figure, e.g. why it's higher than usual. */
  headNote?: React.ReactNode
  /** Joint one-offs due before payday: an extra transfer to make now. */
  topUps?: TopUp[]; onTopUp?: (id: string, done: boolean) => void
  /** Two side-by-side figures under the headline (each person's share). */
  pair?: { owner: Owner; label: string; value: number }[]
  segments: Segment[]
  /** Right-hand legend entry with no bar colour, e.g. "Total £3,349". */
  legendEnd?: { label: string; value: React.ReactNode }
  note?: { owner?: Owner; text: React.ReactNode }
  secondary?: { label: string; value: number; negative?: boolean; sub: React.ReactNode; delta?: number | null; caption?: React.ReactNode }
}) {
  const shown = segments.filter(s => s.value > 0)
  const delta = secondary?.delta
  return (
    <section className="panel hero p-5 mt-3.5" aria-label={label}>
      <div className="text-label font-medium text-muted">{label}</div>
      <div className={`figure mt-2 flex items-baseline flex-wrap gap-x-2 text-[44px] leading-none font-bold tracking-[-0.02em] ${negative ? 'text-neg' : 'text-ink'}`}>
        {pair ? transferMoney(value) : <Money value={value} />}
        {suffix && <span className="text-[17px] font-medium tracking-normal text-muted">{suffix}</span>}
      </div>
      {headNote && <div className="text-label text-muted mt-2">{headNote}</div>}
      {pair && (
        <div className="grid grid-cols-2 gap-3 mt-3">
          {pair.map(p => (
            <div key={p.owner} className="min-w-0">
              <div className="flex items-center gap-1.5 text-label text-muted break-all"><OwnerDot owner={p.owner} label={p.label} />{p.label}</div>
              <div className="figure break-words text-[clamp(18px,5vw,26px)] leading-8 font-semibold tracking-[-0.01em] mt-1">{transferMoney(p.value)}</div>
            </div>
          ))}
        </div>
      )}
      {shown.length > 0 && (
        <>
          <div className="flex h-1.5 gap-[2px] rounded-[3px] overflow-hidden mt-4" aria-hidden="true">
            {shown.map(s => <div key={s.label} className="h-full" style={{ flexGrow: s.value, background: s.color }} />)}
          </div>
          <div className={`flex gap-2 mt-2.5 num ${shown.length + (legendEnd ? 1 : 0) > 4 ? 'justify-between' : '[&>*]:flex-1'}`}>
            {[...shown.map(s => ({ key: s.label, label: s.label, color: s.color as string | undefined, value: fmt(s.value) as React.ReactNode })),
              ...(legendEnd ? [{ key: '_end', label: legendEnd.label, color: undefined, value: legendEnd.value }] : [])]
              .map((e, i, all) => {
                const last = i === all.length - 1 && all.length > 1
                return (
                  <div key={e.key} className={`min-w-0 ${last ? 'text-right' : ''}`}>
                    <div className={`flex items-center gap-1.5 text-caption text-muted truncate ${last ? 'justify-end' : ''}`}>
                      {e.color && <span className="w-2 h-2 rounded-full shrink-0" style={{ background: e.color }} aria-hidden="true" />}{e.label}
                    </div>
                    <div className="text-[15px] font-semibold text-ink mt-0.5">{e.value}</div>
                  </div>
                )
              })}
          </div>
        </>
      )}
      <p className="text-caption text-muted mt-2 mb-0">{pair ? 'Transfers shown to the penny. Categories round up to whole pounds.' : 'Amounts rounded up to whole pounds.'}</p>
      {topUps && topUps.length > 0 && <p className="text-caption text-muted mt-3 mb-0">Top-ups below are already included in this month’s total.</p>}
      {topUps && topUps.length > 0 && topUps.map(t => (
        <div key={t.id} className="flex items-center gap-3 mt-3.5 pt-3 border-t border-line">
          {t.done
            ? <Check size={16} className="text-pos shrink-0" aria-hidden="true" />
            : <span className="w-2 h-2 rounded-full shrink-0 bg-warn" aria-hidden="true" />}
          <span className={`flex-1 min-w-0 text-label ${t.done ? 'text-muted' : 'text-ink'}`}>
            {t.done ? 'Topped up' : <>Top up <b className="font-semibold num">{t.shares}</b></>} for {t.label}
          </span>
          <button
            onClick={() => onTopUp?.(t.id, !t.done)}
            className={`shrink-0 min-h-[44px] -my-2 px-3.5 rounded-xl text-label font-semibold cursor-pointer ${t.done ? 'text-muted underline underline-offset-2' : 'bg-ink text-on-ink'}`}
          >
            {t.done ? 'Undo' : 'Done'}
          </button>
        </div>
      ))}
      {note && (
        <div className="flex items-center gap-2 mt-3.5 pt-3 border-t border-line text-label text-muted">
          {note.owner && <OwnerDot owner={note.owner} />}
          <span className="min-w-0">{note.text}</span>
        </div>
      )}
      {secondary && (
        <div className="flex items-end justify-between gap-3 mt-4 pt-4 border-t border-line">
          <div className="min-w-0">
            <div className="text-label font-medium text-muted">{secondary.label}</div>
            <div className={`figure text-[28px] leading-none font-semibold tracking-[-0.01em] mt-1.5 ${secondary.negative ? 'text-neg' : 'text-ink'}`}><Money value={secondary.value} /></div>
            <div className="text-caption text-muted mt-1.5">{secondary.sub}</div>
            {secondary.caption && <div className="text-caption text-muted">{secondary.caption}</div>}
          </div>
          {delta != null && Math.abs(delta) >= 1 && (
            <div className="text-caption text-muted text-right shrink-0">
              <span className={`inline-flex items-center gap-0.5 font-semibold num ${delta > 0 ? 'text-pos' : 'text-warn'}`}>
                {delta > 0 ? <ArrowUp size={12} aria-hidden="true" /> : <ArrowDown size={12} aria-hidden="true" />}{fmt(Math.abs(delta))}
              </span>
              <br />{delta > 0 ? 'more' : 'less'} than last month
            </div>
          )}
        </div>
      )}
    </section>
  )
}

// ─── lapsed renewal banner ────────────────────────────────────────────────────

function LapsedBanner({ title, meta, onOpen, onRenewed, onUpdateDate }: {
  title: string; meta: string; onOpen: () => void; onRenewed: () => void; onUpdateDate: () => void
}) {
  const divider = 'border-[color-mix(in_srgb,var(--neg)_18%,transparent)]'
  return (
    <section className="mt-4 rounded-[18px] bg-neg-tint overflow-hidden" aria-label={title}>
      <button onClick={onOpen} className="w-full flex items-center gap-3 px-4 py-3 min-h-[60px] text-left cursor-pointer">
        <AlertTriangle size={20} className="text-neg shrink-0" aria-hidden="true" />
        <span className="flex-1 min-w-0">
          <span className="block text-[16px] font-semibold text-ink">{title}</span>
          <span className="block text-label text-ink-2 truncate">{meta}</span>
        </span>
        <ChevronRight size={18} className="text-ink-2 shrink-0" aria-hidden="true" />
      </button>
      <div className={`grid grid-cols-2 border-t ${divider}`}>
        <button onClick={onRenewed} className="min-h-[48px] text-[15px] font-semibold text-ink cursor-pointer">Renewed</button>
        <button onClick={onUpdateDate} className={`min-h-[48px] text-[15px] font-semibold text-ink cursor-pointer border-l ${divider}`}>Update date</button>
      </div>
    </section>
  )
}

// ─── item sheet ───────────────────────────────────────────────────────────────

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useModal(ref, closeSheet)
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const settling = useRef<Animation | null>(null)
  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0 || settling.current || !window.matchMedia('(max-width: 639px)').matches) return
    if ((e.target as Element).closest('button')) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
  }
  const moveDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = drag.current
    if (!start || start.id !== e.pointerId || !ref.current) return
    const dy = e.clientY - start.y
    ref.current.style.translate = '0 ' + (dy > Math.abs(e.clientX - start.x) ? dy : 0) + 'px'
  }
  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = drag.current
    const sheet = ref.current
    if (!start || start.id !== e.pointerId || !sheet) return
    drag.current = null
    const dy = e.clientY - start.y
    settle(e.type === 'pointerup' && dy > Math.abs(e.clientX - start.x) ? dy : 0)
  }
  function settle(distance: number) {
    const sheet = ref.current
    if (!sheet || settling.current) return
    const dismiss = distance >= Math.min(90, Math.max(48, sheet.clientHeight * 0.2))
    const from = sheet.style.translate
    sheet.style.translate = ''
    if (!from || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (dismiss) closeSheet()
      return
    }
    const animation = sheet.animate([{ translate: from }, { translate: dismiss ? '0 100%' : '0 0' }],
      { duration: 160, easing: 'ease-out', fill: 'forwards' })
    settling.current = animation
    animation.onfinish = () => {
      settling.current = null
      animation.cancel()
      if (dismiss && sheet.isConnected) closeSheet()
    }
  }
  function closeSheet() {
    const field = document.activeElement
    if (field instanceof HTMLElement && ref.current?.contains(field)) field.blur()
    onClose()
  }
  // Only claim a downward pull that starts at the top. Leave edge navigation,
  // form controls, pinch zoom and gestures that began as scrolling to the OS.
  const pull = useRef<{ x: number; y: number; active: boolean } | null>(null)
  useEffect(() => {
    const sheet = ref.current!
    const finish = (distance: number) => {
      const active = pull.current?.active
      pull.current = null
      if (active) settle(distance)
    }
    const start = (event: TouchEvent) => {
      if (event.touches.length !== 1) return finish(0)
      const target = event.target as Element
      const { clientX: x, clientY: y } = event.touches[0]
      if (drag.current || settling.current || sheet.scrollTop > 0 || window.innerWidth >= 640 ||
          x < 24 || x > window.innerWidth - 24 || (window.visualViewport?.scale ?? 1) !== 1 ||
          target.closest('[data-sheet-header],button,a,input,select,textarea,label,[contenteditable],[role="button"]')) return
      for (let el = target; el && el !== sheet; el = el.parentElement!) {
        if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) return
      }
      pull.current = { x, y, active: false }
    }
    const move = (event: TouchEvent) => {
      const origin = pull.current
      if (!origin) return
      if (!event.cancelable || event.touches.length !== 1) return finish(0)
      const { clientX, clientY } = event.touches[0]
      const dy = clientY - origin.y
      if (!origin.active && (sheet.scrollTop > 0 || dy <= Math.abs(clientX - origin.x))) return finish(0)
      event.preventDefault()
      origin.active = true
      sheet.style.translate = '0 ' + Math.max(0, dy) + 'px'
    }
    const end = (event: TouchEvent) => {
      if (pull.current) finish(event.type === 'touchend' ? event.changedTouches[0].clientY - pull.current.y : 0)
    }
    sheet.addEventListener('touchstart', start, { passive: true })
    sheet.addEventListener('touchmove', move, { passive: false })
    sheet.addEventListener('touchend', end)
    sheet.addEventListener('touchcancel', end)
    return () => {
      sheet.removeEventListener('touchstart', start)
      sheet.removeEventListener('touchmove', move)
      sheet.removeEventListener('touchend', end)
      sheet.removeEventListener('touchcancel', end)
    }
  })
  // Safari shrinks the visual viewport when the keyboard opens, even if dvh stays fixed.
  useEffect(() => {
    const viewport = window.visualViewport
    const sheet = ref.current
    const overlay = sheet?.parentElement
    if (!viewport || !sheet || !overlay) return
    const fit = () => {
      if (viewport.scale !== 1) return
      overlay.style.top = viewport.offsetTop + 'px'
      overlay.style.height = viewport.height + 'px'
      const input = document.activeElement
      if (input instanceof HTMLInputElement && sheet.contains(input)) {
        const rect = input.getBoundingClientRect()
        const bounds = sheet.getBoundingClientRect()
        if (rect.bottom > bounds.bottom || rect.top < bounds.top) {
          input.scrollIntoView({ block: 'center' })
        }
      }
    }
    fit()
    viewport.addEventListener('resize', fit)
    viewport.addEventListener('scroll', fit)
    return () => {
      viewport.removeEventListener('resize', fit)
      viewport.removeEventListener('scroll', fit)
    }
  }, [])
  // Portalled to <body> so it sits above the tab bar, outside the screen's stacking context.
  return createPortal(
    <div className="sheet-overlay fixed inset-0 z-[900] flex items-end sm:items-center justify-center sm:p-6" style={{ background: 'var(--scrim)' }} onClick={closeSheet}
      onTouchStart={e => e.stopPropagation()} onTouchEnd={e => e.stopPropagation()}>
      {/* A bottom sheet on phones; a centred dialog on tablets and desktop. */}
      <div
        ref={ref} tabIndex={-1}
        role="dialog" aria-modal="true" aria-label={title}
        className="sheet-enter overscroll-contain scroll-pt-16 outline-none w-full max-w-[480px] sm:max-w-[520px] max-h-[88dvh] sm:max-h-[85dvh] overflow-y-auto bg-bg rounded-t-[22px] sm:rounded-[22px] px-5 sm:px-6 pt-2 sm:pt-3 pb-[calc(24px+env(safe-area-inset-bottom))] sm:pb-6 sm:shadow-[0_24px_60px_-20px_rgba(0,0,0,.45)]"
        onClick={e => e.stopPropagation()}
      >
        <div data-sheet-header className="sticky -top-2 z-10 bg-bg -mx-5 -mt-2 px-5 pt-2 touch-none select-none cursor-grab active:cursor-grabbing sm:static sm:mx-0 sm:mt-0 sm:p-0 sm:touch-auto sm:cursor-auto"
          onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag}
          onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
          <div className="w-10 h-1 rounded-full bg-line-2 mx-auto mb-1 sm:hidden" aria-hidden="true" />
          <div className="flex items-center justify-between min-h-[44px]">
            <span className="text-label text-muted truncate">{title}</span>
            <button onClick={closeSheet} aria-label="Close" className="shrink-0 w-[44px] h-[44px] -mr-3 grid place-items-center text-muted cursor-pointer"><X size={20} /></button>
          </div>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

export function SheetRow({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="py-2.5 border-t border-line">
      <div className="flex items-center justify-between gap-3 min-h-[44px]">
        <span className="text-[15px] text-ink">{label}</span>
        <div className="w-[180px] shrink-0 flex justify-end">{children}</div>
      </div>
      {hint && <p className="text-caption text-muted mt-1 mb-0 leading-snug">{hint}</p>}
    </div>
  )
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={`hit-44 w-[51px] h-[31px] rounded-full relative cursor-pointer ${checked ? 'bg-ink' : 'bg-fill-2'}`}
    >
      <span className="absolute top-[2px] w-[27px] h-[27px] rounded-full bg-panel shadow" style={{ left: checked ? 22 : 2 }} />
    </button>
  )
}

function SplitSheet({ budget, onClose }: { budget: BudgetHook; onClose: () => void }) {
  const { data, totals } = budget
  const [mode, setMode] = useState<JointSplit['mode']>(data.jointSplit?.mode ?? 'equal')
  const [input, setInput] = useState(String(data.jointSplit?.mode === 'custom' ? data.jointSplit.firstPercent : 50))
  const first = data.nameNiamh || 'Person 1'
  const second = data.nameRupert || 'Person 2'
  const valid = mode !== 'custom' || (/^\d{1,3}$/.test(input) && Number(input) <= 100)
  const rule: JointSplit = mode === 'custom' ? { mode, firstPercent: Number(input) } : { mode }
  const amount = totals.expJoint + totals.savJoint + totals.debtJoint
  const preview = jointTransfers(amount, totals.incN, totals.incR, rule)
  return <Sheet title="Joint contributions" onClose={onClose}>
    <p className="text-label text-muted">Split joint bills, debt payments, savings and one-offs funded from income. Costs paid directly stay with the person paying.</p>
    <div role="group" aria-label="Split method" className="seg grid-cols-3 my-4">
      {(['equal', 'income', 'custom'] as const).map((option, i) =>
        <button key={option} aria-pressed={mode === option} onClick={() => setMode(option)} style={{ minHeight: 44 }}>
          {['Equal', 'By income', 'Custom'][i]}
        </button>)}
    </div>
    {mode === 'equal' && <p className="text-label">Each person covers half. If there’s an odd penny, {first} covers it.</p>}
    {mode === 'custom' && <label className="block text-label break-words">
      {first}’s percentage
      <input inputMode="numeric" className={inputClass + ' block w-full mt-2'} value={input} onChange={e => setInput(e.target.value)} aria-invalid={!valid} />
      <span className="block mt-2">{valid ? second + ' covers the remaining ' + (100 - Number(input)) + '%.' : 'Enter a whole percentage from 0 to 100.'}</span>
    </label>}
    {mode === 'income' && <p className="text-label">
      Your share of joint costs follows your share of combined take-home pay each month. {first} earns {transferMoney(totals.incN)} and {second} earns {transferMoney(totals.incR)}.
      {preview.fallback ? ' With no positive income, costs are split equally until pay is entered.' : ' Only positive income counts.'}
    </p>}
    {valid && <section aria-live="polite" className="rounded-2xl bg-fill p-4 my-4">
      <div className="text-label">This month’s joint total</div>
      <div className="life-title text-[30px]">{transferMoney(amount)}</div>
      <div className="flex rounded-full overflow-hidden h-2 my-3" aria-hidden="true">
        <div className="bg-niamh" style={{ width: preview.firstPct + '%' }} /><div className="bg-rupert flex-1" />
      </div>
      {[first, second].map((name,i) => <div key={i} className="flex items-baseline justify-between gap-2 flex-wrap py-1 text-body">
        <span className="break-all">{name} · {i ? preview.secondPct : preview.firstPct}%</span>
        <strong className="num">{transferMoney(i ? preview.second : preview.first)}</strong>
      </div>)}
      <p className="text-caption text-muted">Transfers are calculated to the penny. Percentages are shown to two decimal places at most.</p>
    </section>}
    <p className="life-note">Save split updates the plan for this month and future months. It won’t transfer money or change earlier months.</p>
    <button disabled={!valid} className="mt-4 w-full rounded-xl min-h-[48px] bg-ink text-on-ink font-semibold disabled:opacity-50" onClick={() => { budget.setJointSplit(rule); onClose() }}>Save split</button>
  </Sheet>
}

function MonthShareSheet({ data, onClose }: { data: BudgetData; onClose: () => void }) {
  const [includePersonal, setIncludePersonal] = useState(false)
  const [copyStatus, setCopyStatus] = useState('')
  const preview = useRef<HTMLTextAreaElement>(null)
  const message = budgetShare(data, includePersonal)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.text)
      setCopyStatus('Message copied. Paste it into WhatsApp or another app.')
    } catch {
      preview.current?.focus()
      preview.current?.select()
      setCopyStatus('Select and copy the message above, then paste it into WhatsApp.')
    }
  }
  return <Sheet title="Share this month" onClose={onClose}>
    <h2 className="text-[24px] leading-7 font-semibold mt-2 mb-2">Review the month together</h2>
    <p className="text-label text-muted mt-0 mb-3">Share a breakdown from across your Budget, including joint costs and household bills paid directly. Your current screen filters don’t limit the message.</p>
    <div className="flex items-center justify-between gap-3 py-3 border-y border-line mb-3">
      <div>
        <div className="text-[15px] font-semibold">Include personal costs</div>
        <div className="text-caption text-muted">Adds both people’s own bills, debts, savings and one-offs.</div>
      </div>
      <div className="shrink-0"><Toggle checked={includePersonal} label="Include personal costs" onChange={value => { setIncludePersonal(value); setCopyStatus('') }} /></div>
    </div>
    <label htmlFor="month-share-preview" className="block text-label font-medium mb-2">Message preview</label>
    <textarea id="month-share-preview" ref={preview} value={message.text} readOnly spellCheck={false}
      className="w-full h-[30dvh] min-h-[160px] resize-none rounded-xl border border-line bg-panel p-3 text-[14px] leading-relaxed text-ink focus:outline-none focus:ring-2 focus:ring-ink"
      aria-describedby="month-share-help" />
    <p id="month-share-help" className="text-caption text-muted mt-2 mb-3">No income, account balances or sign-in links. You choose the chat and send the message in WhatsApp.</p>
    <a href={`https://wa.me/?text=${encodeURIComponent(message.text)}`} target="_blank" rel="noopener noreferrer"
      className="flex items-center justify-center gap-2 w-full min-h-[48px] rounded-xl bg-ink text-on-ink text-[15px] font-semibold no-underline">
      <MessageCircle size={18} aria-hidden="true" /> Share to WhatsApp
    </a>
    <button onClick={copy} className="flex items-center justify-center gap-2 w-full min-h-[48px] rounded-xl text-ink text-[15px] font-semibold cursor-pointer mt-1">
      <Copy size={17} aria-hidden="true" /> Copy message
    </button>
    <p role="status" className="text-caption text-muted m-0">{copyStatus}</p>
  </Sheet>
}

function AutoFocus({ selector }: { selector: string }) {
  useEffect(() => {
    const t = setTimeout(() => {
      const el = document.querySelector<HTMLInputElement>(selector)
      el?.focus()
      if (el && el.type !== 'date') el.select?.()
    }, 200)
    return () => clearTimeout(t)
  }, [selector])
  return null
}

export type MoveTo = { key: string } | { newGroup: string; owner: Owner }

/**
 * Pick a group to move a bill to, listed under whoever pays each group.
 * A group's owner pays its bills, so a move that changes the payer says so
 * before it happens.
 */
export function MoveSheet({ type, title, current, budget, ownerName, onMove, onClose }: {
  type: EntryType; title: string
  /** Where each bill being moved sits now. */
  current: { catKey: string; owner: Owner }[]
  budget: BudgetHook; ownerName: (o: Owner) => string
  onMove: (to: MoveTo, owner: Owner) => void; onClose: () => void
}) {
  const groups = budget.data.categories.filter(c => c.type === type)
  // A group every bill is already in can't be chosen.
  const allIn = (key: string) => current.every(c => c.catKey === key)
  const [pick, setPick] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [owner, setOwner] = useState<Owner | null>(null)
  const target = pick === '__new' ? owner : groups.find(g => g.key === pick)?.owner ?? null
  const ready = pick === '__new' ? !!name.trim() && !!owner : !!pick && !allIn(pick)
  const who = (o: Owner, start = false) => o === 'JOINT' ? `${start ? 'The' : 'the'} joint account` : ownerName(o)
  const changing = target ? current.filter(c => c.owner !== target) : []
  const owners = Array.from(new Set(changing.map(c => c.owner)))
  const payerChange = !target || changing.length === 0 ? null
    : current.length === 1 ? `${who(target, true)} will pay this instead of ${who(current[0].owner)}.`
    : `${who(target, true)} will pay ${changing.length === current.length ? `all ${current.length}` : `${changing.length} of these`}${owners.length === 1 ? `, instead of ${who(owners[0])}` : ''}.`
  const row = (on: boolean) => `w-full flex items-center gap-3 text-left px-3 min-h-[52px] rounded-xl cursor-pointer ${on ? 'bg-fill' : ''}`
  return (
    <Sheet title={title} onClose={onClose}>
      {(['JOINT', 'NIAMH', 'RUPERT'] as Owner[]).map(o => {
        const mine = groups.filter(g => g.owner === o)
        if (mine.length === 0) return null
        return (
          <div key={o} className="mb-2">
            <div className="flex items-center gap-2 text-caption text-muted uppercase tracking-label px-3 pt-2 pb-1">
              <OwnerDot owner={o} label={ownerName(o)} /> {o === 'JOINT' ? `${ownerName(o)} · paid from the joint account` : `${ownerName(o)} pays`}
            </div>
            {mine.map(g => (
              <button key={g.key} onClick={() => setPick(g.key)} disabled={allIn(g.key)} aria-pressed={pick === g.key} className={`${row(pick === g.key)} disabled:cursor-default`}>
                <span className="flex-1 min-w-0">
                  <span className="block text-[16px] text-ink truncate">{g.label}</span>
                  <span className="block text-label text-muted">{g.items.length} {g.items.length === 1 ? 'item' : 'items'}</span>
                </span>
                {allIn(g.key) ? <span className="pill shrink-0">Now</span> : pick === g.key ? <Check size={18} className="shrink-0" aria-hidden="true" /> : null}
              </button>
            ))}
          </div>
        )
      })}
      <button onClick={() => setPick('__new')} aria-pressed={pick === '__new'} className={row(pick === '__new')}>
        <Plus size={18} aria-hidden="true" /><span className="text-[16px] font-medium text-ink">New group…</span>
      </button>
      {pick === '__new' && (
        <div className="flex flex-col gap-2 px-3 mt-2">
          <input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Subscriptions" aria-label="New group's name" className={`${inputClass} w-full`} />
          <span className="text-label text-ink-2 mt-1">Who pays it?</span>
          <div className="seg" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }} role="group" aria-label="Who pays the new group">
            {(['NIAMH', 'RUPERT', 'JOINT'] as Owner[]).map(o => (
              <button key={o} aria-pressed={owner === o} onClick={() => setOwner(o)}><OwnerDot owner={o} label={ownerName(o)} /><span className="lbl">{ownerName(o)}</span></button>
            ))}
          </div>
        </div>
      )}
      <div className="sticky bottom-0 bg-bg pt-3 mt-3 border-t border-line">
        {payerChange && (
          <p role="status" className="flex items-start gap-2 text-[15px] text-warn bg-warn-tint rounded-xl px-3 py-2.5 mt-0 mb-2.5">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {payerChange}
          </p>
        )}
        <button
          disabled={!ready}
          onClick={() => onMove(pick === '__new' ? { newGroup: name, owner: owner! } : { key: pick! }, target!)}
          className="w-full bg-ink text-on-ink rounded-xl min-h-[52px] text-[16px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default"
        >Move here</button>
      </div>
    </Sheet>
  )
}

export function ItemSheet({ cat, item, properties, budget, ownerName, focus, onClose, onOpenInsurance, onMoved, onToast }: {
  cat: Category; item: LineItem; properties: Property[]; budget: BudgetHook
  ownerName: (o: Owner) => string; focus: 'amount' | 'date'; onClose: () => void; onOpenInsurance?: (itemId: string) => void
  onMoved: (catKey: string) => void; onToast?: (msg: string, action?: { label: string; run: () => void }) => void
}) {
  const { updateItemAmount, renameItem, removeItem, updateItemRenewal, toggleItemAutoRenew, toggleItemShared, updateItemInsurance, updateItemProperty, updateItemRecurring, updateItemIcon } = budget
  const [label, setLabel] = useState(item.label)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [moving, setMoving] = useState(false)
  // A group the last move left empty, offered for deletion.
  const [emptied, setEmptied] = useState<Category | null>(null)
  const kind = subscriptionKind(item.label, cat.label, item.recurring)

  const move = (to: MoveTo, toOwner: Owner) => {
    const from = cat
    const key = budget.moveItem(from.key, item.id, to)
    if (!key) return
    setMoving(false)
    onMoved(key)
    const toLabel = 'key' in to ? budget.data.categories.find(c => c.key === to.key)?.label : to.newGroup.trim()
    setEmptied(from.items.length === 1 ? from : null)
    const shared = item.sharedContribution
    onToast?.(
      `Moved to ${toLabel} · ${ownerName(toOwner)}${toOwner !== from.owner ? ` — ${toOwner === 'JOINT' ? 'the joint account pays' : `${ownerName(toOwner)} pays`} this now` : ''}`,
      { label: 'Undo', run: () => {
        // The old group may have been deleted since: it's recreated if so.
        const k = budget.moveItem(key, item.id, { key: from.key, recreate: { label: from.label, owner: from.owner } }, { sharedContribution: shared })
        if (k) onMoved(k)
        setEmptied(null)
      } },
    )
  }
  const isExpense = cat.type === 'EXPENSE'
  const isInsurance = isExpense && (isInsuranceItem(item.label) || !!budget.data.policyDetails?.[item.id])
  const canMarkShared = isExpense && cat.owner !== 'JOINT'
  const days = item.renewalDate ? daysUntil(item.renewalDate) : null

  return (
    <Sheet title={`${cat.label} · ${ownerName(cat.owner)}`} onClose={onClose}>
      {confirmDelete && (
        <ConfirmDelete
          label={item.label}
          detail={`Removes it from this budget${item.renewalDate ? ' along with its renewal reminder' : ''}. This can't be undone.`}
          onConfirm={() => { removeItem(cat.key, item.id); setConfirmDelete(false); onClose() }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
      <input
        value={label}
        onChange={e => setLabel(e.target.value)}
        onBlur={() => { if (label.trim() && label !== item.label) renameItem(cat.key, item.id, label) }}
        aria-label="Name"
        className="title-input w-full bg-transparent outline-none border-0 p-0 min-h-[44px] text-ink"
      />
      <label className="amount-field mt-2 mb-3">
        <span className="cur-big" aria-hidden="true">£</span>
        <NumberInput
          value={item.amount || undefined}
          onChange={v => updateItemAmount(cat.key, item.id, v ?? 0)}
          ariaLabel={`Amount per ${item.paymentMonths ? "payment" : "month"} for ${item.label}`}
          className="amount-input num"
        />
        <span className="suffix">{item.paymentMonths ? "per payment" : "a month"}</span>
      </label>
      {focus === 'amount' && <AutoFocus selector='input[aria-label^="Amount per "]' />}

      {isExpense && (
        <fieldset className="py-3 border-t border-line min-w-0">
          <legend className="sr-only">Safety net</legend>
          <p className="text-[15px] font-medium mb-2 mt-0">Would you keep paying this if income stopped?</p>
          <div className="seg grid-cols-2" role="group" aria-label="Safety net priority">
            {[true, false].map(essential => (
              <button key={String(essential)} type="button" aria-pressed={isEssentialBill(item) === essential}
                style={{ minHeight: 44 }} onClick={() => budget.setRunwayEssential(cat.key, item.id, essential)}>
                {essential ? 'Essential' : 'Optional'}
              </button>
            ))}
          </div>
          <p className="life-note mt-2 mb-0" role="status">
            {isEssentialBill(item) ? 'Included in essential costs in Insights.' : 'Excluded from essential costs in Insights.'} Either way, this bill stays in your budget.
          </p>
        </fieldset>
      )}

      {isExpense && (
        <div className="py-3 border-t border-line">
          <label className="block text-[15px] text-ink mb-2" htmlFor="payment-frequency">Charged</label>
          <select id="payment-frequency" className={`${inputClass} w-full`} value={item.paymentMonths ? 'selected' : 'monthly'}
            onChange={e => budget.updateItemPaymentSchedule(cat.key, item.id, { paymentMonths: e.target.value === 'monthly' ? undefined : [new Date().getMonth() + 1] })}>
            <option value="monthly">Every month</option>
            <option value="selected">Only in selected months</option>
          </select>
          {item.paymentMonths && <>
            <div className="grid grid-cols-3 gap-2 mt-3" role="group" aria-label="Months charged">
              {PAYMENT_MONTHS.map((month, index) => {
                const selected = item.paymentMonths!.includes(index + 1)
                return <button key={month} aria-pressed={selected}
                  disabled={selected && item.paymentMonths!.length === 1}
                  className={`min-h-[44px] rounded-xl text-label cursor-pointer ${selected ? 'bg-ink text-on-ink' : 'bg-fill text-ink'}`}
                  onClick={() => budget.updateItemPaymentSchedule(cat.key, item.id, { paymentMonths: selected ? item.paymentMonths!.filter(m => m !== index + 1) : [...item.paymentMonths!, index + 1].sort((a, b) => a - b) })}>{month}</button>
              })}
            </div>
            <p className="text-caption text-muted mt-2 mb-0">Enter the full amount of each bill. It counts only in the selected calendar months, not spread across the year. This month: {fmt(itemAmountForMonth(item))}.</p>
          </>}
          <SheetRow label="Payment day (optional)">
            <select aria-label="Payment day" value={item.paymentDay ?? ''} className={`${inputClass} w-full`}
              onChange={e => budget.updateItemPaymentSchedule(cat.key, item.id, { paymentDay: e.target.value ? Number(e.target.value) : undefined })}>
              <option value="">Not set</option>
              {Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
            </select>
          </SheetRow>
        </div>
      )}

      {moving && <MoveSheet type={cat.type} title={`Move ${item.label}`} current={[{ catKey: cat.key, owner: cat.owner }]} budget={budget} ownerName={ownerName} onMove={move} onClose={() => setMoving(false)} />}

      <div className="py-2.5 border-t border-line">
        <div className="flex items-center justify-between gap-3 min-h-[44px]">
          <span className="min-w-0">
            <span className="block text-[15px] text-ink">Group <span className="text-muted">(who pays)</span></span>
            <span className="flex items-center gap-1.5 text-label text-muted mt-0.5"><OwnerDot owner={cat.owner} label={ownerName(cat.owner)} /><span className="truncate">{cat.label} · {ownerName(cat.owner)}</span></span>
          </span>
          <button onClick={() => setMoving(true)} className="shrink-0 px-4 min-h-[44px] rounded-xl bg-fill text-[15px] font-semibold text-ink cursor-pointer">Move to…</button>
        </div>
        {emptied && budget.data.categories.some(c => c.key === emptied.key && c.items.length === 0) && (
          <div className="flex items-center gap-3 mt-2 px-3 py-2 rounded-xl bg-fill">
            <span className="flex-1 min-w-0 text-label text-ink-2">{emptied.label} · {ownerName(emptied.owner)} is now empty.</span>
            <button onClick={() => { budget.deleteCategory(emptied.key); setEmptied(null) }} className="shrink-0 min-h-[40px] text-[14px] font-semibold text-ink underline underline-offset-2 cursor-pointer">Delete group</button>
          </div>
        )}
      </div>

      {isExpense && !isInsurance && (
        <div className="py-2.5 border-t border-line">
          <div className="text-[15px] text-ink mb-2">Type</div>
          <div className="seg" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }} role="group" aria-label="Type">
            {([['bill', 'Bill'], ['subscription', 'Subscription'], ['contract', 'Contract']] as const).map(([v, l]) => (
              <button key={v} aria-pressed={(kind ?? 'bill') === v} onClick={() => updateItemRecurring(cat.key, item.id, v === 'bill' ? 'none' : v)}><span className="lbl">{l}</span></button>
            ))}
          </div>
          <p className="text-caption text-muted mt-1.5 mb-0">
            {!item.recurring && kind ? 'Budge guessed this from the name. ' : ''}Subscriptions and contracts are listed on Renewals.
          </p>
        </div>
      )}

      <div className="py-2.5 border-t border-line">
        <IconChooser label={item.label} value={item.icon} onChange={k => updateItemIcon(cat.key, item.id, k)} />
      </div>

      {canMarkShared && (
        <SheetRow label="For the household" hint="Counts towards your share of household costs — e.g. a mortgage only you pay.">
          <Toggle checked={!!item.sharedContribution} onChange={() => toggleItemShared(cat.key, item.id)} label="For the household" />
        </SheetRow>
      )}

      {isExpense && properties.length > 0 && (
        <SheetRow label="Home">
          <select value={item.propertyId ?? ''} onChange={e => updateItemProperty(cat.key, item.id, e.target.value)} className={`${inputClass} w-full`} aria-label="Home">
            <option value="">Not tied to a home</option>
            {properties.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </SheetRow>
      )}

      {isExpense && (
        <SheetRow
          label={isInsurance ? 'Renews / cover ends' : 'Renews / contract ends'}
          hint={days != null && days < 0 ? <span className="text-neg font-medium">This date has passed — set next year’s date once renewed.</span> : undefined}
        >
          <input
            type="date"
            value={item.renewalDate ?? ''}
            onChange={e => updateItemRenewal(cat.key, item.id, e.target.value)}
            aria-label="Renewal date"
            className={`${inputClass} w-full ${days != null && days < 0 ? 'text-neg' : ''}`}
          />
          {focus === 'date' && <AutoFocus selector='input[aria-label="Renewal date"]' />}
        </SheetRow>
      )}

      {isExpense && item.renewalDate && (
        <SheetRow
          label="Auto-renews"
          hint={item.autoRenews ? 'The date is when the price may jump, not when it ends.' : isInsurance ? 'Off: cover lapses on this date unless you renew it.' : 'Off: it ends on this date unless you renew it.'}
        >
          <Toggle checked={!!item.autoRenews} onChange={() => toggleItemAutoRenew(cat.key, item.id)} label="Auto-renews" />
        </SheetRow>
      )}

      {isInsurance && onOpenInsurance && (
        <button onClick={() => { onClose(); onOpenInsurance(item.id) }} className="w-full flex items-center justify-between gap-3 min-h-[52px] py-2.5 border-t border-line text-left cursor-pointer">
          <span>
            <span className="block text-[15px] text-ink">{budget.data.policyDetails?.[item.id] ? 'Linked to a policy' : 'Policy details'}</span>
            <span className="block text-caption text-muted">Cover, excess and documents on Insurance</span>
          </span>
          <span className="flex items-center gap-1 text-[15px] font-semibold text-ink">Open <ChevronRight size={16} aria-hidden="true" /></span>
        </button>
      )}
      {isInsurance && (
        <SheetRow label="Provider">
          <input value={item.insuranceProvider ?? ''} placeholder="e.g. Aviva" onChange={e => updateItemInsurance(cat.key, item.id, { provider: e.target.value })} className={`${inputClass} w-full`} aria-label="Provider" />
        </SheetRow>
      )}
      {isInsurance && (
        <SheetRow label="Cover (£)">
          <NumberInput value={item.insuranceCoverAmount} onChange={v => updateItemInsurance(cat.key, item.id, { coverAmount: v })} ariaLabel="Cover amount in pounds" className={`${inputClass} w-full text-right`} />
        </SheetRow>
      )}

      <div className="pt-2 border-t border-line">
        <button onClick={() => setConfirmDelete(true)} className="min-h-[44px] text-[15px] font-medium text-ink-2 underline underline-offset-2 cursor-pointer">Delete item</button>
      </div>
    </Sheet>
  )
}

// ─── groups ───────────────────────────────────────────────────────────────────

const chevron = (open: boolean) => open
  ? <ChevronDown size={18} className="text-faint shrink-0" aria-hidden="true" />
  : <ChevronRight size={18} className="text-faint shrink-0" aria-hidden="true" />

function ItemRow({ item, onOpen }: { item: LineItem; onOpen: () => void }) {
  const days = item.renewalDate ? daysUntil(item.renewalDate) : null
  const flag = days == null ? null
    : days < 0 ? { text: 'Lapsed', cls: 'text-neg' }
    : days <= 30 && !item.autoRenews ? { text: `Renews in ${days} ${days === 1 ? 'day' : 'days'}`, cls: 'text-warn' }
    : null
  return (
    <button onClick={onOpen} className="w-full flex items-center gap-3 pl-5 min-h-[52px] py-2 text-left border-t border-line cursor-pointer">
      <span className="flex-1 min-w-0">
        <span className="block text-[15px] text-ink truncate">{item.label}</span>
        {item.paymentMonths && <span className="block text-caption text-muted">{fmt(item.amount)} per payment · {paymentScheduleLabel(item)}{itemAmountForMonth(item) === 0 ? ' · Not charged this month' : ''}</span>}
        {(flag || item.sharedContribution) && (
          <span className="block text-caption text-muted truncate">
            {flag && <span className={`font-medium ${flag.cls}`}>{flag.text}</span>}
            {flag && item.sharedContribution && ' · '}
            {item.sharedContribution && 'For the household'}
          </span>
        )}
      </span>
      <span className={`text-[15px] ${itemAmountForMonth(item) > 0 ? 'text-ink' : 'text-faint'}`}>{itemAmountForMonth(item) > 0 ? <Money value={itemAmountForMonth(item)} /> : '—'}</span>
      <ChevronRight size={16} className="text-faint shrink-0" aria-hidden="true" />
    </button>
  )
}

function GroupMeta({ items, extraFlag }: { items: LineItem[]; extraFlag?: string | null }) {
  const lapsed = items.filter(i => i.renewalDate && daysUntil(i.renewalDate) < 0).length
  const soon = items.filter(i => { if (!i.renewalDate) return false; const d = daysUntil(i.renewalDate); return d >= 0 && d <= 30 && !i.autoRenews }).length
  const names = items.filter(i => i.amount > 0).slice(0, 3).map(i => i.label).join(', ')
  return (
    <span className="block text-label text-muted truncate">
      {lapsed > 0 && <span className="text-neg font-medium">{lapsed} lapsed · </span>}
      {lapsed === 0 && soon > 0 && <span className="text-warn font-medium">{soon} renewing soon · </span>}
      {extraFlag && <span className="text-warn font-medium">{extraFlag} · </span>}
      {items.length} {items.length === 1 ? 'item' : 'items'}{names ? ` · ${names}` : ''}
    </span>
  )
}

function CategoryGroup({ cat, items, ownerName, budget, onOpenItem, extraFlag, allowEdit }: {
  cat: Category; items: LineItem[]; ownerName: (o: Owner) => string; budget: BudgetHook
  onOpenItem: (cat: Category, item: LineItem) => void; extraFlag?: string | null; allowEdit: boolean
}) {
  const { addItem, renameCategory, deleteCategory } = budget
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [newLabel, setNewLabel] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [nameDraft, setNameDraft] = useState(cat.label)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const total = items.reduce((a, i) => a + itemAmountForMonth(i), 0)
  const submit = () => { if (newLabel.trim()) { addItem(cat.key, newLabel.trim()); setNewLabel(''); setAdding(false) } }

  return (
    <div className="border-t border-line">
      {confirmDelete && (
        <ConfirmDelete
          label={cat.label}
          detail={cat.items.length > 0 ? `This also deletes its ${cat.items.length} ${cat.items.length === 1 ? 'item' : 'items'}. It can't be undone.` : undefined}
          onConfirm={() => { deleteCategory(cat.key); setConfirmDelete(false) }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center gap-3 min-h-[64px] py-2.5 text-left cursor-pointer">
        <OwnerDot owner={cat.owner} label={ownerName(cat.owner)} />
        <span className="flex-1 min-w-0">
          <span className="block text-[17px] font-medium text-ink truncate">
            {cat.label}{cat.owner !== 'JOINT' && <span className="text-muted font-normal"> · {ownerName(cat.owner)}</span>}
          </span>
          <GroupMeta items={items} extraFlag={extraFlag} />
        </span>
        <span className={`text-[17px] font-semibold ${total > 0 ? 'text-ink' : 'text-faint'}`}>{total > 0 ? <Money value={total} /> : '—'}</span>
        {chevron(open)}
      </button>
      {open && (
        <div className="pb-2">
          {items.map(item => <ItemRow key={item.id} item={item} onOpen={() => onOpenItem(cat, item)} />)}
          {allowEdit && (
            adding ? (
              <div className="flex gap-2 pl-5 pt-2 border-t border-line">
                <input
                  value={newLabel} onChange={e => setNewLabel(e.target.value)} autoFocus placeholder="Item name"
                  onKeyDown={e => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') setAdding(false) }}
                  className={`${inputClass} flex-1 min-w-0`} aria-label="New item name"
                />
                <button onClick={submit} className="bg-ink text-on-ink rounded-xl px-4 min-h-[44px] text-[15px] font-semibold cursor-pointer">Add</button>
              </div>
            ) : renaming ? (
              <div className="flex gap-2 pl-5 pt-2 border-t border-line">
                <input
                  value={nameDraft} onChange={e => setNameDraft(e.target.value)} autoFocus aria-label="Group name"
                  onKeyDown={e => { if (e.key === 'Enter') { renameCategory(cat.key, nameDraft); setRenaming(false) } if (e.key === 'Escape') setRenaming(false) }}
                  className={`${inputClass} flex-1 min-w-0`}
                />
                <button onClick={() => { renameCategory(cat.key, nameDraft); setRenaming(false) }} className="bg-ink text-on-ink rounded-xl px-4 min-h-[44px] text-[15px] font-semibold cursor-pointer">Save</button>
              </div>
            ) : (
              <div className="flex items-center justify-between pl-5 border-t border-line">
                <button onClick={() => setAdding(true)} className="flex items-center gap-2 min-h-[48px] text-[15px] text-ink-2 cursor-pointer"><Plus size={16} aria-hidden="true" /> Add item</button>
                <span className="flex gap-4">
                  <button onClick={() => { setNameDraft(cat.label); setRenaming(true) }} className="min-h-[48px] text-label text-muted cursor-pointer">Rename</button>
                  <button onClick={() => setConfirmDelete(true)} className="min-h-[48px] text-label text-muted cursor-pointer">Delete group</button>
                </span>
              </div>
            )
          )}
        </div>
      )}
    </div>
  )
}

function DebtGroup({ title, debts, sub, onOpen }: { title: string; debts: Debt[]; sub: string; onOpen: () => void }) {
  const [open, setOpen] = useState(false)
  const total = debts.reduce((a, d) => a + d.monthlyPayment, 0)
  const owners = new Set(debts.map(d => d.owner))
  const owner: Owner = owners.size === 1 ? debts[0].owner : 'JOINT'
  return (
    <div className="border-t border-line">
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center gap-3 min-h-[64px] py-2.5 text-left cursor-pointer">
        <OwnerDot owner={owner} />
        <span className="flex-1 min-w-0">
          <span className="block text-[17px] font-medium text-ink truncate">{title}</span>
          <span className="block text-label text-muted truncate">{sub}</span>
        </span>
        <span className="text-[17px] font-semibold"><Money value={total} /></span>
        {chevron(open)}
      </button>
      {open && (
        <div className="pb-2">
          {debts.map(d => {
            const months = d.currentBalance > 0 ? debtPayoff(d).months : null
            return (
              <button key={d.id} onClick={onOpen} className="w-full flex items-center gap-3 pl-5 min-h-[52px] py-2 text-left border-t border-line cursor-pointer">
                <span className="flex-1 min-w-0">
                  <span className="block text-[15px] text-ink truncate">{d.label}</span>
                  <span className="block text-caption text-muted truncate">
                    {d.isZeroPercent ? '0%' : `${d.interestRate}%`} · {fmt(d.currentBalance)} left
                    {d.currentBalance > 0 && d.monthlyPayment > 0 && (months == null
                      ? <span className="text-neg font-medium"> · doesn’t cover interest</span>
                      : ` · ~${months} months`)}
                  </span>
                </span>
                <span className="text-[15px]"><Money value={d.monthlyPayment} /></span>
                <ChevronRight size={16} className="text-faint shrink-0" aria-hidden="true" />
              </button>
            )
          })}
          <button onClick={onOpen} className="pl-5 min-h-[44px] text-label text-muted cursor-pointer border-t border-line w-full text-left">Manage on Wealth →</button>
        </div>
      )}
    </div>
  )
}

// ─── one-off costs ────────────────────────────────────────────────────────────

const monthName = (key: string, withYear = false) => {
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', withYear ? { month: 'long', year: 'numeric' } : { month: 'long' })
}
const shiftKey = (key: string, by: number) => {
  const [y, m] = key.split('-').map(Number)
  return monthKey(new Date(y, m - 1 + by, 1))
}
const dayMonth = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

/** Savings pots that hold this month's balances, for "pay it from savings". */
function savingsPots(data: BudgetData) {
  const month = new Date().toISOString().slice(0, 7)
  return data.savingsHistory
    .filter(snap => snap.date.slice(0, 7) === month && Array.isArray(snap.assets))
    .flatMap(snap => snap.assets.filter(a => a.type !== 'PENSION').map(a => ({ owner: snap.owner, label: a.label, amount: a.amount })))
}

type OneOffDraft = Omit<OneOff, 'id'> & { id?: string }
type Due = 'past' | 'now' | 'next' | 'later'

function OneOffSheet({ initial, budget, properties, ownerName, onClose }: {
  initial: OneOffDraft; budget: BudgetHook; properties: Property[]
  ownerName: (o: Owner) => string; onClose: () => void
}) {
  const { data, addOneOff, updateOneOff, deleteOneOff, setOneOffDone } = budget
  const isNew = !initial.id
  const [d, setD] = useState<OneOffDraft>(initial)
  const [confirmDelete, setConfirmDelete] = useState(false)
  // New costs are a draft until "Add to budget"; existing ones save as you go.
  const set = (fields: Partial<OneOff>) => {
    setD(x => ({ ...x, ...fields }))
    if (!isNew) updateOneOff(initial.id!, fields)
  }
  const pots = savingsPots(data)
  const period = periodFor(data, d.owner)
  const potKey = (x?: { owner: Owner; label: string }) => x ? `${x.owner}|${x.label}` : ''
  const due: Due = d.month < period.key ? 'past' : d.month === period.key ? 'now' : d.month === period.nextKey ? 'next' : 'later'
  const setDue = (v: Exclude<Due, 'past'>) => set(
    v === 'now' ? { month: period.key, topUp: true }
    : v === 'next' ? { month: period.nextKey, topUp: undefined }
    : { month: shiftKey(period.nextKey, 1), topUp: undefined },
  )
  const setFromSavings = (on: boolean) => set(on
    ? { fromSavings: true, savingsFrom: d.savingsFrom ?? (pots.find(p => p.owner === d.owner) ?? pots[0]) ?? undefined }
    : { fromSavings: undefined, savingsFrom: undefined })
  const dueBy = new Date(period.next); dueBy.setDate(dueBy.getDate() - 1)
  const dueLabels: Record<Exclude<Due, 'past'>, string> = period.byPayday
    ? { now: 'This pay period', next: 'Next pay period', later: 'Later' }
    : { now: 'This month', next: 'Next month', later: 'Later' }
  const amount = d.amount || 0
  const who = ownerName(d.owner)
  const debit = data.oneOffs?.find(o => o.id === initial.id)?.savingsDebit
  const shares = transferLabels(data, jointTransfers(amount, budget.totals.incN, budget.totals.incR, data.jointSplit))
  const payHint = d.done && d.fromSavings
    ? debit ? <>Deducted {fmt(debit.amount)} from {debit.label}.</> : 'No deduction was recorded. Undo will only clear the paid status. Check the pot balance manually.'
    : d.fromSavings
    ? d.savingsFrom
      ? <>Won’t change the budget. When you mark it paid, up to {fmt(amount)} comes off {d.savingsFrom.label}.</>
      : 'Won’t change the budget. Add your savings on Wealth and it can come off the right pot when it’s paid.'
    : d.owner === 'JOINT'
      ? due === 'now' && d.topUp ? `Top up · ${shares}.` : `At the current split · ${shares}.`
      : `${who} has ${fmt(amount)} less to spend ${due === 'now' ? 'this pay period' : 'that period'}.`
  const canDone = !isNew && (d.fromSavings || (d.owner === 'JOINT' && d.topUp))

  return (
    <Sheet title={isNew ? 'Add a one-off cost' : 'One-off cost'} onClose={onClose}>
      {confirmDelete && (
        <ConfirmDelete
          label={d.label || 'this cost'}
          detail="Takes it out of the budget. You can’t undo this."
          onConfirm={() => { if (initial.id) deleteOneOff(initial.id); setConfirmDelete(false); onClose() }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
      <label className="amount-field mt-2 mb-1">
        <span className="cur-big" aria-hidden="true">£</span>
        <NumberInput
          value={d.amount || undefined}
          onChange={v => set({ amount: v ?? 0 })}
          ariaLabel="One-off amount"
          className="amount-input num"
        />
        <span className="suffix">once</span>
      </label>
      {isNew && <AutoFocus selector='input[aria-label="One-off amount"]' />}
      {due === 'past' && <div className="rounded-xl bg-fill p-4 my-3">
        <p className="text-label text-ink mt-0 mb-2">Recorded for {monthName(d.month, true)}{period.byPayday ? ' payday' : ''}. It is not included in the current budget.</p>
        <button onClick={() => { set({ month: period.key, topUp: undefined }); onClose() }} className="w-full min-h-[48px] rounded-xl bg-ink text-on-ink text-[15px] font-semibold">Move to this pay period</button>
        <p className="text-caption text-muted mt-2 mb-0">Moves the existing cost. Its amount and paid or funded status stay the same.</p>
      </div>}

      <input
        value={d.label}
        onChange={e => setD(x => ({ ...x, label: e.target.value }))}
        onBlur={() => { if (!isNew && d.label.trim() && d.label !== initial.label) updateOneOff(initial.id!, { label: d.label.trim() }) }}
        aria-label="What it’s for"
        placeholder="What’s it for? e.g. Household repair"
        className="title-input w-full bg-transparent outline-none border-0 p-0 min-h-[44px] mt-2 text-ink placeholder:text-faint placeholder:font-normal"
      />

      <div className="py-2.5 border-t border-line">
        <div className="text-[15px] text-ink mb-2">Who pays</div>
        <div className="seg" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }} role="group" aria-label="Who pays">
          {(['JOINT', 'NIAMH', 'RUPERT'] as const).map(o => (
            <button key={o} aria-pressed={d.owner === o} onClick={() => {
              // Keep the same "when" against the new payer's payday.
              const p = periodFor(data, o)
              set({ owner: o, month: due === 'now' ? p.key : due === 'next' ? p.nextKey : d.month })
            }}>
              <OwnerDot owner={o} label={ownerName(o)} /><span className="lbl">{ownerName(o)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="py-2.5 border-t border-line">
        <div className="text-[15px] text-ink mb-2">When’s it due?</div>
        <div className="seg" style={{ gridTemplateColumns: '1.3fr 1.2fr .75fr' }} role="group" aria-label="When it’s due">
          {(['now', 'next', 'later'] as const).map(v => (
            <button key={v} aria-pressed={due === v} onClick={() => setDue(v)}><span className="lbl">{dueLabels[v]}</span></button>
          ))}
        </div>
        {due === 'later' ? (
          <div className="flex items-center justify-between gap-3 mt-2.5">
            <span className="text-label text-muted">{period.byPayday ? 'From the payday in' : 'Month'}</span>
            <input
              type="month" value={d.month} min={shiftKey(period.nextKey, 1)}
              onChange={e => { if (e.target.value) set({ month: e.target.value, topUp: undefined }) }}
              aria-label="Month" className={inputClass}
            />
          </div>
        ) : (
          <p className="text-caption text-muted mt-1.5 mb-0">
            {due === 'past' ? `Recorded in ${monthName(d.month, true)}; choose a period above to move it.` : due === 'now'
              ? period.byPayday ? `From ${dayMonth(period.start)} to ${dayMonth(dueBy)}.` : `Due in ${monthName(period.key)}.`
              : period.byPayday ? `Paid from the next payday, ${dayMonth(period.next)}.` : `Due in ${monthName(period.nextKey)}.`}
          </p>
        )}
      </div>

      <div className="py-2.5 border-t border-line">
        <div className="text-[15px] text-ink mb-2">Pay it from</div>
        <div className="seg" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }} role="group" aria-label="Pay it from">
          <button aria-pressed={!d.fromSavings} onClick={() => setFromSavings(false)}><span className="lbl">{due === 'now' ? 'This month’s money' : 'That month’s money'}</span></button>
          <button aria-pressed={!!d.fromSavings} onClick={() => setFromSavings(true)}><span className="lbl">Savings</span></button>
        </div>
        {d.fromSavings && pots.length > 0 && (
          <select
            value={potKey(d.savingsFrom)}
            onChange={e => { const [owner, ...rest] = e.target.value.split('|'); set({ savingsFrom: { owner: owner as Owner, label: rest.join('|') } }) }}
            aria-label="Which savings" className={`${inputClass} w-full mt-2.5`}
          >
            {pots.map(p => <option key={potKey(p)} value={potKey(p)}>{p.label} · {ownerName(p.owner)} · {fmt(p.amount)}</option>)}
          </select>
        )}
        <p className="text-caption text-muted mt-1.5 mb-0">{payHint}</p>
      </div>

      {properties.length > 0 && (
        <SheetRow label="Home">
          <select value={d.propertyId ?? ''} onChange={e => set({ propertyId: e.target.value || undefined })} className={`${inputClass} w-full`} aria-label="Home">
            <option value="">Not tied to a home</option>
            {properties.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </SheetRow>
      )}

      {isNew ? (
        <button
          disabled={amount <= 0}
          onClick={() => { addOneOff({ ...d, label: d.label.trim() || 'One-off cost' }); onClose() }}
          className="w-full mt-3 bg-ink text-on-ink rounded-xl min-h-[52px] text-[16px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-default"
        >
          Add to budget
        </button>
      ) : (
        <div className="pt-2 border-t border-line flex items-center justify-between gap-3">
          <button onClick={() => setConfirmDelete(true)} className="min-h-[44px] text-[15px] font-medium text-ink-2 underline underline-offset-2 cursor-pointer">Remove</button>
          {canDone && (
            <button
              onClick={() => { setOneOffDone(initial.id!, !d.done); setD(x => ({ ...x, done: !x.done || undefined })) }}
              className={`min-h-[44px] px-4 rounded-xl text-[15px] font-semibold cursor-pointer ${d.done ? 'bg-fill text-ink' : 'bg-ink text-on-ink'}`}
            >
              {d.done ? (d.fromSavings ? 'Paid · undo' : 'Topped up · undo') : d.fromSavings ? 'Mark as paid' : 'Mark as topped up'}
            </button>
          )}
        </div>
      )}
    </Sheet>
  )
}

/** This pay period's one-offs, with what's coming up later underneath. */
function OneOffGroup({ now, upcoming, period, ownerName, onOpen, onAdd }: {
  now: OneOff[]; upcoming: OneOff[]; period: PayPeriod; ownerName: (o: Owner) => string; onOpen: (id: string) => void; onAdd: () => void
}) {
  const [open, setOpen] = useState(false)
  const counted = now.filter(o => !o.fromSavings).reduce((a, o) => a + o.amount, 0)
  const owners = new Set(now.map(o => o.owner))
  const owner: Owner = owners.size === 1 ? now[0].owner : 'JOINT'
  const when = (key: string) => period.byPayday ? `${monthName(key, key.slice(0, 4) !== period.key.slice(0, 4))} payday` : monthName(key, key.slice(0, 4) !== period.key.slice(0, 4))
  const next = upcoming[0]
  const sub = now.length > 0
    ? `${period.byPayday ? 'This pay period' : 'This month'} · ${now.map(o => o.label).slice(0, 2).join(', ')}`
    : next ? `Next: ${next.label}, ${when(next.month)}` : ''
  const row = (o: OneOff, whenText?: string) => {
    const status = [whenText, o.fromSavings ? (o.done ? 'Paid from savings' : 'From savings') : null, !o.fromSavings && o.done ? 'Topped up' : null].filter(Boolean).join(' · ')
    return (
      <button key={o.id} onClick={() => onOpen(o.id)} className="w-full flex items-center gap-3 pl-5 min-h-[52px] py-2 text-left border-t border-line cursor-pointer">
        <OwnerDot owner={o.owner} label={ownerName(o.owner)} />
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] text-ink truncate">{o.label}</span>
          {status && <span className="block text-caption text-muted truncate">{status}</span>}
        </span>
        <span className={`text-[15px] ${o.amount > 0 ? 'text-ink' : 'text-faint'}`}>{o.amount > 0 ? <Money value={o.amount} /> : '—'}</span>
        <ChevronRight size={16} className="text-faint shrink-0" aria-hidden="true" />
      </button>
    )
  }
  return (
    <div className="border-t border-line">
      <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="w-full flex items-center gap-3 min-h-[64px] py-2.5 text-left cursor-pointer">
        <OwnerDot owner={owner} />
        <span className="flex-1 min-w-0">
          <span className="block text-[17px] font-medium text-ink truncate">One-offs</span>
          <span className="block text-label text-muted truncate">{sub}</span>
        </span>
        <span className={`text-[17px] font-semibold ${counted > 0 ? 'text-ink' : 'text-faint'}`}>{counted > 0 ? <Money value={counted} /> : '—'}</span>
        {chevron(open)}
      </button>
      {open && (
        <div className="pb-2">
          {now.map(o => row(o))}
          {upcoming.length > 0 && (
            <div className="pl-5 pt-3 pb-1 border-t border-line text-caption font-semibold uppercase tracking-label text-muted">Coming up</div>
          )}
          {upcoming.map(o => row(o, when(o.month)))}
          <button onClick={onAdd} className="w-full flex items-center gap-2 pl-5 min-h-[48px] text-label text-ink-2 cursor-pointer border-t border-line">
            <Plus size={16} aria-hidden="true" /> Add another
          </button>
        </div>
      )}
    </div>
  )
}

// ─── main screen ──────────────────────────────────────────────────────────────

const OWNER_ORDER: Owner[] = ['JOINT', 'NIAMH', 'RUPERT']

export default function BudgetScreen({ budget, tab, onTabChange, onNavigateToDebts, onOpenInsurance, onOpenRenewals, onToast }: {
  budget: BudgetHook; tab: TabFilter; onTabChange: (t: TabFilter) => void; onNavigateToDebts: () => void; onOpenInsurance?: (itemId: string) => void
  onOpenRenewals?: () => void; onToast?: (msg: string, action?: { label: string; run: () => void }) => void
}) {
  const { data, totals, addCategory, savedAt, updateItemRenewal } = budget
  const [addingCat, setAddingCat] = useState(false)
  const [newCatLabel, setNewCatLabel] = useState('')
  const [newCatOwner, setNewCatOwner] = useState<Owner>('JOINT')
  const [newCatType, setNewCatType] = useState<EntryType>('EXPENSE')
  const [sheet, setSheet] = useState<{ catKey: string; itemId: string; focus: 'amount' | 'date' } | null>(null)
  const [oneOffSheet, setOneOffSheet] = useState<OneOffDraft | null>(null)
  const [sharingMonth, setSharingMonth] = useState(false)

  const properties = data.properties ?? []
  const propertyId = tab.startsWith('property:') ? tab.slice('property:'.length) : null
  const propertySummary = propertyId ? propertySummaries(data).find(s => s.property.id === propertyId) ?? null : null
  const ownerTab: Owner | null = tab === 'NIAMH' || tab === 'RUPERT' || tab === 'JOINT' ? tab : null
  const ownerName = (o: Owner) => o === 'NIAMH' ? data.nameNiamh || 'Person 1' : o === 'RUPERT' ? data.nameRupert || 'Person 2' : data.nameJoint || 'Joint'

  const now = new Date()
  const greeting = now.toLocaleDateString('en-GB', { month: 'long' }) + ' budget'
  const pdN = paydayFor(data, 'NIAMH'), pdR = paydayFor(data, 'RUPERT')
  const inDays = (d: number) => d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`
  const timing = (() => {
    const one = (pd: number | undefined) => {
      const pay = nextPayday(pd)
      if (!pay || !pd) return null
      // Name the day when a weekend or bank holiday has moved it earlier.
      const moved = pay.date.getDate() !== Math.min(pd, new Date(pay.date.getFullYear(), pay.date.getMonth() + 1, 0).getDate())
      const when = moved ? ` (${pay.date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })})` : ''
      return pay.days === 0 ? 'Payday today' : `${pay.days} ${pay.days === 1 ? 'day' : 'days'} to payday${when}`
    }
    const mine = ownerTab === 'NIAMH' ? one(pdN) : ownerTab === 'RUPERT' ? one(pdR) : null
    if (mine) return mine
    if (pdN && pdR && pdN !== pdR) {
      const n = nextPayday(pdN)!, r = nextPayday(pdR)!
      return `${ownerName('NIAMH')} paid ${inDays(n.days)}, ${ownerName('RUPERT')} ${inDays(r.days)}`
    }
    const shared = one(pdN ?? pdR)
    if (shared) return shared
    const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate()
    return `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left in ${now.toLocaleDateString('en-GB', { month: 'long' })}`
  })()
  // Two paydays already fill the line, so the save time is left off then.
  const twoPaydays = !ownerTab && !!pdN && !!pdR && pdN !== pdR
  const asOf = savedAt && !twoPaydays ? ` · as of ${new Date(savedAt).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })}` : ''

  // Renewals due within 60 days, shown as one line that opens the Renewals tab.
  const comingUp = useMemo(() => upcomingRenewals(data).filter(r => r.days >= 0 && r.days <= 60), [data])

  // Lapsed renewals pinned above everything.
  const lapsed = useMemo(() => needsAttention(data).filter(a => a.action.type === 'renewal' && a.severity === 'bad'), [data])

  // Compared with last month's snapshot, when there is one.
  const lastMonthLeft = (() => {
    const key = new Date(now.getFullYear(), now.getMonth() - 1, 15).toISOString().slice(0, 7)
    const snap = (data.spendHistory ?? []).find(s => s.date === key)
    return snap ? snap.totalInc - snap.totalExp - snap.totalSav : null
  })()

  const switchFlags = useMemo(() => {
    const map = new Map<string, string>()
    for (const r of energySwitchReminders(data)) {
      if (r.status !== 'ended') map.set(r.propertyId, r.status === 'open' ? `Fee-free switch · ${r.daysToEnd} days` : `Exit fees end in ${r.daysToFree} days`)
    }
    return map
  }, [data])

  const visible = data.categories
    .filter(c => propertyId ? true : !ownerTab || c.owner === ownerTab)
    .map(c => ({ cat: c, items: propertyId ? c.items.filter(i => i.propertyId === propertyId) : c.items }))
    .filter(v => !propertyId || v.items.length > 0)
    .sort((a, b) => OWNER_ORDER.indexOf(a.cat.owner) - OWNER_ORDER.indexOf(b.cat.owner))
  const byType = (t: EntryType) => visible.filter(v => v.cat.type === t)
  const sum = (vs: typeof visible) => vs.reduce((a, v) => a + v.items.reduce((b, i) => b + itemAmountForMonth(i), 0), 0)
  const itemCount = (vs: typeof visible) => vs.reduce((a, v) => a + v.items.length, 0)

  const visibleDebts = data.debts.filter(d => propertyId ? d.propertyId === propertyId : !ownerTab || d.owner === ownerTab)
  const mortgages = visibleDebts.filter(isMortgage)
  const otherDebts = visibleDebts.filter(d => !isMortgage(d))
  const debtTotal = visibleDebts.reduce((a, d) => a + d.monthlyPayment, 0)

  const period = periodFor(data, 'JOINT')
  const keyFor = (o: OneOff) => periodFor(data, o.owner).key
  const filteredOneOffs = (data.oneOffs ?? []).filter(o => propertyId ? o.propertyId === propertyId : !ownerTab || o.owner === ownerTab)
  const pastOneOffs = filteredOneOffs.filter(o => o.month < keyFor(o)).sort((a, b) => b.month.localeCompare(a.month))
  const oneOffsShown = filteredOneOffs
    .filter(o => o.month >= keyFor(o))
    .sort((a, b) => a.month.localeCompare(b.month))
  const oneOffsNow = oneOffsShown.filter(o => o.month === keyFor(o))
  const oneOffsLater = oneOffsShown.filter(o => o.month > keyFor(o))
  const oneOffTotal = oneOffsNow.filter(o => !o.fromSavings).reduce((a, o) => a + o.amount, 0)
  const openOneOff = (id: string) => {
    const o = (data.oneOffs ?? []).find(x => x.id === id)
    if (o) setOneOffSheet(o)
  }
  const addOneOff = () => {
    // Use the selected property's owner, the person in view, or the joint account.
    const owner: Owner = propertySummary?.property.owner ?? ownerTab ?? 'JOINT'
    setOneOffSheet({ label: '', amount: 0, owner, month: periodFor(data, owner).key, topUp: true, propertyId: propertyId ?? undefined })
  }

  const spendGroups = byType('EXPENSE')
  const saveGroups = byType('SAVINGS')
  const incomeGroups = byType('INCOME')
  const spendTotal = sum(spendGroups) + debtTotal + oneOffTotal
  const spendGroupCount = spendGroups.length + (mortgages.length > 0 ? 1 : 0) + (otherDebts.length > 0 ? 1 : 0) + (oneOffsShown.length > 0 ? 1 : 0)

  const openCat = sheet ? data.categories.find(c => c.key === sheet.catKey) : null
  const openItem = openCat?.items.find(i => i.id === sheet?.itemId) ?? null
  const openItemSheet = (c: Category, i: LineItem) => setSheet({ catKey: c.key, itemId: i.id, focus: 'amount' })

  const submitCat = () => {
    if (newCatLabel.trim()) { addCategory(newCatOwner, newCatType, newCatLabel.trim()); setNewCatLabel(''); setAddingCat(false) }
  }

  // The headline is the full period's joint funding requirement, including
  // one-offs that need a separate top-up. Done marks funding, not a discount.
  const jointPot = totals.expJoint + totals.savJoint + totals.debtJoint
  const [editingSplit, setEditingSplit] = useState(false)
  const pair: {owner: Owner; label: string; value: number}[] = [
    { owner: 'NIAMH', label: ownerName('NIAMH') + ' · ' + totals.joint.firstPct + '%', value: totals.joint.first },
    { owner: 'RUPERT', label: ownerName('RUPERT') + ' · ' + totals.joint.secondPct + '%', value: totals.joint.second },
  ]
  const split = householdCostSplit(data, totals)
  const jointSegments: Segment[] = [
    { label: 'Bills', value: totals.expJoint - totals.oneOffJoint, color: 'var(--chart-1)' },
    { label: 'Debts', value: totals.debtJoint, color: 'var(--chart-2)' },
    { label: 'Saving', value: totals.savJoint, color: 'var(--chart-3)' },
    { label: 'One-offs', value: totals.oneOffJoint, color: 'var(--chart-4)' },
  ]
  const periodOneOffs = (data.oneOffs ?? []).filter(o => o.month === keyFor(o) && !o.fromSavings && o.amount > 0)
  const topUps: TopUp[] = periodOneOffs.filter(o => o.owner === 'JOINT' && o.topUp)
    .map(o => ({ id: o.id, label: o.label, shares: transferLabels(data, jointTransfers(o.amount, totals.incN, totals.incR, data.jointSplit)), done: !!o.done }))
  const jointOneOffs = periodOneOffs.filter(o => o.owner === 'JOINT')
  const headNote = totals.oneOffJoint > 0
    ? <>Includes <span className="num">{fmt(totals.oneOffJoint)}</span> in total for {jointOneOffs.slice(0, 2).map(o => o.label).join(' and ')}{jointOneOffs.length > 2 ? ` and ${jointOneOffs.length - 2} more` : ''}.</>
    : undefined
  // Household costs one person pays straight from their own account.
  const directOwner: Owner | undefined = split.sharedByR > 0 && split.sharedByN === 0 ? 'RUPERT' : split.sharedByN > 0 && split.sharedByR === 0 ? 'NIAMH' : undefined
  const directNote = split.sharedByN > 0 || split.sharedByR > 0 ? {
    owner: directOwner,
    text: <>
      {split.sharedByN > 0 && <>{ownerName('NIAMH')} also pays <b className="text-ink font-semibold num">{fmt(split.sharedByN)}</b></>}
      {split.sharedByN > 0 && split.sharedByR > 0 && ' and '}
      {split.sharedByR > 0 && <>{ownerName('RUPERT')} also pays <b className="text-ink font-semibold num">{fmt(split.sharedByR)}</b></>}
      {' '}directly
    </>,
  } : undefined
  const leftToSpend = {
    label: totals.net < 0 ? 'Over budget by' : 'Left to spend', value: Math.abs(totals.net), negative: totals.net < 0,
    sub: <>of <span className="num">{fmt(totals.totalInc)}</span> take-home</>,
    // Compare like with like: one-offs would make an ordinary month look overspent.
    delta: lastMonthLeft != null ? budget.regularTotals.net - lastMonthLeft : null,
    caption: totals.oneOff > 0 ? <>Includes <span className="num">{fmt(totals.oneOff)}</span> of one-offs</> : undefined,
  }

  // ── hero for the current filter
  const hero = (() => {
    if (propertySummary) {
      const s = propertySummary
      return <Hero
        label={`${s.property.label} costs`} value={s.monthlyTotal} suffix="a month"
        segments={[{ label: 'Mortgage', value: s.mortgagePayment, color: 'var(--chart-1)' }, { label: 'Running costs', value: s.runningCosts, color: 'var(--chart-2)' }]}
        note={{ text: s.property.estimatedValue > 0
          ? <>Equity <b className="text-ink font-semibold num">{fmt(s.equity)}</b>{s.ltvPct != null && s.mortgageBalance > 0 ? ` · ${s.ltvPct.toFixed(0)}% loan-to-value` : ''}</>
          : 'Add its value on Wealth to see equity' }}
      />
    }
    if (ownerTab === 'JOINT') {
      return <Hero
        label="Into the joint account" value={jointPot} suffix="this month" headNote={headNote}
        pair={pair} segments={jointSegments}
        topUps={topUps} onTopUp={budget.setOneOffDone}
      />
    }
    if (ownerTab) {
      const n = ownerTab === 'NIAMH'
      const inc = n ? totals.incN : totals.incR
      const own = n ? totals.expN + totals.debtN : totals.expR + totals.debtR
      const save = n ? totals.savN : totals.savR
      const left = n ? totals.netN : totals.netR
      const direct = n ? split.sharedByN : split.sharedByR
      return <Hero
        label={left < 0 ? `${ownerName(ownerTab)} is over by` : `${ownerName(ownerTab)}’s spending money`} value={Math.abs(left)} negative={left < 0} suffix="this month"
        segments={[
          { label: 'To joint', value: n ? totals.joint.first : totals.joint.second, color: 'var(--chart-1)' },
          { label: 'Own & saving', value: own + save, color: 'var(--chart-3)' },
          { label: 'Free', value: Math.max(0, left), color: 'var(--chart-2)' },
        ]}
        note={direct > 0 ? { owner: ownerTab, text: <>Includes <b className="text-ink font-semibold num">{fmt(direct)}</b> of household costs paid directly</> } : undefined}
        secondary={{ label: 'Take-home', value: inc, sub: 'after tax, each month' }}
      />
    }
    if (jointPot <= 0) {
      return <Hero
        label={leftToSpend.label} value={leftToSpend.value} negative={leftToSpend.negative}
        segments={[{ label: 'Spending', value: totals.totalExp, color: 'var(--chart-1)' }, { label: 'Saving', value: totals.totalSav, color: 'var(--chart-3)' }, { label: 'Free', value: Math.max(0, totals.net), color: 'var(--chart-2)' }]}
        secondary={{ label: 'Take-home', value: totals.totalInc, sub: 'after bills and saving', delta: leftToSpend.delta }}
      />
    }
    return <Hero
      label="Into the joint account this month" value={jointPot} pair={pair} headNote={headNote}
      segments={jointSegments}
      topUps={topUps} onTopUp={budget.setOneOffDone}
      note={directNote}
      secondary={leftToSpend}
    />
  })()

  const spending = useRef<HTMLDivElement>(null)
  const isEmpty = totals.totalInc === 0 && totals.totalExp === 0 && totals.totalSav === 0

  return (
    <div className="h-full overflow-y-auto px-5 pb-[calc(32px+env(safe-area-inset-bottom))]">
      {sharingMonth && <MonthShareSheet data={data} onClose={() => setSharingMonth(false)} />}
      {oneOffSheet && (
        <OneOffSheet
          key={oneOffSheet.id ?? 'new'} initial={oneOffSheet} budget={budget}
          properties={properties} ownerName={ownerName} onClose={() => setOneOffSheet(null)}
        />
      )}
      {openCat && openItem && sheet && (
        <ItemSheet cat={openCat} item={openItem} properties={properties} budget={budget} ownerName={ownerName} focus={sheet.focus} onClose={() => setSheet(null)} onOpenInsurance={onOpenInsurance} onMoved={catKey => setSheet(s => s && { ...s, catKey })} onToast={onToast} />
      )}

      {/* Two columns on wide screens: the month's summary stays put on the left while the groups scroll. */}
      <div className="lg:grid lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:gap-10 lg:items-start">
      <div className="lg:pb-8">
      {/* Month and property filter */}
      <div className="flex items-center justify-between gap-3 pt-2">
        <h1 className="budget-month min-w-0 m-0">{greeting}</h1>
        {properties.length > 0 && (
          <label className="home-filter relative shrink-0">
            <span className="sr-only">Show homes</span>
            <Home size={18} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none sm:hidden" />
            <select
              value={propertyId ?? ''}
              onChange={e => onTabChange(e.target.value ? (`property:${e.target.value}` as TabFilter) : 'ALL')}
              className={`appearance-none min-h-[44px] rounded-xl pl-3.5 pr-9 max-w-[190px] text-[16px] font-medium cursor-pointer border-0 ${propertyId ? 'bg-ink text-on-ink' : 'bg-fill text-ink'}`}
            >
              <option value="">{properties.length === 2 ? 'Both homes' : 'All homes'}</option>
              {properties.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <ChevronDown size={16} className={`absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none ${propertyId ? 'text-on-ink' : 'text-ink-2'}`} aria-hidden="true" />
          </label>
        )}
      </div>
      {propertySummary && <div className="sm:hidden font-semibold break-words">{propertySummary.property.label}</div>}
      <p className="text-[15px] text-muted m-0 mt-0.5 num">{timing}{asOf}</p>

      {/* owner filter */}
      <div className={`seg people-filter mt-4 ${(['NIAMH','RUPERT','JOINT'] as const).some(t => ownerName(t).length > 8) ? 'long-names' : ''}`} role="group" aria-label="Show money for">
        {(['ALL', 'NIAMH', 'RUPERT', 'JOINT'] as const).map(t => {
          const name = t === 'ALL' ? 'All' : ownerName(t)
          return (
            <button key={t} aria-pressed={!propertyId && tab === t} onClick={() => onTabChange(t)} aria-label={name} title={name}>
              {t !== 'ALL' && <OwnerDot owner={t} label={name} />}
              <span className="lbl">{name}</span>
            </button>
          )
        })}
      </div>

      {!isEmpty && tab === 'ALL' && <MoneyFlow flow={moneyFlow(data)} onEdit={() => {
        spending.current?.focus({ preventScroll: true })
        spending.current?.scrollIntoView({ block: 'start' })
      }} />}

      {/* lapsed renewals */}
      {!propertyId && lapsed.map(a => {
        if (a.action.type !== 'renewal') return null
        const { catKey, itemId } = a.action
        const cat = data.categories.find(c => c.key === catKey)
        const item = cat?.items.find(i => i.id === itemId)
        if (!cat || !item?.renewalDate) return null
        const ago = -daysUntil(item.renewalDate)
        return (
          <LapsedBanner
            key={a.id}
            title={`${item.label} ${isInsuranceItem(item.label) ? 'lapsed' : 'ended'} ${ago === 0 ? 'today' : `${ago} ${ago === 1 ? 'day' : 'days'} ago`}`}
            meta={a.meta}
            onOpen={() => setSheet({ catKey, itemId, focus: 'amount' })}
            onRenewed={() => { updateItemRenewal(catKey, itemId, plusYear(item.renewalDate!)); setSheet({ catKey, itemId, focus: 'amount' }) }}
            onUpdateDate={() => setSheet({ catKey, itemId, focus: 'date' })}
          />
        )
      })}

      {!propertyId && comingUp.length > 0 && onOpenRenewals && (
        <button onClick={onOpenRenewals} className="panel w-full mt-4 px-4 py-3 flex items-center gap-3 text-left cursor-pointer">
          <span className="w-10 h-10 rounded-xl grid place-items-center shrink-0 bg-warn-tint text-warn"><CalendarClock size={19} aria-hidden="true" /></span>
          <span className="flex-1 min-w-0">
            <span className="block text-[15px] font-semibold text-ink">{comingUp.length} renewing in the next 60 days</span>
            <span className="block text-label text-muted truncate">{comingUp.slice(0, 2).map(r => `${r.label} · ${r.days === 0 ? 'today' : `${r.days} ${r.days === 1 ? 'day' : 'days'}`}`).join(', ')}</span>
            <RenewalBar days={comingUp[0].days} />
          </span>
          <ChevronRight size={18} className="text-faint shrink-0" aria-hidden="true" />
        </button>
      )}

      {isEmpty && !propertyId ? (
        <section className="panel p-5 mt-4">
          <h2 className="text-[19px] font-semibold m-0">Let’s set up your month</h2>
          <p className="text-[15px] text-ink-2 mt-1 mb-3">Three quick steps and Budge shows what each of you puts into the joint account, and what’s left.</p>
          <ol className="m-0 pl-5 space-y-1.5 text-[15px] text-ink">
            <li>Add take-home pay under <b>Coming in</b></li>
            <li>Add the shared bills under <b>Spending</b>, as Joint</li>
            <li>Add savings and homes on <b>Wealth</b></li>
          </ol>
        </section>
      ) : hero}
      {!propertyId && (!ownerTab || ownerTab === 'JOINT') && <>
        <button onClick={() => setEditingSplit(true)} className="w-full min-h-[48px] flex justify-between items-center gap-2 text-label font-semibold px-2">
          <span>Joint contributions</span>
          <span className="flex items-center gap-1">{data.jointSplit?.mode === 'income' ? 'By income' : data.jointSplit?.mode === 'custom' ? 'Custom' : 'Equal'} <ChevronRight size={16} /></span>
        </button>
        {totals.joint.fallback && <p className="text-label text-muted">Split equally until you add take-home pay.</p>}
        {editingSplit && <SplitSheet budget={budget} onClose={() => setEditingSplit(false)} />}
      </>}

      {!isEmpty && <button onClick={() => setSharingMonth(true)} className="w-full flex items-center justify-center gap-2 min-h-[48px] mt-3 rounded-xl bg-fill text-ink text-[15px] font-semibold cursor-pointer">
        <Share2 size={17} aria-hidden="true" /> Share this month
      </button>}

      {!isEmpty && (
        <button onClick={addOneOff} className="w-full flex items-center gap-3 min-h-[52px] mt-3 border-b border-line text-left cursor-pointer">
          <Plus size={18} className="text-ink-2 shrink-0" aria-hidden="true" />
          <span className="flex-1 min-w-0">
            <span className="block text-[15px] font-medium text-ink">Add a big one-off cost</span>
            <span className="block text-caption text-muted">Repairs, annual bills, deposits</span>
          </span>
        </button>
      )}

      {pastOneOffs.length > 0 && <details className="mt-3 border-b border-line pb-2">
        <summary className="min-h-[48px] flex items-center cursor-pointer text-[15px] text-ink-2 underline underline-offset-4">Previous one-off costs ({pastOneOffs.length})</summary>
        <p className="text-caption text-muted mt-1 mb-2">Earlier costs are kept here. Open one to move it to this pay period if needed.</p>
        {pastOneOffs.map(o => <button key={o.id} onClick={() => openOneOff(o.id)} className="flex items-center gap-3 w-full min-h-[60px] py-2 text-left border-t border-line">
          <OwnerDot owner={o.owner} label={ownerName(o.owner)} /><span className="flex-1 min-w-0"><span className="block text-[15px] font-medium truncate">{o.label}</span><span className="block text-caption text-muted">{ownerName(o.owner)} · {monthName(o.month, true)}{o.done ? o.fromSavings ? ' · Paid from savings' : ' · Funded' : ''}</span></span><Money value={o.amount} /><ChevronRight size={16} className="text-muted shrink-0" />
        </button>)}
      </details>}

      </div>
      <div ref={spending} tabIndex={-1} className="min-w-0 lg:pt-1 lg:[&>div:first-child]:mt-0">
      {/* spending */}
      <SectionHead title="Spending" meta={<>{spendGroupCount} {spendGroupCount === 1 ? 'group' : 'groups'} · <b className="text-ink font-semibold"><Money value={spendTotal} /></b></>} />
      {oneOffsNow.length > 0 && (
        <OneOffGroup now={oneOffsNow} upcoming={oneOffsLater} period={period} ownerName={ownerName} onOpen={openOneOff} onAdd={addOneOff} />
      )}
      {mortgages.length > 0 && (
        <DebtGroup
          title="Home loans" debts={mortgages} onOpen={onNavigateToDebts}
          sub={`${mortgages.length} ${mortgages.length === 1 ? 'mortgage' : 'mortgages'}${properties.length > 1 && mortgages.length > 1 ? ' · both homes' : ''}`}
        />
      )}
      {spendGroups.map(({ cat, items }) => {
        const prop = items.map(i => i.propertyId).find(id => id && switchFlags.has(id))
        return (
          <CategoryGroup
            key={cat.key} cat={cat} items={items} ownerName={ownerName} budget={budget}
            onOpenItem={openItemSheet} extraFlag={prop ? switchFlags.get(prop) : null} allowEdit={!propertyId}
          />
        )
      })}
      {oneOffsNow.length === 0 && oneOffsLater.length > 0 && (
        <OneOffGroup now={oneOffsNow} upcoming={oneOffsLater} period={period} ownerName={ownerName} onOpen={openOneOff} onAdd={addOneOff} />
      )}
      {otherDebts.length > 0 && (
        <DebtGroup
          title="Debt repayments" debts={otherDebts} onOpen={onNavigateToDebts}
          sub={`${otherDebts.length} ${otherDebts.length === 1 ? 'debt' : 'debts'} · ${otherDebts.map(d => d.label).slice(0, 3).join(', ')}`}
        />
      )}
      {!propertyId && (
        addingCat ? (
          <div className="border-t border-line py-3 space-y-2">
            <input value={newCatLabel} onChange={e => setNewCatLabel(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') submitCat() }} autoFocus placeholder="Group name, e.g. Childcare" className={`${inputClass} w-full`} aria-label="New group name" />
            <div className="flex gap-2">
              <select value={newCatOwner} onChange={e => setNewCatOwner(e.target.value as Owner)} aria-label="Whose" className={`${inputClass} flex-1`}>
                <option value="JOINT">{ownerName('JOINT')}</option>
                <option value="NIAMH">{ownerName('NIAMH')}</option>
                <option value="RUPERT">{ownerName('RUPERT')}</option>
              </select>
              <select value={newCatType} onChange={e => setNewCatType(e.target.value as EntryType)} aria-label="Type" className={`${inputClass} flex-1`}>
                <option value="EXPENSE">Spending</option>
                <option value="SAVINGS">Saving</option>
                <option value="INCOME">Coming in</option>
              </select>
            </div>
            <div className="flex gap-2">
              <button onClick={submitCat} className="flex-1 bg-ink text-on-ink rounded-xl min-h-[48px] text-[15px] font-semibold cursor-pointer">Add group</button>
              <button onClick={() => setAddingCat(false)} className="px-5 bg-fill rounded-xl min-h-[48px] text-[15px] cursor-pointer">Cancel</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setAddingCat(true)} className="w-full flex items-center gap-3 min-h-[52px] border-t border-line text-[15px] text-ink-2 cursor-pointer">
            <Plus size={18} aria-hidden="true" /> Add a group
          </button>
        )
      )}
      {propertyId && spendGroups.length === 0 && visibleDebts.length === 0 && (
        <p className="text-[15px] text-muted mt-3">
          Nothing linked to this home yet. Open any bill and choose it under <b className="text-ink">Home</b>, and link its mortgage on Wealth.
        </p>
      )}

      {/* saving */}
      {saveGroups.length > 0 && (
        <>
          <SectionHead title="Saving" meta={<>{itemCount(saveGroups)} items · <b className="text-ink font-semibold"><Money value={sum(saveGroups)} /></b></>} />
          {saveGroups.map(({ cat, items }) => (
            <CategoryGroup key={cat.key} cat={cat} items={items} ownerName={ownerName} budget={budget} allowEdit={!propertyId} onOpenItem={openItemSheet} />
          ))}
          <div className="border-t border-line" />
        </>
      )}

      {/* coming in */}
      {incomeGroups.length > 0 && (
        <>
          <SectionHead title="Coming in" meta={<>{itemCount(incomeGroups)} items · <b className="text-ink font-semibold"><Money value={sum(incomeGroups)} /></b></>} />
          {incomeGroups.map(({ cat, items }) => (
            <CategoryGroup key={cat.key} cat={cat} items={items} ownerName={ownerName} budget={budget} allowEdit={!propertyId} onOpenItem={openItemSheet} />
          ))}
          <div className="border-t border-line" />
        </>
      )}
      </div>
      </div>
    </div>
  )
}
