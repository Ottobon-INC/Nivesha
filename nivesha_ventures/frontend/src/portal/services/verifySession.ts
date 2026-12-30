// Checks the session rules without a browser: npm run verify:session
import * as s from './session';
import type { LoginResult } from './session';

const processRef = (globalThis as unknown as { process: { exit(code: number): never } }).process;

class MemoryStorage {
  private items = new Map<string, string>();
  getItem = (k: string) => this.items.get(k) ?? null;
  setItem = (k: string, v: string) => void this.items.set(k, v);
  removeItem = (k: string) => void this.items.delete(k);
}

const events = new EventTarget();
const fakeWindow = Object.assign(events, { localStorage: new MemoryStorage(), sessionStorage: new MemoryStorage() });
Object.assign(globalThis, { window: fakeWindow });

const now = () => Math.floor(Date.now() / 1000);
const reply = (status: number, body: unknown = {}) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const user = (id: string) => ({ id, email: `${id}@example.in`, full_name: id, role: 'FOUNDER' as const });

let calls: string[] = [];
let refreshedFor: string[] = [];
let validToken = '';
let refresh: () => Response | Promise<Response> = () => reply(401);

globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
  const url = String(input);
  const sessionId = new Headers(init?.headers).get('X-Session-Id') ?? '';
  if (url === '/api/auth/refresh') {
    calls.push('refresh');
    refreshedFor.push(sessionId);
    return refresh();
  }
  if (url === '/api/auth/logout') {
    calls.push(`logout ${sessionId}`);
    return reply(204, null);
  }
  const token = new Headers(init?.headers).get('Authorization')?.replace('Bearer ', '');
  calls.push(`${init?.method ?? 'GET'} ${url} ${token}`);
  return token === validToken ? reply(200, [{ ok: true }]) : reply(401, { detail: 'expired' });
}) as typeof fetch;

function check(ok: unknown, message: string) {
  if (!ok) {
    console.error(`verifySession FAILED: ${message}`, calls);
    processRef.exit(1);
  }
}

async function main() {
  let ended = 0;
  s.onSessionEnded(() => (ended += 1));

  const start = (over: Partial<LoginResult> = {}, remember = false) => {
    calls = [];
    ended = 0;
    s.persistSession({ user: user('a'), accessToken: 'old', authMode: 'backend', expiresAt: now() + 3600, ...over }, remember);
  };
  const renewTo = (token: string, id = 'a') => () => {
    validToken = token;
    return reply(200, { access_token: token, expires_at: now() + 3600, user: user(id) });
  };
  const failure = async (p: Promise<unknown>) => {
    try {
      await p;
      return null;
    } catch (err) {
      return err as Error & { status?: number };
    }
  };

  // A valid session is left alone
  start();
  validToken = 'old';
  await s.authorizedJson('/api/x', 'old');
  check(calls.length === 1, 'a valid session must not be renewed');

  // Five requests hit an expired session at once: one renewal, all succeed
  start();
  validToken = 'new-1';
  refresh = renewTo('new-1');
  await Promise.all([1, 2, 3, 4, 5].map((n) => s.authorizedJson(`/api/${n}`, 'old')));
  check(calls.filter((c) => c === 'refresh').length === 1, 'many requests must share one renewal');
  check(fakeWindow.sessionStorage.getItem('nv_login_ws_token') === 'new-1', 'the new token must be stored');

  // The dashboard still passes the token from sign-in; the renewed one is used
  calls = [];
  await s.authorizedJson('/api/y', 'old');
  check(calls.join() === 'GET /api/y new-1', 'the renewed token must be used from then on');

  // Renewed shortly before it expires, so the request itself never fails
  start({ expiresAt: now() + 20 }, true);
  refresh = renewTo('new-2');
  await s.authorizedJson('/api/z', 'old');
  check(calls.join() === 'refresh,GET /api/z new-2', 'must renew before sending when the session is about to end');
  check(fakeWindow.localStorage.getItem('nv_login_ws_token') === 'new-2', '"keep me signed in" must survive a renewal');

  // Not renewable: signed out once, with a clear message
  start();
  validToken = 'nothing';
  refresh = () => reply(401);
  const over = await Promise.all([1, 2, 3].map((n) => failure(s.authorizedJson(`/api/${n}`, 'old'))));
  check(over.every((e) => e?.status === 401) && ended === 1, 'an ended session must be announced exactly once');
  check(s.loadStoredSession() === null, 'an ended session must be forgotten');

  // Server trouble: stay signed in
  for (const trouble of [() => reply(503), () => reply(502), () => Promise.reject(new TypeError('offline'))]) {
    start();
    refresh = trouble;
    const err = await failure(s.authorizedJson('/api/x', 'old'));
    check(err?.status === 503 && ended === 0 && s.loadStoredSession(), 'an outage must not sign the person out');
  }

  // The cookie belongs to someone who signed in on another tab: never continue as them
  start();
  refresh = renewTo('other', 'b');
  check((await failure(s.authorizedJson('/api/x', 'old')))?.status === 401, 'must not continue as another person');
  check(!calls.some((c) => c.endsWith(' other')), "another person's token must never be used");

  // Uploads and other saves on the agent server are not sent twice
  start();
  refresh = renewTo('new-3');
  validToken = 'new-3';
  const notResent = await failure(
    s.portalFetch('/agent-api/upload', 'old', { method: 'POST' }, { resend: false, endOnRepeated401: false }),
  );
  check(notResent && calls.filter((c) => c.startsWith('POST')).length === 1, 'a save must not be repeated');
  check(s.loadStoredSession()?.accessToken === 'new-3' && ended === 0, 'the session must still be renewed');

  // ── Someone signs out or in while requests are still running ──────────────

  /** Answers the first request only when told to, so the session can change in between. */
  const paused = () => {
    let release!: (res: Response) => void;
    const answer = new Promise<Response>((resolve) => (release = resolve));
    return { answer, release };
  };
  const realFetch = globalThis.fetch;
  const signInAs = (id: string) =>
    s.persistSession(
      { user: user(id), accessToken: `${id}-token`, authMode: 'backend', expiresAt: now() + 3600, sessionId: `${id}-session` },
      false,
    );
  const untouched = (id: string, what: string) => {
    check(s.loadStoredSession()?.accessToken === `${id}-token` && ended === 0, `${what}: the new session must stay as it is`);
    check(!calls.some((c) => c.includes(`${id}-token`)), `${what}: the new token must not be used`);
  };

  for (const next of ['b', 'a']) {
    // 1. The old request is answered 401 after the next sign-in
    start({ sessionId: 'old-session' });
    const first = paused();
    globalThis.fetch = ((input: unknown, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${String(input)}`);
      return first.answer;
    }) as typeof fetch;
    const waiting = failure(s.authorizedJson('/api/slow', 'old', { method: 'POST' }));
    globalThis.fetch = realFetch;
    signInAs(next);
    first.release(reply(401));
    check((await waiting)?.status === 401 && !calls.includes('refresh'), 'an old request must not renew the new session');
    check(calls.filter((c) => c.includes('/api/slow')).length === 1, 'an old request must not be sent again');
    untouched(next, 'late 401');

    // 2. The old renewal finishes after the next sign-in
    start({ sessionId: 'old-session' });
    validToken = 'nothing';
    const renewal = paused();
    refresh = () => renewal.answer;
    const renewing = failure(s.authorizedJson('/api/x', 'old'));
    await new Promise((resolve) => setTimeout(resolve, 5));
    signInAs(next);
    renewal.release(reply(200, { access_token: 'late', expires_at: now() + 3600, user: user('a'), session_id: 'old-session' }));
    check((await renewing)?.status === 401, 'a request from before must stop');
    untouched(next, 'late renewal');

    // 3. ...and when that renewal was refused
    start({ sessionId: 'old-session' });
    const refused = paused();
    refresh = () => refused.answer;
    const refusing = failure(s.authorizedJson('/api/x', 'old'));
    await new Promise((resolve) => setTimeout(resolve, 5));
    signInAs(next);
    refused.release(reply(401));
    await refusing;
    untouched(next, 'late refusal');

    // 4. A page that is still open from before starts a new request
    calls = [];
    check((await failure(s.authorizedJson('/api/x', 'old')))?.status === 401 && calls.length === 0, 'an old page must not send anything');
  }

  // The new sign-in does not wait for, or inherit, the old renewal
  start({ sessionId: 'old-session' });
  const stuck = paused();
  refresh = () => stuck.answer;
  const abandoned = failure(s.authorizedJson('/api/x', 'old'));
  await new Promise((resolve) => setTimeout(resolve, 5));
  s.persistSession({ user: user('b'), accessToken: 'b1', authMode: 'backend', expiresAt: now() + 10, sessionId: 'b-session' }, false);
  refreshedFor = [];
  refresh = renewTo('b2', 'b');
  await s.authorizedJson('/api/x', 'b1');
  check(refreshedFor.join() === 'b-session' && s.loadStoredSession()?.accessToken === 'b2', 'the new session must renew itself');
  stuck.release(reply(401));
  await abandoned;

  // Signing out ends exactly this sign-in, and a renewal still on its way cannot bring it back
  start({ sessionId: 'mine' });
  s.signOut();
  check(calls.join() === 'logout mine' && s.loadStoredSession() === null, 'signing out must name its own session');
  start({ sessionId: 'mine' });
  const slow = paused();
  refresh = () => slow.answer;
  const pending = failure(s.authorizedJson('/api/x', 'old'));
  await new Promise((resolve) => setTimeout(resolve, 5));
  s.signOut();
  signInAs('b');
  check(!calls.some((c) => c.startsWith('logout')), 'the logout must wait for the renewal');
  slow.release(reply(200, { access_token: 'late', expires_at: now() + 3600, user: user('a'), session_id: 'mine' }));
  await pending;
  await new Promise((resolve) => setTimeout(resolve, 5));
  check(calls.includes('logout mine') && ended === 0, 'the renewed session must be ended as well');
  untouched('b', 'sign out, then sign in');

  // Another tab signed the same person in again: signing out here leaves that sign-in alone
  s.persistSession({ user: user('a'), accessToken: 'one', authMode: 'backend', sessionId: 'one' }, true);
  fakeWindow.localStorage.setItem('nv_login_ws_token', 'two');
  fakeWindow.localStorage.setItem('nv_login_ws_session', 'two');
  s.signOut();
  check(fakeWindow.localStorage.getItem('nv_login_ws_token') === 'two', "another tab's sign-in must be kept");
  fakeWindow.localStorage.removeItem('nv_login_ws_token');

  // A failed part is reported, never shown as an empty list
  const parts = await s.loadParts<{ a: number[]; b: number[] }>({
    a: Promise.resolve([]),
    b: Promise.reject(new Error('x')),
  });
  check(parts.failed.join() === 'b' && parts.data.b === undefined, 'failed parts must be reported');

  console.log('verifySession: ALL CHECKS PASSED');
}

main().catch((err) => {
  console.error('verifySession FAILED', err);
  processRef.exit(1);
});
