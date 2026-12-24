import { openDB, type DBSchema } from 'idb'

export type Picture = { image: ArrayBuffer; ratio: number; fit: boolean; position: number }
interface Pictures extends DBSchema {
  pictures: { key: [string, string]; value: Picture }
}

// Images stay out of both the budget document and its exported backups.
async function database() {
  return openDB<Pictures>('budge-property-pictures', 1, {
    upgrade(db) { db.createObjectStore('pictures') },
  })
}

export async function loadPicture(uid: string, propertyId: string) {
  const db = await database()
  try { return await db.get('pictures', [uid, propertyId]) }
  finally { db.close() }
}

export async function savePicture(uid: string, propertyId: string, picture: Picture | null) {
  const db = await database()
  try {
    if (picture) await db.put('pictures', picture, [uid, propertyId])
    else await db.delete('pictures', [uid, propertyId])
  } finally { db.close() }
}

export async function clearPictures(uid: string) {
  const db = await database()
  try { await db.delete('pictures', IDBKeyRange.bound([uid], [uid, []])) }
  finally { db.close() }
}

// Re-encode only the pixels. Discard the original file, name and GPS metadata.
export async function preparePicture(file: File): Promise<Picture> {
  if (!file.size || file.size > 25 * 1024 * 1024) throw Error('Choose a picture up to 25 MB.')
  if (!/^image\/(jpeg|png|webp|heic|heif|avif)$/i.test(file.type)) throw Error('Choose a photo or artwork saved as an image.')
  const url = URL.createObjectURL(file)
  const canvas = document.createElement('canvas')
  try {
    const source = new Image()
    source.src = url
    await source.decode()
    const scale = Math.min(1, 1600 / Math.max(source.naturalWidth, source.naturalHeight))
    canvas.width = Math.max(1, Math.round(source.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(source.naturalHeight * scale))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fbf5eb'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
    const image = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(), 'image/jpeg', 0.9))
    return { image: await image.arrayBuffer(), ratio: canvas.width / canvas.height, fit: canvas.height >= canvas.width, position: 50 }
  } catch { throw Error('Couldn’t open this picture. Try a JPEG or PNG saved on this device.') }
  finally { URL.revokeObjectURL(url); canvas.width = canvas.height = 0 }
}
