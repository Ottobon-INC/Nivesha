// Stage 2: independent recomputation of model calculations and deterministic reconciliation checks.
// Exact rational arithmetic only. A calculation is recomputed only when every input is accepted, numeric and
// comparable (same currency, compatible period/frequency); otherwise it abstains with the reason. Tolerances are
// explicit: half a unit of the least precise displayed figure.
import { Dec, statedPrecision } from './financial.ts';

export interface CalcInput {
  id: string;
  /** Exact base value (amount × scale); fractions for percentages are handled by `percent`. */
  base: Dec | null;
  percent: boolean;
  currency: string | null;
  unit: string | null;
  period: string | null;
  frequency: string | null;
  evidence: Array<{ sourceId: string; location: string }>;
  /** Evidence status of the input fact; calculations need supported inputs to be validated. */
  status: string;
  /** Approximate/range/lower-bound inputs cannot support an exact recomputation. */
  qualifier: string;
  kind: string;
  /** Entity key of the input fact ("unresolved:..." when the entity is not a trusted one). */
  entityKey: string;
  /** venture | third_party | market | unknown */
  scope: string;
  scenario: string | null;
  periodKey: string | null;
}

/** A recomputation is reported as a material discrepancy if the rounding tolerance exceeds this share of the result. */
export const MAX_RELATIVE_TOLERANCE = new Dec(1n, 100n);

export type CalcResult = 'match' | 'mismatch' | 'unable_to_verify' | 'invalid';
export interface CalculationRecord {
  formula: string;
  /** The formula with input ids replaced by their exact values (audit trail). */
  substituted: string | null;
  inputFactIds: string[];
  inputEvidence: Array<{ factId: string; sourceId: string; location: string }>;
  currency: string | null;
  unit: string | null;
  period: string | null;
  assumptions: string[];
  recomputed: string | null;
  modelValue: string | null;
  difference: string | null;
  tolerance: string | null;
  result: CalcResult;
  reason: string | null;
  /** True when the model result differs from the exact recomputation but lies within the documented tolerance. */
  roundingApplied: boolean;
}

// ---------- safe formula evaluation ----------

type Tok = { t: 'num'; v: Dec } | { t: 'op'; v: string } | { t: 'id'; v: string };
function tokenize(formula: string, ids: string[]): Tok[] | string {
  const out: Tok[] = [];
  const sorted = [...ids].sort((a, b) => b.length - a.length);
  let i = 0;
  const f = formula.replace(/[×x](?=\s*[\d(a-z_])/gi, (m, off) => (/[a-z_]/i.test(formula[off - 1] ?? '') ? m : '*')).replace(/÷/g, '/').replace(/[−–]/g, '-');
  while (i < f.length) {
    const c = f[i];
    if (/\s/.test(c)) { i += 1; continue; }
    const id = sorted.find((x) => f.startsWith(x, i) && !/[\w-]/.test(f[i + x.length] ?? ''));
    if (id) { out.push({ t: 'id', v: id }); i += id.length; continue; }
    const num = f.slice(i).match(/^\d+(?:,\d{2,3})*(?:\.\d+)?/);
    if (num) { out.push({ t: 'num', v: Dec.parse(num[0]) }); i += num[0].length; continue; }
    if ('+-*/()'.includes(c)) { out.push({ t: 'op', v: c }); i += 1; continue; }
    return `formula contains "${f.slice(i, i + 12)}", which is not an input fact id, a number or + - * / ( )`;
  }
  return out;
}
/** Recursive-descent evaluation over exact rationals. Throws on syntax error or division by zero. */
function evaluate(toks: Tok[], val: (id: string) => Dec): Dec {
  let p = 0;
  const peek = () => toks[p];
  const expr = (): Dec => {
    let v = term();
    while (peek()?.t === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = toks[p++].v;
      const r = term();
      v = op === '+' ? v.add(r) : v.sub(r);
    }
    return v;
  };
  const term = (): Dec => {
    let v = factor();
    while (peek()?.t === 'op' && (peek().v === '*' || peek().v === '/')) {
      const op = toks[p++].v;
      const r = factor();
      if (op === '/' && r.isZero()) throw new RangeError('division by zero');
      v = op === '*' ? v.mul(r) : v.div(r);
    }
    return v;
  };
  const factor = (): Dec => {
    const t = toks[p++];
    if (!t) throw new SyntaxError('unexpected end of formula');
    if (t.t === 'num') return t.v;
    if (t.t === 'id') return val(t.v);
    if (t.v === '-') return factor().neg();
    if (t.v === '(') {
      const v = expr();
      if (toks[p++]?.v !== ')') throw new SyntaxError('unbalanced parentheses');
      return v;
    }
    throw new SyntaxError(`unexpected "${t.v}"`);
  };
  const v = expr();
  if (p !== toks.length) throw new SyntaxError('unexpected trailing tokens');
  return v;
}

/** Cycle detection over calculation dependencies; returns the ids that participate in a cycle. */
export function circularIds(deps: Map<string, string[]>): Set<string> {
  const state = new Map<string, 1 | 2>();
  const cyc = new Set<string>();
  const stack: string[] = [];
  const visit = (id: string) => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) { stack.slice(stack.indexOf(id)).forEach((x) => cyc.add(x)); return; }
    state.set(id, 1);
    stack.push(id);
    for (const d of deps.get(id) ?? []) if (deps.has(d)) visit(d);
    stack.pop();
    state.set(id, 2);
  };
  for (const id of deps.keys()) visit(id);
  return cyc;
}

/** Half a unit of the displayed precision of the model's value (e.g. 75.0 -> 0.05, 18.2 -> 0.05, 55 -> 0.5). */
export function toleranceFor(displayed: string): Dec {
  return statedPrecision(displayed).div(new Dec(2n));
}

/**
 * Recomputes a model calculation. `modelValue`/`modelScale` are the model's stated result; `resultPercent` when the
 * result is a percentage (then the ratio is multiplied by 100 unless the formula already multiplies by 100).
 */
export function recompute(
  formula: string,
  inputs: CalcInput[],
  model: { value: number | null; scaleMultiplier: Dec; percent: boolean; currency: string | null; unit: string | null; period: string | null; entityKey?: string },
): CalculationRecord {
  const rec: CalculationRecord = {
    formula, substituted: null, inputFactIds: inputs.map((x) => x.id),
    inputEvidence: inputs.flatMap((x) => x.evidence.map((e) => ({ factId: x.id, ...e }))),
    currency: model.currency, unit: model.unit, period: model.period, assumptions: [],
    recomputed: null, modelValue: model.value === null ? null : String(model.value), difference: null, tolerance: null, result: 'unable_to_verify', reason: null, roundingApplied: false,
  };
  const toks = tokenize(formula, inputs.map((x) => x.id));
  if (typeof toks === 'string') return { ...rec, result: 'invalid', reason: toks };
  const used = new Set(toks.filter((t) => t.t === 'id').map((t) => t.v));
  const unused = inputs.filter((x) => !used.has(x.id)).map((x) => x.id);
  if (!used.size) return { ...rec, result: 'invalid', reason: 'formula does not reference any cited input fact' };
  if (unused.length) rec.assumptions.push(`cited inputs not used by the formula: ${unused.join(', ')}`);
  const live = inputs.filter((x) => used.has(x.id));
  const nonNumeric = live.filter((x) => x.base === null).map((x) => x.id);
  if (nonNumeric.length) return { ...rec, reason: `inputs ${nonNumeric.join(', ')} are not numeric; nothing to recompute` };
  // Entity and scope isolation: one calculation never combines different companies, projects or properties, third-
  // party or market figures, or different scenarios. Unresolved entities cannot be validated.
  const entities = [...new Set(live.map((x) => x.entityKey))];
  if (entities.length > 1) return { ...rec, result: 'invalid', reason: `inputs belong to different entities (${entities.join(', ')}); figures of different companies, projects or properties are never combined` };
  if (model.entityKey && entities[0] !== model.entityKey) return { ...rec, result: 'invalid', reason: `the calculation is attributed to ${model.entityKey}, but its inputs belong to ${entities[0]}` };
  const foreign = live.filter((x) => x.scope === 'third_party' || x.scope === 'market').map((x) => x.id);
  if (foreign.length) return { ...rec, result: 'invalid', reason: `inputs ${foreign.join(', ')} are third-party or market figures, not the venture's own` };
  const scenarios = [...new Set(live.map((x) => x.scenario ?? 'none'))];
  if (scenarios.length > 1) return { ...rec, reason: `inputs come from different scenarios (${scenarios.join(', ')})` };
  const unresolved = entities[0].startsWith('unresolved:');
  // Comparability: mixed currencies are never combined (no FX conversion without an authorised dated rate). The
  // currency must be evidenced in the source for every monetary input; two unstated currencies are not "the same".
  const currencies = [...new Set(live.filter((x) => !x.percent).map((x) => x.currency ?? 'unstated'))];
  if (currencies.length > 1) return { ...rec, reason: `inputs are in different or unstated currencies (${currencies.join(', ')}); no conversion is applied` };
  const currencyUnproven = currencies[0] === 'unstated';
  if (model.currency && currencies[0] && currencies[0] !== 'unstated' && model.currency !== currencies[0] && !model.percent) return { ...rec, result: 'mismatch', reason: `result currency ${model.currency} differs from the input currency ${currencies[0]}` };
  const freqs = [...new Set(live.filter((x) => !x.percent).map((x) => x.frequency ?? 'unstated'))];
  if (freqs.length > 1) return { ...rec, reason: `inputs mix reporting frequencies (${freqs.join(', ')}); monthly, annual and run-rate figures are not combined automatically` };
  const periods = [...new Set(live.filter((x) => !x.percent).map((x) => x.period ?? 'unstated'))];
  const weak = live.filter((x) => x.status !== 'supported').map((x) => `${x.id} (${x.status})`);
  const inexact = live.filter((x) => x.qualifier !== 'exact').map((x) => `${x.id} (${x.qualifier})`);
  if (live.some((x) => x.kind === 'forecast' || x.kind === 'proposal')) rec.assumptions.push('uses projected or proposed inputs; the result is not a historical figure');
  const additive = !toks.some((t) => t.t === 'op' && (t.v === '*' || t.v === '/'));
  const periodKeys = [...new Set(live.filter((x) => !x.percent).map((x) => x.periodKey ?? 'unstated'))];
  if (additive && periodKeys.length > 1) return { ...rec, reason: `the formula adds or subtracts figures from different periods (${periodKeys.join(', ')})` };
  if (periods.length > 1) rec.assumptions.push(`inputs cover different periods (${periods.join(', ')}), as required by the formula`);
  let value: Dec;
  try {
    value = evaluate(toks, (id) => {
      const x = live.find((i) => i.id === id)!;
      return x.percent ? x.base!.div(new Dec(100n)) : x.base!;
    });
  } catch (e) {
    return { ...rec, result: 'invalid', reason: e instanceof RangeError ? 'division by zero' : `formula is not valid arithmetic (${(e as Error).message})` };
  }
  rec.substituted = toks.map((t) => (t.t === 'id' ? live.find((i) => i.id === t.v)!.base!.toString() + (live.find((i) => i.id === t.v)!.percent ? '%' : '') : t.t === 'num' ? t.v.toString() : t.v)).join(' ');
  const multipliesBy100 = /\*\s*100\b|\b100\s*\*/.test(formula);
  if (model.percent && !multipliesBy100) value = value.mul(new Dec(100n));
  const display = model.percent ? value : value.div(model.scaleMultiplier);
  rec.recomputed = display.toString(6);
  if (model.value === null) return { ...rec, reason: 'the model gave no result to compare' };
  const modelDec = Dec.of(model.value);
  const diff = display.sub(modelDec);
  const tol = toleranceFor(String(model.value));
  rec.difference = diff.toString(6);
  rec.tolerance = tol.toString(6);
  const within = diff.abs().cmp(tol) <= 0;
  rec.roundingApplied = within && !diff.isZero();
  if (!within) return { ...rec, result: 'mismatch', reason: `model result ${model.value} differs from the recomputed ${display.toString(4)} by ${diff.toString(4)} (tolerance ±${tol.toString()})` };
  // Rounding may not conceal a material difference: a coarse displayed result cannot be validated.
  if (rec.roundingApplied && !display.isZero() && tol.cmp(display.abs().mul(MAX_RELATIVE_TOLERANCE)) > 0) {
    return { ...rec, result: 'unable_to_verify', reason: `model result ${model.value} is displayed too coarsely to validate: the exact result is ${display.toString(4)} (difference ${diff.toString(4)}), and a ±${tol.toString()} rounding tolerance exceeds 1% of the result` };
  }
  if (currencyUnproven) return { ...rec, result: 'unable_to_verify', reason: 'arithmetic agrees, but the currency of the inputs is not evidenced in the source; arithmetic only, not a verified financial calculation' };
  if (unresolved) return { ...rec, result: 'unable_to_verify', reason: `arithmetic agrees, but the inputs' entity is unresolved (${entities[0]})` };
  if (weak.length) return { ...rec, result: 'unable_to_verify', reason: `arithmetic agrees, but inputs are not fully supported: ${weak.join(', ')}` };
  if (inexact.length) return { ...rec, result: 'unable_to_verify', reason: `arithmetic agrees, but inputs are not exact figures: ${inexact.join(', ')}` };
  return { ...rec, result: 'match', reason: null };
}

/** Annualisation is only ever a labelled derivation, never historical annual revenue. */
export const ANNUALISATION_ASSUMPTION = 'derived annualisation: assumes the monthly figure stays constant for 12 months; not reported or historical annual revenue';

// ---------- reconciliations ----------
//
// Tolerance policy (documented, per check):
//  * Sums (use of funds, capital structure, revenue − total expenses): half a unit of the LEAST precise single figure
//    involved (e.g. ₹38.00 Cr, ₹6.00 Cr, ₹48.00 Cr -> ±₹0.005 Cr). Tolerances are not added across figures, so
//    rounding never accumulates into a hidden discrepancy.
//  * Percent totals (ownership): half a unit of the least precise percentage.
//  * Ratios (margins, growth, implied valuation): half a unit of the stated result's displayed precision.
//  * Materiality: if the tolerance exceeds 1% of the expected value, the check is not passed on rounding; it is
//    reported as requires_review with the exact difference.
//  * Every result carries the exact difference, and roundingApplied when a non-zero difference was tolerated.
// A verified reconciliation needs the same evidenced currency on every monetary figure; when currency is unproven
// the arithmetic is still reported, separately, as an arithmetic-only observation.

export type ReconStatus = 'consistent' | 'inconsistent' | 'incomplete' | 'not_applicable' | 'requires_review';
export interface ArithmeticObservation {
  holds: boolean;
  computed: string;
  expected: string;
  difference: string;
  note: string;
}
export interface Reconciliation {
  check: 'use_of_funds' | 'ownership' | 'equity_valuation' | 'gross_margin' | 'net_margin' | 'growth' | 'capital_structure' | 'revenue_expenses';
  status: ReconStatus;
  factIds: string[];
  formula: string | null;
  expected: string | null;
  computed: string | null;
  difference: string | null;
  tolerance: string | null;
  roundingApplied: boolean;
  currency: string | null;
  assumptions: string[];
  reason: string;
  /** Arithmetic computed on figures that cannot be reconciled financially (e.g. currency not evidenced). */
  arithmetic: ArithmeticObservation | null;
}

export interface ReconFact {
  id: string;
  category: string | null;
  allocation: boolean;
  base: Dec | null;
  numberText: string | null;
  scaleMultiplier: Dec;
  percent: boolean;
  /** Currency evidenced in the source (symbol, code or word at the figure); never the model's unproven field. */
  currency: string | null;
  frequency: string | null;
  periodKey: string | null;
  kind: string;
  status: string;
  qualifier: string;
  entityKey: string;
  role: 'from' | 'to' | null;
  scope: string;
  scenario?: string | null;
}

const HALF = new Dec(1n, 2n);
const halfUnit = (f: ReconFact) => statedPrecision(f.numberText ?? '0').mul(f.percent ? new Dec(1n) : f.scaleMultiplier).mul(HALF);
/** Half a unit of the least precise figure (largest half-unit); never a sum across figures. */
const leastPreciseTol = (fs: ReconFact[]) => fs.map(halfUnit).reduce((a, b) => (b.cmp(a) > 0 ? b : a), new Dec(0n));
const usable = (f: ReconFact) => f.base !== null && f.status !== 'unsupported' && f.status !== 'conflicting' && f.scope === 'venture';
const ZERO = new Dec(0n);

type Verdict = Pick<Reconciliation, 'status' | 'expected' | 'computed' | 'difference' | 'tolerance' | 'roundingApplied' | 'reason'>;
/** Compares computed with expected under the documented tolerance and materiality rule. */
function verdict(computed: Dec, expected: Dec, tol: Dec, words: { ok: string; under: string | null; over: string }, places = 6): Verdict {
  const diff = computed.sub(expected);
  const within = diff.abs().cmp(tol) <= 0;
  const material = !expected.isZero() && tol.cmp(expected.abs().mul(new Dec(1n, 100n))) > 0;
  const base = { expected: expected.toString(places), computed: computed.toString(places), difference: diff.toString(places), tolerance: tol.toString(places), roundingApplied: within && !diff.isZero() };
  if (within && !diff.isZero() && material) return { ...base, status: 'requires_review', roundingApplied: false, reason: `the figures differ by ${diff.toString(4)}, and their displayed precision (±${tol.toString(4)}) is too coarse to treat this as rounding` };
  if (within) return { ...base, status: 'consistent', reason: words.ok + (diff.isZero() ? '' : ` (difference ${diff.toString(4)} within rounding)`) };
  if (diff.cmp(ZERO) < 0 && words.under) return { ...base, status: 'incomplete', reason: words.under };
  return { ...base, status: 'inconsistent', reason: words.over };
}
const currencyOf = (fs: ReconFact[]) => {
  const set = [...new Set(fs.filter((f) => !f.percent).map((f) => f.currency ?? 'unstated'))];
  return { set, proven: set.length === 1 && set[0] !== 'unstated' ? set[0] : null };
};
function arithmeticOnly(check: Reconciliation['check'], factIds: string[], formula: string, computed: Dec, expected: Dec, reason: string): Reconciliation {
  const diff = computed.sub(expected);
  return {
    check, status: 'not_applicable', factIds, formula, expected: null, computed: null, difference: null, tolerance: null, roundingApplied: false, currency: null, assumptions: [], reason,
    arithmetic: { holds: diff.isZero(), computed: computed.toString(), expected: expected.toString(), difference: diff.toString(), note: 'arithmetic observation only; not a verified financial reconciliation' },
  };
}

/** Deterministic reconciliations over accepted facts of one venture. Each check runs only when its inputs exist. */
export function reconcile(facts: ReconFact[]): Reconciliation[] {
  const out: Reconciliation[] = [];
  const byEntity = new Map<string, ReconFact[]>();
  // Only the venture's own, non-conflicting figures of one resolved entity and one scenario are reconciled.
  for (const f of facts.filter(usable)) {
    const k = `${f.entityKey}|${f.scenario ?? ''}`;
    byEntity.set(k, [...(byEntity.get(k) ?? []), f]);
  }
  for (const [key, group] of byEntity) {
    const unresolved = key.startsWith('unresolved:');
    const push = (r: Omit<Reconciliation, 'arithmetic'> & { arithmetic?: ArithmeticObservation | null }) => out.push({ arithmetic: null, ...r, ...(unresolved && r.status === 'consistent' ? { status: 'requires_review' as const, reason: `${r.reason}; the entity is unresolved, so the figures cannot be confirmed as one company's` } : {}) });

    // Use of funds: allocations must sum to the amount requested.
    const asks = group.filter((f) => f.category === 'funding_requested' && !f.allocation && !f.percent);
    const allocs = group.filter((f) => f.allocation && !f.percent);
    if (allocs.length && asks.length) {
      const ids = [...asks.map((a) => a.id), ...allocs.map((a) => a.id)];
      const formula = `${allocs.map((a) => a.id).join(' + ')} = ${asks[0].id}`;
      const askValues = [...new Set(asks.map((a) => a.base!.toString()))];
      const cur = currencyOf([...asks, ...allocs]);
      const total = allocs.reduce((t, a) => t.add(a.base!), ZERO);
      if (askValues.length > 1) push({ check: 'use_of_funds', status: 'requires_review', factIds: ids, formula, expected: null, computed: null, difference: null, tolerance: null, roundingApplied: false, currency: null, assumptions: [], reason: `more than one requested amount is stated (${askValues.join(', ')}); confirm which the allocations refer to` });
      else if (!cur.proven) {
        out.push(arithmeticOnly('use_of_funds', ids, formula, total, asks[0].base!, cur.set.length > 1
          ? `amounts are in different currencies (${cur.set.join(', ')}); not reconciled without an authorised conversion`
          : 'the currency of these amounts is not evidenced in the source; the sum is reported as arithmetic only'));
      } else {
        const v = verdict(total, asks[0].base!, leastPreciseTol([...allocs, asks[0]]), { ok: 'allocations sum to the requested amount', under: 'allocations sum to less than the requested amount; some uses may be undisclosed', over: 'allocations exceed the requested amount' });
        const assumptions = [...allocs, asks[0]].some((a) => a.qualifier !== 'exact') ? ['some amounts are approximate'] : [];
        push({ check: 'use_of_funds', factIds: ids, formula, currency: cur.proven, assumptions, ...v, ...(assumptions.length && v.status === 'consistent' ? { status: 'requires_review' as const, reason: 'approximate amounts cannot confirm the allocation' } : {}) });
      }
    }

    // Ownership: shares held must not exceed 100%; under 100% is incomplete, not incorrect.
    const own = group.filter((f) => f.category === 'ownership_share' && f.percent);
    if (own.length >= 2) {
      const total = own.reduce((t, f) => t.add(f.base!), ZERO);
      const v = verdict(total, new Dec(100n), leastPreciseTol(own), { ok: 'ownership shares total 100%', under: 'ownership shares total less than 100%; the table is incomplete, not incorrect', over: 'ownership shares exceed 100%' });
      push({ check: 'ownership', factIds: own.map((f) => f.id), formula: `${own.map((f) => f.id).join(' + ')} ≤ 100%`, currency: null, assumptions: [], ...v });
    }

    // Equity offer and valuation: only a plain equity transaction with an explicit pre/post-money valuation.
    const eq = group.filter((f) => f.category === 'equity_offered' && f.percent);
    if (eq.length) {
      const returns = group.filter((f) => f.category === 'investor_return');
      const vals = group.filter((f) => (f.category === 'valuation_post' || f.category === 'valuation_pre' || f.category === 'valuation') && !f.percent);
      const ids = [...eq, ...asks, ...returns, ...vals].map((f) => f.id);
      const na = (reason: string, status: ReconStatus = 'not_applicable') => push({ check: 'equity_valuation', status, factIds: ids, formula: null, expected: null, computed: null, difference: null, tolerance: null, roundingApplied: false, currency: null, assumptions: [], reason });
      if (returns.length) na('the offer combines equity with a profit or return entitlement; it is not a simple equity transaction, so no valuation is implied');
      else if (!vals.length) na('no valuation is stated; an implied valuation is not derived');
      else if (asks.length !== 1 || eq.length !== 1) na('more than one amount or equity percentage is stated; the transaction terms must be confirmed', 'requires_review');
      else {
        const post = vals.find((v) => v.category === 'valuation_post');
        const pre = vals.find((v) => v.category === 'valuation_pre');
        const cur = currencyOf([asks[0], post ?? pre ?? vals[0]]);
        if (!post && !pre) na('valuation is not labelled pre-money or post-money; the basis must be confirmed before checking', 'requires_review');
        else if (!cur.proven) na('the currency of the amount or valuation is not evidenced in the source');
        else if (eq[0].base!.isZero()) na('equity offered is zero; no valuation can be implied', 'requires_review');
        else {
          const implied = asks[0].base!.div(eq[0].base!.div(new Dec(100n)));
          const stated = post ? post.base! : pre!.base!.add(asks[0].base!);
          const v = verdict(implied, stated, leastPreciseTol([asks[0], post ?? pre!]), { ok: 'amount ÷ equity offered agrees with the stated valuation', under: null, over: 'amount ÷ equity offered does not agree with the stated valuation' });
          push({ check: 'equity_valuation', factIds: ids, formula: post ? `${asks[0].id} / ${eq[0].id} = ${post.id}` : `${asks[0].id} / ${eq[0].id} = ${pre!.id} + ${asks[0].id}`, currency: cur.proven, assumptions: ['assumes a primary equity issue for the whole amount requested'], ...v });
        }
      }
    }

    // Margins: the same profit measure ÷ revenue for one period, frequency and evidenced currency.
    for (const [kindCat, check] of [['gross_profit', 'gross_margin'], ['net_profit', 'net_margin']] as const) {
      for (const m of group.filter((f) => f.category === kindCat && f.percent)) {
        const profit = group.find((f) => f.category === kindCat && !f.percent && f.periodKey && f.periodKey === m.periodKey);
        const rev = group.find((f) => f.category === 'revenue' && !f.percent && f.periodKey && f.periodKey === m.periodKey && f.frequency === profit?.frequency);
        if (!profit || !rev) continue;
        const ids = [m.id, profit.id, rev.id];
        const formula = `${profit.id} / ${rev.id} × 100`;
        if (rev.base!.isZero()) { push({ check, status: 'requires_review', factIds: ids, formula, expected: m.base!.toString(), computed: null, difference: null, tolerance: null, roundingApplied: false, currency: null, assumptions: [], reason: 'revenue is zero; the margin is undefined (division by zero)' }); continue; }
        const computed = profit.base!.div(rev.base!).mul(new Dec(100n));
        const cur = currencyOf([profit, rev]);
        if (!cur.proven) { out.push(arithmeticOnly(check, ids, formula, computed, m.base!, 'the currency of profit and revenue is not evidenced as the same; the ratio is arithmetic only')); continue; }
        push({ check, factIds: ids, formula, currency: null, assumptions: [], ...verdict(computed, m.base!, halfUnit(m), { ok: 'stated margin agrees with profit ÷ revenue', under: null, over: 'stated margin does not agree with profit ÷ revenue' }, 4) });
      }
    }

    // Growth: a stated growth rate against from/to figures of the same measure.
    const growth = group.filter((f) => f.category === 'growth_rate' && f.percent);
    const from = group.find((f) => f.role === 'from' && !f.percent);
    const to = group.find((f) => f.role === 'to' && !f.percent && f.category === from?.category);
    if (from && to && growth.length === 1) {
      const g = growth[0];
      const ids = [g.id, from.id, to.id];
      const formula = `(${to.id} - ${from.id}) / ${from.id} × 100`;
      if (from.base!.isZero()) push({ check: 'growth', status: 'requires_review', factIds: ids, formula, expected: g.base!.toString(), computed: null, difference: null, tolerance: null, roundingApplied: false, currency: null, assumptions: [], reason: 'starting value is zero; growth is undefined' });
      else {
        const computed = to.base!.sub(from.base!).div(from.base!).mul(new Dec(100n));
        const cur = currencyOf([from, to]);
        if (!cur.proven) out.push(arithmeticOnly('growth', ids, formula, computed, g.base!, 'the currency of the from/to figures is not evidenced as the same; growth is arithmetic only'));
        else push({ check: 'growth', factIds: ids, formula, currency: null, assumptions: [], ...verdict(computed, g.base!, halfUnit(g), { ok: 'stated growth agrees with the from/to figures', under: null, over: 'stated growth does not agree with the from/to figures' }, 4) });
      }
    }

    // Revenue − total expenses = profit before tax. Operating expenses are never treated as total expenses, and net
    // profit (after tax) or EBITDA/operating profit are never compared with revenue − total expenses.
    for (const p of group.filter((f) => f.category === 'pbt' && !f.percent && f.periodKey)) {
      const rev = group.filter((f) => f.category === 'revenue' && !f.percent && f.periodKey === p.periodKey && f.frequency === p.frequency);
      const exp = group.filter((f) => f.category === 'total_expenses' && !f.percent && f.periodKey === p.periodKey && f.frequency === p.frequency);
      if (rev.length !== 1 || exp.length !== 1) continue;
      const ids = [rev[0].id, exp[0].id, p.id];
      const formula = `${rev[0].id} - ${exp[0].id} = ${p.id}`;
      const computed = rev[0].base!.sub(exp[0].base!);
      const cur = currencyOf([rev[0], exp[0], p]);
      if (!cur.proven) { out.push(arithmeticOnly('revenue_expenses', ids, formula, computed, p.base!, 'the currency of these figures is not evidenced as the same; arithmetic only')); continue; }
      push({ check: 'revenue_expenses', factIds: ids, formula, currency: cur.proven, assumptions: ['revenue is total income and the expense figure is total expenses (before tax) for the same period, as labelled in the source'], ...verdict(computed, p.base!, leastPreciseTol([rev[0], exp[0], p]), { ok: 'revenue minus total expenses agrees with the stated profit before tax', under: null, over: 'revenue minus total expenses does not agree with the stated profit before tax' }) });
    }

    // Capital structure: debt + equity components against a stated project cost.
    const debt = group.filter((f) => f.category === 'debt' && !f.percent);
    const equity = group.filter((f) => f.category === 'equity_offered' && !f.percent);
    const totalCost = group.filter((f) => f.category === 'project_cost' && !f.percent);
    if (debt.length === 1 && equity.length === 1 && totalCost.length === 1) {
      const parts = [debt[0], equity[0], totalCost[0]];
      const ids = parts.map((f) => f.id);
      const formula = `${debt[0].id} + ${equity[0].id} = ${totalCost[0].id}`;
      const sum = debt[0].base!.add(equity[0].base!);
      const cur = currencyOf(parts);
      if (!cur.proven) out.push(arithmeticOnly('capital_structure', ids, formula, sum, totalCost[0].base!, 'the currency of these figures is not evidenced as the same; arithmetic only'));
      else push({ check: 'capital_structure', factIds: ids, formula, currency: cur.proven, assumptions: [], ...verdict(sum, totalCost[0].base!, leastPreciseTol(parts), { ok: 'debt and equity components sum to the project cost', under: 'debt and equity components sum to less than the project cost', over: 'debt and equity components exceed the project cost' }) });
    }
  }
  return out;
}
