// Founder permissions, Option A: evidence of any specific historical event, retrieved by event id through the
// existing evidence endpoint. Synthetic records, in-memory database, fake shared backend.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { loadConfig } from '../config.ts';
import { AgentStore } from '../db.ts';
import { createHandler } from '../http.ts';
import type { FetchLike } from '../providers/types.ts';
import { evidenceAvailability, NO_EVIDENCE_TEXT } from '../../src/portal/data/founderPermissions.ts';
import type { PermissionEvidence, PermissionHistoryEvent } from '../../src/portal/data/founderPermissions.ts';

const USERS: Record<string, { id: string; role: string }> = { 'tok-admin': { id: 'admin-1', role: 'REVIEWER' }, 'tok-founder': { id: 'f-1', role: 'FOUNDER' } };
const fakeBackend: FetchLike = async (url, init) => {
  const user = USERS[String((init.headers as Record<string, string>).authorization ?? '').replace('Bearer ', '')];
  if (!user) return new Response('{}', { status: 401 });
  if (url.endsWith('/api/auth/me')) return Response.json(user);
  const m = url.match(/\/api\/ventures\/([^/]+)$/);
  if (m) return ['ven-e1', 'ven-e2'].includes(m[1]) ? Response.json({ id: m[1], sector: 'Construction' }) : new Response('{}', { status: 404 });
  return new Response('{}', { status: 500 });
};
const store = new AgentStore(':memory:');
const server = createServer(createHandler({ cfg: loadConfig({ BACKEND_URL: 'http://backend.test', ALLOWED_ORIGIN: 'http://localhost:5174', AI_LIVE_CALLS_ENABLED: 'false' }), store, fetchImpl: fakeBackend }));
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
const post = async (path: string, body: unknown) => {
  const res = await call(path, body);
  assert.equal(res.status, 201, await res.clone().text());
  return (await res.json()) as PermissionHistoryEvent;
};
const evidenceOf = async (v: string, id: string) => {
  const res = await call(`/${v}/permissions/events/${id}/evidence`);
  assert.equal(res.status, 200);
  return (await res.json()) as PermissionEvidence;
};
const founder = { subjectType: 'FOUNDER', subjectName: 'Synthetic Founder', subjectRole: 'Founder', authorityBasis: 'Founder of the venture' };
const docA = createHash('sha256').update('synthetic document A').digest('hex');
const docB = createHash('sha256').update('synthetic document B').digest('hex');
const refs = ['SYN-FORM-A', 'SYN-FORM-B', 'SYN-EMAIL-DECLINE', 'SYN-EMAIL-WITHDRAW', 'SYN-BOARD-RES-1', 'SYN-REP-EMAIL'];

const ev: Record<string, PermissionHistoryEvent> = {};

test('setup: synthetic history with grants, a request, a decline, a withdrawal, two document scopes and a representative', async () => {
  const P = '/ven-e1/permissions';
  ev.requested = await post(P, { ...founder, permissionType: 'DOCUMENT_PROCESSING', status: 'REQUESTED', scopeType: 'VENTURE' });
  ev.grantA = await post(P, { ...founder, permissionType: 'DOCUMENT_PROCESSING', status: 'GRANTED', scopeType: 'DOCUMENT', resourceRef: docA, purpose: 'Process document A', evidenceType: 'SIGNED_FORM', evidenceRef: 'SYN-FORM-A' });
  ev.grantB = await post(P, { ...founder, permissionType: 'DOCUMENT_PROCESSING', status: 'GRANTED', scopeType: 'DOCUMENT', resourceRef: docB, purpose: 'Process document B', evidenceType: 'SIGNED_FORM', evidenceRef: 'SYN-FORM-B' });
  ev.declined = await post(P, { ...founder, permissionType: 'EXTERNAL_RESEARCH', status: 'DECLINED', scopeType: 'VENTURE', evidenceType: 'EMAIL_CONFIRMATION', evidenceRef: 'SYN-EMAIL-DECLINE' });
  ev.declinedNoEvidence = await post(P, { ...founder, permissionType: 'INVESTOR_DISCLOSURE', status: 'DECLINED', scopeType: 'VENTURE', notes: 'Declined verbally in meeting' });
  ev.withdrawA = await post(`/ven-e1/permissions/events/${ev.grantA.id}/withdraw`, { notes: 'Withdrawn in writing', evidenceType: 'EMAIL_CONFIRMATION', evidenceRef: 'SYN-EMAIL-WITHDRAW' });
  ev.rep = await post(P, {
    permissionType: 'INDEPENDENT_VERIFICATION', status: 'GRANTED', scopeType: 'VENTURE', subjectType: 'AUTHORIZED_REPRESENTATIVE', subjectName: 'Synthetic Representative',
    subjectRole: 'Company Secretary', authorityBasis: 'Board resolution (synthetic)', authorityEvidenceRef: 'SYN-BOARD-RES-1', purpose: 'Verify records', evidenceType: 'EMAIL_CONFIRMATION', evidenceRef: 'SYN-REP-EMAIL',
  });
  assert.equal(ev.withdrawA.previousEventId, ev.grantA.id);
});

test('history list: availability indicator per event, no evidence contents', async () => {
  const res = await call('/ven-e1/permissions/history');
  const hist = (await res.json()) as PermissionHistoryEvent[];
  const text = JSON.stringify(hist);
  for (const r of refs) assert.ok(!text.includes(r), `history must not contain ${r}`);
  assert.ok(hist.every((h) => !('evidenceRef' in h) && !('authorityEvidenceRef' in h)));
  const by = Object.fromEntries(hist.map((h) => [h.id, h]));
  assert.deepEqual(
    [ev.requested, ev.grantA, ev.grantB, ev.declined, ev.declinedNoEvidence, ev.withdrawA, ev.rep].map((e) => evidenceAvailability(by[e.id])),
    [NO_EVIDENCE_TEXT, 'Evidence recorded', 'Evidence recorded', 'Evidence recorded', NO_EVIDENCE_TEXT, 'Evidence recorded', 'Evidence recorded'],
  );
  const summary = JSON.stringify(await (await call('/ven-e1/permissions')).json());
  for (const r of refs) assert.ok(!summary.includes(r), `summary must not contain ${r}`);
});

test('exact-event evidence: previous grant after withdrawal, withdrawal, decline, each document scope, representative', async () => {
  assert.equal((await evidenceOf('ven-e1', ev.grantA.id)).evidenceRef, 'SYN-FORM-A', 'withdrawn grant keeps its evidence');
  assert.equal((await evidenceOf('ven-e1', ev.withdrawA.id)).evidenceRef, 'SYN-EMAIL-WITHDRAW');
  assert.equal((await evidenceOf('ven-e1', ev.grantB.id)).evidenceRef, 'SYN-FORM-B', 'other document scope keeps its own evidence');
  const d = await evidenceOf('ven-e1', ev.declined.id);
  assert.deepEqual([d.evidenceType, d.evidenceRef], ['EMAIL_CONFIRMATION', 'SYN-EMAIL-DECLINE']);
  const r = await evidenceOf('ven-e1', ev.rep.id);
  assert.deepEqual([r.subjectType, r.authorityEvidenceRef, r.evidenceRef], ['AUTHORIZED_REPRESENTATIVE', 'SYN-BOARD-RES-1', 'SYN-REP-EMAIL']);
});

test('events without evidence return null references (UI shows "No evidence recorded")', async () => {
  for (const id of [ev.requested.id, ev.declinedNoEvidence.id]) {
    const e = await evidenceOf('ven-e1', id);
    assert.deepEqual([e.evidenceType, e.evidenceRef, e.authorityEvidenceRef], [null, null, null]);
  }
});

test('isolation, authorization and failed requests', async () => {
  const id = ev.grantA.id;
  assert.equal((await call(`/ven-e2/permissions/events/${id}/evidence`)).status, 404, 'other venture');
  assert.equal((await call(`/ven-e1/permissions/events/${id}/evidence`, undefined, 'tok-founder')).status, 403);
  assert.equal((await call(`/ven-e1/permissions/events/${id}/evidence`, undefined, '')).status, 401);
  assert.equal((await call(`/ven-e1/permissions/events/${id}/evidence`, undefined, 'tok-unknown')).status, 401);
  assert.equal((await call('/ven-zzz/permissions/events/00000000-0000-0000-0000-000000000000/evidence')).status, 404, 'unknown venture');
  const missing = await call('/ven-e1/permissions/events/00000000-0000-0000-0000-000000000000/evidence');
  assert.equal(missing.status, 404);
  assert.match(((await missing.json()) as { error: string }).error, /not found for this venture/);
  assert.equal((await call('/ven-e1/permissions/events/not-an-id/evidence')).status, 404);
  assert.equal((await call(`/ven-e1/permissions/events/${id}/evidence`, { any: 'body' })).status, 404, 'evidence is read-only (no POST)');
});

test('history integrity: viewing evidence never changes events; only successful views are audited', async () => {
  const snapshot = () => JSON.stringify(store.db.prepare('SELECT * FROM founder_permission_events ORDER BY seq').all());
  const views = () => store.history('ven-e1').filter((a) => a.action === 'permission.evidence.view');
  const before = snapshot();
  const viewsBefore = views().length;
  await evidenceOf('ven-e1', ev.grantB.id);
  await call(`/ven-e2/permissions/events/${ev.grantB.id}/evidence`);
  await call(`/ven-e1/permissions/events/${ev.grantB.id}/evidence`, undefined, 'tok-founder');
  assert.equal(snapshot(), before, 'events unchanged');
  assert.equal(views().length, viewsBefore + 1, 'one audited view; failed requests add none');
  assert.equal(views().at(-1)!.entity_id, ev.grantB.id);
  assert.equal(store.history('ven-e2').length, 0, 'nothing recorded against the other venture');
  assert.throws(() => store.db.prepare("UPDATE founder_permission_events SET evidence_ref = 'x'").run(), /append-only/);
  assert.throws(() => store.db.prepare('DELETE FROM founder_permission_events').run(), /append-only/);
  assert.equal(snapshot(), before);
});
