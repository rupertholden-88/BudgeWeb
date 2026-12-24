'use client'

import { useEffect, useState, useRef } from 'react'
import dynamic from 'next/dynamic'
import { useBudget } from '@/hooks/useBudget'
import HomeScreen from '@/components/HomeScreen'
import BudgetScreen from '@/components/BudgetScreen'
import WealthScreen from '@/components/WealthScreen'
import MortgagePlanner from '@/components/MortgagePlanner'
import Brand from '@/components/Brand'
import SettingsScreen from '@/components/SettingsScreen'
import { TabFilter } from '@/lib/models'
import { needsAttention } from '@/lib/attention'
import { Home, PieChart, BarChart3, Landmark, Settings as Cog, User, CheckCircle, CalendarClock, Compass } from 'lucide-react'

const AdvisorScreen = dynamic(() => import('@/components/AdvisorScreen'))
const ChartsScreen = dynamic(() => import('@/components/ChartsScreen'))
const InsuranceScreen = dynamic(() => import('@/components/InsuranceScreen'))
const RenewalsScreen = dynamic(() => import('@/components/RenewalsScreen'))

type Screen = 'home' | 'advisor' | 'budget' | 'charts' | 'wealth' | 'renewals' | 'settings' | 'insurance'

const NAV = [
  { id: 'home' as Screen, label: 'Home', Icon: Home },
  { id: 'budget' as Screen, label: 'Budget', Icon: PieChart },
  { id: 'wealth' as Screen, label: 'Wealth', Icon: Landmark },
  { id: 'charts' as Screen, label: 'Insights', Icon: BarChart3 },
  { id: 'renewals' as Screen, label: 'Renewals', Icon: CalendarClock },
  { id: 'advisor' as Screen, label: 'Advisor', Icon: Compass },
]

const PRIMARY = NAV.slice(0, 4)
const SCREEN_ORDER = PRIMARY.map(item => item.id)


function SetupScreen({ onDone, updateOwnerName, signIn, isSignedIn }: {
  onDone: () => void
  updateOwnerName: (owner: 'NIAMH' | 'RUPERT' | 'JOINT', name: string) => void
  signIn: () => void
  isSignedIn: boolean
}) {
  const [name1, setName1] = useState('')
  const [name2, setName2] = useState('')
  const submit = () => {
    updateOwnerName('NIAMH', name1.trim() || 'Person 1')
    updateOwnerName('RUPERT', name2.trim() || 'Person 2')
    onDone()
  }
  return (
    <div className="setup-shell h-[100dvh] overflow-y-auto flex flex-col items-center px-5 pb-10 bg-bg">
      <div className="coast-hero w-[100vw] max-w-[560px] text-center pt-10">
        <h1 className="font-display text-5xl m-0">Budge.</h1>
        <div className="coast-art" aria-hidden="true" />
      </div>
      <p className="text-muted text-lead mb-4 text-center">Your financial life, together.</p>
      <div className="card w-full max-w-[360px] p-6">
        <div className="text-body font-semibold mb-1">Who's using Budge?</div>
        <p className="text-xs text-muted mb-4 mt-0">
          {isSignedIn
            ? "You're all set up — we just need your names to get started."
            : 'You can change these later in Settings.'}
        </p>
        <div className="flex flex-col gap-3 mb-6">
          <div>
            <label htmlFor="setup-name1" className="text-xs text-muted block mb-1">Person 1</label>
            <input
              id="setup-name1"
              value={name1}
              onChange={e => setName1(e.target.value)}
              placeholder="First name"
              className="w-full text-lead border-[1.5px] border-border rounded-lg px-3 py-2.5 bg-card"
            />
          </div>
          <div>
            <label htmlFor="setup-name2" className="text-xs text-muted block mb-1">Person 2</label>
            <input
              id="setup-name2"
              value={name2}
              onChange={e => setName2(e.target.value)}
              placeholder="First name"
              onKeyDown={e => { if (e.key === 'Enter') submit() }}
              className="w-full text-lead border-[1.5px] border-border rounded-lg px-3 py-2.5 bg-card"
            />
          </div>
        </div>
        <button
          onClick={submit}
          className="w-full bg-ink text-on-ink border-0 rounded-xl py-3 cursor-pointer text-lead font-semibold"
        >
          Get started
        </button>
        {!isSignedIn && (
          <>
            <button
              onClick={signIn}
              className="w-full mt-3 bg-transparent text-ink border-[1.5px] border-border rounded-lg py-3 cursor-pointer text-sm font-medium flex items-center justify-center gap-2"
            >
              <User size={15} /> Continue with Google
            </button>
            <p className="text-label text-muted leading-relaxed mt-4 mb-0 text-center">
              Your budget saves to this device either way. Signing in backs it up
              and syncs it across your devices — and lets you pick up an existing one.
            </p>
          </>
        )}
      </div>
    </div>
  )
}

export default function HomePage() {
  const budget = useBudget()
  const [screen, setScreen] = useState<Screen>('home')
  const [tab, setTab] = useState<TabFilter>('ALL')
  const [focusPropertyId, setFocusPropertyId] = useState<string | null>(null)
  // Insurance isn't a tab: it opens from Renewals, Wealth or Budget and goes back there.
  const [insuranceFrom, setInsuranceFrom] = useState<Screen>('renewals')
  const [focusPolicyId, setFocusPolicyId] = useState<string | null>(null)
  const openInsurance = (from: Screen, policyId?: string) => { setInsuranceFrom(from); setFocusPolicyId(policyId ?? null); setScreen('insurance') }
  const navScreen: Screen = screen === 'insurance' ? insuranceFrom : screen
  const [advisorOwner, setAdvisorOwner] = useState<'NIAMH' | 'RUPERT'>('NIAMH')
  const [focusWealthSection, setFocusWealthSection] = useState<'accounts' | 'pensions' | null>(null)
  const [showSchedule, setShowSchedule] = useState(false)
  const [focusBorrowing, setFocusBorrowing] = useState(false)
  const [mortgageId, setMortgageId] = useState<string | null>(null)
  const [setupDone, setSetupDone] = useState(false)
  const [toast, setToast] = useState<{ msg: string; action?: { label: string; run: () => void } } | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout>>()
  const swipeRef = useRef<{ x: number; y: number; t: number } | null>(null)
  const { data, user, authLoading, cloudLoading, localLoading, signIn, signOutUser, updateOwnerName } = budget
  // Renewals that need acting on badge the Renewals tab; everything else badges Analysis.
  const attention = needsAttention(data)
  const renewalCount = attention.filter(a => a.action.type === 'renewal' || a.id.startsWith('mortgage:')).length
  const attentionCount = attention.length - renewalCount
  // A property filter outlives its property if that property is deleted.
  const activeTab: TabFilter = tab.startsWith('property:') && !(data.properties ?? []).some(p => `property:${p.id}` === tab) ? 'ALL' : tab

  // With an action (Undo), it stays long enough to reach for it.
  const showToast = (msg: string, action?: { label: string; run: () => void }) => {
    clearTimeout(toastTimer.current)
    setToast({ msg, action })
    toastTimer.current = setTimeout(() => setToast(null), action ? 6000 : 2500)
  }

  const confirmSignOut = () => {
    if (window.confirm(`Signed in as ${user?.email}.\n\nSign out of Budge on this device?`)) signOutUser()
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    swipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }
  }

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!swipeRef.current) return
    const dx = e.changedTouches[0].clientX - swipeRef.current.x
    const dy = e.changedTouches[0].clientY - swipeRef.current.y
    const dt = Date.now() - swipeRef.current.t
    swipeRef.current = null
    if (dt > 500 || Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx) * 0.75) return
    if (screen === 'insurance') return
    const idx = SCREEN_ORDER.indexOf(screen)
    if (idx < 0) return
    if (dx < 0 && idx < SCREEN_ORDER.length - 1) setScreen(SCREEN_ORDER[idx + 1])
    if (dx > 0 && idx > 0) setScreen(SCREEN_ORDER[idx - 1])
  }

  // Wait for both the local and cloud reads, so we don't prompt for names
  // before an existing budget has had a chance to load.
  const loading = authLoading || cloudLoading || localLoading
  const needsSetup = !loading && !setupDone && !data.nameNiamh && !data.nameRupert

  // The installed app can request a status bar colour, but the OS draws its icons.
  const coastHeader = !mortgageId && (screen === 'home' || needsSetup)
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) return
    const root = document.documentElement
    const mobile = window.matchMedia('(max-width: 1023px)')
    const sync = () => {
      const token = loading || (coastHeader && mobile.matches) ? '--life-sea' : '--bg'
      meta.content = getComputedStyle(root).getPropertyValue(token).trim()
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-palette'] })
    mobile.addEventListener('change', sync)
    return () => {
      observer.disconnect()
      mobile.removeEventListener('change', sync)
    }
  }, [coastHeader, loading])

  if (loading) return (
    <div className="splash" role="status">
      <span className="sr-only">Opening Budge…</span>
      <div className="splash-title" aria-hidden="true">
        <Brand />
        <span>Your financial life, together.</span>
      </div>
      <div className="coast-art" aria-hidden="true" />
      <div className="splash-shore" aria-hidden="true">
        <svg width="54" height="12" viewBox="0 0 54 12" fill="none">
          <path d="M2 6 Q8 0 14 6 T26 6 T38 6 T52 6" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      </div>
    </div>
  )

  const status = budget.saveStatus
  const saved = (status === 'synced' || status === 'local') && (
    <span role="status" className="block text-[12px] leading-4 font-medium">
      {status === 'synced' ? 'Synced' : 'Saved on this device'}
    </span>
  )
  const saveNotice = ['conflict', 'failed', 'unsaved'].includes(status) && (
    <div role="status" className="shrink-0 px-4 text-center text-caption text-ink-2">
      {status === 'conflict' && 'The cloud budget differs. Your edits haven’t synced. '}
      {status === 'failed' && 'Couldn’t sync. '}
      {status === 'unsaved' && 'Couldn’t save on this device. '}
      {['conflict', 'failed', 'unsaved'].includes(status) && (
        <button className="underline min-h-[44px] px-2" onClick={budget.retrySave}>Retry</button>
      )}
      {status === 'conflict' && (
        <button className="underline min-h-[44px] px-2" onClick={budget.loadCloudCopy}>Use cloud copy</button>
      )}
    </div>
  )

  if (needsSetup && !['conflict', 'failed', 'unsaved'].includes(status)) {
    return (
      <SetupScreen
        onDone={() => setSetupDone(true)}
        updateOwnerName={updateOwnerName}
        signIn={signIn}
        isSignedIn={!!user}
      />
    )
  }

  const initial = (name: string, fallback: string) => (name.trim()[0] || fallback).toUpperCase()

  const account = user ? (
    <button
      onClick={confirmSignOut}
      title={`${user.email} — tap to sign out`}
      aria-label={`Signed in as ${user.email}. Tap to sign out.`}
      className="flex items-center min-h-[44px] min-w-[44px] justify-end cursor-pointer"
    >
      <span className="w-[30px] h-[30px] rounded-full grid place-items-center text-caption font-semibold bg-niamh-light text-niamh-text ring-2 ring-bg">{initial(data.nameNiamh, 'N')}</span>
      <span className="w-[30px] h-[30px] rounded-full grid place-items-center text-caption font-semibold bg-rupert-light text-rupert-text ring-2 ring-bg -ml-[9px]">{initial(data.nameRupert, 'R')}</span>
    </button>
  ) : (
    <button onClick={signIn} className="flex items-center gap-1.5 min-h-[44px] text-label text-muted cursor-pointer text-left">
      <User size={14} aria-hidden="true" className="shrink-0" />
      <span className="whitespace-nowrap"><span className="max-[479px]:sr-only">On this device only · </span><span className="font-semibold text-ink underline underline-offset-2">Back up</span></span>
    </button>
  )

  const countFor = (id: Screen) => id === 'charts' ? attentionCount : id === 'renewals' ? renewalCount : 0
  const badge = (id: Screen) => countFor(id) > 0 && (
    <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-neg text-on-ink text-caption leading-[18px] font-bold text-center ring-2 ring-bg">
      {countFor(id)}<span className="sr-only"> things need attention</span>
    </span>
  )
  const settingsButton = (
    <button
      onClick={() => setScreen('settings')} aria-label="Settings" aria-current={screen === 'settings' ? 'page' : undefined}
      className={`w-[44px] h-[44px] grid place-items-center rounded-full cursor-pointer ${screen === 'settings' ? 'text-ink bg-fill' : 'text-ink-2'}`}
    >
      <Cog size={21} strokeWidth={1.9} aria-hidden="true" />
    </button>
  )

  return (
    <div className="app-shell fixed inset-x-0 top-0 flex h-[100dvh] overflow-hidden bg-bg">

      {toast && (
        <div role="status" aria-live="polite" className="fixed bottom-24 lg:bottom-8 inset-x-0 lg:left-[220px] z-[1000] flex justify-center pointer-events-none px-4">
          <div className={`bg-ink text-on-ink pl-5 ${toast.action ? 'pr-2 pointer-events-auto' : 'pr-5'} py-2 rounded-full text-label font-medium flex items-center gap-1.5 shadow-[0_4px_12px_rgba(0,0,0,0.2)] fade-up max-w-[560px]`}>
            <CheckCircle size={14} className="shrink-0" /> <span className="min-w-0">{toast.msg}</span>
            {toast.action && (
              <button
                onClick={() => { toast.action!.run(); setToast(null) }}
                className="ml-2 px-3 min-h-[36px] rounded-full text-[14px] font-semibold underline underline-offset-2 cursor-pointer shrink-0"
              >{toast.action.label}</button>
            )}
          </div>
        </div>
      )}

      {/* Landscape tablets and desktop: a side rail replaces the header and bottom bar. */}
      <aside className="hidden lg:flex flex-col w-[220px] shrink-0 border-r border-line px-4 pt-6 pb-5">
        <div className="px-2"><Brand />{saved}</div>
        <nav aria-label="Main navigation" className="mt-8 flex flex-col gap-1">
          {NAV.map(({ id, label, Icon }) => (
            <button
              key={id}
              onClick={() => setScreen(id)}
              aria-current={navScreen === id ? 'page' : undefined}
              className={`flex items-center gap-3 px-3 min-h-[44px] rounded-xl cursor-pointer text-[15px] text-left ${navScreen === id ? 'bg-fill text-ink font-semibold' : 'text-muted font-medium hover:bg-fill'}`}
            >
              <Icon size={20} strokeWidth={navScreen === id ? 2.1 : 1.75} aria-hidden="true" />
              <span className="flex-1">{label}</span>
              {countFor(id) > 0 && (
                <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-neg text-on-ink text-caption leading-[22px] font-bold text-center">
                  {countFor(id)}<span className="sr-only"> things need attention</span>
                </span>
              )}
            </button>
          ))}
          <button
            onClick={() => setScreen('settings')}
            aria-current={screen === 'settings' ? 'page' : undefined}
            className={`mt-3 flex items-center gap-3 px-3 min-h-[44px] rounded-xl cursor-pointer text-[15px] text-left ${screen === 'settings' ? 'bg-fill text-ink font-semibold' : 'text-muted font-medium hover:bg-fill'}`}
          >
            <Cog size={20} strokeWidth={screen === 'settings' ? 2.1 : 1.75} aria-hidden="true" />
            <span className="flex-1">Settings</span>
          </button>
        </nav>
        <div className="mt-auto px-2">
          {user ? account : (
            <button onClick={signIn} className="w-full text-left min-h-[44px] rounded-xl cursor-pointer">
              <span className="flex items-center gap-1.5 text-label text-muted"><User size={14} aria-hidden="true" /> On this device only</span>
              <span className="block text-[15px] font-semibold text-ink underline underline-offset-2 mt-0.5">Back up with Google</span>
            </button>
          )}
        </div>
      </aside>

      <div className="flex flex-col flex-1 min-w-0 min-h-0">
        <header className={`lg:hidden shrink-0 px-5 pt-[max(12px,env(safe-area-inset-top))] pb-1 ${screen === 'home' ? 'coast-header' : ''}`}>
          <div className="mx-auto w-full max-w-[600px] flex items-center justify-between min-h-[56px]">
            <div><Brand />{saved}</div>
            <div className="flex items-center gap-1">{account}{settingsButton}</div>
          </div>
        </header>

        {saveNotice}
        {mortgageId && <MortgagePlanner key={mortgageId} budget={budget} debtId={mortgageId} onClose={() => setMortgageId(null)} />}

        <main
          className="flex-1 min-h-0 overflow-hidden touch-pan-y touch-pinch-zoom"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {/* A comfortable column on tablets; wider, two-column screens on desktop. */}
          <div key={screen} className={`h-full mx-auto w-full lg:max-w-[1080px] lg:pt-6 screen-enter ${screen === 'home' ? '' : 'max-w-[640px]'}`}>
            {screen === 'home' && <HomeScreen budget={budget} open={target => {
              if (target === 'schedule') { setShowSchedule(true); setScreen('charts'); return }
              if (target === 'insurance') return openInsurance('home')
              if (target === 'budget') setTab('ALL')
              if (target === 'pensions') setFocusWealthSection('pensions')
              if (target === 'borrowing') setFocusBorrowing(true)
              setScreen(target === 'pensions' || target === 'borrowing' ? 'wealth' : target)
            }} />}
            {screen === 'budget'   && <BudgetScreen   budget={budget} tab={activeTab} onTabChange={setTab} onNavigateToDebts={() => { setFocusBorrowing(true); setScreen('wealth') }} onOpenInsurance={id => openInsurance('budget', id)} onOpenRenewals={() => setScreen('renewals')} onToast={showToast} />}
            {screen === 'charts'   && <ChartsScreen budget={budget} showSchedule={showSchedule} setShowSchedule={setShowSchedule} onOpenProperty={id => { setFocusPropertyId(id); setScreen('wealth') }} onOpenWealth={() => setScreen('wealth')} onOpenBudget={() => setScreen('budget')} onOpenRenewals={() => setScreen('renewals')} />}
            {screen === 'advisor' && <AdvisorScreen owner={advisorOwner} onSelectOwner={setAdvisorOwner} data={data} onRecordIsa={budget.recordIsaAmount} onUpdateChildcare={budget.updateChildcarePlan} onSavePayslip={budget.savePayslip} onSavePayslipBatch={budget.savePayslipBatch} onDeletePayslip={budget.deletePayslip} onUpdateItemAmount={budget.updateItemAmount} onOpenMortgage={setMortgageId} onOpenAnalysis={() => setScreen('charts')} onOpenWealth={section => {
              setFocusWealthSection(section)
              setScreen('wealth')
            }} />}
            {screen === 'renewals' && <RenewalsScreen budget={budget} onOpenMortgage={setMortgageId} onOpenInsurance={id => openInsurance('renewals', id)} onUploadInsurance={() => openInsurance('renewals', '__upload')} onToast={showToast} onOpenProperty={id => { setFocusPropertyId(id); setScreen('wealth') }} />}
            {screen === 'insurance' && <InsuranceScreen budget={budget} backLabel={NAV.find(n => n.id === insuranceFrom)?.label ?? 'Back'} onBack={() => setScreen(insuranceFrom)} focusPolicyId={focusPolicyId} onFocusHandled={() => setFocusPolicyId(null)} onToast={showToast} onOpenSettings={() => setScreen('settings')} />}
            {screen === 'wealth'   && <WealthScreen   onOpenAdvisor={owner => { setAdvisorOwner(owner); setScreen('advisor') }} budget={budget} focusSection={focusWealthSection} onSectionHandled={() => setFocusWealthSection(null)} focusBorrowing={focusBorrowing} onBorrowingFocusHandled={() => setFocusBorrowing(false)} onOpenMortgage={setMortgageId} focusPropertyId={focusPropertyId} onFocusHandled={() => setFocusPropertyId(null)} onOpenInsurance={id => openInsurance('wealth', id)} />}
            {screen === 'settings' && <SettingsScreen budget={budget} onToast={showToast} />}
          </div>
        </main>

        <nav aria-label="Main navigation" className="lg:hidden bg-bg border-t border-line rounded-t-panel shrink-0 pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto w-full max-w-[640px] flex">
            {PRIMARY.map(({ id, label, Icon }) => (
              <button
                key={id}
                onClick={() => setScreen(id)}
                aria-current={navScreen === id ? 'page' : undefined}
                className={`flex-1 flex flex-col items-center justify-center gap-1 pt-2 pb-1.5 min-h-[64px] cursor-pointer text-label ${navScreen === id ? 'text-ink font-semibold' : 'text-muted font-medium'}`}
              >
                <span className="relative flex">
                  <Icon size={22} strokeWidth={navScreen === id ? 2.1 : 1.75} aria-hidden="true" />
                  {id === 'home' ? badge('renewals') : badge(id)}
                </span>
                {label}
              </button>
            ))}
          </div>
        </nav>
      </div>
    </div>
  )
}
