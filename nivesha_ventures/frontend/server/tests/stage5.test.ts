// Stage 5 and application integration: clarification tracking (opt-in migration), founder access, independent
// verification, attribution, extension records, the intelligence report and the development mock provider.
// Synthetic fictional ventures, in-memory or temporary databases, fake shared backend. No live AI.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { applyClarificationMigration, ClarificationStore, migrationApplied, rollbackClarificationMigration } from '../clarificationStore.ts';
import { loadConfig } from '../config.ts';
import { attributeToVenture } from '../contracts/attribution.ts';
import { extensionCatalogue, extensionGapSummary } from '../contracts/extensionFields.ts';
import { verifyClaim } from '../contracts/independentVerification.ts';
import type { AcceptedClaim } from '../contracts/agentContracts.ts';
import { AgentStore } from '../db.ts';
import { createHandler } from '../http.ts';
import { mockFounderIntelligence, mockProviderAllowed } from '../providers/mockProvider.ts';
import type { FetchLike } from '../providers/types.ts';
import { grantProcessing } from './fixtures/fiFixtures.ts';

const VENTURES: Record<string, Record<string, unknown>> = {
  'ven-5a': { id: 'ven-5a', sector: 'Film Production', company_name: 'Kestrel Pictures Pvt Ltd' },
  'ven-5b': { id: 'ven-5b', sector: 'Film Production', company_name: 'Heron Films Pvt Ltd' },
};
const USERS: Record<string, { id: string; role: string; ventures?: string[] }> = {
  'tok-admin': { id: 'admin-1', role: 'REVIEWER' }, 'tok-f1': { id: 'f-1', role: 'FOUNDER', ventures: ['ven-5a'] }, 'tok-f2': { id: 'f-2', role: 'FOUNDER', ventures: ['ven-5b'] },
};
const fakeBackend: FetchLike = async (url, init) => {
  const user = USERS[String((init.headers as Record<string, string>).authorization ?? '').replace('Bearer ', '')];
  if (!user) return new Response('{}', { status: 401 });
  if (url.endsWith('/api/auth/me')) return Response.json({ id: user.id, role: user.role });
  if (url.endsWith('/api/ventures/me')) return user.role === 'FOUNDER' ? Response.json((user.ventures ?? []).map((id) => VENTURES[id])) : new Response('{}', { status: 403 });
  const m = url.match(/\/api\/ventures\/([^/]+)$/);
  if (m) return user.role === 'REVIEWER' && VENTURES[m[1]] ? Response.json(VENTURES[m[1]]) : new Response('{}', { status: 404 });
  return new Response('{}', { status: 500 });
};
const store = new AgentStore(':memory:', undefined, { applyMigrations: true });
const cfg = loadConfig({ BACKEND_URL: 'http://backend.test', ALLOWED_ORIGIN: 'http://localhost:5174', AI_PROVIDER: 'mock', AGENT_DEV_MOCK_PROVIDER: 'true' });
const server = createServer(createHandler({ cfg, store, fetchImpl: fakeBackend }));
let base = '';
before(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/agent-api`;
});
after(() => {
  server.close();
  store.close();
});
const call = async (path: string, token: string, body?: unknown) => {
  const r = await fetch(`${base}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as Record<string, any> };
};
const DOC = ['Synthetic test document with fictional figures.', 'We are raising ₹15 crore from investors for the film.', 'The film budget is ₹25 crore.', 'Our client Zenith Media Pvt Ltd reported revenue of ₹300 crore in FY2023-24.'].join('\n');

test('mock provider: never in production, never without the explicit development flag', () => {
  assert.equal(mockProviderAllowed({ NODE_ENV: 'production', AGENT_DEV_MOCK_PROVIDER: 'true' }).allowed, false);
  assert.equal(mockProviderAllowed({}).allowed, false);
  assert.throws(() => loadConfig({ AI_PROVIDER: 'mock' }), /refused/);
  assert.throws(() => loadConfig({ AI_PROVIDER: 'mock', AGENT_DEV_MOCK_PROVIDER: 'true', NODE_ENV: 'production' }), /never available in production/);
  const c = loadConfig({ AI_PROVIDER: 'mock', AGENT_DEV_MOCK_PROVIDER: 'true', AI_LIVE_CALLS_ENABLED: 'true' });
  assert.equal(c.liveCallsEnabled, false, 'mock mode never enables live calls');
  const out = mockFounderIntelligence({ trustedVentureId: 'v', template: null, sources: [{ id: 's', title: 't', kind: 'pitch_deck', text: 'We are raising ₹15 crore.\nNo figure here.' }] });
  assert.equal((out.facts as unknown[]).length, 1, 'only lines that state a figure become facts');
});

test('end to end via HTTP: extraction (mock), verification, report, clarification lifecycle, founder isolation, reviewable update', async () => {
  grantProcessing(store, 'ven-5a');
  const up = await call('/ventures/ven-5a/documents', 'tok-admin', { fileName: 'deck.txt', kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT', contentBase64: Buffer.from(DOC).toString('base64') });
  assert.equal(up.status, 201, JSON.stringify(up.body));
  const run = await call('/ventures/ven-5a/founder-intelligence/run', 'tok-admin', { mode: 'production', sourceIds: [up.body.id] });
  assert.equal(run.status, 201, JSON.stringify(run.body).slice(0, 400));
  assert.equal(run.body.output.run.provenance.provider, 'mock-dev');
  // Third-party revenue never reaches a venture field; the capital ask is proposed as a Draft and verified.
  const drafts = (await call('/ventures/ven-5a/drafts', 'tok-admin')).body.drafts as Array<Record<string, unknown>>;
  assert.deepEqual(drafts.map((d) => [d.canonical_path, d.review_status]), [['capital_target', 'Draft']], 'no automatic publication: Draft only');
  assert.ok(drafts.every((d) => d.canonical_path !== 'operating_track_record.annual_financials.revenue_inr'));
  assert.deepEqual(run.body.output.verifications.map((v: { verdict: string }) => v.verdict), ['verified_against_source']);
  assert.ok(run.body.output.extensions.length >= 1, 'unsupported information is kept as extension records');
  assert.ok(run.body.output.extensions.every((e: { canonical: boolean; confidentialityLevel: string }) => e.canonical === false && e.confidentialityLevel === 'INTERNAL_ADMIN'));
  // Report: 15 sections, every item carries an evidence class.
  const rep = (await call('/ventures/ven-5a/founder-intelligence/report', 'tok-admin')).body;
  assert.equal(rep.sections.length, 15);
  assert.equal(rep.provider.developmentMock, true);
  assert.ok(rep.sections.every((s: { items: Array<{ evidenceClass: string }> }) => s.items.length > 0 && s.items.every((i) => i.evidenceClass)));
  assert.equal(rep.sections[13].items.length, 5, 'five investor preparation questions');
  // Clarifications: generate, duplicates skipped on regeneration.
  const gen = (await call('/ventures/ven-5a/clarifications/from-plan', 'tok-admin', {})).body;
  assert.ok(gen.created > 0);
  const again = (await call('/ventures/ven-5a/clarifications/from-plan', 'tok-admin', {})).body;
  assert.equal(again.created, 0);
  assert.equal(again.skippedDuplicates.length, gen.created, 'duplicate prevention');
  const c = (await call('/ventures/ven-5a/clarifications', 'tok-admin')).body.items[0];
  // Founder sees nothing until an Admin approves and releases; founders cannot use Admin routes.
  assert.equal((await call('/founder/clarifications', 'tok-f1')).body.ventures[0].clarifications.length, 0);
  assert.equal((await call(`/founder/clarifications/${c.id}/respond`, 'tok-f1', { response: 'x' })).status, 404);
  assert.equal((await call(`/ventures/ven-5a/clarifications/${c.id}/approve`, 'tok-f1', {})).status, 403);
  assert.equal((await call(`/ventures/ven-5a/clarifications/${c.id}/release`, 'tok-admin', {})).status, 409, 'release requires approval');
  for (const a of ['submit', 'approve', 'release']) assert.equal((await call(`/ventures/ven-5a/clarifications/${c.id}/${a}`, 'tok-admin', {})).status, 200, a);
  const fv = (await call('/founder/clarifications', 'tok-f1')).body.ventures[0].clarifications;
  assert.equal(fv.length, 1);
  assert.deepEqual(Object.keys(fv[0]).sort(), ['id', 'lifecycleStatus', 'question', 'releasedAt', 'respondedAt', 'response', 'status'], 'no internal notes or evidence exposed');
  // Another founder can neither see nor answer it.
  assert.equal((await call('/founder/clarifications', 'tok-f2')).body.ventures[0].clarifications.length, 0);
  assert.equal((await call(`/founder/clarifications/${c.id}/respond`, 'tok-f2', { response: 'hijack' })).status, 404);
  assert.equal((await call('/founder/clarifications', 'tok-admin')).status, 403, 'Admin token is not a founder');
  // Founder responds; Admin reviews and turns it into a reviewable Draft (never an approval).
  assert.equal((await call(`/founder/clarifications/${c.id}/respond`, 'tok-f1', { response: 'Our total external capital target is ₹15 crore.' })).status, 200);
  assert.equal((await call(`/founder/clarifications/${c.id}/respond`, 'tok-f1', { response: 'again' })).status, 409, 'one response per release');
  assert.equal((await call(`/ventures/ven-5a/clarifications/${c.id}/review`, 'tok-admin', {})).status, 200);
  assert.equal((await call(`/ventures/ven-5a/clarifications/${c.id}/propose-update`, 'tok-admin', { canonicalPath: 'capital_target', displayValue: '₹99 crore' })).status, 400, 'value must be in the founder response');
  const prop = await call(`/ventures/ven-5a/clarifications/${c.id}/propose-update`, 'tok-admin', { canonicalPath: 'capital_target', displayValue: '₹15 crore' });
  assert.equal(prop.status, 201);
  assert.equal(prop.body.staged[0].status, 'Draft');
  const all = (await call('/ventures/ven-5a/drafts', 'tok-admin')).body.drafts as Array<Record<string, unknown>>;
  assert.ok(all.every((d) => d.review_status !== 'Approved'), 'nothing approved automatically');
  // Founder profile shows only approved values.
  assert.deepEqual((await call('/founder/profile', 'tok-f1')).body.ventures[0].approved, []);
  const target = all.find((d) => d.review_status === 'Draft')!;
  assert.equal((await call(`/ventures/ven-5a/drafts/${target.id}/approve`, 'tok-admin', {})).status, 200);
  assert.equal((await call('/founder/profile', 'tok-f1')).body.ventures[0].approved.length, 1);
  assert.deepEqual((await call('/founder/profile', 'tok-f2')).body.ventures[0].approved, [], 'cross-venture isolation');
  // History: full revision trail with actor roles; resolution recorded.
  assert.equal((await call(`/ventures/ven-5a/clarifications/${c.id}/resolve`, 'tok-admin', { note: 'confirmed' })).body.status, 'Resolved');
  const revs = (await call('/ventures/ven-5a/clarifications', 'tok-admin')).body.revisions.filter((r: { clarification_id: string }) => r.clarification_id === c.id);
  assert.deepEqual(revs.map((r: { to_status: string }) => r.to_status), ['Draft', 'Pending Admin approval', 'Approved for founder', 'Awaiting founder response', 'Founder responded', 'Under Admin review', 'Resolved']);
  assert.equal(revs[4].actor_role, 'FOUNDER');
  assert.throws(() => store.db.prepare('UPDATE fi_clarification_revisions SET actor = ?').run('x'), /append-only/);
  assert.ok((await call('/ventures/ven-5a/history', 'tok-admin')).body.length > 0, 'assessment history available');
  // Research stays disabled.
  assert.equal((await call('/ventures/ven-5a/research', 'tok-admin')).body.externalResearchEnabled, false);
});

test('permission withdrawal blocks further extraction', async () => {
  const hist = (await call('/ventures/ven-5a/permissions/history', 'tok-admin')).body as Array<{ id: string; permissionType: string }>;
  const grant = hist.find((h) => h.permissionType === 'DOCUMENT_PROCESSING')!;
  const w = await call(`/ventures/ven-5a/permissions/events/${grant.id}/withdraw`, 'tok-admin', { notes: 'Founder withdrew consent (synthetic test)' });
  assert.equal(w.status, 201, JSON.stringify(w.body));
  const run = await call('/ventures/ven-5a/founder-intelligence/run', 'tok-admin', { mode: 'production' });
  assert.equal(run.status, 403);
});

test('migration: additive, opt-in, preserves existing records, and rolls back cleanly (temporary database)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fi-mig-'));
  try {
    const path = join(dir, 'agents.test.db');
    const before = new AgentStore(path);
    grantProcessing(before, 'ven-m');
    const src = before.addSource({ ventureId: 'ven-m', kind: 'meeting_transcript', confidentialityLevel: 'INTERNAL_ADMIN', fileName: 'a.txt', text: 'We are raising ₹4 crore.' }, 'admin-1');
    assert.equal(migrationApplied(before.db), false, 'not applied implicitly');
    assert.equal(before.clarifications.ready, false);
    assert.throws(() => before.clarifications.list('ven-m'), /requires migration/);
    before.close();
    const migrated = new AgentStore(path, undefined, { applyMigrations: true });
    assert.equal(migrated.clarifications.ready, true);
    assert.equal(migrated.listSourceSummaries('ven-m')[0].id, src.id, 'existing records preserved');
    applyClarificationMigration(migrated.db);
    migrated.clarifications.create('ven-m', { questionText: 'Q?', reason: 'r' }, 'admin-1');
    assert.throws(() => migrated.clarifications.create('ven-m', { questionText: 'q?', reason: 'r' }, 'admin-1'), /already exists/);
    rollbackClarificationMigration(migrated.db);
    assert.equal(migrationApplied(migrated.db), false);
    assert.equal(migrated.listSourceSummaries('ven-m').length, 1, 'rollback leaves existing data intact');
    migrated.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('clarification lifecycle rules: only valid transitions, venture-scoped, response only when awaiting', () => {
  const s = new AgentStore(':memory:', undefined, { applyMigrations: true });
  const cs = new ClarificationStore(s.db);
  const c = cs.create('ven-x', { questionText: 'What was revenue in FY2024-25?', reason: 'missing' }, 'admin-1');
  assert.throws(() => cs.transition('ven-x', String(c.id), 'release', 'admin-1'), /cannot release/);
  assert.throws(() => cs.respond('ven-x', String(c.id), 'answer', 'f-1'), /not awaiting/);
  assert.throws(() => cs.transition('ven-y', String(c.id), 'submit', 'admin-1'), /not found for this venture/);
  cs.transition('ven-x', String(c.id), 'withdraw', 'admin-1');
  cs.create('ven-x', { questionText: 'What was revenue in FY2024-25?', reason: 'missing' }, 'admin-1');
  assert.equal(cs.list('ven-x').length, 2, 'a closed request does not block a new one; history is kept');
  s.close();
});

test('attribution: first-person statements about clients, competitors, subsidiaries or other companies are never the venture', () => {
  const names = ['Kestrel Pictures Pvt Ltd'];
  assert.equal(attributeToVenture('Our revenue in FY2023-24 was ₹8 crore.', names).outcome, 'venture');
  assert.equal(attributeToVenture('Our client Zenith Media Pvt Ltd reported revenue of ₹300 crore.', names).outcome, 'third_party');
  assert.equal(attributeToVenture('Our biggest client earns ₹50 crore a year.', names).outcome, 'uncertain');
  assert.equal(attributeToVenture('Unlike our competitor, whose revenue is ₹40 crore, we are growing.', names).outcome, 'uncertain');
  assert.equal(attributeToVenture('Our subsidiary earned ₹3 crore last year.', names).outcome, 'uncertain');
  assert.equal(attributeToVenture('We supply Orbis, which posted revenue of ₹70 crore.', names).outcome, 'uncertain');
  assert.equal(attributeToVenture('Their revenue was ₹12 crore.', names).outcome, 'uncertain');
  assert.equal(attributeToVenture('Kestrel Pictures Pvt Ltd reported revenue of ₹8 crore.', names).outcome, 'venture');
});

test('Stage 5 verification rechecks the original source text, period, nature and attribution', () => {
  const src = 'We are raising ₹15 crore.\nOur client earned ₹9 crore in FY2023-24.\nWe expect revenue of ₹20 crore next year.';
  const claim = (quote: string, extra: Partial<AcceptedClaim> = {}) => ({
    questionId: 'Q', dataPointIndex: 1, canonicalPath: 'capital_target', fieldLabel: 'x', metric: 'capital_sought', displayValue: quote,
    typedValue: { kind: 'money', amount: 15, scale: 'crore', currency: 'INR', amountInr: 15e7 }, period: null, periodNature: 'Proposed Terms', classification: 'Founder Declared',
    coverage: 'full', confidentialityLevel: 'INVESTOR_POST_CONSENT', evidence: { sourceId: 's', sourceKind: 'pitch_deck', quote, location: 'Line 1' },
    evidenceCheck: { quoteLocated: true, figuresLocated: true, metricTermsLocated: true, semanticallyVerified: false }, reviewStatus: 'Draft', requiresAdminReview: true, ...extra,
  }) as unknown as AcceptedClaim;
  const ctx = { sourceText: new Map([['s', src]]), ventureNames: [], unresolvedPaths: new Set<string>() };
  assert.equal(verifyClaim(claim('We are raising ₹15 crore.'), ctx).verdict, 'verified_against_source');
  assert.equal(verifyClaim(claim('We are raising ₹16 crore.'), ctx).checks.value_source.outcome, 'fail', 'quotation not in the original source');
  const third = verifyClaim(claim('Our client earned ₹9 crore in FY2023-24.', { canonicalPath: 'operating_track_record.annual_financials.revenue_inr', metric: 'revenue' as never, periodNature: 'Historical', period: 'FY2023-24', typedValue: { kind: 'money', amount: 9, scale: 'crore', currency: 'INR', amountInr: 9e7 } as never }), ctx);
  assert.equal(third.verdict, 'requires_review');
  assert.equal(third.checks.entity.outcome, 'unable_to_verify');
  const fwd = verifyClaim(claim('We expect revenue of ₹20 crore next year.', { metric: 'revenue' as never, periodNature: 'Historical', typedValue: { kind: 'money', amount: 20, scale: 'crore', currency: 'INR', amountInr: 20e7 } as never }), ctx);
  assert.equal(fwd.checks.nature.outcome, 'fail', 'a projection is never an actual');
  assert.equal(verifyClaim(claim('We are raising ₹15 crore.'), { ...ctx, unresolvedPaths: new Set(['capital_target']) }).verdict, 'requires_review', 'cross-document conflicts block acceptance');
});

test('extension catalogue: every unsupported destination grouped, nothing claimed as canonical', () => {
  const cat = extensionCatalogue();
  assert.ok(cat.length > 0);
  assert.ok(cat.every((e) => e.extensionKey.startsWith('ext:') && e.occurrences.length > 0));
  const gaps = extensionGapSummary();
  const film = gaps.find((g) => g.templateKey === 'TPL-V2-FILM-40@2')!;
  const cons = gaps.find((g) => g.templateKey === 'TPL-V2-CONST@2')!;
  assert.equal(film.unsupportedDataPoints, 65);
  assert.equal(cons.unsupportedDataPoints, 31);
  assert.equal(film.conditional + film.repeated + film.genuineGaps, film.distinctPaths);
});
