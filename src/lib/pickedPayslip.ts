// Some mobile document providers grant temporary access to the picked file.
// Read it before resetting the input. Keep the copy in memory for review only.
export async function pickedPayslip(file: File): Promise<File> {
  if (file.size > 20 * 1024 * 1024) throw new Error('Choose a PDF up to 20 MB.')
  const unavailable = 'Budge couldn’t access this file. Download the PDF to your device, then choose it from Downloads or Files.'
  if (!file.size) throw new Error(unavailable)
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
    throw new Error('Choose a payslip in PDF format.')
  }
  const reader = new FileReader()
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(unavailable))
      reader.abort()
    }, 30000)
    reader.onloadend = () => clearTimeout(timer)
    reader.onerror = reader.onabort = () => reject(new Error(unavailable))
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer && reader.result.byteLength === file.size) resolve(reader.result)
      else reject(new Error(unavailable))
    }
    try { reader.readAsArrayBuffer(file) }
    catch { clearTimeout(timer); reject(new Error(unavailable)) }
  })
  return new File([bytes], file.name, { type: 'application/pdf', lastModified: file.lastModified })
}
