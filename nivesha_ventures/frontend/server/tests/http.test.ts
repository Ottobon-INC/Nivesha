// HTTP authorization tests against an in-process test server on an ephemeral port, with a fake shared backend.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { loadConfig } from '../config.ts';
import { AgentStore } from '../db.ts';
import { createHandler } from '../http.ts';
import type { FetchLike } from '../providers/types.ts';
import { grantProcessing } from './fixtures/fiFixtures.ts';

const USERS: Record<string, { id: string; role: string }> = {
  'tok-admin': { id: 'admin-1', role: 'REVIEWER' },
  'tok-founder': { id: 'founder-1', role: 'FOUNDER' },
};
const VENTURES = new Set(['ven-a', 'ven-b']);

const fakeBackend: FetchLike = async (url, init) => {
  const token = String((init.headers as Record<string, string>).authorization ?? '').replace('Bearer ', '');
  const user = USERS[token];
  if (!user) return new Response('{"detail":"unauthorized"}', { status: 401 });
  if (url.endsWith('/api/auth/me')) return Response.json(user);
  const m = url.match(/\/api\/ventures\/([^/]+)$/);
  if (m) return VENTURES.has(m[1]) ? Response.json({ id: m[1], sector: 'Manufacturing' }) : new Response('{}', { status: 404 });
  return new Response('{}', { status: 500 });
};

let base = '';
let store: AgentStore;
const server = createServer();

before(async () => {
  store = new AgentStore(':memory:');
  grantProcessing(store, 'ven-a');
  const cfg = loadConfig({ BACKEND_URL: 'http://backend.test', ALLOWED_ORIGIN: 'http://localhost:5174' });
  server.on('request', createHandler({ cfg, store, fetchImpl: fakeBackend }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/agent-api`;
});
after(() => {
  server.close();
  store.close();
});

const call = (path: string, init: RequestInit & { token?: string } = {}) =>
  fetch(`${base}${path}`, {
    ...init,
    headers: {
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers as Record<string, string> | undefined),
    },
  });

const source = JSON.stringify({ kind: 'meeting_transcript', confidentialityLevel: 'INVESTOR_POST_CONSENT', fileName: 't.txt', text: 'hello world', transcriptOrigin: 'MANUAL_NOTES' });

test('health exposes no secrets', async () => {
  const res = await call('/health');
  const body = await res.text();
  assert.equal(res.status, 200);
  assert.ok(!/api_key|apikey/i.test(body) && body.includes('"keyConfigured"'));
});

test('401 without or with an invalid token; 403 for non-reviewers', async () => {
  assert.equal((await call('/ventures/ven-a/drafts')).status, 401);
  assert.equal((await call('/ventures/ven-a/drafts', { token: 'bogus' })).status, 401);
  assert.equal((await call('/ventures/ven-a/drafts', { token: 'tok-founder' })).status, 403);
});

test('reviewer can add and list sources; text is never echoed back', async () => {
  const res = await call('/ventures/ven-a/sources', { method: 'POST', token: 'tok-admin', body: source });
  assert.equal(res.status, 201);
  assert.ok(!('text' in (await res.json())));
  const list = (await (await call('/ventures/ven-a/sources', { token: 'tok-admin' })).json()) as unknown[];
  assert.equal(list.length, 1);
});

test('venture isolation over HTTP: unknown venture 404, other venture sees nothing, cross-venture decision 404', async () => {
  assert.equal((await call('/ventures/ven-zzz/drafts', { token: 'tok-admin' })).status, 404);
  assert.equal(((await (await call('/ventures/ven-b/sources', { token: 'tok-admin' })).json()) as unknown[]).length, 0);
  const fakeId = '00000000-0000-0000-0000-000000000000';
  assert.equal((await call(`/ventures/ven-b/drafts/${fakeId}/approve`, { method: 'POST', token: 'tok-admin' })).status, 404);
  assert.equal((await call('/ventures/..%2Fetc/drafts', { token: 'tok-admin' })).status, 400);
});

test('disallowed origin, wrong content type and oversized bodies are refused', async () => {
  assert.equal((await call('/health', { headers: { origin: 'http://evil.test' } })).status, 403);
  assert.equal((await call('/ventures/ven-a/sources', { method: 'POST', token: 'tok-admin', body: source, headers: { 'content-type': 'text/plain' } })).status, 415);
  const big = JSON.stringify({ kind: 'meeting_transcript', fileName: 'big', text: 'x'.repeat(2_100_000) });
  assert.equal((await call('/ventures/ven-a/sources', { method: 'POST', token: 'tok-admin', body: big })).status, 413);
});
