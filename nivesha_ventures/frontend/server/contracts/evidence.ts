// Stage 1 evidence model for Founder Intelligence facts: independent status dimensions, deterministic support checks
// (value, entity, period, classification) and composition of a complete per-fact evidence record.
// Everything here is deterministic application code. A matching number alone never establishes support: the figure
// must sit next to a label of the claimed metric category, in the stated period, for the stated entity.
import { normaliseForMatch, numberMentions, periodEndDate, SCALE_MULTIPLIER } from './agentContracts.ts';
import type { Scale, SourceKind } from './agentContracts.ts';

/** Bump whenever a rule below changes; stored with every run so results stay attributable to the rules applied. */
export const EVIDENCE_VALIDATOR_VERSION = 'fi-evidence/2.0.0';
export const LEGACY_VALIDATOR_VERSION = 'legacy-unversioned';

// ---------- independent status dimensions ----------

export const COMPLETENESS_STATUSES = ['provided', 'partial', 'missing', 'not_applicable', 'unreadable'] as const;
export const EVIDENCE_VALIDATION_STATUSES = ['supported', 'unsupported', 'ambiguous', 'conflicting', 'unable_to_verify'] as const;
export const VERIFICATION_STATUSES = ['unverified', 'source_confirmed', 'independently_verified', 'verification_pending'] as const;
export const REVIEW_STATUSES = ['pending', 'requires_clarification', 'requires_admin_review', 'approved', 'rejected'] as const;
export const ORIGINS = ['founder_provided', 'uploaded_document', 'meeting_transcript', 'admin_provided', 'public_source', 'derived_calculation', 'ai_interpretation'] as const;
export type Completeness = (typeof COMPLETENESS_STATUSES)[number];
export type EvidenceValidation = (typeof EVIDENCE_VALIDATION_STATUSES)[number];
export type Verification = (typeof VERIFICATION_STATUSES)[number];
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export type Origin = (typeof ORIGINS)[number];

/** Statuses the extraction path may assign. Independent verification, approval and rejection come only from people. */
export const EXTRACTION_ASSIGNABLE = {
  verification: ['unverified', 'source_confirmed'] as Verification[],
  review: ['pending', 'requires_clarification', 'requires_admin_review'] as ReviewStatus[],
};

export interface FactStatuses {
  completeness: Completeness;
  evidenceValidation: EvidenceValidation;
  verification: Verification;
  review: ReviewStatus;
  origin: Origin;
}

// ---------- checks ----------

export type CheckOutcome = 'pass' | 'fail' | 'unable_to_verify' | 'not_applicable';
export type EvidenceCheck = 'document' | 'location' | 'quotation';
export type FactCheck = 'value' | 'entity' | 'period' | 'classification';
export const CHECK_LABEL: Record<EvidenceCheck | FactCheck, string> = {
  document: 'A document', location: 'B location', quotation: 'C quotation', value: 'D value', entity: 'E entity', period: 'F period', classification: 'G classification',
};
export interface CheckResult { outcome: CheckOutcome; reason: string | null }
export const tag = (c: EvidenceCheck | FactCheck, reason: string) => `[${CHECK_LABEL[c]}] ${reason}`;

const norm = (t: string) => normaliseForMatch(t);

// ---------- metric categories (financial classification) ----------

export type MetricCategory = 'funding_received' | 'funding_requested' | 'valuation' | 'profit' | 'revenue' | 'project_cost' | 'ownership_share';

interface CategoryRule { cat: MetricCategory; label: string; metric: RegExp; cues: RegExp[] }
const FUNDING_NOUN = String.raw`(?:fund\w*|capital|investment|invest\w*)`;
/** Order matters: "received" is tested before "requested" so "raised to date" is never read as an ask. */
const CATEGORY_RULES: CategoryRule[] = [
  {
    cat: 'funding_received', label: 'funding received',
    metric: /\b(funding|investment|capital|money)\s+(received|raised|secured|infused)\b|\b(raised|received|secured)\s+(to date|so far)\b|\bprior (funding|investment)\b/,
    cues: [/\b(received|have raised|had raised|already raised|raised (from|in|to date|so far|earlier|previously|last)|secured|infused|invested (in|into) (us|the company))\b/],
  },
  {
    cat: 'funding_requested', label: 'funding requested',
    metric: /\b(capital|funding|fund|investment|money|amount)\s+(sought|requested|required|ask|needed|requirement)\b|\b(raise|funding ask|capital ask|fund ?raise)\b/,
    cues: [
      /\b(seek\w*|looking to raise|plan\w* to raise|want to raise|to raise|raising)\b/,
      new RegExp(String.raw`\b(need\w*|requir\w*|ask\w*|request\w*)\b[^.]{0,40}\b${FUNDING_NOUN}\b`),
      new RegExp(String.raw`\b${FUNDING_NOUN}\s+(ask|requirement|required|sought|requested|needed)\b`),
    ],
  },
  { cat: 'valuation', label: 'valuation', metric: /\b(valuation|valued at|pre-?money|post-?money)\b/, cues: [/\b(valuation|valued|pre-?money|post-?money)\b/] },
  { cat: 'profit', label: 'profit', metric: /\b(profit\w*|ebitda|pat|net income|earnings|margin)\b/, cues: [/\b(profit\w*|ebitda|pat|net income|earnings|margins?)\b/] },
  { cat: 'revenue', label: 'revenue', metric: /\b(revenue|turnover|sales|top ?line)\b/, cues: [/\b(revenues?|turnover|sales|top ?line|billing)\b/] },
  { cat: 'project_cost', label: 'project cost', metric: /\b(project cost|total cost|cost of (the )?project|budget|capex|capital expenditure|outlay)\b/, cues: [/\b(costs?|budget\w*|capex|outlay|expenditure)\b/] },
  { cat: 'ownership_share', label: 'ownership share', metric: /\b(stake|equity (holding|share|offered|dilution)|shareholding|ownership (share|percentage|%))\b/, cues: [/\b(stake|equity|shares?|shareholding|holds?|own\w*)\b/] },
];

export function metricCategory(metric: string): MetricCategory | null {
  const m = norm(metric);
  return CATEGORY_RULES.find((r) => r.metric.test(m))?.cat ?? null;
}
const ruleOf = (c: MetricCategory) => CATEGORY_RULES.find((r) => r.cat === c)!;

/** Sentences of a quote (a "Rs." abbreviation never ends a sentence). */
function sentences(text: string): Array<{ text: string; start: number }> {
  const t = norm(text).replace(/\brs\.\s*/g, 'rs ');
  const out: Array<{ text: string; start: number }> = [];
  // A full stop between digits ("8.5") is a decimal point, never a sentence end.
  const re = /(?:[^.;!?\n]|\.(?=\d))+(?:[.;!?]|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) if (m[0].trim()) out.push({ text: m[0], start: m.index });
  return out.length ? out : [{ text: t, start: 0 }];
}

interface Cue { cat: MetricCategory; start: number; end: number }
function cuesIn(text: string): Cue[] {
  const out: Cue[] = [];
  for (const r of CATEGORY_RULES) for (const rx of r.cues) {
    const g = new RegExp(rx.source, 'g');
    let m: RegExpExecArray | null;
    while ((m = g.exec(text))) out.push({ cat: r.cat, start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/**
 * The category label nearest to a figure, within its sentence. Preceding labels ("revenue was 8 crore") are
 * preferred to following ones ("8 crore of revenue") at equal distance.
 */
function nearestCue(sentence: string, figStart: number, figEnd: number): Cue | null {
  let best: { cue: Cue; d: number } | null = null;
  for (const c of cuesIn(sentence)) {
    if (c.start < figEnd && c.end > figStart) continue;
    const d = c.end <= figStart ? figStart - c.end : c.start - figEnd + 15;
    if (!best || d < best.d) best = { cue: c, d };
  }
  return best?.cue ?? null;
}

// ---------- numbers, currency, units ----------

export const SCALES: readonly Scale[] = ['units', 'thousand', 'lakh', 'crore', 'million'];
const isScale = (s: string): s is Scale => (SCALES as readonly string[]).includes(s);

const CURRENCY_CUES: Array<[RegExp, string]> = [
  [/₹|\brs\b|\binr\b|\brupees?\b/, 'INR'],
  [/\$|\busd\b|\bdollars?\b/, 'USD'],
  [/€|\beur\b|\beuros?\b/, 'EUR'],
  [/£|\bgbp\b|\bpounds? sterling\b/, 'GBP'],
];
function currencyIn(text: string): string | null {
  const t = norm(text);
  return CURRENCY_CUES.find(([rx]) => rx.test(t))?.[1] ?? null;
}

export interface NormalizedValue {
  amount: number;
  scale: Scale;
  /** amount × scale multiplier, in base units of the original currency (no FX conversion is ever applied). */
  baseAmount: number;
  currency: string | null;
  unit: string | null;
  percent: boolean;
  method: 'deterministic';
}

export interface ValueSupport {
  check: CheckResult;
  normalized: NormalizedValue | null;
  /** Sentence containing the supporting figure, for classification and period checks. */
  sentence: string | null;
  figure: { start: number; end: number } | null;
}

const isPercentUnit = (u: string | null) => !!u && /^(%|percent|per ?cent|pct)$/i.test(u.trim());

/**
 * D: the quotation must contain the extracted figure at the extracted scale (lakh/crore/million normalised), with a
 * consistent currency and unit. Every figure stated in the raw value must also appear in the quotation.
 */
export function checkValue(f: { raw: string; value: number | string | null; scale: string | null; currency: string | null; unit: string | null }, quotes: string[]): ValueSupport {
  const fail = (reason: string): ValueSupport => ({ check: { outcome: 'fail', reason: tag('value', reason) }, normalized: null, sentence: null, figure: null });
  const unable = (reason: string, extra: Partial<ValueSupport> = {}): ValueSupport => ({ check: { outcome: 'unable_to_verify', reason: tag('value', reason) }, normalized: null, sentence: null, figure: null, ...extra });
  const joined = quotes.join(' \n ');

  // Every figure in the raw value must be present in a quote (raw is meant to be verbatim).
  for (const rm of numberMentions(f.raw)) {
    if (!numberMentions(joined).some((qm) => qm.percent === rm.percent && Math.abs(qm.value * SCALE_MULTIPLIER[qm.scale] - rm.value * SCALE_MULTIPLIER[rm.scale]) < 0.5)) {
      return fail(`raw value states ${rm.value}${rm.percent ? '%' : rm.scale === 'units' ? '' : ` ${rm.scale}`}, which is not in the cited quotation`);
    }
  }

  if (typeof f.value !== 'number') {
    if (typeof f.value === 'string' && /\d/.test(f.value) && !/\d/.test(f.raw)) return fail('value contains figures but the raw value does not; numeric values need a numeric field');
    const rawN = norm(f.raw);
    if (quotes.some((q) => norm(q).includes(rawN))) return { check: { outcome: 'pass', reason: null }, normalized: null, sentence: null, figure: null };
    const words = rawN.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
    const q = norm(joined);
    const overlap = words.length ? words.filter((w) => q.includes(w)).length / words.length : 0;
    return unable(`raw value is not verbatim in the quotation (word overlap ${Math.round(overlap * 100)}%); a paraphrase needs Admin review`);
  }

  const percent = isPercentUnit(f.unit);
  const scaleText = (f.scale ?? 'units').toLowerCase();
  if (!isScale(scaleText)) return unable(`scale "${f.scale}" is not supported for deterministic normalisation (use units, thousand, lakh, crore or million)`);
  const target = f.value * SCALE_MULTIPLIER[scaleText];

  for (const q of quotes) {
    for (const s0 of sentences(q)) {
      // numberMentions indexes into the comma-stripped text; use the same text for figure positions and label search.
      const s = { text: s0.text.replace(/(\d),(?=\d)/g, '$1') };
      for (const m of numberMentions(s.text)) {
        if (m.percent !== percent) continue;
        const exact = m.value === f.value && m.scale === scaleText;
        const equivalent = !percent && Math.abs(m.value * SCALE_MULTIPLIER[m.scale] - target) < 0.5;
        if (!exact && !equivalent) continue;
        const stated = currencyIn(s.text);
        if (f.currency && stated && stated !== f.currency.toUpperCase()) {
          return fail(`currency ${f.currency} contradicts the quotation, which states ${stated}`);
        }
        const normalized: NormalizedValue = { amount: f.value, scale: scaleText, baseAmount: target, currency: f.currency ? f.currency.toUpperCase() : null, unit: f.unit, percent, method: 'deterministic' };
        const token = /^[\s(-]*(?:₹|rs\.?|inr)?\s*\d+(?:\.\d+)?\s*(?:%|percent\b)?\s*(?:cr|crs|crores?|l|lacs?|lakhs?|mn|millions?|k|thousand)?\b/.exec(s.text.slice(m.index));
        const figure = { start: m.index, end: m.index + (token ? token[0].length : String(m.value).length) };
        if (f.currency && !stated) return unable(`currency ${f.currency} is not stated in the cited sentence`, { normalized, sentence: s.text, figure });
        return { check: { outcome: 'pass', reason: null }, normalized, sentence: s.text, figure };
      }
    }
  }
  // Diagnose the most common mistakes precisely.
  const all = numberMentions(joined).filter((m) => m.percent === percent);
  const sameNumber = all.find((m) => m.value === f.value);
  if (sameNumber) return fail(`value ${f.value} ${scaleText} does not match the quotation, which states ${sameNumber.value} ${sameNumber.scale}; correct the scale`);
  if (percent && numberMentions(joined).some((m) => m.value === f.value)) return fail(`value ${f.value}% is not stated as a percentage in the quotation`);
  return fail(`value ${f.value}${percent ? '%' : ` ${scaleText}`} is not stated in the cited quotation`);
}

// ---------- classification ----------

const PROPOSAL_CUES = /\b(seek\w*|looking to raise|plan\w* to raise|propos\w*|offer\w*|intend\w*|want to raise|to raise|raising)\b/;

/**
 * G: the figure's nearest category label must be the claimed category. Metrics outside the deterministic categories
 * cannot be classified by rule and are left for Admin review.
 */
export function checkClassification(metric: string, valueSupport: ValueSupport, quotes: string[]): { check: CheckResult; category: MetricCategory | null } {
  const category = metricCategory(metric);
  if (!category) {
    return { category, check: { outcome: 'unable_to_verify', reason: tag('classification', `metric "${metric || '(none)'}" is outside the deterministic financial categories; Admin to confirm what the figure measures`) } };
  }
  const rule = ruleOf(category);
  const scope = valueSupport.sentence ? [valueSupport.sentence] : quotes.map((q) => norm(q));
  for (const s of scope) {
    if (valueSupport.figure && valueSupport.sentence === s) {
      const near = nearestCue(s, valueSupport.figure.start, valueSupport.figure.end);
      if (!near) return { category, check: { outcome: 'fail', reason: tag('classification', `the quotation gives no ${rule.label} label for this figure; a matching number is not proof of what it measures`) } };
      if (near.cat !== category) {
        return { category, check: { outcome: 'fail', reason: tag('classification', `the figure is described as ${ruleOf(near.cat).label} in the quotation, not ${rule.label}`) } };
      }
      return { category, check: { outcome: 'pass', reason: null } };
    }
    const cues = cuesIn(s);
    if (cues.some((c) => c.cat === category)) return { category, check: { outcome: 'pass', reason: null } };
  }
  return { category, check: { outcome: 'fail', reason: tag('classification', `the quotation does not describe a ${rule.label}`) } };
}

/** Kind consistency: an amount being sought is a proposal, never an existing actual. */
export function proposalWording(quotes: string[]): boolean {
  return quotes.some((q) => PROPOSAL_CUES.test(norm(q)));
}

// ---------- period ----------

export interface PeriodInfo {
  original: string | null;
  endDate: string | null;
  nature: 'historical' | 'current' | 'projected' | 'proposed_terms' | 'not_applicable';
}

function endYearOf(period: string): number | null {
  const end = periodEndDate(period);
  if (end) return Number(end.slice(0, 4));
  const m = period.match(/\b(19|20)\d{2}\b/g);
  return m ? Number(m[m.length - 1]) : null;
}

/** Period mentions in text as sets of acceptable years (FY ranges expose their end year; a plain year itself). */
function periodMentions(text: string): Array<{ text: string; years: number[] }> {
  const t = norm(text);
  const out: Array<{ text: string; years: number[] }> = [];
  const yr = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));
  const consumed: Array<[number, number]> = [];
  let m: RegExpExecArray | null;
  const fy = /\bfy\s?'?(\d{2,4})(?:\s*[-/]\s*(\d{2,4}))?\b/g;
  while ((m = fy.exec(t))) {
    out.push({ text: m[0], years: [m[2] ? yr(m[2]) : yr(m[1])] });
    consumed.push([m.index, m.index + m[0].length]);
  }
  const range = /\b((?:19|20)\d{2})\s*[-/]\s*(\d{2}|(?:19|20)\d{2})\b/g;
  while ((m = range.exec(t))) {
    if (consumed.some(([a, b]) => m!.index >= a && m!.index < b)) continue;
    out.push({ text: m[0], years: [yr(m[2])] });
    consumed.push([m.index, m.index + m[0].length]);
  }
  const plain = /\b(?:19|20)\d{2}\b/g;
  while ((m = plain.exec(t))) {
    if (consumed.some(([a, b]) => m!.index >= a && m!.index < b)) continue;
    out.push({ text: m[0], years: [Number(m[0])] });
  }
  return out;
}

/** F: the stated period must appear in the quotation; a different period there is a hard failure. */
export function checkPeriod(period: string | null, quotes: string[], locationText: string | null): CheckResult {
  if (!period) return { outcome: 'not_applicable', reason: null };
  const year = endYearOf(period);
  if (year === null) return { outcome: 'unable_to_verify', reason: tag('period', `period "${period}" is not in a recognised format (FY2023-24, FY24, 2024, 2024-03)`) };
  const inQuote = quotes.flatMap((q) => periodMentions(q));
  if (inQuote.some((p) => p.years.includes(year))) return { outcome: 'pass', reason: null };
  if (inQuote.length) return { outcome: 'fail', reason: tag('period', `the quotation states ${inQuote.map((p) => p.text).join(', ')}, not ${period}`) };
  if (locationText && periodMentions(locationText).some((p) => p.years.includes(year))) {
    return { outcome: 'unable_to_verify', reason: tag('period', `${period} appears elsewhere at the cited location but not in the quotation; Admin to confirm it applies to this figure`) };
  }
  return { outcome: 'unable_to_verify', reason: tag('period', `${period} is not stated in the cited evidence; the period may not be inferred`) };
}

export function periodInfo(period: string | null, kind: string): PeriodInfo {
  const endDate = period ? periodEndDate(period) : null;
  const nature: PeriodInfo['nature'] = kind === 'forecast' ? 'projected' : kind === 'proposal' ? 'proposed_terms' : kind === 'claimed_actual' ? (period ? 'historical' : 'current') : 'not_applicable';
  return { original: period, endDate, nature };
}

// ---------- entities ----------

export type EntityType = 'venture' | 'company' | 'person' | 'project' | 'property' | 'product' | 'unknown';
export interface TrustedEntity { id: string; name: string; type: EntityType }
export interface EntityRecord {
  /** Trusted identifier from an authoritative record, or null. Never invented. */
  id: string | null;
  /** Grouping key within this run. Prefixed "unresolved:" when it is not an authoritative identifier. */
  key: string;
  description: string;
  type: EntityType;
  typeBasis: 'trusted_record' | 'heuristic';
  resolution: 'trusted' | 'ambiguous_similar_name' | 'unresolved';
  note: string | null;
}

const ORG_SUFFIX = /\b(private limited|pvt\.? ltd\.?|pvt|ltd\.?|limited|llp|inc\.?|incorporated|co\.?|company|corp\.?|corporation)\b/g;
export function entityName(name: string): string {
  return norm(name).replace(ORG_SUFFIX, ' ').replace(/^the\s+/, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
const significant = (name: string) => entityName(name).split(' ').filter((w) => w.length >= 3);

function heuristicType(subject: string): EntityType {
  const t = norm(subject);
  if (/\b(private limited|pvt|ltd|limited|llp|inc|corporation|company)\b/.test(t)) return 'company';
  if (/\b(project|tower|phase|block|film|movie|series|production)\b/.test(t)) return 'project';
  if (/\b(land|plot|site|property|acres?|building|factory|plant|premises|warehouse)\b/.test(t)) return 'property';
  if (/\b(product|brand|sku|model)\b/.test(t)) return 'product';
  if (/^[A-Z][a-z]+(?:\s[A-Z][a-z.]+){1,3}$/.test(subject.trim())) return 'person';
  return 'unknown';
}

export function resolveEntity(subject: string, trusted: TrustedEntity[]): EntityRecord {
  const n = entityName(subject);
  const exact = trusted.find((t) => entityName(t.name) === n && n.length > 0);
  if (exact) return { id: exact.id, key: exact.id, description: subject, type: exact.type, typeBasis: 'trusted_record', resolution: 'trusted', note: null };
  const subj = new Set(significant(subject));
  const similar = trusted.find((t) => significant(t.name).some((w) => subj.has(w)));
  const base = { id: null, key: `unresolved:${n || norm(subject)}`, description: subject, type: heuristicType(subject), typeBasis: 'heuristic' as const };
  if (similar) return { ...base, resolution: 'ambiguous_similar_name', note: `"${subject}" resembles the trusted entity "${similar.name}" but is not the same name; Admin to confirm whether they are the same entity` };
  return { ...base, resolution: 'unresolved', note: 'no trusted record identifies this entity; original description preserved for Admin review' };
}

const ORG_IN_TEXT = /\b([A-Z][A-Za-z0-9&]*(?:\s+[A-Z][A-Za-z0-9&]*){0,4})\s+(Pvt\.?\s+Ltd\.?|Private Limited|Ltd\.?|Limited|LLP|Inc\.?)/g;
/** In a founder-authored source, first-person wording and "the company" refer to the founder's own venture. */
const FIRST_PERSON = /\b(we|our|us|i|my|the company|our company|the business)\b/;

/**
 * E: the quotation must be about the entity the fact is attributed to. A different organisation with a similar name
 * in the quotation is a hard failure (classic cross-entity contamination); other uncertainty goes to Admin review.
 */
export function checkEntity(subject: string, entity: EntityRecord, quotes: string[], founderAuthored: boolean, trusted: TrustedEntity[]): CheckResult {
  const subjName = entityName(subject);
  const subjWords = new Set(significant(subject));
  const named = quotes.flatMap((q) => [...q.matchAll(ORG_IN_TEXT)].map((m) => `${m[1]} ${m[2]}`.trim()));
  const sameAsSubject = (o: string) => entityName(o) === subjName || (entity.id !== null && trusted.some((t) => t.id === entity.id && entityName(t.name) === entityName(o)));
  for (const o of named) {
    if (sameAsSubject(o)) continue;
    if (significant(o).some((w) => subjWords.has(w))) {
      return { outcome: 'fail', reason: tag('entity', `the quotation refers to "${o}", a different entity with a name similar to "${subject}"`) };
    }
  }
  if (named.some(sameAsSubject)) return { outcome: 'pass', reason: null };
  const q = norm(quotes.join(' '));
  if (subjWords.size && [...subjWords].every((w) => q.includes(w))) return { outcome: 'pass', reason: null };
  if (named.length) return { outcome: 'unable_to_verify', reason: tag('entity', `the quotation names ${named.join(', ')} but not "${subject}"; attribution needs Admin review`) };
  if (founderAuthored && FIRST_PERSON.test(q) && (entity.type === 'venture' || entity.type === 'company' || entity.resolution === 'trusted')) return { outcome: 'pass', reason: null };
  if (subjWords.size && [...subjWords].some((w) => q.includes(w))) return { outcome: 'pass', reason: null };
  return { outcome: 'unable_to_verify', reason: tag('entity', `the quotation does not identify "${subject}"; attribution needs Admin review`) };
}

// ---------- origin and status derivation ----------

export function originOf(kind: string, visualOnly: boolean, sourceKind: SourceKind | null): Origin {
  if (kind === 'calculation') return 'derived_calculation';
  if (visualOnly) return 'ai_interpretation';
  if (sourceKind === 'meeting_transcript') return 'meeting_transcript';
  if (sourceKind === 'founder_questionnaire') return 'founder_provided';
  return 'uploaded_document';
}

export function deriveFactStatuses(input: {
  checks: CheckOutcome[];
  ambiguous: boolean;
  conflicting: boolean;
  visualOnly: boolean;
  calculation: boolean;
  entityResolved: boolean;
  origin: Origin;
}): FactStatuses {
  let evidenceValidation: EvidenceValidation = 'supported';
  if (input.checks.includes('fail')) evidenceValidation = 'unsupported';
  else if (input.conflicting) evidenceValidation = 'conflicting';
  else if (input.ambiguous) evidenceValidation = 'ambiguous';
  else if (input.visualOnly || input.calculation || input.checks.includes('unable_to_verify')) evidenceValidation = 'unable_to_verify';
  const verification: Verification = evidenceValidation === 'supported' ? 'source_confirmed' : 'unverified';
  const review: ReviewStatus = evidenceValidation === 'conflicting' ? 'requires_clarification'
    : evidenceValidation !== 'supported' || !input.entityResolved ? 'requires_admin_review' : 'pending';
  return { completeness: 'provided', evidenceValidation, verification, review, origin: input.origin };
}

/** Model-supplied trust states are never accepted; the keys below are reported and discarded. */
export const UNTRUSTED_STATUS_KEYS = [
  'independentlyVerified', 'verified', 'verification', 'verificationStatus', 'review', 'reviewStatus', 'approved', 'approval',
  'published', 'publication', 'statuses', 'evidenceValidation', 'validation', 'entityId',
] as const;
