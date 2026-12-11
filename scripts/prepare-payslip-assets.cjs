const { copyFileSync, mkdirSync } = require('node:fs')
const { join } = require('node:path')
const target = join(__dirname, '../public/payslip-reader')
mkdirSync(target, { recursive: true })
for (const [source, name] of [
  ['pdfjs-dist/build/pdf.worker.min.mjs', 'pdf.worker.min.mjs'],
  ['tesseract.js/dist/worker.min.js', 'ocr.worker.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
]) copyFileSync(require.resolve(source), join(target, name))
