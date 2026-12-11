'use client'

import { useState } from 'react'
import { AreaChart, Area, XAxis, YAxis, Tooltip, ReferenceLine, ResponsiveContainer } from 'recharts'
import { buildTaxTrapAnalysis, sacrificeStartTiming, shortMonth } from '@/lib/taxTrapPlan'
import type { IncomePlan } from '@/lib/childcareIncome'
import type { Payslip } from '@/lib/payslip'

const gbp = (pence: number) =>
  (pence / 100).toLocaleString('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 })
const gbpExact = (pence: number) =>
  (pence / 100).toLocaleString('en-GB', { style: 'currency', currency: 'GBP', minimumFractionDigits: 2, maximumFractionDigits: 2 })

function TrajectoryTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null
  const row = payload[0]?.payload
  const value = row?.actual ?? row?.projected
  if (value == null) return null
  return (
    <div className="bg-card border border-border rounded-xl px-3 py-2 text-xs shadow-[0_4px_20px_rgba(0,0,0,0.12)]">
      <div className="font-semibold text-ink">{label}{row?.hasBonus ? ' · bonus month' : ''}</div>
      <div className="text-muted mt-0.5 num">
        {row?.actual != null ? 'Confirmed' : 'Projected'} cumulative: <strong className="text-ink">£{Number(value).toLocaleString('en-GB')}</strong>
      </div>
    </div>
  )
}

export default function TaxTrapInfographic({ plan, slips, taxYear }: {
  plan: IncomePlan
  slips: Payslip[]
  taxYear: number
}) {
  const analysis = buildTaxTrapAnalysis(plan, slips, taxYear)
  const defaultMonthly = analysis?.monthlySacrificePence ? Math.ceil(analysis.monthlySacrificePence / 100) : 1000
  const [monthlyInput, setMonthlyInput] = useState('')

  if (!analysis) return null

  const scaleMax = Math.max(130_000, Math.ceil((analysis.adjustedPence / 100) / 10_000) * 10_000 + 5_000)
  const pct = (pounds: number) => `${Math.max(0, Math.min(100, (pounds / scaleMax) * 100))}%`
  const ytdPounds = Math.max(0, analysis.taxableYtdPence / 100)
  const regPounds = Math.max(0, analysis.futureRegularPence / 100)
  const bonusPounds = Math.max(0, analysis.bonusAndOtherPence / 100)
  const adjustedPounds = Math.max(0, analysis.adjustedPence / 100)
  const over100k = analysis.excessPence > 0

  const chosenMonthly = monthlyInput.trim() ? Number(monthlyInput) : defaultMonthly
  const timing = over100k ? sacrificeStartTiming(analysis, chosenMonthly) : null

  return (
    <div className="space-y-4 my-3">
      {/* 1. Horizontal £100k Tax-Trap Gauge */}
      <div className="rounded-2xl border border-line bg-panel p-4 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <div className="text-caption font-semibold uppercase tracking-label text-muted">
              {taxYear}/{String(taxYear + 1).slice(2)} adjusted net income
            </div>
            <div className="text-[28px] leading-tight font-semibold num mt-0.5">
              {gbp(analysis.adjustedPence)}
            </div>
          </div>
          <span className={`pill num ${over100k ? 'pill-bad' : analysis.headroomPence <= 1_000_000 ? 'pill-warn' : 'pill-good'}`}>
            {over100k
              ? `${gbp(analysis.excessPence)} over £100k`
              : `${gbp(analysis.headroomPence)} below £100k`}
          </span>
        </div>

        {/* Stacked threshold bar */}
        <div className="pt-5 pb-1">
          <div className="relative h-3.5 rounded-full bg-fill overflow-visible">
            <div className="absolute inset-0 rounded-full overflow-hidden flex">
              {ytdPounds > 0 && (
                <div style={{ width: pct(Math.min(ytdPounds, adjustedPounds)), background: 'var(--ink)' }} title={`Taxable pay to date: £${Math.round(ytdPounds).toLocaleString('en-GB')}`} />
              )}
              {regPounds > 0 && (
                <div style={{ width: pct(Math.min(regPounds, Math.max(0, adjustedPounds - ytdPounds))), background: 'var(--save)' }} title={`Remaining regular pay: £${Math.round(regPounds).toLocaleString('en-GB')}`} />
              )}
              {bonusPounds > 0 && (
                <div style={{ width: pct(Math.max(0, adjustedPounds - ytdPounds - regPounds)), background: over100k ? 'var(--neg)' : 'var(--warn)' }} title={`Bonuses & other income: £${Math.round(bonusPounds).toLocaleString('en-GB')}`} />
              )}
            </div>
            {/* Markers at £60k, £100k, £125.1k */}
            {[
              { val: 60_000, label: '£60k', strong: false },
              { val: 100_000, label: '£100k', strong: true },
              { val: 125_140, label: '£125k', strong: false },
            ].map(m => (
              <div key={m.val} className="absolute top-0 bottom-0" style={{ left: pct(m.val) }}>
                <div className={`w-px h-5 -mt-0.5 ${m.strong ? 'bg-neg w-[2px]' : 'bg-line-2'}`} />
                <span className={`absolute -top-5 -translate-x-1/2 text-[11px] num whitespace-nowrap ${m.strong ? 'font-semibold text-neg' : 'text-muted'}`}>
                  {m.label}
                </span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-caption text-muted num">
            <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-ink" />Pay to date {gbp(analysis.taxableYtdPence)}</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-save" />Remaining pay {gbp(analysis.futureRegularPence)}</span>
            {analysis.bonusAndOtherPence > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${over100k ? 'bg-neg' : 'bg-warn'}`} />
                Bonuses &amp; other {gbp(analysis.bonusAndOtherPence)}
              </span>
            )}
            {analysis.reliefPence > 0 && (
              <span>Less relief −{gbp(analysis.reliefPence)}</span>
            )}
          </div>
        </div>

        {/* 2. Cumulative Apr–Mar Trajectory Chart */}
        <div className="pt-2 border-t border-line">
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
            <span className="text-label font-semibold">Cumulative pay through 5 April {taxYear + 1}</span>
            <span className="text-caption text-muted">
              {analysis.crossingMonth
                ? `Projected to cross £100k in ${shortMonth(analysis.crossingMonth)}`
                : 'Stays at or under £100k all year'}
            </span>
          </div>
          <ResponsiveContainer width="100%" height={170}>
            <AreaChart data={analysis.trajectory} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="gradTaxActual" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--ink)" stopOpacity={0.18} />
                  <stop offset="95%" stopColor="var(--ink)" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gradTaxProj" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={over100k ? 'var(--neg)' : 'var(--save)'} stopOpacity={0.18} />
                  <stop offset="95%" stopColor={over100k ? 'var(--neg)' : 'var(--save)'} stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="label" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} interval={1} />
              <YAxis hide domain={[0, scaleMax]} />
              <Tooltip content={<TrajectoryTooltip />} />
              <ReferenceLine y={100_000} stroke="var(--neg)" strokeDasharray="4 4" strokeWidth={1.5} />
              <Area type="monotone" dataKey="actual" stroke="var(--ink)" fill="url(#gradTaxActual)" strokeWidth={2.5} dot={false} connectNulls={false} />
              <Area type="monotone" dataKey="projected" stroke={over100k ? 'var(--neg)' : 'var(--save)'} fill="url(#gradTaxProj)" strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 3. Pension & Salary Sacrifice Action Plan */}
      <div className="rounded-2xl border border-line bg-panel p-4 space-y-3">
        <h3 className="text-[16px] font-semibold m-0">
          {over100k ? 'How to avoid the £100k tax trap' : 'Pension salary-sacrifice check'}
        </h3>

        {!over100k ? (
          <p className="text-label text-muted m-0 leading-relaxed">
            You are projected to finish {taxYear}/{String(taxYear + 1).slice(2)} <strong className="text-ink num">{gbp(analysis.headroomPence)}</strong> below £100,000, so you don’t need extra pension salary sacrifice to avoid the Personal Allowance taper or the funded-childcare cutoff. If you receive an unexpected bonus or pay rise above <strong className="text-ink num">{gbp(analysis.headroomPence)}</strong>, revisit this before payroll closes.
          </p>
        ) : (
          <>
            <p className="text-label text-ink-2 m-0 leading-relaxed">
              Your projected adjusted net income is <strong className="text-ink num">{gbpExact(analysis.excessPence)}</strong> over £100,000
              {analysis.crossingMonth ? <> (crossing £100k in <strong className="text-ink">{shortMonth(analysis.crossingMonth)}</strong>)</> : ''}.
              Reducing adjusted net income back to £100,000 restores <strong className="text-ink num">{gbp(analysis.allowanceRestoredPence)}</strong> of Personal Allowance, saves roughly <strong className="text-pos num">{gbp(analysis.incomeTaxSavedPence)}</strong> in Income Tax, and keeps you within the £100k funded-childcare income test.
            </p>

            <div className="grid sm:grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-fill p-3 space-y-1">
                <div className="text-caption font-semibold uppercase tracking-label text-muted">Option 1 · Salary sacrifice</div>
                {analysis.monthlySacrificePence != null ? (
                  <>
                    <div className="text-[20px] font-semibold num">{gbpExact(analysis.monthlySacrificePence)}<span className="text-label font-normal text-muted"> / payday</span></div>
                    <p className="text-caption text-muted m-0">
                      Spread across your {analysis.remainingPays} remaining {analysis.remainingPays === 1 ? 'payday' : 'paydays'}
                      {analysis.nextPayMonth ? ` (starting ${shortMonth(analysis.nextPayMonth)})` : ''} — total {gbpExact(analysis.excessPence)} sacrificed before 5 April {taxYear + 1}.
                    </p>
                  </>
                ) : (
                  <p className="text-label text-muted m-0">No paydays left in this tax year — use a personal pension contribution (Option 2) before 5 April {taxYear + 1}.</p>
                )}
              </div>

              <div className="rounded-xl bg-fill p-3 space-y-1">
                <div className="text-caption font-semibold uppercase tracking-label text-muted">Option 2 · Personal pension (SIPP)</div>
                <div className="text-[20px] font-semibold num">{gbpExact(analysis.sippCashPence)}<span className="text-label font-normal text-muted"> cash paid</span></div>
                <p className="text-caption text-muted m-0">
                  Pay {gbpExact(analysis.sippCashPence)} into a relief-at-source pension before 5 April {taxYear + 1}; basic-rate tax relief tops it up to {gbpExact(analysis.excessPence)} gross.
                </p>
              </div>
            </div>

            {analysis.remainingPays > 0 && (
              <div className="pt-2 border-t border-line space-y-2">
                <label className="flex flex-wrap items-center justify-between gap-2 text-label">
                  <span className="font-medium">When to start if you sacrifice per month (£)</span>
                  <input
                    type="number"
                    min="1"
                    step="50"
                    inputMode="decimal"
                    value={monthlyInput}
                    placeholder={String(defaultMonthly)}
                    onChange={e => setMonthlyInput(e.target.value)}
                    className="w-28 rounded-lg bg-fill px-3 py-1.5 text-right num min-h-[44px]"
                  />
                </label>
                {timing && timing.needed && (
                  <p className={`text-label m-0 ${timing.fitsBeforeApril ? 'text-ink' : 'text-warn font-medium'}`}>
                    {timing.fitsBeforeApril ? (
                      <>
                        At <strong className="num">£{chosenMonthly.toLocaleString('en-GB')}/mo</strong>, you need <strong>{timing.monthsNeeded} {timing.monthsNeeded === 1 ? 'payday' : 'paydays'}</strong> — start no later than{' '}
                        <strong>{timing.latestStartMonth ? shortMonth(timing.latestStartMonth) : 'next payday'}</strong> (arrange with payroll before its cutoff).
                      </>
                    ) : (
                      <>
                        At <strong className="num">£{chosenMonthly.toLocaleString('en-GB')}/mo</strong> starting {analysis.nextPayMonth ? shortMonth(analysis.nextPayMonth) : 'now'}, you’d still be{' '}
                        <strong className="num">{gbp(timing.shortfallPence)}</strong> over £100k — raise salary sacrifice to{' '}
                        <strong className="num">{gbp(analysis.monthlySacrificePence!)}/mo</strong> or add a <strong className="num">{gbp(Math.ceil(timing.shortfallPence * 0.8))}</strong> SIPP payment before 5 April {taxYear + 1}.
                      </>
                    )}
                  </p>
                )}
              </div>
            )}

            <p className="text-caption text-muted m-0">
              Assumes England, Wales &amp; NI Income Tax rates (Scottish bands differ) and excludes National Insurance savings from salary sacrifice. Check the UK pension annual allowance (normally £60,000 including employer contributions) and note salary sacrifice cannot reduce pay below National Minimum Wage.
            </p>
          </>
        )}
      </div>
    </div>
  )
}
