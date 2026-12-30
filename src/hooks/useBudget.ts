'use client'

import { useState, useEffect, useRef } from 'react'
import { doc, onSnapshot, runTransaction } from 'firebase/firestore'
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth'
import { BudgetSync, checkVersion, Draft, SaveStatus } from '@/lib/budgetSync'
import { preserveBudget, readBackup } from '@/lib/backup'
import { clearPictures, savePicture } from '@/lib/propertyPicture'
import { db, auth, provider } from '@/lib/firebase'
import { toggleOneOff, getOrCopySnapshot, BudgetData, Category, OneOff, PolicyDetails, LineItem, Debt, Owner, EntryType, AssetType, Asset, DebtType, Property, Fuel, EnergyTariff, defaultBudgetData, calcTotals, monthlyInterest, Totals, SpendSnapshot, FinancialHealthCache, monthKey } from '@/lib/models'

function uuid() { return crypto.randomUUID() }

const LOCAL_KEY = 'budge-data'
const recoveryKey = (uid?: string) => 'budge-recovery:' + (uid ?? 'guest')

function mergeBudgets(incoming: BudgetData, current: BudgetData): BudgetData {
  // Union savingsHistory by owner+month — local entries preserved even if absent from cloud
  const savingsMap = new Map<string, BudgetData['savingsHistory'][number]>()
  current.savingsHistory.forEach(s => savingsMap.set(`${s.owner}:${s.date.slice(0, 7)}`, s))
  incoming.savingsHistory.forEach(s => savingsMap.set(`${s.owner}:${s.date.slice(0, 7)}`, s))

  // Union spendHistory by month
  const spendMap = new Map<string, SpendSnapshot>()
  ;(current.spendHistory || []).forEach(s => spendMap.set(s.date, s))
  ;(incoming.spendHistory || []).forEach(s => spendMap.set(s.date, s))

  // Preserve confirmed payslips by month across matching income items
  const currentSlipsByItem = new Map<string, NonNullable<LineItem['payslips']>>()
  ;(current.categories || []).forEach(c => {
    if (c.type !== 'INCOME') return
    c.items.forEach(item => {
      if (item.payslips?.length) currentSlipsByItem.set(item.id, item.payslips)
    })
  })
  const categories = (incoming.categories || []).map(c => c.type !== 'INCOME' ? c : {
    ...c,
    items: c.items.map(item => {
      const prevSlips = currentSlipsByItem.get(item.id)
      if (!prevSlips?.length && !item.payslips?.length) return item
      const byMonth = new Map<string, NonNullable<LineItem['payslips']>[number]>()
      ;(prevSlips ?? []).forEach(s => byMonth.set(s.month, s))
      ;(item.payslips ?? []).forEach(s => byMonth.set(s.month, s))
      return { ...item, payslips: Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month)) }
    }),
  })

  return {
    ...incoming,
    categories,
    nameNiamh:  incoming.nameNiamh  || current.nameNiamh  || '',
    nameRupert: incoming.nameRupert || current.nameRupert || '',
    nameJoint:  incoming.nameJoint  || current.nameJoint  || '',
    savingsHistory: Array.from(savingsMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
    spendHistory:   Array.from(spendMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
  }
}

/** Drop keys whose value is undefined, so merging never blanks out what's already known. */
function defined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>
}

/** Put a bill into the payer's insurance group, creating one if there isn't one. */
function addToInsuranceGroup(categories: BudgetData['categories'], owner: Owner, item: LineItem): BudgetData['categories'] {
  const group = categories.find(c => c.owner === owner && c.type === 'EXPENSE' && /insur/i.test(c.label))
  if (group) return categories.map(c => c.key !== group.key ? c : { ...c, items: [...c.items, item] })
  return [...categories, { key: `insurance_${owner.toLowerCase()}_${uuid().slice(0, 8)}`, owner, type: 'EXPENSE', label: 'Insurance', items: [item] }]
}

export function useBudget() {
  const [data, setData]               = useState<BudgetData>(defaultBudgetData())
  const [user, setUser]               = useState<User | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [cloudLoading, setCloudLoading] = useState(false)
  const [localLoading, setLocalLoading] = useState(true)
  const [savedAt, setSavedAt]         = useState<string | null>(null)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const sync = useRef<BudgetSync | null>(null)
  const currentData = useRef(data)
  const [restart, setRestart] = useState(0)
  const signingOut = useRef(false)
  const rolledForMonth = useRef<string | null>(null)

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, u => {
      sync.current?.close()
      rolledForMonth.current = null
      setUser(u)
      setAuthLoading(false)
      setCloudLoading(!!u)
      setLocalLoading(false)
      const key = u ? LOCAL_KEY + ':' + u.uid : LOCAL_KEY
      let draft: Draft = { data: defaultBudgetData(), pending: false, base: null }
      try {
        const raw = localStorage.getItem(key) ?? (u && !signingOut.current ? localStorage.getItem(LOCAL_KEY) : null)
        if (raw && (u || !signingOut.current)) {
          const local = JSON.parse(raw)
          // Guest and legacy copies have no known server revision. Only create
          // a missing document or acknowledge an identical copy on sign-in.
          if (u && Array.isArray(local.data?.categories)) draft = local
          else if (Array.isArray(local.categories)) draft = { data: local, base: null, pending: !!u }
        }
      } catch { }
      const ref = u?.email ? doc(db, 'users', u.email) : null
      const session = new BudgetSync(draft, ref ? {
        watch: (receive, fail) => {
          // A cache-only snapshot cannot establish a server revision.
          const timeout = setTimeout(fail, 8000)
          const stop = onSnapshot(ref, { includeMetadataChanges: true }, snap => {
            if (snap.metadata.hasPendingWrites) return
            if (snap.metadata.fromCache) {
              if (!navigator.onLine) fail()
              return
            }
            clearTimeout(timeout)
            if (snap.exists() && typeof snap.data().json !== 'string') return fail()
            receive(snap.exists() ? snap.data().json : null)
          }, () => { clearTimeout(timeout); fail() })
          return () => { clearTimeout(timeout); stop() }
        },
        write: (base, json) => runTransaction(db, async transaction => {
          const snap = await transaction.get(ref)
          const actual = snap.exists() ? snap.data().json : null
          checkVersion(actual, base, json)
          if (actual !== json) transaction.set(ref, { json, updatedAt: new Date().toISOString() }, { merge: true })
        }),
      } : undefined, next => {
        localStorage.setItem(key, JSON.stringify(u ? next : next.data))
        if (u) localStorage.removeItem(LOCAL_KEY)
      }, (next, status) => {
        currentData.current = next
        setData(next)
        setSaveStatus(status)
        setSavedAt(status === 'synced' || (!u && status === 'local') ? next.savedAt : null)
        setCloudLoading(false)
      })
      sync.current = session
      session.start()
    })
    return () => {
      unsubscribe()
      sync.current?.close()
    }
  }, [restart])

  const signIn = () => signInWithPopup(auth, provider)
  const retrySave = () => sync.current?.start()

  const loadCloudCopy = () => {
    if (window.confirm('Replace this device’s edits with the cloud budget? Export a backup in Settings first if you want to keep both.')) {
      sync.current?.start(true)
    }
  }

  const signOutUser = async () => {
    const session = sync.current
    if (!user || !session || signingOut.current) return
    signingOut.current = true
    setAuthLoading(true)
    try {
      if (!await session.prepareSignOut(() => window.confirm(
        'Your changes haven’t synced. Discard them and sign out? Cancel to keep editing or export a backup.'
      ))) return
      await signOut(auth)
      localStorage.removeItem(recoveryKey(user.uid))
      localStorage.removeItem(recoveryKey())
      localStorage.removeItem(LOCAL_KEY + ':' + user.uid)
      localStorage.removeItem(LOCAL_KEY)
      await clearPictures(user.uid).catch(() => window.alert('Couldn’t clear property pictures. Clear Budge site data on this device if you share it.'))
    } catch {
      setRestart(n => n + 1)
      window.alert('Couldn’t finish signing out and clearing this device. Check your account before leaving.')
    } finally {
      signingOut.current = false
      setAuthLoading(false)
    }
  }

  function mutate(updater: (prev: BudgetData) => BudgetData) {
    if (signingOut.current || user?.uid !== auth.currentUser?.uid) return
    sync.current?.edit(updater(currentData.current))
  }

  const updateChildcarePlan = (owner: import('@/lib/childcareIncome').Parent, year: number, patch: import('@/lib/childcareIncome').IncomePlan) => {
    mutate(b => {
      const plans = b.childcarePlans ?? {}
      const person = plans[owner] ?? {}
      const plan = person[year] ?? {}
      if (patch.payDate && plan.payDate && patch.payDate < plan.payDate) return b
      return { ...b, childcarePlans: { ...plans, [owner]: { ...person, [year]: { ...plan, ...patch } } } }
    })
  }

  const recordIsaAmount = (owner: Exclude<Owner, 'JOINT'>, taxYear: number, kind: 'total' | 'payment', pence: number) => {
    if (!Number.isSafeInteger(pence) || pence < 0 || (kind === 'payment' && pence === 0)) return
    const entry = { id: uuid(), owner, taxYear, kind, pence, recordedAt: new Date().toISOString() }
    mutate(b => ({ ...b, isaRecords: [...(b.isaRecords ?? []), entry] }))
  }

  const updateOwnerName = (owner: Owner, name: string) => {
    if (!name.trim()) return
    mutate(b => ({ ...b, nameNiamh: owner === 'NIAMH' ? name.trim() : b.nameNiamh, nameRupert: owner === 'RUPERT' ? name.trim() : b.nameRupert, nameJoint: owner === 'JOINT' ? name.trim() : b.nameJoint }))
  }

  const updateBirthMonth = (owner: Owner, born: string) => {
    mutate(b => ({
      ...b,
      bornNiamh: owner === 'NIAMH' ? (born || undefined) : b.bornNiamh,
      bornRupert: owner === 'RUPERT' ? (born || undefined) : b.bornRupert,
    }))
  }

  const addDependant = () => {
    mutate(b => ({ ...b, dependants: [...(b.dependants ?? []), { id: uuid(), born: '' }] }))
  }

  const updateDependant = (id: string, born: string) => {
    mutate(b => ({ ...b, dependants: (b.dependants ?? []).map(d => d.id === id ? { ...d, born } : d) }))
  }

  const renameDependant = (id: string, name: string) => {
    mutate(b => ({ ...b, dependants: (b.dependants ?? []).map(d => d.id === id ? { ...d, name: name.trim() || undefined } : d) }))
  }

  const removeDependant = (id: string) => {
    mutate(b => ({ ...b, dependants: (b.dependants ?? []).filter(d => d.id !== id) }))
  }

  const addCategory = (owner: Owner, type: EntryType, label: string) => {
    if (!label.trim()) return
    mutate(b => ({ ...b, categories: [...b.categories, { key: `custom_${uuid()}`, owner, type, label: label.trim(), items: [] }] }))
  }

  /**
   * Moves a bill to another group, or to a new one named `newGroup`. Keeps its
   * id, so policy details and reminders follow it. Returns the group's key.
   */
  type MoveTarget = { key: string; recreate?: { label: string; owner: Owner } } | { newGroup: string; owner: Owner }
  type MoveOp = { fromKey: string; itemId: string; to: { key: string; recreate?: { label: string; owner: Owner } }; patch?: Partial<LineItem> }

  /** One bill out of its group and into another, creating the target if it's missing and `recreate` says how. */
  const applyMove = (categories: Category[], op: MoveOp): Category[] => {
    const { fromKey, itemId, to, patch } = op
    if (to.key === fromKey) return categories
    const from = categories.find(c => c.key === fromKey)
    const item = from?.items.find(i => i.id === itemId)
    if (!from || !item) return categories
    let next = categories.map(c => c.key === fromKey ? { ...c, items: c.items.filter(i => i.id !== itemId) } : c)
    if (!next.some(c => c.key === to.key)) {
      // A new group, or one deleted since (say, before an undo). Without a recipe, leave the bill where it is.
      if (!to.recreate) return categories
      next = [...next, { key: to.key, owner: to.recreate.owner, type: from.type, label: to.recreate.label, items: [] }]
    }
    const owner = next.find(c => c.key === to.key)?.owner
    // "For the household" only means something on a bill one person pays.
    const moved: LineItem = { ...item, ...patch, ...(owner === 'JOINT' && { sharedContribution: undefined }) }
    return next.map(c => c.key === to.key ? { ...c, items: [...c.items, moved] } : c)
  }

  const target = (to: MoveTarget): { key: string; recreate?: { label: string; owner: Owner } } | undefined => {
    if ('key' in to) return to
    if (!to.newGroup.trim()) return
    return { key: `custom_${uuid()}`, recreate: { label: to.newGroup.trim(), owner: to.owner } }
  }

  /** Moves a bill to another group (or a new one). Returns the group's key. */
  const moveItem = (fromKey: string, itemId: string, to: MoveTarget, patch?: Partial<LineItem>): string | undefined => {
    const t = target(to)
    if (!t) return
    mutate(b => ({ ...b, categories: applyMove(b.categories, { fromKey, itemId, to: t, patch }) }))
    return t.key
  }

  /** Moves several bills to one group at once. */
  const moveItems = (items: { fromKey: string; itemId: string }[], to: MoveTarget): string | undefined => {
    const t = target(to)
    if (!t) return
    mutate(b => ({ ...b, categories: items.reduce((cats, i) => applyMove(cats, { ...i, to: t }), b.categories) }))
    return t.key
  }

  /** Applies several moves together, e.g. to undo a group move. */
  const applyMoves = (ops: MoveOp[]) => {
    mutate(b => ({ ...b, categories: ops.reduce(applyMove, b.categories) }))
  }

  const renameCategory = (catKey: string, newLabel: string) => {
    if (!newLabel.trim()) return
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key === catKey ? { ...c, label: newLabel.trim() } : c) }))
  }

  const deleteCategory = (catKey: string) => {
    mutate(b => ({ ...b, categories: b.categories.filter(c => c.key !== catKey) }))
  }

  const setSalaryTracking = (owner: Exclude<Owner, 'JOINT'>, enabled: boolean) => {
    mutate(b => ({ ...b, salaryTracking: { ...b.salaryTracking, [owner]: enabled } }))
  }

  const setSalaryEntry = (key: string, id: string, salaryEntry: boolean) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== key || c.type !== 'INCOME' ? c : {
      ...c, items: c.items.map(i => i.id === id ? { ...i, salaryEntry } : i),
    }) }))
  }

  const setRunwayEssential = (key: string, id: string, runwayEssential: boolean) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== key ? c : {
      ...c, items: c.items.map(i => i.id === id ? { ...i, runwayEssential } : i),
    }) }))
  }

  const updateItemAmount = (catKey: string, itemId: string, amount: number) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey ? c : { ...c, items: c.items.map(i => i.id === itemId ? { ...i, amount } : i) }) }))
  }

  const savePayslip = (catKey: string, itemId: string, slip: import('@/lib/payslip').Payslip, apply: boolean) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey || c.type !== 'INCOME' ? c : {
      ...c, items: c.items.map(item => {
        if (item.id !== itemId) return item
        const history = item.payslips ?? []
        const updateIncome = apply && slip.amounts.net != null && !history.some(s => s.month > slip.month)
        const payslips = [...history.filter(s => s.month !== slip.month), slip].sort((a, z) => a.month.localeCompare(z.month))
        return { ...item, amount: updateIncome ? slip.amounts.net! : item.amount, payslips }
      }),
    }) }))
  }

  const savePayslipBatch = (catKey: string, itemId: string, slips: import('@/lib/payslip').Payslip[], applyLatest = false) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey || c.type !== 'INCOME' ? c : {
      ...c, items: c.items.map(item => {
        if (item.id !== itemId) return item
        const history = new Map((item.payslips ?? []).map(slip => [slip.month, slip]))
        for (const slip of slips) history.set(slip.month, slip)
        const payslips = Array.from(history.values()).sort((a, z) => a.month.localeCompare(z.month))
        const latest = payslips[payslips.length - 1]
        const updateIncome = applyLatest && latest?.amounts.net != null && Number.isFinite(latest.amounts.net)
        return { ...item, amount: updateIncome ? latest.amounts.net! : item.amount, payslips }
      }),
    }) }))
  }

  const deletePayslip = (catKey: string, itemId: string, month: string) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey || c.type !== 'INCOME' ? c : {
      ...c, items: c.items.map(item => {
        if (item.id !== itemId || !item.payslips?.length) return item
        const next = item.payslips.filter(s => s.month !== month)
        return { ...item, payslips: next.length ? next : undefined }
      }),
    }) }))
  }

  const updateItemPaymentSchedule = (catKey: string, itemId: string, fields: Pick<LineItem, 'paymentMonths' | 'paymentDay'>) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey ? c : { ...c, items: c.items.map(i => i.id === itemId ? { ...i, ...fields } : i) }) }))
  }

  const addItem = (catKey: string, label: string) => {
    if (!label.trim()) return
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey ? c : { ...c, items: [...c.items, { id: uuid(), label: label.trim(), amount: 0, priority: 'DISCRETIONARY' as const }] }) }))
  }

  const addItemWithAmount = (catKey: string, label: string, amount: number) => {
    if (!label.trim()) return
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey ? c : { ...c, items: [...c.items, { id: uuid(), label: label.trim(), amount, priority: 'NONE' as const }] }) }))
  }

  const resyncInterest = (byOwner: { owner: Owner; assets: Asset[] }[]) => {
    mutate(b => {
      // Remove all existing interest items
      let updated = {
        ...b,
        categories: b.categories.map(c => ({
          ...c,
          items: c.items.filter(i => !i.label.startsWith('Interest -'))
        }))
      }
      // Re-add with current amounts
      byOwner.forEach(({ owner, assets }) => {
        const catKey = owner === 'NIAMH' ? 'inc_n' : owner === 'RUPERT' ? 'inc_r' : 'inc_joint'
        assets.forEach(a => {
          const monthly = Math.round(monthlyInterest(a))
          if (monthly > 0) {
            updated = {
              ...updated,
              categories: updated.categories.map(c => c.key !== catKey ? c : {
                ...c,
                items: [...c.items, { id: uuid(), label: `Interest - ${a.label}`, amount: monthly, priority: 'NONE' as const }]
              })
            }
          }
        })
      })
      return updated
    })
  }

  const toggleItemShared = (catKey: string, itemId: string) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey ? c : { ...c, items: c.items.map(i => i.id === itemId ? { ...i, sharedContribution: !i.sharedContribution } : i) }) }))
  }

  const updateItemRenewal = (catKey: string, itemId: string, renewalDate: string) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey ? c : { ...c, items: c.items.map(i => i.id === itemId ? { ...i, renewalDate: renewalDate || undefined } : i) }) }))
  }

  const updateItemInsurance = (catKey: string, itemId: string, fields: { provider?: string; coverAmount?: number }) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey ? c : { ...c, items: c.items.map(i => i.id !== itemId ? i : {
      ...i,
      ...('provider' in fields && { insuranceProvider: fields.provider || undefined }),
      ...('coverAmount' in fields && { insuranceCoverAmount: fields.coverAmount || undefined }),
    }) }) }))
  }

  const updateItemIcon = (catKey: string, itemId: string, icon: string | undefined) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey ? c : { ...c, items: c.items.map(i => i.id === itemId ? { ...i, icon } : i) }) }))
  }

  const updateItemRecurring = (catKey: string, itemId: string, recurring: 'subscription' | 'contract' | 'none' | undefined) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey ? c : { ...c, items: c.items.map(i => i.id === itemId ? { ...i, recurring } : i) }) }))
  }

  const updateItemProperty = (catKey: string, itemId: string, propertyId: string) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey ? c : { ...c, items: c.items.map(i => i.id === itemId ? { ...i, propertyId: propertyId || undefined } : i) }) }))
  }

  /** Each person's payday. The old shared payday is split into both on the first edit. */
  const updatePayday = (owner: 'NIAMH' | 'RUPERT', payday: number | undefined) => {
    const v = payday && payday >= 1 && payday <= 31 ? Math.round(payday) : undefined
    mutate(b => ({
      ...b,
      paydayNiamh: owner === 'NIAMH' ? v : (b.paydayNiamh ?? b.payday),
      paydayRupert: owner === 'RUPERT' ? v : (b.paydayRupert ?? b.payday),
      payday: undefined,
    }))
  }

  const updateGrossIncome = (owner: Owner, gross: number | undefined) => {
    mutate(b => ({
      ...b,
      grossNiamh: owner === 'NIAMH' ? gross : b.grossNiamh,
      grossRupert: owner === 'RUPERT' ? gross : b.grossRupert,
    }))
  }

  /** Adds a home and returns its id, so a caller can select it straight away. */
  const addProperty = (label: string, owner: Owner, main?: boolean): string | undefined => {
    if (!label.trim()) return
    const id = uuid()
    mutate(b => {
      const existing = b.properties ?? []
      // The first home added is almost always the one lived in.
      const isMain = main || existing.length === 0
      const others = isMain ? existing.map(p => ({ ...p, isMainResidence: undefined })) : existing
      return { ...b, properties: [...others, { id, label: label.trim(), owner, estimatedValue: 0, isMainResidence: isMain || undefined }] }
    })
    return id
  }

  const updateProperty = (id: string, fields: Partial<Property>) => {
    mutate(b => ({
      ...b,
      properties: (b.properties ?? []).map(p => {
        // Only one main residence at a time — it's a single tax election.
        if (fields.isMainResidence && p.id !== id) return { ...p, isMainResidence: undefined }
        return p.id === id ? { ...p, ...fields } : p
      }),
    }))
  }

  const updatePropertyEnergy = (id: string, fuel: Fuel, fields: Partial<EnergyTariff>) => {
    mutate(b => ({
      ...b,
      properties: (b.properties ?? []).map(p => p.id !== id ? p : {
        ...p,
        energy: { ...p.energy, [fuel]: { ...p.energy?.[fuel], ...fields } },
      }),
    }))
  }

  const addOneOff = (fields: Omit<OneOff, 'id'>): string => {
    const id = uuid()
    mutate(b => ({ ...b, oneOffs: [...(b.oneOffs ?? []), { ...fields, id }] }))
    return id
  }

  const updateOneOff = (id: string, fields: Partial<OneOff>) => {
    mutate(b => ({ ...b, oneOffs: (b.oneOffs ?? []).map(o => o.id === id ? { ...o, ...fields } : o) }))
  }

  const setOneOffDone = (id: string, done: boolean) =>
    mutate(b => toggleOneOff(b, id, done))

  const deleteOneOff = (id: string) => {
    mutate(b => ({ ...b, oneOffs: (b.oneOffs ?? []).filter(o => o.id !== id) }))
  }

  const deleteProperty = (id: string) => {
    void savePicture(user?.uid ?? '', id, null).catch(() => window.alert('Couldn’t remove the local property picture.'))
    mutate(b => ({
      ...b,
      properties: (b.properties ?? []).filter(p => p.id !== id),
      debts: b.debts.map(d => d.propertyId === id ? { ...d, propertyId: undefined } : d),
      categories: b.categories.map(c => ({ ...c, items: c.items.map(i => i.propertyId === id ? { ...i, propertyId: undefined } : i) })),
    }))
  }

  const toggleItemAutoRenew = (catKey: string, itemId: string) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey ? c : { ...c, items: c.items.map(i => i.id === itemId ? { ...i, autoRenews: !i.autoRenews } : i) }) }))
  }

  // cache is set when there's a usable result to show; costUsd is added to the
  // running total regardless, since a refused or unparseable reply still billed.
  const recordFinancialHealthRun = (params: { cache?: FinancialHealthCache; costUsd: number }) => {
    mutate(b => ({
      ...b,
      ...(params.cache ? { financialHealth: params.cache } : {}),
      financialHealthUsage: {
        totalRuns: (b.financialHealthUsage?.totalRuns ?? 0) + 1,
        totalCostUsd: (b.financialHealthUsage?.totalCostUsd ?? 0) + params.costUsd,
      },
    }))
  }

  /**
   * Save an insurance policy: its Budget bill (created in an Insurance group
   * if it's new) and its details, in one change. Returns the bill's id.
   */
  const savePolicy = (p: {
    itemId?: string; owner: Owner; label: string
    /** Set to change the bill's monthly amount; leave out to keep it. */
    monthly?: number
    provider?: string; coverAmount?: number; renewalDate?: string; autoRenews?: boolean; propertyId?: string | null
    details?: PolicyDetails
    /** The policy sheet edits the whole record; a document read only adds what it found. */
    replaceDetails?: boolean
  }): string => {
    const id = p.itemId ?? uuid()
    mutate(b => {
      let categories = b.categories
      const exists = categories.some(c => c.items.some(i => i.id === id))
      const patch = (i: LineItem): LineItem => ({
        ...i,
        label: p.label.trim() || i.label,
        ...(p.monthly != null && { amount: Math.round(p.monthly * 100) / 100 }),
        ...(p.provider !== undefined && { insuranceProvider: p.provider || undefined }),
        ...(p.coverAmount !== undefined && { insuranceCoverAmount: p.coverAmount || undefined }),
        ...(p.renewalDate !== undefined && { renewalDate: p.renewalDate || undefined }),
        ...(p.autoRenews !== undefined && { autoRenews: p.autoRenews || undefined }),
        ...(p.propertyId !== undefined && { propertyId: p.propertyId || undefined }),
      })
      if (exists) {
        // Who pays decides the group: move the bill if the payer changed.
        const from = categories.find(c => c.items.some(i => i.id === id))!
        const item = patch(from.items.find(i => i.id === id)!)
        if (from.owner === p.owner) {
          categories = categories.map(c => c.key !== from.key ? c : { ...c, items: c.items.map(i => i.id === id ? item : i) })
        } else {
          categories = categories.map(c => c.key !== from.key ? c : { ...c, items: c.items.filter(i => i.id !== id) })
          categories = addToInsuranceGroup(categories, p.owner, item)
        }
      } else {
        const item = patch({ id, label: p.label.trim() || 'Insurance', amount: 0, priority: 'NECESSITY' })
        categories = addToInsuranceGroup(categories, p.owner, item)
      }
      const prev = b.policyDetails?.[id] ?? {}
      const merged: PolicyDetails | undefined = !p.details ? undefined : p.replaceDetails ? p.details : {
        ...prev, ...defined(p.details),
        home: p.details.home ? { ...prev.home, ...defined(p.details.home) } : prev.home,
        car: p.details.car ? { ...prev.car, ...defined(p.details.car) } : prev.car,
        life: p.details.life ? { ...prev.life, ...defined(p.details.life) } : prev.life,
      }
      const details = merged ? { ...(b.policyDetails ?? {}), [id]: merged } : b.policyDetails
      return { ...b, categories, policyDetails: details }
    })
    return id
  }

  /** Remove a policy and its bill (a sold car, a cancelled policy). */
  const removePolicy = (itemId: string) => {
    mutate(b => {
      const rest = { ...(b.policyDetails ?? {}) }
      delete rest[itemId]
      return { ...b, categories: b.categories.map(c => ({ ...c, items: c.items.filter(i => i.id !== itemId) })), policyDetails: rest }
    })
  }

  const removeItem = (catKey: string, itemId: string) => {
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey ? c : { ...c, items: c.items.filter(i => i.id !== itemId) }) }))
  }

  const renameItem = (catKey: string, itemId: string, newLabel: string) => {
    if (!newLabel.trim()) return
    mutate(b => ({ ...b, categories: b.categories.map(c => c.key !== catKey ? c : { ...c, items: c.items.map(i => i.id === itemId ? { ...i, label: newLabel.trim() } : i) }) }))
  }

  const copyForwardAssets = () => {
    const today = new Date().toISOString().slice(0, 7)
    mutate(b => {
      let updated = { ...b, savingsHistory: [...b.savingsHistory] }
      const owners: Owner[] = ['NIAMH', 'RUPERT', 'JOINT']
      owners.forEach(owner => {
        const existing = updated.savingsHistory.find(s => s.owner === owner && s.date.slice(0, 7) === today)
        if (!existing || !Array.isArray(existing.assets) || existing.assets.length === 0) {
          const prev = updated.savingsHistory
            .filter(s => s.owner === owner && s.date.slice(0, 7) < today)
            .sort((a, z) => z.date.localeCompare(a.date))[0]
          if (prev && Array.isArray(prev.assets) && prev.assets.length > 0) {
            const newSnap = { date: today, owner, assets: prev.assets.map((a: any) => ({ ...a, id: uuid() })) }
            updated = {
              ...updated,
              savingsHistory: [...updated.savingsHistory.filter(s => !(s.owner === owner && s.date.slice(0, 7) === today)), newSnap]
                .sort((a, z) => a.date.localeCompare(z.date))
            }
          }
        }
      })
      return updated
    })
  }

  const moveAssetsToLastMonth = () => {
    const todayStr = new Date().toISOString().slice(0, 7)
    const prev = new Date(); prev.setMonth(prev.getMonth() - 1)
    const prevStr = prev.toISOString().slice(0, 7)
    mutate(b => {
      const currentSnaps = b.savingsHistory.filter(s => s.date.slice(0, 7) === todayStr)
      const prevSnaps = currentSnaps.map(s => ({ ...s, date: prevStr }))
      const filtered = b.savingsHistory.filter(s => s.date.slice(0, 7) !== todayStr && s.date.slice(0, 7) !== prevStr)
      return { ...b, savingsHistory: [...filtered, ...prevSnaps].sort((a, z) => a.date.localeCompare(z.date)) }
    })
  }

  const addAsset = (owner: Owner, date: string, type: AssetType, label: string) => {
    mutate(b => {
      const snap = getOrCopySnapshot(b, owner, date)
      const updated = { ...snap, assets: [...snap.assets, { id: uuid(), type, label, amount: 0 }] }
      return { ...b, savingsHistory: [...b.savingsHistory.filter(s => !(s.owner === owner && s.date.slice(0, 7) === date.slice(0, 7))), updated].sort((a, z) => a.date.localeCompare(z.date)) }
    })
  }

  const updateAsset = (owner: Owner, date: string, assetId: string, amount: number, interestRate?: number, institution?: string, label?: string, type?: AssetType) => {
    mutate(b => {
      const snap = getOrCopySnapshot(b, owner, date)
      const updated = { ...snap, assets: snap.assets.map(a => a.id === assetId ? { ...a, amount, interestRate, institution, ...(label !== undefined && { label, ...(a.type === 'PENSION' && label.trim().toLowerCase() !== a.label.trim().toLowerCase() && { pensionHistoryNames: Array.from(new Set([...(a.pensionHistoryNames ?? []), a.label])) }) }), ...(type !== undefined && { type }) } : a) }
      return { ...b, savingsHistory: [...b.savingsHistory.filter(s => !(s.owner === owner && s.date.slice(0, 7) === date.slice(0, 7))), updated].sort((a, z) => a.date.localeCompare(z.date)) }
    })
  }

  /** Field-wise update — updateAsset's positional signature is already full. */
  const updateAssetFields = (owner: Owner, date: string, assetId: string, fields: Partial<Asset>) => {
    mutate(b => {
      const snap = getOrCopySnapshot(b, owner, date)
      const updated = { ...snap, assets: snap.assets.map(a => a.id === assetId ? { ...a, ...fields, ...(a.type === 'PENSION' && fields.label !== undefined && fields.label.trim().toLowerCase() !== a.label.trim().toLowerCase() && { pensionHistoryNames: Array.from(new Set([...(fields.pensionHistoryNames ?? a.pensionHistoryNames ?? []), a.label])) }) } : a) }
      return { ...b, savingsHistory: [...b.savingsHistory.filter(s => !(s.owner === owner && s.date.slice(0, 7) === date.slice(0, 7))), updated].sort((a, z) => a.date.localeCompare(z.date)) }
    })
  }

  const deleteAsset = (owner: Owner, date: string, assetId: string) => {
    mutate(b => {
      const snap = b.savingsHistory.find(s => s.owner === owner && s.date.slice(0, 7) === date.slice(0, 7))
      if (!snap) return b
      const updated = { ...snap, assets: snap.assets.filter(a => a.id !== assetId) }
      return { ...b, savingsHistory: [...b.savingsHistory.filter(s => !(s.owner === owner && s.date.slice(0, 7) === date.slice(0, 7))), updated].sort((a, z) => a.date.localeCompare(z.date)) }
    })
  }

  const addDebt = (owner: Owner, type: DebtType, label: string) => {
    if (!label.trim()) return
    mutate(b => ({ ...b, debts: [...b.debts, { id: uuid(), owner, type, label: label.trim(), currentBalance: 0, monthlyPayment: 0, interestRate: 0, isZeroPercent: false }] }))
  }

  const updateDebt = (id: string, fields: Partial<Debt>) => {
    mutate(b => ({ ...b, debts: b.debts.map(d => d.id === id ? { ...d, ...fields } : d) }))
  }

  /** Merges several debts into one, e.g. purchases recorded separately that sit on the same card. */
  const combineDebts = (keepId: string, removeIds: string[], fields: Partial<Debt>) => {
    mutate(b => ({
      ...b,
      debts: b.debts.filter(d => !removeIds.includes(d.id)).map(d => d.id === keepId ? { ...d, ...fields } : d),
    }))
  }

  const deleteDebt = (id: string) => {
    mutate(b => ({ ...b, debts: b.debts.filter(d => d.id !== id) }))
  }

  const setJointSplit = (jointSplit: NonNullable<BudgetData['jointSplit']>) => mutate(b => ({ ...b, jointSplit }))
  const getJsonString = () => JSON.stringify(data, null, 2)
  const previewBackup = (text?: string) => {
    const restoring = text === undefined
    const key = recoveryKey(user?.uid)
    const raw = text ?? localStorage.getItem(key)
    if (!raw) throw new Error('No recovery copy is available on this device.')
    const parsed = readBackup(raw)
    const before = currentData.current
    const after = restoring ? parsed : mergeBudgets(parsed, before)
    return {
      before, after, restoring,
      apply() {
        if (before !== currentData.current || signingOut.current || user?.uid !== auth.currentUser?.uid)
          throw new Error('Your budget changed. Review the backup again.')
        try {
          preserveBudget(localStorage, key, before)
        } catch {
          throw new Error('Couldn’t verify a recovery copy on this device. Your budget is unchanged.')
        }
        mutate(() => after)
      },
    }
  }

  const totals: Totals = calcTotals(data)
  // This month without one-offs; scheduled bills keep their full charge.
  const regularTotals: Totals = calcTotals(data, { oneOffs: false })

  // Auto-snapshot current month's spend whenever budget changes
  useEffect(() => {
    if (authLoading || cloudLoading || localLoading || !data.savedAt) return
    const today = monthKey()
    const jointRequired = totals.expJoint + totals.debtJoint + totals.savJoint
    const existing = (data.spendHistory || []).find((s: SpendSnapshot) => s.date === today)
    if (existing && existing.totalInc === totals.totalInc && existing.totalExp === totals.totalExp && existing.totalSav === totals.totalSav && existing.jointRequired === jointRequired && (existing.jointFirst === totals.joint.first || (existing.jointFirst == null && !data.jointSplit))) return
    mutate(b => {
      const snap: SpendSnapshot = { date: today, totalInc: totals.totalInc, totalExp: totals.totalExp, totalSav: totals.totalSav, jointRequired, jointFirst: totals.joint.first }
      return { ...b, spendHistory: [...(b.spendHistory || []).filter((s: SpendSnapshot) => s.date !== today), snap].sort((a, z) => a.date.localeCompare(z.date)) }
    })
  }, [data.categories, data.debts, data.oneOffs, data.jointSplit, authLoading, cloudLoading, localLoading]) // eslint-disable-line

  // Carry last month's balances into a new month as soon as the app has loaded,
  // not only when Assets is opened — otherwise on the 1st, Insights, net worth
  // and the health check all read the new month as zero savings. Waits for the
  // cloud copy so it never stamps a stale local copy as newer. Once per month
  // per session, so "These are last month's figures" can still clear the month.
  useEffect(() => {
    if (authLoading || cloudLoading || localLoading || !data.savedAt) return
    const month = new Date().toISOString().slice(0, 7)
    if (rolledForMonth.current === month) return
    rolledForMonth.current = month
    const hasCurrent = data.savingsHistory.some(s => s.date.slice(0, 7) === month && Array.isArray(s.assets) && s.assets.length > 0)
    const hasEarlier = data.savingsHistory.some(s => s.date.slice(0, 7) < month && Array.isArray(s.assets) && s.assets.length > 0)
    if (!hasCurrent && hasEarlier) copyForwardAssets()
  }, [authLoading, cloudLoading, localLoading, data.savingsHistory]) // eslint-disable-line

  return {
    data, user, authLoading, cloudLoading, localLoading, savedAt, saveStatus, retrySave, loadCloudCopy, totals, regularTotals,
    signIn, signOutUser, recordIsaAmount, updateChildcarePlan,
    updateOwnerName, updateBirthMonth, addDependant, updateDependant, renameDependant, removeDependant,
    addCategory, renameCategory, deleteCategory,
    savePayslip, savePayslipBatch, deletePayslip, updateItemPaymentSchedule, setRunwayEssential, updateItemAmount, addItem, addItemWithAmount, resyncInterest, copyForwardAssets, moveAssetsToLastMonth, removeItem, renameItem, updateItemRenewal, toggleItemAutoRenew, updateItemInsurance, toggleItemShared, updateItemProperty, recordFinancialHealthRun,
    setSalaryTracking, setSalaryEntry, updateGrossIncome, updatePayday, addProperty, updateProperty, updatePropertyEnergy, deleteProperty,
    addOneOff, updateOneOff, deleteOneOff, setOneOffDone, savePolicy, removePolicy,
    addAsset, updateAsset, updateAssetFields, deleteAsset,
    addDebt, updateDebt, deleteDebt, combineDebts, updateItemRecurring, updateItemIcon, moveItem, moveItems, applyMoves,
    getJsonString, previewBackup, setJointSplit,
  }
}
