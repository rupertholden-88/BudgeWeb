const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

const modules = {}
function load(name) {
  if (modules[name]) return modules[name]
  const compiled = ts.transpileModule(fs.readFileSync('src/lib/' + name + '.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  })
  const exports = {}
  new Function('exports', 'require', compiled.outputText)(exports, path => {
    if (path.startsWith('./')) return load(path.slice(2))
    return require(path)
  })
  return modules[name] = exports
}

const { readPayLines } = load('localPayslip')
const { payslipPayMonth } = load('childcareIncome')
const { enrichPayslipTaxMeta, readPayslipImport } = load('readPayslipImport')
const { salaryForecast } = load('salaryTracking')
const { defaultBudgetData } = load('models')
const { sortedPayslips } = load('payslipHistory')

const mergedDecember = [
  'Payslip Date 25 December 2026',
  'Payroll Code 000001',
  'Tax Code 1257L',
  'Name Alex Example',
  'NI Number QQ123456C',
  'Example Trading',
  'Company PAYE Reference 000/XX00000',
  'Limited',
  'Payments Deductions',
  'Salary £5,000.00 PAYE Tax -£700.10',
  'Sal Sac: Workplace Nursery -£600.00 National Insurance -£250.25',
  'BONUS PROFIT POINT £400.00',
  'Pension Contribution -£250.00',
  'Total Deductions £950.35',
  'Total Payments £4,550.00 NET PAYMENT £3,599.65',
  'Benefits (included in tax calculation) This Period Totals',
  'PMI £100.00 Gross Pay £4,550.00',
  'Taxable Pay £4,650.00',
  'Tax Paid £700.10',
  'Employee Pension Contribution £250.00',
  'Employer Pension Contribution £200.00',
  'Total Benefits £100.00',
  'Mailing Address Year To Date Totals',
  '1 Example Road Previous Employment Taxable Pay £0.00',
  'Exampletown Previous Employment Tax Paid £0.00',
  'Exampleshire Gross Pay YTD £40,000.00',
  'AA1 1AA Taxable Pay YTD £40,900.00',
  'United Kingdom Tax Paid £6,100.00',
  'Employee National Insurance YTD £2,200.00',
  'Benefits YTD £900.00',
  'Net Pay YTD £31,700.00',
].join('\n')

function parseImport(text) {
  return enrichPayslipTaxMeta(text, { ...readPayLines(text), month: payslipPayMonth(text) })
}

function gbp(n) {
  return '£' + n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function pdfEscape(s) {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').replace(/£/g, '\\243')
}

function twoColumnPdf(left, right) {
  const cmds = ['BT /F1 9 Tf']
  const draw = (items, x) => items.forEach((line, i) => {
    if (!line) return
    cmds.push(`1 0 0 1 ${x} ${750 - i * 14} Tm (${pdfEscape(line)}) Tj`)
  })
  draw(left, 36)
  draw(right, 318)
  cmds.push('ET')
  const stream = cmds.join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
  ]
  let pdf = '%PDF-1.4\n'
  let xref = 'xref\n0 6\n0000000000 65535 f \n'
  for (const [i, body] of objects.entries()) {
    xref += String(Buffer.byteLength(pdf, 'latin1')).padStart(10, '0') + ' 00000 n \n'
    pdf += (i + 1) + ' 0 obj\n' + body + '\nendobj\n'
  }
  pdf += xref + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + Buffer.byteLength(pdf, 'latin1') + '\n%%EOF'
  return Buffer.from(pdf, 'latin1')
}

function layout(opts) {
  const left = [
    `Payslip Date ${opts.date}`,
    'Payroll Code 000001',
    'Name Alex Example',
    'NI Number QQ123456C',
    'Example Trading',
    'Limited',
    'Payments',
    `Salary ${gbp(opts.basic)}`,
  ]
  if (opts.nursery) left.push(`Sal Sac: Workplace Nursery -${gbp(opts.nursery)}`)
  if (opts.overtime) left.push(`Overtime ${gbp(opts.overtime)}`)
  if (opts.bonus) left.push(`BONUS PROFIT POINT ${gbp(opts.bonus)}`)
  left.push(`Total Payments ${gbp(opts.gross)}`)
  if (opts.benefits) {
    left.push('Benefits (included in tax calculation)', `PMI ${gbp(opts.benefits)}`, `Total Benefits ${gbp(opts.benefits)}`)
  }
  left.push('Mailing Address', '1 Example Road', 'Exampletown', 'Exampleshire', 'AA1 1AA', 'United Kingdom')

  const deductions = opts.tax + opts.ni + opts.pension + (opts.studentLoan || 0)
  const right = [
    'Tax Code 1257L',
    'Company PAYE Reference 000/XX00000',
    '', '', '', '',
    'Deductions',
    `PAYE Tax -${gbp(opts.tax)}`,
    `National Insurance -${gbp(opts.ni)}`,
  ]
  if (opts.studentLoan) right.push(`Student Loan -${gbp(opts.studentLoan)}`)
  right.push(
    `Pension Contribution -${gbp(opts.pension)}`,
    `Total Deductions ${gbp(deductions)}`,
    `NET PAYMENT ${gbp(opts.net)}`,
    'This Period Totals',
    `Gross Pay ${gbp(opts.gross)}`,
    `Taxable Pay ${gbp(opts.taxable)}`,
    `Tax Paid ${gbp(opts.tax)}`,
    `Employee Pension Contribution ${gbp(opts.pension)}`,
    `Employer Pension Contribution ${gbp(opts.employerPension)}`,
    'Year To Date Totals',
    'Previous Employment Taxable Pay £0.00',
    'Previous Employment Tax Paid £0.00',
    `Gross Pay YTD ${gbp(opts.grossYtd)}`,
    `Taxable Pay YTD ${gbp(opts.taxableYtd)}`,
    `Tax Paid ${gbp(opts.taxYtd)}`,
    `Employee National Insurance YTD ${gbp(opts.niYtd)}`,
  )
  if (opts.benefitsYtd) right.push(`Benefits YTD ${gbp(opts.benefitsYtd)}`)
  right.push(`Net Pay YTD ${gbp(opts.netYtd)}`)
  return { left, right }
}

function pdfFile(opts, name) {
  const { left, right } = layout(opts)
  return new File([twoColumnPdf(left, right)], name, { type: 'application/pdf' })
}

async function importPdf(opts, name = 'synthetic.pdf') {
  const reports = []
  const result = await readPayslipImport(pdfFile(opts, name), undefined, message => reports.push(message))
  return { ...result, reports }
}

function saveMonth(history, slip) {
  return [...history.filter(item => item.month !== slip.month), slip].sort((a, b) => a.month.localeCompare(b.month))
}

function saveBatch(history, slips) {
  const byMonth = new Map(history.map(slip => [slip.month, slip]))
  for (const slip of slips) byMonth.set(slip.month, slip)
  return Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month))
}

const december = {
  date: '25 December 2026', basic: 5000, nursery: 600, bonus: 400, benefits: 100,
  gross: 4550, net: 3599.65, tax: 700.10, ni: 250.25, pension: 250, employerPension: 200,
  taxable: 4650, grossYtd: 40000, taxableYtd: 40900, taxYtd: 6100, niYtd: 2200, benefitsYtd: 900, netYtd: 31700,
}
const march = {
  date: '25 March 2027', basic: 4200, gross: 4200, net: 3100.40, tax: 640.10, ni: 210.50,
  pension: 249, employerPension: 180, taxable: 4200, grossYtd: 50400, taxableYtd: 50400,
  taxYtd: 7680.10, niYtd: 2520.50, netYtd: 37200.40,
}
const aprilNewYear = {
  date: '25 April 2027', basic: 4200, overtime: 180, studentLoan: 95.40, gross: 4380, net: 3188.20,
  tax: 655, ni: 221.40, pension: 220, employerPension: 180, taxable: 4380,
  grossYtd: 4380, taxableYtd: 4380, taxYtd: 655, niYtd: 221.40, netYtd: 3188.20,
}
const aprilOldYear = {
  date: '5 April 2027', basic: 4200, gross: 4200, net: 3100.40, tax: 640.10, ni: 210.50,
  pension: 249, employerPension: 180, taxable: 4200, grossYtd: 54600, taxableYtd: 54600,
  taxYtd: 8320.20, niYtd: 2731, netYtd: 40300.80,
}

test('reads the merged two-column December payslip without using year-to-date figures', () => {
  const slip = parseImport(mergedDecember)
  assert.equal(slip.month, '2026-12')
  assert.equal(slip.payDate, '2026-12-25')
  assert.equal(slip.taxablePay, 4650)
  assert.equal(slip.taxableYtd, 40900)
  assert.deepEqual(slip.amounts, {
    net: 3599.65, gross: 4550, basic: 5000, bonus: 400, tax: 700.10, ni: 250.25, pension: 250, employerPension: 200,
  })
  assert.equal(slip.amounts.overtime, undefined)
  assert.equal(slip.amounts.studentLoan, undefined)
})

test('keeps a genuine tax refund negative and leaves conflicting figures blank', () => {
  assert.deepEqual(readPayLines('Income tax -£50.00\nNet pay £1,000.00').amounts, { tax: -50, net: 1000 })
  assert.equal(readPayLines('NET PAYMENT £3,599.65\nNET PAYMENT £3,100.00').amounts.net, undefined)
  const conflict = mergedDecember.replace('Tax Paid £700.10', 'Tax Paid £640.10')
  assert.equal(parseImport(conflict).amounts.tax, undefined)
})

test('imports a generated two-column PDF through the real reader for December and March', async () => {
  const decemberImport = await importPdf(december, 'example-december.pdf')
  assert.equal(decemberImport.reports.some(message => /OCR/i.test(message)), false)
  assert.match(decemberImport.text, /Payslip Date 25 December 2026/)
  assert.match(decemberImport.text, /Year To Date Totals/)
  assert.equal(decemberImport.slip.month, '2026-12')
  assert.equal(decemberImport.slip.payDate, '2026-12-25')
  assert.equal(decemberImport.slip.amounts.net, 3599.65)
  assert.equal(decemberImport.slip.amounts.gross, 4550)
  assert.equal(decemberImport.slip.amounts.tax, 700.10)
  assert.equal(decemberImport.slip.taxablePay, 4650)
  assert.equal(decemberImport.slip.taxableYtd, 40900)
  assert.notEqual(decemberImport.slip.amounts.tax, 6100)

  const marchImport = await importPdf(march, 'example-march.pdf')
  assert.equal(marchImport.reports.some(message => /OCR/i.test(message)), false)
  assert.equal(marchImport.slip.month, '2027-03')
  assert.equal(marchImport.slip.payDate, '2027-03-25')
  assert.equal(marchImport.slip.amounts.bonus, undefined)
  assert.equal(marchImport.slip.amounts.net, 3100.40)
  assert.equal(marchImport.slip.amounts.tax, 640.10)
  assert.equal(marchImport.slip.taxablePay, 4200)
  assert.equal(marchImport.slip.taxableYtd, 50400)
})

test('reads months whose optional rows shift which left and right labels share a line', async () => {
  const plain = await importPdf(march, 'example-plain.pdf')
  assert.deepEqual(plain.slip.amounts, {
    net: 3100.40, gross: 4200, basic: 4200, tax: 640.10, ni: 210.50, pension: 249, employerPension: 180,
  })

  const extras = await importPdf(aprilNewYear, 'example-april.pdf')
  assert.equal(extras.slip.month, '2027-04')
  assert.equal(extras.slip.payDate, '2027-04-25')
  assert.equal(extras.slip.amounts.overtime, 180)
  assert.equal(extras.slip.amounts.studentLoan, 95.40)
  assert.equal(extras.slip.amounts.bonus, undefined)
  assert.equal(extras.slip.amounts.tax, 655)
  assert.equal(extras.slip.taxablePay, 4380)
  assert.equal(extras.slip.taxableYtd, 4380)
  assert.equal(extras.slip.amounts.net, 3188.20)
})

test('April year-to-date figures can equal the period figures without replacing them', async () => {
  const april = await importPdf(aprilNewYear, 'example-april-ytd.pdf')
  assert.equal(april.slip.amounts.tax, aprilNewYear.tax)
  assert.equal(april.slip.amounts.gross, aprilNewYear.gross)
  assert.equal(april.slip.amounts.net, aprilNewYear.net)
  assert.equal(april.slip.taxablePay, aprilNewYear.taxable)
  assert.equal(april.slip.taxableYtd, aprilNewYear.taxableYtd)

  const oldYear = await importPdf(aprilOldYear, 'example-april-old-year.pdf')
  assert.equal(oldYear.slip.payDate, '2027-04-05')
  assert.equal(oldYear.slip.amounts.tax, 640.10)
  assert.equal(oldYear.slip.taxableYtd, 54600)
})

test('later imports keep earlier months and re-importing a month replaces that month only', async () => {
  const first = (await importPdf(march, 'example-march.pdf')).slip
  const second = (await importPdf(aprilNewYear, 'example-april.pdf')).slip
  const history = saveMonth(saveMonth([], first), second)
  assert.deepEqual(history.map(slip => slip.month), ['2027-03', '2027-04'])
  assert.equal(history[0].amounts.net, 3100.40)

  const replacement = { ...second, amounts: { ...second.amounts, net: 3200 } }
  const replaced = saveMonth(history, replacement)
  assert.equal(replaced.length, 2)
  assert.equal(replaced.find(slip => slip.month === '2027-04').amounts.net, 3200)
  assert.equal(replaced.find(slip => slip.month === '2027-03').amounts.net, 3100.40)

  const batched = saveBatch([], [first, second, replacement])
  assert.equal(batched.length, 2)
  assert.equal(sortedPayslips(batched).length, 2)
  assert.equal(batched.find(slip => slip.month === '2027-04').amounts.net, 3200)
})

test('£100k forecast uses the latest imported taxable YTD for the matching tax year', async () => {
  const marchSlip = (await importPdf(march, 'example-march.pdf')).slip
  const aprilOld = (await importPdf(aprilOldYear, 'example-april-old.pdf')).slip
  const aprilNew = (await importPdf(aprilNewYear, 'example-april-new.pdf')).slip
  const data = defaultBudgetData()
  data.salaryTracking = { NIAMH: true }
  const salary = data.categories.find(category => category.owner === 'NIAMH' && category.type === 'INCOME').items[0]
  salary.payslips = [marchSlip, aprilNew]

  const previousYear = salaryForecast(data, 'NIAMH', 2026)
  assert.equal(previousYear.derived.source, 'printed-ytd')
  assert.equal(previousYear.effectivePlan.taxableYtd, '50400.00')
  assert.equal(previousYear.latest, '2027-03')

  const nextYear = salaryForecast(data, 'NIAMH', 2027)
  assert.equal(nextYear.derived.source, 'printed-ytd')
  assert.equal(nextYear.effectivePlan.taxableYtd, '4380.00')
  assert.equal(nextYear.latest, '2027-04')

  salary.payslips = [aprilOld]
  const aprilBoundary = salaryForecast(data, 'NIAMH', 2026)
  assert.equal(aprilBoundary.effectivePlan.taxableYtd, '54600.00')
  assert.equal(salaryForecast(data, 'NIAMH', 2027).derived, null)
})
