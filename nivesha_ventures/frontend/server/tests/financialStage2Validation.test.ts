// Stage 2 integration tests through the actual Founder Intelligence validator (validateFounderIntelligence) and the
// agent bridge (runFounderIntelligence -> field claims). All ventures, figures and documents are fictional; the
// pitch-deck fixtures imitate only the structure of real decks (glyph-mapped currency, use-of-funds slide,
// projections table, image-only page) so the rules can be exercised without confidential content.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runFounderIntelligence } from '../agents/founderIntelligence.ts';
import { EVIDENCE_VALIDATOR_VERSION } from '../contracts/evidence.ts';
import { factEvidenceRecords, validateFounderIntelligence } from '../contracts/founderIntelligence.ts';
import type { FiContext, FiSource, ValidatedFounderIntelligence } from '../contracts/founderIntelligence.ts';
import { toOcrResult } from '../ingest/ocr.ts';
import { extractPdf, loadPdfJs } from '../ingest/pdf.ts';
import { makeUnit } from '../ingest/types.ts';
import { blankOutput, fakeGateway, questionsOf, setPoint, textSource } from './fixtures/fiFixtures.ts';
import { buildPdf } from './fixtures/pdfFixtures.ts';

type Json = Record<string, any>;
const V = 'ven-larkspur';
const NAME = 'Larkspur Ceramics Pvt Ltd';
const TRUSTED = [{ id: V, name: 'Larkspur Ceramics Private Limited', type: 'venture' as const }];

// ---------- fixtures ----------

const SENTENCES = [
  'The company has not raised ₹48 crore.', // 1
  'The company intends to raise ₹48 crore.', // 2
  'The company previously sought ₹48 crore but received only ₹16 crore.', // 3
  'Our revenue increased from ₹18 crore to ₹30 crore.', // 4
  'Our projected revenue is ₹42 crore, while our historical revenue was ₹30 crore.', // 5
  'Our revenue is expected to reach ₹4 crore per month.', // 6
  'A competitor reported revenue of ₹52 crore.', // 7
  'We raised $2 million and ₹10 crore from investors in FY2023-24.', // 8
  'Our net loss for FY2023-24 was ₹2 crore.', // 9
  'Our EBITDA for FY2023-24 was (₹1.5 crore).', // 10
  'Our gross margin was 42% in FY2023-24.', // 11
  'If the bank loan is sanctioned, we will invest ₹5 crore in new machinery.', // 12
  'Our revenue in FY2023-24 was ₹8.5 crore and our net profit was ₹1.3 crore.', // 13
  'Our revenue was 8 crore in FY2023-24.', // 14
  'We expect revenue of ₹10-12 crore in FY2025-26.', // 15
  'Our revenue for 2024 was ₹9 crore.', // 16
  'Our revenue was ₹8.5 crore and our EBITDA was ₹2 crore in FY2023-24.', // 17
  'Our revenue reached ₹3 crore per month in March 2024.', // 18
  'Our revenue in FY2023-24 was nil.', // 19
  'Our revenue for FY2023-24 is not disclosed.', // 20
].join('\n');
const tx = textSource('src-t', V, SENTENCES);
const line = (n: number) => SENTENCES.split('\n')[n - 1];

/** Pitch deck with page markers. Page 1 imitates a symbol-font glyph ("n") extracted in place of a currency sign. */
const DECK = [
  '--- Page 1 ---',
  'LARKSPUR CERAMICS PRIVATE LIMITED',
  'Raising for expansion: n 48 Crore against 25% Equity + 8% Profit Offer',
  'Sales of n 2 Cr per month in Q2 rising to n 4 Cr in Q4 ( n 48 Cr Run-Rate)',
  '--- Page 2 ---',
  'Use of Funds — ₹48.00 Crore Total Raise',
  '₹38.00 Cr — Plant Acquisition Balance: completes payment for the leased plant',
  '₹6.00 Cr — Kiln Equipment Upgrade: relining and burner controls',
  '₹4.00 Cr — Working Capital: clay, glazes and wages',
  '--- Page 3 ---',
  'OPERATING PLAN AND FINANCIAL PROJECTIONS',
  'Metric Quarter 2 Quarter 4 Year 1 Year 2',
  'Annualized Revenue Run-Rate ₹24.00 Crore ₹48.00 Crore ₹30.00 Crore (Actual) ₹48.00+ Crore',
  '25% Equity Ownership 8% Profit Offer',
  '--- Page 4 ---',
  'Projected Sales Ramp After Funding (Year 1)',
  'Reach ₹4.00 Crore/month in sales and ₹30.00 Crore in Year-1 revenue.',
].join('\n');
const deckUnits = () => [1, 2, 3, 4].map((n) => makeUnit('page', n, 200, 0, false));
const deck: FiSource & { attachments: [] } = { id: 'src-d', ventureId: V, kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT', text: DECK, fileName: 'deck.pdf', units: deckUnits(), hasVisualAttachment: false, attachments: [] };
deck.units[0].glyphWarnings = ['3 single-letter glyph(s) "n" from symbol font Wingdings precede figures; a currency or symbol sign may be unmapped in the text layer. Never substituted: confirm visually'];
const deckLine = (needle: string) => DECK.split('\n').find((l) => l.includes(needle))!;

/** Second venture, image-only page with an OCR transcript (fictional "Lotus Bay Residences", a student-housing project). */
const HV = 'ven-lotusbay';
const HNAME = 'Lotus Bay Residences';
const HDECK = [
  '--- Page 1 ---', 'LOTUS BAY RESIDENCES INVESTMENT OPPORTUNITY',
  '--- Page 2 ---', 'Proposed Layout: designed as a 120-160 bed student residence. Seven floors and one basement are planned.',
  '--- Page 3 ---', 'The state received over 842,000 domestic tourists in 2025.',
  'Coral Crest Hostels planned ₹1,200 crore investment in a 4,000-bed campus.',
  'The building is offered for acquisition at ₹64 crore.',
  '--- Page 4 ---', 'SITE PLAN AND ACQUISITION TERMS',
].join('\n');
const hUnits = [makeUnit('page', 1, 43, 0, false), makeUnit('page', 2, 104, 0, false), makeUnit('page', 3, 160, 0, false), makeUnit('page', 4, 31, 1, true)];
hUnits[3].ocr = toOcrResult('test-ocr', [
  { text: '4,500 sq. yd.', x: 140, y: 250, w: 300, h: 48 }, { text: 'Site Area', x: 142, y: 320, w: 200, h: 32 },
  { text: '1,12,000 sq. ft.', x: 980, y: 260, w: 360, h: 50 }, { text: 'Planned Floor Area', x: 982, y: 330, w: 330, h: 32 },
  { text: '7 F1oors', x: 1560, y: 255, w: 240, h: 48 }, { text: 'Approved Layout', x: 1552, y: 325, w: 300, h: 32 },
  { text: 'Sanction Received', x: 760, y: 600, w: 380, h: 48 }, { text: 'Building Permits', x: 762, y: 668, w: 330, h: 32 },
], 1920, 1080);
const hdeck: FiSource = { id: 'src-h', ventureId: HV, kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT', text: HDECK, fileName: 'lotusbay.pdf', units: hUnits, hasVisualAttachment: true };
const HTRUSTED = [{ id: HV, name: HNAME, type: 'venture' as const }];

function fact(id: string, extra: Json, ev: Json | Json[]): Json {
  return {
    id, subject: NAME, metric: 'statement', raw: '', value: null, unit: null, currency: null, scale: null, period: null, kind: 'claimed_actual',
    formula: null, inputFactIds: [], ...extra, evidence: (Array.isArray(ev) ? ev : [ev]).map((e) => ({ sourceAuthor: 'founder', ...e })),
  };
}
/** A fact citing transcript line n; raw defaults to the excerpt. */
const tf = (id: string, n: number, extra: Json) => fact(id, { raw: line(n), ...extra }, { sourceId: tx.id, location: `Line ${n}`, excerpt: line(n) });
/** A fact citing a deck page; the excerpt is a whole line of that page. */
const df = (id: string, page: number, needle: string, extra: Json) => fact(id, { raw: deckLine(needle), ...extra }, { sourceId: deck.id, location: `Page ${page}`, excerpt: deckLine(needle) });
const cr = (metric: string, value: number, extra: Json = {}) => ({ metric, value, scale: 'crore', currency: 'INR', ...extra });

function run(facts: Json[], over: Partial<FiContext> = {}, conflicts: Json[] = []): ValidatedFounderIntelligence {
  const out = blankOutput(over.ventureId === undefined ? V : over.ventureId, null);
  out.facts = facts;
  out.conflicts = conflicts;
  out.unmappedFactIds = facts.map((f) => f.id);
  const r = validateFounderIntelligence(out, { ventureId: V, template: null, questions: [], recordIndustry: null, sources: [tx, deck, hdeck], trustedEntities: TRUSTED, ...over });
  assert.ok(r.ok, r.ok ? '' : r.errors.join('; '));
  return r.value;
}
const get = (v: ValidatedFounderIntelligence, id: string) => v.facts.find((f) => f.id === id);
const rej = (v: ValidatedFounderIntelligence, id: string) => v.rejected.filter((r) => r.reason.startsWith(`${id}:`)).map((r) => r.reason).join(' | ');
const acc = (v: ValidatedFounderIntelligence, id: string) => { const f = get(v, id); assert.ok(f, `${id} not accepted: ${rej(v, id) || v.rejected.map((r) => r.reason).join(' | ')}`); return f!; };
const st = (v: ValidatedFounderIntelligence, id: string) => acc(v, id).statuses;
const recon = (v: ValidatedFounderIntelligence, check: string) => { const r = v.financialValidation.reconciliations.find((x) => x.check === check); assert.ok(r, `no ${check} reconciliation; facts: ${v.facts.map((f) => `${f.id}=${f.statuses.evidenceValidation}/${f.financial?.category}/${f.financial?.currency.stated}`).join(', ')}; rejected: ${v.rejected.map((x) => x.reason).join(' | ')}`); return r!; };

// ---------- semantic statements ----------

test('semantic: "has not raised ₹48 crore" never yields ₹48 crore received', () => {
  const v = run([tf('S1', 1, cr('funding received', 48))]);
  assert.equal(get(v, 'S1'), undefined);
  assert.match(rej(v, 'S1'), /\[D value\] the quotation negates this figure/);
});

test('semantic: "intends to raise ₹48 crore" is funding requested (a proposal), never funding received', () => {
  const v = run([tf('S2a', 2, cr('funding requested', 48, { kind: 'proposal' })), tf('S2b', 2, cr('funding received', 48))]);
  assert.deepEqual([st(v, 'S2a').evidenceValidation, st(v, 'S2a').verification], ['supported', 'source_confirmed']);
  assert.equal(acc(v, 'S2a').financial!.nature, 'proposed');
  assert.match(rej(v, 'S2b'), /described as funding requested in the quotation, not funding received/);
});

test('semantic: "previously sought ₹48 crore but received only ₹16 crore" separates the request from the receipt', () => {
  const v = run([
    tf('S3r', 3, cr('funding received', 16)), tf('S3s', 3, cr('funding sought', 48, { kind: 'proposal' })), tf('S3x', 3, cr('funding received', 48)),
  ]);
  assert.equal(st(v, 'S3r').evidenceValidation, 'supported', 'the received ₹16 crore is supported in its own clause');
  assert.deepEqual([st(v, 'S3s').evidenceValidation, st(v, 'S3s').review], ['ambiguous', 'requires_clarification'], 'a past request may not be the current ask');
  assert.ok(v.conflicts.some((c) => c.issueType === 'terms ambiguity' && c.factIds.includes('S3s') && /past request/.test(c.issue)));
  assert.match(rej(v, 'S3x'), /described as funding requested/);
});

test('semantic: "increased from ₹18 crore to ₹30 crore" keeps both figures, with roles, and no contradiction', () => {
  const v = run([tf('S4a', 4, cr('revenue', 18)), tf('S4b', 4, cr('revenue', 30))]);
  assert.deepEqual([acc(v, 'S4a').financial!.role, acc(v, 'S4b').financial!.role], ['from', 'to']);
  assert.ok(!v.conflicts.some((c) => c.factIds.includes('S4a') && c.factIds.includes('S4b')), 'a from/to sequence in one sentence is not a conflict');
  assert.deepEqual([st(v, 'S4a').evidenceValidation, st(v, 'S4b').evidenceValidation], ['supported', 'supported']);
});

test('semantic: "projected ₹42 crore, while historical ₹30 crore" is judged per clause (no excerpt-wide reclassification)', () => {
  const v = run([tf('S5h', 5, cr('revenue', 30)), tf('S5p', 5, cr('revenue', 42, { kind: 'forecast' })), tf('S5w', 5, cr('revenue', 42))]);
  assert.deepEqual([acc(v, 'S5h').kind, st(v, 'S5h').evidenceValidation, acc(v, 'S5h').financial!.nature], ['claimed_actual', 'supported', 'actual']);
  assert.deepEqual([acc(v, 'S5p').kind, acc(v, 'S5p').financial!.nature], ['forecast', 'projected']);
  assert.equal(acc(v, 'S5w').kind, 'forecast', 'a projected figure extracted as actual is reclassified');
  assert.ok(v.corrections.some((c) => c.path.endsWith('.kind') && c.to === 'forecast'));
});

test('semantic: "expected to reach ₹4 crore per month" is a monthly projection, never annual revenue', () => {
  const v = run([
    tf('S6m', 6, cr('monthly revenue', 4, { kind: 'forecast' })),
    tf('S6a', 6, cr('annual revenue', 4, { kind: 'forecast' })),
    tf('S6x', 6, cr('annual revenue', 48, { kind: 'forecast' })),
  ]);
  assert.deepEqual([st(v, 'S6m').evidenceValidation, acc(v, 'S6m').financial!.frequency.stated], ['supported', 'monthly']);
  assert.match(rej(v, 'S6a'), /states a monthly figure; it was extracted as an annual figure/);
  assert.ok(rej(v, 'S6x'), 'a ×12 annualisation is not in the quotation and is rejected');
});

test('semantic: "a competitor reported ₹52 crore" is never attributed to the venture', () => {
  const v = run([tf('S7', 7, cr('revenue', 52))]);
  assert.match(rej(v, 'S7'), /attributed to competitor in the quotation, not to Larkspur Ceramics/);
});

// ---------- currency, sign, qualifiers, precedence ----------

test('mixed currencies in one sentence: the figure-level currency decides; INR elsewhere in the sentence is not proof', () => {
  const v = run([tf('C1', 8, { metric: 'funding received', value: 2, scale: 'million', currency: 'INR', period: 'FY2023-24' }), tf('C2', 8, { metric: 'funding received', value: 2, scale: 'million', currency: 'USD', period: 'FY2023-24' })]);
  assert.match(rej(v, 'C1'), /currency INR contradicts the quotation, which marks this figure as USD/);
  assert.equal(acc(v, 'C2').financial!.currency.stated, 'USD');
});

test('missing currency in the quotation: unable to verify, never inferred', () => {
  const v = run([tf('C3', 14, cr('revenue', 8, { period: 'FY2023-24' }))]);
  assert.equal(st(v, 'C3').evidenceValidation, 'unable_to_verify');
  assert.equal(acc(v, 'C3').financial!.currency.evidence, 'not_stated');
});

test('negatives: a stated loss supports a negative profit; parentheses are ambiguous; a positive value for a loss is rejected', () => {
  const v = run([
    tf('N1', 9, cr('net profit', -2, { period: 'FY2023-24' })),
    tf('N2', 10, cr('ebitda', -1.5, { period: 'FY2023-24' })),
    tf('N3', 10, cr('ebitda', 1.5, { period: 'FY2023-24' })),
  ]);
  assert.equal(st(v, 'N1').evidenceValidation, 'supported');
  assert.equal(acc(v, 'N1').financial!.sign, 'negative');
  assert.equal(get(v, 'N2'), undefined, 'Stage 1 failure "value -1.5 crore is not stated" is not resolved: parentheses are not a documented equivalence');
  assert.equal(st(v, 'N3').evidenceValidation, 'unable_to_verify');
  assert.match(acc(v, 'N3').validation.reasons.join(' '), /parentheses/);
});

test('validation precedence: a Stage 2 pass never overrides an unrelated Stage 1 failure; independent failures are kept', () => {
  // Scale error (Stage 1) is not resolved by Stage 2.
  const v = run([
    tf('P1', 9, cr('net profit', -2, { scale: 'lakh', period: 'FY2023-24' })),
    tf('P2', 13, cr('revenue', 8.5, { currency: 'USD', period: 'FY2023-24' })),
    tf('P3', 13, cr('revenue', 8.5, { period: 'FY2022-23' })),
    tf('P4', 19, cr('revenue', 0, { period: 'FY2023-24' })),
    tf('P5', 20, cr('revenue', 0, { period: 'FY2023-24' })),
  ]);
  assert.ok(rej(v, 'P1'), 'a wrong scale stays rejected even though a loss is stated');
  assert.match(rej(v, 'P2'), /currency USD contradicts/);
  assert.match(rej(v, 'P3'), /\[F period\]/);
  assert.equal(st(v, 'P4').evidenceValidation, 'supported', '"nil" resolves exactly the "value 0 is not stated" failure');
  assert.match(rej(v, 'P5'), /unavailable or undisclosed, not zero/);
});

test('percentages and ranges: a percentage needs a % unit; one end of a range is never a single value', () => {
  const v = run([
    tf('R1', 11, { metric: 'gross margin', value: 42, unit: '%', period: 'FY2023-24' }),
    tf('R2', 11, { metric: 'gross margin', value: 42, period: 'FY2023-24' }),
    tf('R3', 15, cr('revenue', 10, { kind: 'forecast', period: 'FY2025-26' })),
    tf('R4', 15, cr('revenue', 10, { kind: 'forecast', period: 'FY2025-26', raw: '₹10 crore' })),
  ]);
  assert.equal(st(v, 'R1').evidenceValidation, 'supported');
  assert.ok(rej(v, 'R2'));
  assert.equal(acc(v, 'R3').financial!.qualifier, 'range');
  assert.notEqual(get(v, 'R4')?.statuses.evidenceValidation ?? 'unsupported', 'supported');
});

test('multiple figures in one sentence: each figure is classified by its own label', () => {
  const v = run([tf('M1', 17, cr('ebitda', 2, { period: 'FY2023-24' })), tf('M2', 17, cr('revenue', 2, { period: 'FY2023-24' })), tf('M3', 17, cr('revenue', 8.5, { period: 'FY2023-24' }))]);
  assert.equal(st(v, 'M1').evidenceValidation, 'supported');
  assert.match(rej(v, 'M2'), /described as EBITDA/);
  assert.equal(st(v, 'M3').evidenceValidation, 'supported');
});

test('conditional statements are flagged as terms ambiguity, never treated as committed', () => {
  const v = run([tf('K1', 12, cr('capex on machinery', 5, { kind: 'proposal' }))]);
  assert.equal(st(v, 'K1').evidenceValidation, 'ambiguous');
  assert.ok(acc(v, 'K1').flags.some((x) => /terms ambiguity: the figure is conditional/.test(x)));
});

// ---------- periods and conflicts ----------

test('periods: a plain year does not prove a fiscal year; a missing period never establishes a shared period', () => {
  const v = run([
    tf('T1', 16, cr('revenue', 9, { period: 'FY2023-24' })),
    tf('T2', 13, cr('revenue', 8.5)),
    tf('T3', 17, cr('revenue', 8.5)),
    tf('T4', 4, cr('revenue', 30)),
  ]);
  assert.equal(st(v, 'T1').evidenceValidation, 'unable_to_verify');
  assert.match(acc(v, 'T1').validation.reasons.join(' '), /does not establish whether FY2023-24 is a fiscal or calendar period/);
  // T2 and T3 share an amount (no issue); T4 differs with no period: timing ambiguity, not a contradiction.
  assert.ok(!v.conflicts.some((c) => c.issueType === 'contradiction'));
  const timing = v.conflicts.find((c) => c.issueType === 'timing ambiguity' && c.factIds.includes('T4'));
  assert.ok(timing && /no period/.test(timing.issue));
  assert.equal(st(v, 'T4').review, 'requires_clarification');
});

test('conflicts: same measure and period from different documents is a contradiction; projections differing are possible updates', () => {
  const other = textSource('src-t2', V, 'Our revenue in FY2023-24 was ₹9.2 crore.\nWe expect revenue of ₹14 crore in FY2025-26.');
  const v = run([
    tf('X1', 13, cr('revenue', 8.5, { period: 'FY2023-24' })),
    fact('X2', { ...cr('revenue', 9.2, { period: 'FY2023-24' }), raw: 'Our revenue in FY2023-24 was ₹9.2 crore.' }, { sourceId: 'src-t2', location: 'Line 1', excerpt: 'Our revenue in FY2023-24 was ₹9.2 crore.' }),
    tf('X3', 15, cr('revenue', 10, { kind: 'forecast', period: 'FY2025-26', raw: '₹10-12 crore', value: 10 })),
    fact('X4', { ...cr('revenue', 14, { kind: 'forecast', period: 'FY2025-26' }), raw: 'We expect revenue of ₹14 crore in FY2025-26.' }, { sourceId: 'src-t2', location: 'Line 2', excerpt: 'We expect revenue of ₹14 crore in FY2025-26.' }),
    tf('X5', 18, cr('monthly revenue', 3, { period: 'March 2024' })),
  ], { sources: [tx, deck, hdeck, other] });
  const contra = v.conflicts.find((c) => c.issueType === 'contradiction');
  assert.deepEqual(contra?.factIds, ['X1', 'X2']);
  assert.deepEqual([st(v, 'X1').evidenceValidation, st(v, 'X2').evidenceValidation], ['conflicting', 'conflicting']);
  assert.ok(v.conflicts.some((c) => c.issueType === 'timing ambiguity' && /possibly an updated estimate/.test(c.issue) && c.factIds.includes('X4')), 'differing projections are preserved as a possible update');
  assert.ok(!v.conflicts.some((c) => c.factIds.includes('X5') && c.issueType === 'contradiction'), 'a monthly figure never contradicts an annual one');
});

// ---------- calculations ----------

test('calculations: multiple levels recomputed exactly; mismatch, invalid formula, division by zero and cycles are rejected', () => {
  const base = [tf('B1', 13, cr('revenue', 8.5, { period: 'FY2023-24' })), tf('B2', 13, cr('net profit', 1.3, { period: 'FY2023-24' }))];
  const calc = (id: string, formula: string, inputs: string[], extra: Json) => ({ id, subject: NAME, metric: 'net margin', raw: String(extra.value), value: null, unit: '%', currency: null, scale: null, period: 'FY2023-24', kind: 'calculation', formula, inputFactIds: inputs, evidence: [], ...extra });
  const v = run([
    ...base,
    calc('L1', 'B2 / B1', ['B1', 'B2'], { value: 15.3 }),
    calc('L2', 'L1 * 2', ['L1'], { metric: 'double margin', value: 30.6 }),
    calc('BAD', 'B2 / B1', ['B1', 'B2'], { value: 18 }),
    calc('DEP', 'BAD * 2', ['BAD'], { value: 36, unit: null }),
    calc('INV', 'B1 ^ 2', ['B1'], { value: 1 }),
    calc('DIV', 'B1 / (B2 - B2)', ['B1', 'B2'], { value: 1 }),
    calc('C1', 'C2 + 1', ['C2'], { value: 1, unit: null }),
    calc('C2', 'C1 + 1', ['C1'], { value: 1, unit: null }),
  ]);
  const l1 = acc(v, 'L1');
  assert.deepEqual([l1.calculation!.result, l1.calculation!.recomputed, l1.calculation!.roundingApplied], ['match', '15.294118', true]);
  assert.deepEqual(l1.calculation!.inputEvidence.map((e) => e.factId), ['B1', 'B2']);
  assert.equal(l1.statuses.verification, 'unverified', 'a recomputed calculation is derived, never source-confirmed');
  assert.equal(acc(v, 'L2').calculation!.result, 'match', 'second-level calculation recomputed from the first');
  assert.match(rej(v, 'BAD'), /calculation rejected: model result 18 differs from the recomputed 15\.2941/);
  assert.match(rej(v, 'DEP'), /do not resolve/, 'a calculation built on a rejected calculation is rejected too');
  assert.match(rej(v, 'INV'), /not an input fact id, a number/);
  assert.match(rej(v, 'DIV'), /division by zero/);
  assert.ok(rej(v, 'C1') && rej(v, 'C2'));
  assert.deepEqual(v.financialValidation.calculations.map((c) => [c.factId, c.result]).sort(), [['BAD', 'mismatch'], ['DIV', 'invalid'], ['INV', 'invalid'], ['L1', 'match'], ['L2', 'match']]);
});

test('calculations: a monthly figure ×12 is a labelled derived run-rate, never annual revenue; other entities are never combined', () => {
  const calc = (id: string, metric: string, formula: string, inputs: string[], value: number) => ({ id, subject: NAME, metric, raw: String(value), value, unit: null, currency: 'INR', scale: 'crore', period: null, kind: 'calculation', formula, inputFactIds: inputs, evidence: [] });
  const v = run([
    tf('MO', 6, cr('monthly revenue', 4, { kind: 'forecast' })),
    calc('RR', 'annualised revenue run-rate', 'MO * 12', ['MO'], 48),
    calc('AR', 'annual revenue', 'MO * 12', ['MO'], 48),
    fact('OT', { ...cr('revenue', 30, { period: 'FY2023-24' }), subject: 'Larkspur Tile Exports Ltd', raw: 'Revenue was ₹30 crore in FY2023-24.' }, { sourceId: tx.id, location: 'Line 1', excerpt: line(1) }),
  ]);
  const rr = acc(v, 'RR');
  assert.equal(rr.calculation!.result, 'match');
  assert.ok(rr.calculation!.assumptions.some((a) => /derived annualisation.*not reported or historical annual revenue/.test(a)));
  assert.equal(rr.financial!.basis, 'derived');
  assert.match(rej(v, 'AR'), /monthly figure was converted into annual revenue/);
});

test('calculations are downgraded when an input becomes conflicting during reconciliation', () => {
  const allocs = [
    df('U1', 2, '₹38.00 Cr', cr('use of funds: plant acquisition balance', 38, { kind: 'proposal' })),
    df('U2', 2, 'Kiln', cr('use of funds: kiln equipment upgrade', 6, { kind: 'proposal' })),
  ];
  // Ask of ₹48 crore against ₹38 + ₹6 + a mis-stated ₹14 crore working capital -> inconsistent (over by ₹10 crore).
  const wc = fact('U3', { ...cr('use of funds: working capital', 14, { kind: 'proposal' }), raw: 'Working capital ₹14.00 Cr' }, { sourceId: 'src-x', location: 'Line 1', excerpt: 'Working capital ₹14.00 Cr for clay and glazes.' });
  const ask = df('A1', 2, 'Total Raise', cr('funding requested', 48, { kind: 'proposal' }));
  const sum = { id: 'S', subject: NAME, metric: 'capex plus property', raw: '44', value: 44, unit: null, currency: 'INR', scale: 'crore', period: null, kind: 'calculation', formula: 'U1 + U2', inputFactIds: ['U1', 'U2'], evidence: [] };
  const extra = textSource('src-x', V, 'Working capital ₹14.00 Cr for clay and glazes.', 'pitch_deck');
  const v = run([ask, ...allocs, wc, sum], { sources: [tx, deck, hdeck, extra] });
  const r0 = recon(v, 'use_of_funds');
  assert.deepEqual([r0.status, r0.difference], ['inconsistent', '100000000']);
  assert.equal(st(v, 'U1').evidenceValidation, 'conflicting');
  assert.equal(acc(v, 'S').calculation!.result, 'unable_to_verify', 'arithmetic is right, but its inputs are now conflicting');
  assert.match(acc(v, 'S').calculation!.reason!, /not fully supported: U1 \(conflicting\), U2 \(conflicting\)/);
});

// ---------- synthetic pitch deck (structure of a glyph-mapped deck) ----------

test('deck: use of funds 38 + 6 + 4 = 48 reconciles with evidenced INR; the ask is a proposal, not funding received', () => {
  const v = run([
    df('A1', 2, 'Total Raise', cr('funding requested', 48, { kind: 'proposal' })),
    df('U1', 2, '₹38.00 Cr', cr('use of funds: plant acquisition balance', 38, { kind: 'proposal' })),
    df('U2', 2, 'Kiln', cr('use of funds: kiln equipment upgrade', 6, { kind: 'proposal' })),
    df('U3', 2, 'Working Capital', cr('use of funds: working capital', 4, { kind: 'proposal' })),
    df('A2', 2, 'Total Raise', cr('funding received', 48)),
  ]);
  const r = recon(v, 'use_of_funds');
  assert.deepEqual([r.status, r.currency, r.difference, r.roundingApplied, r.computed], ['consistent', 'INR', '0', false, '480000000']);
  assert.deepEqual(['U1', 'U2', 'U3'].map((id) => get(v, id)!.financial!.category), ['property_acquisition', 'capex', 'working_capital']);
  assert.match(rej(v, 'A2'), /described as funding requested/);
});

test('deck: a glyph extracted as "n" is never a currency; the deck-level glyph warning is reported separately', () => {
  const v = run([
    df('G1', 1, 'Raising for', cr('funding requested', 48, { kind: 'proposal' })),
    df('G2', 1, 'Raising for', { metric: 'funding requested', value: 48, scale: 'crore', currency: null, kind: 'proposal' }),
    df('G3', 1, 'Run-Rate', cr('annualised revenue run-rate', 48, { kind: 'forecast' })),
  ]);
  const g1 = acc(v, 'G1');
  assert.equal(g1.statuses.evidenceValidation, 'unable_to_verify');
  assert.match(g1.validation.reasons.join(' '), /glyph extracted as "n".*never substituted/);
  assert.deepEqual([g1.financial!.currency.stated, g1.financial!.currency.evidence], [null, 'unreliable_glyph']);
  assert.equal(acc(v, 'G2').financial!.currency.evidence, 'unreliable_glyph', '"crore" alone never implies INR');
  assert.equal(acc(v, 'G3').financial!.basis, 'run_rate');
  assert.ok(v.adminFollowUp.some((x) => /Extraction: deck\.pdf page 1: .*Wingdings.*Never substituted/.test(x)));
});

test('deck: glyph amounts reconcile only as arithmetic; currency uncertainty is preserved', () => {
  const glyphDeck: FiSource = { ...deck, id: 'src-g', text: DECK.replace(/₹/g, 'n ') };
  const g = (id: string, needle: string, metric: string, value: number) => fact(id, { metric, value, scale: 'crore', currency: 'INR', kind: 'proposal', raw: glyphDeck.text.split('\n').find((l) => l.includes(needle))! }, { sourceId: 'src-g', location: 'Page 2', excerpt: glyphDeck.text.split('\n').find((l) => l.includes(needle))! });
  const v = run([g('A', 'Total Raise', 'funding requested', 48), g('B', 'Plant Acquisition', 'use of funds: plant acquisition balance', 38), g('C', 'Kiln', 'use of funds: kiln equipment upgrade', 6), g('D', 'Working Capital', 'use of funds: working capital', 4)], { sources: [tx, glyphDeck] });
  const r = recon(v, 'use_of_funds');
  assert.deepEqual([r.status, r.arithmetic?.holds, r.arithmetic?.difference], ['not_applicable', true, '0']);
  assert.match(r.reason, /currency of these amounts is not evidenced/);
  assert.ok(['A', 'B', 'C', 'D'].every((id) => get(v, id)!.statuses.evidenceValidation === 'unable_to_verify'));
});

test('deck: equity offer with a profit offer is not a simple equity transaction', () => {
  const v = run([
    df('A1', 2, 'Total Raise', cr('funding requested', 48, { kind: 'proposal' })),
    df('E1', 3, 'Equity Ownership', { metric: 'equity offered', value: 25, unit: '%', kind: 'proposal' }),
    df('E2', 3, 'Equity Ownership', { metric: 'investor profit offer', value: 8, unit: '%', kind: 'proposal' }),
  ]);
  // The deck line does not name the company, so the Stage 1 entity rule abstains; value and classification pass.
  for (const id of ['E1', 'E2']) {
    const f = acc(v, id);
    assert.deepEqual([f.validation.checks.value.outcome, f.validation.checks.classification.outcome, f.validation.checks.entity.outcome], ['pass', 'pass', 'unable_to_verify'], `${id}: ${f.validation.reasons.join(' | ')}`);
  }
  const r = recon(v, 'equity_valuation');
  assert.equal(r.status, 'not_applicable');
  assert.match(r.reason, /not a simple equity transaction/);
});

test('deck: a Year 1 figure labelled "Actual" inside projections stays ambiguous and requires founder clarification', () => {
  const v = run([
    df('Y1', 3, '(Actual)', cr('Year 1 revenue', 30, { period: 'Year 1' })),
    df('Y2', 4, 'Year-1 revenue', cr('Year 1 revenue', 30, { period: 'Year 1' })),
    df('RR', 3, '(Actual)', cr('annualised revenue run-rate', 48, { kind: 'forecast' })),
  ]);
  for (const id of ['Y1', 'Y2']) {
    const f = get(v, id)!;
    assert.ok(f, rej(v, id));
    assert.notEqual(f.statuses.evidenceValidation, 'supported', `${id} must never be verified historical revenue`);
    assert.equal(f.statuses.verification, 'unverified');
    assert.equal(f.statuses.review, 'requires_clarification');
    assert.notEqual(f.financial!.nature, 'actual');
  }
  assert.ok(v.conflicts.some((c) => c.issueType === 'label ambiguity' && c.factIds.includes('Y1') && /labelled "Actual" inside projections/.test(c.issue)));
  assert.ok(v.conflicts.some((c) => c.factIds.includes('Y1') && /run-rate is not reported annual revenue/.test(c.issue)));
  assert.equal(acc(v, 'Y1').kind, 'claimed_actual', 'the ambiguity is preserved, not silently reclassified');
});

// ---------- second venture: OCR, market statistics, third parties, proposed vs approved ----------

const hrun = (facts: Json[], conflicts: Json[] = []) => run(facts, { ventureId: HV, trustedEntities: HTRUSTED }, conflicts);
const hf = (id: string, extra: Json, ev: Json | Json[]) => ({ ...fact(id, extra, ev), subject: HNAME });
const hline = (needle: string) => HDECK.split('\n').find((l) => l.includes(needle))!;

test('OCR evidence: matched in the server OCR transcript with server-side coordinates; always unverified', () => {
  const v = hrun([
    hf('O1', { metric: 'built-up area', value: 112000, unit: 'sq ft', raw: '1,12,000 sq. ft.' }, { sourceId: 'src-h', location: 'OCR, Page 4', excerpt: '1,12,000 sq. ft.', visualRegion: { x: 0, y: 0, width: 1, height: 1 } }),
    hf('O2', { metric: 'floors', value: 7, raw: '7 F1oors' }, { sourceId: 'src-h', location: 'OCR, Page 4', excerpt: '7 F1oors' }),
    hf('O3', { metric: 'built-up area', value: 125000, unit: 'sq ft', raw: '1,25,000 sq. ft.' }, { sourceId: 'src-h', location: 'OCR, Page 4', excerpt: '1,25,000 sq. ft.' }),
    hf('O4', { metric: 'land area', value: 4500, raw: '4,500 sq. yd.' }, { sourceId: 'src-h', location: 'OCR, Page 2', excerpt: '4,500 sq. yd.' }),
  ]);
  const o1 = acc(v, 'O1');
  assert.deepEqual([o1.evidence[0].evidenceType, o1.statuses.evidenceValidation, o1.statuses.verification, o1.statuses.review], ['ocr_transcription', 'unable_to_verify', 'unverified', 'requires_admin_review']);
  assert.deepEqual(o1.evidence[0].visualRegion, { x: 0.5104, y: 0.2407, width: 0.1875, height: 0.0463 }, 'the region comes from OCR coordinates, not the model');
  assert.ok(o1.flags.some((x) => /OCR evidence/.test(x)));
  assert.equal(acc(v, 'O2').statuses.evidenceValidation, 'ambiguous', 'uncertain OCR characters require Admin verification');
  assert.match(v.rejected.map((r) => r.reason).join(' | '), /excerpt not found in the OCR transcript of page 4/);
  assert.match(v.rejected.map((r) => r.reason).join(' | '), /no local OCR transcript exists for page 2/);
  assert.ok(v.adminFollowUp.some((x) => /lotusbay\.pdf page 4 is image-only text transcribed by local OCR \(test-ocr, 8 lines, some uncertain\)/.test(x)));
});

test('mixed native-text and OCR evidence never promotes an OCR-only value', () => {
  const v = hrun([hf('MX', { metric: 'built-up area', value: 112000, unit: 'sq ft', raw: '1,12,000 sq. ft.' }, [
    { sourceId: 'src-h', location: 'Page 2', excerpt: hline('Proposed Layout') },
    { sourceId: 'src-h', location: 'OCR, Page 4', excerpt: '1,12,000 sq. ft.' },
  ])]);
  const f = acc(v, 'MX');
  assert.equal(f.visualOnly, false);
  assert.equal(f.statuses.evidenceValidation, 'unable_to_verify');
  assert.match(f.validation.reasons.join(' '), /stated only in OCR or visual-transcription evidence/);
});

test('proposed vs approved: OCR "Approved Layout" against native "Proposed Layout" is kept for clarification', () => {
  const v = hrun([
    hf('PR', { metric: 'floors (configuration status)', value: null, raw: 'Seven floors and one basement are planned.' }, { sourceId: 'src-h', location: 'Page 2', excerpt: 'Seven floors and one basement are planned.' }),
    hf('AP', { metric: 'construction approvals', value: 'Sanction Received', raw: 'Sanction Received' }, { sourceId: 'src-h', location: 'OCR, Page 4', excerpt: 'Sanction Received Building Permits' }),
  ], [{ factIds: ['PR', 'AP'], issue: 'label ambiguity: page 2 describes the configuration as proposed/planned while the image on page 4 says approved', resolutionNeeded: 'Founder to provide the sanctioned plan and approval documents.' }]);
  assert.notEqual(st(v, 'AP').verification, 'source_confirmed', 'an OCR approval claim is never source-confirmed');
  assert.ok(v.conflicts.some((c) => c.issueType === 'label ambiguity' && c.factIds.includes('PR') && c.factIds.includes('AP')));
});

test('planned infrastructure is not operational; proposed capacity is not existing capacity', () => {
  const v = hrun([
    hf('CP', { metric: 'existing bed capacity', value: 160, unit: 'beds', raw: hline('bed student') }, { sourceId: 'src-h', location: 'Page 2', excerpt: hline('bed student') }),
    hf('FL', { metric: 'floors', value: null, raw: 'Seven floors and one basement are planned.' }, { sourceId: 'src-h', location: 'Page 2', excerpt: 'Seven floors and one basement are planned.' }),
  ]);
  const cp = get(v, 'CP');
  assert.ok(!cp || cp.statuses.evidenceValidation !== 'supported', 'one end of a proposed range is never existing capacity');
  if (cp) assert.notEqual(cp.kind, 'claimed_actual');
  const fl = get(v, 'FL');
  if (fl) assert.notEqual(fl.kind, 'claimed_actual');
});

test('market statistics, third-party investments and acquisition price are never venture figures or the investment ask', () => {
  const v = hrun([
    hf('MK', { metric: 'domestic tourists', value: 842000, raw: hline('domestic tourists') }, { sourceId: 'src-h', location: 'Page 3', excerpt: hline('domestic tourists') }),
    hf('TP', { metric: 'investment', value: 1200, scale: 'crore', currency: 'INR', raw: hline('Coral Crest'), kind: 'proposal' }, { sourceId: 'src-h', location: 'Page 3', excerpt: hline('Coral Crest') }),
    hf('AQ', { metric: 'funding requested', value: 64, scale: 'crore', currency: 'INR', raw: hline('offered for acquisition'), kind: 'proposal' }, { sourceId: 'src-h', location: 'Page 3', excerpt: hline('offered for acquisition') }),
    hf('AQ2', { metric: 'property acquisition price', value: 64, scale: 'crore', currency: 'INR', raw: hline('offered for acquisition'), kind: 'proposal' }, { sourceId: 'src-h', location: 'Page 3', excerpt: hline('offered for acquisition') }),
  ]);
  assert.match(rej(v, 'MK'), /market or industry statistic/);
  assert.match(rej(v, 'TP'), /attributed to Coral Crest Hostels/);
  assert.match(rej(v, 'AQ'), /described as property acquisition price in the quotation, not funding requested/);
  assert.equal(acc(v, 'AQ2').financial!.category, 'property_acquisition');
});

// ---------- isolation, legacy, field drafts ----------

test('cross-venture isolation and unauthorised documents: evidence from another venture or an unknown source is refused', () => {
  const v = run([
    fact('XV', { ...cr('revenue', 64), raw: hline('offered for acquisition') }, { sourceId: 'src-h', location: 'Page 3', excerpt: hline('offered for acquisition') }),
    fact('UN', { ...cr('revenue', 8.5), raw: line(13) }, { sourceId: 'src-unknown', location: 'Line 13', excerpt: line(13) }),
  ]);
  assert.equal(v.facts.length, 0);
  const all = v.rejected.map((r) => r.reason).join(' | ');
  assert.match(all, /belongs to a different venture; cross-venture evidence is refused/);
  assert.match(all, /src-unknown is not an authorised source of this venture/);
  assert.equal(v.financialValidation.reconciliations.length, 0);
});

test('legacy assessments (no financial record) remain readable and are never treated as Stage 2 validated', () => {
  const v = run([tf('LG', 13, cr('revenue', 8.5, { period: 'FY2023-24' }))]);
  const legacy = JSON.parse(JSON.stringify(v));
  delete legacy.run.provenance;
  delete legacy.financialValidation;
  for (const f of legacy.facts) for (const k of ['validation', 'statuses', 'financial', 'calculation']) delete f[k];
  const [rec] = factEvidenceRecords(legacy);
  assert.deepEqual([rec.statuses.evidenceValidation, rec.statuses.verification, rec.statuses.review], ['unable_to_verify', 'unverified', 'requires_admin_review']);
  assert.ok(rec.validation.failureReasons[0].startsWith(`legacy assessment: validated before ${EVIDENCE_VALIDATOR_VERSION}`));
});

test('field drafts: only supported facts propose fields; glyph-currency, conflicting and calculated values stay internal', async () => {
  const q21 = questionsOf('CONST').find((q) => /investment amount you are currently looking to raise/i.test(q.questionText))!.questionNumber!;
  const go = async (f: Json) => {
    const out = blankOutput(V, 'CONST');
    out.facts = [f];
    setPoint(out, q21, 1, 'provided', [f.id]);
    const r = await runFounderIntelligence({ gateway: fakeGateway(out), ventureId: V, ventureRecord: { id: V, sector: 'Construction', company_name: NAME }, mode: 'production', sources: [tx, deck], asOfDate: '2026-12-28' });
    assert.ok(r.ok && r.claims?.ok, r.ok ? JSON.stringify(r.claims?.rejected) : r.errors.join('; '));
    return r.ok && r.claims?.ok ? r.claims.value : null;
  };
  const ok = (await go(tf('F1', 2, cr('capital sought', 48, { kind: 'proposal' }))))!;
  assert.equal(ok.claims.length, 1);
  const glyph = (await go(df('F2', 1, 'Raising for', cr('capital sought', 48, { kind: 'proposal' }))))!;
  assert.equal(glyph.claims.length, 0, 'currency not legible: no field');
  assert.match(glyph.internalDrafts[0].retainReason, /glyph extracted as "n"/);
});

// ---------- synthetic PDF end to end ----------

test('synthetic PDF end to end: ingest, cite pages, validate and reconcile', async () => {
  const doc = await extractPdf(buildPdf([
    { text: ['Larkspur Ceramics Pvt Ltd is raising Rs 20 crore.'] },
    { text: ['Use of funds: Rs 12 crore for machinery.', 'Rs 8 crore for working capital.'] },
  ]), loadPdfJs);
  const src: FiSource = { id: 'src-pdf', ventureId: V, kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT', text: doc.text, fileName: 'synthetic.pdf', units: doc.units, hasVisualAttachment: false };
  const ex = (n: number, needle: string) => doc.text.split('\n').find((l) => l.includes(needle))!;
  const pf = (id: string, page: number, needle: string, extra: Json) => fact(id, { raw: ex(page, needle), ...extra }, { sourceId: 'src-pdf', location: `Page ${page}`, excerpt: ex(page, needle) });
  const v = run([
    pf('P1', 1, 'raising', cr('funding requested', 20, { kind: 'proposal' })),
    pf('P2', 2, 'machinery', cr('use of funds: machinery', 12, { kind: 'proposal' })),
    pf('P3', 2, 'working capital', cr('use of funds: working capital', 8, { kind: 'proposal' })),
    pf('P4', 1, 'raising', cr('funding requested', 20, { kind: 'proposal', period: 'FY2024-25' })),
  ], { sources: [src] });
  assert.equal(doc.units.length, 2);
  const r = v.financialValidation.reconciliations.find((x) => x.check === 'use_of_funds');
  assert.equal(r?.status, 'consistent', JSON.stringify(v.rejected));
  assert.equal(st(v, 'P4').evidenceValidation, 'unable_to_verify', 'a period not in the document is never inferred');
});
