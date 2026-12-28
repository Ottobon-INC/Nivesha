// Founder Intelligence HTTP routes: reviewer authorization, venture isolation, pilot vs production, no live calls.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { loadConfig } from '../config.ts';
import { AgentStore } from '../db.ts';
import { createHandler } from '../http.ts';
import type { FetchLike } from '../providers/types.ts';
import { blankOutput, CONST_TRANSCRIPT, fact, fakeGateway, grantProcessing, samplePptx, setPoint } from './fixtures/fiFixtures.ts';

const USERS: Record<string, { id: string; role: string }> = { 'tok-admin': { id: 'admin-1', role: 'REVIEWER' }, 'tok-founder': { id: 'f-1', role: 'FOUNDER' } };
const SECTORS: Record<string, string> = { 'ven-c': 'Construction', 'ven-m': 'Manufacturing', 'ven-x': 'Pottery' };
const fakeBackend: FetchLike = async (url, init) => {
  const user = USERS[String((init.headers as Record<string, string>).authorization ?? '').replace('Bearer ', '')];
  if (!user) return new Response('{}', { status: 401 });
  if (url.endsWith('/api/auth/me')) return Response.json(user);
  const m = url.match(/\/api\/ventures\/([^/]+)$/);
  if (m) return SECTORS[m[1]] ? Response.json({ id: m[1], sector: SECTORS[m[1]] }) : new Response('{}', { status: 404 });
  return new Response('{}', { status: 500 });
};

let model: unknown = {};
const gateway = { generateJson: (req: Parameters<ReturnType<typeof fakeGateway>['generateJson']>[0]) => fakeGateway(model).generateJson(req) };
const store = new AgentStore(':memory:');
for (const v of ['ven-c', 'ven-m', 'ven-x']) grantProcessing(store, v);
const cfg = loadConfig({ BACKEND_URL: 'http://backend.test', ALLOWED_ORIGIN: 'http://localhost:5174', AI_LIVE_CALLS_ENABLED: 'false' });
const servers = [createServer(createHandler({ cfg, store, fetchImpl: fakeBackend, gateway })), createServer(createHandler({ cfg, store, fetchImpl: fakeBackend }))];
let base = '';
let baseDefault = '';

before(async () => {
  for (const s of servers) await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(servers[0].address() as AddressInfo).port}/agent-api`;
  baseDefault = `http://127.0.0.1:${(servers[1].address() as AddressInfo).port}/agent-api`;
});
after(() => {
  servers.forEach((s) => s.close());
  store.close();
});

const call = (path: string, init: { method?: string; token?: string; body?: unknown } = {}, root = base) =>
  fetch(`${root}${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: { ...(init.token ? { authorization: `Bearer ${init.token}` } : {}), ...(init.body ? { 'content-type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
const admin = { token: 'tok-admin' };

test('document upload: PPTX ingested with slide units; unsupported format 415; founders 403', async () => {
  const doc = { fileName: 'deck.pptx', kind: 'pitch_deck', confidentialityLevel: 'INVESTOR_POST_CONSENT', contentBase64: samplePptx().toString('base64') };
  const res = await call('/ventures/ven-c/documents', { ...admin, body: doc });
  assert.equal(res.status, 201);
  const body = (await res.json()) as { format: string; units: unknown[]; visualAttachments: number; text?: string };
  assert.equal(body.format, 'pptx');
  assert.equal(body.units.length, 2);
  assert.equal(body.visualAttachments, 1);
  assert.ok(!('text' in body));
  assert.equal((await call('/ventures/ven-c/documents', { ...admin, body: { ...doc, fileName: 'a.doc', contentBase64: 'AAAA' } })).status, 415);
  assert.equal((await call('/ventures/ven-c/documents', { token: 'tok-founder', body: doc })).status, 403);
});

test('without approval the default gateway refuses to call any AI provider (503)', async () => {
  const res = await call('/ventures/ven-c/founder-intelligence/run', { ...admin, body: { mode: 'pilot' } }, baseDefault);
  assert.equal(res.status, 503);
});

test('pilot run on staged Manufacturing-40 is returned but never persisted', async () => {
  const s = await (await call('/ventures/ven-m/sources', { ...admin, body: { kind: 'meeting_transcript', transcriptOrigin: 'MANUAL_NOTES', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 'm.txt', text: 'We manufacture steel brackets for automotive customers.' } })).json() as { id: string };
  model = blankOutput('ven-m', 'MFG40');
  const res = await call('/ventures/ven-m/founder-intelligence/run', { ...admin, body: { mode: 'pilot', sourceIds: [s.id] } });
  const body = (await res.json()) as { persisted: boolean; templateKey: string; templateStatus: string; output: { answers: unknown[] } };
  assert.equal(res.status, 200);
  assert.deepEqual([body.persisted, body.templateKey, body.templateStatus, body.output.answers.length], [false, 'TPL-V2-MFG-40@1', 'staged', 40]);
  const fi = (await (await call('/ventures/ven-m/founder-intelligence', admin)).json()) as { latest: unknown };
  assert.equal(fi.latest, null);
  assert.ok(((await (await call('/ventures/ven-m/history', admin)).json()) as Array<{ action: string }>).some((h) => h.action === 'fi.pilot'));
});

test('production run persists Admin-only record, research, consent; isolated per venture; corrections and consent recorded', async () => {
  const s = await (await call('/ventures/ven-c/sources', { ...admin, body: { kind: 'meeting_transcript', transcriptOrigin: 'MANUAL_NOTES', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 'c.txt', text: CONST_TRANSCRIPT } })).json() as { id: string };
  const out = blankOutput('ven-c', 'CONST');
  out.facts.push(fact('F1', s.id, 8, 'Our ongoing projects are worth about ₹45 crore in total.'));
  setPoint(out, 12, 1, 'provided', ['F1']);
  model = out;
  const res = await call('/ventures/ven-c/founder-intelligence/run', { ...admin, body: { mode: 'production', sourceIds: [s.id] } });
  const body = (await res.json()) as { persisted: boolean; saved: { internalFacts: string[]; consentState: string; runId: string } };
  assert.equal(res.status, 201);
  assert.ok(body.persisted && body.saved.internalFacts.length === 1 && body.saved.consentState === 'not_stated');

  const fi = (await (await call('/ventures/ven-c/founder-intelligence', admin)).json()) as { latest: { runId: string }; research: Array<{ status: string }>; consentHistory: unknown[] };
  assert.equal(fi.latest.runId, body.saved.runId);
  assert.ok(fi.research.length >= 4 && fi.research.every((t) => t.status === 'pending'));
  assert.equal(((await (await call('/ventures/ven-m/founder-intelligence', admin)).json()) as { latest: unknown }).latest, null);
  assert.equal((await call('/ventures/ven-c/founder-intelligence', { token: 'tok-founder' })).status, 403);

  assert.equal((await call('/ventures/ven-c/consent', { ...admin, body: { state: 'granted', note: 'Signed letter on file' } })).status, 201);
  assert.equal((await call('/ventures/ven-c/consent', { ...admin, body: { state: 'declared_willing_unconfirmed', note: 'x' } })).status, 400);
  assert.equal((await call('/ventures/ven-c/corrections', { ...admin, body: { targetType: 'fi_fact', targetId: `${body.saved.runId}:F1`, correctedValue: '₹44 crore', reason: 'Founder clarified' } })).status, 201);
  assert.equal((await call('/ventures/ven-m/corrections', { ...admin, body: { targetType: 'fi_fact', targetId: `${body.saved.runId}:F1`, correctedValue: 'x', reason: 'y' } })).status, 404);
  assert.equal((await call('/ventures/ven-c/conflicts/00000000-0000-0000-0000-000000000000/resolve', { ...admin, body: { note: 'n' } })).status, 404);
});

test('mismatched model venture ID is never persisted; unmatched industry keeps all facts unmapped', async () => {
  model = blankOutput('ven-other', 'CONST');
  const res = await call('/ventures/ven-c/founder-intelligence/run', { ...admin, body: { mode: 'production' } });
  assert.equal(((await res.json()) as { persisted: boolean }).persisted, false);
  await call('/ventures/ven-x/sources', { ...admin, body: { kind: 'meeting_transcript', transcriptOrigin: 'MANUAL_NOTES', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 'x.txt', text: 'We make clay pots.' } });
  model = blankOutput('ven-x', null);
  const r2 = (await (await call('/ventures/ven-x/founder-intelligence/run', { ...admin, body: { mode: 'production' } })).json()) as { templateKey: null; output: { answers: unknown[] } };
  assert.equal(r2.templateKey, null);
  assert.equal(r2.output.answers.length, 0);
});

test('mapping-gap report requires a reviewer and lists unsupported Construction fields', async () => {
  assert.equal((await call('/templates/mapping-gaps')).status, 401);
  const list = (await (await call('/templates/mapping-gaps', admin)).json()) as Array<{ key: string; totalUnsupported: number }>;
  assert.ok(list.find((r) => r.key === 'TPL-V2-CONST@2')!.totalUnsupported > 0);
  assert.equal(list.find((r) => r.key === 'TPL-V2-MFG-40@1')!.totalUnsupported, 0);
});
