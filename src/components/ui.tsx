'use client'

import { useState, useRef, useEffect, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react'
import { fmt, Owner } from '@/lib/models'

export function ownerBorderClass(owner: Owner) {
  if (owner === 'NIAMH') return 'border-l-[3px] border-l-niamh'
  if (owner === 'RUPERT') return 'border-l-[3px] border-l-rupert'
  return 'border-l-[3px] border-l-joint'
}

export function ownerTextClass(owner: Owner) {
  if (owner === 'NIAMH') return 'text-niamh'
  if (owner === 'RUPERT') return 'text-rupert'
  return 'text-joint'
}

const modalStack: Array<() => void> = []
let historyDepth = 0
let returning = false

// A same-URL entry per open layer lets the system Back gesture dismiss only
// the top dialog. Keep Next's router state and never traverse past our entries.
function syncModalHistory() {
  if (returning) return
  if (historyDepth > modalStack.length) {
    if (history.state?.budgeDepth === historyDepth) {
      returning = true
      history.go(modalStack.length - historyDepth)
      return
    }
    historyDepth = 0
  }
  // A reload or Forward can land on an entry from a dialog that no longer
  // exists. Treat it as the base so closing a new sheet never skips past it.
  if (!historyDepth && modalStack.length && history.state?.budgeDepth) {
    const state = { ...history.state }
    delete state.budgeDepth
    history.replaceState(state, '', location.href)
  }
  while (historyDepth < modalStack.length) {
    history.pushState({ ...history.state, budgeDepth: historyDepth + 1 }, '', location.href)
    historyDepth++
  }
  if (historyDepth) window.addEventListener('popstate', handleModalBack)
  else window.removeEventListener('popstate', handleModalBack)
}

function handleModalBack(event: PopStateEvent) {
  const depth = event.state?.budgeDepth ?? 0
  if (returning) {
    // A close button, Escape or a drag already dismissed the corresponding UI.
    returning = false
    historyDepth = depth
    syncModalHistory()
    return
  }
  if (depth >= historyDepth) return
  historyDepth = depth
  const dismissed = modalStack.splice(depth)
  for (const close of dismissed.reverse()) close()
  if (!depth) window.removeEventListener('popstate', handleModalBack)
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Behaviour every dialog needs for keyboard users: focus moves in when it
 * opens, Tab stays inside, Esc closes only the topmost one, and focus goes
 * back to whatever opened it.
 */
export function useModal(ref: React.RefObject<HTMLElement>, onClose: () => void) {
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const dismiss = () => close.current()
    modalStack.push(dismiss)
    // Coalesce Strict Mode remounts and dialogs replaced in a single render.
    queueMicrotask(syncModalHistory)
    const opener = document.activeElement as HTMLElement | null
    const el = ref.current
    // Give the content a moment to mount, then focus the dialog itself unless something inside asked for focus.
    const t = setTimeout(() => { if (el && !el.contains(document.activeElement)) el.focus() }, 30)
    const onKey = (e: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== dismiss || !el) return
      if (e.key === 'Escape') { e.preventDefault(); close.current(); return }
      if (e.key !== 'Tab') return
      const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(x => x.offsetParent !== null)
      if (items.length === 0) { e.preventDefault(); el.focus(); return }
      const first = items[0], last = items[items.length - 1]
      if (!el.contains(document.activeElement)) { e.preventDefault(); first.focus() }
      else if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(t)
      window.removeEventListener('keydown', onKey)
      const i = modalStack.indexOf(dismiss)
      if (i >= 0) {
        modalStack.splice(i, 1)
        queueMicrotask(syncModalHistory)
      }
      if (opener && document.contains(opener)) opener.focus()
    }
  }, []) // eslint-disable-line
}

export function useMobileSheet(onClose: () => void) {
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
  const headerProps = {
    'data-sheet-header': true,
    onPointerDown: startDrag, onPointerMove: moveDrag, onPointerUp: endDrag,
    onPointerCancel: endDrag, onLostPointerCapture: endDrag,
  }
  return { ref, closeSheet, headerProps }
}

/** Bottom-sheet confirmation, used for every delete in the app. */
export function ConfirmDelete({ label, detail, onConfirm, onCancel, title, confirmLabel }: {
  label: string; detail?: string; onConfirm: () => void; onCancel: () => void
  /** Overrides "Delete “label”?" and the Delete button, for removals that aren't a plain delete. */
  title?: string; confirmLabel?: string
}) {
  const { ref, headerProps } = useMobileSheet(onCancel)
  // Portalled to <body> so it always sits above the tab bar and any open sheet.
  return createPortal(
    <div className="fixed inset-0 z-[1000] bg-black/45 flex items-end sm:items-center justify-center sm:p-6" onClick={onCancel}
      onTouchStart={e => e.stopPropagation()} onTouchEnd={e => e.stopPropagation()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title ?? `Delete ${label}?`}
        tabIndex={-1}
        className="outline-none bg-card max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-2xl sm:rounded-[22px] px-5 sm:px-6 sm:pt-5 pb-[calc(2rem+env(safe-area-inset-bottom))] sm:pb-6 w-full max-w-[480px] sm:max-w-[420px]"
        onClick={e => e.stopPropagation()}
      >
        <div {...headerProps} className="sticky top-0 bg-card -mx-5 py-3 touch-none select-none sm:hidden" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-line-2 mx-auto" />
        </div>
        <div className="text-lead font-semibold mb-1 break-words">{title ?? <>Delete &ldquo;{label}&rdquo;?</>}</div>
        <div className="text-body text-muted mb-5">{detail ?? "This can't be undone."}</div>
        <div className="flex flex-col gap-2">
          <button onClick={onConfirm} className="bg-ink text-on-ink border-0 rounded-xl p-3.5 cursor-pointer text-lead font-semibold min-h-[48px]">
            {confirmLabel ?? 'Delete'}
          </button>
          <button onClick={onCancel} className="bg-fill text-ink border-0 rounded-xl p-3.5 cursor-pointer text-lead min-h-[48px]">
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** Headline figure tile. Serif numerals, matching the other headline numbers. */
export function StatCard({ label, value, sub, intent }: {
  label: string; value: string; sub?: string
  intent?: 'positive' | 'negative' | 'neutral'
}) {
  const valueClass = intent === 'positive' ? 'text-positive' : intent === 'negative' ? 'text-negative' : 'text-ink'
  return (
    <div className="card p-3 min-w-0">
      <div className="section-label text-caption mb-1 leading-tight break-words">{label}</div>
      <div className={`font-serif text-xl font-bold tabular-nums leading-none ${valueClass}`}>{value}</div>
      {sub && <div className="text-caption text-muted mt-1">{sub}</div>}
    </div>
  )
}

/** Tap-to-edit money figure. */
export function AmountCell({ value, onChange, className }: { value: number; onChange: (v: number) => void; className?: string }) {
  const [editing, setEditing] = useState(false)
  const [raw, setRaw] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const start = () => { setRaw(value === 0 ? '' : String(value)); setEditing(true); setTimeout(() => inputRef.current?.select(), 0) }
  const commit = () => { const n = parseFloat(raw.replace(/[£,]/g, '')); onChange(isNaN(n) ? 0 : n); setEditing(false) }
  if (editing) return (
    <input
      ref={inputRef}
      value={raw}
      onChange={e => setRaw(e.target.value)}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Tab') commit() }}
      onMouseDown={e => e.stopPropagation()}
      onTouchStart={e => e.stopPropagation()}
      aria-label="Amount"
      className={`${inputClass} w-[110px] text-right font-semibold num`}
      inputMode="decimal"
      autoFocus
    />
  )
  return (
    <button
      type="button"
      onClick={start}
      onMouseDown={e => e.stopPropagation()}
      onTouchStart={e => e.stopPropagation()}
      className={`bg-transparent border-0 cursor-text tabular-nums text-sm font-semibold px-2 py-2 rounded-lg min-w-[64px] min-h-[36px] text-right ${value > 0 ? 'text-ink' : 'text-muted opacity-60'} ${className ?? ''}`}
    >
      {value > 0 ? fmt(value) : '—'}
    </button>
  )
}

/** Tap-to-edit text. */
export function TapToEdit({ value, onSave, className, placeholder }: { value: string; onSave: (v: string) => void; className?: string; placeholder?: string }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const commit = () => { if (draft.trim()) onSave(draft.trim()); setEditing(false) }
  if (editing) return (
    <input
      value={draft}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEditing(false) }}
      onMouseDown={e => e.stopPropagation()}
      onTouchStart={e => e.stopPropagation()}
      className={`w-full min-w-0 border-[1.5px] border-accent rounded-lg px-2 py-1 outline-none bg-accent-light ${className ?? ''}`}
      autoFocus
    />
  )
  return (
    <span
      role="button"
      tabIndex={0}
      onClick={() => { setDraft(value); setEditing(true) }}
      onKeyDown={e => { if (e.key === 'Enter') { setDraft(value); setEditing(true) } }}
      className={`cursor-text ${value ? '' : 'text-muted'} ${className ?? ''}`}
    >
      {value || placeholder}
    </span>
  )
}

/** 44×44 tap target for expand/collapse, whatever the icon size. */
export function ExpandButton({ expanded, onClick, label, active, icon }: {
  expanded: boolean; onClick: () => void; label: string; active?: boolean; icon?: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseDown={e => e.stopPropagation()}
      onTouchStart={e => e.stopPropagation()}
      aria-label={label}
      aria-expanded={expanded}
      className={`border-0 cursor-pointer flex items-center justify-center shrink-0 w-[44px] h-[44px] -my-1.5 -mr-1.5 rounded-xl ${
        active ? 'bg-accent-light text-accent' : expanded ? 'bg-surface text-ink' : 'bg-transparent text-muted'
      }`}
    >
      {icon ?? (expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />)}
    </button>
  )
}

/** Labelled group inside an expanded options panel. */
export function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="py-2 border-t border-border first:border-t-0">
      <div className="section-label text-caption mb-1.5">{title}</div>
      {children}
    </div>
  )
}

/** Visible delete action, so deleting never depends on discovering long-press. */
export function DeleteAction({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1.5 bg-transparent border-0 cursor-pointer text-negative text-[15px] font-medium min-h-[44px] px-0"
    >
      <Trash2 size={13} /> {label}
    </button>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 min-w-0">
      <span className="text-caption text-muted uppercase tracking-label">{label}</span>
      {children}
    </label>
  )
}

export const inputClass = 'text-[16px] text-ink border border-line-2 rounded-xl px-3 py-2 outline-none bg-panel min-h-[44px]'

/** Long press as a shortcut only — every delete also has a visible button. */
export function useLongPress(onLongPress: () => void, disabled = false) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const start = (e: React.SyntheticEvent) => {
    if (disabled) return
    // Pressing and holding inside a field (to paste, select text…) or on a
    // control must never turn into a delete prompt.
    const target = e.target as HTMLElement | null
    if (target?.closest('input, select, textarea, button, a, label, [role="button"]')) return
    timer.current = setTimeout(() => { navigator.vibrate?.(50); onLongPress() }, 600)
  }
  const cancel = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null } }
  return {
    onMouseDown: start, onMouseUp: cancel, onMouseLeave: cancel,
    onTouchStart: start, onTouchEnd: cancel, onTouchMove: cancel, onTouchCancel: cancel,
  }
}

/**
 * Number field that keeps exactly what was typed ("0.", ".5", "0") while
 * reporting the parsed value as you go — a plain `parseFloat(v) || x`
 * swallows zeros and mangles half-typed decimals.
 */
export function NumberInput({ value, onChange, placeholder = '0', className, ariaLabel }: {
  value: number | null | undefined
  onChange: (v: number | undefined) => void
  placeholder?: string
  className?: string
  ariaLabel?: string
}) {
  const show = (v: number | null | undefined) => (v == null || Number.isNaN(v) ? '' : String(v))
  const [draft, setDraft] = useState(show(value))
  const focused = useRef(false)
  useEffect(() => { if (!focused.current) setDraft(show(value)) }, [value])
  return (
    <input
      type="text"
      inputMode="decimal"
      value={draft}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onFocus={() => { focused.current = true }}
      onBlur={() => { focused.current = false; setDraft(show(value)) }}
      onChange={e => {
        const raw = e.target.value.replace(/[£,\s%]/g, '')
        if (!/^\d*\.?\d*$/.test(raw)) return
        setDraft(raw)
        if (raw === '' || raw === '.') onChange(undefined)
        else { const n = parseFloat(raw); if (Number.isFinite(n)) onChange(n) }
      }}
      className={className ?? inputClass}
    />
  )
}

/**
 * A month field that reads "Not set" when empty. An empty native month input
 * shows dashes, which looks broken; tapping this opens the real picker.
 */
export function MonthInput({ value, onChange, ariaLabel, className, min }: {
  value: string | undefined; onChange: (v: string) => void; ariaLabel: string; className?: string; min?: string
}) {
  const [editing, setEditing] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!editing) return
    const el = ref.current
    el?.focus()
    try { el?.showPicker?.() } catch {}
  }, [editing])
  const cls = className ?? `${inputClass} w-full`
  if (!value && !editing) return (
    <button type="button" onClick={() => setEditing(true)} aria-label={`${ariaLabel}: not set`} className={`${cls} text-left text-muted cursor-pointer`}>
      Not set
    </button>
  )
  return (
    <input
      ref={ref} type="month" value={value ?? ''} min={min}
      onChange={e => onChange(e.target.value)}
      onBlur={() => setEditing(false)}
      aria-label={ariaLabel} className={cls}
    />
  )
}

/**
 * Time left until a renewal: full and green a year out, shrinking as the
 * date gets close and turning orange, then red.
 */
export function RenewalBar({ days }: { days: number }) {
  const left = Math.max(0, Math.min(1, days / 365))
  // Three clear steps, a third of the year each: red, then orange, then green.
  const colour = left > 2 / 3 ? 'hsl(140 60% var(--bar-l))' : left > 1 / 3 ? 'hsl(28 90% var(--bar-l-orange))' : 'hsl(4 72% var(--bar-l))'
  return (
    <div className="mt-2 h-[6px] rounded-full bg-surface overflow-hidden" role="img" aria-label={days < 0 ? 'Renewal date passed' : `${days} days until renewal`}>
      <div className="h-full rounded-full" style={{ width: `${Math.max(days < 0 ? 100 : 3, left * 100)}%`, background: days < 0 ? 'var(--neg)' : colour }} />
    </div>
  )
}
