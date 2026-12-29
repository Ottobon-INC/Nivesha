// Stage 2: deterministic financial semantics. A figure is classified from the labels in its own clause (not merely
// the nearest keyword), together with negation, conditional wording, intent/projection, historical context,
// third-party attribution and from/to roles. When the rules cannot establish the meaning, the result abstains
// (unable_to_verify) so an Admin reviews it; it never guesses.
import { normaliseForMatch } from './agentContracts.ts';
import type { AmountMention } from './financial.ts';

const norm = (t: string) => normaliseForMatch(t);

export type FinCategory =
  | 'revenue' | 'gross_profit' | 'operating_profit' | 'ebitda' | 'pbt' | 'net_profit' | 'profit' | 'total_expenses' | 'investor_return'
  | 'funding_received' | 'funding_requested' | 'valuation_pre' | 'valuation_post' | 'valuation'
  | 'property_acquisition' | 'project_cost' | 'debt' | 'equity_offered' | 'ownership_share'
  | 'capex' | 'opex' | 'working_capital' | 'capacity' | 'area' | 'market_statistic' | 'growth_rate';

interface Rule { cat: FinCategory; label: string; metric: RegExp; cues: RegExp[]; parent?: FinCategory }
const FUNDING_NOUN = String.raw`(?:fund\w*|capital|investment|invest\w*)`;
/** Ordered: specific categories before generic ones. Metric patterns classify the extracted fact's metric name. */
const RULES: Rule[] = [
  { cat: 'market_statistic', label: 'market statistic', metric: /\b(market (size|value|statistic)|industry (size|value|revenue)|tourists|sector size)\b/, cues: [/\b(market|industry|sector|tourists?|nationally|global(ly)?|country)\b/] },
  { cat: 'growth_rate', label: 'growth rate', metric: /\b(growth( rate)?|cagr|increase( rate)?|yoy)\b/, cues: [/\b(growth( rate)?|cagr|yoy)\b/] },
  { cat: 'investor_return', label: 'investor return', metric: /\b(profit (share|offer|sharing)|share of (the )?profits?|investor (return|profit)|return on investment|interest rate|coupon|yield|irr)\b/, cues: [/\b(profit (offer|share|sharing)|share of (the )?profits?|investor profit|returns?|interest|coupon|yield|irr)\b/] },
  { cat: 'gross_profit', label: 'gross profit', parent: 'profit', metric: /\bgross (profit|margin)\b/, cues: [/\bgross (profits?|margins?)\b/] },
  { cat: 'net_profit', label: 'net profit', parent: 'profit', metric: /\b(net (profit|income|earnings|margin)|pat|profit after tax)\b/, cues: [/\b(net (profits?|income|earnings|margins?|loss(es)?)|pat|profit after tax)\b/] },
  { cat: 'pbt', label: 'profit before tax', parent: 'profit', metric: /\b(profit before tax|pbt|pre-?tax profit)\b/, cues: [/\b(profit before tax|pbt|pre-?tax profit)\b/] },
  { cat: 'ebitda', label: 'EBITDA', metric: /\bebitda\b/, cues: [/\bebitda\b/] },
  { cat: 'operating_profit', label: 'operating profit', parent: 'profit', metric: /\b(operating (profit|income)|ebit)\b/, cues: [/\b(operating (profits?|income)|ebit)\b/] },
  { cat: 'total_expenses', label: 'total expenses', metric: /\btotal (expenses|expenditure|costs)\b/, cues: [/\btotal (expenses|expenditure|costs)\b/] },
  { cat: 'profit', label: 'profit', metric: /\b(profit|earnings|margin)\b/, cues: [/\b(profits?|earnings|margins?|loss(es)?)\b/] },
  {
    cat: 'funding_received', label: 'funding received',
    metric: /\b(funding|investment|capital|money)\s+(received|raised|secured|infused)\b|\b(raised|received|secured)\s+(to date|so far)\b|\b(prior|existing) (funding|investment)\b|\binvested to date\b|\bcapital infused\b/,
    cues: [/\b(received|raised|secured|infused|invested (in|into) (us|the company)|existing investment)\b/],
  },
  {
    cat: 'funding_requested', label: 'funding requested',
    metric: /\b(capital|funding|fund|investment|money|amount)\s+(sought|requested|required|ask|needed|requirement)\b|\b(raise|funding ask|capital ask|fund ?raise|investment ask|total raise|proposed investment)\b/,
    cues: [
      /\b(seek\w*|sought|looking to raise|plan\w* to raise|want to raise|intends? to raise|to raise|to be raised|raising|raise|investment ask|total raise|proposed investment)\b/,
      new RegExp(String.raw`\b(need\w*|requir\w*|ask\w*|request\w*)\b[^.]{0,40}\b${FUNDING_NOUN}\b`),
      new RegExp(String.raw`\b${FUNDING_NOUN}\s+(ask|requirement|required|sought|requested|needed)\b`),
    ],
  },
  { cat: 'valuation_pre', label: 'pre-money valuation', parent: 'valuation', metric: /\bpre-?money\b/, cues: [/\bpre-?money\b/] },
  { cat: 'valuation_post', label: 'post-money valuation', parent: 'valuation', metric: /\bpost-?money\b/, cues: [/\bpost-?money\b/] },
  { cat: 'valuation', label: 'valuation', metric: /\b(valuation|valued at)\b/, cues: [/\b(valuation|valued)\b/] },
  {
    cat: 'property_acquisition', label: 'property acquisition price',
    metric: /\b(acquisition (price|cost|balance|settlement)|purchase price|auction (price|settlement|balance)|bank auction|property (price|cost)|land cost|bid amount|sale consideration)\b/,
    cues: [/\b(acquisition|acquir\w*|purchase\w*|auction|bid|sale consideration|settlement)\b/],
  },
  { cat: 'project_cost', label: 'project cost', metric: /\b(project cost|total cost|cost of (the )?project|budget|outlay)\b/, cues: [/\b(costs?|budget\w*|outlay|expenditure)\b/] },
  { cat: 'debt', label: 'debt', metric: /\b(debt|loan|borrowing|bank finance|term loan|debenture|ncd|credit facility)\b/, cues: [/\b(debt|loans?|borrow\w*|bank finance|term loan|debentures?|ncds?|credit facility)\b/] },
  { cat: 'equity_offered', label: 'equity offered', metric: /\b(equity (offered|offer|dilution)|stake offered|equity for investors?|investor equity)\b/, cues: [/\b(equity|stake|shares?)\b/] },
  { cat: 'ownership_share', label: 'ownership share', metric: /\b(stake held|shareholding|holding|ownership( share| percentage| %)?|equity stake held|stake)\b/, cues: [/\b(stake|equity|shares?|shareholding|holds?|own\w*)\b/] },
  { cat: 'capex', label: 'capital expenditure', metric: /\b(capex|capital expenditure|machinery|equipment|refurbish\w*|plant and machinery|fit-?out|construction cost)\b/, cues: [/\b(capex|capital expenditure|machinery|equipment|refurbish\w*|calibration|servicing|fit-?out)\b/] },
  { cat: 'opex', label: 'operating expenditure', metric: /\b(opex|operating (expenses?|costs?)|overheads?|salaries|rent)\b/, cues: [/\b(opex|operating (expenses?|costs?)|overheads?|salaries|rent)\b/] },
  { cat: 'working_capital', label: 'working capital', metric: /\bworking capital\b/, cues: [/\bworking capital\b/] },
  { cat: 'capacity', label: 'capacity', metric: /\b(capacity|beds?|pairs|units per|tonnes per|throughput)\b/, cues: [/\b(capacity|beds?|pairs|units|tonnes|throughput)\b/] },
  { cat: 'area', label: 'area', metric: /\b(area|frontage|sq\.? ?(ft|yd|m)|acres?)\b/, cues: [/\b(area|frontage|sq\.?|acres?)\b/] },
  { cat: 'revenue', label: 'revenue', metric: /\b(revenue|turnover|sales|top ?line|run.?rate)\b/, cues: [/\b(revenues?|turnover|sales|top ?line|billing|(annuali[sz]ed )?run.?rate)\b/] },
];
export const categoryLabel = (c: FinCategory) => RULES.find((r) => r.cat === c)!.label;
const parentOf = (c: FinCategory) => RULES.find((r) => r.cat === c)?.parent ?? null;

/** Category of a fact's metric name ("use of funds: X" is classified by its purpose X). */
export function finCategory(metric: string): FinCategory | null {
  const m = norm(metric).replace(/^(use of funds|allocation|allocated to|uses? of proceeds)\s*[:\-–—]\s*/, '');
  return RULES.find((r) => r.metric.test(m))?.cat ?? null;
}
/** True when the metric names an allocation of the funds being raised. */
export const isAllocationMetric = (metric: string) => /^(use of funds|allocation|allocated to|uses? of proceeds)\b|\ballocation\b/.test(norm(metric));

// ---------- clauses and cues ----------

const CLAUSE_BREAK = /;|,\s*(?:and|but|while|whereas)\b|\b(?:but|while|whereas|although|though|however|compared (?:with|to))\b/g;
export interface Clause { text: string; start: number; figureStart: number; figureEnd: number }
/** The clause of `sentence` containing the figure at [fs, fe). */
export function clauseOf(sentence: string, fs: number, fe: number): Clause {
  let start = 0;
  let end = sentence.length;
  const g = new RegExp(CLAUSE_BREAK.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = g.exec(sentence))) {
    if (m.index + m[0].length <= fs) start = m.index + m[0].length;
    else if (m.index >= fe) { end = m.index; break; }
  }
  return { text: sentence.slice(start, end), start, figureStart: fs - start, figureEnd: fe - start };
}

interface Cue { cat: FinCategory; start: number; end: number }
function cues(text: string): Cue[] {
  const all: Cue[] = [];
  RULES.forEach((r) => r.cues.forEach((rx) => {
    const g = new RegExp(rx.source, 'g');
    let m: RegExpExecArray | null;
    while ((m = g.exec(text))) all.push({ cat: r.cat, start: m.index, end: m.index + m[0].length });
  }));
  // A longer, more specific label wins over a shorter label it contains ("share of profits" over "profits").
  return all.filter((c) => !all.some((o) => o !== c && o.start <= c.start && o.end >= c.end && o.end - o.start > c.end - c.start));
}

// ---------- semantic features ----------

const NEGATION = /\b(not|never|no|without|yet to|neither|nor)\b|n't\b/;
const NEGATION_EXEMPT = /\b(not (more|less) than|not exceeding|no (more|less) than|not only)\b/g;
const CONDITIONAL = /\b(if|unless|subject to|provided that|contingent|in case|in the event)\b/;
const FORWARD = /\b(intend\w*|plan\w*|aim\w*|seek\w*|sought|propos\w*|looking to|want\w*|will|shall|expect\w*|project\w*|forecast\w*|target\w*|estimat\w*|anticipat\w*|budget\w*|potential|suitable for|envisag\w*|could|may|can accommodate|to reach|by (m|month|year) ?\d+|next year|post-funding)\b/;
const PAST = /\b(previously|earlier|last year|historical\w*|was|were|had|achieved|recorded|reported|did|has raised|have raised)\b/;
const THIRD_PARTY = /\b(competitors?|rivals?|peers?|industry|market|sector|nationally|global(ly)?|india's|country's|region's)\b/;
const REPORTING_VERB = /^(planned|plans|reported|reports|announced|invested|raised|achieved|recorded|posted|earned)\b/;
const ACTUAL_LABEL = /^\s*(?:crore|cr|lakh|million|billion)?\.?\s*\(\s*actual\s*\)|^\s*\(\s*actual\s*\)/;
export const PROJECTION_SECTION = /\b(projected|projections?|forecasts?|post-funding|trajectory|business plan|financial plan|pro ?forma)\b/;

export interface FigureSemantics {
  clause: string;
  negated: boolean;
  conditional: boolean;
  forward: boolean;
  past: boolean;
  thirdParty: string | null;
  role: 'from' | 'to' | null;
  actualLabel: boolean;
  lossWording: boolean;
}

/** Semantics of a figure within its clause. `originalSentence` keeps capitalisation for named third parties. */
export function figureSemantics(sentence: string, fs: number, fe: number, originalSentence: string | null, subjectWords: string[]): FigureSemantics {
  const c = clauseOf(sentence, fs, fe);
  const before = c.text.slice(0, c.figureStart);
  const after = c.text.slice(c.figureEnd);
  const negScope = before.replace(NEGATION_EXEMPT, ' ');
  let thirdParty: string | null = null;
  const tp = before.match(THIRD_PARTY);
  if (tp) thirdParty = tp[0];
  if (!thirdParty && originalSentence) {
    // A capitalised name immediately followed by a reporting verb ("Coral Crest Hostels planned ...") is a third party
    // unless it is the fact's own subject.
    const named = originalSentence.match(/([A-Z][A-Za-z&.]+(?:\s+[A-Z][A-Za-z&.]+){0,4})\s+(planned|plans|reported|reports|announced|invested|raised|achieved|recorded|posted|earned)\b/);
    if (named && REPORTING_VERB.test(named[2]) && !/^(we|our|the company|i)$/i.test(named[1].trim())) {
      const words = norm(named[1]).split(/\s+/).filter((w) => w.length >= 3);
      if (!words.some((w) => subjectWords.includes(w))) thirdParty = named[1].trim();
    }
  }
  return {
    clause: c.text,
    negated: NEGATION.test(negScope),
    conditional: CONDITIONAL.test(c.text),
    forward: FORWARD.test(c.text),
    past: PAST.test(before),
    thirdParty,
    role: /\bfrom\s*(₹|rs\.?|inr|\$)?\s*$/.test(before) ? 'from' : /\b(to|reach\w*)\s*(₹|rs\.?|inr|\$)?\s*$/.test(before) ? 'to' : null,
    actualLabel: ACTUAL_LABEL.test(after),
    lossWording: /\b(loss(es)?|deficit)\b/.test(c.text),
  };
}

export interface Classification {
  category: FinCategory | null;
  outcome: 'pass' | 'fail' | 'unable_to_verify' | 'not_applicable';
  reason: string | null;
}

/**
 * G (classification) for a figure: the metric's category label must appear in the figure's own clause, and no
 * competing category may sit between that label and the figure. Competing labels in the same clause abstain.
 */
export function classifyFigure(metric: string, sentence: string, fs: number, fe: number): Classification {
  const category = finCategory(metric);
  if (!category) return { category, outcome: 'unable_to_verify', reason: `metric "${metric || '(none)'}" is outside the deterministic financial categories; Admin to confirm what the figure measures` };
  const label = categoryLabel(category);
  const c = clauseOf(sentence, fs, fe);
  const found = cues(c.text).filter((x) => x.end <= c.figureStart || x.start >= c.figureEnd);
  const compatible = (x: FinCategory) => x === category || parentOf(x) === category;
  const generic = (x: FinCategory) => parentOf(category) === x;
  const own = found.filter((x) => compatible(x.cat));
  const vague = found.filter((x) => generic(x.cat));
  // A word that is itself a label of the claimed category ("equity" for equity offered) is not a competing label.
  const sameWord = (x: Cue) => own.some((o) => o.start === x.start && o.end === x.end);
  // A preceding label that directly follows another figure ("25% equity ownership | 8% profit offer") belongs to that
  // figure, not to this one.
  const boundToEarlier = (x: Cue) => {
    if (x.end > c.figureStart) return false;
    const precedingAmount = c.text.slice(0, x.start).match(/\d[\d.,]*\s*(%|crores?|cr|lakhs?|million|billion)?\s*((?:[a-z-]+\s+){0,2})$/);
    return !!precedingAmount && !/\b(and|but|while|whereas|vs)\b/.test(precedingAmount[2]);
  };
  const others = found.filter((x) => !compatible(x.cat) && !generic(x.cat) && !sameWord(x) && !boundToEarlier(x));
  if (!own.length) {
    if (vague.length && !others.length) return { category, outcome: 'unable_to_verify', reason: `the quotation says "${c.text.slice(vague[0].start, vague[0].end)}" without specifying ${label}; Admin to confirm` };
    if (others.length) {
      const nearest = others.reduce((a, b) => (dist(a, c) <= dist(b, c) ? a : b));
      return { category, outcome: 'fail', reason: `the figure is described as ${categoryLabel(nearest.cat)} in the quotation, not ${label}` };
    }
    if (cues(sentence).some((x) => compatible(x.cat))) return { category, outcome: 'unable_to_verify', reason: `the ${label} label is outside the figure's clause; Admin to confirm it applies to this figure` };
    return { category, outcome: 'fail', reason: `the quotation gives no ${label} label for this figure; a matching number is not proof of what it measures` };
  }
  if (category === 'profit' && own.every((x) => x.cat !== 'profit')) {
    return { category, outcome: 'unable_to_verify', reason: `the quotation states ${categoryLabel(own[0].cat)}; record the specific profit measure` };
  }
  if (!others.length) return { category, outcome: 'pass', reason: null };
  // Competing labels in one clause: accept only when the claimed label is the nearest and nothing intervenes.
  const nearestOwn = own.reduce((a, b) => (dist(a, c) <= dist(b, c) ? a : b));
  const lo = Math.min(nearestOwn.end, c.figureEnd);
  const hi = Math.max(nearestOwn.start, c.figureStart);
  const intervening = others.some((x) => x.start >= lo && x.end <= hi);
  const nearestOther = others.reduce((a, b) => (dist(a, c) <= dist(b, c) ? a : b));
  const adjacent = (x: Cue) => /^[\s:\-–—(]*$/.test(x.end <= c.figureStart ? c.text.slice(x.end, c.figureStart) : c.text.slice(c.figureEnd, x.start));
  if (adjacent(nearestOwn) && !others.some(adjacent)) return { category, outcome: 'pass', reason: null };
  if (!intervening && dist(nearestOwn, c) < dist(nearestOther, c)) return { category, outcome: 'pass', reason: null };
  if (intervening && dist(nearestOther, c) < dist(nearestOwn, c)) return { category, outcome: 'fail', reason: `the figure is described as ${categoryLabel(nearestOther.cat)} in the quotation, not ${label}` };
  return { category, outcome: 'unable_to_verify', reason: `the figure's clause mentions both ${label} and ${categoryLabel(nearestOther.cat)}; Admin to confirm which the figure measures` };
}
function dist(x: Cue, c: Clause): number {
  return x.end <= c.figureStart ? c.figureStart - x.end : x.start - c.figureEnd + 15;
}

/** Category label search over whole quotes (qualitative facts with a financial metric). */
export function quoteMentionsCategory(metric: string, quotes: string[]): Classification {
  const category = finCategory(metric);
  if (!category) return { category, outcome: 'not_applicable', reason: null };
  const ok = quotes.some((q) => cues(norm(q)).some((x) => x.cat === category || parentOf(x.cat) === category));
  return ok ? { category, outcome: 'pass', reason: null } : { category, outcome: 'fail', reason: `the quotation does not describe a ${categoryLabel(category)}` };
}

/** Frequency the metric/period/unit of a fact declares (null when not declared). */
export function declaredFrequency(metric: string, period: string | null, unit: string | null): 'monthly' | 'quarterly' | 'annual' | 'run_rate' | 'ytd' | null {
  const t = norm(`${metric} ${period ?? ''} ${unit ?? ''}`);
  if (/\b(ytd|year[- ]to[- ]date|\d{1,2}m fy)\b/.test(t)) return 'ytd';
  if (/\b(run.?rate|annuali[sz]ed|arr)\b/.test(t)) return 'run_rate';
  if (/\b(monthly|per month|\/ ?mo(nth)?|a month)\b/.test(t)) return 'monthly';
  if (/\b(quarterly|per quarter)\b/.test(t)) return 'quarterly';
  if (/\b(annual|yearly|per annum|full[- ]year)\b/.test(t)) return 'annual';
  return null;
}

export type { AmountMention };
