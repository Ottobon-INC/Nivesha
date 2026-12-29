// Stage 2: deterministic financial parsing. Exact decimal arithmetic (BigInt rationals, never binary floating point
// for comparisons), amount mentions with Indian/international grouping, scales, signs, percentages, qualifiers,
// ranges, zero versus unavailable, financial periods and reporting frequency.
// No currency is ever converted, and no currency, period or frequency is ever inferred when the text does not state it.
import { normaliseForMatch } from './agentContracts.ts';

const norm = (t: string) => normaliseForMatch(t);

// ---------- exact decimal arithmetic ----------

const babs = (x: bigint) => (x < 0n ? -x : x);
function gcd(a: bigint, b: bigint): bigint {
  a = babs(a);
  b = babs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1n;
}

/** Exact rational number. All financial comparisons and calculations use this, never floats. */
export class Dec {
  readonly n: bigint;
  readonly d: bigint;
  constructor(n: bigint, d: bigint = 1n) {
    if (d === 0n) throw new RangeError('division by zero');
    if (d < 0n) [n, d] = [-n, -d];
    const g = gcd(n, d);
    this.n = n / g;
    this.d = d / g;
  }
  static parse(text: string): Dec {
    const m = text.trim().replace(/,/g, '').match(/^(-)?(\d+)(?:\.(\d+))?$/);
    if (!m) throw new RangeError(`not a decimal number: "${text}"`);
    const frac = m[3] ?? '';
    const n = BigInt(m[2] + frac) * (m[1] ? -1n : 1n);
    return new Dec(n, 10n ** BigInt(frac.length));
  }
  static of(x: number | string | bigint): Dec {
    if (typeof x === 'bigint') return new Dec(x);
    if (typeof x === 'string') return Dec.parse(x);
    if (!Number.isFinite(x)) throw new RangeError('not a finite number');
    // Shortest round-trip decimal representation of the number as written (e.g. 8.5, not 8.4999...).
    const s = String(x);
    if (/e/i.test(s)) return Dec.parse(x.toFixed(20).replace(/0+$/, '').replace(/\.$/, ''));
    return Dec.parse(s);
  }
  add(o: Dec) { return new Dec(this.n * o.d + o.n * this.d, this.d * o.d); }
  sub(o: Dec) { return new Dec(this.n * o.d - o.n * this.d, this.d * o.d); }
  mul(o: Dec) { return new Dec(this.n * o.n, this.d * o.d); }
  div(o: Dec) {
    if (o.n === 0n) throw new RangeError('division by zero');
    return new Dec(this.n * o.d, this.d * o.n);
  }
  neg() { return new Dec(-this.n, this.d); }
  abs() { return new Dec(babs(this.n), this.d); }
  cmp(o: Dec) { const x = this.n * o.d - o.n * this.d; return x === 0n ? 0 : x < 0n ? -1 : 1; }
  eq(o: Dec) { return this.cmp(o) === 0; }
  isZero() { return this.n === 0n; }
  /** Exact decimal string when finite, otherwise rounded half away from zero to `places`. */
  toString(places = 6): string {
    const sign = this.n < 0n ? '-' : '';
    const n = babs(this.n);
    const scale = 10n ** BigInt(places);
    let q = (n * scale) / this.d;
    const r = (n * scale) % this.d;
    if (r * 2n >= this.d) q += 1n;
    const s = q.toString().padStart(places + 1, '0');
    const out = places ? `${s.slice(0, -places)}.${s.slice(-places)}`.replace(/\.?0+$/, '') : s;
    return out === '0' ? '0' : sign + out;
  }
  toNumber(): number { return Number(this.toString(12)); }
}

// ---------- scales, currencies, units ----------

export type FinScale = 'units' | 'thousand' | 'lakh' | 'crore' | 'million' | 'billion';
export const FIN_SCALE: Record<FinScale, Dec> = {
  units: new Dec(1n), thousand: new Dec(1000n), lakh: new Dec(100000n), crore: new Dec(10000000n), million: new Dec(1000000n), billion: new Dec(1000000000n),
};
export const isFinScale = (s: string): s is FinScale => s in FIN_SCALE;
const SCALE_WORD = /^(thousand|k|lakhs?|lacs?|lac|crores?|crs?|cr|millions?|mn|billions?|bn)\b\.?/;
function scaleOf(word: string): FinScale {
  if (/^(thousand|k)$/.test(word)) return 'thousand';
  if (/^(lakhs?|lacs?|lac)$/.test(word)) return 'lakh';
  if (/^(crores?|crs?|cr)$/.test(word)) return 'crore';
  if (/^(millions?|mn)$/.test(word)) return 'million';
  return 'billion';
}

export type Currency = 'INR' | 'USD' | 'EUR' | 'GBP';
const CUR_PREFIX: Array<[RegExp, Currency]> = [
  [/(₹|\brs\.?|\binr)\s*$/, 'INR'], [/(us\$|\$|\busd)\s*$/, 'USD'], [/(€|\beur)\s*$/, 'EUR'], [/(£|\bgbp)\s*$/, 'GBP'],
];
const CUR_SUFFIX: Array<[RegExp, Currency]> = [
  [/^\s*(inr|rupees?)\b/, 'INR'], [/^\s*(usd|dollars?)\b/, 'USD'], [/^\s*(eur|euros?)\b/, 'EUR'], [/^\s*(gbp|pounds? sterling)\b/, 'GBP'],
];
/** Currency stated anywhere in a text (symbol, code or word); null when none is stated. */
export function currencyStated(text: string): Currency[] {
  const t = norm(text);
  const out = new Set<Currency>();
  if (/₹|\brs\b\.?|\binr\b|\brupees?\b/.test(t)) out.add('INR');
  if (/\$|\busd\b|\bdollars?\b/.test(t)) out.add('USD');
  if (/€|\beur\b|\beuros?\b/.test(t)) out.add('EUR');
  if (/£|\bgbp\b|\bpounds? sterling\b/.test(t)) out.add('GBP');
  return [...out];
}

const UNIT_SUFFIX = /^\s*(sq\.?\s?(?:ft|feet|yd|yards?|m|metres?|meters?)\.?|square (?:feet|yards?|metres?)|acres?|beds?|pairs?|units?|tonnes?|tons?|mw|kw|storeys?|floors?|employees?|cellars?)\b/;
export type Frequency = 'monthly' | 'quarterly' | 'annual' | 'run_rate' | 'ytd';
const FREQ_SUFFIX: Array<[RegExp, Frequency]> = [
  [/^\s*(?:\/|per|a|every)\s*(?:month|mo|mth)\b|^\s*monthly\b|^\s*p\.?\s?m\.?(?![a-z])/, 'monthly'],
  [/^\s*(?:\/|per|a)\s*(?:quarter|qtr)\b|^\s*quarterly\b/, 'quarterly'],
  [/^\s*(?:\/|per|a)\s*(?:annum|year|yr)\b|^\s*(?:annually|yearly|p\.?\s?a\.?(?![a-z]))/, 'annual'],
  [/^[^.;]{0,6}\b(?:annuali[sz]ed )?run.?rate\b|^\s*arr\b/, 'run_rate'],
];
/** Frequency words in the text before a figure (same clause). */
export function frequencyBefore(prefix: string): Frequency | null {
  const t = norm(prefix);
  if (/\b(ytd|year[- ]to[- ]date)\b/.test(t)) return 'ytd';
  if (/\b(annuali[sz]ed|run.?rate|arr)\b/.test(t)) return 'run_rate';
  if (/\b(monthly|per month|a month|each month)\b/.test(t)) return 'monthly';
  if (/\b(quarterly|per quarter)\b/.test(t)) return 'quarterly';
  if (/\b(annual|annually|yearly|per annum|full[- ]year)\b/.test(t)) return 'annual';
  return null;
}

// ---------- periods ----------

export type PeriodType = 'fy' | 'quarter' | 'half' | 'month' | 'calendar_year' | 'year' | 'ytd' | 'relative';
export interface PeriodSpec {
  text: string;
  type: PeriodType;
  /** Canonical key; equal keys denote the same period. */
  key: string;
  /** Year whose end the period falls in (FY end year for fiscal periods); null for relative periods. */
  endYear: number | null;
  start: number;
  end: number;
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const yr = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));

/** Periods stated in a text, in order. Overlapping matches keep the most specific (first matching rule). */
export function parsePeriods(text: string): PeriodSpec[] {
  const t = norm(text);
  const out: PeriodSpec[] = [];
  const taken: Array<[number, number]> = [];
  const add = (m: RegExpExecArray, type: PeriodType, key: string, endYear: number | null) => {
    const [s, e] = [m.index, m.index + m[0].length];
    if (taken.some(([a, b]) => s < b && e > a)) return;
    taken.push([s, e]);
    out.push({ text: m[0].trim(), type, key, endYear, start: s, end: e });
  };
  const run = (re: RegExp, f: (m: RegExpExecArray) => void) => { const g = new RegExp(re.source, 'g'); let m: RegExpExecArray | null; while ((m = g.exec(t))) f(m); };
  run(/\b(?:ytd|year[- ]to[- ]date)\s*(?:fy\s?'?(\d{2,4})(?:\s*-\s*(\d{2,4}))?)?/, (m) => { const y = m[2] ? yr(m[2]) : m[1] ? yr(m[1]) : null; add(m, 'ytd', `ytd:${y ?? '?'}`, y); });
  run(/\b(\d{1,2})m\s?fy\s?'?(\d{2,4})(?:\s*-\s*(\d{2,4}))?\b/, (m) => { const y = yr(m[3] ?? m[2]); add(m, 'ytd', `ytd:${y}:${m[1]}m`, y); });
  run(/\bq([1-4])\s?(fy)?\s?'?(\d{2,4})(?:\s*-\s*(\d{2,4}))?\b/, (m) => { const y = yr(m[4] ?? m[3]); add(m, 'quarter', `q:${m[2] ? 'fy' : 'cy'}${y}:${m[1]}`, y); });
  run(/\bh([12])\s?(fy)?\s?'?(\d{2,4})(?:\s*-\s*(\d{2,4}))?\b/, (m) => { const y = yr(m[4] ?? m[3]); add(m, 'half', `h:${m[2] ? 'fy' : 'cy'}${y}:${m[1]}`, y); });
  run(/\b(?:fy|financial year|fiscal year|fiscal)\s?'?(\d{2,4})(?:\s*[-/]\s*(\d{2,4}))?\b/, (m) => { const y = m[2] ? yr(m[2]) : yr(m[1]); add(m, 'fy', `fy:${y}`, y); });
  run(/\b(?:cy|calendar year)\s?(\d{4})\b/, (m) => add(m, 'calendar_year', `cy:${m[1]}`, Number(m[1])));
  run(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?[\s-]?'?(\d{4}|\d{2})\b/, (m) => { const y = yr(m[2]); const mo = MONTHS.indexOf(m[1]) + 1; add(m, 'month', `month:${y}-${String(mo).padStart(2, '0')}`, y); });
  run(/\b((?:19|20)\d{2})-(0[1-9]|1[0-2])\b(?!\s*-)/, (m) => add(m, 'month', `month:${m[1]}-${m[2]}`, Number(m[1])));
  run(/\b((?:19|20)\d{2})\s?[-/–]\s?(\d{2}|(?:19|20)\d{2})\b/, (m) => { const y = yr(m[2]); add(m, 'fy', `fy:${y}`, y); });
  run(/\b(?:year|yr|y)[- ]?(\d{1,2})\b/, (m) => add(m, 'relative', `rel:year:${Number(m[1])}`, null));
  run(/\b(?:month|m)[- ]?(\d{1,2})(?:\s*[-–]\s*m?(\d{1,2}))?\b/, (m) => add(m, 'relative', m[2] ? `rel:months:${Number(m[1])}-${Number(m[2])}` : `rel:month:${Number(m[1])}`, null));
  run(/\b(?:19|20)\d{2}\b/, (m) => add(m, 'year', `year:${m[0]}`, Number(m[0])));
  return out.sort((a, b) => a.start - b.start);
}

/** Parses a fact's declared period. Null when the format is not recognised. */
export function parsePeriodSpec(period: string): PeriodSpec | null {
  const p = parsePeriods(period);
  return p.length === 1 ? p[0] : p.length > 1 ? p[p.length - 1] : null;
}

export type PeriodMatch = 'same' | 'different' | 'basis_ambiguous';
/** Compares a declared period with a stated one. A plain year never silently equals a fiscal or calendar year. */
export function comparePeriods(a: PeriodSpec, b: PeriodSpec): PeriodMatch {
  if (a.key === b.key) return 'same';
  if (a.type === 'relative' || b.type === 'relative') return 'different';
  if ((a.type === 'ytd') !== (b.type === 'ytd')) return 'different';
  const yearish = (x: PeriodSpec) => x.type === 'year' || x.type === 'fy' || x.type === 'calendar_year';
  if (yearish(a) && yearish(b)) return a.endYear === b.endYear && (a.type === 'year' || b.type === 'year') ? 'basis_ambiguous' : 'different';
  return 'different';
}

// ---------- amount mentions ----------

export type Qualifier = 'exact' | 'approximate' | 'range' | 'at_least' | 'at_most';
export interface AmountMention {
  text: string;
  start: number;
  end: number;
  value: Dec;
  max: Dec | null;
  scale: FinScale;
  base: Dec;
  baseMax: Dec | null;
  currency: Currency | null;
  currencyEvidence: 'symbol_or_code' | 'word' | null;
  percent: boolean;
  negative: boolean;
  /** Accounting parentheses: may be a negative amount or an aside; never resolved automatically. */
  signAmbiguous: boolean;
  /** The digits exactly as written (for stated precision). */
  numberText: string;
  qualifier: Qualifier;
  unit: string | null;
  frequency: Frequency | null;
  grouping: 'none' | 'indian' | 'international' | 'unrecognised';
}

const NUM = /\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;
function grouping(s: string): AmountMention['grouping'] {
  if (!s.includes(',')) return 'none';
  const intPart = s.split('.')[0];
  if (/^\d{1,3}(,\d{3})+$/.test(intPart)) return 'international';
  if (/^\d{1,2}(,\d{2})+,\d{3}$/.test(intPart)) return 'indian';
  return 'unrecognised';
}
const APPROX = /(about|approx\.?|approximately|around|roughly|nearly|almost|circa|~|some|estimated at)\s*$/;
const AT_LEAST = /(over|more than|above|at least|exceeding|in excess of|minimum of|upwards of|not less than)\s*$/;
const AT_MOST = /(up to|upto|less than|below|under|at most|maximum of|not more than|not exceeding|capped at)\s*$/;

/**
 * Every amount stated in a text (normalised text coordinates). Numbers inside stated periods (FY2023-24, Q1, M4,
 * Year 1) and numbers glued to letters (A320, 2nd) are not amounts.
 */
export function amountMentions(text: string): AmountMention[] {
  const t = norm(text);
  const periods = parsePeriods(text);
  const singles: AmountMention[] = [];
  let m: RegExpExecArray | null;
  const g = new RegExp(NUM.source, 'g');
  while ((m = g.exec(t))) {
    const s = m.index;
    const e = s + m[0].length;
    if (periods.some((p) => s < p.end && e > p.start)) continue;
    if (/[a-z]$/.test(t.slice(Math.max(0, s - 1), s)) || /^[a-z](?![a-z])|^(st|nd|rd|th)\b/.test(t.slice(e, e + 3)) && !SCALE_WORD.test(t.slice(e))) continue;
    const before = t.slice(Math.max(0, s - 24), s);
    let after = t.slice(e);
    let end = e;
    let percent = false;
    const pm = after.match(/^\s*(%|percent\b|per cent\b)/);
    if (pm) { percent = true; end += pm[0].length; after = t.slice(end); }
    let scale: FinScale = 'units';
    const sm = after.match(/^\s*/)![0];
    const sw = after.slice(sm.length).match(SCALE_WORD);
    if (!percent && sw) { scale = scaleOf(sw[1]); end += sm.length + sw[0].length; after = t.slice(end); }
    // Sign: a leading minus is negative; accounting parentheses "(5)" may be negative or an aside, so they are marked
    // ambiguous rather than guessed.
    const bt = before.replace(/\s+$/, '');
    const CUR_TAIL = /(₹|rs\.?|inr|us\$|\$|usd|€|eur|£|gbp)$/;
    const signText = bt.replace(CUR_TAIL, '').replace(/\s+$/, '');
    // A minus sign must touch the figure or its currency sign ("-₹2", "-2"); a spaced dash ("Use of Funds — ₹48") is a
    // separator, never a sign.
    const minus = /(^|[\s(:=])[-−]$/.test(before.replace(/(₹|rs\.?|inr|us\$|\$|usd|€|eur|£|gbp)\s*$/, ''));
    const parenSign = signText.endsWith('(') && /^\s*\)/.test(t.slice(end));
    let currency: Currency | null = null;
    let currencyEvidence: AmountMention['currencyEvidence'] = null;
    const prefixCur = CUR_PREFIX.find(([rx]) => rx.test(bt) || rx.test(bt.replace(/[(\-−]\s*$/, '').replace(/\s+$/, '')));
    if (prefixCur) { currency = prefixCur[1]; currencyEvidence = 'symbol_or_code'; }
    const suf = CUR_SUFFIX.find(([rx]) => rx.test(after));
    if (!currency && suf) { currency = suf[1]; currencyEvidence = 'word'; }
    const unitM = after.match(UNIT_SUFFIX);
    const unit = unitM ? unitM[1].replace(/\s+/g, ' ').replace(/\.$/, '') : null;
    const freq = FREQ_SUFFIX.find(([rx]) => rx.test(after.slice(0, 40)))?.[1] ?? null;
    const negative = minus;
    let qualifier: Qualifier = 'exact';
    const head = signText.replace(/[(\-−]$/, '').replace(CUR_TAIL, '').replace(/\s+$/, ' ');
    if (APPROX.test(head)) qualifier = 'approximate';
    else if (AT_LEAST.test(head) || /^\s*\+/.test(after)) qualifier = 'at_least';
    else if (AT_MOST.test(head)) qualifier = 'at_most';
    if (/^\s*\+/.test(after)) end += after.match(/^\s*\+/)![0].length;
    const value = Dec.parse(m[0]);
    singles.push({
      text: t.slice(s, end), start: s, end, value: negative ? value.neg() : value, max: null, scale, base: (negative ? value.neg() : value).mul(FIN_SCALE[scale]), baseMax: null,
      currency, currencyEvidence, percent, negative, signAmbiguous: parenSign, qualifier, unit, frequency: freq, grouping: grouping(m[0]), numberText: m[0],
    });
  }
  // Ranges: "10-12 crore", "₹10 crore to ₹12 crore", "between 10 and 12 crore", "120-160 beds".
  const out: AmountMention[] = [];
  for (let i = 0; i < singles.length; i += 1) {
    const a = singles[i];
    const b = singles[i + 1];
    if (b && !a.negative && !b.negative) {
      const gap = t.slice(a.end, b.start);
      const between = /\bbetween\s*(₹|rs\.?|inr|\$)?\s*$/.test(t.slice(Math.max(0, a.start - 12), a.start)) && /^\s*and\s*(₹|rs\.?|inr|\$)?\s*$/.test(gap);
      // "from X to Y" is a change between two figures, not a range.
      const fromTo = /^\s*to\s/.test(gap) && /\bfrom\s*(₹|rs\.?|inr|\$|usd)?\s*$/.test(t.slice(Math.max(0, a.start - 12), a.start));
      if (!fromTo && (/^\s*(-|–|—|to)\s*(₹|rs\.?|inr|\$|usd)?\s*$/.test(gap) || between)) {
        const scale = a.scale !== 'units' ? a.scale : b.scale;
        const sameShape = a.percent === b.percent && (a.scale === 'units' || b.scale === 'units' || a.scale === b.scale);
        if (sameShape) {
          const lo = a.value.mul(FIN_SCALE[a.scale === 'units' ? scale : a.scale]);
          const hi = b.value.mul(FIN_SCALE[b.scale === 'units' ? scale : b.scale]);
          out.push({
            ...b, text: t.slice(a.start, b.end), start: a.start, value: a.value, max: b.value, scale, base: lo, baseMax: hi,
            currency: a.currency ?? b.currency, currencyEvidence: a.currencyEvidence ?? b.currencyEvidence, qualifier: 'range', percent: a.percent, unit: b.unit ?? a.unit,
          });
          i += 1;
          continue;
        }
      }
    }
    out.push(a);
  }
  return out;
}

/** Zero stated in words ("nil", "zero") versus a figure that is unavailable ("not disclosed", "n/a"). */
export const ZERO_WORDS = /\b(nil|zero)\b/;
export const UNAVAILABLE_WORDS = /\b(not available|n\/a|not disclosed|undisclosed|to be confirmed|tbc|tbd|not yet (determined|known|available)|not provided)\b/;

/** Smallest unit of the last stated digit, as an exact decimal (e.g. "8.5" -> 0.1, "24.00" -> 0.01, "48" -> 1). */
export function statedPrecision(numberText: string): Dec {
  const frac = numberText.replace(/,/g, '').split('.')[1] ?? '';
  return new Dec(1n, 10n ** BigInt(frac.length));
}
