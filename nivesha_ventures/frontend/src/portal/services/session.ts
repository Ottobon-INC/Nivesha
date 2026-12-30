import type { BackendRole } from '../data/demoAccounts';

export interface AuthenticatedUser {
  id: string;
  email: string;
  full_name: string;
  role: BackendRole;
  firm_or_company?: string | null;
  title?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  created_at?: string;
}

export interface LoginResult {
  user: AuthenticatedUser;
  accessToken: string;
  authMode: 'backend' | 'demo-local';
  /** Unix seconds when the access token stops working. */
  expiresAt?: number | null;
  /** Which sign-in this is. Two tabs can hold two sign-ins, even of the same person. */
  sessionId?: string | null;
}

/** Reply of /api/auth/login, /register and /refresh. The refresh token itself is in an HttpOnly cookie. */
export interface TokenReply {
  access_token: string;
  expires_at?: number;
  session_id?: string | null;
  user: AuthenticatedUser;
}

const USER_KEY = 'nv_login_ws_user';
const TOKEN_KEY = 'nv_login_ws_token';
const MODE_KEY = 'nv_login_ws_mode';
const EXPIRES_KEY = 'nv_login_ws_expires';
const SESSION_KEY = 'nv_login_ws_session';
const ALL_KEYS = [USER_KEY, TOKEN_KEY, MODE_KEY, EXPIRES_KEY, SESSION_KEY];

const RENEW_BEFORE_SECONDS = 60;
const SESSION_ENDED_EVENT = 'nv-session-ended';

/** The person signed in on THIS tab. Other tabs may be signed in as someone else. */
let active: LoginResult | null | undefined;

/**
 * One sign-in on this tab and every token it has had. A request belongs to the sign-in that started it: after
 * someone signs out or in, requests that are still running must not use, renew or end the new session.
 */
interface SignIn {
  tokens: Set<string>;
  renewing: Promise<Renewal> | null;
}
let signIn: SignIn | null = null;

function begin(session: LoginResult | null) {
  active = session;
  signIn = session ? { tokens: new Set([session.accessToken]), renewing: null } : null;
}

const isSameSignIn = (a: LoginResult, b: LoginResult) =>
  a.sessionId || b.sessionId ? a.sessionId === b.sessionId : a.user.id === b.user.id;

function readFrom(storage: Storage): LoginResult | null {
  const rawUser = storage.getItem(USER_KEY);
  const token = storage.getItem(TOKEN_KEY);
  const mode = storage.getItem(MODE_KEY);
  if (!rawUser || !token || (mode !== 'backend' && mode !== 'demo-local')) return null;
  try {
    return {
      user: JSON.parse(rawUser) as AuthenticatedUser,
      accessToken: token,
      authMode: mode,
      expiresAt: Number(storage.getItem(EXPIRES_KEY)) || null,
      sessionId: storage.getItem(SESSION_KEY) || null,
    };
  } catch {
    return null;
  }
}

function writeTo(storage: Storage, session: LoginResult) {
  storage.setItem(TOKEN_KEY, session.accessToken);
  storage.setItem(USER_KEY, JSON.stringify(session.user));
  storage.setItem(MODE_KEY, session.authMode);
  storage.setItem(EXPIRES_KEY, session.expiresAt ? String(session.expiresAt) : '');
  storage.setItem(SESSION_KEY, session.sessionId ?? '');
}

const wipe = (storage: Storage) => ALL_KEYS.forEach((key) => storage.removeItem(key));

export function persistSession(session: LoginResult, remember: boolean) {
  wipe(window.localStorage);
  wipe(window.sessionStorage);
  writeTo(remember ? window.localStorage : window.sessionStorage, session);
  begin(session);
}

export function loadStoredSession(): LoginResult | null {
  if (active === undefined) begin(readFrom(window.sessionStorage) ?? readFrom(window.localStorage));
  return active ?? null;
}

/** Forgets this tab's sign-in. Leaves the storage alone if another tab has since signed in again. */
export function clearStoredSession() {
  const session = loadStoredSession();
  for (const storage of [window.sessionStorage, window.localStorage]) {
    const stored = readFrom(storage);
    if (!stored || !session || isSameSignIn(stored, session)) wipe(storage);
  }
  begin(null);
}

export function toSession(reply: TokenReply): LoginResult {
  return {
    user: reply.user,
    accessToken: reply.access_token,
    authMode: 'backend',
    expiresAt: reply.expires_at ?? null,
    sessionId: reply.session_id ?? null,
  };
}

const sessionHeader = (sessionId?: string | null): Record<string, string> =>
  sessionId ? { 'X-Session-Id': sessionId } : {};

/** Ends exactly this sign-in on the server. Other sign-ins in the same browser are not affected. */
export function endOnServer(sessionId?: string | null) {
  if (!sessionId) return;
  void fetch('/api/auth/logout', { method: 'POST', headers: sessionHeader(sessionId), keepalive: true }).catch(
    () => undefined,
  );
}

/** Ends the session on the server too. The person is signed out here even if the server cannot be reached. */
export function signOut() {
  const session = loadStoredSession();
  const pending = signIn?.renewing;
  clearStoredSession();
  if (session?.authMode !== 'backend') return;
  // A renewal still on its way would bring the session back to life, so end it after that
  if (pending) void pending.finally(() => endOnServer(session.sessionId));
  else endOnServer(session.sessionId);
}

export function onSessionEnded(listener: () => void): () => void {
  window.addEventListener(SESSION_ENDED_EVENT, listener);
  return () => window.removeEventListener(SESSION_ENDED_EVENT, listener);
}

function endSession() {
  if (!loadStoredSession()) return;
  clearStoredSession();
  window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
}

// ─── Renewal ────────────────────────────────────────────────────────────────

/** 'replaced': someone signed out or in meanwhile, so the result is not for this request any more. */
type Renewal = 'renewed' | 'ended' | 'unavailable' | 'replaced';

async function renewOnce(owner: SignIn, usedToken: string): Promise<Renewal> {
  if (signIn !== owner) return 'replaced';
  const session = loadStoredSession();
  if (!session || session.authMode !== 'backend') return 'ended';
  if (session.accessToken !== usedToken) return 'renewed';

  // Another tab with the same sign-in may already have renewed it
  const shared = readFrom(window.localStorage);
  const isShared = Boolean(shared && isSameSignIn(shared, session));
  if (shared && isShared && shared.accessToken !== usedToken) {
    active = shared;
    owner.tokens.add(shared.accessToken);
    return 'renewed';
  }

  let res: Response;
  try {
    res = await fetch('/api/auth/refresh', { method: 'POST', headers: sessionHeader(session.sessionId) });
  } catch {
    return signIn === owner ? 'unavailable' : 'replaced';
  }
  if (signIn !== owner) return 'replaced';
  if (res.status === 401) return 'ended';
  if (!res.ok) return 'unavailable';

  let next: LoginResult;
  try {
    next = toSession((await res.json()) as TokenReply);
  } catch {
    return 'unavailable';
  }
  if (signIn !== owner) return 'replaced';
  // Never continue as a different person
  if (next.user?.id !== session.user.id) return 'ended';
  writeTo(isShared ? window.localStorage : window.sessionStorage, next);
  active = next;
  owner.tokens.add(next.accessToken);
  return 'renewed';
}

/** Many requests can find the session expired at once; they all wait for the same renewal. */
function renewSession(owner: SignIn, usedToken: string): Promise<Renewal> {
  if (!owner.renewing) {
    const run = () => renewOnce(owner, usedToken);
    const lock = `nv-session-renewal-${active?.sessionId ?? ''}`;
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    owner.renewing = (locks ? (locks.request(lock, run) as Promise<Renewal>) : run()).finally(() => {
      owner.renewing = null;
    });
  }
  return owner.renewing;
}

// ─── Requests ───────────────────────────────────────────────────────────────

export class PortalRequestError extends Error {
  public readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'PortalRequestError';
    this.status = status;
  }
}

const ENDED_MESSAGE = 'Your session has ended. Please sign in again.';
const REPLACED_MESSAGE = 'You signed out or signed in again, so this request was stopped.';
const UNAVAILABLE_MESSAGE = 'Your session could not be renewed right now. Please try again in a moment.';

/**
 * fetch() for signed-in requests. Renews the session shortly before it expires, and once more if the server
 * still answers 401. If it cannot be renewed, the person is taken to the sign-in page.
 *
 * `resend: false` is for requests that must not be sent twice until the server guarantees it is safe.
 */
export async function portalFetch(
  url: string,
  token: string,
  init: RequestInit = {},
  { resend = true, endOnRepeated401 = true }: { resend?: boolean; endOnRepeated401?: boolean } = {},
): Promise<Response> {
  const send = (accessToken: string) => {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${accessToken}`);
    return fetch(url, { ...init, headers });
  };
  const session = loadStoredSession();
  const owner = signIn;
  // Signed out, or signed in as someone else, while a page was still working: do not send anything for it
  if (!session || !owner) throw new PortalRequestError(ENDED_MESSAGE, 401);
  if (!owner.tokens.has(token)) throw new PortalRequestError(REPLACED_MESSAGE, 401);

  const renewOrThrow = async (used: string) => {
    const result = signIn === owner ? await renewSession(owner, used) : 'replaced';
    // Checked again here: the session may have changed after the renewal finished
    if (result === 'replaced' || signIn !== owner) throw new PortalRequestError(REPLACED_MESSAGE, 401);
    if (result === 'ended') {
      endSession();
      throw new PortalRequestError(ENDED_MESSAGE, 401);
    }
    if (result === 'unavailable') throw new PortalRequestError(UNAVAILABLE_MESSAGE, 503);
    return loadStoredSession()?.accessToken ?? used;
  };

  if (session.authMode !== 'backend') return send(token);

  let current = session.accessToken;
  if (session.expiresAt && session.expiresAt - Date.now() / 1000 < RENEW_BEFORE_SECONDS) {
    current = await renewOrThrow(current);
  }

  const res = await send(current);
  if (res.status !== 401) return res;

  current = await renewOrThrow(current);
  if (!resend) {
    throw new PortalRequestError('Your session was renewed. Please try that again.', 401);
  }
  const second = await send(current);
  if (second.status === 401 && signIn !== owner) throw new PortalRequestError(REPLACED_MESSAGE, 401);
  if (second.status === 401 && endOnRepeated401) {
    endSession();
    throw new PortalRequestError(ENDED_MESSAGE, 401);
  }
  return second;
}

export async function authorizedJson<T>(url: string, token: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const res = await portalFetch(url, token, { ...init, headers });
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { detail?: unknown };
      if (typeof data?.detail === 'string') detail = data.detail;
    } catch {
      // ignore non-JSON error body
    }
    throw new PortalRequestError(detail, res.status);
  }
  return (await res.json()) as T;
}

/** For records that may not exist yet: 404 means "nothing saved"; every other failure still throws. */
export async function optionalJson<T>(url: string, token: string): Promise<T | null> {
  try {
    return await authorizedJson<T>(url, token);
  } catch (err) {
    if (err instanceof PortalRequestError && err.status === 404) return null;
    throw err;
  }
}

// ─── Loading several things at once ─────────────────────────────────────────

/** Loads every part on its own and reports which ones failed, so a failure never looks like an empty list. */
export async function loadParts<T extends Record<string, unknown>>(
  requests: { [K in keyof T]: Promise<T[K]> },
): Promise<{ data: Partial<T>; failed: Array<keyof T & string>; firstError: unknown }> {
  const keys = Object.keys(requests) as Array<keyof T & string>;
  const results = await Promise.allSettled(keys.map((key) => requests[key]));
  const data: Partial<T> = {};
  const failed: Array<keyof T & string> = [];
  let firstError: unknown = null;
  results.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      data[keys[i]] = result.value as T[typeof keys[number]];
    } else {
      failed.push(keys[i]);
      firstError ??= result.reason;
    }
  });
  return { data, failed, firstError };
}

/** One sentence naming what is missing, for the banner above a dashboard. */
export function describeFailedParts(failed: string[], labels: Record<string, string>, total: number): string | null {
  if (failed.length === 0) return null;
  if (failed.length === total) return 'We could not load your dashboard. Check your connection and try again.';
  return `We could not load: ${failed.map((key) => labels[key] ?? key).join(', ')}. Everything else is up to date.`;
}

export const OFFLINE_DEMO_MESSAGE =
  'This is an offline demo sign-in, so no records can be loaded. Sign in again when the server is running.';
