'use client'

import { useState, useEffect } from 'react'
import { people, personName, trackingEnabled, salaryCandidates, isSalary } from '@/lib/salaryTracking'
import BudgeGuide from './BudgeGuide'
import { Check, KeyRound, Plus } from 'lucide-react'
import { useApiKey } from '@/hooks/useApiKey'
import { NumberInput, MonthInput, inputClass } from './ui'
import { ageInYears, ageInMonths, paydayFor, plural } from '@/lib/models'

type BudgetHook = ReturnType<typeof import('@/hooks/useBudget').useBudget>

function NameRow({ label, value, onSave, colorClass, fallback }: { label: string; value: string; onSave: (v: string) => void; colorClass: string; fallback?: string }) {
  const shown = value.trim() || fallback || ''
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const commit = () => { if (draft.trim()) { onSave(draft.trim()); setEditing(false) } else { setDraft(value); setEditing(false) } }
  return (
    <div className="flex items-center gap-2 py-1.5 border-b border-border">
      <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${colorClass}`} />
      <span className="text-label text-muted w-[64px] shrink-0">{label}</span>
      {editing ? (
        <>
          <input
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') commit() }}
            onBlur={commit}
            aria-label={`${label} name`}
            className={`${inputClass} flex-1 min-w-0`}
            autoFocus
          />
          <button onClick={commit} aria-label="Save name" className="bg-ink text-on-ink border-0 rounded-xl w-[44px] h-[44px] cursor-pointer flex items-center justify-center shrink-0">
            <Check size={16} />
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => { setDraft(value); setEditing(true) }}
          aria-label={`${label}: ${shown}. Tap to rename`}
          className={`flex-1 min-h-[44px] text-left text-[16px] font-semibold cursor-text ${value.trim() ? '' : 'text-muted'}`}
        >
          {shown}
        </button>
      )}
    </div>
  )
}

/** Colour palettes, defined as token sets in globals.css. Stored per device, like dark mode. */
const PALETTES = [
  { id: 'classic', label: 'Classic', swatch: ['#1F1A17', '#BDB2A3', '#0F8B8D'] },
  { id: 'sun', label: 'Sunshine', swatch: ['#5B4FD9', '#FFB627', '#22B07D'] },
  { id: 'sea', label: 'Seaside', swatch: ['#16697A', '#F4A261', '#2BB39B'] },
  { id: 'berry', label: 'Berry', swatch: ['#3A2470', '#FF8FB1', '#5EE3B0'] },
] as const
type PaletteId = typeof PALETTES[number]['id']

/** A child's name, typed straight into the row; saved when you leave the field. */
function ChildName({ value, placeholder, onSave }: { value: string; placeholder: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => { setDraft(value) }, [value])
  return (
    <input
      value={draft}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => { if (draft.trim() !== value) onSave(draft) }}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      placeholder={placeholder}
      aria-label={`Name for ${value || placeholder}`}
      className="text-[16px] w-[96px] shrink-0 min-h-[44px] bg-transparent border-0 border-b border-dashed border-line-2 rounded-none px-0 outline-none text-ink placeholder:text-ink-2"
    />
  )
}

export default function SettingsScreen({ budget, onToast }: { budget: BudgetHook; onToast?: (msg: string) => void }) {
  const { data, user, updateOwnerName, getJsonString, previewBackup, updateBirthMonth, addDependant, updateDependant, renameDependant, removeDependant, updateGrossIncome, updatePayday } = budget
  const [importText, setImportText] = useState('')
  const [importResult, setImportResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [darkMode, setDarkMode] = useState(false)
  const [palette, setPalette] = useState<PaletteId>('classic')

  const { hasKey, last4, keyLength, loading: keyLoading, saveKey, removeKey } = useApiKey(user)
  const [keyDraft, setKeyDraft] = useState('')
  const [editingKey, setEditingKey] = useState(false)
  const [keyMsg, setKeyMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [savingKey, setSavingKey] = useState(false)

  const handleSaveKey = async () => {
    if (!keyDraft.trim()) return
    setSavingKey(true)
    const result = await saveKey(keyDraft.trim())
    setSavingKey(false)
    if (result.ok) {
      setKeyDraft('')
      setEditingKey(false)
      setKeyMsg({ ok: true, text: 'Key saved.' })
      setTimeout(() => setKeyMsg(null), 2500)
    } else {
      setKeyMsg({ ok: false, text: result.message ?? 'Something went wrong.' })
    }
  }
  const handleRemoveKey = async () => {
    const result = await removeKey()
    setKeyMsg({ ok: result.ok, text: result.ok ? 'Key removed.' : (result.message ?? 'Something went wrong.') })
    if (result.ok) setTimeout(() => setKeyMsg(null), 2500)
  }

  useEffect(() => {
    const saved = localStorage.getItem('budge-dark-mode')
    if (saved === 'true') { setDarkMode(true); document.documentElement.setAttribute('data-theme', 'dark') }
    try {
      const p = localStorage.getItem('budge-palette')
      if (p && PALETTES.some(x => x.id === p)) setPalette(p as PaletteId)
    } catch {}
  }, [])

  const choosePalette = (id: PaletteId) => {
    setPalette(id)
    if (id === 'classic') document.documentElement.removeAttribute('data-palette')
    else document.documentElement.setAttribute('data-palette', id)
    try { localStorage.setItem('budge-palette', id) } catch {}
  }

  const toggleDarkMode = () => {
    const next = !darkMode
    setDarkMode(next)
    document.documentElement.setAttribute('data-theme', next ? 'dark' : '')
    localStorage.setItem('budge-dark-mode', String(next))
  }

  const [preview, setPreview] = useState<ReturnType<typeof previewBackup> | null>(null)
  const showPreview = (text?: string) => {
    setImportResult(null)
    setPreview(null)
    try { setPreview(previewBackup(text)) }
    catch (error) { setImportResult({ ok: false, text: error instanceof Error ? error.message : 'Couldn’t read the backup.' }) }
  }
  const applyPreview = () => {
    if (!preview) return
    try {
      preview.apply()
      setImportText('')
      setImportResult({ ok: true, text: 'Budget updated. The previous version is available on this device until the next import, restore or sign-out.' })
    } catch (error) {
      setImportResult({ ok: false, text: error instanceof Error ? error.message : 'Couldn’t restore this backup.' })
    }
    setPreview(null)
  }

  const handleExport = () => {
    const json = getJsonString()
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `budge-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    setImportResult({ ok: true, text: 'Backup downloaded.' })
  }

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    setPreview(null)
    reader.onload = () => showPreview(String(reader.result))
    reader.onerror = () => setImportResult({ ok: false, text: 'Couldn’t read the selected file.' })
    reader.readAsText(file)
    e.target.value = ''
  }

  return (
    <div className="h-full overflow-y-auto px-5 pt-2 pb-[calc(32px+env(safe-area-inset-bottom))]">
      <h1 className="text-[30px] leading-[36px] font-semibold tracking-[-0.02em] mt-0 mb-4">Settings</h1>
      <BudgeGuide />
      <div className="lg:columns-2 lg:gap-5 [&>*]:break-inside-avoid">

      <div className="card py-1 px-4 mb-3">
        <div className="text-label font-semibold uppercase tracking-label text-muted py-2.5 pb-1">Person Names</div>
        <NameRow label="Person 1" value={data.nameNiamh} colorClass="bg-niamh" onSave={v => updateOwnerName('NIAMH', v)} />
        <NameRow label="Person 2" value={data.nameRupert} colorClass="bg-rupert" onSave={v => updateOwnerName('RUPERT', v)} />
        <NameRow label="Joint"    value={data.nameJoint}  colorClass="bg-joint"  fallback="Joint account" onSave={v => updateOwnerName('JOINT', v)} />
        <p className="text-xs text-muted my-2">
          These names appear throughout Budge. Sign in to sync them across devices.
        </p>
      </div>

      <section className="card py-3 px-4 mb-3">
        <h2 className="text-body m-0">Salary tracking</h2>
        <p className="text-label text-muted my-1">Show payslips and the £100k tax forecast for each person. Switching off keeps their budget and saved records.</p>
        {people.map(owner => {
          const enabled = trackingEnabled(data, owner)
          const choices = salaryCandidates(data, owner)
          const name = personName(data, owner)
          return <div key={owner} className="border-t border-line">
            <label className="flex items-center justify-between min-h-[48px] gap-2 font-semibold">
              {name}
              <input type="checkbox" role="switch" aria-label={name + ' salary tracking'} checked={enabled}
                className="w-10 h-6 rounded-full appearance-none bg-muted checked:bg-ink p-1 cursor-pointer before:block before:rounded-full before:bg-bg before:w-4 before:h-4 checked:before:translate-x-4"
                onChange={e => budget.setSalaryTracking(owner, e.target.checked)} />
            </label>
            {enabled && (choices.length ? <details open={!choices.some(({item}) => isSalary(item))}>
              <summary className="min-h-[44px] py-2 text-label cursor-pointer">Choose salary entries</summary>
              {choices.map(({catKey, item}) => <label key={catKey + ':' + item.id} className="flex gap-2 items-center min-h-[44px]">
                <input type="checkbox" checked={isSalary(item)} onChange={e => budget.setSalaryEntry(catKey, item.id, e.target.checked)} />
                {item.label}
              </label>)}
            </details> : <p className="text-label">Add a salary under personal income in Budget.</p>)}
          </div>
        })}
      </section>

      <div className="card py-1 px-4 mb-3">
        <div className="text-label font-semibold uppercase tracking-label text-muted py-2.5 pb-1">Household</div>

        {([
          { owner: 'NIAMH' as const, label: data.nameNiamh || 'Person 1', value: data.bornNiamh, colour: 'bg-niamh' },
          { owner: 'RUPERT' as const, label: data.nameRupert || 'Person 2', value: data.bornRupert, colour: 'bg-rupert' },
        ]).map(p => (
          <div key={p.owner} className="flex items-center gap-2 py-2.5 border-b border-border">
            <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${p.colour}`} />
            <span className="text-body w-[96px] shrink-0 truncate">{p.label}</span>
            <div className="flex-1 min-w-0">
              <MonthInput value={p.value} onChange={v => updateBirthMonth(p.owner, v)} ariaLabel={`${p.label} born`} />
            </div>
            <span className="text-label text-muted tabular-nums shrink-0 w-9 text-right">{p.value ? `${ageInYears(p.value)}y` : ''}</span>
          </div>
        ))}

        {([
          { owner: 'NIAMH' as const, label: data.nameNiamh || 'Person 1', value: data.grossNiamh, colour: 'bg-niamh' },
          { owner: 'RUPERT' as const, label: data.nameRupert || 'Person 2', value: data.grossRupert, colour: 'bg-rupert' },
        ]).map(p => (
          <div key={`gross-${p.owner}`} className="flex items-center gap-2 py-2.5 border-b border-border">
            <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${p.colour}`} />
            <span className="text-body flex-1 min-w-0 truncate">{p.label}&apos;s gross salary</span>
            <label className="flex items-center gap-1.5 shrink-0 w-[140px] border border-line-2 rounded-xl bg-panel px-3 min-h-[44px] focus-within:border-ink">
              <span className="text-[16px] text-muted" aria-hidden="true">£</span>
              <NumberInput value={p.value} placeholder="per year" onChange={v => updateGrossIncome(p.owner, v)} ariaLabel={`${p.label} gross annual salary`} className="flex-1 min-w-0 text-[16px] bg-transparent border-0 outline-none text-right num focus-visible:!outline-none" />
            </label>
          </div>
        ))}

        {([
          { owner: 'NIAMH' as const, label: data.nameNiamh || 'Person 1', colour: 'bg-niamh' },
          { owner: 'RUPERT' as const, label: data.nameRupert || 'Person 2', colour: 'bg-rupert' },
        ]).map(p => (
          <div key={`payday-${p.owner}`} className="flex items-center gap-2 py-2.5 border-b border-border">
            <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${p.colour}`} />
            <span className="text-body flex-1 min-w-0 truncate">{p.label}&apos;s payday</span>
            <NumberInput
              value={paydayFor(data, p.owner)}
              placeholder="Day, e.g. 25"
              onChange={v => updatePayday(p.owner, v)}
              ariaLabel={`${p.label}'s payday, day of the month`}
              className={`${inputClass} w-[140px] shrink-0 text-right num`}
            />
          </div>
        ))}

        {(data.dependants ?? []).map((d, i) => {
          const months = ageInMonths(d.born)
          return (
            <div key={d.id} className="flex items-center gap-2 py-2.5 border-b border-border">
              <div className="w-2.5 h-2.5 rounded-full shrink-0 bg-joint" />
              <ChildName
                value={d.name ?? ''}
                placeholder={`Child ${i + 1}`}
                onSave={name => renameDependant(d.id, name)}
              />
              <div className="flex-1 min-w-0">
                <MonthInput value={d.born} onChange={v => updateDependant(d.id, v)} ariaLabel={`${d.name || `Child ${i + 1}`} born`} />
              </div>
              <span className="text-label text-muted tabular-nums shrink-0 w-9 text-right">
                {months == null ? '' : months < 24 ? `${months}m` : `${Math.floor(months / 12)}y`}
              </span>
              <button
                onClick={() => removeDependant(d.id)}
                aria-label={`Remove ${d.name || `child ${i + 1}`}`}
                className="bg-transparent border-0 cursor-pointer text-muted text-sm shrink-0 w-[44px] h-[44px] -my-2 -mr-2 flex items-center justify-center"
              >
                ✕
              </button>
            </div>
          )
        })}

        <button
          onClick={addDependant}
          className="flex items-center gap-1.5 mt-1 bg-transparent border-0 cursor-pointer text-ink-2 text-body min-h-[44px] px-0"
        >
          <Plus size={16} /> Add a child
        </button>

        <p className="text-xs text-muted my-2 leading-relaxed">
          Used only by the financial health check, so it can compare you against households at
          the same stage rather than generic guidance. Birth months are stored, so ages stay current.
          Gross salary is optional — it lets pension contributions be measured against the 8%
          minimum properly, and flags the child benefit tax charge, which take-home pay alone can&apos;t.
        </p>
      </div>

      <div className="card py-1 px-4 mb-3">
        <div className="text-label font-semibold uppercase tracking-label text-muted py-2.5 pb-1">Appearance</div>
        <div className="flex justify-between items-center py-2.5 min-h-[56px]">
          <span className="text-body">Dark mode</span>
          <button
            onClick={toggleDarkMode}
            role="switch"
            aria-checked={darkMode}
            aria-label="Dark mode"
            className={`hit-44 w-[51px] h-[31px] rounded-full border-0 cursor-pointer relative transition-colors duration-200 ${darkMode ? 'bg-ink' : 'bg-fill-2'}`}
          >
            <span
              className="absolute top-[2px] w-[27px] h-[27px] rounded-full bg-panel shadow transition-[left] duration-200"
              style={{ left: darkMode ? 22 : 2 }}
            />
          </button>
        </div>
        <div className="py-2.5 border-t border-border">
          <span className="text-body">Colours</span>
          <div className="grid grid-cols-4 gap-2 mt-2" role="radiogroup" aria-label="Colours">
            {PALETTES.map(p => (
              <button
                key={p.id}
                role="radio"
                aria-checked={palette === p.id}
                onClick={() => choosePalette(p.id)}
                className={`flex flex-col items-center gap-1.5 rounded-xl py-2.5 min-h-[64px] cursor-pointer border-[1.5px] ${palette === p.id ? 'border-ink bg-fill' : 'border-transparent'}`}
              >
                <span className="flex" aria-hidden="true">
                  {p.swatch.map((c, i) => (
                    <span key={c} className="w-4 h-4 rounded-full ring-2 ring-[var(--panel)]" style={{ background: c, marginLeft: i ? -5 : 0 }} />
                  ))}
                </span>
                <span className={`text-caption ${palette === p.id ? 'text-ink font-semibold' : 'text-muted'}`}>{p.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="card py-1 px-4 mb-3">
        <div className="text-label font-semibold uppercase tracking-label text-muted py-2.5 pb-1">Export / Import</div>
        <p className="life-note">Downloads contain private financial details. Keep the file secure. You can preview an upload before changing your budget.</p>
        <button
          onClick={handleExport}
          className="w-full mt-2 bg-ink text-on-ink border-0 rounded-xl min-h-[48px] px-4 cursor-pointer text-body font-semibold"
        >
          Download backup (.json)
        </button>
        <div className="mt-2.5">
          <label className="flex items-center justify-center w-full bg-transparent text-ink border border-line-2 rounded-xl min-h-[48px] px-4 cursor-pointer text-body font-semibold">
            Upload backup (.json)
            <input type="file" accept=".json" onChange={handleFileUpload} className="hidden" />
          </label>
        </div>
        <div className="mt-2.5">
          <div className="text-label text-muted mb-1.5">Or paste a backup here</div>
          <textarea
            value={importText}
            aria-label="Paste backup text" onChange={e => { setImportText(e.target.value); setPreview(null) }}
            placeholder="Paste backup text"
            className={`${inputClass} w-full h-24 resize-y py-2.5 text-[14px]`}
          />
          <button
            onClick={() => showPreview(importText)}
            disabled={!importText.trim()}
            className={`w-full mt-2 border-0 rounded-xl min-h-[48px] px-4 text-body font-semibold text-on-ink ${importText.trim() ? 'bg-ink cursor-pointer' : 'bg-fill-2 text-muted cursor-default'}`}
          >
            Preview backup
          </button>
        </div>
        <button className="w-full min-h-[44px] text-label underline" onClick={() => showPreview()}>Review previous version</button>
        {preview && <section aria-label="Backup preview" aria-live="polite" className="bg-fill rounded-xl p-3 mb-3">
          <h2 className="text-body font-semibold">{preview.restoring ? 'Restore previous version' : 'Review backup'}</h2>
          <p className="text-label my-2">{preview.restoring ? 'Restore the entire saved copy.' : 'Replace the budget and settings. Keep existing history and payslips on matching items where the backup has no record for that month.'}</p>
          <table className="w-full text-label num">
            <thead><tr><th className="text-left">Records</th><th>Now</th><th>After</th></tr></thead>
            <tbody>{(['categories', 'debts', 'properties', 'oneOffs', 'savingsHistory', 'spendHistory'] as const).map((key, i) =>
              <tr key={key}><th className="text-left font-normal">{['Categories', 'Debts', 'Properties', 'One-offs', 'Savings history', 'Spending history'][i]}</th>
                <td className="text-center">{preview.before[key]?.length ?? 0}</td><td className="text-center">{preview.after[key]?.length ?? 0}</td></tr>)}</tbody>
          </table>
          <p className="text-label my-2">The current budget will become your only recovery copy on this device. Signing out clears it.{user && ' Changes will sync to your account.'}</p>
          <button onClick={applyPreview} className="w-full min-h-[48px] rounded-xl bg-ink text-on-ink font-semibold">{preview.restoring ? 'Restore this version' : 'Import this backup'}</button>
          <button className="w-full min-h-[44px]" onClick={() => setPreview(null)}>Cancel</button>
        </section>}
        {importResult && (
          <div role="status" className={`mt-2 text-body px-2.5 py-1.5 rounded-lg ${importResult.ok ? 'text-positive bg-income-bg' : 'text-negative bg-expense-bg'}`}>
            {importResult.text}
          </div>
        )}
      </div>

      <div className="card px-4 py-3 mb-3">
        <div className="text-label font-semibold uppercase tracking-label text-muted mb-2 flex items-center gap-1.5">
          <KeyRound size={12} /> AI Financial Health Check
        </div>
        {!user ? (
          <p className="text-body text-muted m-0 leading-relaxed">
            Sign in to add your own Anthropic API key. It's tied to your Google account — anyone else who opens this
            app needs to add their own key too, so the check only ever runs (and is only ever billed) against the
            person who's using it.
          </p>
        ) : keyLoading ? (
          <p className="text-body text-muted m-0">Checking…</p>
        ) : hasKey && !editingKey ? (
          <>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium tabular-nums">•••• {last4}</span>
              <div className="flex gap-1.5">
                <button
                  onClick={() => { setKeyDraft(''); setEditingKey(true) }}
                  className="text-body bg-transparent border border-line-2 rounded-xl px-3.5 min-h-[44px] cursor-pointer"
                >
                  Replace
                </button>
                <button
                  onClick={handleRemoveKey}
                  className="text-body bg-transparent text-negative border border-negative rounded-xl px-3.5 min-h-[44px] cursor-pointer"
                >
                  Remove
                </button>
              </div>
            </div>
            <p className="text-label text-muted mt-2 mb-0 leading-relaxed">
              {plural(keyLength ?? 0, 'character')}. Used only for the financial health check on Insights, and only for your own account.
              {keyLength != null && keyLength < 90 && (
                <span className="text-negative"> An Anthropic key is normally ~108 characters, so this one looks truncated — try copying it again.</span>
              )}
            </p>
          </>
        ) : (
          <>
            <input
              type="password"
              value={keyDraft}
              onChange={e => setKeyDraft(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleSaveKey() }}
              placeholder="sk-ant-..."
              // Mobile keyboards will happily capitalise or autocorrect a
              // pasted key and silently break it.
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className={`${inputClass} w-full font-mono text-body`}
            />
            <div className="flex gap-1.5 mt-2">
              <button
                onClick={handleSaveKey}
                disabled={!keyDraft.trim() || savingKey}
                className={`flex-1 border-0 rounded-xl min-h-[48px] text-body font-semibold text-on-ink ${keyDraft.trim() && !savingKey ? 'bg-ink cursor-pointer' : 'bg-fill-2 text-muted cursor-default'}`}
              >
                {savingKey ? 'Saving…' : 'Save key'}
              </button>
              {hasKey && (
                <button
                  onClick={() => setEditingKey(false)}
                  className="px-4 bg-transparent border border-line-2 rounded-xl min-h-[48px] text-body cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
            <p className="text-label text-muted mt-2 mb-0 leading-relaxed">
              From <span className="font-mono">console.anthropic.com</span> — stored against your account, never
              shared with anyone else who signs into this app, and never included in your JSON backup.
            </p>
          </>
        )}
        {keyMsg && (
          <div className={`mt-2 text-body px-2.5 py-1.5 rounded-lg leading-relaxed ${keyMsg.ok ? 'text-positive bg-income-bg' : 'text-negative bg-expense-bg'}`}>
            {keyMsg.text}
          </div>
        )}
      </div>

      <div className="card px-4 py-3 mb-3">
        <div className="text-label font-semibold uppercase tracking-label text-muted mb-2">About</div>
        <p className="text-body text-muted m-0 leading-relaxed">
          Budge syncs your household budget across devices in real time via Firebase. Sign in with Google to enable sync.
        </p>
      </div>
      </div>
    </div>
  )
}
