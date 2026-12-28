// Founder permissions (Phase 1): six independent types, append-only history, scope resolution, evidence rules,
// server enforcement on document ingestion and Founder Intelligence, isolation. Synthetic records, in-memory DBs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { loadConfig } from '../config.ts';
import { AgentStore } from '../db.ts';
import { createHandler } from '../http.ts';
import type { FetchLike } from '../providers/types.ts';
import { PERMISSION_TYPES, panelRows } from '../../src/portal/data/founderPermissions.ts';
import { blankOutput, fakeGateway } from './fixtures/fiFixtures.ts';

const V = 'ven-p';
const sha = (t: string) => createHash('sha256').update(t).digest('hex');
const grant = (over: Record<string, unknown> = {}) => ({
  permissionType: 'DOCUMENT_PROCESSING', status: 'GRANTED', scopeType: 'VENTURE', subjectType: 'FOUNDER', subjectName: 'Test Founder',
  subjectRole: 'Founder', authorityBasis: 'Founder of the venture', purpose: 'Process submitted materials', evidenceType: 'SIGNED_FORM',
  evidenceRef: 'TEST-FORM-001', ...over,
});
/** Store with a controllable clock so expiry can be tested without waiting. */
function clockStore(start = '2026-12-01T10:00:00.000Z') {
  let t = Date.parse(start);
  const store = new AgentStore(':memory:', () => new Date(t).toISOString());
  return { store, advance: (ms: number) => { t += ms; }, iso: (offsetMs = 0) => new Date(t + offsetMs).toISOString() };
}
const DAY = 86_400_000;

test('default is Not Requested for all six types; the six types are independent', () => {
  const { store } = clockStore();
  const p = store.permissions;
  assert.deepEqual(p.effective(V).permissions.map((x) => [x.type, x.scopes.length]), PERMISSION_TYPES.map((t) => [t, 0]));
  for (const t of PERMISSION_TYPES) assert.equal(p.check(V, t, t === 'MEETING_RECORDING' ? 'MTG-1' : t === 'SUMMARY_APPROVAL' ? 'v1' : undefined).state, 'NOT_REQUESTED');
  for (const type of ['INDEPENDENT_VERIFICATION', 'EXTERNAL_RESEARCH', 'INVESTOR_DISCLOSURE', 'DOCUMENT_PROCESSING'] as const) p.record(V, grant({ permissionType: type }), 'admin-1');
  assert.equal(p.check(V, 'MEETING_RECORDING', 'MTG-1').allowed, false, 'other grants never authorize recording');
  assert.equal(p.check(V, 'SUMMARY_APPROVAL', 'v1').allowed, false, 'other grants never authorize summary approval');
  p.record(V, grant({ permissionType: 'EXTERNAL_RESEARCH', status: 'DECLINED', purpose: undefined, evidenceRef: 'EMAIL-2', evidenceType: 'EMAIL_CONFIRMATION' }), 'admin-1');
  assert.equal(p.check(V, 'EXTERNAL_RESEARCH').allowed, false);
  assert.equal(p.check(V, 'INDEPENDENT_VERIFICATION').allowed, true, 'declining research does not affect verification');
  store.close();
});

test('grant, decline, request, withdrawal; history is append-only and linked', () => {
  const { store } = clockStore();
  const p = store.permissions;
  const r = p.record(V, grant({ status: 'REQUESTED', purpose: undefined, evidenceType: undefined, evidenceRef: undefined }), 'admin-1');
  assert.equal(p.check(V, 'DOCUMENT_PROCESSING').state, 'REQUESTED');
  assert.equal(p.check(V, 'DOCUMENT_PROCESSING').allowed, false);
  const g = p.record(V, grant(), 'admin-1');
  assert.equal(g.previousEventId, r.id);
  assert.equal(p.check(V, 'DOCUMENT_PROCESSING').allowed, true);
  assert.throws(() => p.withdraw(V, g.id, {}, 'admin-1'), /evidence reference or notes/);
  const w = p.withdraw(V, g.id, { notes: 'Founder withdrew by phone; confirmation email requested' }, 'admin-1');
  assert.deepEqual([w.status, w.previousEventId, w.subjectName, Boolean(w.withdrawnAt)], ['WITHDRAWN', g.id, 'Test Founder', true]);
  assert.equal(p.check(V, 'DOCUMENT_PROCESSING').state, 'WITHDRAWN');
  assert.throws(() => p.withdraw(V, g.id, { notes: 'again' }, 'admin-1'), /changed since it was loaded/);
  assert.equal(p.history(V).length, 3);
  assert.throws(() => store.db.prepare("UPDATE founder_permission_events SET status = 'GRANTED'").run(), /append-only/);
  assert.throws(() => store.db.prepare('DELETE FROM founder_permission_events').run(), /append-only/);
  assert.equal(p.history(V).length, 3);
  assert.ok(store.history(V).filter((a) => a.action === 'permission.record').length === 3, 'every event audited');
  store.close();
});

test('expiry: an expired grant denies and never revives an earlier grant; decline/withdrawal never revive', () => {
  const { store, advance, iso } = clockStore();
  const p = store.permissions;
  p.record(V, grant(), 'admin-1'); // open-ended grant
  p.record(V, grant({ expiresAt: iso(DAY) }), 'admin-1'); // later grant with expiry
  assert.equal(p.check(V, 'DOCUMENT_PROCESSING').allowed, true);
  advance(2 * DAY);
  const c = p.check(V, 'DOCUMENT_PROCESSING');
  assert.deepEqual([c.allowed, c.state], [false, 'EXPIRED'], 'the older open-ended grant is not revived');
  assert.equal(p.effective(V).permissions.find((x) => x.type === 'DOCUMENT_PROCESSING')!.scopes[0].state, 'EXPIRED');
  assert.throws(() => p.record(V, grant({ expiresAt: iso(-1000) }), 'admin-1'), /in the future/);
  assert.throws(() => p.record(V, grant({ status: 'DECLINED', expiresAt: iso(DAY) }), 'admin-1'), /only a grant/);
  assert.throws(() => p.record(V, grant({ effectiveAt: iso(DAY) }), 'admin-1'), /cannot be in the future/);
  store.close();
});

test('scope restrictions; document-specific and summary-version-specific authorization', () => {
  const { store } = clockStore();
  const p = store.permissions;
  assert.throws(() => p.record(V, grant({ permissionType: 'MEETING_RECORDING' }), 'admin-1'), /only be recorded for: MEETING/);
  assert.throws(() => p.record(V, grant({ permissionType: 'SUMMARY_APPROVAL' }), 'admin-1'), /SUMMARY_VERSION/);
  assert.throws(() => p.record(V, grant({ permissionType: 'EXTERNAL_RESEARCH', scopeType: 'DOCUMENT', resourceRef: sha('x') }), 'admin-1'), /only be recorded for: VENTURE/);
  assert.throws(() => p.record(V, grant({ scopeType: 'DOCUMENT', resourceRef: 'deck.pdf' }), 'admin-1'), /SHA-256/);
  assert.throws(() => p.record(V, grant({ resourceRef: sha('x') }), 'admin-1'), /must be empty/);

  const docA = sha('doc A'), docB = sha('doc B');
  p.record(V, grant({ scopeType: 'DOCUMENT', resourceRef: docA }), 'admin-1');
  assert.equal(p.check(V, 'DOCUMENT_PROCESSING', docA).allowed, true);
  assert.equal(p.check(V, 'DOCUMENT_PROCESSING', docB).allowed, false, 'a document grant covers only that document');
  assert.equal(p.check(V, 'DOCUMENT_PROCESSING').allowed, false, 'a document grant is not a venture grant');
  // venture-wide decline after the document grant overrides it; a later document grant overrides the decline for that document
  p.record(V, grant({ status: 'DECLINED', purpose: undefined, evidenceRef: 'EMAIL-9', evidenceType: 'EMAIL_CONFIRMATION' }), 'admin-1');
  assert.equal(p.check(V, 'DOCUMENT_PROCESSING', docA).allowed, false);
  p.record(V, grant({ scopeType: 'DOCUMENT', resourceRef: docA, evidenceRef: 'FORM-2' }), 'admin-1');
  assert.equal(p.check(V, 'DOCUMENT_PROCESSING', docA).allowed, true);
  assert.equal(p.check(V, 'DOCUMENT_PROCESSING', docB).allowed, false);
  // a specific decline beats a venture grant
  const { store: s2 } = clockStore();
  s2.permissions.record(V, grant(), 'admin-1');
  s2.permissions.record(V, grant({ scopeType: 'DOCUMENT', resourceRef: docB, status: 'DECLINED', purpose: undefined, evidenceRef: 'EMAIL-3', evidenceType: 'EMAIL_CONFIRMATION' }), 'admin-1');
  assert.equal(s2.permissions.check(V, 'DOCUMENT_PROCESSING', docB).allowed, false);
  assert.equal(s2.permissions.check(V, 'DOCUMENT_PROCESSING', docA).allowed, true);

  p.record(V, grant({ permissionType: 'SUMMARY_APPROVAL', scopeType: 'SUMMARY_VERSION', resourceRef: 'v3', purpose: 'Approve business summary version 3' }), 'admin-1');
  assert.equal(p.check(V, 'SUMMARY_APPROVAL', 'v3').allowed, true);
  assert.equal(p.check(V, 'SUMMARY_APPROVAL', 'v4').allowed, false, 'approval is version-specific');
  assert.equal(p.check(V, 'SUMMARY_APPROVAL').allowed, false);
  store.close();
  s2.close();
});

test('representatives need explicit authority and evidence; grants need evidence; recording cannot authorize itself', () => {
  const { store } = clockStore();
  const p = store.permissions;
  const rep = { subjectType: 'AUTHORIZED_REPRESENTATIVE', subjectName: 'Test Representative', subjectRole: 'Director' };
  assert.throws(() => p.record(V, grant({ ...rep, authorityBasis: 'Board resolution dated 2026-11-01' }), 'admin-1'), /authorityEvidenceRef is required/);
  for (const title of ['Director', 'Managing Director', 'The MD', 'employee', 'Presenter']) {
    assert.throws(() => p.record(V, grant({ ...rep, authorityBasis: title, authorityEvidenceRef: 'BR-1' }), 'admin-1'), /title alone is not authority/, title);
  }
  const ok = p.record(V, grant({ ...rep, authorityBasis: 'Board resolution dated 2026-11-01', authorityEvidenceRef: 'BR-2026-11-01' }), 'admin-1');
  assert.equal(ok.subjectType, 'AUTHORIZED_REPRESENTATIVE');
  assert.throws(() => p.record(V, grant({ evidenceRef: undefined }), 'admin-1'), /requires the evidence/);
  assert.throws(() => p.record(V, grant({ evidenceType: undefined }), 'admin-1'), /requires the evidence/);
  assert.throws(() => p.record(V, grant({ purpose: undefined }), 'admin-1'), /purpose is required/);
  assert.throws(() => p.record(V, grant({ subjectName: '' }), 'admin-1'), /subjectName is required/);
  assert.throws(() => p.record(V, grant({ permissionType: 'MEETING_RECORDING', scopeType: 'MEETING', resourceRef: 'MTG-1', evidenceType: 'RECORDED_STATEMENT' }), 'admin-1'), /cannot authorize itself/);
  assert.throws(() => p.record(V, grant({ evidenceType: 'EXISTING_CONSENT_RECORD', evidenceRef: 'made-up' }), 'admin-1'), /Admin-recorded consent record/);
  const consentId = store.recordConsent(V, 'granted', 'Signed letter on file', 'admin-1');
  assert.equal(p.record(V, grant({ evidenceType: 'EXISTING_CONSENT_RECORD', evidenceRef: consentId }), 'admin-1').status, 'GRANTED');
  assert.throws(() => p.record('ven-other', grant({ evidenceType: 'EXISTING_CONSENT_RECORD', evidenceRef: consentId }), 'admin-1'), /consent record of this venture/);
  store.close();
});

test('no inferred permission: consent records, sources, FI runs and Admin approval grant nothing', () => {
  const { store } = clockStore();
  store.recordConsent(V, 'granted', 'General consent letter', 'admin-1');
  store.addSource({ ventureId: V, kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 'd.txt', text: 'We consent to everything.' }, 'admin-1');
  for (const t of PERMISSION_TYPES) {
    const c = store.permissions.check(V, t, t === 'MEETING_RECORDING' ? 'MTG-1' : t === 'SUMMARY_APPROVAL' ? 'v1' : undefined);
    assert.equal(c.allowed, false, t);
  }
  assert.equal(store.permissions.history(V).length, 0);
  // consent_events were not converted
  assert.equal((store.db.prepare('SELECT COUNT(*) AS n FROM consent_events WHERE venture_id = ?').get(V) as { n: number }).n, 1);
  store.close();
});

test('recorded transcripts need recording permission in effect at recording time; manual notes do not', () => {
  const { store, iso } = clockStore();
  const p = store.permissions;
  p.record(V, grant(), 'admin-1');
  const h = sha('transcript');
  assert.throws(() => p.authorizeSource(V, h, { required: true }), /transcriptOrigin/);
  assert.equal(p.authorizeSource(V, h, { required: true, origin: 'MANUAL_NOTES' }).recordingEventId, null);
  assert.throws(() => p.authorizeSource(V, h, { required: true, origin: 'RECORDING', meetingId: 'MTG-1', recordedAt: iso(-1000) }), /Meeting recording permission has not been granted/);
  p.record(V, grant({ permissionType: 'MEETING_RECORDING', scopeType: 'MEETING', resourceRef: 'MTG-1', purpose: 'Record the founder meeting', evidenceType: 'EMAIL_CONFIRMATION', evidenceRef: 'EMAIL-REC-1' }), 'admin-1');
  assert.throws(() => p.authorizeSource(V, h, { required: true, origin: 'RECORDING', meetingId: 'MTG-1', recordedAt: iso(-DAY) }), /not in effect when the recording was made/);
  assert.ok(p.authorizeSource(V, h, { required: true, origin: 'RECORDING', meetingId: 'MTG-1', recordedAt: iso(0) }).recordingEventId);
  assert.throws(() => p.authorizeSource(V, h, { required: true, origin: 'RECORDING', meetingId: 'MTG-2', recordedAt: iso(0) }), /not been granted/, 'permission is per meeting');
  store.close();
});

test('due-diligence prerequisites are reusable checks only; nothing runs automatically', () => {
  const { store } = clockStore();
  const p = store.permissions;
  assert.deepEqual(p.dueDiligencePrerequisites(V, null).missing.map((m) => m.type), ['SUMMARY_APPROVAL', 'INDEPENDENT_VERIFICATION', 'EXTERNAL_RESEARCH']);
  p.record(V, grant({ permissionType: 'INDEPENDENT_VERIFICATION' }), 'admin-1');
  p.record(V, grant({ permissionType: 'EXTERNAL_RESEARCH' }), 'admin-1');
  p.record(V, grant({ permissionType: 'SUMMARY_APPROVAL', scopeType: 'SUMMARY_VERSION', resourceRef: 'v2' }), 'admin-1');
  assert.equal(p.dueDiligencePrerequisites(V, 'v2').ready, true);
  assert.equal(p.dueDiligencePrerequisites(V, 'v3').ready, false);
  assert.equal((store.db.prepare('SELECT COUNT(*) AS n FROM research_tasks').get() as { n: number }).n, 0, 'granting research permission creates no research');
  store.close();
});

test('panel rows: unavailable service never shows Granted; no data shows Not requested', () => {
  assert.ok(panelRows({ ok: false }).every((r) => r.status === 'UNAVAILABLE' && r.latest === null));
  const empty = panelRows({ ok: true, data: { ventureId: V, asOf: '', permissions: PERMISSION_TYPES.map((type) => ({ type, scopes: [] })) } });
  assert.deepEqual(empty.map((r) => r.status), PERMISSION_TYPES.map(() => 'NOT_REQUESTED'));
});

// ---------------- HTTP ----------------
const USERS: Record<string, { id: string; role: string }> = { 'tok-admin': { id: 'admin-1', role: 'REVIEWER' }, 'tok-founder': { id: 'f-1', role: 'FOUNDER' } };
const backendCalls: string[] = [];
const fakeBackend: FetchLike = async (url, init) => {
  backendCalls.push(url);
  const user = USERS[String((init.headers as Record<string, string>).authorization ?? '').replace('Bearer ', '')];
  if (!user) return new Response('{}', { status: 401 });
  if (url.endsWith('/api/auth/me')) return Response.json(user);
  const m = url.match(/\/api\/ventures\/([^/]+)$/);
  if (m) return ['ven-p', 'ven-q'].includes(m[1]) ? Response.json({ id: m[1], sector: 'Construction' }) : new Response('{}', { status: 404 });
  return new Response('{}', { status: 500 });
};
let model: unknown = {};
let gatewayCalls = 0;
const gateway = { generateJson: (req: Parameters<ReturnType<typeof fakeGateway>['generateJson']>[0]) => { gatewayCalls++; return fakeGateway(model).generateJson(req); } };
const store = new AgentStore(':memory:');
const server = createServer(createHandler({ cfg: loadConfig({ BACKEND_URL: 'http://backend.test', ALLOWED_ORIGIN: 'http://localhost:5174', AI_LIVE_CALLS_ENABLED: 'false' }), store, fetchImpl: fakeBackend, gateway }));
let base = '';
before(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/agent-api/ventures`;
});
after(() => {
  server.close();
  store.close();
});
const call = (path: string, body?: unknown, token = 'tok-admin') =>
  fetch(`${base}${path}`, { method: body ? 'POST' : 'GET', headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
const TEXT = 'Synthetic note: the venture builds small residential projects.';
const src = { kind: 'founder_document', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 'n.txt', text: TEXT };

test('HTTP: document ingestion and FI processing blocked without permission, allowed with it, re-checked after withdrawal', async () => {
  assert.equal((await call('/ven-p/sources', src)).status, 403);
  const docBody = { fileName: 'n.txt', kind: 'founder_document', confidentialityLevel: 'INVESTOR_POST_CONSENT', contentBase64: Buffer.from(TEXT).toString('base64') };
  const blocked = await call('/ven-p/documents', docBody);
  assert.equal(blocked.status, 403);
  assert.match(((await blocked.json()) as { error: string }).error, /Document processing permission has not been granted/);
  assert.equal(((await (await call('/ven-p/sources')).json()) as unknown[]).length, 0, 'nothing stored');
  assert.equal((await call('/ven-p/founder-intelligence/run', { mode: 'pilot' })).status, 403);
  assert.equal(gatewayCalls, 0);

  // document-specific grant for exactly these bytes
  const g = await call('/ven-p/permissions', grant({ scopeType: 'DOCUMENT', resourceRef: sha(TEXT) }));
  assert.equal(g.status, 201);
  const grantEvent = (await g.json()) as { id: string; recordedBy: string; hasEvidence: boolean; evidenceRef?: string };
  assert.deepEqual([grantEvent.recordedBy, grantEvent.hasEvidence, 'evidenceRef' in grantEvent], ['admin-1', true, false]);
  const up = await call('/ven-p/documents', docBody);
  assert.equal(up.status, 201);
  const srcId = ((await up.json()) as { id: string }).id;
  assert.equal((await call('/ven-p/sources', { ...src, text: 'Different synthetic text.' })).status, 403, 'other content not covered');
  assert.equal((await call('/ven-p/sources', { ...src, kind: 'meeting_transcript', text: 'Synthetic transcript.' })).status, 400, 'transcript origin required');

  model = blankOutput('ven-p', 'CONST');
  assert.equal((await call('/ven-p/founder-intelligence/run', { mode: 'pilot', sourceIds: [srcId] })).status, 200);
  assert.equal(gatewayCalls, 1);
  assert.equal((await call(`/ven-p/permissions/events/${grantEvent.id}/withdraw`, { notes: 'Founder withdrew in writing', evidenceType: 'EMAIL_CONFIRMATION', evidenceRef: 'EMAIL-W1' })).status, 201);
  assert.equal((await call('/ven-p/founder-intelligence/run', { mode: 'pilot', sourceIds: [srcId] })).status, 403, 'withdrawal blocks further processing');
  assert.equal(gatewayCalls, 1);
});

test('HTTP: effective states, history, evidence access, validation and isolation', async () => {
  const eff = (await (await call('/ven-p/permissions')).json()) as { permissions: Array<{ type: string; scopes: Array<{ state: string; evidenceRef?: string }> }> };
  assert.equal(eff.permissions.length, 6);
  assert.deepEqual(eff.permissions.find((x) => x.type === 'DOCUMENT_PROCESSING')!.scopes.map((s) => s.state), ['WITHDRAWN']);
  assert.ok(!JSON.stringify(eff).includes('TEST-FORM-001'), 'evidence references are not in the summary');
  const hist = (await (await call('/ven-p/permissions/history?type=DOCUMENT_PROCESSING')).json()) as Array<{ id: string; status: string }>;
  assert.deepEqual(hist.map((h) => h.status), ['GRANTED', 'WITHDRAWN']);
  assert.ok(!JSON.stringify(hist).includes('TEST-FORM-001'));
  assert.equal((await call('/ven-p/permissions/history?type=BOGUS')).status, 400);
  const ev = (await (await call(`/ven-p/permissions/events/${hist[0].id}/evidence`)).json()) as { evidenceRef: string };
  assert.equal(ev.evidenceRef, 'TEST-FORM-001');

  // isolation and authorization
  assert.equal((await call(`/ven-q/permissions/events/${hist[0].id}/evidence`)).status, 404, 'other venture cannot read evidence');
  assert.equal((await call(`/ven-q/permissions/events/${hist[0].id}/withdraw`, { notes: 'x' })).status, 404);
  assert.ok(((await (await call('/ven-q/permissions')).json()) as { permissions: Array<{ scopes: unknown[] }> }).permissions.every((x) => x.scopes.length === 0));
  assert.equal((await call(`/ven-p/permissions/events/${hist[0].id}/evidence`, undefined, 'tok-founder')).status, 403);
  assert.equal((await call('/ven-p/permissions', undefined, 'tok-founder')).status, 403);
  assert.equal((await call('/ven-p/permissions', grant(), 'tok-founder')).status, 403);
  assert.equal((await call('/ven-p/permissions', undefined, '')).status, 401);
  assert.equal((await call('/ven-zzz/permissions')).status, 404);

  // validation and server-side identity/timestamps
  assert.equal((await call('/ven-p/permissions', grant({ evidenceRef: undefined }))).status, 400);
  assert.equal((await call('/ven-p/permissions', grant({ permissionType: 'ALL' }))).status, 400);
  const forged = (await (await call('/ven-p/permissions', grant({ permissionType: 'INVESTOR_DISCLOSURE', recordedBy: 'someone-else', recordedAt: '2000-01-01T00:00:00Z' }))).json()) as { recordedBy: string; recordedAt: string };
  assert.equal(forged.recordedBy, 'admin-1');
  assert.notEqual(forged.recordedAt, '2000-01-01T00:00:00Z');
  assert.ok(backendCalls.every((u) => u.startsWith('http://backend.test/api/')), 'no external research or other outbound calls');
});

test('HTTP: approved records stay protected when permissions change', async () => {
  const v = 'ven-q';
  await call(`/${v}/permissions`, grant());
  const up = await call(`/${v}/sources`, { ...src, text: 'Synthetic: we are looking to raise ₹12 crore in total.' });
  assert.equal(up.status, 201);
  // a synthetic approved draft for this venture
  store.db.prepare(`INSERT INTO drafts VALUES ('d-approved', ?, NULL, 'TPL', 'Q1', 1, 'funding.amount_sought', NULL, NULL, 'current', '₹12 crore', '{}', 'k',
    'founder_declared', 'core', 'INVESTOR_POST_CONSENT', 'Approved', NULL, NULL, 'admin-1', '2026-12-01T00:00:00Z', 'admin-1', '2026-12-01T00:00:00Z')`).run(v);
  const before = JSON.stringify(await (await call(`/${v}/drafts`)).json());
  const hist = (await (await call(`/${v}/permissions/history`)).json()) as Array<{ id: string }>;
  assert.equal((await call(`/${v}/permissions/events/${hist[0].id}/withdraw`, { notes: 'Withdrawn' })).status, 201);
  assert.equal(JSON.stringify(await (await call(`/${v}/drafts`)).json()), before, 'permission changes never touch drafts or approvals');
  assert.throws(() => store.db.prepare("UPDATE drafts SET display_value = 'x' WHERE id = 'd-approved'").run(), /immutable/);
});
