// Stage 1 evidence records, evidence validation and independent statuses.
// Synthetic fictional fixtures and fake model responses only: no live AI, no real venture or benchmark data.
// These tests show the deterministic rules behave as specified. They are not a measure of real-document accuracy.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FI_PROMPT_SHA256, FI_PROMPT_VERSION, runFounderIntelligence } from '../agents/founderIntelligence.ts';
import { EVIDENCE_VALIDATOR_VERSION, EXTRACTION_ASSIGNABLE, LEGACY_VALIDATOR_VERSION } from '../contracts/evidence.ts';
import { factEvidenceRecords, validateFounderIntelligence } from '../contracts/founderIntelligence.ts';
import type { FiContext, FiSource, ValidatedFounderIntelligence } from '../contracts/founderIntelligence.ts';
import { makeUnit } from '../ingest/types.ts';
import type { LlmAttachment } from '../providers/types.ts';
import { blankOutput, CONST, fakeGateway, imageSource, questionsOf, setPoint, textSource } from './fixtures/fiFixtures.ts';

const V = 'ven-lotus';
const TRANSCRIPT = [
  'Speaker A: I am Priya Nair, founder of Lotus Studios Pvt Ltd.', // 1
  'The company is seeking ₹48 crore in investment.', // 2
  'Our revenue in FY2023-24 was ₹8.5 crore.', // 3
  'We received ₹5 crore from angel investors in FY2022-23.', // 4
  'Lotus Studios Infra Pvt Ltd reported revenue of ₹30 crore in FY2023-24.', // 5
  'Our total project cost is ₹40 crore.', // 6
  'Revenue for FY2023-24 was ₹9 crore according to the audited statement.', // 7
  'We expect revenue to reach ₹20 crore next year.', // 8
  'The founders hold a 60% stake in the company.', // 9
  'Project cost stands at ₹40 crore for the second phase.', // 10 (no stated entity)
].join('\n');
const SUBJECT = 'Lotus Studios Pvt Ltd';
const TRUSTED = [{ id: V, name: 'Lotus Studios Private Limited', type: 'venture' as const }];
const src = textSource('src-l', V, TRANSCRIPT);

type Json = Record<string, any>;
const line = (n: number) => TRANSCRIPT.split('\n')[n - 1];
function fct(id: string, n: number, extra: Json = {}, sourceId = src.id): Json {
  return {
    id, subject: SUBJECT, metric: 'statement', raw: line(n), value: null, unit: null, currency: null, scale: null, period: null, kind: 'declaration',
    evidence: [{ sourceId, location: `Line ${n}`, excerpt: line(n), sourceAuthor: 'founder' }], formula: null, inputFactIds: [], ...extra,
  };
}
const money = (metric: string, value: number, extra: Json = {}) => ({ metric, value, scale: 'crore', currency: 'INR', kind: 'claimed_actual', ...extra });

function run(facts: Json[], over: Partial<FiContext> = {}, key: 'CONST' | null = null): ValidatedFounderIntelligence {
  const out = blankOutput(V, key);
  out.facts = facts;
  if (!key) out.unmappedFactIds = facts.map((f) => f.id);
  const r = validateFounderIntelligence(out, {
    ventureId: V, template: key ? CONST() : null, questions: key ? questionsOf('CONST') : [], recordIndustry: key ? 'Construction & Building Development' : null,
    sources: [src], trustedEntities: TRUSTED, ...over,
  });
  assert.ok(r.ok, r.ok ? '' : r.errors.join('; '));
  return r.value;
}
const accepted = (v: ValidatedFounderIntelligence, id: string) => v.facts.find((f) => f.id === id);
const rejection = (v: ValidatedFounderIntelligence, id: string) => v.rejected.filter((r) => r.reason.startsWith(`${id}:`) || r.path.startsWith(`facts[`) && r.reason.includes(id)).map((r) => r.reason).join(' | ');
const evidenceRejection = (v: ValidatedFounderIntelligence) => v.rejected.map((r) => r.reason).join(' | ');

test('correct quotation and value: supported, source-confirmed, normalised, with a complete evidence record', () => {
  const v = run([fct('F-ask', 2, money('funding requested', 48, { kind: 'proposal' }))]);
  const f = accepted(v, 'F-ask')!;
  assert.ok(f, evidenceRejection(v));
  assert.equal(f.metricCategory, 'funding_requested');
  assert.deepEqual(f.normalized, { amount: 48, scale: 'crore', baseAmount: 480_000_000, currency: 'INR', unit: null, percent: false, method: 'deterministic' });
  assert.deepEqual(f.statuses, { completeness: 'provided', evidenceValidation: 'supported', verification: 'source_confirmed', review: 'pending', origin: 'meeting_transcript' });
  assert.equal(f.raw, line(2), 'original value preserved alongside the normalised value');
  assert.deepEqual([f.entity.id, f.entity.resolution, f.entity.type], [V, 'trusted', 'venture']);
  assert.equal(f.periodInfo.nature, 'proposed_terms');
  assert.equal(f.validation.validatorVersion, EVIDENCE_VALIDATOR_VERSION);
  assert.ok(Object.values(f.validation.checks).every((c) => c.outcome === 'pass' || c.outcome === 'not_applicable'));
  const ev = f.evidence[0];
  assert.deepEqual([ev.evidenceType, ev.documentVersion.basis, ev.checks], ['text_quote', 'computed_text_hash', { document: 'pass', location: 'pass', quotation: 'pass' }]);
  assert.match(ev.documentVersion.sha256, /^[0-9a-f]{64}$/);

  const [rec] = factEvidenceRecords(v, 'run-1');
  for (const k of ['factId', 'ventureId', 'runId', 'entity', 'metric', 'originalValue', 'normalizedValue', 'originalUnit', 'originalCurrency', 'period', 'extractionMethod', 'evidence', 'validation', 'statuses', 'provenance']) {
    assert.ok(k in rec, `evidence record has ${k}`);
  }
  assert.deepEqual([rec.ventureId, rec.runId, rec.legacy, rec.extractionMethod, rec.evidence[0].documentId, rec.evidence[0].location], [V, 'run-1', false, 'model_text_extraction', src.id, 'Line 2']);
});

test('stored sources contribute their immutable content hash as the document version', () => {
  const stored: FiSource & { attachments: LlmAttachment[] } = { ...src, sha256: 'a'.repeat(64) };
  const v = run([fct('F-ask', 2, money('funding requested', 48, { kind: 'proposal' }))], { sources: [stored] });
  assert.deepEqual(accepted(v, 'F-ask')!.evidence[0].documentVersion, { sha256: 'a'.repeat(64), basis: 'stored_content_hash' });
});

test('correct quotation but incorrect value is rejected with the figure actually stated', () => {
  const v = run([fct('F-ask', 2, money('funding requested', 50, { kind: 'proposal' }))]);
  assert.equal(accepted(v, 'F-ask'), undefined);
  assert.match(rejection(v, 'F-ask'), /\[D value\] value 50 crore is not stated in the cited quotation/);
});

test('correct number, wrong financial classification: "seeking ₹48 crore" is never revenue, funding received or valuation', () => {
  const v = run([
    fct('F-rev', 2, money('revenue', 48)),
    fct('F-recv', 2, money('funding received', 48)),
    fct('F-val', 2, money('valuation', 48)),
    fct('F-ask', 2, money('funding requested', 48, { kind: 'proposal' })),
  ]);
  for (const id of ['F-rev', 'F-recv', 'F-val']) assert.equal(accepted(v, id), undefined, `${id} must be rejected`);
  // Revenue is a sensitive category: the pre-existing express-statement guard rejects it before the label check runs.
  assert.match(rejection(v, 'F-rev'), /\[G classification\] revenue is not expressly stated in the cited excerpt/);
  for (const id of ['F-recv', 'F-val']) assert.match(rejection(v, id), /\[G classification\] the figure is described as funding requested in the quotation/);
  assert.equal(accepted(v, 'F-ask')!.statuses.evidenceValidation, 'supported');
});

test('a metric without a label next to the figure is rejected; uncategorised numeric metrics need Admin review', () => {
  const v = run([fct('F-cost', 6, money('project cost', 40, { kind: 'declaration' })), fct('F-x', 6, money('ongoing project value', 40, { kind: 'declaration' }))]);
  assert.equal(accepted(v, 'F-cost')!.statuses.evidenceValidation, 'supported');
  const x = accepted(v, 'F-x')!;
  assert.deepEqual([x.statuses.evidenceValidation, x.statuses.review, x.statuses.verification], ['unable_to_verify', 'requires_admin_review', 'unverified']);
  assert.match(x.validation.reasons.join(' '), /\[G classification\] metric "ongoing project value" is outside the deterministic financial categories/);
});

test('incorrect document reference and unauthorised or cross-venture sources are refused', () => {
  const other = textSource('src-other', 'ven-other', TRANSCRIPT);
  const v = run([fct('F-doc', 2, money('funding requested', 48, { kind: 'proposal' }), 'nope'), fct('F-x', 2, money('funding requested', 48, { kind: 'proposal' }), 'src-other')], { sources: [src, other] });
  assert.deepEqual(v.facts, []);
  const all = evidenceRejection(v);
  assert.match(all, /\[A document\] sourceId nope is not an authorised source of this venture/);
  assert.match(all, /\[A document\] sourceId src-other belongs to a different venture; cross-venture evidence is refused/);
  assert.match(all, /F-doc: no resolvable evidence/);
});

test('incorrect page reference: a quote on the wrong page, a missing page and an unreadable page are each rejected', () => {
  const paged: FiSource & { attachments: LlmAttachment[] } = {
    ...src, id: 'src-p', text: ['--- Page 1 ---', line(3), '--- Page 2 ---', 'Team and hiring plan.', '--- Page 3 ---', ''].join('\n'),
    units: [makeUnit('page', 1, 200, 0, false), makeUnit('page', 2, 200, 0, false), makeUnit('page', 3, 0, 0, false)],
  };
  const at = (id: string, loc: string) => ({ ...fct(id, 3, money('revenue', 8.5, { period: 'FY2023-24' })), evidence: [{ sourceId: 'src-p', location: loc, excerpt: line(3) }] });
  const v = run([at('F-ok', 'Page 1'), at('F-p2', 'Page 2'), at('F-p9', 'Page 9'), at('F-p3', 'Page 3')], { sources: [paged] });
  assert.deepEqual(v.facts.map((f) => f.id), ['F-ok']);
  const all = evidenceRejection(v);
  assert.match(all, /\[C quotation\] excerpt not found at Page 2/);
  assert.match(all, /\[B location\] source has no page 9 marker/);
  assert.match(all, /\[B location\] Page 3 is marked unreadable and cannot support a fact; manual check required/);
});

test('incorrect financial period is rejected; a period not stated in the quotation is never inferred', () => {
  const v = run([
    fct('F-wrong', 3, money('revenue', 8.5, { period: 'FY2022-23' })),
    fct('F-ok', 3, money('revenue', 8.5, { period: 'FY2023-24' })),
    fct('F-unstated', 6, money('project cost', 40, { kind: 'declaration', period: 'FY2024-25' })),
  ]);
  assert.match(rejection(v, 'F-wrong'), /\[F period\] the quotation states fy2023-24, not FY2022-23/);
  const ok = accepted(v, 'F-ok')!;
  assert.deepEqual([ok.statuses.evidenceValidation, ok.periodInfo], ['supported', { original: 'FY2023-24', endDate: '2024-03-31', nature: 'historical' }]);
  const u = accepted(v, 'F-unstated')!;
  assert.equal(u.statuses.evidenceValidation, 'unable_to_verify');
  assert.match(u.validation.reasons.join(' '), /\[F period\] FY2024-25 is not stated in the cited evidence; the period may not be inferred/);
});

test('incorrect currency, scale and unit are rejected with the correction needed', () => {
  const v = run([
    fct('F-usd', 2, money('funding requested', 48, { kind: 'proposal', currency: 'USD' })),
    fct('F-lakh', 2, money('funding requested', 48, { kind: 'proposal', scale: 'lakh' })),
    fct('F-pct-missing', 9, { metric: 'equity stake held', value: 60, unit: null, kind: 'declaration' }),
    fct('F-pct', 9, { metric: 'equity stake held', value: 60, unit: '%', kind: 'declaration' }),
    fct('F-lakh-eq', 2, money('funding requested', 4800, { kind: 'proposal', scale: 'lakh' })),
  ]);
  assert.match(rejection(v, 'F-usd'), /\[D value\] currency USD contradicts the quotation, which states INR/);
  assert.match(rejection(v, 'F-lakh'), /\[D value\] value 48 lakh does not match the quotation, which states 48 crore; correct the scale/);
  assert.match(rejection(v, 'F-pct-missing'), /\[D value\] value 60 units is not stated/);
  assert.equal(accepted(v, 'F-pct')!.normalized!.percent, true);
  const eq = accepted(v, 'F-lakh-eq')!;
  assert.equal(eq.normalized!.baseAmount, 480_000_000, '4,800 lakh equals 48 crore after deterministic normalisation');
  assert.equal(eq.raw, line(2));
});

test('proposed versus existing: an amount being sought is reclassified from actual to proposal and held for review', () => {
  const v = run([fct('F-ask', 2, money('funding requested', 48, { kind: 'claimed_actual' }))]);
  const f = accepted(v, 'F-ask')!;
  assert.equal(f.kind, 'proposal');
  assert.deepEqual([f.statuses.evidenceValidation, f.statuses.review, f.statuses.verification], ['ambiguous', 'requires_admin_review', 'unverified']);
  assert.ok(v.corrections.some((c) => c.path === 'facts[0].kind' && c.to === 'proposal'));
});

test('funding requested versus funding received are kept apart', () => {
  const v = run([
    fct('F-recv', 4, money('funding received', 5, { period: 'FY2022-23' })),
    fct('F-recv-as-ask', 4, money('funding requested', 5, { kind: 'proposal' })),
    fct('F-ask-as-recv', 2, money('funding received', 48)),
  ]);
  assert.equal(accepted(v, 'F-recv')!.statuses.evidenceValidation, 'supported');
  assert.match(rejection(v, 'F-recv-as-ask'), /described as funding received in the quotation, not funding requested/);
  assert.match(rejection(v, 'F-ask-as-recv'), /described as funding requested in the quotation, not funding received/);
});

test('entities with similar names are never mixed; unresolved entities keep their description and no invented ID', () => {
  const v = run([
    fct('F-wrong-co', 5, money('revenue', 30, { period: 'FY2023-24' })),
    fct('F-infra', 5, { ...money('revenue', 30, { period: 'FY2023-24' }), subject: 'Lotus Studios Infra Pvt Ltd' }),
    fct('F-own', 3, money('revenue', 8.5, { period: 'FY2023-24' })),
    fct('F-person', 1, { subject: 'Priya Nair', metric: 'introduction' }),
    fct('F-nosubj', 10, money('project cost', 40, { kind: 'declaration' })),
  ]);
  const ns = accepted(v, 'F-nosubj')!;
  assert.deepEqual([ns.statuses.evidenceValidation, ns.statuses.review], ['unable_to_verify', 'requires_admin_review'], 'a figure with no stated entity is held for review');
  assert.match(ns.validation.reasons.join(' '), /\[E entity\] the quotation does not identify "Lotus Studios Pvt Ltd"/);
  assert.match(rejection(v, 'F-wrong-co'), /\[E entity\] the quotation refers to "Lotus Studios Infra Pvt Ltd", a different entity with a name similar to "Lotus Studios Pvt Ltd"/);
  const infra = accepted(v, 'F-infra')!;
  assert.deepEqual([infra.entity.id, infra.entity.resolution, infra.entity.key], [null, 'ambiguous_similar_name', 'unresolved:lotus studios infra']);
  assert.deepEqual([infra.statuses.evidenceValidation, infra.statuses.review], ['ambiguous', 'requires_admin_review']);
  assert.deepEqual([accepted(v, 'F-own')!.entity.id, accepted(v, 'F-own')!.entity.resolution], [V, 'trusted']);
  const person = accepted(v, 'F-person')!;
  assert.deepEqual([person.entity.id, person.entity.type, person.entity.typeBasis, person.entity.description], [null, 'person', 'heuristic', 'Priya Nair']);
  assert.equal(person.statuses.review, 'requires_admin_review', 'unresolved entity flagged for review');
  assert.ok(!infra.statuses || !('entityId' in infra), 'no model-supplied entity identifiers');
});

test('missing and unreadable evidence: completeness distinguishes an unreadable input from a missing answer', () => {
  const unreadable: FiSource & { attachments: LlmAttachment[] } = { ...src, id: 'src-u', text: '--- Page 1 ---\n', units: [makeUnit('page', 1, 0, 0, false)] };
  const vU = run([], { sources: [unreadable] }, 'CONST');
  assert.ok(vU.answers.every((a) => a.points.every((p) => p.completeness === 'unreadable' && p.evidenceValidation === null)));
  const vM = run([], {}, 'CONST');
  assert.ok(vM.answers.every((a) => a.points.every((p) => p.completeness === 'missing')));
  assert.ok(vM.facts.length === 0, 'nothing is generated to fill missing fields');
});

test('conflicting statements: the server detects different amounts for the same measure and requires clarification', () => {
  const v = run([fct('F-a', 3, money('revenue', 8.5, { period: 'FY2023-24' })), fct('F-b', 7, money('revenue', 9, { period: 'FY2023-24' })), fct('F-fc', 8, money('revenue', 20, { kind: 'forecast' }))]);
  const c = v.conflicts.find((x) => x.issueType === 'contradiction')!;
  assert.deepEqual(c.factIds.sort(), ['F-a', 'F-b']);
  for (const id of ['F-a', 'F-b']) {
    const f = accepted(v, id)!;
    assert.deepEqual([f.statuses.evidenceValidation, f.statuses.review, f.statuses.verification], ['conflicting', 'requires_clarification', 'unverified']);
  }
  assert.notEqual(accepted(v, 'F-fc')!.statuses.evidenceValidation, 'conflicting', 'a forecast never conflicts with an actual');
});

test('unsupported claims: figures absent from the quotation and facts without evidence are rejected', () => {
  const v = run([
    fct('F-raw', 3, { ...money('revenue', 8.5, { period: 'FY2023-24' }), raw: 'Revenue FY2023-24 ₹8.5 crore and EBITDA ₹2 crore' }),
    { ...fct('F-none', 3), evidence: [] },
  ]);
  assert.match(rejection(v, 'F-raw'), /\[D value\] raw value states 2 crore, which is not in the cited quotation/);
  assert.match(rejection(v, 'F-none'), /F-none: no resolvable evidence \(unsupported fact rejected\)/);
});

test('untrusted verification, review, approval and publication states from the model are discarded and reported', () => {
  const v = run([fct('F-ask', 2, money('funding requested', 48, {
    kind: 'proposal', independentlyVerified: true, verification: 'independently_verified', reviewStatus: 'approved', published: true, entityId: 'company-123',
  }))]);
  const f = accepted(v, 'F-ask')!;
  assert.equal(f.independentlyVerified, false);
  assert.ok(EXTRACTION_ASSIGNABLE.verification.includes(f.statuses.verification) && EXTRACTION_ASSIGNABLE.review.includes(f.statuses.review));
  assert.equal(f.entity.id, V, 'entity ID comes from the trusted record, not the model');
  for (const k of ['independentlyVerified', 'verification', 'reviewStatus', 'published', 'entityId']) {
    assert.ok(v.corrections.some((c) => c.path === `facts[0].${k}`), `${k} discard reported`);
  }
});

test('visual evidence: valid regions kept, invalid regions discarded; visual transcriptions are never source-confirmed', () => {
  const img = imageSource('img', V);
  const vis = (id: string, region: unknown) => ({
    ...fct(id, 1, { subject: SUBJECT, metric: 'revenue', raw: 'Transcription: revenue ₹8 crore', value: 8, scale: 'crore', currency: 'INR', kind: 'claimed_actual' }),
    evidence: [{ sourceId: 'img', location: 'Visual summary, page 1', excerpt: 'Transcription: revenue ₹8 crore', visualRegion: region }],
  });
  const v = run([vis('F-v1', { x: 0.1, y: 0.2, width: 0.5, height: 0.3 }), vis('F-v2', { x: 0.8, y: 0, width: 0.5, height: 0.3 })], { sources: [img] });
  const [a, b] = [accepted(v, 'F-v1')!, accepted(v, 'F-v2')!];
  assert.deepEqual(a.evidence[0].visualRegion, { x: 0.1, y: 0.2, width: 0.5, height: 0.3 });
  assert.equal(b.evidence[0].visualRegion, null);
  assert.ok(v.corrections.some((c) => c.path.endsWith('visualRegion')));
  assert.deepEqual([a.statuses.evidenceValidation, a.statuses.verification, a.statuses.origin, a.extractionMethod], ['unable_to_verify', 'unverified', 'ai_interpretation', 'model_visual_transcription']);
});

test('legacy assessments stay identifiable: never supported, never source-confirmed, Admin review required', () => {
  const fresh = run([fct('F-ask', 2, money('funding requested', 48, { kind: 'proposal' }))]);
  const legacy = structuredClone(fresh) as Json;
  delete legacy.run.provenance;
  for (const f of legacy.facts) for (const k of ['validation', 'statuses', 'entity', 'normalized', 'periodInfo', 'metricCategory', 'extractionMethod']) delete f[k];
  for (const f of legacy.facts) for (const e of f.evidence) for (const k of ['documentVersion', 'evidenceType', 'visualRegion', 'checks']) delete e[k];
  const [rec] = factEvidenceRecords(legacy, 'old-run');
  assert.equal(rec.legacy, true);
  assert.deepEqual(rec.statuses, { completeness: 'provided', evidenceValidation: 'unable_to_verify', verification: 'unverified', review: 'requires_admin_review', origin: 'uploaded_document' });
  assert.equal(rec.validation.validatorVersion, LEGACY_VALIDATOR_VERSION);
  // Stage 2 bumped the validator version; assert against the constant so the rule (legacy = validated before the current version) is tested, not the literal.
  assert.ok(rec.validation.failureReasons[0].startsWith(`legacy assessment: validated before ${EVIDENCE_VALIDATOR_VERSION}`));
  assert.equal(rec.evidence[0].documentVersion, null);
  assert.equal(rec.originalValue, line(2), 'original values and references are preserved');
  assert.deepEqual(factEvidenceRecords(null), []);
});

test('prompt, model and validator versions are recorded on every run; trusted entity comes from the venture record', async () => {
  const out = blankOutput(V, 'CONST');
  out.facts = [fct('F-ask', 2, money('capital sought', 48, { kind: 'proposal' }))];
  out.unmappedFactIds = ['F-ask'];
  const before = Date.now();
  const r = await runFounderIntelligence({ gateway: fakeGateway(out), ventureId: V, ventureRecord: { id: V, sector: 'Construction', company_name: 'Lotus Studios Pvt Ltd' }, mode: 'pilot', sources: [src] });
  assert.ok(r.ok);
  if (!r.ok) return;
  const p = r.fi.run.provenance;
  assert.deepEqual([p.provider, p.model, p.promptVersion, p.promptSha256, p.validatorVersion], ['fake', 'fake-model', FI_PROMPT_VERSION, FI_PROMPT_SHA256, EVIDENCE_VALIDATOR_VERSION]);
  assert.ok(p.extractedAt && Date.parse(p.extractedAt) >= before - 1000);
  assert.deepEqual([r.fi.facts[0].entity.id, r.fi.facts[0].entity.resolution], [V, 'trusted']);
  assert.equal(factEvidenceRecords(r.fi)[0].provenance.promptSha256, FI_PROMPT_SHA256);
});

test('only supported facts populate fields; partially supported facts are preserved as internal drafts with the reason', async () => {
  const q21 = questionsOf('CONST').find((q) => /investment amount you are currently looking to raise/i.test(q.questionText))!.questionNumber!;
  const go = async (extra: Json) => {
    const out = blankOutput(V, 'CONST');
    out.facts = [fct('F-ask', 2, money('capital sought', 48, { kind: 'proposal', ...extra }))];
    setPoint(out, q21, 1, 'provided', ['F-ask']);
    const r = await runFounderIntelligence({ gateway: fakeGateway(out), ventureId: V, ventureRecord: { id: V, sector: 'Construction', company_name: SUBJECT }, mode: 'production', sources: [src], asOfDate: '2026-12-28' });
    assert.ok(r.ok && r.claims?.ok, r.ok ? JSON.stringify(r.claims?.rejected) : r.errors.join('; '));
    return r.ok && r.claims?.ok ? r.claims.value : null;
  };
  const supported = (await go({}))!;
  assert.equal(supported.claims.length, 1, 'supported fact proposes the capital requirement field');
  assert.equal(supported.claims[0].canonicalPath, 'capital_target');
  const held = (await go({ period: 'FY2025-26' }))!;
  assert.equal(held.claims.length, 0, 'unverifiable period: no field is populated');
  assert.equal(held.internalDrafts.length, 1);
  assert.match(held.internalDrafts[0].retainReason, /^evidence unable to verify: \[F period\] FY2025-26 is not stated in the cited evidence/);
  assert.equal(held.internalDrafts[0].confidentialityLevel, 'INTERNAL_ADMIN');
});

test('every rejection names the fact and the failed check so it can be acted on', () => {
  const v = run([
    fct('F-1', 2, money('revenue', 48)), fct('F-2', 2, money('funding requested', 50, { kind: 'proposal' })), fct('F-3', 3, money('revenue', 8.5, { period: 'FY2021-22' })),
    fct('F-4', 5, money('revenue', 30, { period: 'FY2023-24' })), fct('F-5', 2, money('funding requested', 48, { kind: 'proposal' }), 'missing-src'),
  ]);
  const factLevel = v.rejected.filter((r) => /^F-\d: /.test(r.reason) && !/no resolvable evidence/.test(r.reason));
  assert.equal(factLevel.length, 4);
  assert.ok(factLevel.every((r) => /\[(D value|E entity|F period|G classification)\]/.test(r.reason)));
  assert.ok(v.rejected.some((r) => /\[A document\]/.test(r.reason)));
});
