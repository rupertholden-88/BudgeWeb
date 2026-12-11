import { payslipPayMonth } from './childcareIncome'
import { readPayLines, readWithLocalAI, type LocalModel } from './localPayslip'
import type { Payslip } from './payslip'
import { readPayslipPdf } from './readPayslipPdf'

export async function readPayslipImport(file: File, model: LocalModel | undefined, report: (message: string) => void, forceOcr = false) {
  let usedOcr = false
  const read = (force: boolean) => readPayslipPdf(file, message => {
    usedOcr = true
    report(message)
  }, force).then(text => text.slice(0, 24000))
  function parse(text: string): Payslip {
    return { ...readPayLines(text), month: payslipPayMonth(text) }
  }
  let text = await read(forceOcr)
  let slip = parse(text)
  if (!usedOcr && (!slip.month || slip.amounts.net == null)) {
    report('Checking the page with OCR…')
    const recognised = await read(true).catch(() => '')
    const retry = parse(recognised)
    slip = { month: slip.month || retry.month, amounts: { ...retry.amounts, ...slip.amounts } }
    if (recognised) text += '\n\nOCR text\n' + recognised
  }
  if (model && text && (!slip.month || slip.amounts.net == null || Object.keys(slip.amounts).length < 3)) {
    const inferred = await readWithLocalAI(model, text).catch(() => null)
    if (inferred) slip.amounts = { ...inferred.amounts, ...slip.amounts }
  }
  return { text, slip }
}
