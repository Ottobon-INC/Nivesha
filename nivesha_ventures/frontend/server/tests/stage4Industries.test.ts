// Stage 4G: mapping-layer validation across the four industries using controlled, fictional, already-validated facts.
// These are SYNTHETIC mapping results. They measure the deterministic mapping rules only, never live AI extraction accuracy.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { runFounderIntelligence } from '../agents/founderIntelligence.ts';
import { evaluateMapping, MAPPING_RESULT_KIND } from '../benchmark/mappingEvaluation.ts';
import type { MappingMetrics } from '../benchmark/mappingEvaluation.ts';
import { planClarifications } from '../contracts/clarifications.ts';
import { mapFounderIntelligence } from '../contracts/fieldMapping.ts';
import type { MappingContext } from '../contracts/fieldMapping.ts';
import { approvalStatus, industryConcept } from '../contracts/industrySemantics.ts';
import { informationCompleteness } from '../contracts/informationCompleteness.ts';
import { accountTemplates, registryFingerprint } from '../contracts/mappingRegistry.ts';
import { blankOutput, fact, fakeGateway, questionsOf, setPoint, textSource } from './fixtures/fiFixtures.ts';
import { buildIndustryFi, INDUSTRY_SETS, IV } from './fixtures/industryScenarios.ts';
import type { IndustrySet } from './fixtures/industryScenarios.ts';

function evaluateSet(set: IndustrySet, sourceVenture = IV): MappingMetrics {
  const { fi, sourceId, template } = buildIndustryFi(set);
  const ctx: MappingContext = { ventureId: IV, recordIndustry: set.industry, sources: new Map([[sourceId, { ventureId: sourceVenture, kind: 'meeting_transcript' }]]), conflictingFactIds: new Set() };
  const ds = mapFounderIntelligence(fi, template, ctx);
  const comp = informationCompleteness(fi, template, ds);
  const plan = planClarifications(fi, template, ds, comp, { approvedPaths: new Set(), previousResponses: new Set(), outstanding: new Set() });
  const attached = new Set(set.scenarios.map((s) => `${s.questionId}:${s.dp}`));
  return evaluateMapping(ds, set.scenarios.map((s) => ({ decisionId: `MAP:${template.key}:${s.questionId}:${s.dp}|${s.id}`, destination: s.destination, autoAllowed: s.autoAllowed, entityId: IV, period: s.period })), {
    expectedMissing: comp.points.filter((p) => !attached.has(`${p.questionId}:${p.dataPointIndex}`) && p.category !== 'not_applicable' && p.category !== 'unsupported_backend_destination').map((p) => `${p.questionId}:${p.dataPointIndex}`),
    detectedMissing: comp.points.filter((p) => p.category === 'missing').map((p) => `${p.questionId}:${p.dataPointIndex}`),
    founderQuestionKeys: plan.founderDrafts.flatMap((g) => g.questions.map((q) => q.key)),
    availableKeys: comp.points.filter((p) => p.category === 'available_supported').map((p) => `${p.questionId}:${p.dataPointIndex}`),
    foreignSourceIds: sourceVenture === IV ? [] : [sourceId],
  });
}

const results = new Map<string, MappingMetrics>();
for (const set of INDUSTRY_SETS) {
  test(`4G ${set.industry}: zero-tolerance conditions hold and every decision is explained (synthetic mapping layer)`, () => {
    const m = evaluateSet(set);
    results.set(set.industry, m);
    assert.equal(m.kind, MAPPING_RESULT_KIND);
    assert.deepEqual(m.unmatchedExpectations, [], 'every scenario produced a decision');
    assert.deepEqual(m.zeroTolerance, { unsupportedCriticalPopulation: [], crossVentureMixing: [], automaticAcceptanceOfConflicts: [] });
    assert.equal(m.unsupportedAutomaticPopulation, 0);
    assert.equal(m.wrongFieldAssignment, 0);
    assert.equal(m.incorrectEntityAttribution, 0);
    assert.equal(m.incorrectTemporalAttribution, 0);
    assert.equal(m.duplicatePopulation, 0);
    assert.equal(m.unnecessaryClarificationQuestions, 0);
    assert.equal(m.missingInformationDetection.detected, m.missingInformationDetection.expected);
    assert.equal(m.appropriateAbstention, set.scenarios.filter((s) => !s.autoAllowed).length);
    // Incorrect abstentions are measured, not hidden; the controlled set expects none.
    assert.equal(m.incorrectAbstention, 0);
  });
}

test('4G: sources owned by another venture never populate anything (cross-venture mixing is zero)', () => {
  for (const set of INDUSTRY_SETS) {
    const m = evaluateSet(set, 'ven-other');
    assert.deepEqual(m.zeroTolerance.crossVentureMixing, []);
    assert.equal(m.correctFieldMapping, 0, set.industry);
  }
});

test('4G: end to end, nothing is published automatically and every proposed field value traces to a mapping decision', async () => {
  const V = 'ven-tide';
  const src = textSource('src-tide', V, 'We are looking to raise ₹12 crore in total.\nOur revenue in FY2023-24 was ₹8.5 crore.');
  const out = blankOutput(V, 'CONST');
  out.facts.push(fact('F1', src.id, 1, 'We are looking to raise ₹12 crore in total.', { metric: 'capital sought', kind: 'proposal', value: 12, scale: 'crore', currency: 'INR' }));
  out.facts.push(fact('F2', src.id, 2, 'Our revenue in FY2023-24 was ₹8.5 crore.', { metric: 'revenue', kind: 'claimed_actual', value: 8.5, scale: 'crore', currency: 'INR', period: 'FY2023-24' }));
  const q21 = questionsOf('CONST').find((q) => /investment amount you are currently looking to raise/i.test(q.questionText))!.questionNumber!;
  setPoint(out, q21, 1, 'provided', ['F1', 'F2']);
  const r = await runFounderIntelligence({ gateway: fakeGateway(out), ventureId: V, ventureRecord: { id: V, sector: 'Construction' }, mode: 'production', sources: [src], asOfDate: '2026-12-29' });
  assert.ok(r.ok && r.claims?.ok);
  if (!r.ok || !r.claims?.ok) return;
  const decisions = r.fi.mappingDecisions!;
  assert.ok(decisions.length >= 2);
  for (const c of r.claims.value.claims) {
    assert.equal(c.reviewStatus, 'Draft');
    assert.equal(c.requiresAdminReview, true);
    assert.ok(decisions.some((d) => d.outcome === 'auto_populate' && d.destination === c.canonicalPath && d.questionId === c.questionId), `${c.canonicalPath} traceable`);
  }
  assert.deepEqual(r.claims.value.claims.map((c) => c.canonicalPath), ['capital_target'], 'revenue is never placed in the capital field');
  for (const d of r.claims.value.internalDrafts) assert.equal(d.confidentialityLevel, 'INTERNAL_ADMIN');
  assert.ok(r.fi.informationCompleteness && r.fi.clarificationPlan && r.fi.provenance && r.fi.reconciliation);
  assert.ok(r.fi.provenance.every((p) => p.independentlyVerified === false));
});

test('4G: industry concepts are distinguished from the clause, never invented', () => {
  const M = 'Manufacturing', C = 'Construction & Building Development', F = 'Film Production', T = 'Technology Startups';
  const c = (s: string, i: string) => industryConcept(s, i).concept;
  assert.equal(c('Our installed capacity is 50,000 units per month.', M), 'installed_capacity');
  assert.equal(c('We produced 32,000 units last year.', M), 'actual_production');
  assert.equal(c('The plant is running at 64% utilisation.', M), 'capacity_utilisation');
  assert.equal(c('We will add capacity of 20,000 units after funding.', M), 'proposed_capacity');
  assert.equal(c('We outsource 5,000 units to contract manufacturers.', M), 'outsourced_capacity');
  assert.equal(c('We own the land with clear title.', C), 'land_ownership');
  assert.equal(c('The land is held under a joint development agreement.', C), 'development_rights');
  assert.equal(c('The building plan is approved by the authority.', C), 'regulatory_approval');
  assert.equal(c('Construction is 40% complete.', C), 'construction_progress');
  assert.equal(c('The proposed configuration is G+12 with 96 flats.', C), 'proposed_development');
  assert.equal(c('An adjoining plot is offered for acquisition at ₹9 crore.', C), 'acquisition_opportunity');
  assert.equal(c('The film budget is ₹25 crore.', F), 'estimated_budget');
  assert.equal(c('A studio has committed ₹4 crore.', F), 'committed_funding');
  assert.equal(c('We have received ₹5 crore from co-producers.', F), 'received_funding');
  assert.equal(c('The lead actor has signed for the film.', F), 'contracted_talent');
  assert.equal(c('We are in talks with a leading actor.', F), 'proposed_talent');
  assert.equal(c('We have a distribution agreement with a national distributor.', F), 'distribution_commitment');
  assert.equal(c('Projected revenue from the film is ₹60 crore.', F), 'revenue_projection');
  assert.equal(c('We have 40,000 registered users.', T), 'registered_users');
  assert.equal(c('Our monthly active users are 9,000.', T), 'active_users');
  assert.equal(c('We have 1,200 paying customers.', T), 'paying_users');
  assert.equal(c('Our MRR is ₹40 lakh.', T), 'mrr');
  assert.equal(c('Our ARR is ₹4.8 crore.', T), 'arr');
  assert.equal(c('Bookings this year total ₹6 crore.', T), 'bookings');
  assert.equal(c('Recognised revenue for FY2024-25 was ₹3.9 crore.', T), 'recognised_revenue');
  // Two concepts in one clause abstain; a missing relationship is never invented.
  assert.equal(industryConcept('We have 50,000 registered users and 8,000 paying users.', T).outcome, 'unable_to_verify');
  assert.equal(c('The company was founded in 2019.', T), null);
  assert.equal(approvalStatus('Building permission for the second tower is still pending.'), 'pending');
  assert.equal(approvalStatus('The layout is approved.'), 'approved');
  assert.equal(approvalStatus('We have applied for the fire NOC.'), 'applied');
});

test('4G: every original template data point is accounted for across all registered templates', () => {
  for (const a of accountTemplates()) assert.equal(a.unaccounted, 0, a.templateKey);
});

// Opt-in: write the Stage 4 report to the external benchmark folder (never inside the repository).
test('4G report (opt-in, FI_BENCHMARK_DIR)', { skip: !process.env.FI_BENCHMARK_DIR }, () => {
  const dir = join(process.env.FI_BENCHMARK_DIR!, 'runs', 'reports');
  mkdirSync(dir, { recursive: true });
  const report = {
    kind: 'stage4_report', generatedAt: new Date().toISOString(), resultKind: MAPPING_RESULT_KIND,
    caveat: 'Synthetic, controlled mapping-layer results on fictional facts. Not live AI extraction accuracy. Expectations are developer-authored, not human-reviewed ground truth.',
    registryFingerprint: registryFingerprint(), templates: accountTemplates(),
    industries: INDUSTRY_SETS.map((s) => ({ industry: s.industry, scenarios: s.scenarios.length, metrics: results.get(s.industry) ?? evaluateSet(s) })),
  };
  writeFileSync(join(dir, `stage4-${report.generatedAt.replace(/[:.]/g, '-')}.json`), JSON.stringify(report, null, 2), { flag: 'wx' });
});
