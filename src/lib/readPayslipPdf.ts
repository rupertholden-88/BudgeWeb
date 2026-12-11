// The file bytes, page images and recognised text stay in the browser.
export async function readPayslipPdf(file: File, report: (message: string) => void, forceOcr = false) {
  if (!file.size || file.size > 20 * 1024 * 1024) throw new Error('Choose a PDF up to 20 MB.')
  const pdfjs = await import('pdfjs-dist')
  const assets = new URL('/payslip-reader/', window.location.origin)
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', assets).href
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false })
  let ocr: Awaited<ReturnType<typeof import('tesseract.js').createWorker>> | undefined
  try {
    const pdf = await task.promise
    if (pdf.numPages > 6) throw new Error('Choose one payslip PDF, up to six pages.')
    const pages: string[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const content = await page.getTextContent()
      const items = content.items.flatMap(item => 'str' in item && item.str.trim() ? [item] : [])
      if (!forceOcr && items.map(i => i.str).join('').length > 45) {
        const rows = new Map<number, typeof items>()
        for (const item of items) {
          const y = item.transform[5]
          const row = Array.from(rows.keys()).find(key => Math.abs(key - y) < 2) ?? y
          rows.set(row, [...(rows.get(row) ?? []), item])
        }
        pages.push(Array.from(rows).sort(([a], [b]) => b - a).map(([, row]) =>
          row.sort((a,b) => a.transform[4] - b.transform[4]).map(i => i.str).join(' ')).join('\n'))
        continue
      }
      report('Reading scan with OCR on this device…')
      if (!ocr) {
        const { createWorker } = await import('tesseract.js')
        ocr = await createWorker('eng', 1, {
          workerPath: new URL('ocr.worker.js', assets).href,
          corePath: new URL('tesseract-core-lstm.wasm.js', assets).href,
          langPath: assets.href,
          cacheMethod: 'none',
        })
      }
      const size = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: Math.min(3, 2300 / Math.max(size.width, size.height)) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('This browser could not render the PDF.')
      await page.render({ canvasContext: context, viewport }).promise
      pages.push((await ocr.recognize(canvas)).data.text)
      canvas.width = canvas.height = 0
    }
    return pages.join('\n').trim()
  } finally {
    await Promise.allSettled([task.destroy(), ocr?.terminate()])
  }
}
