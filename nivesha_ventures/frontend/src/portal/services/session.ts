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
}

/** Reply of /api/auth/login, /register and /refresh. The refresh token itself is in an HttpOnly cookie. */
export interface TokenReply {
  access_token: string;
  expires_at?: number;
  user: AuthenticatedUser;
}

const USER_KEY = 'nv_login_ws_user';
const TOKEN_KEY = 'nv_login_ws_token';
const MODE_KEY = 'nv_login_ws_mode';
const EXPIRES_KEY = 'nv_login_ws_expires';
const ALL_KEYS = [USER_KEY, TOKEN_KEY, MODE_KEY, EXPIRES_KEY];

const RENEW_BEFORE_SECONDS = 60;
const SESSION_ENDED_EVENT = 'nv-session-ended';

/** The person signed in on THIS tab. Other tabs may be signed in as someone else. */
let active: LoginResult | null | undefined;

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
}

const wipe = (storage: Storage) => ALL_KEYS.forEach((key) => storage.removeItem(key));

export function persistSession(session: LoginResult, remember: boolean) {
  wipe(window.localStorage);
  wipe(window.sessionStorage);
  writeTo(remember ? window.localStorage : window.sessionStorage, session);
  active = session;
}

export function loadStoredSession(): LoginResult | null {
  if (active === undefined) active = readFrom(window.sessionStorage) ?? readFrom(window.localStorage);
  return active;
}

/** Forgets this tab's person. Leaves the storage alone if another tab has since signed in as someone else. */
export function clearStoredSession() {
  const userId = loadStoredSession()?.user.id;
  for (const storage of [window.sessionStorage, window.localStorage]) {
    const stored = readFrom(storage);
    if (!stored || !userId || stored.user.id === userId) wipe(storage);
  }
  active = null;
}

export function toSession(reply: TokenReply): LoginResult {
  return {
    user: reply.user,
    accessToken: reply.access_token,
    authMode: 'backend',
    expiresAt: reply.expires_at ?? null,
  };
}

/** Ends the session on the server too. The person is signed out here even if the server cannot be reached. */
export function signOut() {
  const session = loadStoredSession();
  clearStoredSession();
  if (session?.authMode === 'backend') {
    void fetch('/api/auth/logout', { method: 'POST', keepalive: true }).catch(() => undefined);
  }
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

type Renewal = 'renewed' | 'ended' | 'unavailable';
let renewing: Promise<Renewal> | null = null;

async function renewOnce(usedToken: string): Promise<Renewal> {
  const session = loadStoredSession();
  if (!session || session.authMode !== 'backend') return 'ended';
  if (session.accessToken !== usedToken) return 'renewed';

  // Another tab of the same person may already have renewed it
  const shared = readFrom(window.localStorage);
  if (shared && shared.user.id === session.user.id && shared.accessToken !== usedToken) {
    active = shared;
    return 'renewed';
  }

  let res: Response;
  try {
    res = await fetch('/api/auth/refresh', { method: 'POST' });
  } catch {
    return 'unavailable';
  }
  if (res.status === 401) return 'ended';
  if (!res.ok) return 'unavailable';

  let next: LoginResult;
  try {
    next = toSession((await res.json()) as TokenReply);
  } catch {
    return 'unavailable';
  }
  // The cookie is shared by all tabs: never continue as a different person
  if (next.user?.id !== session.user.id || loadStoredSession()?.user.id !== session.user.id) return 'ended';
  writeTo(shared?.user.id === session.user.id ? window.localStorage : window.sessionStorage, next);
  active = next;
  return 'renewed';
}

/** Many requests can find the session expired at once; they all wait for the same renewal. */
function renewSession(usedToken: string): Promise<Renewal> {
  if (!renewing) {
    const run = () => renewOnce(usedToken);
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    renewing = (locks ? (locks.request('nv-session-renewal', run) as Promise<Renewal>) : run()).finally(() => {
      renewing = null;
    });
  }
  return renewing;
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
  const renewOrThrow = async (used: string) => {
    const result = await renewSession(used);
    if (result === 'ended') {
      endSession();
      throw new PortalRequestError(ENDED_MESSAGE, 401);
    }
    if (result === 'unavailable') throw new PortalRequestError(UNAVAILABLE_MESSAGE, 503);
    return loadStoredSession()?.accessToken ?? used;
  };

  const session = loadStoredSession();
  if (!session) {
    // Signed out while a page was still loading: do not send the old token again
    throw new PortalRequestError(ENDED_MESSAGE, 401);
  }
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
