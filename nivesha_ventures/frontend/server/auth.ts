// Authentication is delegated to the existing shared backend (read-only use of its public API).
import type { FetchLike } from './providers/types.ts';

export interface AuthenticatedReviewer {
  id: string;
  role: 'REVIEWER';
  token: string;
}

export class AuthError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function bearer(header: string | undefined): string | null {
  const m = header?.match(/^Bearer\s+([A-Za-z0-9._~+/=-]+)$/);
  return m ? m[1] : null;
}

/** Validates the caller's token via GET /api/auth/me and requires the REVIEWER (Admin) role. */
export async function requireReviewer(authorization: string | undefined, backendUrl: string, fetchImpl: FetchLike): Promise<AuthenticatedReviewer> {
  const token = bearer(authorization);
  if (!token) throw new AuthError(401, 'missing bearer token');
  let res: Response;
  try {
    res = await fetchImpl(`${backendUrl}/api/auth/me`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  } catch {
    throw new AuthError(503, 'authentication service unavailable');
  }
  if (res.status === 401 || res.status === 403) throw new AuthError(401, 'invalid or expired token');
  if (!res.ok) throw new AuthError(503, `authentication service error (${res.status})`);
  const user = (await res.json()) as { id?: unknown; role?: unknown };
  if (typeof user.id !== 'string') throw new AuthError(503, 'malformed authentication response');
  if (user.role !== 'REVIEWER') throw new AuthError(403, 'Admin (REVIEWER) role required');
  return { id: user.id, role: 'REVIEWER', token };
}

/** Confirms the venture exists and is visible to this reviewer through the backend's own access rules. */
export async function requireVenture(
  reviewer: AuthenticatedReviewer,
  ventureId: string,
  backendUrl: string,
  fetchImpl: FetchLike,
): Promise<Record<string, unknown>> {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(ventureId)) throw new AuthError(400, 'invalid venture id');
  let res: Response;
  try {
    res = await fetchImpl(`${backendUrl}/api/ventures/${encodeURIComponent(ventureId)}`, {
      headers: { authorization: `Bearer ${reviewer.token}` },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new AuthError(503, 'venture service unavailable');
  }
  if (res.status === 404) throw new AuthError(404, 'venture not found');
  if (res.status === 401 || res.status === 403) throw new AuthError(403, 'venture not accessible');
  if (!res.ok) throw new AuthError(503, `venture service error (${res.status})`);
  const venture = (await res.json()) as Record<string, unknown>;
  if (venture.id !== ventureId) throw new AuthError(503, 'venture service returned a different venture');
  return venture;
}

export interface AuthenticatedFounder {
  id: string;
  role: 'FOUNDER';
  token: string;
  /** Venture IDs owned by this founder, as returned by the backend (never supplied by the client). */
  ventureIds: string[];
  ventures: Array<{ id: string; name: string | null }>;
}

/** Validates the caller as a FOUNDER via GET /api/auth/me and derives their ventures from GET /api/ventures/me. */
export async function requireFounder(authorization: string | undefined, backendUrl: string, fetchImpl: FetchLike): Promise<AuthenticatedFounder> {
  const token = bearer(authorization);
  if (!token) throw new AuthError(401, 'missing bearer token');
  const get = async (path: string) => {
    try {
      return await fetchImpl(`${backendUrl}${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
    } catch {
      throw new AuthError(503, 'authentication service unavailable');
    }
  };
  const me = await get('/api/auth/me');
  if (me.status === 401 || me.status === 403) throw new AuthError(401, 'invalid or expired token');
  if (!me.ok) throw new AuthError(503, `authentication service error (${me.status})`);
  const user = (await me.json()) as { id?: unknown; role?: unknown };
  if (typeof user.id !== 'string') throw new AuthError(503, 'malformed authentication response');
  if (user.role !== 'FOUNDER') throw new AuthError(403, 'founder role required');
  const vr = await get('/api/ventures/me');
  if (!vr.ok) throw new AuthError(vr.status === 403 ? 403 : 503, 'founder ventures unavailable');
  const list = (await vr.json()) as Array<{ id?: unknown; company_name?: unknown; name?: unknown }>;
  const ventures = (Array.isArray(list) ? list : []).filter((v) => typeof v.id === 'string').map((v) => ({ id: String(v.id), name: typeof v.company_name === 'string' ? v.company_name : typeof v.name === 'string' ? v.name : null }));
  return { id: user.id, role: 'FOUNDER', token, ventureIds: ventures.map((v) => v.id), ventures };
}
