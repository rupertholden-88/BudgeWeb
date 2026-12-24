'use client'

import { useEffect, useState } from 'react'
import { ImagePlus, Pencil } from 'lucide-react'
import { loadPicture, preparePicture, savePicture, type Picture } from '@/lib/propertyPicture'
import { Sheet } from './BudgetScreen'
import { ConfirmDelete } from './ui'

function Artwork({ picture, label, compact }: { picture: Picture; label: string; compact?: boolean }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const src = URL.createObjectURL(new Blob([picture.image], { type: 'image/jpeg' }))
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [picture.image])
  if (compact) return <div className="picture-mat aspect-[3/4]">
    {url && <img src={url} alt={label} className="w-full h-full object-cover" style={{ objectPosition: picture.position + '% ' + picture.position + '%' }} />}
  </div>
  return <div className={`relative grid place-items-center overflow-hidden rounded-[18px] aspect-[3/2] ${picture.fit ? 'p-2.5 picture-mat' : 'bg-fill'}`}>
    {url && <img src={url} alt={label}
      className={picture.fit ? 'absolute object-contain shadow-[0_2px_8px_#47351e26,0_0_0_1px_#47351e12]' : 'absolute inset-0 w-full h-full object-cover'}
      style={picture.fit ? {
        aspectRatio: picture.ratio, maxWidth: 'calc(100% - 20px)', maxHeight: 'calc(100% - 20px)',
        ...(picture.ratio >= 1.5 ? { width: '100%' } : { height: '100%' }),
      } : { objectPosition: picture.position + '% ' + picture.position + '%' }} />}
  </div>
}

export default function PropertyPicture({ uid, id, label, expanded, onExpand }: {
  uid: string; id: string; label: string; expanded: boolean; onExpand: () => void
}) {
  const [saved, setSaved] = useState<Picture | null>(null)
  const [draft, setDraft] = useState<Picture | null>(null)
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    loadPicture(uid, id).then(result => {
      if (active) setSaved(result ?? null)
    }).catch(() => {
      if (active) setError('Couldn’t access saved pictures on this device.')
    }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [uid, id])

  function close() {
    setEditing(false)
    setDraft(null)
    setError('')
  }
  async function choose(file: File, input: HTMLInputElement) {
    setBusy(true)
    setError('')
    try { setDraft(await preparePicture(file)) }
    catch (err) { setError(err instanceof Error ? err.message : 'Choose another picture.') }
    finally { setBusy(false); input.value = '' }
  }
  async function commit(next: Picture | null) {
    setBusy(true)
    setRemoving(false)
    try {
      await savePicture(uid, id, next)
      setSaved(next)
      close()
    } catch { setError('Couldn’t update this picture. Check that your browser allows storage and has space available.') }
    finally { setBusy(false) }
  }

  return <div className={expanded ? 'col-span-full row-start-2' : 'min-w-0'}>
    <button type="button" disabled={busy}
      className={`relative flex w-full items-center justify-center gap-2 overflow-hidden text-ink ${expanded ? 'min-h-[44px] rounded-[18px]' : 'aspect-[3/4] rounded-xl flex-col'} ${saved ? '' : 'bg-fill text-caption font-semibold'}`}
      aria-label={(!saved ? 'Add picture for ' : expanded ? 'Edit picture for ' : 'Show full picture for ') + label}
      onClick={() => {
        if (saved && !expanded) return onExpand()
        setDraft(saved)
        setEditing(true)
      }}>
      {saved ? <>
        <div className="w-full"><Artwork picture={saved} label={label} compact={!expanded} /></div>
        {expanded && <span className="absolute bottom-2 right-2 grid place-items-center size-[44px] rounded-full bg-panel text-ink shadow-sm"><Pencil size={16} /></span>}
      </> : <><ImagePlus size={expanded ? 17 : 24} strokeWidth={1.5} /><span className="leading-tight">Add picture</span></>}
    </button>
    {!editing && error && <p role="alert">{error}</p>}
    {editing && <Sheet title="Property picture" onClose={close}>
      <h2 className="life-title break-words">{label}</h2>
      <p className="text-label text-muted mb-4">Choose a photo or watercolour for this property. It stays in this browser, outside sync and backups. Signing out or clearing site data removes it.</p>
      {draft && <>
        <Artwork picture={draft} label={label} />
        <div className="seg grid-cols-2 my-3 [&>button]:min-h-[44px]" role="group" aria-label="Picture framing">
          <button aria-pressed={draft.fit} onClick={() => setDraft({ ...draft, fit: true })}>Full picture</button>
          <button aria-pressed={!draft.fit} onClick={() => setDraft({ ...draft, fit: false })}>Fill frame</button>
        </div>
        {!draft.fit && Math.abs(draft.ratio - 1.5) > 0.01 && <label className="block text-label">
          {draft.ratio < 1.5 ? 'Move crop up or down' : 'Move crop left or right'}
          <input type="range" className="block w-full h-11 accent-ink" value={draft.position} onChange={e => setDraft({ ...draft, position: Number(e.target.value) })} />
        </label>}
      </>}
      <label className="flex items-center justify-center gap-2 rounded-xl bg-fill min-h-[48px] cursor-pointer font-semibold focus-within:ring-2">
        <ImagePlus size={18} /> {draft ? 'Choose another picture' : 'Choose photo or artwork'}
        <input type="file" className="sr-only" accept="image/*" disabled={busy}
          onChange={e => { const file = e.currentTarget.files?.[0]; if (file) void choose(file, e.currentTarget) }} />
      </label>
      {busy && <p role="status">Updating picture…</p>}
      {error && <p role="alert" className="text-label">{error}</p>}
      {draft && <button className="w-full mt-3 min-h-[48px] bg-ink text-on-ink font-semibold rounded-xl disabled:opacity-50" disabled={busy} onClick={() => void commit(draft)}>Save picture</button>}
      {saved && <button className="w-full min-h-[48px] underline text-label" disabled={busy} onClick={() => setRemoving(true)}>Remove picture</button>}
      {removing && <ConfirmDelete title="Remove this picture?" label={label} detail="This removes the picture from this property card on this device. Your original file stays in your library." confirmLabel="Remove" onCancel={() => setRemoving(false)} onConfirm={() => void commit(null)} />}
    </Sheet>}
  </div>
}
