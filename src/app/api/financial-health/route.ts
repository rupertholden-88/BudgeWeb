import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import type { FinancialSummary } from '@/lib/financialSummary'

export const runtime = 'nodejs'
// A detailed, high-effort report with adaptive thinking can take well over
// Vercel's default function duration to generate — raise the ceiling.
export const maxDuration = 60

// User's choice — Sonnet 5.5 for a good cost/quality balance on this task.
const MODEL = 'claude-sonnet-5-5'
// If Sonnet 5.5's safety classifiers decline (rare for this content), the API
// re-runs the request on a fallback model within the same call.
const FALLBACK_BETA = 'server-side-fallback-2026-07-01'

// $ per 1M tokens, first-party API rates. Update if the model or its
// pricing changes — there's no live pricing endpoint to read this from.
const PRICE_PER_MILLION = { input: 2.0, output: 10.0 }

function estimateCostUsd(usage: Anthropic.Beta.BetaUsage) {
  const costUsd = (usage.input_tokens / 1_000_000) * PRICE_PER_MILLION.input
    + (usage.output_tokens / 1_000_000) * PRICE_PER_MILLION.output
  return { costUsd, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens }
}

function buildPrompt(summary: FinancialSummary): string {
  return `You are writing a detailed financial health review for a UK couple who share a budgeting app. Below is an anonymised numeric summary — no names, no account or provider details, currency is GBP. All income figures (monthly.totalIncome, incomeSplitPct, and anything derived from them) are take-home pay as entered by the user, not gross salary — pension contributions, salary sacrifice and tax are already deducted before this figure. Assess their financial health compared with general, well-established UK personal-finance guidelines (e.g. typical savings-rate targets, a 3–6 month emergency fund, pension contribution norms, and reasonable debt costs) — not a real individualised peer database, since you don't have access to one. Be specific and reference their actual figures throughout rather than writing generically. Where something is a genuine strength, say so plainly; don't manufacture a concern to seem balanced, and don't pad a section with filler if there's little to say.

On life stage: when "household" is present, calibrate every benchmark to a UK household of that shape rather than quoting one-size-fits-all ranges — this is the difference between useful and generic, so do it throughout, not just in one section. Adult ages change what a pension pot should look like by now (state the rule of thumb you're applying, e.g. roughly 1x salary by 30, 2-3x by 40, and compare their actual pot against it in pounds). Dependant ages change what's normal: a child under about 3 means heavy childcare costs and often a temporarily depressed savings rate, and typically argues for a larger emergency fund than a childless couple would need. Where dependants exist, life cover, income protection and a will become live questions worth raising if nothing in the data suggests they're covered. Where a benchmark genuinely doesn't shift with life stage, say so rather than inventing a distinction. Be straight that these are general patterns for that age and family shape drawn from your own knowledge, not live percentile data on comparable households — you don't have access to that. If "household" is null, note briefly that adding ages and children in Settings would let you benchmark against comparable households instead of general guidance.

Scoring: "score" is the headline number the reader sees, so calibrate it deliberately rather than defaulting to a comfortable middle. Weigh emergency runway, debt cost and structure, savings rate, pension provision, and monthly cash flow — weighting whichever genuinely dominates this household's picture. Bands: 85-100 exceptional, few meaningful gaps; 70-84 strong, minor gaps; 55-69 reasonable with real gaps worth acting on; 40-54 notable weaknesses; below 40 serious concerns needing prompt attention. The score must be consistent with the sections and benchmarks — don't award 80 while describing several things as at risk, or 45 while everything reads as fine.

On pensions: pots are individually held. assets.pensionsPerPerson gives each person's own pot in the same order as incomeSplitPct, and pensionsJoint is almost always 0. Assess each person's retirement provision separately against their own income and age — a large pot belonging to one partner is not shared provision, and a partner with little or nothing is a real gap worth naming, not something to average away against the other's balance. assets.pensionContributionsPerPerson gives what is currently going in monthly, split into own and employer. The 8% auto-enrolment minimum (typically 5% employee / 3% employer) is defined against gross qualifying earnings, but income here is take-home pay — do not divide a pension contribution by take-home income and present that figure as directly comparable to 8%, since take-home is already net of tax and the contribution itself, which inflates the ratio well above the true gross-based percentage. Instead, either note the contribution in pounds and describe it qualitatively (e.g. comfortably above/below what 8% of a plausible gross salary would be), or explicitly flag that the percentage shown is of take-home pay and therefore runs higher than the equivalent gross figure — never state a take-home-based percentage as if it were the gross-based auto-enrolment figure. When grossAnnualIncomePerPerson has a figure for someone, use it: their pension contribution as a percentage of gross (own + employer, ×12 ÷ gross) is then directly comparable to the 8% minimum, so state it plainly. Where it's null, fall back to the hedged approach above. Flag anyone contributing nothing, and flag anyone likely leaving employer match on the table. A healthy pot with no contributions and an empty pot with strong contributions are very different situations — say which you're looking at. Where contributions are all zero, treat it as possibly unrecorded rather than certainly absent, and say so.

For emergency cover use runwayMonths (essential spending with no income, capped at 120 months) and liquidTotal (selected accessible cash). Missing values mean unknown. Do not count investments or excluded accounts as emergency money.

On fairness: judge it on householdCosts.perPerson — totalContribution and pctOfOwnIncome already include anything a person pays alone on the household's behalf (paidAloneForHousehold), not just their configured share of the joint pot. If one person carries a large paidAloneForHousehold figure, say so explicitly and factor it in; do not describe the split as uneven purely because the chosen transfers differ. If householdCosts is null, or both paidAloneForHousehold figures are 0 while you'd expect a major shared cost like rent or a mortgage to exist, note that costs paid individually may not be flagged as household contributions yet, rather than assuming they don't exist.

On property: "properties" lists each home owned (no names or locations), with its value, linked mortgage balance, equity, LTV, mortgage payment and running costs. If there is more than one, assess them separately. Only the main residence's costs are "housing costs" in the usual benchmark sense — a second home's mortgage and bills are a lifestyle or investment choice, so don't fold them into a single housing-cost ratio as if they were rent on the family home; do say what the second home costs each month and what share of income that is. Comment on equity and LTV (e.g. a remortgage at a lower LTV band can cut the rate). For any property that is not the main residence: a sale is a capital gains event (UK residential property gains are taxed at 18%/24% — say rates should be checked as they change), so if costBasisRecorded is false, recommend recording the purchase price, stamp duty paid and capital improvements now; if paperGain is present, mention the rough exposure. If more than one property and none is marked isMainResidence, note that a married couple or civil partners can only have one main residence between them for capital gains purposes and that a written nomination to HMRC must be made within two years of acquiring a second residence — worth checking it was done. If a property isLet: rental profit is taxable and mortgage interest only attracts a 20% tax credit (not a full deduction), so the cash surplus overstates the after-tax return; mention it. netWorth already counts property values and subtracts every debt balance. If "properties" is empty but debts include a MORTGAGE, note that adding the property's value on the Assets tab would give a true net worth.

On energy: each property may carry energy tariff details (rates in pence ex-VAT, energyAnnualCost inc. 5% VAT). Comment on what each home costs to heat and power, and whether usage looks high or low for a typical UK home (roughly 2,700 kWh electricity and 11,500 kWh gas a year is typical; a part-time second home will be far lower). Where a fixed deal ends within about 60 days, say so: switching is free of exit fees in the last 49 days and the supply otherwise rolls onto the standard variable rate. Don't claim to know current market or price-cap rates.

On interest-only mortgages: capitalDueAtEnd means the balance must be repaid separately at mortgageEnds; monthsToClear=null is expected and does not itself indicate arrears or an insufficient interest payment. Do not call these loans impossible to clear merely because regular payments cover interest only.

On debt and interest: interest.paidPerMonth and netPerMonth exclude mortgages; mortgage interest is reported separately as mortgageInterestPerMonth. Judge mortgages as long-term housing borrowing (rate, LTV, remortgage timing), not as debt to clear from savings, and never suggest using savings to pay down debt if it would leave the emergency fund below about 3 months of outgoings. A 0% debt's monthsToClear already accounts for the follow-on rate after the 0% period ends.

On capped savings: assets.cappedSavings lists accounts (typically regular savers) where the headline rate only applies up to capAmount. If a balance is over its cap, the excess — and every new deposit — earns only aerAboveCapPct; if that's well below what an easy-access account or Cash ISA would pay, say so and suggest moving the excess and redirecting future deposits. If a balance is approaching its cap, mention it's nearly full.

On tax and benefits: where a dependant exists and either grossAnnualIncomePerPerson figure exceeds £60,000, raise the High Income Child Benefit Charge (it claws back Child Benefit between £60k and £80k of adjusted net income, and salary-sacrifice pension contributions reduce adjusted net income — so higher pension contributions can reduce or remove it). If gross figures are null but take-home pay suggests either earner may be above roughly £60k gross, mention it as something to check rather than asserting it.

On confirmed payslip history: payHistoryPerPerson gives an anonymised summary of confirmed monthly payslips per earner (same person order as grossAnnualIncomePerPerson; null when no payslips are imported for that person). When present, use it to ground your read in their actual pay trajectory rather than a single static snapshot: note variable pay or bonuses (bonusesLast12Months vs regular monthly take-home), flag if their recorded Budget monthly income looks out of step with latestNetMonthly/averageNetMonthly, use latestEmployeePensionMonthly and latestEmployerPensionMonthly when asset-level pensionContributionsPerPerson are zero/unrecorded, and use grossLast12Months (checking grossLast12Months.months so partial-year records aren't mistaken for a full 12-month salary) to sharpen pension-percentage, HICBC and £100k Personal Allowance / funded-childcare threshold observations.

Household summary (monthly figures unless stated; debts and renewals include per-item detail):
${JSON.stringify(summary, null, 2)}

Reply with ONLY a single JSON object, no markdown fences, no commentary outside it, matching exactly this shape:
{
  "headline": "a short, specific one-line verdict (max ~8 words), not generic",
  "score": 0-100 integer, overall financial health,
  "status": "strong" | "solid" | "attention" | "at_risk",
  "overview": "3-5 sentences setting the overall scene, second person ('you'/'your'), referencing real numbers",
  "sections": [
    { "title": "topic name", "body": "2-5 sentences of specific, numbers-grounded analysis for this topic", "status": "strong" | "solid" | "attention" | "at_risk" }
  ],
  "benchmarks": [
    { "metric": "short metric name", "yours": "their value as a short string e.g. '9%' or '7.1 months'", "typical": "the general guideline range as a short string", "status": "strong" | "solid" | "attention" | "at_risk" }
  ],
  "strengths": ["short specific strength", "..."],
  "priorityActions": ["a concrete, specific next step with the reasoning built into the sentence, ranked most impactful first", "..."]
}

For "sections", cover whichever of these topics the data actually supports — typically 4-7 sections, skip a topic entirely rather than stretching thin: Income & cash flow, Emergency fund & runway, Debt (comment on individual debts by name/type where there's more than one, especially any 0% card nearing expiry or any payment too small to clear the interest), Savings & investments (comment on asset mix, not just the total), Pensions & retirement provision, Fairness of the joint-cost split between the two earners, Upcoming renewals (name the specific categories renewing soon and what's at stake). Include 3-6 benchmark rows; where a benchmark shifts with life stage, make "typical" specific to theirs (e.g. "~£90k-135k by 37 on this salary") rather than a generic range. 2-5 priority actions, ordered by impact, each specific enough to act on today. Do not recommend specific financial products, providers, or investments; keep suggestions to general actions (e.g. "consider shopping around before the 0% ends", "your emergency fund is below the typical 3-month minimum").`
}

/** First text block in a response — thinking blocks (on by default) come before it. */
function extractText(content: Anthropic.Beta.BetaContentBlock[]): string {
  const block = content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
  return block?.text ?? ''
}

function parseAssessment(raw: string): unknown | null {
  const cleaned = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start === -1 || end === -1) return null
  try {
    return JSON.parse(cleaned.slice(start, end + 1))
  } catch {
    return null
  }
}

export async function POST(req: NextRequest) {
  let summary: FinancialSummary
  let apiKey: string
  try {
    const body = await req.json()
    summary = body.summary
    apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : ''
    if (!summary || typeof summary !== 'object') throw new Error('missing summary')
  } catch {
    return NextResponse.json({ error: 'bad_request', message: 'Missing or invalid summary payload.' }, { status: 400 })
  }

  // No server-wide key — each person brings their own, tied to their own
  // account, so one person's usage is never billed to someone else's key.
  if (!apiKey) {
    return NextResponse.json(
      { error: 'not_configured', message: 'Add your own Anthropic API key in Settings to use this feature.' },
      { status: 501 }
    )
  }

  const client = new Anthropic({ apiKey })

  let response: Anthropic.Beta.BetaMessage
  try {
    // Streamed internally rather than a single blocking create() call — a
    // long non-streamed request risks the underlying connection timing out
    // before Anthropic finishes, independent of Vercel's own function limit.
    const stream = client.beta.messages.stream({
      model: MODEL,
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
      max_tokens: 16000,
      thinking: { type: 'adaptive' },
      // Dialed back from 'high' — repeated failures suggest something is timing
      // out before the longer, higher-effort generation finishes; medium is
      // still a meaningful step up in depth from the original terse version.
      output_config: { effort: 'medium' },
      messages: [{ role: 'user', content: buildPrompt(summary) }],
    })
    response = await stream.finalMessage()
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) {
      return NextResponse.json(
        {
          error: 'not_configured',
          message: 'Your Anthropic API key was rejected — check it in Settings.',
          // Anthropic's own wording distinguishes a malformed key from a
          // revoked one or an account problem; worth showing rather than
          // leaving the user to guess which.
          detail: err.message,
        },
        { status: 501 }
      )
    }
    if (err instanceof Anthropic.RateLimitError) {
      return NextResponse.json({ error: 'upstream_error', message: 'Rate limited by the assessment service — try again shortly.' }, { status: 429 })
    }
    if (err instanceof Anthropic.APIError) {
      return NextResponse.json(
        { error: 'upstream_error', message: `Assessment service returned an error (${err.status ?? 'unknown'}).`, detail: err.message },
        { status: 502 }
      )
    }
    return NextResponse.json(
      { error: 'upstream_unreachable', message: 'Could not reach the assessment service — check your connection and try again.', detail: err instanceof Error ? err.message : String(err) },
      { status: 502 }
    )
  }

  try {
    // From here on the request definitely reached Anthropic and has real usage
    // to report, even on a refusal or an empty/unparseable reply — include it
    // on every branch rather than only when there's a result to show.
    const usage = estimateCostUsd(response.usage)

    if (response.stop_reason === 'refusal') {
      return NextResponse.json(
        { error: 'refused', message: 'The assessment service declined to respond to this request.', ...usage },
        { status: 502 }
      )
    }

    const raw = extractText(response.content)
    const parsed = parseAssessment(raw)

    if (parsed) return NextResponse.json({ result: parsed, ...usage })
    if (raw.trim()) return NextResponse.json({ result: null, rawText: raw, ...usage })

    // No text block at all (e.g. stopped mid-thinking) — nothing useful to show,
    // but it was still a billed request, so still report what it cost.
    return NextResponse.json(
      { error: 'empty_response', message: "Didn't get a usable response — try again.", ...usage },
      { status: 502 }
    )
  } catch (err) {
    // Belt and braces: any unexpected failure here still returns clean JSON
    // rather than a bare 500 the client can't extract a message from.
    return NextResponse.json(
      { error: 'internal_error', message: 'Something went wrong processing the response — try again.', detail: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    )
  }
}
