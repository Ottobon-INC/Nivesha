import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../config.ts';
import { createProvider, LlmGateway, parseJsonStrict } from '../providers/gateway.ts';
import { GatewayError } from '../providers/types.ts';
import type { FetchLike, LlmProvider } from '../providers/types.ts';

const FAKE_KEY = 'test-key-not-real-123456';
const req = { system: 's', messages: [{ role: 'user' as const, content: 'hi' }] };

function cfg(extra: Record<string, string> = {}) {
  return loadConfig({ AI_PROVIDER: 'gemini', GEMINI_API_KEY: FAKE_KEY, AI_LIVE_CALLS_ENABLED: 'true', ...extra });
}

test('Gemini key travels in a header, never in the URL', async () => {
  let seenUrl = '';
  let seenHeaders: Record<string, string> = {};
  const fetchImpl: FetchLike = async (url, init) => {
    seenUrl = url;
    seenHeaders = init.headers as Record<string, string>;
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }), { status: 200 });
  };
  const out = await LlmGateway.fromConfig(cfg(), fetchImpl).generateJson(req);
  assert.deepEqual(out.json, { ok: true });
  assert.ok(!seenUrl.includes(FAKE_KEY) && !seenUrl.includes('key='));
  assert.equal(seenHeaders['x-goog-api-key'], FAKE_KEY);
});

test('OpenAI adapter uses the same contract with a bearer header', async () => {
  let auth = '';
  const fetchImpl: FetchLike = async (_url, init) => {
    auth = (init.headers as Record<string, string>).authorization;
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"a":1}' } }] }), { status: 200 });
  };
  const c = loadConfig({ AI_PROVIDER: 'openai', OPENAI_API_KEY: FAKE_KEY, AI_LIVE_CALLS_ENABLED: 'true' });
  const out = await LlmGateway.fromConfig(c, fetchImpl).generateJson(req);
  assert.equal(out.provider, 'openai');
  assert.equal(auth, `Bearer ${FAKE_KEY}`);
});

test('live calls are blocked unless explicitly enabled', async () => {
  let called = false;
  const gw = LlmGateway.fromConfig(cfg({ AI_LIVE_CALLS_ENABLED: 'false' }), async () => {
    called = true;
    return new Response('{}');
  });
  await assert.rejects(gw.generateJson(req), (e: GatewayError) => e.code === 'LIVE_CALLS_DISABLED');
  assert.equal(called, false);
});

test('missing key is a CONFIG error', () => {
  assert.throws(() => createProvider(loadConfig({ AI_PROVIDER: 'gemini' })), (e: GatewayError) => e.code === 'CONFIG');
});

test('retries are bounded and only for retryable failures', async () => {
  let calls = 0;
  const flaky: LlmProvider = { name: 'x', model: 'm', completeJson: async () => { calls += 1; throw new GatewayError('HTTP', 'busy', 503, true); } };
  const gw = new LlmGateway(flaky, { timeoutMs: 1000, maxRetries: 9, liveCallsEnabled: true, sleep: async () => {} });
  await assert.rejects(gw.generateJson(req), (e: GatewayError) => e.status === 503);
  assert.equal(calls, 4, 'maxRetries is clamped to 3 (4 attempts)');

  calls = 0;
  const bad: LlmProvider = { name: 'x', model: 'm', completeJson: async () => { calls += 1; throw new GatewayError('HTTP', 'bad', 400, false); } };
  await assert.rejects(new LlmGateway(bad, { timeoutMs: 1000, maxRetries: 3, liveCallsEnabled: true, sleep: async () => {} }).generateJson(req));
  assert.equal(calls, 1, '4xx is not retried');
});

test('timeouts abort the attempt and surface TIMEOUT', async () => {
  const slow: LlmProvider = {
    name: 'x',
    model: 'm',
    completeJson: (_r, signal) => new Promise((_res, rej) => signal.addEventListener('abort', () => rej(new Error('aborted')))),
  };
  const gw = new LlmGateway(slow, { timeoutMs: 20, maxRetries: 1, liveCallsEnabled: true, sleep: async () => {} });
  await assert.rejects(gw.generateJson(req), (e: GatewayError) => e.code === 'TIMEOUT');
});

test('provider error bodies never leak the key; invalid JSON is BAD_RESPONSE', async () => {
  const fetchImpl: FetchLike = async () => new Response(`denied for key=${FAKE_KEY}`, { status: 401 });
  await assert.rejects(LlmGateway.fromConfig(cfg(), fetchImpl).generateJson(req), (e: GatewayError) => !e.message.includes(FAKE_KEY));
  assert.throws(() => parseJsonStrict('not json'), (e: GatewayError) => e.code === 'BAD_RESPONSE');
  assert.deepEqual(parseJsonStrict('```json\n{"a":1}\n```'), { a: 1 });
});
