import { load } from 'cheerio/slim'
import type { MarketRate, MortgageRateTable } from './mortgageRates'

export function readMortgageRates(html: string, now = Date.now()): MortgageRateTable {
  const $ = load(html)
  for (const table of $('table').toArray()) {
    const headings = $(table).find('thead th').map((_, cell) => $(cell).text().trim().toLowerCase()).get()
    const ltvColumn = headings.findIndex(text => text.includes('ltv'))
    const termColumn = headings.indexOf('term')
    const rateColumn = headings.findIndex(text => text.startsWith('lowest remortgage rate'))
    if ([ltvColumn, termColumn, rateColumn].includes(-1)) continue

    const asOf = $(table).closest('figure').next('p').find('time').attr('datetime')?.split('T')[0]
    const timestamp = Date.parse(asOf + 'T00:00:00Z')
    if (!asOf || !Number.isFinite(timestamp) || timestamp > now || now - timestamp > 7 * 86400000) {
      throw new Error('Missing or outdated mortgage rate publication date')
    }

    const rates: MarketRate[] = []
    $(table).find('tbody tr').each((_, row) => {
      const cells = $(row).find('td')
      const term = /^([25])-year fixed$/i.exec(cells.eq(termColumn).text().trim())
      const band = /^(\d+(?:\.\d+)?)%$/.exec(cells.eq(ltvColumn).text().trim())
      const interest = /^(\d+(?:\.\d+)?)%$/.exec(cells.eq(rateColumn).text().trim())
      if (!term || !band || !interest) return
      const maxLtv = Number(band[1]), rate = Number(interest[1])
      if (maxLtv > 0 && maxLtv <= 100 && rate > 0 && rate < 100) {
        rates.push({ maxLtv, years: Number(term[1]), rate })
      }
    })
    if (rates.length) return { asOf, rates }
  }
  throw new Error('Lowest remortgage rates table unavailable')
}
