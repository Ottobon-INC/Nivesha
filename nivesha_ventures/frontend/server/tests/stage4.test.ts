// Stage 4 tests: benchmark and OCR corrections (4B), canonical mapping registry (4C), context-aware population (4D),
// cross-document reconciliation (4E), founder clarification drafts (4F) and industry validation (4G). Every venture,
// document and figure is fictional. Mapping results on controlled facts are not live-provider extraction accuracy.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { predictionsFromFi, periodKey, toScoredReference } from '../benchmark/runner.ts';
import type { ReferenceField } from '../benchmark/referenceAnswers.ts';
import { matchFacts } from '../benchmark/scoring.ts';
import type { ScoredPrediction, ScoredReference } from '../benchmark/scoring.ts';
import { validateFounderIntelligence } from '../contracts/founderIntelligence.ts';
import type { FiContext } from '../contracts/founderIntelligence.ts';
import { accountTemplates, buildMappingRegistry, FIELD_SEMANTICS, fieldSemantic, labelConcept, MAPPING_RULE_VERSION, registryFingerprint, rulesForQuestion } from '../contracts/mappingRegistry.ts';
import { isKnownFieldPath } from '../contracts/fieldSchema.ts';
import { decideMapping, MAPPING_CHECKS, mapFounderIntelligence } from '../contracts/fieldMapping.ts';
import type { MappingContext } from '../contracts/fieldMapping.ts';
import type { AcceptedClaim, ValidatedAgentOutput } from '../contracts/agentContracts.ts';
import { AgentStore } from '../db.ts';
import { informationCompleteness } from '../contracts/informationCompleteness.ts';
import { factProvenance } from '../contracts/provenance.ts';
import { planClarifications } from '../contracts/clarifications.ts';
import { classifyRelation, reconcileFacts, unresolvedFactIds } from '../contracts/crossDocument.ts';
import { blankOutput, CONST, questionsOf, setPoint, textSource } from './fixtures/fiFixtures.ts';
import { extractPdf, loadPdfJs } from '../ingest/pdf.ts';
import { buildPdf } from './fixtures/pdfFixtures.ts';

type Json = Record<string, any>;

// ---------- 4B: benchmark matching and OCR corrections ----------

test('4B: reference periods are normalised, so "FY2023-24" and the validator key "fy:2024" compare equal', () => {
  assert.equal(periodKey('FY2023-24'), 'fy:2024');
  assert.equal(periodKey('fy:2024'), 'fy:2024');
  assert.equal(periodKey(null), null);
  const f: ReferenceField = {
    fieldId: 'r', caseId: 'c', split: 'development', industry: 'Manufacturing', documentType: 'pitch_deck', fieldCategory: 'financial', criticality: 'critical',
    expected: { status: 'provided', value: '₹8.5 crore', normalized: { amount: 8.5, scale: 'crore', currency: 'INR' }, classification: 'actual', period: 'FY2023-24', entity: 'v' },
    sourceLocations: [], acceptableAlternatives: [], reviews: [], provenance: 'human_review',
  };
  assert.equal(toScoredReference(f, 'v').period, 'fy:2024');
});

test('4B: a prediction sharing only an amount (different period and location) no longer takes a reference', () => {
  const ref = { referenceId: 'r', caseId: 'c', status: 'provided', criticality: 'critical', industry: 'x', documentType: 'x', language: 'english', fieldCategory: 'f', qualityTags: [], notApplicable: [], acceptableValues: [], expectedReview: 'none', uncertain: false, ventureId: 'v', entity: 'v', field: 'operating_track_record.annual_financials.capex_inr', metric: 'capex', value: '30000000', currency: 'INR', scale: 'crore', unit: null, period: 'fy:2024', frequency: null, nature: 'actual', evidence: [{ documentId: 'd', location: 'Page 2' }] } as ScoredReference;
  const pred = (o: Partial<ScoredPrediction>) => ({ predictionId: 'p', caseId: 'c', ventureId: 'v', entity: 'v', field: 'operating_track_record.annual_financials.ebitda_inr', metric: 'ebitda', value: '30000000', currency: 'INR', scale: 'crore', unit: null, period: 'fy:2023', frequency: null, nature: 'actual', evidence: [{ documentId: 'd', location: 'Page 9' }], decision: 'auto_accepted', rejectedByValidator: false, kind: 'extracted', confidence: null, evidenceStatus: 'supported', citationValid: true, calculationResult: null, scope: 'venture', verificationClaimed: false, publishedAutomatically: false, authorizedDocuments: true, ...o }) as ScoredPrediction;
  assert.deepEqual(matchFacts([ref], [pred({})]), []);
  assert.equal(matchFacts([ref], [pred({ period: 'fy:2024' })]).length, 1, 'same amount and period: a partial (wrong category) match');
  assert.equal(matchFacts([ref], [pred({ evidence: [{ documentId: 'd', location: 'Page 2' }] })]).length, 1, 'same amount and location: a partial match');
});

test('4B: "source confirmed" (quotation located) is not a verification claim; only independent verification is', () => {
  const V = 'ven-4b';
  const src = textSource('s', V, 'Our revenue in FY2023-24 was ₹8.5 crore.');
  const out = blankOutput(V, null);
  out.facts = [{ id: 'R', subject: 'Pennar Tools Pvt Ltd', metric: 'revenue', raw: 'x', value: 8.5, unit: null, currency: 'INR', scale: 'crore', period: 'FY2023-24', kind: 'claimed_actual', formula: null, inputFactIds: [], evidence: [{ sourceId: 's', location: 'Line 1', excerpt: 'Our revenue in FY2023-24 was ₹8.5 crore.', sourceAuthor: 'founder' }] }];
  out.unmappedFactIds = ['R'];
  const ctx: FiContext = { ventureId: V, template: null, questions: [], recordIndustry: null, sources: [src], trustedEntities: [{ id: V, name: 'Pennar Tools Pvt Ltd', type: 'venture' }] };
  const r = validateFounderIntelligence(out, ctx);
  assert.ok(r.ok);
  if (!r.ok) return;
  const preds = (verification: string) => {
    const v = structuredClone(r.value);
    (v.facts[0].statuses as Json).verification = verification;
    return predictionsFromFi({ caseId: 'c', raw: out, validated: v, ctx, documentIdOf: () => 'd' })[0].verificationClaimed;
  };
  assert.equal(preds('unverified'), false);
  assert.equal(preds('source_confirmed'), false);
  assert.equal(preds('independently_verified'), true);
});

test('4B: local OCR reads a lossless render of the page, not the compressed JPEG attached for the model', async () => {
  const seen: string[] = [];
  const engine = { name: 'fake-ocr', recognize: async (_img: Buffer, ext: 'jpg' | 'png') => { seen.push(ext); return [{ text: 'Legally Cleared', x: 10, y: 10, w: 100, h: 20 }]; } };
  const doc = await extractPdf(buildPdf([{ image: true }]), loadPdfJs, undefined, { ocr: engine });
  assert.equal(doc.units[0].ocr?.text, 'Legally Cleared');
  assert.deepEqual(seen, ['png']);
  assert.ok(doc.attachments.every((a) => a.mimeType === 'image/jpeg'), 'the model still receives only the JPEG');
});

// ---------- 4C: canonical mapping registry ----------

test('4C: every original template data point is accounted for by exactly one mapping rule', () => {
  const acc = accountTemplates();
  assert.equal(acc.length, 8);
  for (const a of acc) {
    assert.equal(a.unaccounted, 0, a.templateKey);
    assert.equal(a.autoCapable + a.reviewOnly + a.unsupported, a.dataPoints, a.templateKey);
  }
  const rules = buildMappingRegistry();
  assert.equal(new Set(rules.map((r) => r.ruleId)).size, rules.length, 'rule IDs are unique');
  assert.ok(rules.every((r) => r.version === MAPPING_RULE_VERSION));
  assert.match(registryFingerprint(rules), /^[0-9a-f]{64}$/);
  assert.equal(registryFingerprint(rules), registryFingerprint(buildMappingRegistry()), 'deterministic');
});

test('4C: destinations are approved fields only; unsupported template paths are recorded, not dropped', () => {
  for (const s of FIELD_SEMANTICS) assert.ok(isKnownFieldPath(s.path), s.path);
  for (const r of buildMappingRegistry()) {
    assert.ok(r.candidates.every(isKnownFieldPath), r.ruleId);
    if (r.status === 'unsupported_backend_destination') assert.equal(r.candidates.length, 0, r.ruleId);
  }
  const film = accountTemplates().find((a) => a.templateKey === 'TPL-V2-FILM-40@2')!;
  assert.ok(film.unsupported > 0, 'the Film template has paths without approved field definitions');
});

test('4C: automatic rules exist only where the data point names exactly the destination concept', () => {
  const auto = buildMappingRegistry().filter((r) => r.status === 'auto_capable');
  for (const r of auto) {
    assert.ok(r.labelConcept, r.ruleId);
    assert.ok(r.candidates.every((p) => fieldSemantic(p)!.concept === r.labelConcept), r.ruleId);
  }
  const ids = auto.map((r) => `${r.templateKey}:${r.questionId}:${r.dataPointIndex}`);
  assert.ok(ids.includes('TPL-V2-MFG-40@1:Q14-MFG40:1'), 'annual revenue per financial year');
  assert.ok(!ids.includes('TPL-V2-MFG-40@1:Q18-MFG40:2'), 'a minimum milestone amount is never the total requirement');
  assert.ok(!ids.includes('TPL-V2-MFG-40@1:Q08-MFG40:3'), 'utilisation is not installed capacity');
  assert.equal(labelConcept('Minimum amount required for next milestone (₹)', 'Manufacturing'), null);
  assert.equal(labelConcept('Installed capacity per product line (units per period)', 'Manufacturing'), 'installed_capacity');
  assert.equal(labelConcept('Current utilisation % per product line', 'Manufacturing'), 'capacity_utilisation');
});

test('4C: never-infer fields (ownership, founder identity, land title) are review-only', () => {
  for (const p of ['continuity_plan.founder_governance.founder_ownership_pct', 'founder_name', 'operating_track_record.land_ownership', 'company_name', 'operating_track_record.annual_turnover']) {
    assert.equal(fieldSemantic(p)!.autoPopulate, false, p);
  }
  assert.equal(fieldSemantic('venture_story.venture_overview')!.autoPopulate, false, 'narrative fields are review-only');
  assert.equal(fieldSemantic('not.a.field'), null);
});

// ---------- 4D: context-aware automatic population (controlled, validated facts; no AI) ----------

const V4 = 'ven-lotus';
const SUBJ4 = 'Lotus Studios Pvt Ltd';
const T4 = [
  'The company is seeking ₹48 crore in investment.', // 1
  'Our revenue in FY2023-24 was ₹8.5 crore.', // 2
  'Lotus Studios Infra Pvt Ltd reported revenue of ₹30 crore in FY2023-24.', // 3
  'We are raising ₹60 crore from investors.', // 4
].join('\n');
const src4 = textSource('src-4', V4, T4);
const line4 = (n: number) => T4.split('\n')[n - 1];
const fact4 = (id: string, n: number, extra: Record<string, unknown>) => ({
  id, subject: SUBJ4, metric: 'statement', raw: line4(n), value: null, unit: null, currency: null, scale: null, period: null, kind: 'declaration',
  evidence: [{ sourceId: src4.id, location: `Line ${n}`, excerpt: line4(n), sourceAuthor: 'founder' }], formula: null, inputFactIds: [], ...extra,
});
const q21 = () => questionsOf('CONST').find((q) => /investment amount you are currently looking to raise/i.test(q.questionText))!;
function fi4(facts: Record<string, unknown>[], points: Array<[string[], number]>, industry = 'Construction & Building Development') {
  const out = blankOutput(V4, 'CONST');
  out.facts = facts;
  for (const [ids, dp] of points) setPoint(out, q21().questionNumber!, dp, 'provided', ids);
  const r = validateFounderIntelligence(out, {
    ventureId: V4, template: CONST(), questions: questionsOf('CONST'), recordIndustry: industry, sources: [src4],
    trustedEntities: [{ id: V4, name: 'Lotus Studios Private Limited', type: 'venture' }],
  });
  assert.ok(r.ok, r.ok ? '' : r.errors.join('; '));
  return r.value;
}
const ctx4 = (over: Partial<MappingContext> = {}): MappingContext => ({
  ventureId: V4, recordIndustry: 'Construction & Building Development', conflictingFactIds: new Set(),
  sources: new Map([[src4.id, { ventureId: V4, kind: 'meeting_transcript' }]]), ...over,
});
const money4 = (metric: string, value: number, kind = 'proposal', extra: Record<string, unknown> = {}) => ({ metric, value, scale: 'crore', currency: 'INR', kind, ...extra });

test('4D: a supported, fully matching fact is populated automatically with a complete, traceable decision', () => {
  const fi = fi4([fact4('F-ask', 1, money4('capital sought', 48))], [[['F-ask'], 1]]);
  const [d] = mapFounderIntelligence(fi, CONST(), ctx4());
  assert.equal(d.outcome, 'auto_populate', d.reason);
  assert.equal(d.destination, 'capital_target');
  assert.equal(d.factConcept, 'funding_requested');
  assert.match(d.ruleId!, /^MAP:TPL-V2-CONST@2:Q21-CONST:1$/);
  assert.equal(d.ruleVersion, MAPPING_RULE_VERSION);
  assert.equal(d.evidence[0].sourceId, src4.id);
  assert.equal(d.entity.id, V4);
  assert.ok(MAPPING_CHECKS.every((c) => d.checks[c].outcome === 'pass' || d.checks[c].outcome === 'not_applicable'));
  assert.deepEqual(d.reviewRequirements, []);
});

test('4D: a matching number or keyword is not enough: revenue attached to the capital question abstains', () => {
  const fi = fi4([fact4('F-rev', 2, money4('revenue', 8.5, 'claimed_actual', { period: 'FY2023-24' }))], [[['F-rev'], 1]]);
  const [d] = mapFounderIntelligence(fi, CONST(), ctx4());
  assert.equal(d.outcome, 'abstain');
  assert.equal(d.destination, null);
  assert.equal(d.checks.semantic.outcome, 'fail');
  assert.match(d.checks.semantic.reason!, /annual_revenue.+asks for funding_requested/);
});

test('4D: industry mismatch, foreign sources and third-party figures are never populated', () => {
  const ask = fact4('F-ask', 1, money4('capital sought', 48));
  const film = mapFounderIntelligence(fi4([ask], [[['F-ask'], 1]]), CONST(), ctx4({ recordIndustry: 'Film Production' }))[0];
  assert.equal(film.outcome, 'abstain');
  assert.equal(film.checks.industry.outcome, 'fail');
  const foreign = mapFounderIntelligence(fi4([ask], [[['F-ask'], 1]]), CONST(), ctx4({ sources: new Map([[src4.id, { ventureId: 'ven-other', kind: 'meeting_transcript' }]]) }))[0];
  assert.equal(foreign.outcome, 'reject');
  assert.equal(foreign.destination, null);
  const rule = rulesForQuestion(CONST().key, 'Construction & Building Development', q21())[0];
  const fi = fi4([fact4('F-3p', 3, money4('revenue', 30, 'claimed_actual', { subject: 'Lotus Studios Infra Pvt Ltd', period: 'FY2023-24' }))], []);
  const f3 = fi.facts.find((f) => f.id === 'F-3p');
  if (f3) assert.notEqual(decideMapping(f3, rule, CONST(), ctx4()).outcome, 'auto_populate');
});

test('4D: conflicting or duplicate values are held for review, never accepted automatically', () => {
  const fi = fi4([fact4('F-a', 1, money4('capital sought', 48)), fact4('F-b', 4, money4('capital sought', 60))], [[['F-a', 'F-b'], 1]]);
  const ds = mapFounderIntelligence(fi, CONST(), ctx4());
  assert.ok(ds.length >= 2);
  assert.ok(ds.every((d) => d.outcome !== 'auto_populate'), ds.map((d) => d.outcome).join());
  const conflicted = mapFounderIntelligence(fi4([fact4('F-a', 1, money4('capital sought', 48))], [[['F-a'], 1]]), CONST(), ctx4({ conflictingFactIds: new Set(['F-a']) }))[0];
  assert.equal(conflicted.outcome, 'clarification');
  assert.equal(conflicted.checks.context.outcome, 'unable_to_verify');
});

test('4D: rejection memory: a rejected value is never silently restored; new evidence is a new reviewable proposal citing the rejection', () => {
  const store = new AgentStore(':memory:');
  const s = store.addSource({ ventureId: 'ven-a', kind: 'meeting_transcript', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 'a.txt', text: 'Revenue FY2023-24 was ₹4.5 crore. Audited revenue FY2023-24 was ₹4.5 crore.' }, 'reviewer-1');
  const claim = (quote: string): AcceptedClaim => ({
    questionId: 'Q14-MFG40', dataPointIndex: 1, canonicalPath: 'operating_track_record.annual_financials.revenue_inr', fieldLabel: 'Revenue', metric: 'revenue',
    displayValue: '₹4.5 crore', typedValue: { kind: 'money', amount: 4.5, scale: 'crore', currency: 'INR', amountInr: 4.5e7 }, period: 'FY2023-24', periodNature: 'Historical',
    classification: 'Founder Declared', coverage: 'full', confidentialityLevel: 'INVESTOR_POST_CONSENT',
    evidence: { sourceId: s.id, sourceKind: 'meeting_transcript', quote, location: 'Line 1' },
    evidenceCheck: { quoteLocated: true, figuresLocated: true, metricTermsLocated: true, semanticallyVerified: false }, reviewStatus: 'Draft', requiresAdminReview: true,
  });
  const out = (c: AcceptedClaim): ValidatedAgentOutput => ({ agent: 'founder_intelligence', ventureId: 'ven-a', templateKey: 'TPL-TEST@1', mode: 'production', claims: [c], internalDrafts: [], completeness: [], summary: [] });
  const first = store.stageValidatedOutput(out(claim('Revenue FY2023-24 was ₹4.5 crore')), { actor: 'reviewer-1' });
  store.decideDraft('ven-a', first.staged[0].draftId, 'Rejected', 'reviewer-1');
  const again = store.stageValidatedOutput(out(claim('Revenue FY2023-24 was ₹4.5 crore')), { actor: 'reviewer-1' });
  assert.equal(again.staged.length, 0, 'same value and evidence: not restored');
  assert.deepEqual(again.suppressedRejected, [first.staged[0].draftId]);
  const fresh = store.stageValidatedOutput(out(claim('Audited revenue FY2023-24 was ₹4.5 crore')), { actor: 'reviewer-1' });
  assert.equal(fresh.staged.length, 1);
  assert.equal(fresh.staged[0].status, 'Draft', 'a new proposal, never an approval');
  assert.equal(fresh.reproposed[0].rejectedDraftId, first.staged[0].draftId);
  const row = store.listDrafts('ven-a').find((r) => r.id === fresh.staged[0].draftId)!;
  assert.match(String(row.conflict_reason), /Previously rejected by reviewer-1 .+ new evidence/);
  assert.equal(store.listDrafts('ven-a').find((r) => r.id === first.staged[0].draftId)!.review_status, 'Rejected', 'historical decision preserved');
});

test('4D: completeness counts each data point once, separately from correctness, without inflation', () => {
  const fi = fi4([fact4('F-ask', 1, money4('capital sought', 48)), fact4('F-rev', 2, money4('revenue', 8.5, 'claimed_actual', { period: 'FY2023-24' }))], [[['F-ask'], 1]]);
  const ds = mapFounderIntelligence(fi, CONST(), ctx4());
  const rep = informationCompleteness(fi, CONST(), ds);
  const total = [...CONST().questionsById.values()].reduce((n, q) => n + q.expectedDataPoints.length, 0);
  assert.equal(rep.points.length, total, 'every original data point accounted for once');
  assert.equal(Object.values(rep.counts).reduce((a, b) => a + b, 0), total);
  assert.equal(rep.points.find((p) => p.questionId === q21().questionId && p.dataPointIndex === 1)!.category, 'available_supported');
  assert.equal(rep.counts.available_supported, 1, 'the unmapped revenue fact does not raise completeness');
  // An abstained mapping does not count as available information.
  const wrong = fi4([fact4('F-rev', 2, money4('revenue', 8.5, 'claimed_actual', { period: 'FY2023-24' }))], [[['F-rev'], 1]]);
  const r2 = informationCompleteness(wrong, CONST(), mapFounderIntelligence(wrong, CONST(), ctx4()));
  assert.equal(r2.points.find((p) => p.questionId === q21().questionId && p.dataPointIndex === 1)!.category, 'missing');
  assert.equal(r2.counts.available_supported, 0);
  const waiting = informationCompleteness(fi, CONST(), ds, new Set([`${q21().questionId}:1`]));
  assert.equal(waiting.points.find((p) => p.questionId === q21().questionId && p.dataPointIndex === 1)!.category, 'awaiting_founder_clarification');
});

test('4D: provenance keeps source classes apart; repeated founder claims are never independent verification', () => {
  const deck = { ...textSource('src-deck', V4, T4), kind: 'pitch_deck' as const };
  const copy = { ...textSource('src-copy', V4, T4), kind: 'founder_document' as const };
  const stmt = { ...textSource('src-fs', V4, T4), kind: 'financial_statement' as const };
  const f = fi4([fact4('F-ask', 1, money4('capital sought', 48))], [[['F-ask'], 1]]).facts[0];
  const twoFounderDocs = factProvenance({ ...f, evidence: [{ ...f.evidence[0], sourceId: deck.id }, { ...f.evidence[0], sourceId: copy.id }] }, [deck, copy]);
  assert.deepEqual(twoFounderDocs.classes.sort(), ['founder_statement', 'pitch_deck_claim']);
  assert.equal(twoFounderDocs.independence, 'founder_provided_only');
  assert.equal(twoFounderDocs.independentlyVerified, false);
  assert.equal(twoFounderDocs.distinctDocuments, 1, 'identical content is one document');
  assert.deepEqual(twoFounderDocs.duplicateSourceIds, [[deck.id, copy.id]]);
  const withStatement = factProvenance({ ...f, evidence: [{ ...f.evidence[0], sourceId: stmt.id }] }, [stmt]);
  assert.equal(withStatement.auditStatus, 'not_established');
  assert.equal(withStatement.independentlyVerified, false);
});

// ---------- 4E: cross-document reconciliation ----------

const T5 = [
  'Our revenue in FY2023-24 was ₹8.5 crore.', // 1
  'Revenue for FY2023-24 was ₹9 crore.', // 2
  'Revenue in FY2022-23 was ₹6 crore.', // 3
  'Audited revenue in FY2023-24 was ₹8.5 crore.', // 4
  'Provisional revenue in FY2023-24 was ₹9 crore.', // 5
  'Phase 1 project cost is ₹40 crore.', // 6
  'Phase 2 project cost is ₹25 crore.', // 7
  'The company is seeking ₹48 crore in investment.', // 8
  'The revised capital requirement is ₹60 crore.', // 9
  'Our revenue was ₹7 crore.', // 10
  'The company is seeking ₹60 crore in investment.', // 11
].join('\n');
const docA = textSource('src-a', V4, T5);
const docB = textSource('src-b', V4, T5 + '\n');
const fact5 = (id: string, n: number, extra: Record<string, unknown>, s = docA) => ({
  id, subject: SUBJ4, metric: 'statement', raw: T5.split('\n')[n - 1], value: null, unit: null, currency: null, scale: null, period: null, kind: 'declaration',
  evidence: [{ sourceId: s.id, location: `Line ${n}`, excerpt: T5.split('\n')[n - 1], sourceAuthor: 'founder' }], formula: null, inputFactIds: [], ...extra,
});
function fi5(facts: Record<string, unknown>[]) {
  const out = blankOutput(V4, null);
  out.facts = facts;
  out.unmappedFactIds = facts.map((f) => String(f.id));
  const r = validateFounderIntelligence(out, { ventureId: V4, template: null, questions: [], recordIndustry: null, sources: [docA, docB], trustedEntities: [{ id: V4, name: 'Lotus Studios Private Limited', type: 'venture' }] });
  assert.ok(r.ok, r.ok ? '' : r.errors.join('; '));
  for (const f of facts) assert.ok(r.value.facts.some((x) => x.id === f.id), `${f.id}: ${r.value.rejected.map((x) => x.reason).join(' | ')}`);
  return r.value;
}
const rev = (v: number, period: string | null) => money4('revenue', v, 'claimed_actual', { period });
const relOf = (facts: Record<string, unknown>[]) => { const fi = fi5(facts); return classifyRelation(fi.facts[0], fi.facts[1], null); };

test('4E: differing values are classified by dimension before any contradiction is declared', () => {
  assert.equal(relOf([fact5('A', 1, rev(8.5, 'FY2023-24')), fact5('B', 2, rev(9, 'FY2023-24'), docB)]).relation, 'genuine_contradiction');
  assert.equal(relOf([fact5('A', 1, rev(8.5, 'FY2023-24')), fact5('B', 3, rev(6, 'FY2022-23'), docB)]).relation, 'different_period');
  assert.equal(relOf([fact5('A', 4, rev(8.5, 'FY2023-24')), fact5('B', 5, rev(9, 'FY2023-24'), docB)]).relation, 'different_accounting_basis');
  assert.equal(relOf([fact5('A', 6, money4('project cost', 40, 'claimed_actual')), fact5('B', 7, money4('project cost', 25, 'claimed_actual'), docB)]).relation, 'different_project');
  assert.equal(relOf([fact5('A', 8, money4('capital sought', 48)), fact5('B', 9, money4('capital sought', 60), docB)]).relation, 'update');
  assert.equal(relOf([fact5('A', 8, money4('capital sought', 48)), fact5('B', 11, money4('capital sought', 60), docB)]).relation, 'genuine_contradiction');
  assert.equal(relOf([fact5('A', 1, rev(8.5, 'FY2023-24')), fact5('B', 10, rev(7, null), docB)]).relation, 'dimensions_unverified');
});

test('4E: no automatic preference (order and document recency are irrelevant) and unresolved facts are never auto-populated', () => {
  const fi = fi5([fact5('A', 8, money4('capital sought', 48)), fact5('B', 11, money4('capital sought', 60), docB)]);
  const ab = classifyRelation(fi.facts[0], fi.facts[1], null);
  const ba = classifyRelation(fi.facts[1], fi.facts[0], null);
  assert.equal(ab.relation, ba.relation);
  assert.equal(ab.preferredFactId, null);
  assert.equal(ab.requiresReview, true);
  const rels = reconcileFacts(fi);
  assert.equal(rels.length, 1);
  assert.deepEqual([...unresolvedFactIds(rels)].sort(), ['A', 'B']);
  const mapped = mapFounderIntelligence(fi4([fact4('F-ask', 1, money4('capital sought', 48))], [[['F-ask'], 1]]), CONST(), ctx4({ conflictingFactIds: new Set(['F-ask']) }));
  assert.notEqual(mapped[0].outcome, 'auto_populate');
});

// ---------- 4F: targeted founder clarification drafts ----------

const NONE = () => ({ approvedPaths: new Set<string>(), previousResponses: new Set<string>(), outstanding: new Set<string>() });
function plan4(fi: ReturnType<typeof fi4>, c: Partial<MappingContext> = {}, inputs = NONE()) {
  const ds = mapFounderIntelligence(fi, CONST(), ctx4(c));
  const comp = informationCompleteness(fi, CONST(), ds, inputs.outstanding);
  return { plan: planClarifications(fi, CONST(), ds, comp, inputs), comp };
}
const founderKeys = (p: ReturnType<typeof planClarifications>) => p.founderDrafts.flatMap((g) => g.questions.map((q) => q.key));

test('4F: founders are asked only for genuinely missing, storable information, grouped by section, as drafts', () => {
  const fi = fi4([fact4('F-ask', 1, money4('capital sought', 48))], [[['F-ask'], 1]]);
  const { plan, comp } = plan4(fi);
  const k21 = `${q21().questionId}:1`;
  assert.ok(!founderKeys(plan).includes(k21), 'supported information is never asked again');
  assert.ok(plan.suppressed.some((s) => s.key === k21 && s.reason === 'already_supported'));
  const unsupported = comp.points.filter((p) => p.category === 'unsupported_backend_destination').map((p) => `${p.questionId}:${p.dataPointIndex}`);
  assert.ok(unsupported.length > 0);
  assert.ok(unsupported.every((k) => !founderKeys(plan).includes(k)), 'no question for information the backend cannot store');
  assert.ok(plan.founderDrafts.length > 0);
  for (const g of plan.founderDrafts) {
    assert.equal(g.status, 'draft');
    assert.equal(g.requiresAdminApproval, true);
    const sections = new Set(g.questions.map((q) => CONST().questionsById.get(q.questionId)!.sectionLabel ?? CONST().questionsById.get(q.questionId)!.questionTitle));
    assert.equal(sections.size, 1, 'one section per group');
  }
  assert.equal(new Set(founderKeys(plan)).size, founderKeys(plan).length, 'no duplicate questions');
});

test('4F: approved profile, previous responses and outstanding requests suppress repeat questions', () => {
  const fi = fi4([], []);
  const base = founderKeys(plan4(fi).plan);
  const target = base[0];
  assert.ok(target);
  const rule = buildMappingRegistry().find((r) => r.templateKey === CONST().key && `${r.questionId}:${r.dataPointIndex}` === target)!;
  const approved = plan4(fi, {}, { ...NONE(), approvedPaths: new Set(rule.candidates) }).plan;
  assert.ok(!founderKeys(approved).includes(target));
  assert.ok(approved.suppressed.some((s) => s.key === target && s.reason === 'approved_in_profile'));
  const answered = plan4(fi, {}, { ...NONE(), previousResponses: new Set([target]) }).plan;
  assert.ok(answered.suppressed.some((s) => s.key === target && s.reason === 'previously_answered'));
  const open = plan4(fi, {}, { ...NONE(), outstanding: new Set([target]) }).plan;
  assert.ok(!founderKeys(open).includes(target));
});

test('4F: extraction problems go to Admin first; contradictions are confirmed by Admin before any founder question', () => {
  const k21 = `${q21().questionId}:1`;
  // A mapping abstention (revenue cited for the capital question) is an Admin matter, not a founder question.
  const wrong = plan4(fi4([fact4('F-rev', 2, money4('revenue', 8.5, 'claimed_actual', { period: 'FY2023-24' }))], [[['F-rev'], 1]])).plan;
  assert.ok(wrong.adminQueue.some((a) => a.key === k21 && a.reason === 'mapping_review'));
  assert.ok(!founderKeys(wrong).includes(k21));
  // OCR-only evidence goes to Admin.
  const fi = fi4([fact4('F-ask', 1, money4('capital sought', 48))], [[['F-ask'], 1]]);
  const ocr = { ...fi, facts: fi.facts.map((f) => ({ ...f, validation: { ...f.validation, result: 'unable_to_verify' as const }, evidence: f.evidence.map((e) => ({ ...e, evidenceType: 'ocr_transcription' as const })) })) };
  const p2 = plan4(ocr).plan;
  assert.ok(p2.adminQueue.some((a) => a.key === k21 && a.reason === 'ocr_or_visual_uncertainty'));
  assert.ok(!founderKeys(p2).includes(k21));
  // A conflict: Admin review item plus a founder draft marked to wait for that review.
  const p3 = plan4(fi, { conflictingFactIds: new Set(['F-ask']) }).plan;
  assert.ok(p3.adminQueue.some((a) => a.key === k21 && a.reason === 'contradiction_review'));
  assert.ok(p3.founderDrafts.find((g) => g.questions.some((q) => q.key === k21))!.afterAdminReview);
});
