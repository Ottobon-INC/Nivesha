import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MANUFACTURING_40Q_TEMPLATE } from '../../src/portal/data/manufacturingTemplate.ts';
import { validateAgentOutput } from '../contracts/agentContracts.ts';
import type { ContractSource, ValidationContext, ValidatedAgentOutput } from '../contracts/agentContracts.ts';

// Synthetic fixture (not taken from any real founder document).
const T1 = [
  '[00:01] Our revenue for FY2023-24 was ₹4.5 crore.',
  '[00:02] We made a net loss of ₹80 lakh in FY2023-24.',
  'Installed capacity is 10,000 pairs per month, while we currently produce 6,000 pairs per month.',
  'We expect revenue of ₹9 crore in FY2027-28.',
  'The founder holds 62% equity in the company.',
  'We are seeking ₹3 crore and need at least ₹1.5 crore for the next milestone.',
  'Investors can expect a 18% return over 36 months.',
  'We are open to equity or secured debt.',
  'We currently produce 6,000 pairs per month.',
  'Key risk: leather price volatility, likelihood high.',
].join('\n');

const SRC = (over: Partial<ContractSource> = {}): ContractSource => ({
  id: 'src-1', ventureId: 'ven-a', kind: 'meeting_transcript', confidentialityLevel: 'INVESTOR_POST_CONSENT', text: T1, ...over,
});

const CTX = (over: Partial<ValidationContext> = {}): ValidationContext => ({
  agent: 'founder_intelligence', ventureId: 'ven-a', ventureIndustry: 'Manufacturing', templateId: 'TPL-V2-MFG-40',
  templateVersion: 1, arrangementGroups: [], mode: 'review_only', asOfDate: '2026-12-22',
  sources: [
    SRC(),
    SRC({ id: 'src-2', text: 'Revenue for FY2023-24 was ₹4.2 crore.' }),
    SRC({ id: 'src-fs', kind: 'financial_statement', text: '--- Page 3 ---\nRevenue from operations FY2023-24: 4.5 crore' }),
    SRC({ id: 'src-b', ventureId: 'ven-b', text: 'Revenue for FY2023-24 was ₹7 crore.' }),
    SRC({ id: 'src-odd', confidentialityLevel: 'PUBLIC_WEB' as never, text: 'Our revenue for FY2023-24 was ₹4.5 crore.' }),
  ],
  ...over,
});

const REV = {
  questionId: 'Q14-MFG40', dataPointIndex: 1, canonicalPath: 'operating_track_record.annual_financials.revenue_inr',
  fieldLabel: 'Revenue FY2023-24', metric: 'revenue', value: '₹4.5 crore', numeric: { amount: 4.5, scale: 'crore', currency: 'INR' },
  period: 'FY2023-24', periodNature: 'Historical', classification: 'Founder Declared', coverage: 'full',
  sourceId: 'src-1', sourceQuote: 'Our revenue for FY2023-24 was ₹4.5 crore', location: 'Line 1',
  confidentialityLevel: 'INVESTOR_PRE_CONSENT',
};

function run(claims: unknown[], extra: Record<string, unknown> = {}, ctx = CTX()) {
  const r = validateAgentOutput({ agent: ctx.agent, ventureId: ctx.ventureId, claims, ...extra }, ctx);
  assert.ok(r.ok, r.ok ? '' : r.errors.join('; '));
  return r as { ok: true; value: ValidatedAgentOutput; rejected: Array<{ kind: string; index: number; reason: string }> };
}
const reasonOf = (r: ReturnType<typeof run>, i = 0, kind = 'claim') => r.rejected.find((x) => x.index === i && x.kind === kind)?.reason ?? '';

test('INR crore/lakh: correct scale accepted, wrong scale rejected, expanded INR accepted', () => {
  const ok = run([REV]);
  assert.equal(ok.value.claims[0].typedValue.kind, 'money');
  assert.equal((ok.value.claims[0].typedValue as { amountInr: number }).amountInr, 45_000_000);
  assert.match(reasonOf(run([{ ...REV, numeric: { amount: 4.5, scale: 'lakh', currency: 'INR' } }])), /crore\/lakh/);
  assert.equal(run([{ ...REV, value: '₹4.5 crore', numeric: { amount: 45000000, scale: 'units', currency: 'INR' } }]).value.claims.length, 1);
  assert.match(reasonOf(run([{ ...REV, numeric: { amount: 4.5, scale: 'crore', currency: 'USD' } }])), /currency INR/);
});

test('negative financial values: losses allowed where the schema allows, sign must match the quote', () => {
  const loss = { ...REV, dataPointIndex: 2, canonicalPath: 'operating_track_record.annual_financials.net_profit_inr', metric: 'net_profit',
    fieldLabel: 'Net profit FY2023-24', value: 'Net loss ₹80 lakh', numeric: { amount: -80, scale: 'lakh', currency: 'INR' },
    sourceQuote: 'We made a net loss of ₹80 lakh in FY2023-24', location: 'Line 2' };
  const r = run([loss, { ...loss, numeric: { amount: 80, scale: 'lakh', currency: 'INR' } }, { ...REV, numeric: { amount: -4.5, scale: 'crore', currency: 'INR' } }]);
  assert.equal(r.value.claims.length, 1);
  assert.equal((r.value.claims[0].typedValue as { amountInr: number }).amountInr, -8_000_000);
  assert.match(reasonOf(r, 1), /sign/);
  assert.match(reasonOf(r, 2), /cannot be negative/);
});

test('projections are never stored as historical performance', () => {
  const future = { ...REV, value: '₹9 crore', numeric: { amount: 9, scale: 'crore', currency: 'INR' }, period: 'FY2027-28',
    sourceQuote: 'We expect revenue of ₹9 crore in FY2027-28', location: 'Line 4' };
  const r = run([
    future,
    { ...future, period: 'FY2023-24' },
    { ...future, classification: 'Projection', periodNature: 'Projected' },
    { ...REV, classification: 'Projection' },
  ]);
  assert.match(reasonOf(r, 0), /cannot be Historical/);
  assert.equal(r.value.internalDrafts[0].retainReason.startsWith('ambiguous'), true, 'forward-looking quote kept as internal draft');
  assert.match(reasonOf(r, 2), /accepts Historical/, 'annual_financials cannot hold projections');
  assert.match(reasonOf(r, 3), /used together/);
  assert.equal(r.value.claims.length, 0);
});

test('installed capacity is never mapped as actual output; mixed-metric evidence stays an internal draft', () => {
  const out = { questionId: 'Q09-MFG40', dataPointIndex: 1, canonicalPath: 'traction_metrics', fieldLabel: 'Actual production',
    metric: 'production_output', value: '6,000 pairs per month', structured: [{ label: 'Production', value: '6,000 pairs', period: '2026-11' }],
    period: '2026-11', periodNature: 'Current', classification: 'Founder Declared', sourceId: 'src-1',
    sourceQuote: 'We currently produce 6,000 pairs per month', location: 'Line 9' };
  const cap = { questionId: 'Q08-MFG40', dataPointIndex: 2, canonicalPath: 'operating_track_record.factory_capacity', fieldLabel: 'Installed capacity',
    value: '10,000 pairs per month', periodNature: 'Current', classification: 'Founder Declared', sourceId: 'src-1',
    sourceQuote: 'Installed capacity is 10,000 pairs per month', location: 'Line 3' };
  const r = run([
    out,
    { ...out, metric: 'installed_capacity' },
    { ...out, sourceQuote: 'Installed capacity is 10,000 pairs per month, while we currently produce 6,000 pairs per month', location: 'Line 3' },
    cap,
    { ...cap, metric: 'production_output' },
    { ...out, structured: [{ label: 'Production', value: '6,000', period: '2026-11', status: 'VERIFIED' }] },
  ]);
  assert.equal(r.value.claims.length, 2);
  assert.match(reasonOf(r, 1), /requires metric in/);
  assert.match(r.value.internalDrafts[0].retainReason, /different metric/);
  assert.match(reasonOf(r, 4), /metric mismatch/);
  assert.match(reasonOf(r, 5), /unknown key "status"/, 'model cannot set TractionMetric.status');
});

test('equity ownership is never mapped as investor return', () => {
  const own = { questionId: 'Q27-MFG40', dataPointIndex: 2, canonicalPath: 'continuity_plan.founder_governance.founder_ownership_pct',
    fieldLabel: 'Founder ownership', value: '62%', numeric: { value: 62, unit: '%' }, periodNature: 'Current',
    classification: 'Founder Declared', sourceId: 'src-1', sourceQuote: 'The founder holds 62% equity in the company', location: 'Line 5' };
  const r = run([
    own,
    { ...own, value: '18%', numeric: { value: 18, unit: '%' }, sourceQuote: 'Investors can expect a 18% return over 36 months', location: 'Line 7' },
    { ...own, metric: 'return_pct' },
    { ...own, numeric: { value: 162, unit: '%' } },
  ]);
  assert.equal(r.value.claims.length, 1);
  assert.match(r.value.internalDrafts[0].retainReason, /ownership_pct/);
  assert.match(reasonOf(r, 2), /metric mismatch/);
  assert.match(reasonOf(r, 3), /between 0 and 100/);
});

test('backend enum and structured-schema compatibility', () => {
  const arr = { questionId: 'Q21-MFG40', dataPointIndex: 1, canonicalPath: 'proposed_arrangement', fieldLabel: 'Arrangement',
    value: 'Equity', enumValue: 'EQUITY', periodNature: 'Proposed Terms', classification: 'Founder Declared', sourceId: 'src-1',
    sourceQuote: 'We are open to equity or secured debt', location: 'Line 8' };
  const risk = { questionId: 'Q11-MFG40', dataPointIndex: 3, canonicalPath: 'venture_story.governance_risk_exit.risk_register',
    fieldLabel: 'Supply risk', value: 'Leather price volatility', periodNature: 'Current', classification: 'Founder Declared',
    structured: [{ category: 'Supply', description: 'Leather price volatility', likelihood: 'HIGH' }], sourceId: 'src-1',
    sourceQuote: 'Key risk: leather price volatility, likelihood high', location: 'Line 10' };
  const r = run([arr, { ...arr, enumValue: 'GRANT' }, risk, { ...risk, structured: [{ category: 'Supply', description: 'x', likelihood: 'EXTREME' }] },
    { ...risk, structured: undefined }]);
  assert.equal(r.value.claims.length, 2);
  assert.match(reasonOf(r, 1), /requires one of/);
  assert.match(reasonOf(r, 3), /LOW, MEDIUM, HIGH/);
  assert.match(r.value.internalDrafts[0].retainReason, /needs structured values/);
});

test('unknown nested fields and unmapped facts are retained internally, never forced into a field', () => {
  const r = run([
    { ...REV, questionId: 'Q16-MFG40', dataPointIndex: 4, canonicalPath: 'operating_track_record.current_position.inventory_inr' },
    { ...REV, questionId: null, dataPointIndex: null, canonicalPath: null },
    { ...REV, canonicalPath: 'Operating Track Record' },
    { ...REV, questionId: 'Q99-MFG40' },
  ]);
  assert.equal(r.value.claims.length, 0);
  assert.equal(r.value.internalDrafts.length, 2);
  assert.ok(r.value.internalDrafts.every((d) => d.confidentialityLevel === 'INTERNAL_ADMIN' && d.evidenceCheck.semanticallyVerified === false));
  assert.match(reasonOf(r, 2), /malformed/);
  assert.match(reasonOf(r, 3), /not an applicable question/);
});

test('cross-venture data is rejected', () => {
  const r = run([{ ...REV, sourceId: 'src-b', sourceQuote: 'Revenue for FY2023-24 was ₹7 crore', value: '₹7 crore', numeric: { amount: 7, scale: 'crore', currency: 'INR' } },
    { ...REV, ventureId: 'ven-b' }]);
  assert.match(reasonOf(r, 0), /not a source of this venture/);
  assert.match(reasonOf(r, 1), /different venture/);
  const bad = validateAgentOutput({ agent: 'founder_intelligence', ventureId: 'ven-b', claims: [] }, CTX());
  assert.equal(bad.ok, false);
});

test('evidence location and source type are checked; matching is not verification', () => {
  const r = run([
    { ...REV, location: 'Line 2' },
    { ...REV, location: 'Page 7' },
    { ...REV, classification: 'Evidence Supported' },
    { ...REV, classification: 'Evidence Supported', sourceId: 'src-fs', sourceQuote: 'Revenue from operations FY2023-24: 4.5 crore', location: 'Page 3' },
    { ...REV, classification: 'Independently Verified' },
  ]);
  assert.match(reasonOf(r, 0), /quote not found at Line 2/);
  assert.match(reasonOf(r, 1), /no page 7 marker|outside/);
  assert.match(reasonOf(r, 2), /founder-authored/);
  assert.match(reasonOf(r, 4), /not permitted/);
  const c = r.value.claims[0];
  assert.deepEqual([c.reviewStatus, c.requiresAdminReview, c.evidenceCheck.semanticallyVerified], ['Draft', true, false]);
});

test('confidentiality is derived server-side and fails closed', () => {
  const r = run([REV, { ...REV, sourceId: 'src-odd' }]);
  assert.equal(r.value.claims[0].confidentialityLevel, 'INVESTOR_POST_CONSENT', 'source level wins over model-supplied PRE_CONSENT');
  assert.equal(r.value.claims[1].confidentialityLevel, 'INTERNAL_ADMIN', 'unknown source level fails closed');
});

test('completeness is tracked per expected data point (Provided / Partial / Missing / Conflicting)', () => {
  const cap = { questionId: 'Q18-MFG40', dataPointIndex: 1, canonicalPath: 'capital_target', fieldLabel: 'Total sought', metric: 'capital_sought',
    value: '₹3 crore', numeric: { amount: 3, scale: 'crore', currency: 'INR' }, periodNature: 'Proposed Terms',
    classification: 'Founder Declared', sourceId: 'src-1', sourceQuote: 'We are seeking ₹3 crore and need at least ₹1.5 crore', location: 'Line 6' };
  const min = { ...cap, dataPointIndex: 2, canonicalPath: 'arrangement_details.capital_and_valuation.min_viable_funding_inr', metric: 'minimum_funding',
    fieldLabel: 'Minimum', value: '₹1.5 crore', numeric: { amount: 1.5, scale: 'crore', currency: 'INR' }, coverage: 'partial' };
  const rev2 = { ...REV, sourceId: 'src-2', sourceQuote: 'Revenue for FY2023-24 was ₹4.2 crore', value: '₹4.2 crore', numeric: { amount: 4.2, scale: 'crore', currency: 'INR' } };
  const r = run([cap, min, REV, rev2], {
    missing: [
      { questionId: 'Q18-MFG40', dataPointIndex: 3, reason: 'Milestone not described' },
      { questionId: 'Q18-MFG40', dataPointIndex: 1, reason: 'contradiction' },
    ],
  });
  const state = (q: string, dp: number) => r.value.completeness.find((c) => c.questionId === q && c.dataPointIndex === dp)!;
  assert.equal(state('Q18-MFG40', 1).state, 'Provided');
  assert.equal(state('Q18-MFG40', 2).state, 'Partial');
  assert.equal(state('Q18-MFG40', 3).state, 'Missing');
  assert.equal(state('Q18-MFG40', 3).missingReason, 'Milestone not described');
  assert.equal(state('Q14-MFG40', 1).state, 'Conflicting');
  assert.match(reasonOf(r, 1, 'missing'), /contradiction/);
  const totalDataPoints = MANUFACTURING_40Q_TEMPLATE.questions.reduce((n, q) => n + q.expectedDataPoints.length, 0);
  assert.equal(r.value.completeness.length, totalDataPoints, 'every data point of all 40 questions is tracked');
});

test('summaries cite accepted claims, inherit strictest confidentiality, stay internal pending approval', () => {
  const r = run([REV, { ...REV, sourceId: 'src-odd' }], {
    summary: [
      { text: 'Founder states FY2023-24 revenue of ₹4.5 crore.', claimIndexes: [0, 1] },
      { text: 'Revenue was ₹6 crore.', claimIndexes: [0] },
      { text: 'Revenue of ₹4.5 crore is verified.', claimIndexes: [0] },
      { text: 'Revenue ₹4.5 crore.', claimIndexes: [7] },
    ],
  });
  const s = r.value.summary[0];
  assert.equal(s.derivedConfidentiality, 'INTERNAL_ADMIN');
  assert.equal(s.confidentialityLevel, 'INTERNAL_ADMIN');
  assert.equal(s.reviewState, 'PENDING_ADMIN_APPROVAL');
  assert.match(reasonOf(r, 1, 'summary'), /figures not present/);
  assert.match(reasonOf(r, 2, 'summary'), /verification/);
  assert.match(reasonOf(r, 3, 'summary'), /not accepted/);
});

test('trusted template context: staged/legacy cannot run production; industry and groups enforced', () => {
  const fail = (ctx: ValidationContext) => validateAgentOutput({ agent: ctx.agent, ventureId: ctx.ventureId, claims: [] }, ctx);
  assert.match((fail(CTX({ mode: 'production' })) as { errors: string[] }).errors[0], /staged/);
  assert.match((fail(CTX({ templateId: 'TPL-V2-MFG', templateVersion: 2, mode: 'production' })) as { errors: string[] }).errors[0], /legacy/);
  assert.match((fail(CTX({ ventureIndustry: 'Film Production' })) as { errors: string[] }).errors[0], /industry/);
  assert.match((fail(CTX({ arrangementGroups: ['CRYPTO' as never] })) as { errors: string[] }).errors[0], /arrangement group/);
  assert.equal(fail(CTX({ templateVersion: 9 })).ok, false);
  assert.equal(fail(CTX()).ok, true);
});
