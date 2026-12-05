'use client'

import { useEffect, useState } from 'react'
import { mortgageRatesSource, ratesForLtv, type MortgageRateTable } from '@/lib/mortgageRates'

interface Props {
  ltv: number | null
  unavailable: string | null
  renewal: boolean
  onUse: (rate: string) => void
}

export default function MortgageMarketRates({ ltv, unavailable, renewal, onUse }: Props) {
  const [table, setTable] = useState<MortgageRateTable | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const enabled = ltv != null && !unavailable

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    setFailed(false)
    setTable(null)
    async function load() {
      try {
        const response = await fetch('/api/mortgage-rates', { signal: controller.signal })
        if (!response.ok) throw new Error('Rates unavailable')
        const data: MortgageRateTable = await response.json()
        if (!controller.signal.aborted) setTable(data)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void load()
    return () => controller.abort()
  }, [enabled, attempt])

  const rates = table && ltv != null ? ratesForLtv(table.rates, ltv) : []
  return <section className="panel p-4 mb-5" aria-label="Market mortgage rates">
    <h2 className="text-[17px] font-semibold m-0">Market remortgage rates</h2>
    {unavailable ? <p className="text-label text-muted mb-0">{unavailable}</p> : <>
      <p className="text-label mt-2 mb-1">{renewal ? 'Projected' : 'Recorded'} loan-to-value <strong className="num">{ltv?.toLocaleString('en-GB', { maximumFractionDigits: 2 })}%</strong></p>
      {renewal && <p className="text-caption text-muted mt-0">Uses the projected balance for this loan and today’s recorded value and balances for any other mortgage parts.</p>}
      <div aria-live="polite">
        {failed ? <div className="text-label">Current rates are unavailable. <button onClick={() => setAttempt(a => a + 1)} className="underline min-h-[44px]">Try again</button></div>
          : !table ? <p className="text-caption text-muted">Fetching market rates…</p>
          : rates.length === 0 ? <p className="text-label">This LTV is above the highest band in the published table.</p>
          : <>
            <p className="text-caption text-muted mt-1 mb-3">Lowest published UK residential rates for switching lender, up to {rates[0].maxLtv}% LTV.</p>
            {rates.map(row => <div key={row.years} className="flex items-center gap-2 border-t border-line py-1 text-label">
              <span className="flex-1">{row.years}-year fixed</span><strong className="num">{row.rate.toFixed(2)}%</strong>
              <button type="button" onClick={() => onUse(String(row.rate))} aria-label={`Try the ${row.years}-year fixed rate of ${row.rate}%`} className="underline min-h-[44px] px-2">Try rate</button>
            </div>)}
            <p className="text-caption text-muted mb-1">Initial interest rates only. Fees affect the total cost and lender eligibility applies.{renewal && ' Rates available at renewal may differ.'}</p>
          </>}
      </div>
      <p className="text-caption text-muted mb-0"><a href={mortgageRatesSource} target="_blank" rel="noreferrer" className="underline">Rightmove / Podium</a>{table && ` · Updated ${new Date(table.asOf + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`}</p>
    </>}
  </section>
}
