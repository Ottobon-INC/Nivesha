// Stage 2: per-figure deterministic financial validation. Locates the extracted figure in the quotation with exact
// arithmetic, then checks currency, sign, qualifier, frequency, period, classification, negation, attribution and
// actual/projected nature. Outcomes only ever tighten the Stage 1 result (a pass may become unable_to_verify or
// fail), except for two explicit equivalences: "loss of X" for a negative profit, and "nil"/"zero" for 0.
import type { CheckResult } from './evidence.ts';
import { tag } from './evidence.ts';
import { normaliseForMatch } from './agentContracts.ts';
import type { AmountMention, Currency, Frequency, PeriodSpec } from './financial.ts';
import { amountMentions, comparePeriods, currencyStated, Dec, FIN_SCALE, frequencyBefore, isFinScale, parsePeriods, parsePeriodSpec, UNAVAILABLE_WORDS, ZERO_WORDS } from './financial.ts';
import type { FinCategory } from './financialSemantics.ts';
import { categoryLabel, classifyFigure, declaredFrequency, figureSemantics, finCategory, isAllocationMetric, PROJECTION_SECTION } from './financialSemantics.ts';

export const FINANCIAL_VALIDATOR_VERSION = 'fi-financial/1.0.0';
const norm = (t: string) => normaliseForMatch(t);

export type Nature = 'actual' | 'projected' | 'estimated' | 'proposed' | 'derived' | 'not_applicable' | 'unknown';
export interface FiFinancial {
  method: 'deterministic';
  validatorVersion: string;
  category: FinCategory | null;
  allocation: boolean;
  /** The figure exactly as found in the quotation (null when it could not be located). */
  located: { text: string; sentence: string } | null;
  original: { raw: string; value: number | string | null; scale: string | null; currency: string | null; unit: string | null };
  /** Exact decimal strings (never floating point). */
  amount: string | null;
  baseAmount: string | null;
  baseAmountMax: string | null;
  percent: boolean;
  currency: { declared: string | null; stated: Currency | null; evidence: 'symbol_or_code' | 'word' | 'not_stated' | 'unreliable_glyph' | 'not_applicable' };
  sign: 'positive' | 'negative' | 'zero' | 'ambiguous_parentheses' | 'not_applicable';
  qualifier: AmountMention['qualifier'] | 'not_applicable';
  grouping: AmountMention['grouping'] | null;
  frequency: { declared: Frequency | null; stated: Frequency | null };
  period: { declared: string | null; key: string | null; type: PeriodSpec['type'] | null; basis: 'stated' | 'not_stated' | 'unrecognised' };
  nature: Nature;
  basis: 'reported' | 'run_rate' | 'derived';
  scope: 'venture' | 'third_party' | 'market' | 'unknown';
  thirdParty: string | null;
  scenario: string | null;
  role: 'from' | 'to' | null;
  negated: boolean;
  conditional: boolean;
  /** Fixed-point value for exact comparisons (amount × scale), as a string. */
  numberText: string | null;
}

export interface Ambiguity { issueType: 'label ambiguity' | 'timing ambiguity' | 'terms ambiguity'; text: string; clarify: boolean }
export interface FigureAnalysis {
  financial: FiFinancial;
  value: CheckResult | null;
  classification: CheckResult | null;
  period: CheckResult | null;
  ambiguities: Ambiguity[];
  /** Forward-looking wording in the figure's own clause (replaces the excerpt-wide test when the figure is located). */
  forwardInClause: boolean | null;
  /**
   * Set only when a value pass rests on a documented equivalence that Stage 1 cannot see: a stated loss for a negative
   * profit, "nil"/"zero" for 0, or a figure located exactly with its minus sign. It may resolve only Stage 1's
   * "value ... is not stated" failure for the same value, never any other failure.
   */
  equivalence: 'loss' | 'zero_words' | 'signed_figure' | 'figure_currency' | 'range_scale' | null;
}

export interface FigureInput {
  raw: string;
  value: number | string | null;
  scale: string | null;
  currency: string | null;
  unit: string | null;
  period: string | null;
  metric: string;
  subject: string;
  kind: string;
  quotes: string[];
  /** Full text at each cited location (page/slide/line), used only for context such as a projections heading. */
  contextTexts: string[];
  /** The fact is attributed to the venture itself (trusted entity or the founder speaking for it). */
  subjectIsVenture: boolean;
}

const isPercentUnit = (u: string | null) => !!u && /^(%|percent|per ?cent|pct)$/i.test(u.trim());
const pass = (): CheckResult => ({ outcome: 'pass', reason: null });
const fail = (c: 'value' | 'classification' | 'period', r: string): CheckResult => ({ outcome: 'fail', reason: tag(c, r) });
const unable = (c: 'value' | 'classification' | 'period', r: string): CheckResult => ({ outcome: 'unable_to_verify', reason: tag(c, r) });

/** Sentences of a normalised quote; a "rs." abbreviation or a decimal point never ends a sentence. */
function sentences(text: string): string[] {
  const t = norm(text).replace(/\brs\.\s*/g, 'rs ');
  const out = t.match(/(?:[^.;!?\n]|\.(?=\d))+(?:[.;!?]|$)/g)?.filter((x) => x.trim()) ?? [];
  return out.length ? out : [t];
}

const FREQ_LABEL: Record<Frequency, string> = { monthly: 'a monthly figure', quarterly: 'a quarterly figure', annual: 'an annual figure', run_rate: 'an annualised run-rate', ytd: 'a year-to-date figure' };

export function analyseFigure(x: FigureInput): FigureAnalysis {
  const category = finCategory(x.metric);
  const percent = isPercentUnit(x.unit);
  const declaredFreq = declaredFrequency(x.metric, x.period, x.unit);
  const pspec = x.period ? parsePeriodSpec(x.period) : null;
  const fin: FiFinancial = {
    method: 'deterministic', validatorVersion: FINANCIAL_VALIDATOR_VERSION, category, allocation: isAllocationMetric(x.metric), located: null,
    original: { raw: x.raw, value: x.value, scale: x.scale, currency: x.currency, unit: x.unit },
    amount: null, baseAmount: null, baseAmountMax: null, percent,
    currency: { declared: x.currency ? x.currency.toUpperCase() : null, stated: null, evidence: typeof x.value === 'number' && !percent ? 'not_stated' : 'not_applicable' },
    sign: 'not_applicable', qualifier: 'not_applicable', grouping: null,
    frequency: { declared: declaredFreq, stated: null },
    period: { declared: x.period, key: pspec?.key ?? null, type: pspec?.type ?? null, basis: !x.period ? 'not_stated' : pspec ? 'stated' : 'unrecognised' },
    nature: natureOf(x.kind), basis: x.kind === 'calculation' ? 'derived' : 'reported', scope: 'unknown', thirdParty: null, scenario: null, role: null,
    negated: false, conditional: false, numberText: null,
  };
  const out: FigureAnalysis = { financial: fin, value: null, classification: null, period: null, ambiguities: [], forwardInClause: null, equivalence: null };
  out.period = periodCheck(x.period, pspec, x.quotes, x.contextTexts);
  if (typeof x.value !== 'number' || x.kind === 'calculation') return out;

  const scale = (x.scale ?? 'units').toLowerCase();
  if (!isFinScale(scale)) return out;
  const valueDec = Dec.of(x.value);
  const target = valueDec.mul(FIN_SCALE[scale]);
  fin.amount = valueDec.toString(12);
  fin.baseAmount = target.toString(12);
  fin.sign = valueDec.isZero() ? 'zero' : valueDec.cmp(new Dec(0n)) < 0 ? 'negative' : 'positive';

  // ----- locate the figure (exact equality of base amounts) -----
  type Hit = { m: AmountMention; s: string; via: 'exact' | 'equivalent' | 'loss' | 'range_end' };
  let hit: Hit | null = null;
  let zeroWords: string | null = null;
  let unavailable: string | null = null;
  for (const q of x.quotes) {
    for (const s of sentences(q)) {
      for (const m of amountMentions(s)) {
        if (m.percent !== percent) continue;
        const exact = m.value.eq(valueDec) && m.scale === scale;
        const via: Hit['via'] | null = exact ? 'exact' : m.base.eq(target) ? 'equivalent' : m.baseMax?.eq(target) ? 'range_end'
          : m.base.eq(target.neg()) && /\b(loss(es)?|deficit|negative)\b/.test(s) ? 'loss' : null;
        if (via && (!hit || (hit.via !== 'exact' && via === 'exact'))) hit = { m, s, via };
      }
      if (valueDec.isZero() && ZERO_WORDS.test(s)) zeroWords = s;
      if (UNAVAILABLE_WORDS.test(s)) unavailable = s;
    }
  }
  if (!hit) {
    if (valueDec.isZero() && zeroWords) {
      fin.located = { text: zeroWords.match(ZERO_WORDS)![0], sentence: zeroWords };
      out.value = pass();
      out.equivalence = 'zero_words';
    } else if (valueDec.isZero() && unavailable) {
      out.value = fail('value', 'the quotation states the figure is unavailable or undisclosed, not zero; record it as missing, never as 0');
    }
    return out;
  }
  const { m, s } = hit;
  fin.located = { text: m.text, sentence: s };
  fin.qualifier = m.qualifier;
  fin.grouping = m.grouping;
  fin.numberText = m.numberText;
  fin.baseAmountMax = m.baseMax?.toString(12) ?? null;
  const sem = figureSemantics(s, m.start, m.end, x.quotes.find((q) => norm(q).includes(s.trim().slice(0, 20))) ?? null, norm(x.subject).split(/\s+/).filter((w) => w.length >= 3));
  fin.negated = sem.negated;
  fin.conditional = sem.conditional;
  fin.role = sem.role;
  fin.thirdParty = sem.thirdParty;
  fin.scope = sem.thirdParty ? 'third_party' : category === 'market_statistic' ? 'market' : 'venture';
  fin.scenario = sem.clause.match(/\b(base|best|worst|conservative|optimistic|aggressive|bull|bear)[- ]case\b/)?.[0] ?? null;
  out.forwardInClause = sem.forward;
  const issues: CheckResult[] = [];

  // ----- currency -----
  const before = s.slice(0, m.start);
  const glyph = /(^|[^a-z0-9])(n|■)\s*$/.test(before.replace(/[(\-−]\s*$/, ''));
  const sentenceCur = currencyStated(sem.clause);
  if (m.currency) { fin.currency.stated = m.currency; fin.currency.evidence = m.currencyEvidence!; }
  else if (glyph) fin.currency.evidence = 'unreliable_glyph';
  if (!percent && fin.currency.declared) {
    if (m.currency && m.currency !== fin.currency.declared) issues.push(fail('value', `currency ${fin.currency.declared} contradicts the quotation, which marks this figure as ${m.currency}`));
    else if (!m.currency && glyph) issues.push(unable('value', `the figure is preceded by a glyph extracted as "${before.trim().slice(-1)}" (likely an unmapped currency symbol from a symbol font); the currency is not legible in the text layer and is never substituted; confirm ${fin.currency.declared} visually`));
    else if (!m.currency && sentenceCur.length > 1) issues.push(unable('value', `the clause states several currencies (${sentenceCur.join(', ')}) and this figure carries none; Admin to confirm its currency`));
    else if (!m.currency && sentenceCur.length === 1 && sentenceCur[0] !== fin.currency.declared) issues.push(fail('value', `currency ${fin.currency.declared} contradicts the quotation, which states ${sentenceCur[0]}`));
  }

  // ----- sign -----
  if (m.signAmbiguous) issues.push(unable('value', 'the figure is in parentheses, which may denote a negative amount or an aside; Admin to confirm the sign'));
  else if (m.negative && valueDec.cmp(new Dec(0n)) > 0) issues.push(fail('value', `the quotation states a negative amount (${m.text}); the extracted value is positive`));
  if (hit.via === 'loss') fin.sign = 'negative';

  // ----- qualifier -----
  if (m.qualifier === 'range') {
    issues.push(unable('value', amountMentions(x.raw).some((r) => r.qualifier === 'range')
      ? `the quotation states a range (${m.text}); the single value ${x.value} is only its lower bound`
      : `the quotation states a range (${m.text}); a single value was extracted. Record the range, not one end of it`));
  }

  // ----- frequency (monthly, quarterly, annual, run-rate) -----
  const clauseStart = Math.max(0, s.indexOf(sem.clause));
  const statedFreq = m.frequency ?? frequencyBefore(s.slice(clauseStart, m.start));
  fin.frequency.stated = statedFreq;
  if (statedFreq === 'run_rate') fin.basis = 'run_rate';
  if (declaredFreq && statedFreq && declaredFreq !== statedFreq) {
    issues.push(fail('value', `the quotation states ${FREQ_LABEL[statedFreq]}; it was extracted as ${FREQ_LABEL[declaredFreq]}. Frequencies are never converted (no ×12 or ÷12)`));
  } else if (declaredFreq && !statedFreq && !frequencyBefore(s)) {
    issues.push(unable('value', `${FREQ_LABEL[declaredFreq]} is not stated in the quotation; the frequency may not be inferred`));
  }
  if (category === 'revenue' && statedFreq === 'run_rate' && x.kind === 'claimed_actual') {
    out.ambiguities.push({ issueType: 'label ambiguity', text: `an annualised run-rate (${m.text}) was extracted as actual revenue; a run-rate is not reported annual revenue`, clarify: true });
  }

  // ----- classification within the figure's clause -----
  if (category) {
    const cls = classifyFigure(x.metric, s, m.start, m.end);
    out.classification = cls.outcome === 'pass' ? pass() : cls.outcome === 'fail' ? fail('classification', cls.reason!) : unable('classification', cls.reason!);
  }

  // ----- negation, attribution, conditionality -----
  if (sem.negated) issues.push(fail('value', `the quotation negates this figure ("${sem.clause.trim()}"); it does not establish ${category ? categoryLabel(category) : 'the value'} of ${m.text}`));
  if (category === 'market_statistic' && x.subjectIsVenture) issues.push(fail('value', `a market or industry statistic (${m.text}) is not ${x.subject}'s own performance`));
  if (sem.thirdParty && x.subjectIsVenture) issues.push(fail('value', `the figure is attributed to ${sem.thirdParty} in the quotation, not to ${x.subject}`));
  if (sem.conditional) out.ambiguities.push({ issueType: 'terms ambiguity', text: `the figure is conditional ("${sem.clause.trim()}")`, clarify: false });

  // ----- actual / projected / proposed nature -----
  // Projections context: the figure's own clause, or a projections heading at the cited location outside the quoted
  // sentence. A "projected" cue in another clause of the same sentence does not make this figure a projection.
  const outside = x.contextTexts.map((t) => { let o = norm(t); for (const q of x.quotes) o = o.split(norm(q)).join(' '); return o; });
  const projectionContext = PROJECTION_SECTION.test(sem.clause) || outside.some((t) => PROJECTION_SECTION.test(t));
  if (sem.actualLabel) {
    if (projectionContext || sem.forward || statedFreq === 'run_rate' || pspec?.type === 'relative') {
      out.ambiguities.push({ issueType: 'label ambiguity', text: `the figure is labelled "Actual" inside projections or run-rate content (${m.text}); it is not treated as verified historical revenue`, clarify: true });
      fin.nature = 'unknown';
    }
  } else if (x.kind === 'claimed_actual' && projectionContext && !sem.forward) {
    out.ambiguities.push({ issueType: 'timing ambiguity', text: `the figure was extracted as an actual but its cited location is projections content`, clarify: true });
    fin.nature = 'unknown';
  }
  if (x.kind === 'forecast' && sem.past && !sem.forward) out.ambiguities.push({ issueType: 'timing ambiguity', text: `extracted as a forecast, but the clause is historical ("${sem.clause.trim()}")`, clarify: false });
  if (category === 'funding_requested' && sem.past && /\b(previously|earlier|had|was)\b/.test(sem.clause)) {
    out.ambiguities.push({ issueType: 'terms ambiguity', text: `a past request ("${sem.clause.trim()}"); confirm whether it is the current ask`, clarify: true });
  }
  if (x.kind === 'forecast' && /\bestimat\w*/.test(sem.clause)) fin.nature = 'estimated';

  const worst = issues.find((c) => c.outcome === 'fail') ?? issues.find((c) => c.outcome === 'unable_to_verify') ?? null;
  // Stage 1 cannot read signs; a figure located exactly with its sign (or as a stated loss) is a value pass.
  out.value = worst ?? (hit.via === 'loss' || m.negative ? pass() : null);
  if (!worst && out.value) out.equivalence = hit.via === 'loss' ? 'loss' : 'signed_figure';
  // Stage 1 reads only the first currency of a sentence; a figure carrying its own matching currency marker in a
  // sentence that states several currencies resolves exactly that failure.
  if (!worst && m.currency && fin.currency.declared === m.currency && sentenceCur.length > 1) { out.value = pass(); out.equivalence = 'figure_currency'; }
  // Stage 1 reads the lower bound of "10-12 crore" as units; the range is located with its shared scale (the value
  // itself stays unable_to_verify, as one end of a range).
  if (m.qualifier === 'range' && m.value.eq(valueDec) && !out.equivalence) out.equivalence = 'range_scale';
  if (worst && issues.length > 1) out.value = { outcome: worst.outcome, reason: issues.filter((c) => c.outcome === worst.outcome).map((c) => c.reason).join('; ') };
  return out;
}

function natureOf(kind: string): Nature {
  return kind === 'claimed_actual' ? 'actual' : kind === 'forecast' ? 'projected' : kind === 'proposal' ? 'proposed' : kind === 'calculation' ? 'derived' : 'not_applicable';
}

/**
 * F: the declared period must be stated in the quotation. A plain year never silently matches a fiscal year, a
 * relative period (Year 1, M4) matches only the same relative period, and a missing period is never inferred.
 */
export function periodCheck(period: string | null, spec: PeriodSpec | null, quotes: string[], contextTexts: string[]): CheckResult {
  if (!period) return { outcome: 'not_applicable', reason: null };
  if (!spec) return unable('period', `period "${period}" is not in a recognised format (FY2023-24, FY24, Q1 FY25, 2024, 2024-03, Year 1, M4)`);
  const stated = quotes.flatMap((q) => parsePeriods(q));
  const cmp = stated.map((p) => comparePeriods(spec, p));
  if (cmp.includes('same')) return pass();
  if (cmp.includes('basis_ambiguous')) return unable('period', `the quotation states ${stated.filter((_, i) => cmp[i] === 'basis_ambiguous').map((p) => p.text).join(', ')}, which does not establish whether ${period} is a fiscal or calendar period`);
  if (stated.length) return fail('period', `the quotation states ${stated.map((p) => p.text).join(', ')}, not ${period}`);
  if (contextTexts.some((t) => parsePeriods(t).some((p) => comparePeriods(spec, p) === 'same'))) {
    return unable('period', `${period} appears elsewhere at the cited location but not in the quotation; Admin to confirm it applies to this figure`);
  }
  return unable('period', `${period} is not stated in the cited evidence; the period may not be inferred`);
}

export { finCategory };
