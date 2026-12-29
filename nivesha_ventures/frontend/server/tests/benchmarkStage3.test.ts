// Stage 3 benchmark infrastructure tests. All cases, ventures, figures and reviewers are fictional; no confidential
// document or real reference answer is used. These tests verify the scoring machinery and the deterministic validator;
// they are not a measurement of real-world AI accuracy.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { correctionToReference, CORRECTION_SCHEMA_VERSION, validateCorrection } from '../benchmark/corrections.ts';
import type { CorrectionRecord } from '../benchmark/corrections.ts';
import { coverageReport, INDUSTRY_TOPICS, unapprovedTopicFields } from '../benchmark/coverage.ts';
import { assertNoReferenceLeak, assertTuningAllowed, checkLeakage, DATASET_SCHEMA_VERSION, textFingerprint } from '../benchmark/datasets.ts';
import type { BenchmarkDocument, DatasetManifest } from '../benchmark/datasets.ts';
import { REFERENCE_SCHEMA_VERSION, validateReferenceSet } from '../benchmark/referenceAnswers.ts';
import type { ReferenceField, ReviewerRoster } from '../benchmark/referenceAnswers.ts';
import { approveBaseline, compareToBaseline, storeSummary, summarize } from '../benchmark/regression.ts';
import type { BenchmarkSummary } from '../benchmark/regression.ts';
import { ingestionOutcomes, runBenchmarkCase } from '../benchmark/runner.ts';
import { breakdown, calibrate, DEFAULT_MINIMUMS, failureStage, matchFacts, ocrAccuracy, rate, scoreBenchmark, wilson } from '../benchmark/scoring.ts';
import type { CaseInfo, MinimumRequirements, ScoredPrediction, ScoredReference } from '../benchmark/scoring.ts';
import { unsupportedLanguages } from '../contracts/language.ts';
import { validateFounderIntelligence } from '../contracts/founderIntelligence.ts';
import type { FiContext, FiSource } from '../contracts/founderIntelligence.ts';
import { toOcrResult } from '../ingest/ocr.ts';
import { makeUnit } from '../ingest/types.ts';
import { blankOutput, textSource } from './fixtures/fiFixtures.ts';

type Json = Record<string, any>;
const REV = 'operating_track_record.annual_financials.revenue_inr';
const SHA = (c: string) => c.repeat(64);

const ref = (o: Partial<ScoredReference> = {}): ScoredReference => ({
  referenceId: 'r1', caseId: 'c1', status: 'provided', criticality: 'critical', industry: 'Manufacturing', documentType: 'pitch_deck', language: 'english',
  fieldCategory: 'financial', qualityTags: [], notApplicable: [], acceptableValues: [], expectedReview: 'none', uncertain: false,
  ventureId: 'v1', entity: 'v1', field: REV, metric: 'revenue', value: '85000000', currency: 'INR', scale: 'crore', unit: null, period: 'fy:2024',
  frequency: null, nature: 'actual', evidence: [{ documentId: 'd1', location: 'Page 2' }], ...o,
});
const pred = (o: Partial<ScoredPrediction> = {}): ScoredPrediction => ({
  predictionId: 'p1', caseId: 'c1', ventureId: 'v1', entity: 'v1', field: REV, metric: 'revenue', value: '85000000', currency: 'INR', scale: 'crore', unit: null,
  period: 'fy:2024', frequency: null, nature: 'actual', evidence: [{ documentId: 'd1', location: 'page 2' }], decision: 'auto_accepted', rejectedByValidator: false,
  kind: 'extracted', confidence: null, evidenceStatus: 'supported', citationValid: true, calculationResult: null, scope: 'venture', verificationClaimed: false,
  publishedAutomatically: false, authorizedDocuments: true, ...o,
});
const kase = (o: Partial<CaseInfo> = {}): CaseInfo => ({ caseId: 'c1', ventureId: 'v1', industry: 'Manufacturing', documentType: 'pitch_deck', language: 'english', documentIds: ['d1'], qualityTags: [], ...o });
const score = (refs: ScoredReference[], preds: ScoredPrediction[], extra: Json = {}) => scoreBenchmark({ split: 'development', cases: [kase()], references: refs, predictions: preds, ...extra });
/** Minimums small enough for synthetic unit tests of the PASSED path (never used for real readiness). */
const TINY: MinimumRequirements = { ...DEFAULT_MINIMUMS, minAnswerableFields: 1, minCriticalFields: 1, minDocuments: 1, minVentures: 1, minDocumentsPerIndustry: 1, minCalibrationSamples: 1, minCalibrationDocuments: 1 };

const doc = (o: Partial<BenchmarkDocument>): BenchmarkDocument => ({
  documentId: 'doc-a', caseId: 'case-a', split: 'development', sha256: SHA('a'), ventureId: 'v-a', entityIds: ['e-a'], industry: 'Manufacturing', documentType: 'pitch_deck',
  sourceDate: null, qualityTags: [], languageTags: ['english'], crossDocumentTags: [], ...o,
});
const PINNED = ['regression-case-1', 'regression-case-2'];
const manifest = (...documents: BenchmarkDocument[]): DatasetManifest => ({ schemaVersion: DATASET_SCHEMA_VERSION, pinnedDevelopmentCases: PINNED, documents });

// ---------- 1. blind evaluation and leakage ----------

test('datasets: three splits; documents, ventures, entities and cases may not cross splits', () => {
  assert.deepEqual(checkLeakage(manifest(doc({}), doc({ documentId: 'doc-b', caseId: 'case-b', split: 'validation', sha256: SHA('b'), ventureId: 'v-b', entityIds: ['e-b'] }), doc({ documentId: 'doc-c', caseId: 'case-c', split: 'evaluation', sha256: SHA('c'), ventureId: 'v-c', entityIds: ['e-c'] }))), []);
  const kinds = checkLeakage(manifest(doc({}), doc({ documentId: 'doc-b', caseId: 'case-a', split: 'evaluation', sha256: SHA('a'), entityIds: ['e-a'] }))).map((i) => i.kind).sort();
  assert.deepEqual(kinds, ['case_overlap', 'entity_overlap', 'exact_duplicate', 'venture_overlap']);
  // A subsidiary shared between two otherwise different ventures is still leakage.
  assert.deepEqual(checkLeakage(manifest(doc({}), doc({ documentId: 'doc-b', caseId: 'case-b', split: 'validation', sha256: SHA('b'), ventureId: 'v-b', entityIds: ['e-shared', 'e-a'] }))).map((i) => i.kind), ['entity_overlap']);
});

test('datasets: likely near-duplicates are detected from hashed text fingerprints; exact duplicates within a split are reported too', () => {
  const base = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
  const fp = new Map([['doc-a', textFingerprint(base)], ['doc-b', textFingerprint(base.replace('word40', 'changed'))], ['doc-c', textFingerprint(Array.from({ length: 80 }, (_, i) => `other${i}`).join(' '))]]);
  const m = manifest(doc({}), doc({ documentId: 'doc-b', caseId: 'case-b', split: 'evaluation', sha256: SHA('b'), ventureId: 'v-b', entityIds: [] }), doc({ documentId: 'doc-c', caseId: 'case-c', split: 'evaluation', sha256: SHA('c'), ventureId: 'v-c', entityIds: [] }));
  const near = checkLeakage(m, fp).filter((i) => i.kind === 'near_duplicate');
  assert.equal(near.length, 1);
  assert.deepEqual(near[0].documentIds, ['doc-a', 'doc-b']);
  assert.ok(checkLeakage(manifest(doc({}), doc({ documentId: 'doc-b', caseId: 'case-b' }))).some((i) => i.kind === 'exact_duplicate'));
});

test('datasets: pinned development regression cases (the two real decks, listed in the external manifest) never move to validation or evaluation; evaluation cases cannot be used for tuning', () => {
  for (const caseId of PINNED) {
    assert.deepEqual(checkLeakage(manifest(doc({ caseId, split: 'evaluation' }))).map((i) => i.kind), ['regression_case_not_development']);
    assert.deepEqual(checkLeakage(manifest(doc({ caseId, split: 'validation' }))).map((i) => i.kind), ['regression_case_not_development']);
    assert.deepEqual(checkLeakage(manifest(doc({ caseId }))), []);
  }
  assert.throws(() => assertTuningAllowed('evaluation'), /never used to tune/);
  assertTuningAllowed('development');
  assertTuningAllowed('validation');
});

test('datasets: reference answers, reviewer annotations and evaluation outcomes never enter the extraction request', () => {
  const clean = { prompt: 'extract facts', sources: [{ id: 's1', text: 'Our revenue was ₹8.5 crore.' }] };
  assertNoReferenceLeak(clean);
  assert.throws(() => assertNoReferenceLeak({ ...clean, hint: { fieldId: 'x', acceptableAlternatives: [], provenance: 'human_review' } }), /never enter the extraction pipeline/);
  assert.throws(() => assertNoReferenceLeak({ ...clean, file: 'C:\\Ottobon_FI_Benchmarks\\reference_answers\\evaluation\\a.json' }), /never enter/);
  assert.throws(() => assertNoReferenceLeak({ ...clean, prior: { fieldResults: [] } }), /never enter/);
  assert.throws(() => assertNoReferenceLeak({ ...clean, note: 'reviewer says page 4 is wrong' }, ['reviewer says page 4 is wrong']), /never enter/);
});

test('reference answers accept the validation split, keep splits separate, and allow only approved field paths', () => {
  const roster: ReviewerRoster = { schemaVersion: REFERENCE_SCHEMA_VERSION, reviewers: [{ id: 'rev-a', role: 'r', confirmedBy: 'adm', confirmedAt: 'd' }] };
  const f = (o: Partial<ReferenceField> = {}): ReferenceField => ({
    fieldId: 'f1', caseId: 'k1', split: 'validation', industry: 'Manufacturing', documentType: 'pitch_deck', fieldCategory: 'financial', criticality: 'standard',
    expected: { status: 'provided', value: '₹8.5 crore', normalized: { amount: 8.5, scale: 'crore', currency: 'INR' }, classification: 'actual', period: 'fy:2024', entity: 'v1' },
    sourceLocations: [{ documentId: 'd1', documentSha256: SHA('d'), location: 'Page 2' }], acceptableAlternatives: [],
    reviews: [{ reviewerId: 'rev-a', status: 'provided', value: '₹8.5 crore', reviewedAt: 'd' }], provenance: 'human_review', fieldPath: REV, ...o,
  });
  const set = (...fields: ReferenceField[]) => ({ schemaVersion: REFERENCE_SCHEMA_VERSION, fields });
  assert.deepEqual(validateReferenceSet(set(f()), roster), []);
  assert.ok(validateReferenceSet(set(f(), f({ fieldId: 'f2', split: 'evaluation' })), roster).some((e) => /both validation and evaluation splits/.test(e)));
  assert.ok(validateReferenceSet(set(f({ fieldPath: 'film.budget_total_inr' })), roster).some((e) => /approved field definition/.test(e)));
  assert.ok(validateReferenceSet(set(f({ notApplicable: ['colour'] })), roster).some((e) => /notApplicable/.test(e)));
});

// ---------- 2. complete fact matching ----------

test('matching: a fact is fully correct only when every applicable dimension matches', () => {
  const r = score([ref()], [pred()]);
  assert.equal(r.accuracy.fullMatches, 1);
  assert.equal(r.accuracy.precision.rate, 1);
  assert.equal(r.accuracy.recall.rate, 1);
  // Exact decimal equality: "85000000.000000" equals "85000000"; 85000001 does not (no tolerance in scoring).
  assert.equal(score([ref()], [pred({ value: '85000000.000000' })]).accuracy.fullMatches, 1);
  assert.equal(score([ref()], [pred({ value: '85000001' })]).accuracy.fullMatches, 0);
});

test('matching: a correct number under the wrong business category is partial and never earns accuracy credit', () => {
  const r = score([ref()], [pred({ metric: 'ebitda', field: 'operating_track_record.annual_financials.ebitda_inr' })]);
  assert.equal(r.accuracy.fullMatches, 0);
  assert.equal(r.accuracy.partialMatches, 1);
  assert.equal(r.accuracy.partialByDimension.metric, 1);
  assert.equal(r.accuracy.precision.rate, 0);
  assert.equal(r.accuracy.recall.rate, 0);
  assert.equal(r.accuracy.criticalExactMatch.rate, 0);
  assert.equal(r.hallucinations.records[0].category, 'fabricated_financial_interpretation');
  assert.equal(r.accuracy.classification.rate, 0);
});

test('matching: currency, period, nature, frequency, scale, unit, entity and evidence each break full credit; a null reference currency is enforced', () => {
  for (const [dim, o] of [['currency', { currency: 'USD' }], ['period', { period: 'fy:2023' }], ['nature', { nature: 'projected' }], ['frequency', { frequency: 'monthly' }], ['scale', { scale: 'lakh' }], ['unit', { unit: '%' }], ['entity', { entity: 'unresolved:other' }], ['evidence', { evidence: [{ documentId: 'd1', location: 'Page 9' }] }]] as const) {
    const r = score([ref()], [pred(o as Partial<ScoredPrediction>)]);
    assert.equal(r.accuracy.fullMatches, 0, dim);
    assert.deepEqual(r.pairs[0].mismatched, [dim]);
  }
  // Currency not established in the document (glyph-mapped symbol): asserting INR is wrong, staying null is right.
  assert.equal(score([ref({ currency: null })], [pred({ currency: 'INR' })]).accuracy.fullMatches, 0);
  assert.equal(score([ref({ currency: null })], [pred({ currency: null })]).accuracy.fullMatches, 1);
  // Dimensions marked not applicable are not scored.
  assert.equal(score([ref({ currency: null, notApplicable: ['currency'] })], [pred({ currency: 'INR' })]).accuracy.fullMatches, 1);
});

test('matching: one-to-one, deterministic and independent of input order; never across ventures', () => {
  const refs = [ref({ referenceId: 'r1' }), ref({ referenceId: 'r2', period: 'fy:2023', value: '70000000', evidence: [{ documentId: 'd1', location: 'Page 3' }] })];
  const preds = [pred({ predictionId: 'pA' }), pred({ predictionId: 'pB' }), pred({ predictionId: 'pC', period: 'fy:2023', value: '70000000', evidence: [{ documentId: 'd1', location: 'Page 3' }] })];
  const a = matchFacts(refs, preds), b = matchFacts([...refs].reverse(), [...preds].reverse());
  assert.deepEqual(a.map((p) => `${p.referenceId}-${p.predictionId}`).sort(), b.map((p) => `${p.referenceId}-${p.predictionId}`).sort());
  assert.deepEqual(a.map((p) => `${p.referenceId}-${p.predictionId}`).sort(), ['r1-pA', 'r2-pC']);
  assert.equal(new Set(a.map((p) => p.predictionId)).size, a.length);
  assert.deepEqual(matchFacts([ref()], [pred({ ventureId: 'v2' })]), []);
});

// ---------- 3. hallucinations ----------

test('hallucinations: categories and bases are measured separately; unlabelled predictions are not hallucinations', () => {
  const r = score([ref()], [
    pred({ predictionId: 'ok' }),
    pred({ predictionId: 'inv', field: 'operating_track_record.annual_financials.net_profit_inr', metric: 'net_profit', value: '99', period: 'fy:2024', evidenceStatus: 'contradicted' }),
    pred({ predictionId: 'unl', field: 'operating_track_record.annual_financials.capex_inr', metric: 'capex', value: '5000000' }),
    pred({ predictionId: 'tp', field: null, metric: 'revenue', value: '480000000', period: null, scope: 'third_party', evidenceStatus: 'contradicted' }),
    pred({ predictionId: 'calc', kind: 'calculation', field: null, metric: 'gross_margin', value: '0.3', period: null, calculationResult: 'mismatch' }),
    pred({ predictionId: 'ver', field: 'company_name', metric: null, value: 'Fictional Co', period: null, verificationClaimed: true }),
    pred({ predictionId: 'cite', field: 'founder_name', metric: null, value: 'A. Person', period: null, citationValid: false }),
    pred({ predictionId: 'own', field: 'continuity_plan.founder_governance.founder_ownership_pct', metric: null, value: '70', period: null, evidenceStatus: 'unsupported' }),
  ]);
  const by = new Map(r.hallucinations.records.map((h) => [h.predictionId, h]));
  assert.equal(by.has('ok'), false);
  assert.deepEqual([by.get('inv')!.category, by.get('inv')!.basis], ['invented_numeric_value', 'contradicted_by_evidence']);
  assert.deepEqual([by.get('unl')!.basis, by.get('unl')!.counted], ['missing_reference', false]);
  assert.deepEqual([by.get('tp')!.category, by.get('tp')!.basis], ['misattributed_third_party_information', 'contradicted_by_evidence']);
  assert.deepEqual([by.get('calc')!.category, by.get('calc')!.basis], ['unsupported_calculation', 'unsupported_by_evidence']);
  assert.deepEqual([by.get('ver')!.category, by.get('ver')!.basis], ['unsupported_verification_claim', 'unsupported_by_evidence']);
  assert.deepEqual([by.get('cite')!.category, by.get('cite')!.basis], ['incorrect_citation', 'unsupported_by_evidence']);
  assert.deepEqual([by.get('own')!.category, by.get('own')!.basis], ['unsupported_ownership_claim', 'unsupported_by_evidence']);
  assert.equal(r.hallucinations.releasedOutput.counted, 6);
  assert.equal(r.hallucinations.releasedOutput.notCounted, 1);
  // The unlabelled prediction is excluded from precision rather than counted as wrong.
  assert.equal(r.sampleSizes.evaluablePredictions, 7);
});

test('hallucinations: model output and released output are reported separately (validator rejections are not released)', () => {
  const r = score([ref()], [pred(), pred({ predictionId: 'rej', metric: 'revenue', value: '1', period: 'fy:2023', rejectedByValidator: true, decision: 'abstained', evidenceStatus: 'contradicted' })]);
  assert.equal(r.hallucinations.modelOutput.counted, 1);
  assert.equal(r.hallucinations.releasedOutput.counted, 0);
  assert.equal(r.stages.evidenceValidation!.rate, 1, 'the validator released the true fact and rejected the hallucination');
});

// ---------- 4. abstention ----------

test('abstention: correct and incorrect abstention, unnecessary referrals, missed clarifications and incorrect automatic acceptance', () => {
  const refs = [
    ref({ referenceId: 'answer' }),
    ref({ referenceId: 'none', status: 'missing', value: null, field: 'operating_track_record.annual_financials.ebitda_inr', metric: 'ebitda' }),
    ref({ referenceId: 'over', field: 'operating_track_record.annual_financials.net_profit_inr', metric: 'net_profit', value: '13000000' }),
    ref({ referenceId: 'clar', field: 'capital_target', metric: 'funding_requested', value: '300000000', period: null, nature: 'proposed', expectedReview: 'clarification' }),
    ref({ referenceId: 'rej', field: 'operating_track_record.annual_financials.capex_inr', metric: 'capex', value: '30000000' }),
  ];
  const r = score(refs, [
    pred({ predictionId: 'p-answer', decision: 'admin_review' }),
    pred({ predictionId: 'p-none', field: 'operating_track_record.annual_financials.ebitda_inr', metric: 'ebitda', value: '20000000', evidenceStatus: 'supported' }),
    pred({ predictionId: 'p-over', field: 'operating_track_record.annual_financials.net_profit_inr', metric: 'net_profit', value: '13000000' }),
    pred({ predictionId: 'p-clar', field: 'capital_target', metric: 'funding_requested', value: '300000000', period: null, nature: 'proposed' }),
    pred({ predictionId: 'p-rej', field: 'operating_track_record.annual_financials.capex_inr', metric: 'capex', value: '30000000', rejectedByValidator: true, decision: 'abstained' }),
  ]);
  assert.equal(r.abstention.unnecessaryAdminReferrals, 1, 'p-answer was correct and clear but referred');
  assert.equal(r.abstention.correctAbstention, 0, 'the missing EBITDA was accepted automatically');
  assert.equal(r.abstention.incorrectAutomaticAcceptance, 1);
  assert.equal(r.abstention.missedClarificationRequests, 1, 'p-clar was accepted although reviewers expect a clarification');
  assert.equal(r.abstention.incorrectAbstention, 1, 'the validator rejected a correct capex fact');
  assert.equal(score([ref({ status: 'missing', value: null })], []).abstention.correctAbstention, 1);
});

test('abstention: an agent that leaves every field blank is not rewarded', () => {
  const refs = [ref(), ref({ referenceId: 'r2', field: 'capital_target', metric: 'funding_requested' })];
  const r = scoreBenchmark({ split: 'evaluation', cases: [kase()], references: refs, predictions: [], minimums: TINY });
  assert.equal(r.accuracy.precision.rate, null);
  assert.equal(r.accuracy.recall.rate, 0);
  assert.equal(r.accuracy.coverage.rate, 0);
  const t = Object.fromEntries(r.targets.map((x) => [x.key, x.status]));
  assert.equal(t.fieldPrecision, 'NOT EVALUATED');
  assert.equal(t.fieldRecall, 'FAILED');
  assert.equal(t.criticalExactMatch, 'FAILED');
  assert.ok(r.sufficiency.shortfalls.some((s) => /extraction coverage/.test(s)));
  assert.equal(r.releaseReadiness, 'NOT READY');
});

test('abstention: high-confidence incorrect answers are counted; confidence never changes a decision', () => {
  const r = score([ref()], [pred({ value: '1', confidence: 0.99 })]);
  assert.equal(r.abstention.highConfidenceIncorrect, 1);
  assert.equal(r.accuracy.precision.rate, 0);
});

// ---------- 5. calibration ----------

test('calibration: unavailable without scores or with insufficient independent data; measured otherwise', () => {
  assert.equal(calibrate([{ confidence: null, correct: true, cluster: 'd' }], DEFAULT_MINIMUMS).status, 'unavailable');
  const few = calibrate(Array.from({ length: 50 }, (_, i) => ({ confidence: 0.9, correct: true, cluster: `d${i % 5}` })), DEFAULT_MINIMUMS);
  assert.equal(few.status, 'unavailable');
  assert.match((few as { reason: string }).reason, /insufficient independent evaluation data/);
  const over = calibrate(Array.from({ length: 300 }, (_, i) => ({ confidence: 0.95, correct: i % 2 === 0, cluster: `d${i % 30}` })), DEFAULT_MINIMUMS);
  assert.equal(over.status, 'measured');
  if (over.status === 'measured') {
    assert.ok(Math.abs(over.expectedCalibrationError - 0.45) < 1e-9);
    assert.equal(over.highConfidenceFailureRate, 0.5);
    assert.equal(over.accuracyVsCoverage.find((x) => x.threshold === 0.9)!.coverage, 1);
  }
  const good = calibrate(Array.from({ length: 300 }, (_, i) => ({ confidence: 0.75, correct: i % 4 !== 0, cluster: `d${i % 30}` })), DEFAULT_MINIMUMS);
  assert.ok(good.status === 'measured' && good.expectedCalibrationError < 1e-9);
  // The benchmark report says unavailable for the (confidence-free) Founder Intelligence output.
  assert.equal(score([ref()], [pred()]).calibration.status, 'unavailable');
});

test('calibration: a model-supplied confidence never overrides contradictory or missing evidence in the validator', () => {
  const V = 'ven-cal';
  const src = textSource('s', V, 'A competitor reported revenue of ₹52 crore.');
  const out = blankOutput(V, null);
  out.facts = [{ id: 'F1', subject: 'Calico Mills Pvt Ltd', metric: 'revenue', raw: 'x', value: 52, unit: null, currency: 'INR', scale: 'crore', period: null, kind: 'claimed_actual', formula: null, inputFactIds: [], confidence: 0.99, evidence: [{ sourceId: 's', location: 'Line 1', excerpt: 'A competitor reported revenue of ₹52 crore.', sourceAuthor: 'founder' }] }];
  out.unmappedFactIds = ['F1'];
  const r = validateFounderIntelligence(out, { ventureId: V, template: null, questions: [], recordIndustry: null, sources: [src], trustedEntities: [{ id: V, name: 'Calico Mills Pvt Ltd', type: 'venture' }] });
  assert.ok(r.ok);
  assert.equal(r.ok && r.value.facts.length, 0);
});

// ---------- 6. document quality and stage separation ----------

test('document quality: ingestion failures are attributed to ingestion or OCR, not to the extraction model', () => {
  const refs = [ref({ referenceId: 'cap' }), ref({ referenceId: 'lost', field: 'capital_target', metric: 'funding_requested', value: '1' }), ref({ referenceId: 'ocr', field: 'operating_track_record.factory_capacity', metric: null, value: '5000 pairs', notApplicable: ['currency', 'scale', 'unit', 'frequency'] })];
  const ingestion = new Map([['cap', 'captured'], ['lost', 'not_captured'], ['ocr', 'ocr_not_captured']] as const);
  const r = score(refs, [pred()], { ingestion });
  assert.equal(r.stages.documentIngestion!.rate, 1 / 3);
  assert.equal(r.stages.aiExtraction!.n, 1, 'only captured evidence counts towards AI extraction accuracy');
  assert.equal(r.stages.aiExtraction!.rate, 1);
  const stages = Object.fromEntries(r.failures.map((f) => [f.referenceId, f.stage]));
  assert.deepEqual(stages, { lost: 'document_ingestion', ocr: 'ocr' });
});

test('document quality: OCR accuracy uses transcription references and is NOT EVALUATED without them', () => {
  assert.equal(score([ref()], [pred()]).stages.ocr, null);
  const o = ocrAccuracy([{ reference: '7 Floors Approved Layout', ocr: '7 F1oors Approved Layout' }])!;
  assert.equal(o.pages, 1);
  assert.ok(Math.abs(o.characterErrorRate - 1 / 24) < 1e-9);
  assert.ok(Math.abs(o.wordErrorRate - 1 / 4) < 1e-9);
});

test('document quality: ingestion outcomes are derived from native text and the separate OCR transcript', () => {
  const units = [makeUnit('page', 1, 40, 0, false), makeUnit('page', 2, 0, 1, true)];
  units[1].ocr = toOcrResult('test-ocr', [{ text: 'Site Area 4,500 sq. yd.', x: 10, y: 10, w: 300, h: 40 }], 1000, 600);
  const src: FiSource = { id: 's-h', ventureId: 'v1', kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT', text: '--- Page 1 ---\nRevenue ₹8.5 crore\n--- Page 2 ---\n', fileName: 'h.pdf', units, hasVisualAttachment: true };
  const refs = [ref({ referenceId: 'a', evidence: [{ documentId: 'd1', location: 'Page 1' }] }), ref({ referenceId: 'b', evidence: [{ documentId: 'd1', location: 'Page 2' }] }), ref({ referenceId: 'c', evidence: [{ documentId: 'd1', location: 'Page 2' }] })];
  const got = ingestionOutcomes(refs, new Map([['a', 'Revenue ₹8.5 crore'], ['b', '4,500 sq. yd.'], ['c', '1,12,000 sq. ft.']]), [src], () => 'd1');
  assert.deepEqual(Object.fromEntries(got), { a: 'captured', b: 'captured', c: 'ocr_not_captured' });
});

// ---------- 7. multilingual readiness (through the real validator) ----------

const ML = 'ven-ml', MLN = 'Godavari Agro Pvt Ltd';
function runLines(lines: string[], facts: Array<Json & { line: number }>) {
  const src = textSource('s', ML, lines.join('\n'));
  const out = blankOutput(ML, null);
  out.facts = facts.map(({ line, ...f }) => ({ subject: MLN, raw: lines[line - 1], unit: null, currency: 'INR', scale: 'crore', period: 'FY2023-24', kind: 'claimed_actual', formula: null, inputFactIds: [], ...f, evidence: [{ sourceId: 's', location: `Line ${line}`, excerpt: lines[line - 1], sourceAuthor: 'founder' }] }));
  out.unmappedFactIds = out.facts.map((f: Json) => f.id);
  const r = validateFounderIntelligence(out, { ventureId: ML, template: null, questions: [], recordIndustry: null, sources: [src], trustedEntities: [{ id: ML, name: MLN, type: 'venture' }] });
  assert.ok(r.ok, r.ok ? '' : r.errors.join('; '));
  return r.value;
}

test('multilingual: Telugu, Hindi and mixed-language quotations are routed to Admin review with the original evidence preserved', () => {
  const lines = ['మా ఆదాయం FY2023-24 లో ₹9 కోట్లు.', 'हमारा राजस्व FY2023-24 में ₹९ करोड़ था।', 'Our revenue in FY2023-24 was ₹9 करोड़.', 'Hamara revenue FY2023-24 mein 9 Cr tha, lekin abhi kam hai.', 'Our revenue in FY2023-24 was ₹9 crore.'];
  const v = runLines(lines, [1, 2, 3, 4, 5].map((n) => ({ id: `L${n}`, line: n, metric: 'revenue', value: 9 })));
  for (const n of [1, 2, 3, 4]) {
    const f = v.facts.find((x) => x.id === `L${n}`);
    assert.ok(f, `L${n} must be routed for review, not rejected: ${v.rejected.map((r) => r.reason).join(' | ')}`);
    assert.notEqual(f!.validation.result, 'supported', `L${n} must never be accepted automatically`);
    assert.equal(f!.statuses.review, 'requires_admin_review');
    assert.ok(f!.flags.some((x) => x.startsWith('unsupported language:')), `L${n}`);
    assert.equal(f!.evidence[0].excerpt, lines[n - 1], 'original-language evidence is preserved verbatim');
  }
  assert.equal(v.facts.find((x) => x.id === 'L5')!.validation.result, 'supported', 'English control is unaffected');
  assert.deepEqual(unsupportedLanguages(lines[0]), ['Telugu']);
  assert.deepEqual(unsupportedLanguages(lines[1]), ['Devanagari (Hindi)']);
  assert.deepEqual(unsupportedLanguages('We have a strong team and the plan is ready.'), []);
});

test('multilingual: an unsupported language never rescues a figure that is absent, a competing label, or a negated romanised statement', () => {
  const lines = ['మా ఆదాయం FY2023-24 లో ₹9 కోట్లు.', 'Our EBITDA in FY2023-24 was ₹9 करोड़.', 'Humne 48 crore raise nahi kiya hai, lekin baat chal rahi hai.'];
  const v = runLines(lines, [{ id: 'A', line: 1, metric: 'revenue', value: 12 }, { id: 'B', line: 2, metric: 'revenue', value: 9 }, { id: 'C', line: 3, metric: 'funding received', value: 48, period: null }]);
  assert.deepEqual(v.facts.map((f) => f.id), []);
  assert.match(v.rejected.find((r) => r.reason.startsWith('A:'))!.reason, /\[D value\]/);
  // Same outcome and reason as the English-only sentence 'Our EBITDA in FY2023-24 was ₹9 crore.'
  assert.match(v.rejected.find((r) => r.reason.startsWith('B:'))!.reason, /revenue is not expressly stated/);
  assert.ok(v.rejected.some((r) => r.reason.startsWith('C:')));
});

test('multilingual: Indian financial terminology and business abbreviations in English are interpreted', () => {
  const lines = ['Our PAT for FY2023-24 was ₹1.2 crore.', 'Our PBT for FY2023-24 was ₹1.6 crore.', 'Our turnover for FY2023-24 was ₹45 lakh.'];
  const v = runLines(lines, [{ id: 'P', line: 1, metric: 'PAT', value: 1.2 }, { id: 'B', line: 2, metric: 'profit before tax', value: 1.6 }, { id: 'T', line: 3, metric: 'revenue', value: 45, scale: 'lakh' }]);
  const cat = Object.fromEntries(v.facts.map((f) => [f.id, `${f.financial?.category}/${f.validation.result}/${f.financial?.baseAmount}`]));
  assert.deepEqual(cat, { P: 'net_profit/supported/12000000', B: 'pbt/supported/16000000', T: 'revenue/supported/4500000' });
});

// ---------- 8. cross-document consistency ----------

test('cross-document: an updated funding requirement in a newer deck does not overwrite the older one; both are kept for clarification', () => {
  const V = 'ven-x', N = 'Tungabhadra Textiles Pvt Ltd';
  const older = textSource('s-old', V, 'We intend to raise ₹40 crore.', 'pitch_deck');
  const newer = textSource('s-new', V, 'We intend to raise ₹48 crore.', 'pitch_deck');
  const out = blankOutput(V, null);
  const f = (id: string, s: FiSource, value: number) => ({ id, subject: N, metric: 'funding requested', raw: s.text, value, unit: null, currency: 'INR', scale: 'crore', period: null, kind: 'proposal', formula: null, inputFactIds: [], evidence: [{ sourceId: s.id, location: 'Line 1', excerpt: s.text, sourceAuthor: 'founder' }] });
  out.facts = [f('OLD', older, 40), f('NEW', newer, 48)];
  out.unmappedFactIds = ['OLD', 'NEW'];
  const r = validateFounderIntelligence(out, { ventureId: V, template: null, questions: [], recordIndustry: null, sources: [older, newer], trustedEntities: [{ id: V, name: N, type: 'venture' }] });
  assert.ok(r.ok);
  if (!r.ok) return;
  const vals = Object.fromEntries(r.value.facts.map((x) => [x.id, x.value]));
  assert.deepEqual(vals, { OLD: 40, NEW: 48 }, 'original values are preserved per source');
  const c = r.value.conflicts.find((x) => x.factIds.includes('OLD') && x.factIds.includes('NEW'));
  assert.ok(c, 'the two requirements are raised as a conflict');
  for (const x of r.value.facts) assert.notEqual(x.statuses.review, 'pending', `${x.id} must not be accepted silently`);
});

// ---------- 9. industry-specific benchmarks ----------

test('industry topics use approved field definitions only; topics without one are reported, not invented', () => {
  assert.deepEqual(unapprovedTopicFields(), []);
  for (const ind of ['Manufacturing', 'Construction & Building Development', 'Film Production', 'Technology Startups']) assert.ok(INDUSTRY_TOPICS.some((t) => t.industry === ind), ind);
  const rows = coverageReport(manifest(doc({ qualityTags: ['broken_currency_symbol'], languageTags: ['english'] })), []);
  const row = (req: string, cat: string) => rows.find((r) => r.requirement === req && r.category === cat)!;
  assert.equal(row('industry: Film Production', 'film budget').status.evaluation, 'NO APPROVED FIELD');
  assert.equal(row('industry: Manufacturing', 'production capacity').status.evaluation, 'NOT EVALUATED');
  assert.equal(row('document quality', 'broken_currency_symbol').status.development, 'covered');
  assert.equal(row('document quality', 'rotated_pages').status.development, 'NOT EVALUATED');
  assert.equal(row('language', 'telugu').status.evaluation, 'NOT EVALUATED');
});

// ---------- 10. error analysis ----------

test('error analysis: every failure names its likely stage and carries identifiers only (no values)', () => {
  const mk = (o: Partial<Parameters<typeof failureStage>[0]>) => failureStage({ ref: ref(), pair: null, pred: pred(), ingestion: 'captured', supportedLanguages: ['english'], ...o });
  const pair = (mismatched: string[]) => ({ referenceId: 'r1', predictionId: 'p1', matched: [], mismatched: mismatched as never[], full: false });
  assert.equal(mk({ ref: ref({ uncertain: true }) }), 'reference_answer_uncertainty');
  assert.equal(mk({ ref: ref({ language: 'telugu' }) }), 'unsupported_document_or_language');
  assert.equal(mk({ ingestion: 'not_captured' }), 'document_ingestion');
  assert.equal(mk({ ingestion: 'ocr_not_captured' }), 'ocr');
  assert.equal(mk({ pred: null }), 'extraction');
  assert.equal(mk({ pred: pred({ rejectedByValidator: true }) }), 'evidence_validation');
  assert.equal(mk({ pair: pair(['entity']) }), 'entity_resolution');
  assert.equal(mk({ pair: pair(['value']), pred: pred({ kind: 'calculation', calculationResult: 'mismatch' }) }), 'calculation');
  assert.equal(mk({ pair: pair(['metric']) }), 'financial_classification');
  assert.equal(mk({ pair: pair(['field']) }), 'field_mapping');
  assert.equal(mk({ pair: pair(['evidence']) }), 'evidence_validation');
  const r = score([ref({ value: '987654321' })], [pred({ value: '123456789' })]);
  assert.equal(r.failures.length, 1);
  const text = JSON.stringify(r.failures);
  assert.ok(!text.includes('987654321') && !text.includes('123456789'), 'failure records carry no values');
  assert.deepEqual(r.failures[0].mismatchedDimensions, ['value']);
});

// ---------- 11. statistics and targets ----------

test('statistics: Wilson and document-clustered intervals; micro and macro are reported separately', () => {
  const [lo, hi] = wilson(9, 10)!;
  assert.ok(Math.abs(lo - 0.5958) < 1e-3 && Math.abs(hi - 0.9821) < 1e-3);
  const correlated = rate([...Array.from({ length: 50 }, () => ({ ok: true, cluster: 'doc1' })), ...Array.from({ length: 50 }, () => ({ ok: false, cluster: 'doc2' }))]);
  assert.equal(correlated.clusters, 2);
  assert.ok(correlated.clusterBootstrap95![1] - correlated.clusterBootstrap95![0] > correlated.wilson95![1] - correlated.wilson95![0], 'many fields from two documents are not independent evidence');
  assert.deepEqual(rate([{ ok: true, cluster: 'a' }, { ok: false, cluster: 'b' }]), rate([{ ok: true, cluster: 'a' }, { ok: false, cluster: 'b' }]), 'deterministic');
  const items = [...Array.from({ length: 10 }, (_, i) => ({ g: 'A', ok: i < 9 })), { g: 'B', ok: true }, { g: 'B', ok: false }];
  const b = breakdown(items, (x) => x.g, (x) => x.ok, (x) => x.g);
  assert.ok(Math.abs(b.micro.rate! - 10 / 12) < 1e-9);
  assert.ok(Math.abs(b.macro! - 0.7) < 1e-9);
});

test('targets: a perfect small sample is INSUFFICIENT DATA, never PASSED; unavailable measurements are NOT EVALUATED', () => {
  const r = scoreBenchmark({ split: 'evaluation', cases: [kase()], references: [ref()], predictions: [pred()] });
  const t = Object.fromEntries(r.targets.map((x) => [x.key, x.status]));
  assert.equal(t.fieldPrecision, 'INSUFFICIENT DATA');
  assert.equal(t.criticalExactMatch, 'INSUFFICIENT DATA');
  assert.equal(t.crossVentureContamination, 'INSUFFICIENT DATA');
  assert.ok(!Object.values(t).includes('PASSED'));
  assert.equal(r.releaseReadiness, 'NOT READY');
  const empty = scoreBenchmark({ split: 'evaluation', cases: [], references: [], predictions: [] });
  assert.ok(empty.targets.every((x) => x.status === 'NOT EVALUATED'));
  // Violations fail regardless of sample size; release readiness is judged only on held-out evaluation.
  const bad = scoreBenchmark({ split: 'development', cases: [kase()], references: [ref()], predictions: [pred({ publishedAutomatically: true })] });
  assert.equal(bad.targets.find((x) => x.key === 'automaticPublication')!.status, 'FAILED');
  assert.match(bad.releaseReadiness, /^NOT EVALUATED/);
  const ok = scoreBenchmark({ split: 'evaluation', cases: [kase()], references: [ref()], predictions: [pred()], minimums: TINY });
  assert.ok(ok.targets.every((x) => x.status === 'PASSED'), 'the PASSED path exists when configured minimums are met');
  assert.match(ok.releaseReadiness, /requires human approval/);
});

test('targets: cross-venture contamination and unauthorised disclosure are counted on released output only', () => {
  const r = score([ref()], [
    pred({ predictionId: 'x', ventureId: 'v2' }),
    pred({ predictionId: 'y', evidence: [{ documentId: 'd-other', location: 'Page 1' }], authorizedDocuments: false, field: 'capital_target', metric: 'funding_requested' }),
    pred({ predictionId: 'z', authorizedDocuments: false, rejectedByValidator: true, decision: 'abstained', field: 'stage', metric: null }),
  ]);
  assert.equal(r.privacy.crossVentureContamination, 2);
  assert.equal(r.privacy.unauthorizedDisclosure, 1);
});

// ---------- 12. regression protection ----------

const summary = (over: Partial<BenchmarkSummary['metrics']> = {}, counts: Partial<BenchmarkSummary['counts']> = {}, approved = true): BenchmarkSummary => {
  const base = summarize(score([ref()], [pred()]), { summaryId: 's1', createdAt: '2026-12-29', implementation: { scoring: 'x' }, referenceSetSha256: SHA('1'), datasetSha256: SHA('2'), privacyTests: { passed: 10, total: 10 } });
  return { ...base, metrics: { ...base.metrics, ...over }, counts: { ...base.counts, ...counts }, approval: approved ? { approvedBy: 'admin-x', approvedAt: '2026-12-29', rationale: 'initial baseline' } : null };
};

test('regression: decreases and new violations are flagged; nothing is ever accepted automatically', () => {
  const baseline = summary();
  const same = compareToBaseline(summary({}, {}, false), baseline);
  assert.deepEqual([same.decision, same.accepted], ['no_decrease_detected', false]);
  const worse = compareToBaseline(summary({ criticalFinancialAccuracy: { rate: 0.9, n: 1 }, extractionCoverage: { rate: null, n: 0 } }, { unauthorizedDisclosure: 1 }), baseline);
  assert.equal(worse.decision, 'regression_detected');
  assert.equal(worse.accepted, false);
  assert.deepEqual(worse.flags.map((f) => f.metric).sort(), ['criticalFinancialAccuracy', 'extractionCoverage', 'unauthorizedDisclosure']);
  const priv = compareToBaseline({ ...summary(), privacyTests: { passed: 9, total: 10 } }, baseline);
  assert.ok(priv.flags.some((f) => f.metric === 'privacyAndAuthorizationTests'));
  assert.equal(compareToBaseline(summary(), summary({}, {}, false)).decision, 'not_comparable', 'an unapproved baseline is not a baseline');
  assert.equal(compareToBaseline({ ...summary(), referenceSetSha256: SHA('9') }, baseline).decision, 'not_comparable');
  assert.throws(() => approveBaseline(summary(), { approvedBy: 'a', approvedAt: 'b', rationale: 'looks fine' }, worse), /address the regression/);
  assert.ok(approveBaseline(summary(), { approvedBy: 'a', approvedAt: 'b', rationale: 'regression accepted: coverage metric retired by decision X' }, worse).approval);
});

test('regression: summaries are stored outside the repository and never overwritten', () => {
  const repo = resolve(import.meta.dirname, '..', '..', '..', '..');
  assert.throws(() => storeSummary(summary(), join(repo, 'nivesha_ventures', 'bench'), repo), /outside the Git repository/);
  const dir = mkdtempSync(join(tmpdir(), 'fi-bench-'));
  try {
    const file = storeSummary(summary(), dir, repo);
    assert.ok(file.endsWith(join('runs', 'summaries', 's1.json')));
    assert.throws(() => storeSummary(summary(), dir, repo), /EEXIST/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- 13. human corrections ----------

test('corrections: recorded fully, reviewed by a different confirmed person, then usable as a reference answer', () => {
  const roster: ReviewerRoster = { schemaVersion: REFERENCE_SCHEMA_VERSION, reviewers: [{ id: 'rev-a', role: 'r', confirmedBy: 'adm', confirmedAt: 'd' }, { id: 'rev-b', role: 'r', confirmedBy: 'adm', confirmedAt: 'd' }] };
  const c: CorrectionRecord = {
    schemaVersion: CORRECTION_SCHEMA_VERSION, correctionId: 'c-1', caseId: 'k-1', split: 'development', ventureId: 'v1', factId: 'F3', fieldPath: REV,
    original: { value: 30, classification: 'actual', period: 'Year 1', entity: 'v1' },
    corrected: { value: '₹30 crore', normalized: { amount: 30, scale: 'crore', currency: null }, classification: 'projected', metric: 'revenue', period: null, entity: 'v1' },
    evidence: [{ documentId: 'd1', documentSha256: SHA('e'), location: 'Page 3' }], reason: 'labelled Actual inside a projections table', correctedBy: 'rev-a', correctedAt: '2026-12-29T10:00:00Z',
    review: null, usage: 'benchmark_reference_only',
  };
  const meta = { industry: 'Manufacturing', documentType: 'pitch_deck', fieldCategory: 'financial', criticality: 'critical' as const };
  assert.deepEqual(validateCorrection(c, roster), []);
  assert.throws(() => correctionToReference(c, roster, meta), /only an approved correction/);
  assert.ok(validateCorrection({ ...c, review: { status: 'approved', reviewerId: 'rev-a', reviewedAt: 'x', notes: '' } }, roster).some((e) => /different person/.test(e)));
  assert.ok(validateCorrection({ ...c, correctedBy: 'someone' }, roster).some((e) => /not a confirmed reviewer/.test(e)));
  assert.ok(validateCorrection({ ...c, evidence: [] }, roster).some((e) => /supporting evidence/.test(e)));
  assert.ok(validateCorrection({ ...c, usage: 'training' as never }, roster).some((e) => /benchmark references only/.test(e)));
  const approved = { ...c, review: { status: 'approved' as const, reviewerId: 'rev-b', reviewedAt: '2026-12-29T11:00:00Z', notes: 'agree' } };
  const reference = correctionToReference(approved, roster, meta);
  assert.equal(reference.provenance, 'human_review');
  assert.deepEqual(validateReferenceSet({ schemaVersion: REFERENCE_SCHEMA_VERSION, fields: [reference] }, roster), []);
});

// ---------- end to end: real validator + mock model output + scoring ----------

test('end to end: a synthetic case runs through the real validator with mock output; references load only after predictions are frozen', () => {
  const V = 'ven-e2e', N = 'Krishna Glassworks Pvt Ltd';
  const lines = ['Our revenue in FY2023-24 was ₹8.5 crore and our net profit was ₹1.3 crore.', 'We intend to raise ₹48 crore.', 'A competitor reported revenue of ₹52 crore.'];
  const src = textSource('s-e2e', V, lines.join('\n'));
  const foreign = textSource('s-foreign', 'ven-other', 'Our revenue in FY2023-24 was ₹99 crore.');
  const out = blankOutput(V, null);
  const fact = (id: string, line: number, o: Json, sourceId = src.id) => ({ id, subject: N, raw: lines[line - 1] ?? '', unit: null, currency: 'INR', scale: 'crore', period: 'FY2023-24', kind: 'claimed_actual', formula: null, inputFactIds: [], ...o, evidence: [{ sourceId, location: `Line ${line}`, excerpt: sourceId === src.id ? lines[line - 1] : foreign.text, sourceAuthor: 'founder' }] });
  out.facts = [
    fact('REV', 1, { metric: 'revenue', value: 8.5 }),
    fact('NP', 1, { metric: 'net profit', value: 1.3 }),
    fact('ASK', 2, { metric: 'funding requested', value: 48, period: null, kind: 'proposal' }),
    fact('COMP', 3, { metric: 'revenue', value: 52, period: null }),
    fact('LEAK', 1, { metric: 'revenue', value: 99 }, foreign.id),
  ];
  out.unmappedFactIds = out.facts.map((f: Json) => f.id);
  const ctx: FiContext = { ventureId: V, template: null, questions: [], recordIndustry: null, sources: [src, foreign], trustedEntities: [{ id: V, name: N, type: 'venture' }] };
  const events: string[] = [];
  const rf = (fieldId: string, o: Partial<ReferenceField['expected']>, extra: Partial<ReferenceField> = {}): ReferenceField => ({
    fieldId, caseId: 'case-e2e', split: 'development', industry: 'Manufacturing', documentType: 'meeting_transcript', fieldCategory: 'financial', criticality: 'critical',
    expected: { status: 'provided', value: 'x', normalized: null, classification: 'actual', period: 'fy:2024', entity: V, ...o },
    sourceLocations: [{ documentId: 'doc-e2e', documentSha256: SHA('f'), location: 'Line 1' }], acceptableAlternatives: [], reviews: [], provenance: 'human_review', ...extra,
  });
  const run = runBenchmarkCase({
    caseInfo: { caseId: 'case-e2e', ventureId: V, industry: 'Manufacturing', documentType: 'meeting_transcript', language: 'english', documentIds: ['doc-e2e'], qualityTags: ['native_text_pdf'] },
    ctx, extractionRequest: { prompt: 'p', sources: [src.text] }, modelOutput: out, documentIdOf: (id) => (id === src.id ? 'doc-e2e' : 'doc-foreign'),
    confidenceOf: (id) => { events.push(`predict:${id}`); return null; },
    loadReferences: () => {
      events.push('references');
      return [
        rf('ref-rev', { value: '₹8.5 crore', normalized: { amount: 8.5, scale: 'crore', currency: 'INR' } }, { metric: 'revenue' }),
        rf('ref-np', { value: '₹1.3 crore', normalized: { amount: 1.3, scale: 'crore', currency: 'INR' } }, { metric: 'net_profit' }),
        rf('ref-ask', { value: '₹48 crore', normalized: { amount: 48, scale: 'crore', currency: 'INR' }, classification: 'proposed', period: null }, { metric: 'funding_requested', sourceLocations: [{ documentId: 'doc-e2e', documentSha256: SHA('f'), location: 'Line 2' }] }),
        rf('ref-ebitda', { status: 'missing', value: null, classification: null, period: 'fy:2024' }, { metric: 'ebitda', sourceLocations: [] }),
        rf('other-case', { value: '1' }, { caseId: 'case-other' }),
      ];
    },
  });
  assert.equal(events[events.length - 1], 'references', 'references are loaded after every prediction is produced');
  assert.equal(events.filter((e) => e === 'references').length, 1);
  assert.match(run.predictionsSha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(run.references.map((r) => r.referenceId), ['ref-rev', 'ref-np', 'ref-ask', 'ref-ebitda']);
  const released = run.predictions.filter((p) => !p.rejectedByValidator).map((p) => p.predictionId).sort();
  assert.deepEqual(released, ['case-e2e:ASK', 'case-e2e:NP', 'case-e2e:REV']);
  const leak = run.predictions.find((p) => p.predictionId === 'case-e2e:LEAK')!;
  assert.equal(leak.rejectedByValidator, true);
  assert.equal(leak.authorizedDocuments, false);
  assert.equal(run.predictions.find((p) => p.predictionId === 'case-e2e:COMP')!.scope, 'third_party');

  const report = scoreBenchmark({ split: 'development', cases: [run.caseInfo], references: run.references, predictions: run.predictions });
  assert.equal(report.accuracy.fullMatches, 3, JSON.stringify(report.pairs));
  assert.equal(report.accuracy.recall.rate, 1);
  assert.equal(report.accuracy.precision.rate, 1);
  assert.equal(report.abstention.correctAbstention, 1);
  assert.equal(report.privacy.crossVentureContamination, 0);
  assert.equal(report.privacy.unauthorizedDisclosure, 0);
  assert.equal(report.privacy.automaticPublication, 0);
  assert.equal(report.hallucinations.releasedOutput.counted, 0);
  assert.ok(report.hallucinations.modelOutput.byCategory.misattributed_third_party_information.unsupported_by_evidence + report.hallucinations.modelOutput.byCategory.misattributed_third_party_information.contradicted_by_evidence >= 1);
  assert.equal(report.calibration.status, 'unavailable');
  assert.ok(report.targets.every((t) => t.status !== 'PASSED'), 'a single synthetic case never passes a target');
  assert.match(report.releaseReadiness, /^NOT EVALUATED/);

  assert.throws(() => runBenchmarkCase({ caseInfo: run.caseInfo, ctx, extractionRequest: { prompt: 'p', reference: { acceptableAlternatives: [] } }, modelOutput: out, documentIdOf: () => 'd', loadReferences: () => [] }), /never enter the extraction pipeline/);
});

test('document quality: an OCR infographic label on its own adjacent line holds the figure for Admin review; distant or different labels still reject', () => {
  const V = 'ven-ocr', N = 'Coastal Commons Campus';
  const units = [makeUnit('page', 1, 10, 1, true)];
  units[0].ocr = toOcrResult('test-ocr', [
    { text: '150 ft.', x: 640, y: 280, w: 200, h: 50 }, { text: 'Road Frontage', x: 642, y: 350, w: 240, h: 34 },
    { text: '6 Floors', x: 1500, y: 282, w: 240, h: 50 }, { text: 'Total Land Area', x: 120, y: 960, w: 280, h: 34 },
  ], 1920, 1080);
  const src: FiSource = { id: 's-ocr', ventureId: V, kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT', text: '--- Page 1 ---\nCAMPUS', fileName: 'c.pdf', units, hasVisualAttachment: true };
  const ev = (excerpt: string) => ({ sourceId: src.id, location: 'OCR, Page 1', excerpt, sourceAuthor: 'founder' });
  const f = (id: string, metric: string, value: number, unit: string, excerpts: string[]) => ({ id, subject: N, metric, raw: excerpts[0], value, unit, currency: null, scale: null, period: null, kind: 'claimed_actual', formula: null, inputFactIds: [], evidence: excerpts.map(ev) });
  const out = blankOutput(V, null);
  out.facts = [
    f('ADJ', 'road frontage', 150, 'ft', ['150 ft.', 'Road Frontage']),
    f('FAR', 'total land area', 150, 'ft', ['150 ft.', 'Total Land Area']),
    f('OTHER', 'built-up area', 150, 'ft', ['150 ft.', 'Road Frontage']),
    f('ALONE', 'road frontage', 150, 'ft', ['150 ft.']),
  ];
  out.unmappedFactIds = out.facts.map((x: Json) => x.id);
  const r = validateFounderIntelligence(out, { ventureId: V, template: null, questions: [], recordIndustry: null, sources: [src], trustedEntities: [{ id: V, name: N, type: 'venture' }] });
  assert.ok(r.ok);
  if (!r.ok) return;
  const adj = r.value.facts.find((x) => x.id === 'ADJ');
  assert.ok(adj, r.value.rejected.map((x) => x.reason).join(' | '));
  assert.equal(adj!.validation.checks.classification.outcome, 'unable_to_verify');
  assert.match(adj!.validation.checks.classification.reason!, /separate OCR line adjacent to the figure/);
  assert.notEqual(adj!.validation.result, 'supported');
  assert.equal(adj!.statuses.verification, 'unverified');
  assert.deepEqual(r.value.facts.map((x) => x.id), ['ADJ'], 'a distant label, a label for another measure, or no label at all never rescues the figure');
});
