import { payslipPayMonth, payslipTaxFields, toPence } from './childcareIncome'
import { readPayLines, readPeriodTaxablePay, readWithLocalAI, type LocalModel } from './localPayslip'
import type { Payslip } from './payslip'
import { readPayslipPdf } from './readPayslipPdf'

export function enrichPayslipTaxMeta(text: string, slip: Payslip): Payslip {
  const tax = payslipTaxFields(text)
  const ytdPence = tax.amount ? toPence(tax.amount) : null
  const taxableYtd = ytdPence != null ? ytdPence / 100 : slip.taxableYtd
  const payDate = tax.date || slip.payDate
  const taxablePay = readPeriodTaxablePay(text, slip.amounts.net) ?? slip.taxablePay
  return {
    ...slip,
    ...(payDate && { payDate }),
    ...(taxablePay != null && { taxablePay }),
    ...(taxableYtd != null && { taxableYtd }),
  }
}

export async function readPayslipImport(file: File, model: LocalModel | undefined, report: (message: string) => void, forceOcr = false) {
  let usedOcr = false
  const read = (force: boolean) => readPayslipPdf(file, message => {
    usedOcr = true
    report(message)
  }, force).then(text => text.slice(0, 24000))
  function parse(text: string): Payslip {
    const base = { ...readPayLines(text), month: payslipPayMonth(text) }
    return enrichPayslipTaxMeta(text, base)
  }
  let text = await read(forceOcr)
  let slip = parse(text)
  if (!usedOcr && (!slip.month || slip.amounts.net == null)) {
    report('Checking the page with OCR…')
    const recognised = await read(true).catch(() => '')
    const retry = parse(recognised)
    slip = {
      ...retry,
      ...slip,
      month: slip.month || retry.month,
      payDate: slip.payDate || retry.payDate,
      taxablePay: slip.taxablePay ?? retry.taxablePay,
      taxableYtd: slip.taxableYtd ?? retry.taxableYtd,
      amounts: { ...retry.amounts, ...slip.amounts },
    }
    if (recognised) text += '\n\nOCR text\n' + recognised
  }
  if (model && text && (!slip.month || slip.amounts.net == null || Object.keys(slip.amounts).length < 3)) {
    const inferred = await readWithLocalAI(model, text).catch(() => null)
    if (inferred) {
      const safeAmounts = { ...inferred.amounts }
      const net = slip.amounts.net ?? safeAmounts.net
      if (safeAmounts.gross != null && net != null && safeAmounts.gross < net && (slip.amounts.tax ?? safeAmounts.tax ?? 0) >= 0) {
        delete safeAmounts.gross
      }
      slip.amounts = { ...safeAmounts, ...slip.amounts }
    }
  }
  return { text, slip }
}
