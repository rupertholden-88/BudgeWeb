import { NextResponse } from 'next/server'
import { mortgageRatesSource } from '@/lib/mortgageRates'
import { readMortgageRates } from '@/lib/readMortgageRates'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const response = await fetch(mortgageRatesSource, { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    if (!response.ok) throw new Error('Mortgage rates source unavailable')
    const table = readMortgageRates(await response.text())
    return NextResponse.json(table, { headers: { 'Cache-Control': 'public, max-age=300, s-maxage=3600' } })
  } catch {
    return NextResponse.json({ error: 'Current market rates are unavailable.' }, {
      status: 503, headers: { 'Cache-Control': 'no-store' },
    })
  }
}
