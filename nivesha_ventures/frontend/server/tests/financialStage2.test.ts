// Stage 2 unit tests: exact decimals, amount parsing, periods, frequency, clause-scoped classification, calculation
// recomputation, reconciliations, local OCR result handling and symbol-glyph detection. Synthetic inputs only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { circularIds, recompute, reconcile, toleranceFor } from '../contracts/calculations.ts';
import type { CalcInput, ReconFact } from '../contracts/calculations.ts';
import { amountMentions, comparePeriods, currencyStated, Dec, parsePeriods, parsePeriodSpec } from '../contracts/financial.ts';
import { classifyFigure, finCategory, figureSemantics } from '../contracts/financialSemantics.ts';
import { configuredOcr, ocrLineUncertain, toOcrResult } from '../ingest/ocr.ts';
import { extractPdf, loadPdfJs, symbolGlyphs } from '../ingest/pdf.ts';
import { buildPdf } from './fixtures/pdfFixtures.ts';

const one = (s: string) => {
  const m = amountMentions(s);
  assert.equal(m.length, 1, `expected one amount in "${s}", got ${m.map((x) => x.text).join(', ')}`);
  return m[0];
};
const at = (s: string, figure: string) => {
  const t = s.toLowerCase();
  const i = t.indexOf(figure.toLowerCase());
  assert.ok(i >= 0, figure);
  return [t, i, i + figure.length] as const;
};

test('exact decimal arithmetic: no binary floating-point error, exact division, division by zero refused', () => {
  assert.ok(Dec.parse('0.1').add(Dec.parse('0.2')).eq(Dec.parse('0.3')));
  assert.equal(Dec.of(8.5).mul(Dec.parse('10000000')).toString(), '85000000');
  assert.equal(Dec.parse('1').div(Dec.parse('3')).toString(4), '0.3333');
  assert.equal(Dec.parse('-2.5').toString(), '-2.5');
  assert.throws(() => Dec.parse('5').div(Dec.parse('0')), /division by zero/);
  assert.throws(() => Dec.parse('5 crore'), /not a decimal/);
});

test('amounts: Indian and international grouping, scales, equivalent units, decimals', () => {
  const indian = one('Rs. 1,25,00,000 was invested');
  assert.deepEqual([indian.base.toString(), indian.grouping, indian.currency], ['12500000', 'indian', 'INR']);
  const intl = one('USD 12,500,000 in total');
  assert.deepEqual([intl.base.toString(), intl.grouping, intl.currency], ['12500000', 'international', 'USD']);
  assert.ok(one('₹4,800 lakh').base.eq(one('₹48 crore').base), '4,800 lakh equals 48 crore exactly');
  assert.ok(!one('₹480 lakh').base.eq(one('₹48 crore').base), '480 lakh is 4.8 crore, not 48 crore');
  assert.ok(one('₹4.8 million').base.eq(one('₹48 lakh').base));
  assert.equal(one('$8.7 billion').base.toString(), '8700000000');
  assert.equal(one('₹8.50 crore').numberText, '8.50', 'the digits as written are kept for stated precision');
  assert.equal(one('1,234,56 units').grouping, 'unrecognised', 'mixed grouping is recorded, not silently accepted');
  assert.equal(amountMentions('1,2,3,4').length, 4, 'single-digit groups are a list, not one grouped number');
});

test('amounts: negatives, accounting parentheses, percentages, qualifiers, ranges, inequalities', () => {
  const neg = one('net loss of -₹2.5 crore');
  assert.deepEqual([neg.negative, neg.base.toString()], [true, '-25000000']);
  const paren = one('EBITDA (₹3.2 crore)');
  assert.deepEqual([paren.signAmbiguous, paren.negative], [true, false], 'parentheses are ambiguous, never assumed negative');
  assert.deepEqual([one('25% equity').percent, one('25 per cent equity').percent], [true, true]);
  assert.equal(one('about ₹10 crore').qualifier, 'approximate');
  assert.equal(one('over ₹5 crore').qualifier, 'at_least');
  assert.equal(one('₹48 Crore+ in Year 2').qualifier, 'at_least');
  assert.equal(one('up to ₹5 crore').qualifier, 'at_most');
  const range = one('₹10-12 crore');
  assert.deepEqual([range.qualifier, range.base.toString(), range.baseMax!.toString()], ['range', '100000000', '120000000']);
  const between = one('between ₹10 crore and ₹12 crore');
  assert.equal(between.qualifier, 'range');
  const beds = one('a 120-160 bed student residence');
  assert.deepEqual([beds.qualifier, beds.unit], ['range', 'bed']);
});

test('amounts: periods and ordinals are not amounts; monthly and run-rate frequencies are read from the text', () => {
  assert.equal(amountMentions('revenue in FY2023-24 was ₹8.5 crore').length, 1);
  assert.equal(amountMentions('Q1 FY25 and M3 -> M8, Year 2, the 2nd plant').length, 0);
  assert.equal(one('₹2.00 Crore/month in sales').frequency, 'monthly');
  assert.equal(one('₹4 crore per month').frequency, 'monthly');
  assert.equal(one('(₹24 Cr annualized run-rate)').frequency, 'run_rate');
  assert.equal(one('₹2 crore per annum').frequency, 'annual');
});

test('currency: symbols, codes and words are recognised; a glyph extracted as "n" is never treated as a currency', () => {
  assert.deepEqual(currencyStated('₹5 crore and $2 million'), ['INR', 'USD']);
  assert.deepEqual(currencyStated('5 crore rupees'), ['INR']);
  const glyph = one('n 48 Crore Raising');
  assert.equal(glyph.currency, null);
  assert.equal(one('48 crore rupees').currencyEvidence, 'word');
});

test('periods: fiscal, quarter, half, YTD, month, relative; a plain year is never silently a fiscal year', () => {
  const keys = (s: string) => parsePeriods(s).map((p) => p.key);
  assert.deepEqual(keys('FY2023-24'), ['fy:2024']);
  assert.deepEqual(keys('FY24'), ['fy:2024']);
  assert.deepEqual(keys('Q1 FY25'), ['q:fy2025:1']);
  assert.deepEqual(keys('H2 2024'), ['h:cy2024:2']);
  assert.deepEqual(keys('9M FY2024-25'), ['ytd:2025:9m']);
  assert.deepEqual(keys('March 2024'), ['month:2024-03']);
  assert.deepEqual(keys('Year 1 and M6'), ['rel:year:1', 'rel:month:6']);
  assert.equal(comparePeriods(parsePeriodSpec('FY2023-24')!, parsePeriodSpec('FY24')!), 'same');
  assert.equal(comparePeriods(parsePeriodSpec('FY2024')!, parsePeriodSpec('2024')!), 'basis_ambiguous');
  assert.equal(comparePeriods(parsePeriodSpec('FY2023-24')!, parsePeriodSpec('FY2024-25')!), 'different');
  assert.equal(comparePeriods(parsePeriodSpec('Year 1')!, parsePeriodSpec('FY2025')!), 'different');
});

test('classification is clause-scoped: competing labels abstain or fail; the nearest keyword alone never decides', () => {
  const s1 = 'revenue was ₹8.5 crore and ebitda was ₹2 crore';
  assert.equal(classifyFigure('ebitda', ...at(s1, '₹2 crore')).outcome, 'pass');
  const wrong = classifyFigure('revenue', ...at(s1, '₹2 crore'));
  assert.equal(wrong.outcome, 'fail');
  assert.match(wrong.reason!, /described as EBITDA/);
  const s2 = 'the company previously sought ₹48 crore but received only ₹16 crore';
  assert.equal(classifyFigure('funding received', ...at(s2, '₹16 crore')).outcome, 'pass');
  assert.equal(classifyFigure('funding sought', ...at(s2, '₹48 crore')).outcome, 'pass');
  assert.equal(classifyFigure('funding received', ...at(s2, '₹48 crore')).outcome, 'fail');
  assert.equal(classifyFigure('equity offered', ...at('raising ₹48 crore for 25% equity + 8% profit offer', '25%')).outcome, 'pass');
  assert.equal(classifyFigure('investor profit offer', ...at('raising ₹48 crore for 25% equity + 8% profit offer', '8%')).outcome, 'pass');
  assert.equal(classifyFigure('profit', ...at('gross profit was ₹3 crore', '₹3 crore')).outcome, 'unable_to_verify', 'generic profit vs gross profit needs Admin');
  assert.equal(classifyFigure('net profit', ...at('profit was ₹3 crore', '₹3 crore')).outcome, 'unable_to_verify');
  assert.equal(classifyFigure('mystery metric', ...at('it was ₹3 crore', '₹3 crore')).outcome, 'unable_to_verify');
  assert.equal(finCategory('use of funds: machinery overhaul'), 'capex');
  assert.equal(finCategory('use of funds: auction settlement'), 'property_acquisition');
  assert.equal(finCategory('pre-money valuation'), 'valuation_pre');
});

test('semantics: negation, third parties, from/to roles, conditional and forward-looking wording', () => {
  const sem = (s: string, fig: string, original: string | null = null) => { const [t, a, b] = at(s, fig); return figureSemantics(t, a, b, original, ['lotus', 'studios']); };
  assert.equal(sem('the company has not raised ₹48 crore.', '₹48 crore').negated, true);
  assert.equal(sem('revenue of not more than ₹5 crore', '₹5 crore').negated, false, '"not more than" is a bound, not a negation');
  assert.equal(sem('a competitor reported revenue of ₹52 crore.', '₹52 crore').thirdParty, 'competitor');
  const original = 'Coral Crest Hostels planned ₹1,200 crore investment in a campus.';
  assert.equal(sem(original.toLowerCase(), '₹1,200 crore', original).thirdParty, 'Coral Crest Hostels');
  assert.equal(sem('revenue increased from ₹18 crore to ₹30 crore.', '₹18 crore').role, 'from');
  assert.equal(sem('revenue increased from ₹18 crore to ₹30 crore.', '₹30 crore').role, 'to');
  assert.equal(sem('if approved, we will invest ₹5 crore', '₹5 crore').conditional, true);
  const split = 'projected revenue is ₹42 crore, while historical revenue was ₹30 crore.';
  assert.deepEqual([sem(split, '₹42 crore').forward, sem(split, '₹30 crore').forward], [true, false], 'forward wording is judged per clause');
  assert.equal(sem('₹30.00 crore (actual) ₹48.00+ crore', '₹30.00 crore').actualLabel, true);
});

const input = (id: string, base: string, extra: Partial<CalcInput> = {}): CalcInput => ({
  id, base: Dec.parse(base), percent: false, currency: 'INR', unit: null, period: 'FY2023-24', frequency: null,
  evidence: [{ sourceId: 's', location: 'Line 1' }], status: 'supported', qualifier: 'exact', kind: 'claimed_actual',
  entityKey: 'ven-1', scope: 'venture', scenario: null, periodKey: 'fy:2024', ...extra,
});
const crore = { scaleMultiplier: Dec.parse('10000000'), percent: false, currency: 'INR', unit: null, period: 'FY2023-24' };
const pct = { scaleMultiplier: new Dec(1n), percent: true, currency: null, unit: '%', period: 'FY2023-24' };

test('calculations: exact recomputation with an explicit tolerance from displayed precision', () => {
  const ok = recompute('F-a + F-b + F-c', [input('F-a', '380000000'), input('F-b', '60000000'), input('F-c', '40000000')], { ...crore, value: 48 });
  assert.deepEqual([ok.result, ok.recomputed, ok.difference, ok.tolerance], ['match', '48', '0', '0.5']);
  assert.equal(ok.substituted, '380000000 + 60000000 + 40000000');
  assert.deepEqual(ok.inputEvidence.map((e) => e.factId), ['F-a', 'F-b', 'F-c']);
  // Margin 1.3 / 8.5 = 15.294...%: 15.3 (±0.05) matches with rounding recorded; 16 is a mismatch.
  const margin = (v: number) => recompute('F-p / F-r', [input('F-p', '13000000'), input('F-r', '85000000')], { ...pct, value: v });
  assert.deepEqual([margin(15.3).result, margin(15.3).roundingApplied, margin(15.3).difference], ['match', true, '-0.005882']);
  // Corrected expectation (Stage 2 review, item 6): 15 was previously accepted as a match because ±0.5 covers the
  // 0.29-point difference. A ±0.5 tolerance is 3.3% of the result, so rounding would hide a material difference;
  // the result is now unable_to_verify with the exact difference reported.
  assert.equal(margin(15).result, 'unable_to_verify');
  assert.match(margin(15).reason!, /displayed too coarsely.*exact result is 15\.2941/);
  assert.equal(margin(16).result, 'mismatch');
  assert.match(margin(16).reason!, /differs from the recomputed 15\.2941/);
  assert.equal(recompute('F-p / F-r * 100', [input('F-p', '13000000'), input('F-r', '85000000')], { ...pct, value: 15.3 }).result, 'match', 'an explicit ×100 is not applied twice');
  assert.equal(toleranceFor('75.0').toString(), '0.05');
});

test('calculations: invalid arithmetic, division by zero, mixed currencies and frequencies, weak inputs, cycles', () => {
  assert.equal(recompute('F-a ^ 2', [input('F-a', '1')], { ...crore, value: 1 }).result, 'invalid');
  assert.equal(recompute('F-a / (F-b - F-b)', [input('F-a', '1'), input('F-b', '1')], { ...crore, value: 1 }).reason, 'division by zero');
  assert.equal(recompute('12', [input('F-a', '1')], { ...crore, value: 12 }).result, 'invalid', 'a formula must use its inputs');
  const fx = recompute('F-a + F-b', [input('F-a', '1'), input('F-b', '1', { currency: 'USD' })], { ...crore, value: 1 });
  assert.equal(fx.result, 'unable_to_verify');
  assert.match(fx.reason!, /different or unstated currencies.*no conversion/);
  const freq = recompute('F-a + F-b', [input('F-a', '1', { frequency: 'monthly' }), input('F-b', '1', { frequency: 'annual' })], { ...crore, value: 1 });
  assert.match(freq.reason!, /mix reporting frequencies/);
  const weak = recompute('F-a + F-b', [input('F-a', '10000000'), input('F-b', '10000000', { status: 'ambiguous' })], { ...crore, value: 2 });
  assert.deepEqual([weak.result, /not fully supported/.test(weak.reason!)], ['unable_to_verify', true]);
  const approx = recompute('F-a * 2', [input('F-a', '10000000', { qualifier: 'approximate' })], { ...crore, value: 2 });
  assert.equal(approx.result, 'unable_to_verify');
  assert.equal(recompute('F-a + F-b', [input('F-a', '1'), input('F-b', '1', { entityKey: 'unresolved:other co' })], { ...crore, value: 1 }).result, 'invalid', 'different entities are never combined');
  assert.match(recompute('F-a + F-b', [input('F-a', '10000000'), input('F-b', '10000000')], { ...crore, value: 2, entityKey: 'ven-2' }).reason!, /attributed to ven-2/);
  assert.equal(recompute('F-a + F-b', [input('F-a', '1'), input('F-b', '1', { scope: 'third_party' })], { ...crore, value: 1 }).result, 'invalid', 'third-party figures are never combined');
  assert.match(recompute('F-a + F-b', [input('F-a', '1'), input('F-b', '1', { scenario: 'base case' })], { ...crore, value: 1 }).reason!, /different scenarios/);
  assert.match(recompute('F-a + F-b', [input('F-a', '10000000'), input('F-b', '10000000', { periodKey: 'fy:2025' })], { ...crore, value: 2 }).reason!, /adds or subtracts figures from different periods/);
  const unproven = recompute('F-a + F-b', [input('F-a', '10000000', { currency: null }), input('F-b', '10000000', { currency: null })], { ...crore, value: 2 });
  assert.deepEqual([unproven.result, unproven.recomputed], ['unable_to_verify', '2'], 'arithmetic is kept, but two unstated currencies are not a shared currency');
  assert.match(unproven.reason!, /currency of the inputs is not evidenced.*arithmetic only/);
  const unres = recompute('F-a + F-b', [input('F-a', '10000000', { entityKey: 'unresolved:x' }), input('F-b', '10000000', { entityKey: 'unresolved:x' })], { ...crore, value: 2 });
  assert.equal(unres.result, 'unable_to_verify');
  assert.deepEqual([...circularIds(new Map([['C1', ['C2']], ['C2', ['C1']], ['C3', ['F-a']]]))].sort(), ['C1', 'C2']);
});

const rf = (id: string, category: string, base: string, extra: Partial<ReconFact> = {}): ReconFact => ({
  id, category, allocation: false, base: Dec.parse(base), numberText: base, scaleMultiplier: new Dec(1n), percent: false, currency: 'INR', frequency: null,
  periodKey: null, kind: 'proposal', status: 'supported', qualifier: 'exact', entityKey: 'v', role: null, scope: 'venture', ...extra,
});
const cr = (n: string) => Dec.parse(n).mul(Dec.parse('10000000')).toString();
const alloc = (id: string, cat: string, n: string) => rf(id, cat, cr(n), { allocation: true, numberText: n, scaleMultiplier: Dec.parse('10000000') });
const ask = (n: string, extra: Partial<ReconFact> = {}) => rf('ASK', 'funding_requested', cr(n), { numberText: n, scaleMultiplier: Dec.parse('10000000'), ...extra });

test('reconciliation: use of funds consistent, incomplete, inconsistent and not applicable for mixed currencies', () => {
  const uses = [alloc('U1', 'property_acquisition', '38'), alloc('U2', 'capex', '6'), alloc('U3', 'working_capital', '4')];
  const [ok] = reconcile([ask('48'), ...uses]);
  assert.deepEqual([ok.check, ok.status, ok.computed, ok.expected], ['use_of_funds', 'consistent', cr('48'), cr('48')]);
  assert.equal(reconcile([ask('48'), ...uses.slice(0, 2)])[0].status, 'incomplete');
  assert.equal(reconcile([ask('44'), ...uses])[0].status, 'inconsistent');
  assert.equal(reconcile([ask('48', { currency: 'USD' }), ...uses])[0].status, 'not_applicable');
  // Unknown currency: the arithmetic is reported separately and is never a verified reconciliation.
  const noCur = reconcile([ask('48', { currency: null }), ...uses.map((u) => ({ ...u, currency: null }))])[0];
  assert.deepEqual([noCur.status, noCur.expected, noCur.arithmetic!.holds, noCur.arithmetic!.difference], ['not_applicable', null, true, '0']);
  assert.match(noCur.reason, /not evidenced/);
  assert.equal(ok.arithmetic, null);
  assert.equal(ok.tolerance, '5000000', 'tolerance is half a unit of the least precise figure (₹48 Cr -> ±₹0.5 Cr), never a sum of four half-units');
  assert.equal(reconcile([ask('48'), rf('ASK2', 'funding_requested', cr('50')), ...uses])[0].status, 'requires_review');
});

test('reconciliation tolerances: not summed across figures; material differences are never hidden by rounding', () => {
  // ₹38.00 + ₹6.00 + ₹4.00 Cr vs ₹48.01 Cr: tolerance ±0.005 Cr (least precise single figure), so 0.01 Cr is a real difference.
  const two = (id: string, cat: string, n: string) => rf(id, cat, cr(n), { allocation: true, numberText: n, scaleMultiplier: Dec.parse('10000000') });
  const r = reconcile([rf('ASK', 'funding_requested', cr('48.01'), { numberText: '48.01', scaleMultiplier: Dec.parse('10000000') }), two('U1', 'property_acquisition', '38.00'), two('U2', 'capex', '6.00'), two('U3', 'working_capital', '4.00')])[0];
  assert.deepEqual([r.status, r.tolerance, r.difference], ['incomplete', '50000', '-100000']);
  // 5 + 4.6 = 9.6 vs 10 Cr: inside the ±0.5 Cr window of whole-crore figures, but 0.5 Cr is 5% of 10 Cr, so it is
  // not passed as rounding: requires_review with the exact difference.
  const coarse = reconcile([ask('10'), alloc('U1', 'capex', '5'), rf('U2', 'opex', cr('4.6'), { allocation: true, numberText: '4.6', scaleMultiplier: Dec.parse('10000000') })])[0];
  assert.deepEqual([coarse.status, coarse.difference], ['requires_review', '-4000000']);
  // Within rounding but material: 1 vs 1.004 at ±0.5 is 50% of the value -> requires_review, exact difference kept.
  const material = reconcile([ask('1'), alloc('U1', 'capex', '1.004')].map((f) => ({ ...f, numberText: f.id === 'ASK' ? '1' : '1.004' })))[0];
  assert.deepEqual([material.status, material.difference], ['requires_review', '40000']);
});

test('profit reconciliation: operating expenses are not total expenses; only revenue − total expenses = profit before tax', () => {
  const p = { periodKey: 'fy:2024', kind: 'claimed_actual', numberText: '1', scaleMultiplier: Dec.parse('10000000') };
  const rev = rf('REV', 'revenue', cr('10'), p);
  assert.equal(reconcile([rev, rf('OPEX', 'opex', cr('7'), p), rf('NP', 'net_profit', cr('3'), p)]).length, 0, 'opex vs net profit is never reconciled');
  assert.equal(reconcile([rev, rf('TE', 'total_expenses', cr('7'), p), rf('NP', 'net_profit', cr('3'), p)]).length, 0, 'net profit (after tax) is not revenue − total expenses');
  assert.equal(reconcile([rev, rf('TE', 'total_expenses', cr('7'), p), rf('EB', 'ebitda', cr('3'), p)]).length, 0, 'EBITDA is not revenue − total expenses');
  const pbt = reconcile([rev, rf('TE', 'total_expenses', cr('7'), p), rf('PBT', 'pbt', cr('3'), p)]);
  assert.deepEqual(pbt.map((r) => [r.check, r.status]), [['revenue_expenses', 'consistent']]);
  assert.equal(reconcile([rev, rf('TE', 'total_expenses', cr('7'), p), rf('PBT', 'pbt', cr('2'), p)])[0].status, 'inconsistent');
  assert.equal(finCategory('profit before tax'), 'pbt');
  assert.equal(finCategory('operating profit'), 'operating_profit');
  assert.equal(finCategory('EBITDA'), 'ebitda');
  assert.equal(finCategory('total expenses'), 'total_expenses');
  assert.equal(finCategory('operating expenses'), 'opex');
});

test('reconciliation: unrelated entities, scenarios and conflicting figures are isolated', () => {
  const uses = [alloc('U1', 'property_acquisition', '38'), alloc('U2', 'capex', '6'), alloc('U3', 'working_capital', '4')];
  assert.equal(reconcile([ask('48', { entityKey: 'other' }), ...uses]).length, 0, 'an ask of another entity is not reconciled with these allocations');
  assert.equal(reconcile([ask('48'), ...uses.map((u) => ({ ...u, scenario: 'best case' }))]).length, 0);
  assert.equal(reconcile([ask('48', { status: 'conflicting' }), ...uses]).length, 0, 'a conflicting figure is not reconciled');
  const unres = reconcile([ask('48', { entityKey: 'unresolved:x' }), ...uses.map((u) => ({ ...u, entityKey: 'unresolved:x' }))])[0];
  assert.equal(unres.status, 'requires_review');
});

test('reconciliation: ownership under 100% is incomplete (not incorrect); over 100% inconsistent', () => {
  const own = (id: string, n: string) => rf(id, 'ownership_share', n, { percent: true });
  assert.equal(reconcile([own('O1', '60'), own('O2', '25')])[0].status, 'incomplete');
  assert.equal(reconcile([own('O1', '60'), own('O2', '40')])[0].status, 'consistent');
  assert.equal(reconcile([own('O1', '60'), own('O2', '45')])[0].status, 'inconsistent');
});

test('reconciliation: an equity offer combined with a profit offer is not a simple equity deal; valuation basis must be explicit', () => {
  const eq = rf('EQ', 'equity_offered', '25', { percent: true });
  const [combined] = reconcile([ask('48'), eq, rf('PR', 'investor_return', '8', { percent: true })]);
  assert.deepEqual([combined.check, combined.status], ['equity_valuation', 'not_applicable']);
  assert.match(combined.reason, /not a simple equity transaction/);
  assert.match(reconcile([ask('48'), eq])[0].reason, /no valuation is stated/);
  assert.equal(reconcile([ask('48'), eq, rf('VAL', 'valuation', cr('200'))])[0].status, 'requires_review');
  const post = reconcile([ask('60', { numberText: '60' }), rf('EQ', 'equity_offered', '30', { percent: true }), rf('POST', 'valuation_post', cr('200'), { numberText: '200', scaleMultiplier: Dec.parse('10000000') })])[0];
  assert.equal(post.status, 'consistent');
});

test('reconciliation: margins, growth and capital structure only with comparable inputs', () => {
  const p = { periodKey: 'fy:2024', kind: 'claimed_actual' };
  const out = reconcile([
    rf('REV', 'revenue', cr('8.5'), { ...p, numberText: '8.5', scaleMultiplier: Dec.parse('10000000') }),
    rf('GP', 'gross_profit', cr('3.4'), { ...p, numberText: '3.4', scaleMultiplier: Dec.parse('10000000') }),
    rf('GM', 'gross_profit', '40', { ...p, percent: true }),
  ]);
  assert.deepEqual(out.map((r) => [r.check, r.status]), [['gross_margin', 'consistent']]);
  const g = reconcile([rf('A', 'revenue', cr('16'), { role: 'from', kind: 'claimed_actual' }), rf('B', 'revenue', cr('28'), { role: 'to', kind: 'claimed_actual' }), rf('G', 'growth_rate', '75', { percent: true })]);
  assert.deepEqual(g.map((r) => [r.check, r.status]), [['growth', 'consistent']]);
  const third = reconcile([rf('A', 'revenue', cr('16'), { role: 'from', scope: 'third_party' }), rf('B', 'revenue', cr('28'), { role: 'to' }), rf('G', 'growth_rate', '75', { percent: true })]);
  assert.equal(third.length, 0, 'third-party figures are never reconciled with venture figures');
});

test('OCR results: normalised coordinates, uncertain tokens flagged, opt-in configuration only', () => {
  const r = toOcrResult('test-engine', [{ text: '7 F1oors', x: 1560, y: 255, w: 240, h: 48 }, { text: '4,500 sq. yd.', x: 140, y: 262, w: 300, h: 48 }], 1920, 1080);
  assert.equal(r.status, 'unverified_ocr');
  const byText = (t: string) => r.lines.find((l) => l.text === t)!;
  assert.deepEqual([byText('7 F1oors').uncertain, byText('4,500 sq. yd.').uncertain], [true, false]);
  assert.deepEqual(byText('7 F1oors').region, { x: 0.8125, y: 0.2361, width: 0.125, height: 0.0444 });
  assert.deepEqual(r.lines.map((l) => l.text), ['7 F1oors', '4,500 sq. yd.'], 'lines are ordered top to bottom');
  assert.equal(ocrLineUncertain('1,12,000 sq. ft.'), false);
  assert.equal(configuredOcr({}), null, 'OCR is never run unless enabled');
  assert.equal(configuredOcr({ FI_LOCAL_OCR: 'windows' })!.name, 'windows.media.ocr');
});

test('PDF ingest: OCR runs only on rendered image-dominant pages and is stored apart from the text layer', async () => {
  const calls: number[] = [];
  const engine = { name: 'fake-ocr', recognize: async () => { calls.push(1); return [{ text: 'Legally Cleared', x: 10, y: 10, w: 100, h: 20 }]; } };
  const doc = await extractPdf(buildPdf([{ text: ['A normal text page with plenty of characters for the text layer.'] }, { image: true }]), loadPdfJs, undefined, { ocr: engine });
  const img = doc.units.find((u) => u.n === 2)!;
  assert.ok(img.visualAvailable, 'the image page is rendered (pdfjs + canvas available)');
  assert.equal(calls.length, 1);
  assert.equal(img.ocr!.text, 'Legally Cleared');
  assert.ok(!doc.text.includes('Legally Cleared'), 'OCR text never enters the PDF text layer');
  assert.ok(doc.warnings.some((w) => /transcribed by local OCR \(unverified\)/.test(w)));
  assert.equal(doc.units[0].ocr, undefined);
  const none = await extractPdf(buildPdf([{ image: true }]), loadPdfJs);
  assert.equal(none.units[0].ocr, undefined, 'no engine, no OCR');
});

test('symbol glyphs: a letter from a symbol font before a figure is reported, never replaced', () => {
  const page = { getTextContent: async () => ({ items: [] }), getOperatorList: async () => ({ fnArray: [] }), commonObjs: { get: (id: string) => (id === 'f3' ? { loadedName: 'Wingdings' } : { loadedName: 'Helvetica' }) } };
  const items = [{ str: 'n', fontName: 'f3' }, { str: '48 Crore Raising', fontName: 'f2' }, { str: 'on', fontName: 'f2' }, { str: 'n', fontName: 'f2' }, { str: '5', fontName: 'f2' }];
  assert.deepEqual(symbolGlyphs(items, page), { chars: ['n'], count: 1, font: 'Wingdings' });
  assert.equal(symbolGlyphs([{ str: 'Revenue', fontName: 'f2' }, { str: '5', fontName: 'f2' }], page), undefined);
});
